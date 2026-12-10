import type { ParsedDocument } from "./parse.ts";

export interface Chunk {
  idx: number;
  pageStart: number | null;
  pageEnd: number | null;
  content: string;
}

const TARGET_CHARS = 1400;
const OVERLAP_CHARS = 200;
/** Pages with less text than this are merged with the next page instead of becoming a tiny chunk. */
const MIN_CHUNK_CHARS = 200;
/** A single line longer than this (e.g. an unbroken paragraph) is split on sentence boundaries. */
const MAX_LINE_CHARS = 1800;

interface Line {
  text: string;
  page: number | null;
  isTableRow: boolean;
  /** For table rows: the first row of the table this row belongs to (its header). */
  tableHeader?: string;
}

function splitLongLine(text: string): string[] {
  if (text.length <= MAX_LINE_CHARS) return [text];
  const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && cur.length + s.length > TARGET_CHARS) {
      out.push(cur.trim());
      cur = "";
    }
    // A single "sentence" that is still too long gets hard-split.
    if (s.length > MAX_LINE_CHARS) {
      for (let i = 0; i < s.length; i += TARGET_CHARS) out.push(s.slice(i, i + TARGET_CHARS).trim());
      continue;
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Line-aware chunking:
 * - never splits a line (so a table row is never cut in half),
 * - carries a small overlap of trailing lines into the next chunk,
 * - when a chunk starts in the middle of a table, repeats the table's header row,
 *   so "Q3 | 4.2 | 5.1" still means something on its own.
 */
export function chunkDocument(doc: ParsedDocument): Chunk[] {
  const lines: Line[] = [];
  for (const page of doc.pages) {
    let header: string | undefined;
    let prevWasTable = false;
    for (const l of page.lines) {
      if (l.isTableRow) {
        if (!prevWasTable) header = l.text;
        for (const piece of splitLongLine(l.text)) lines.push({ text: piece, page: page.page, isTableRow: true, tableHeader: header });
      } else {
        header = undefined;
        for (const piece of splitLongLine(l.text)) lines.push({ text: piece, page: page.page, isTableRow: false });
      }
      prevWasTable = l.isTableRow;
    }
  }

  const chunks: Chunk[] = [];
  let cur: Line[] = [];
  let curLen = 0;
  /** Lines in `cur` that are not overlap carried from the previous chunk. */
  let fresh = 0;

  const flush = () => {
    if (cur.length === 0) return;
    const first = cur[0];
    let content = cur.map((l) => l.text).join("\n");
    if (first.isTableRow && first.tableHeader && first.tableHeader !== first.text) {
      content = `${first.tableHeader}\n${content}`;
    }
    const pages = cur.map((l) => l.page).filter((p): p is number => p !== null);
    chunks.push({
      idx: chunks.length,
      pageStart: pages.length ? Math.min(...pages) : null,
      pageEnd: pages.length ? Math.max(...pages) : null,
      content,
    });
    // Overlap: keep trailing lines totalling ~OVERLAP_CHARS for the next chunk.
    const keep: Line[] = [];
    let keptLen = 0;
    for (let i = cur.length - 1; i >= 1 && keptLen < OVERLAP_CHARS; i--) {
      keep.unshift(cur[i]);
      keptLen += cur[i].text.length;
    }
    cur = keptLen <= OVERLAP_CHARS * 2 ? keep : [];
    curLen = cur.reduce((n, l) => n + l.text.length + 1, 0);
    fresh = 0;
  };

  for (const line of lines) {
    const prev = cur[cur.length - 1];
    if (prev && prev.page !== line.page && curLen >= MIN_CHUNK_CHARS) {
      // Prefer page boundaries so a citation points at one page; no overlap across pages.
      flush();
      cur = [];
      curLen = 0;
    } else if (curLen > 0 && curLen + line.text.length > TARGET_CHARS) flush();
    cur.push(line);
    curLen += line.text.length + 1;
    fresh++;
  }
  // Avoid emitting a final chunk that is only overlap from the previous one.
  // (Counted, not text-matched: identical text on a later page is still new content.)
  if (fresh > 0) flush();
  return chunks;
}
