import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteInPassage, verifyAnswer } from "./answer.ts";
import type { RetrievedChunk } from "./retrieve.ts";

const chunk = (id: string, content: string, page = 1): RetrievedChunk => ({
  id, documentId: "d1", documentName: "Policy", versionId: "v1", version: 1, idx: 0,
  pageStart: page, pageEnd: page, content, similarity: 0.8, score: 1,
});

test("quoteInPassage tolerates case, whitespace, typographic quotes and table pipes", () => {
  const p = "Region | Hotel cap | Meals\nEurope | 220 | 70\nAlcohol is “never” reimbursed.";
  assert.ok(quoteInPassage("Europe | 220 | 70", p));
  assert.ok(quoteInPassage("europe 220 70", p));
  assert.ok(quoteInPassage('alcohol is "never"  reimbursed', p));
  assert.ok(quoteInPassage("Region ... Alcohol is", p));
  assert.ok(!quoteInPassage("Europe | 250 | 70", p), "a changed number must not match");
  assert.ok(!quoteInPassage("Alcohol ... Region", p), "ellipsis parts must be in order");
  assert.ok(!quoteInPassage("..", p));
});

test("verifyAnswer keeps verified citations and drops unsupported claims", () => {
  const chunks = [chunk("c1", "The hotel cap in Europe is 220 EUR per night.", 3), chunk("c2", "Meals are capped at 70 EUR.", 4)];
  const r = verifyAnswer(
    {
      found: true,
      segments: [
        { text: "Hotels in Europe are capped at 220 EUR per night.", citations: [{ passage: 1, quote: "hotel cap in Europe is 220 EUR" }] },
        { text: "Taxis are unlimited.", citations: [{ passage: 2, quote: "Taxis are unlimited" }] },
        { text: "Meals are capped at 70 EUR.", citations: [{ passage: 2, quote: "Meals are capped at 70 EUR." }, { passage: 9, quote: "x" }] },
        { text: "\\n- Also see page 4.", citations: [] },
      ],
    },
    chunks,
  );
  assert.equal(r.rejectedCitations, 2);
  assert.deepEqual(r.segments.map((s) => [s.text, s.cites]), [
    ["Hotels in Europe are capped at 220 EUR per night.", [1]],
    [" Meals are capped at 70 EUR.", [2]],
    ["\n- Also see page 4.", []],
  ]);
  assert.deepEqual(r.sources.map((s) => [s.n, s.chunkId, s.pageStart]), [[1, "c1", 3], [2, "c2", 4]]);
});

test("verifyAnswer reuses a source number for the same passage and quote", () => {
  const chunks = [chunk("c1", "Notice period is 30 days.")];
  const cite = [{ passage: 1, quote: "Notice period is 30 days" }];
  const r = verifyAnswer({ found: true, segments: [{ text: "A.", citations: cite }, { text: "B.", citations: cite }] }, chunks);
  assert.equal(r.sources.length, 1);
  assert.deepEqual(r.segments.map((s) => s.cites), [[1], [1]]);
});
