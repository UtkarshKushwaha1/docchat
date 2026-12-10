import pgvector from "pgvector/pg";
import { withTx } from "../db.ts";
import { embedQuery } from "../ingest/embed.ts";

export interface RetrievedChunk {
  id: string;
  documentId: string;
  documentName: string;
  versionId: string;
  version: number;
  idx: number;
  pageStart: number | null;
  pageEnd: number | null;
  content: string;
  similarity: number;
  score: number;
}

export interface RetrievalResult {
  chunks: RetrievedChunk[];
  topSimilarity: number;
  keywordHits: number;
}

const CANDIDATES = 40;
const FINAL_K = 10;
const RRF_K = 60;

const STOPWORDS = new Set(
  "a an and are as at be by can do does for from has have how i in is it its me my of on or our should that the their them there these this to was we what when where which who why will with you your".split(" "),
);

/** OR-of-terms full-text query: exact terms (IDs, numbers, names) that embeddings tend to blur. */
export function keywordQuery(question: string): string | null {
  const terms = (question.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.\-_]*/gu) ?? [])
    .map((t) => t.replace(/[.\-_]+$/, ""))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, " ").trim())
    .filter(Boolean)
    .flatMap((t) => t.split(/\s+/));
  const unique = [...new Set(terms)].slice(0, 24);
  return unique.length ? unique.join(" | ") : null;
}

/**
 * Hybrid retrieval over the user's *current* document versions only.
 * Every query is filtered by user_id and joined on documents.current_version_id,
 * so another user's data or a superseded version can never be returned.
 */
export async function retrieve(userId: string, question: string, documentIds?: string[]): Promise<RetrievalResult> {
  const qvec = pgvector.toSql(await embedQuery(question));
  const kw = keywordQuery(question);
  const docFilter = documentIds?.length ? "AND c.document_id = ANY($3)" : "";
  const params: unknown[] = [userId, qvec];
  if (documentIds?.length) params.push(documentIds);

  const select = `c.id, c.document_id AS "documentId", d.name AS "documentName", c.version_id AS "versionId",
    v.version, c.idx, c.page_start AS "pageStart", c.page_end AS "pageEnd", c.content,
    1 - (c.embedding <=> $2) AS similarity`;
  const from = `FROM chunks c
    JOIN documents d ON d.id = c.document_id AND d.current_version_id = c.version_id AND d.user_id = $1
    JOIN document_versions v ON v.id = c.version_id AND v.status = 'ready'
    WHERE c.user_id = $1 ${docFilter}`;

  return withTx(async (tx) => {
    // HNSW + a user filter: let pgvector keep scanning until it finds enough matching rows.
    await tx.query("SET LOCAL hnsw.ef_search = 200");
    await tx.query("SET LOCAL hnsw.iterative_scan = relaxed_order");
    const vector = await tx.query<RetrievedChunk>(
      `SELECT ${select} ${from} ORDER BY c.embedding <=> $2 LIMIT ${CANDIDATES}`,
      params,
    );
    let keyword: RetrievedChunk[] = [];
    if (kw) {
      const kwParam = params.length + 1;
      keyword = (
        await tx.query<RetrievedChunk>(
          `SELECT ${select} ${from} AND c.tsv @@ to_tsquery('english', $${kwParam})
           ORDER BY ts_rank_cd(c.tsv, to_tsquery('english', $${kwParam})) DESC LIMIT ${CANDIDATES}`,
          [...params, kw],
        )
      ).rows;
    }

    // Reciprocal rank fusion of the two lists.
    const fused = new Map<string, RetrievedChunk>();
    const add = (list: RetrievedChunk[]) =>
      list.forEach((c, rank) => {
        const prev = fused.get(c.id);
        const score = (prev?.score ?? 0) + 1 / (RRF_K + rank + 1);
        fused.set(c.id, { ...c, similarity: Number(c.similarity), score });
      });
    add(vector.rows);
    add(keyword);

    const chunks = [...fused.values()].sort((a, b) => b.score - a.score).slice(0, FINAL_K);
    const topSimilarity = vector.rows.length ? Number(vector.rows[0].similarity) : 0;
    return { chunks, topSimilarity, keywordHits: keyword.length };
  });
}
