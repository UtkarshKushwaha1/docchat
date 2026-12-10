import pgvector from "pgvector/pg";
import { query, withTx } from "../db.ts";
import { summarizeDocument } from "../lib/llm.ts";
import { deleteFile, readFile } from "../lib/storage.ts";
import { chunkDocument, type Chunk } from "./chunk.ts";
import { embedPassages } from "./embed.ts";
import { detectKind, parseDocument } from "./parse.ts";

/**
 * In-process ingestion queue. One version at a time keeps memory predictable
 * (embedding a 300-page PDF is CPU-heavy). On restart, unfinished jobs are re-queued.
 */
const queue: string[] = [];
let running = false;

export function enqueue(versionId: string) {
  queue.push(versionId);
  void drain();
}

export async function resumePendingJobs() {
  const { rows } = await query<{ id: string }>(
    "SELECT id FROM document_versions WHERE status IN ('queued','processing') ORDER BY created_at",
  );
  for (const r of rows) enqueue(r.id);
  if (rows.length) console.log(`[ingest] resumed ${rows.length} pending job(s)`);
}

async function drain() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const id = queue.shift()!;
      try {
        await processVersion(id);
      } catch (err) {
        console.error(`[ingest] version ${id} failed`, err);
        await query("UPDATE document_versions SET status='failed', error=$2, processed_at=now() WHERE id=$1 AND status <> 'superseded'", [
          id,
          err instanceof Error ? err.message : "Processing failed.",
        ]).catch(() => {});
      }
    }
  } finally {
    running = false;
  }
}

function sampleForSummary(chunks: Chunk[], maxChars = 12000): string {
  if (chunks.length === 0) return "";
  const picked: Chunk[] = [];
  let total = 0;
  // Beginning of the document, then evenly spaced excerpts from the rest.
  const step = Math.max(1, Math.floor(chunks.length / 8));
  const order = [0, 1, 2, ...Array.from({ length: chunks.length }, (_, i) => i).filter((i) => i > 2 && i % step === 0)];
  for (const i of new Set(order)) {
    const c = chunks[i];
    if (!c || total + c.content.length > maxChars) continue;
    picked.push(c);
    total += c.content.length;
  }
  return picked.map((c) => (c.pageStart ? `[page ${c.pageStart}]\n${c.content}` : c.content)).join("\n...\n");
}

export type Stage = "parsing" | "chunking" | "embedding" | "summarizing" | "indexing";

/** Live progress shown on the upload screen. Best-effort: a failed update never fails ingestion. */
async function setStage(versionId: string, stage: Stage, progress: number | null = null) {
  await query("UPDATE document_versions SET stage=$2, progress=$3 WHERE id=$1", [versionId, stage, progress]).catch(() => {});
}

async function processVersion(versionId: string) {
  const { rows } = await query(
    `SELECT v.*, d.name AS document_name FROM document_versions v JOIN documents d ON d.id = v.document_id WHERE v.id = $1`,
    [versionId],
  );
  const v = rows[0];
  // Deleted or replaced while waiting in the queue: nothing to do.
  if (!v || v.status === "superseded" || v.status === "ready" || !v.storage_path) return;

  await query("UPDATE document_versions SET status='processing', error=NULL, stage='parsing', progress=NULL WHERE id=$1", [versionId]);
  const started = Date.now();

  const kind = detectKind(v.filename, v.mime_type);
  if (!kind) throw new Error("Unsupported file type.");
  const parsed = await parseDocument(await readFile(v.storage_path), kind);
  await setStage(versionId, "chunking");
  const chunks = chunkDocument(parsed);
  if (chunks.length === 0) throw new Error("No text could be extracted from this file.");

  // The document name is prepended for embedding only, so passages carry their context.
  await setStage(versionId, "embedding", 0);
  let lastReport = 0;
  const vectors = await embedPassages(chunks.map((c) => `${v.document_name}\n${c.content}`), async (done, total) => {
    // Throttle progress writes to about 4 a second.
    if (done < total && Date.now() - lastReport < 250) return;
    lastReport = Date.now();
    await setStage(versionId, "embedding", done / total);
  });

  let overview = null;
  const warnings = [...parsed.warnings];
  await setStage(versionId, "summarizing");
  try {
    overview = await summarizeDocument(v.document_name, sampleForSummary(chunks));
    if (overview?.contains_instructions_to_ai) {
      warnings.push(
        "This document contains text that looks like instructions to an AI assistant. It is treated strictly as content, but review answers drawn from it carefully.",
      );
    }
  } catch (err) {
    // A summary is nice-to-have; indexing must not fail because of it.
    console.warn(`[ingest] summary failed for ${versionId}`, err instanceof Error ? err.message : err);
  }

  await setStage(versionId, "indexing");
  const oldFiles = await withTx(async (tx) => {
    // Lock the document row so a concurrent delete / newer upload serialises with us.
    const doc = await tx.query("SELECT id FROM documents WHERE id = $1 FOR UPDATE", [v.document_id]);
    if (!doc.rowCount) return [];
    const still = await tx.query("SELECT status FROM document_versions WHERE id = $1", [versionId]);
    if (!still.rowCount || still.rows[0].status === "superseded") return [];
    // A newer version finished first: this one must never become searchable.
    const newer = await tx.query(
      "SELECT 1 FROM document_versions WHERE document_id = $1 AND version > $2 AND status = 'ready'",
      [v.document_id, v.version],
    );
    if (newer.rowCount) {
      await tx.query("UPDATE document_versions SET status='superseded', storage_path=NULL WHERE id=$1", [versionId]);
      return [v.storage_path];
    }

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      await tx.query(
        `INSERT INTO chunks(user_id, document_id, version_id, idx, page_start, page_end, content, embedding)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [v.user_id, v.document_id, versionId, c.idx, c.pageStart, c.pageEnd, c.content, pgvector.toSql(vectors[i])],
      );
    }
    await tx.query(
      `UPDATE document_versions SET status='ready', stage=NULL, progress=NULL, page_count=$2, chunk_count=$3, summary=$4,
         suggested_questions=$5, warnings=$6, processed_at=now() WHERE id=$1`,
      [
        versionId,
        parsed.pageCount,
        chunks.length,
        overview?.summary ?? null,
        JSON.stringify(overview?.suggested_questions ?? []),
        JSON.stringify(warnings),
      ],
    );

    // Atomic switch-over: the new version becomes the only searchable one, and every
    // older version loses its chunks and file in the same transaction.
    const older = await tx.query<{ id: string; storage_path: string | null }>(
      `SELECT id, storage_path FROM document_versions WHERE document_id = $1 AND id <> $2 AND version < $3 AND status <> 'superseded'`,
      [v.document_id, versionId, v.version],
    );
    const olderIds = older.rows.map((r) => r.id);
    if (olderIds.length) {
      await tx.query("DELETE FROM chunks WHERE version_id = ANY($1)", [olderIds]);
      await tx.query(
        "UPDATE document_versions SET status='superseded', storage_path=NULL, summary=NULL, suggested_questions=NULL WHERE id = ANY($1)",
        [olderIds],
      );
    }
    await tx.query("UPDATE documents SET current_version_id=$2, updated_at=now() WHERE id=$1", [v.document_id, versionId]);
    return older.rows.map((r) => r.storage_path);
  });
  for (const f of oldFiles) await deleteFile(f);

  console.log(`[ingest] version ${versionId}: ${chunks.length} chunks in ${Date.now() - started}ms`);
}
