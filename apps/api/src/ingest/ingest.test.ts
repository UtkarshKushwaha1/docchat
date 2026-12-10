import assert from "node:assert/strict";
import { test } from "node:test";
import { keywordQuery } from "../rag/retrieve.ts";
import { chunkDocument } from "./chunk.ts";
import { htmlToLines, layoutLines, type ParsedDocument } from "./parse.ts";

const item = (str: string, x: number, y: number, w = str.length * 5) => ({ str, x, y, w, h: 10 });

test("layoutLines keeps table columns apart and rows together", () => {
  const lines = layoutLines([
    item("Region", 60, 700),
    item("Hotel cap", 190, 700),
    item("Meals", 320, 700),
    item("Europe", 60, 682),
    item("220", 190, 682),
    item("70", 320, 682),
    item("Alcohol is never", 60, 650),
    item("reimbursed.", 143, 650),
  ]);
  assert.deepEqual(
    lines.map((l) => [l.text, l.isTableRow]),
    [
      ["Region | Hotel cap | Meals", true],
      ["Europe | 220 | 70", true],
      ["Alcohol is never reimbursed.", false],
    ],
  );
});

test("htmlToLines turns DOCX tables into pipe rows", () => {
  const lines = htmlToLines(
    "<h1>Fees</h1><p>Intro &amp; scope</p><table><tr><td>Plan</td><td>Price</td></tr><tr><td>Pro</td><td>$10</td></tr></table>",
  );
  assert.deepEqual(
    lines.map((l) => l.text),
    ["## Fees", "Intro & scope", "Plan | Price", "Pro | $10"],
  );
  assert.equal(lines[3].isTableRow, true);
});

test("chunks never split a line and repeat the table header when a chunk starts mid-table", () => {
  const rows = Array.from({ length: 80 }, (_, i) => ({ text: `Item ${i} | ${i * 3} | ${"x".repeat(20)}`, isTableRow: true }));
  const doc: ParsedDocument = {
    pages: [{ page: 1, lines: [{ text: "Code | Qty | Notes", isTableRow: true }, ...rows] }],
    pageCount: 1,
    warnings: [],
  };
  const chunks = chunkDocument(doc);
  assert.ok(chunks.length > 1);
  for (const c of chunks) {
    assert.ok(c.content.startsWith("Code | Qty | Notes"), `chunk ${c.idx} lacks the header`);
    for (const line of c.content.split("\n")) assert.match(line, /^(Code|Item \d+) \| /);
  }
  // Every row appears in some chunk.
  for (const r of rows) assert.ok(chunks.some((c) => c.content.includes(r.text)));
});

test("chunks prefer page boundaries so citations point at one page", () => {
  const para = "This is a sentence about the policy. ".repeat(10);
  const doc: ParsedDocument = {
    pages: [
      { page: 1, lines: [{ text: para, isTableRow: false }] },
      { page: 2, lines: [{ text: para, isTableRow: false }] },
    ],
    pageCount: 2,
    warnings: [],
  };
  const chunks = chunkDocument(doc);
  assert.deepEqual(
    chunks.map((c) => [c.pageStart, c.pageEnd]),
    [
      [1, 1],
      [2, 2],
    ],
  );
});

test("keywordQuery builds a safe OR query without stopwords or operators", () => {
  assert.equal(keywordQuery("What is the hotel cap in Europe?"), "hotel | cap | europe");
  assert.equal(keywordQuery("Section 4.2 & clause 'B-7' !"), "section | 4 | 2 | clause | b | 7");
  assert.equal(keywordQuery("what is the"), null);
});
