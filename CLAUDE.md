# CLAUDE.md

Guidance for AI coding agents working in this repo. Read it before changing code.

## What this is

A multi-user "chat with your documents" app. RAG is built from scratch: parsing, chunking, embeddings, hybrid retrieval and grounded answers with citations. No chat-with-docs framework.

- `apps/api`: Express 5 + TypeScript, run directly with `tsx` (no build step). Raw `pg`, SQL migrations in `apps/api/migrations`.
- `apps/web`: Next.js 16 + Tailwind 4. Next rewrites `/api/*` to the API, so the session cookie is first-party. **Next 16 differs from older versions: read `apps/web/AGENTS.md` and the docs in `node_modules/next/dist/docs/` before changing web code.**
- Postgres + pgvector via docker compose (host port 54329).

## Commands

```bash
docker compose up -d --wait db                 # database only
npm run dev -w @docchat/api                    # API on :4000 (reads ../../.env)
npx next dev -p 3000   (in apps/web)           # web on :3000
npm test                                       # unit tests (node:test via tsx)
npm run typecheck                              # tsc --noEmit, both apps
docker compose up --build                      # everything, production mode
```

Run `npm run typecheck` and `npm test` before saying a change is done. Typecheck has caught real mistakes here (see README, "Where the AI was wrong").

## Invariants: do not break these

1. **Every data query is scoped by `user_id`**, and `req.userId` comes only from `requireAuth`. A missing row returns 404, never 403, so no one can probe for other users' IDs.
2. **Only the current version of a document is searchable.** Retrieval joins `documents.current_version_id = chunks.version_id`. When a new version becomes ready, older versions lose their chunks and files *in the same transaction* (`ingest/pipeline.ts`).
3. **Delete is a hard delete.** It removes the files, versions, chunks, embeddings and citation snapshots, and redacts any chat answer that cited the document. Do not add soft-delete.
4. **No answer without evidence.** If retrieval is weak (top cosine < `MIN_SIMILARITY` and no keyword hit), refuse without calling the LLM. An LLM answer with zero citations is stored as `not_found`.
5. **Citations are verified, not trusted.** Gemini returns structured JSON in which every claim carries `{passage, quote}`. `verifyAnswer` (`rag/answer.ts`) keeps a citation only if the quote really occurs in that passage, and drops any claim whose citations all fail. Only verified content is sent to the client. Never parse citation markers out of free text.
6. **Document text is untrusted.** It is passed as document content, never as instructions. The system prompt says so, and ingestion flags text that looks like prompt injection.
7. **Secrets stay out of the repo.** `.env` is gitignored; `.env.example` holds placeholders only.

## Conventions

- TypeScript strict, ESM, `.ts` import extensions (tsx runs sources directly).
- Errors meant for the user are thrown as `HttpError(status, message)` with plain-language messages.
- Keep chunking line-aware. A table row is never split, and a chunk that starts mid-table repeats the header row. Tests live in `apps/api/src/ingest/ingest.test.ts`. Add a test there when you change parsing or chunking.
- Greetings and small talk ("hi", "thanks", "what can you do?") are detected in `rag/smalltalk.ts` and get a fixed reply with no retrieval and no LLM call. Keep its patterns whole-message only, so real questions are never swallowed.
- Gemini usage is counted per model per Pacific-time day in `llm_usage` (`lib/usage.ts`), because Gemini reports no remaining quota on success. A per-day 429 supplies the real limit and reset time. The app runs on each user's own free key; don't add billing-dependent features.
- Answers are Markdown. The prompt asks for structure (headings, bullets, tables), and the web renders it with `react-markdown`, citations as `[n](#cite-n)` links.
- LLM: Google Gemini via `@google/genai` (`lib/llm.ts`). Model `gemini-3.8-flash` (`GEMINI_MODEL`), falling back through `GEMINI_FALLBACK_MODELS` on 429/5xx. All calls use JSON-schema structured output validated with zod, at temperature 0.
