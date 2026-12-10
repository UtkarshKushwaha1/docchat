import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.ts";
import { query, withTx } from "../db.ts";
import { HttpError, uuidParam } from "../lib/http.ts";
import { llmErrorMessage, ModelRefusal } from "../lib/llm.ts";
import { answerQuestion, type HistoryTurn, type Segment, type Source } from "../rag/answer.ts";
import { retrieve } from "../rag/retrieve.ts";
import { smallTalkKind, smallTalkReply } from "../rag/smalltalk.ts";

export const chatRouter = Router();

const askLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

const UNVERIFIED_TEXT =
  "I couldn't find a passage in your documents that clearly supports an answer, so I won't guess. Try rephrasing or narrowing the question.";

const NOT_FOUND_TEXT =
  "I couldn't find anything in your documents that answers this. Try rephrasing, or check that the right document is uploaded and finished processing.";

async function ownConversation(userId: string, id: string) {
  const { rows } = await query("SELECT id, title FROM conversations WHERE id = $1 AND user_id = $2", [id, userId]);
  if (!rows[0]) throw new HttpError(404, "Conversation not found.");
  return rows[0];
}

chatRouter.get("/", async (req, res) => {
  const { rows } = await query(
    `SELECT id, title, created_at AS "createdAt", updated_at AS "updatedAt" FROM conversations
     WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100`,
    [req.userId],
  );
  res.json({ conversations: rows });
});

chatRouter.post("/", async (req, res) => {
  const { rows } = await query(
    `INSERT INTO conversations(user_id) VALUES ($1) RETURNING id, title, created_at AS "createdAt", updated_at AS "updatedAt"`,
    [req.userId],
  );
  res.status(201).json({ conversation: rows[0] });
});

chatRouter.get("/:id", async (req, res) => {
  const conv = await ownConversation(req.userId!, uuidParam(req, "id"));
  const { rows: messages } = await query(
    `SELECT id, role, content, segments, status, created_at AS "createdAt" FROM messages
     WHERE conversation_id = $1 AND user_id = $2 ORDER BY created_at, role DESC`,
    [conv.id, req.userId],
  );
  const { rows: sources } = await query(
    `SELECT s.message_id AS "messageId", s.n, s.document_id AS "documentId", s.document_name AS "documentName",
       s.version, s.page_start AS "pageStart", s.page_end AS "pageEnd", s.cited_text AS "citedText",
       (d.current_version_id IS DISTINCT FROM s.version_id) AS outdated
     FROM message_sources s JOIN documents d ON d.id = s.document_id
     WHERE s.user_id = $1 AND s.message_id = ANY($2) ORDER BY s.n`,
    [req.userId, messages.map((m) => m.id)],
  );
  res.json({
    conversation: conv,
    messages: messages.map((m) => ({ ...m, sources: sources.filter((s) => s.messageId === m.id) })),
  });
});

chatRouter.delete("/:id", async (req, res) => {
  const id = uuidParam(req, "id");
  const r = await query("DELETE FROM conversations WHERE id = $1 AND user_id = $2", [id, req.userId]);
  if (!r.rowCount) throw new HttpError(404, "Conversation not found.");
  res.json({ ok: true });
});

const askBody = z.object({
  content: z.string().trim().min(1, "Type a question.").max(4000, "Question is too long."),
  documentIds: z.array(z.string().uuid()).max(100).optional(),
  /** Edit an earlier question: it and everything after it are replaced by this one. */
  editMessageId: z.string().uuid().optional(),
});

/**
 * Ask a question. Responds with a server-sent event stream:
 *   meta     {userMessageId}
 *   status   {stage, passages?, documents?}   progress before the answer text arrives
 *   segment  {}                      a new answer segment starts
 *   delta    {text}
 *   citation {source}
 *   reset    {}                      discard what was shown so far (answer could not be verified)
 *   done     {message}               the saved assistant message
 *   error    {error}
 */
chatRouter.post("/:id/messages", askLimiter, async (req, res) => {
  const userId = req.userId!;
  const conv = await ownConversation(userId, uuidParam(req, "id"));
  const { content, documentIds, editMessageId } = askBody.parse(req.body);

  let wasFirstQuestion = false;
  if (editMessageId) {
    // Truncate the conversation at the edited question (its answer and later turns go too;
    // their citation snapshots cascade).
    wasFirstQuestion = await withTx(async (tx) => {
      const target = await tx.query<{ created_at: Date }>(
        "SELECT created_at FROM messages WHERE id = $1 AND conversation_id = $2 AND user_id = $3 AND role = 'user' FOR UPDATE",
        [editMessageId, conv.id, userId],
      );
      if (!target.rowCount) throw new HttpError(404, "That message no longer exists.");
      const at = target.rows[0].created_at;
      await tx.query("DELETE FROM messages WHERE conversation_id = $1 AND user_id = $2 AND (created_at >= $3 OR id = $4)", [conv.id, userId, at, editMessageId]);
      const left = await tx.query("SELECT 1 FROM messages WHERE conversation_id = $1 LIMIT 1", [conv.id]);
      return left.rowCount === 0;
    });
  }

  // History for follow-up questions (text only; earlier passages are re-retrieved, not replayed).
  const { rows: prior } = await query<{ role: "user" | "assistant"; content: string; status: string }>(
    `SELECT role, content, status FROM messages WHERE conversation_id = $1 AND user_id = $2
     ORDER BY created_at DESC, role ASC LIMIT 8`,
    [conv.id, userId],
  );
  const history: HistoryTurn[] = prior
    .reverse()
    .filter((m) => m.status !== "redacted" && m.status !== "error" && m.content)
    .map((m) => ({ role: m.role, content: m.content }));
  // The API requires alternating turns starting with a user message.
  while (history.length && history[0].role !== "user") history.shift();
  const cleanHistory: HistoryTurn[] = [];
  for (const h of history) {
    if (cleanHistory.length && cleanHistory[cleanHistory.length - 1].role === h.role) cleanHistory.pop();
    cleanHistory.push(h);
  }
  if (cleanHistory.length && cleanHistory[cleanHistory.length - 1].role === "user") cleanHistory.pop();

  const userMsg = await query<{ id: string }>(
    "INSERT INTO messages(conversation_id, user_id, role, content) VALUES ($1,$2,'user',$3) RETURNING id",
    [conv.id, userId, content],
  );
  if (conv.title === "New chat" || wasFirstQuestion) {
    await query("UPDATE conversations SET title = $2 WHERE id = $1", [conv.id, content.slice(0, 80)]);
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send("meta", { userMessageId: userMsg.rows[0].id });

  const abort = new AbortController();
  res.on("close", () => abort.abort());

  let status = "answered";
  let segments: Segment[] = [];
  let sources: Source[] = [];

  try {
    const smallTalk = smallTalkKind(content);
    if (smallTalk) {
      // "hi", "thanks", "what can you do?": a fixed reply, no search and no model call.
      const { rows: docs } = await query<{ name: string; suggested: string[] | null }>(
        `SELECT d.name, v.suggested_questions AS suggested
           FROM documents d JOIN document_versions v ON v.id = d.current_version_id
          WHERE d.user_id = $1 AND ($2::uuid[] IS NULL OR d.id = ANY($2::uuid[]))
          ORDER BY d.updated_at DESC`,
        [userId, documentIds?.length ? documentIds : null],
      );
      segments = [{ text: smallTalkReply(smallTalk, docs.map((d) => ({ name: d.name, suggestedQuestions: d.suggested ?? [] }))), cites: [] }];
      send("segment", {});
      send("delta", { text: segments[0].text });
    } else {
      // For follow-ups ("what about last year?") the previous question carries the topic.
      const lastUserQ = [...cleanHistory].reverse().find((h) => h.role === "user" && !smallTalkKind(h.content))?.content;
      const retrievalQuery = lastUserQ ? `${lastUserQ}\n${content}` : content;
      send("status", { stage: "searching" });
      const retrieval = await retrieve(userId, retrievalQuery, documentIds);

      // Only verified content is ever sent to the client.
      const announced = new Set<number>();
      const emit = (seg: Segment, srcs: Source[]) => {
        send("segment", {});
        send("delta", { text: seg.text });
        for (const n of seg.cites) {
          send("citation", { source: srcs[n - 1], isNew: !announced.has(n) });
          announced.add(n);
        }
      };

      const weak = retrieval.topSimilarity < config.minSimilarity && retrieval.keywordHits === 0;
      if (retrieval.chunks.length === 0 || weak) {
        // Nothing relevant: refuse without asking the model, so it has nothing to make things up from.
        status = "not_found";
        segments = [{ text: NOT_FOUND_TEXT, cites: [] }];
        emit(segments[0], []);
      } else {
        send("status", {
          stage: "reading",
          passages: retrieval.chunks.length,
          documents: new Set(retrieval.chunks.map((c) => c.documentId)).size,
        });
        send("status", { stage: "writing" });
        let streamed = 0;
        const result = await answerQuestion(
          content,
          retrieval.chunks,
          cleanHistory,
          (seg, v) => {
            streamed++;
            emit(seg, v.sources);
          },
          abort.signal,
        );
        segments = result.segments;
        sources = result.sources;
        if (!result.found || sources.length === 0) {
          // No verified citation means no passage supports the answer: present it as "not found".
          status = "not_found";
          if (result.found || !segments.some((s) => s.text.trim())) {
            segments = [{ text: result.found ? UNVERIFIED_TEXT : NOT_FOUND_TEXT, cites: [] }];
            sources = [];
            if (streamed) send("reset", {});
            emit(segments[0], []);
          }
        }
      }
    }
  } catch (err) {
    if (abort.signal.aborted) {
      status = "error";
    } else {
      console.error("[chat] answer failed", err);
      status = "error";
      const msg = llmErrorMessage(err);
      if (err instanceof ModelRefusal) console.warn("[chat]", err.message);
      segments = [{ text: msg, cites: [] }];
      sources = [];
      send("error", { error: msg });
    }
  }

  const text = segments.map((s) => s.text).join("");
  const saved = await withTx(async (tx) => {
    const m = await tx.query(
      `INSERT INTO messages(conversation_id, user_id, role, content, segments, status)
       VALUES ($1,$2,'assistant',$3,$4,$5) RETURNING id, role, content, segments, status, created_at AS "createdAt"`,
      [conv.id, userId, text, JSON.stringify(segments), status],
    );
    for (const s of sources) {
      // The document may have been deleted while we were answering; then drop the citation.
      await tx.query(
        `INSERT INTO message_sources(message_id, user_id, document_id, version_id, version, document_name, n, page_start, page_end, cited_text)
         SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10 WHERE EXISTS (SELECT 1 FROM documents WHERE id = $3 AND user_id = $2)`,
        [m.rows[0].id, userId, s.documentId, s.versionId, s.version, s.documentName, s.n, s.pageStart, s.pageEnd, s.citedText],
      );
    }
    await tx.query("UPDATE conversations SET updated_at = now() WHERE id = $1", [conv.id]);
    return m.rows[0];
  });

  if (!res.writableEnded) {
    send("done", { message: { ...saved, sources: sources.map(({ chunkId, versionId, ...s }) => ({ ...s, outdated: false })) } });
    res.end();
  }
});
