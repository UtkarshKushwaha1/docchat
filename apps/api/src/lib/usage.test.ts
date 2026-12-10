import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuotaError } from "./usage.ts";

// Shape of a real Gemini free-tier 429 (ApiError.message embeds the JSON error body).
const perDay = `got status: 429 Too Many Requests. {"error":{"code":429,"message":"You exceeded your current quota. Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash. Please retry in 18h9m.","status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[{"quotaMetric":"generativelanguage.googleapis.com/generate_content_free_tier_requests","quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaDimensions":{"model":"gemini-3.6-flash","location":"global"},"quotaValue":"20"}]},{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"65373s"}]}}`;

test("parseQuotaError reads the daily limit and reset delay from a 429", () => {
  assert.deepEqual(parseQuotaError(perDay), { perDay: true, limit: 20, retrySeconds: 65373 });
  // Same body when it arrives JSON-escaped inside another string.
  assert.deepEqual(parseQuotaError(JSON.stringify(perDay)), { perDay: true, limit: 20, retrySeconds: 65373 });
});

test("parseQuotaError tells per-minute limits apart from daily ones", () => {
  const perMinute = perDay.replace("PerDay", "PerMinute").replace('"65373s"', '"41s"');
  assert.deepEqual(parseQuotaError(perMinute), { perDay: false, limit: 20, retrySeconds: 41 });
  assert.deepEqual(parseQuotaError("503 overloaded"), { perDay: false, limit: null, retrySeconds: null });
});
