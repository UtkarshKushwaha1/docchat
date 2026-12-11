import assert from "node:assert/strict";
import { test } from "node:test";
import { attempt, ModelTimeout } from "./llm.ts";

test("a model call that never answers is cut off with ModelTimeout and aborted", async () => {
  const a = attempt();
  const hang = new Promise<never>(() => {});
  await assert.rejects(a.race(hang, 50), ModelTimeout);
  assert.equal(a.signal.aborted, true);
  a.done();
});

test("a call that answers in time is not affected", async () => {
  const a = attempt();
  assert.equal(await a.race(Promise.resolve("ok"), 1000), "ok");
  assert.equal(a.signal.aborted, false);
  a.done();
});

test("cancelling the request (user left) aborts the attempt", () => {
  const parent = new AbortController();
  const a = attempt(parent.signal);
  parent.abort();
  assert.equal(a.signal.aborted, true);
  a.done();
});
