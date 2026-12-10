# DocChat: chat with your documents, with sources

Sign up, upload PDFs, Word files or text, and ask questions. Every answer cites the exact passage and page it came from. If the documents don't say, the app says so instead of guessing.

## Run it

This is a free prototype: it runs on Gemini's free tier, and each person running it uses **their own** Gemini API key. No key is included in the repo.

You need:
- **Docker**
- **A free Google Gemini API key.** Create one at [Google AI Studio](https://aistudio.google.com/apikey); no billing is needed.

```bash
cp .env.example .env
# In .env, set:
#   GEMINI_API_KEY=<your key>
#   JWT_SECRET=<any long random string, e.g. from: openssl rand -hex 32>
docker compose up --build
```

A free key allows roughly 20 requests per model per day. The app falls back through six Flash models, so that is enough to try it, but heavy use can exhaust the day's quota. You then see "daily quota used up" in the chat; documents and search keep working, and answers resume when the quota resets.

Open http://localhost:3000 and create an account. The first build downloads the embedding model into the image, which takes a few minutes.

**Local development** (hot reload):

```bash
npm install
docker compose up -d --wait db
npm run dev -w @docchat/api            # API on :4000
cd apps/web && npx next dev -p 3000    # web on :3000
npm test && npm run typecheck
```

## How it works

```
upload ─► parse (pdfjs / mammoth) ─► line-aware chunks ─► local embeddings (bge-small) ─► Postgres + pgvector
                                                       └► Gemini: summary + suggested questions

question ─► hybrid search (vector + full-text, RRF) over *your current* versions only
         ─► weak match? ──yes──► "Not found in your documents" (no LLM call)
         └► no ─► Gemini: JSON answer, every claim = {passage, verbatim quote}
                   ─► streamed; each sentence is checked the moment it's complete (is the quote really in that passage?)
                   ─► only verified sentences are sent to the browser, as they pass
```

- **Parsing.** PDFs are rebuilt from positioned text, so table columns stay separate: a row becomes `Region | Hotel cap | Meals`. DOCX tables are converted the same way. Pages with no extractable text (scans) are flagged on the document instead of silently skipped.
- **Chunking.** About 1,400 characters per chunk, line-aware. A table row is never cut in half, a chunk that starts mid-table repeats the table's header row, and chunks break at page boundaries where possible so a citation points at a single page.
- **Embeddings** run locally inside the API (`bge-small-en-v1.5`, 384 dims), so documents aren't sent to a third party just to be indexed. Only the passages retrieved for a question go to the LLM.
- **Retrieval** fuses pgvector cosine search with Postgres full-text search through reciprocal rank fusion. Full-text catches exact terms such as clause numbers, IDs and names that embeddings blur. Every query is filtered by `user_id` and joined on the document's *current* version.
- **Answering** uses Gemini (`gemini-3.8-flash`, temperature 0) with structured JSON output. The retrieved passages are numbered, and the answer must be a list of segments where each factual segment carries `{passage, quote}`, with the quote copied word for word. The server then **checks every quote against the passage it cites** (ignoring case, whitespace, typographic quotes and table pipes; `...` gaps must match in order). A citation whose quote isn't there is dropped. A claim whose citations all fail is removed. An answer left with no verified citation is shown as "not found". The model can't invent a source or misattribute a quote, because the server only trusts what it can check.
- **Availability.** Free-tier Gemini keys regularly return 503 (overloaded) or 429 (quota). Each call retries briefly, then falls back through older Flash models (`GEMINI_FALLBACK_MODELS`). In testing, the primary model was unavailable for most calls and the fallback answered every time.
- **Unfamiliar documents.** After indexing, each document gets a short overview and four suggested questions.

- **Interface.** A single-screen hero (pitch on the left, an animated diagram of the RAG pipeline on the right: ingest → embed → retrieve → answer), then a black-and-white app (Next.js, Tailwind, `motion`). A first-time user gets an upload dialog straight away. Its processing animation follows the real pipeline: upload bytes, then the server's actual stage (reading, splitting, embedding with %, summarising, indexing), polled from a `stage`/`progress` column. While answering, the chat shows real steps ("Reading 8 passages from 2 documents") before the first sentence. Background effects follow the style of [ReactBits](https://reactbits.dev) (dot grid, blur text, shiny text, spotlight cards) but were written for this project rather than copied in.

## How each concern is handled

| Concern | What the app does |
|---|---|
| "A wrong answer is worse than no answer" | Three gates: (1) weak retrieval returns "not found" without calling the LLM; (2) the prompt requires every claim to be cited and an explicit "not found" otherwise; (3) an answer with zero citations is shown as *not found*, not as an answer. Each citation shows the quoted text, document and page. |
| Privacy between users | One choke point (`requireAuth`) sets `userId`, and every query filters on it, including the vector search. Other users' resources return 404 rather than 403. Verified with two accounts: no cross-user reads and nothing retrieved. |
| New version replaces the old | Upload with "Replace" to create version *n+1*. When it finishes indexing, one transaction makes it current and deletes the old version's chunks and file. Old chat answers that cited the earlier version are marked *outdated*. Uploads that finish out of order can't roll back to an older version. |
| Long PDFs with tables | Table-preserving extraction, header repetition across chunks, a background ingestion queue (uploads return immediately and show status), a 30 MB limit. |
| Unfamiliar documents | Auto summary and suggested questions per document. |
| Delete means gone | Hard delete: the file, every version, chunks, embeddings and citation snapshots. Chat answers that quoted the document are redacted. Nothing derived from it survives. |
| Documents as an attack surface | Document text is passed as content, never as instructions. The system prompt tells the model to ignore instructions inside documents, and ingestion flags documents that appear to contain them. |

## Decisions and trade-offs

- **Verify citations instead of trusting them.** Asking a model to write `[3]` and parsing it out gets you citations that sometimes point at the wrong passage, or at none. Here the model has to return a verbatim quote for every claim, and the server checks the quote against the passage before showing anything. A claim the server can't verify never reaches the user. Verification runs while the answer streams: Gemini's JSON is parsed incrementally, and each sentence is checked and sent once the next one starts. The user sees the answer build sentence by sentence without ever seeing an unchecked claim. The trade-offs: a model that paraphrases where it should quote loses that citation (and possibly the claim), so the app sometimes says less than it could, and text arrives a sentence at a time rather than token by token. The UI smooths this with a word-by-word reveal.
- **Refuse before the LLM.** A similarity threshold (`MIN_SIMILARITY=0.5`, tuned on test documents: unrelated questions scored 0.45–0.48) means off-topic questions never reach the model. The trade-off: a question worded very differently from the document can be refused even though the answer is there. The keyword hit check reduces this.
- **Local embeddings.** No second vendor sees document contents, there is no per-token cost for indexing, and it works offline. The costs are CPU time during ingestion and an English-centric model.
- **Postgres for everything.** Users, chats, vectors and full-text search in one database means cross-user filtering and version switch-over are plain SQL transactions. A separate vector store would make "delete means gone" and atomic versioning distributed problems.
- **In-process ingestion queue.** It's simple and resumes after a restart, but runs one job at a time in one process. Fine for this scale; see Risks.
- **Hard delete over soft delete**, because the user asked for "really gone". There is no undo.

## Left out, and why

- **OCR for scanned PDFs.** It's a large dependency, slow, and its errors would conflict with the "wrong answer is worse" goal. Scanned pages are flagged instead.
- **Inline PDF viewer that highlights the cited span.** Citations show the quoted text and page, and "open" jumps to that page of the original PDF in the browser's viewer. Highlighting was not worth the time in 48 hours.
- **Sharing documents between users or teams.** Not asked for, and it would complicate the privacy model.
- **Re-ranking with a cross-encoder.** RRF plus the model's own citation selection was good enough on test documents. It's the next thing I'd add.
- **Email verification and password reset.**

## Biggest risks

1. **Threshold tuning.** `MIN_SIMILARITY` was tuned on a small set of documents. Other domains could produce false refusals or let weak matches through. It is configurable, and keyword hits bypass it.
2. **Ingestion throughput.** One in-process worker means a 300-page upload delays everyone else's. Production would need a real queue (for example pg-boss) and separate workers.
3. **Complex PDF layouts.** Multi-column layouts, merged table cells and tables spanning pages can still produce misordered text. Answers would then cite real but garbled passages.
4. **Prompt injection through documents** is mitigated, not solved.
5. **Single-provider dependency and free-tier limits.** A free Gemini key allows only about 20 requests per model per day. The app falls back through five Flash and Flash-Lite models and skips any whose daily quota is used up, which absorbs overload and per-model quota, but a full Gemini outage or an exhausted key means no answers (search and documents still work). Quote verification checks that the quoted text is in the passage, not that the passage supports the claim. A real quote attached to an overreaching sentence still gets through.

## AI setup

Built with Claude Code (the coding agent). The app itself calls Gemini. The agent instructions are in [`CLAUDE.md`](CLAUDE.md); they list the invariants (user scoping, current-version-only, hard delete, no answer without evidence) that every change has to keep.

### Where the AI was wrong, and how it was caught

1. **The chunker silently dropped a page.** To avoid emitting a final chunk that only repeats the previous chunk's overlap, the AI-written chunker checked whether the leftover *text* already appeared in the last chunk. A document whose last page repeats earlier text, such as a boilerplate page or a footer-only page, lost that page entirely, so questions about it could never be answered. **Caught by** a unit test ("chunks prefer page boundaries") that used identical text on two pages; it returned one chunk instead of two. **Fixed** by counting the lines added since the last flush instead of matching text.
2. **Outdated library APIs.** The AI wrote pdf.js options (`isEvalSupported`) and cleanup calls (`doc.destroy()`) from an older pdf.js. **Caught by** `tsc --noEmit` before anything ran.

3. **Too much trust in a provider feature.** The first version got its citations from the original LLM provider's built-in citations API and treated "has a citation" as "is grounded". Switching to Gemini, which has no such feature, made it clear that the server itself has to check every quote. That check now lives in `verifyAnswer`, with unit tests that make sure a changed number (`250` vs `220`) is rejected.

## The decision I'd defend hardest

**Citations are checked by the server before they're shown, not trusted from the model.**

The brief says a wrong answer is worse than no answer. A citation only proves something if someone has checked it, so I don't let the model's citations reach the user unchecked. Gemini has to return structured JSON in which every sentence carries the passage it came from and a quote copied word for word from that passage. The server checks that the quote really appears in that passage, ignoring only case, spacing and quote marks. It deletes any sentence whose quotes all fail. If nothing verified is left, the user gets "I couldn't find this in your documents" instead. If search finds nothing relevant in the first place, the model isn't called at all.

This happens while the answer streams. Each sentence is checked as soon as it's complete, so the browser never receives an unchecked claim.

The cost is real:
- Answers stream a sentence at a time instead of a word at a time.
- A correct sentence is sometimes dropped because the model paraphrased instead of quoting.

I chose "sometimes says less" over "sometimes says something false".

The check also has a limit. It proves the quoted text exists, not that it fully supports the sentence, so a real quote attached to an overstated claim can still get through. The next step would be a second, cheap check that asks whether the quote actually supports the sentence. I left it out to keep the app free and fast.

The decision proved itself during the build: my first version trusted the citations the provider returned, and checking them is what caught the problem (see "Where the AI was wrong", item 3). I'd make the same call again. For a document Q&A tool, people should be able to trust that everything it shows them is backed by the document.
