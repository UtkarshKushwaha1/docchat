import mammoth from "mammoth";

/**
 * A parsed document is a list of pages, each a list of lines.
 * Lines whose cells were visually separated into columns are flagged as table rows and
 * rendered as "cell | cell | cell" so a row stays readable (and citable) as one unit.
 */
export interface ParsedLine {
  text: string;
  isTableRow: boolean;
}
export interface ParsedPage {
  /** 1-based page number, or null for formats without pages (DOCX, TXT). */
  page: number | null;
  lines: ParsedLine[];
}
export interface ParsedDocument {
  pages: ParsedPage[];
  pageCount: number | null;
  warnings: string[];
}

export const SUPPORTED_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "text/markdown": "txt",
};

export function detectKind(filename: string, mime: string): "pdf" | "docx" | "txt" | null {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (["txt", "md", "markdown", "csv"].includes(ext)) return "txt";
  return null;
}

export async function parseDocument(buf: Buffer, kind: "pdf" | "docx" | "txt"): Promise<ParsedDocument> {
  if (kind === "pdf") return parsePdf(buf);
  if (kind === "docx") return parseDocx(buf);
  return parseText(buf.toString("utf8"));
}

// ---------- PDF ----------

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

async function parsePdf(buf: Buffer): Promise<ParsedDocument> {
  // Magic bytes check: refuse things that merely claim to be PDFs.
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("This file is not a valid PDF.");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  const doc = await task.promise;

  const pages: ParsedPage[] = [];
  let emptyPages = 0;
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items: Item[] = [];
      for (const it of content.items as any[]) {
        if (typeof it.str !== "string" || !it.str.trim()) continue;
        const [, , , d, e, f] = it.transform as number[];
        items.push({ str: it.str, x: e, y: f, w: it.width ?? 0, h: Math.abs(it.height || d || 10) });
      }
      const lines = layoutLines(items);
      if (lines.length === 0) emptyPages++;
      pages.push({ page: p, lines });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }

  const warnings: string[] = [];
  if (emptyPages === doc.numPages) {
    throw new Error(
      "No text could be extracted. This looks like a scanned PDF (images of text), which this version does not support (no OCR).",
    );
  }
  if (emptyPages > 0) {
    warnings.push(
      `${emptyPages} of ${doc.numPages} pages had no extractable text (probably scanned images or figures). Questions about those pages can't be answered.`,
    );
  }
  return { pages, pageCount: doc.numPages, warnings };
}

/**
 * Rebuild reading-order lines from positioned text fragments.
 * Fragments on the same baseline form a line; a horizontal gap much wider than a space
 * means a new column, which we keep as " | " so table rows survive extraction.
 */
export function layoutLines(items: Item[]): ParsedLine[] {
  if (items.length === 0) return [];
  // PDF y grows upwards: sort top-to-bottom, then left-to-right.
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Item[][] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    const tolerance = Math.max(2, Math.min(it.h, row?.[0]?.h ?? it.h) * 0.5);
    if (row && Math.abs(row[0].y - it.y) <= tolerance) row.push(it);
    else rows.push([it]);
  }

  const lines: ParsedLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let text = "";
    let cells = 1;
    let prevEnd: number | null = null;
    for (const it of row) {
      if (prevEnd !== null) {
        const gap = it.x - prevEnd;
        const charW = it.h * 0.5;
        if (gap > charW * 3) {
          text += " | ";
          cells++;
        } else if (gap > charW * 0.15 && !text.endsWith(" ") && !it.str.startsWith(" ")) {
          text += " ";
        }
      }
      text += it.str;
      prevEnd = it.x + it.w;
    }
    const clean = text.replace(/\s+/g, " ").trim();
    if (clean) lines.push({ text: clean, isTableRow: cells >= 3 });
  }
  return lines;
}

// ---------- DOCX ----------

async function parseDocx(buf: Buffer): Promise<ParsedDocument> {
  const { value: html } = await mammoth.convertToHtml({ buffer: buf });
  const lines = htmlToLines(html);
  if (lines.length === 0) throw new Error("The document appears to be empty.");
  return { pages: [{ page: null, lines }], pageCount: null, warnings: [] };
}

function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function stripTags(s: string) {
  return decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export function htmlToLines(html: string): ParsedLine[] {
  const lines: ParsedLine[] = [];
  // Tables first: each <tr> becomes one "a | b | c" row.
  const parts = html.split(/(<table[\s\S]*?<\/table>)/g);
  for (const part of parts) {
    if (part.startsWith("<table")) {
      for (const tr of part.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
        const cells = (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/g) ?? []).map(stripTags);
        if (cells.some(Boolean)) lines.push({ text: cells.join(" | "), isTableRow: true });
      }
    } else {
      for (const block of part.split(/<\/(?:p|h[1-6]|li)>/)) {
        const isHeading = /<h[1-6]/.test(block);
        const text = stripTags(block);
        if (text) lines.push({ text: isHeading ? `## ${text}` : text, isTableRow: false });
      }
    }
  }
  return lines;
}

// ---------- Plain text / Markdown ----------

function parseText(text: string): ParsedDocument {
  if (text.includes("\u0000")) throw new Error("This file looks binary, not text.");
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim())
    .map((l) => ({ text: l, isTableRow: (l.match(/\|/g)?.length ?? 0) >= 2 || (l.match(/\t/g)?.length ?? 0) >= 2 }));
  if (lines.length === 0) throw new Error("The document appears to be empty.");
  return { pages: [{ page: null, lines }], pageCount: null, warnings: [] };
}
