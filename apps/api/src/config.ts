import path from "node:path";

function required(name: string, fallbackForDev?: string): string {
  const v = process.env[name];
  if (v) return v;
  if (fallbackForDev !== undefined && process.env.NODE_ENV !== "production") return fallbackForDev;
  throw new Error(`Missing required environment variable ${name}`);
}

if (!process.env.GEMINI_API_KEY) {
  const msg = "GEMINI_API_KEY is not set. Add it to .env (see .env.example).";
  if (process.env.NODE_ENV === "production") throw new Error(msg);
  console.warn(`[config] ${msg} Questions and summaries will fail until it is set.`);
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL", "postgres://docchat:docchat@localhost:54329/docchat"),
  jwtSecret: required("JWT_SECRET", "dev-only-secret-do-not-use-in-production"),
  geminiApiKey: process.env.GEMINI_API_KEY,
  geminiModel: process.env.GEMINI_MODEL ?? "gemini-3.8-flash",
  /** Comma-separated; used only while the primary model is overloaded. */
  geminiFallbackModels: (process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.7-flash,gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite").split(",").map((m) => m.trim()).filter(Boolean),
  /** Assumed free-tier requests per model per day until a 429 from Gemini reports the real limit. */
  geminiDailyLimit: Number(process.env.GEMINI_DAILY_LIMIT ?? 20),
  storageDir: path.resolve(process.env.STORAGE_DIR ?? "./storage"),
  modelCacheDir: path.resolve(process.env.MODEL_CACHE_DIR ?? "./.model-cache"),
  /** Below this cosine similarity for the best passage, we refuse to answer without calling the LLM. */
  minSimilarity: Number(process.env.MIN_SIMILARITY ?? 0.5),
  maxUploadBytes: 30 * 1024 * 1024,
  secureCookies: process.env.COOKIE_SECURE === "true",
};
