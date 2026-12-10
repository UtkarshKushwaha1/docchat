-- Gemini calls per model per quota day. Gemini sends no "remaining" count on success,
-- so the server counts its own calls and corrects the count from 429 quota errors.
CREATE TABLE llm_usage (
  model text NOT NULL,
  day date NOT NULL,                 -- quota day in Pacific time (when Gemini's daily quotas reset)
  requests integer NOT NULL DEFAULT 0,
  daily_limit integer,               -- learned from a 429's quotaValue; NULL = not yet known
  exhausted_until timestamptz,       -- set from a per-day 429's retryDelay
  PRIMARY KEY (model, day)
);
