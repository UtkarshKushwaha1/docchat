import { query } from "../db.ts";
import { config } from "../config.ts";

/**
 * Gemini usage tracking. The API reports no remaining quota on successful calls, so:
 *  - every successful call is counted here (per model, per Pacific-time day, as Gemini resets daily quotas then);
 *  - a 429 per-day error carries the real limit (quotaValue) and time to reset (retryDelay), which correct the count.
 * Calls made with the same key outside this server are not seen until a 429 reveals them.
 */

const TODAY = "(now() AT TIME ZONE 'America/Los_Angeles')::date";
const NEXT_RESET = "((date_trunc('day', now() AT TIME ZONE 'America/Los_Angeles') + interval '1 day') AT TIME ZONE 'America/Los_Angeles')";

export async function recordSuccess(model: string) {
  await query(
    `INSERT INTO llm_usage (model, day, requests) VALUES ($1, ${TODAY}, 1)
     ON CONFLICT (model, day) DO UPDATE SET requests = llm_usage.requests + 1`,
    [model],
  ).catch((err) => console.warn("[usage] could not record call:", err.message));
}

/** Pulls quota details out of a Gemini 429 error message (JSON, possibly escaped). */
export function parseQuotaError(message: string): { perDay: boolean; limit: number | null; retrySeconds: number | null } {
  const limit = message.match(/quotaValue\\?"\s*:\s*\\?"(\d+)/);
  const retry = message.match(/retryDelay\\?"\s*:\s*\\?"(\d+(?:\.\d+)?)s/);
  return {
    perDay: /per ?day/i.test(message),
    limit: limit ? Number(limit[1]) : null,
    retrySeconds: retry ? Number(retry[1]) : null,
  };
}

/** A per-day 429: the model is out until the reset; its count is at least the limit. */
export async function recordQuotaHit(model: string, limit: number | null, retrySeconds: number | null) {
  await query(
    `INSERT INTO llm_usage (model, day, requests, daily_limit, exhausted_until)
     VALUES ($1, ${TODAY}, COALESCE($2::int, 0), $2::int,
             COALESCE(now() + make_interval(secs => $3::double precision), ${NEXT_RESET}))
     ON CONFLICT (model, day) DO UPDATE SET
       daily_limit = COALESCE($2::int, llm_usage.daily_limit),
       requests = GREATEST(llm_usage.requests, COALESCE($2::int, llm_usage.daily_limit, llm_usage.requests)),
       exhausted_until = EXCLUDED.exhausted_until`,
    [model, limit, retrySeconds],
  ).catch((err) => console.warn("[usage] could not record quota hit:", err.message));
}

/** Models known to be out of today's quota. */
export async function exhaustedModels(): Promise<Set<string>> {
  try {
    const { rows } = await query<{ model: string }>(
      `SELECT model FROM llm_usage WHERE day = ${TODAY}
         AND (exhausted_until > now() OR (daily_limit IS NOT NULL AND requests >= daily_limit))`,
    );
    return new Set(rows.map((r) => r.model));
  } catch {
    return new Set();
  }
}

export interface ModelUsage {
  model: string;
  used: number;
  limit: number;
  /** True once Gemini itself has told us the limit (from a 429); otherwise it's the configured estimate. */
  limitConfirmed: boolean;
  remaining: number;
  exhausted: boolean;
}

export interface UsageReport {
  models: ModelUsage[];
  used: number;
  limit: number;
  remaining: number;
  limitReached: boolean;
  resetsAt: string;
}

export async function usageReport(models: string[]): Promise<UsageReport> {
  const { rows } = await query<{ model: string; requests: number; daily_limit: number | null; exhausted: boolean }>(
    `SELECT model, requests, daily_limit, (exhausted_until IS NOT NULL AND exhausted_until > now()) AS exhausted
       FROM llm_usage WHERE day = ${TODAY} AND model = ANY($1)`,
    [models],
  );
  const reset = await query<{ at: Date }>(`SELECT ${NEXT_RESET} AS at`);
  const byModel = new Map(rows.map((r) => [r.model, r]));
  const list: ModelUsage[] = models.map((model) => {
    const r = byModel.get(model);
    const limit = r?.daily_limit ?? config.geminiDailyLimit;
    const used = Math.min(r?.requests ?? 0, limit);
    const exhausted = Boolean(r?.exhausted) || used >= limit;
    return { model, used, limit, limitConfirmed: r?.daily_limit != null, remaining: exhausted ? 0 : limit - used, exhausted };
  });
  const used = list.reduce((s, m) => s + m.used, 0);
  const limit = list.reduce((s, m) => s + m.limit, 0);
  const remaining = list.reduce((s, m) => s + m.remaining, 0);
  return { models: list, used, limit, remaining, limitReached: remaining === 0, resetsAt: reset.rows[0].at.toISOString() };
}
