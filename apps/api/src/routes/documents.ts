import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { config } from "../config.ts";
import { query, withTx } from "../db.ts";
import { enqueue } from "../ingest/pipeline.ts";
import { detectKind } from "../ingest/parse.ts";
import { HttpError, uuidParam } from "../lib/http.ts";
import { deleteFile, readFile, saveFile, sha256 } from "../lib/storage.ts";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });
const uploadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });

export const documentsRouter = Router();

const VERSION_COLUMNS = `v.id, v.version, v.filename, v.size_bytes::int AS "sizeBytes", v.status, v.error,
  v.page_count AS "pageCount", v.chunk_count AS "chunkCount", v.summary,
  v.suggested_questions AS "suggestedQuestions", v.warnings, v.stage, v.progress, v.created_at AS "createdAt", v.processed_at AS "processedAt"`;

async function loadDocuments(userId: string, documentId?: string) {
  const { rows: docs } = await query(
    `SELECT id, name, current_version_id AS "currentVersionId", created_at AS "createdAt", updated_at AS "updatedAt"
     FROM documents WHERE user_id = $1 ${documentId ? "AND id = $2" : ""} ORDER BY updated_at DESC`,
    documentId ? [userId, documentId] : [userId],
  );
  if (!docs.length) return [];
  const { rows: versions } = await query(
    `SELECT v.document_id AS "documentId", ${VERSION_COLUMNS}
     FROM document_versions v WHERE v.user_id = $1 AND v.document_id = ANY($2) ORDER BY v.version DESC`,
    [userId, docs.map((d) => d.id)],
  );
  return docs.map((d) => {
    const vs = versions.filter((v) => v.documentId === d.id).map(({ documentId, ...v }) => v);
    return {
      ...d,
      current: vs.find((v) => v.id === d.currentVersionId) ?? null,
      // Newest upload that hasn't become current yet (processing, or failed).
      pending: vs.find((v) => v.id !== d.currentVersionId && v.status !== "superseded" && v.version > (vs.find((x) => x.id === d.currentVersionId)?.version ?? 0)) ?? null,
      versions: vs,
    };
  });
}

documentsRouter.get("/", async (req, res) => {
  res.json({ documents: await loadDocuments(req.userId!) });
});

documentsRouter.get("/:id", async (req, res) => {
  const [doc] = await loadDocuments(req.userId!, uuidParam(req, "id"));
  if (!doc) throw new HttpError(404, "Document not found.");
  res.json({ document: doc });
});

/**
 * Upload a new document, or a new version of an existing one (field `replaceDocumentId`).
 * Processing happens in the background; poll GET /documents to see status.
 */
documentsRouter.post("/", uploadLimiter, upload.single("file"), async (req, res) => {
  const userId = req.userId!;
  const file = req.file;
  if (!file) throw new HttpError(400, "Choose a file to upload.");
  // Multer decodes multipart filenames as latin1; recover UTF-8 names.
  const filename = Buffer.from(file.originalname, "latin1").toString("utf8").slice(0, 255);
  const kind = detectKind(filename, file.mimetype);
  if (!kind) throw new HttpError(415, "Unsupported file type. Upload a PDF, DOCX, TXT or Markdown file.");
  if (file.size === 0) throw new HttpError(400, "The file is empty.");

  const hash = sha256(file.buffer);
  const replaceId = typeof req.body?.replaceDocumentId === "string" && req.body.replaceDocumentId ? req.body.replaceDocumentId : null;
  if (replaceId && !/^[0-9a-f-]{36}$/i.test(replaceId)) throw new HttpError(400, "Invalid document id.");

  const storagePath = await saveFile(userId, file.buffer);
  try {
    const { documentId, versionId, supersededFiles } = await withTx(async (tx) => {
      let documentId: string;
      let nextVersion = 1;
      const supersededFiles: (string | null)[] = [];
      if (replaceId) {
        const doc = await tx.query("SELECT id FROM documents WHERE id = $1 AND user_id = $2 FOR UPDATE", [replaceId, userId]);
        if (!doc.rowCount) throw new HttpError(404, "Document not found.");
        documentId = replaceId;
        const latest = await tx.query(
          `SELECT sha256, version, status FROM document_versions WHERE document_id = $1 ORDER BY version DESC LIMIT 1`,
          [documentId],
        );
        if (latest.rows[0]?.sha256 === hash && latest.rows[0]?.status !== "failed") {
          throw new HttpError(409, "This file is identical to the latest version of the document.");
        }
        nextVersion = (latest.rows[0]?.version ?? 0) + 1;
        // Earlier uploads still waiting in the queue are now pointless; drop them.
        const stale = await tx.query(
          `UPDATE document_versions SET status='superseded' WHERE document_id = $1 AND status IN ('queued','processing','failed')
           RETURNING storage_path`,
          [documentId],
        );
        supersededFiles.push(...stale.rows.map((r) => r.storage_path));
        await tx.query(
          "UPDATE document_versions SET storage_path = NULL WHERE document_id = $1 AND status = 'superseded'",
          [documentId],
        );
        await tx.query("UPDATE documents SET updated_at = now() WHERE id = $1", [documentId]);
      } else {
        const doc = await tx.query("INSERT INTO documents(user_id, name) VALUES ($1, $2) RETURNING id", [userId, filename]);
        documentId = doc.rows[0].id;
      }
      const ver = await tx.query(
        `INSERT INTO document_versions(document_id, user_id, version, filename, mime_type, size_bytes, sha256, storage_path, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'queued') RETURNING id`,
        [documentId, userId, nextVersion, filename, file.mimetype, file.size, hash, storagePath],
      );
      return { documentId, versionId: ver.rows[0].id as string, supersededFiles };
    });
    for (const f of supersededFiles) await deleteFile(f);
    enqueue(versionId);
    const [doc] = await loadDocuments(userId, documentId);
    res.status(201).json({ document: doc });
  } catch (err) {
    await deleteFile(storagePath);
    throw err;
  }
});

documentsRouter.get("/:id/file", async (req, res) => {
  const { rows } = await query(
    `SELECT v.filename, v.mime_type, v.storage_path FROM documents d
     JOIN document_versions v ON v.id = d.current_version_id
     WHERE d.id = $1 AND d.user_id = $2`,
    [uuidParam(req, "id"), req.userId],
  );
  if (!rows[0]?.storage_path) throw new HttpError(404, "File not found.");
  const data = await readFile(rows[0].storage_path);
  res.setHeader("Content-Type", rows[0].mime_type === "application/pdf" ? "application/pdf" : "application/octet-stream");
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(rows[0].filename)}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(data);
});

/**
 * Hard delete. Removes the file(s), every chunk and embedding, every citation snapshot, and
 * blanks out any chat answer that quoted the document. Nothing derived from it survives.
 */
documentsRouter.delete("/:id", async (req, res) => {
  const userId = req.userId!;
  const id = uuidParam(req, "id");
  const files = await withTx(async (tx) => {
    const doc = await tx.query("SELECT id FROM documents WHERE id = $1 AND user_id = $2 FOR UPDATE", [id, userId]);
    if (!doc.rowCount) throw new HttpError(404, "Document not found.");
    await tx.query(
      `UPDATE messages SET content = '', segments = NULL, status = 'redacted'
       WHERE user_id = $2 AND id IN (SELECT message_id FROM message_sources WHERE document_id = $1)`,
      [id, userId],
    );
    const paths = await tx.query("SELECT storage_path FROM document_versions WHERE document_id = $1", [id]);
    // Cascades to document_versions, chunks and message_sources.
    await tx.query("DELETE FROM documents WHERE id = $1", [id]);
    return paths.rows.map((r) => r.storage_path as string | null);
  });
  for (const f of files) await deleteFile(f);
  res.json({ ok: true });
});
