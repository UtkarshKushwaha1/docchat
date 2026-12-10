import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { config } from "./config.ts";
import { migrate } from "./db.ts";
import { warmUpEmbeddings } from "./ingest/embed.ts";
import { resumePendingJobs } from "./ingest/pipeline.ts";
import { errorHandler } from "./lib/http.ts";
import { MODELS } from "./lib/llm.ts";
import { usageReport } from "./lib/usage.ts";
import { authRouter, requireAuth } from "./routes/auth.ts";
import { chatRouter } from "./routes/chat.ts";
import { documentsRouter } from "./routes/documents.ts";

async function main() {
  await migrate();

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use("/api/auth", authRouter);
  app.use("/api/documents", requireAuth, documentsRouter);
  app.use("/api/conversations", requireAuth, chatRouter);
  app.get("/api/usage", requireAuth, async (_req, res, next) => {
    try {
      res.json({ usage: await usageReport(MODELS) });
    } catch (err) {
      next(err);
    }
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found." });
  });
  app.use(errorHandler);

  app.listen(config.port, () => console.log(`[api] listening on :${config.port}`));

  // Load the embedding model before the first upload needs it, then pick up interrupted jobs.
  warmUpEmbeddings()
    .catch((err) => console.error("[embed] failed to load model", err))
    .finally(() => void resumePendingJobs());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
