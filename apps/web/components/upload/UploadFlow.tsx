"use client";

import { AlertCircle, ArrowRight, Check, FileText, Loader2, UploadCloud } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api, type DocumentInfo, type Version } from "@/lib/api";
import { Modal } from "../ui/Modal";
import { ShinyText } from "../ui/ShinyText";
import { DrawnCheck, ProcessingVisual } from "./ProcessingVisual";

const ACCEPT = ".pdf,.docx,.txt,.md,.markdown,.csv";

const STEPS = ["Uploading", "Reading pages", "Splitting into passages", "Creating embeddings", "Writing a summary", "Indexing for search"];
const STAGE_INDEX: Record<NonNullable<Version["stage"]>, number> = { parsing: 1, chunking: 2, embedding: 3, summarizing: 4, indexing: 5 };
const READY = 6;

type Step = "pick" | "conflict" | "working" | "ready" | "error";

interface Props {
  open: boolean;
  /** First document: the user can't chat yet, so the copy says so. */
  firstTime: boolean;
  documents: DocumentInfo[];
  /** Pre-selected target when the user chose "Upload new version" on a document. */
  replaceTarget?: DocumentInfo | null;
  onClose: () => void;
  onChanged: () => void;
  onAsk: (question: string, documentId: string) => void;
}

export function UploadFlow({ open, firstTime, documents, replaceTarget, onClose, onChanged, onAsk }: Props) {
  const [step, setStep] = useState<Step>("pick");
  const [file, setFile] = useState<File | null>(null);
  const [conflict, setConflict] = useState<DocumentInfo | null>(null);
  const [uploadFrac, setUploadFrac] = useState(0);
  const [doc, setDoc] = useState<DocumentInfo | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [actual, setActual] = useState(0);
  const [shown, setShown] = useState(0);
  const [embedFrac, setEmbedFrac] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Reset whenever the dialog opens.
  useEffect(() => {
    if (!open) return;
    setStep("pick");
    setFile(null);
    setConflict(null);
    setUploadFrac(0);
    setDoc(null);
    setVersionId(null);
    setActual(0);
    setShown(0);
    setEmbedFrac(0);
    setError(null);
  }, [open]);

  // Displayed stage walks toward the real one, one step at a time, so fast stages are still seen.
  useEffect(() => {
    if (shown >= actual) return;
    const t = setTimeout(() => setShown((s) => s + 1), 550);
    return () => clearTimeout(t);
  }, [shown, actual]);

  useEffect(() => {
    if (step === "working" && shown === READY) {
      const t = setTimeout(() => setStep("ready"), 450);
      return () => clearTimeout(t);
    }
  }, [shown, step]);

  // Poll the server for real progress.
  useEffect(() => {
    if (step !== "working" || !doc || !versionId) return;
    let alive = true;
    const tick = async () => {
      try {
        const { document } = await api.document(doc.id);
        if (!alive) return;
        const v = document.versions.find((x) => x.id === versionId);
        if (!v) return;
        if (v.status === "ready") {
          setDoc(document);
          setEmbedFrac(1);
          setActual(READY);
          onChanged();
          return;
        }
        if (v.status === "failed" || v.status === "superseded") {
          setError(v.status === "failed" ? v.error ?? "Processing failed." : "A newer upload replaced this one.");
          setStep("error");
          onChanged();
          return;
        }
        if (v.stage) setActual((a) => Math.max(a, STAGE_INDEX[v.stage!]));
        else setActual((a) => Math.max(a, 1));
        if (v.stage === "embedding" && v.progress != null) setEmbedFrac(v.progress);
        else if (v.stage && STAGE_INDEX[v.stage] > 3) setEmbedFrac(1);
      } catch {}
      if (alive) timer = setTimeout(tick, 600);
    };
    let timer = setTimeout(tick, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [step, doc, versionId, onChanged]);

  function choose(f: File) {
    setFile(f);
    if (replaceTarget) return void start(f, replaceTarget.id);
    const existing = documents.find((d) => d.name === f.name || d.current?.filename === f.name);
    if (existing) {
      setConflict(existing);
      setStep("conflict");
    } else void start(f);
  }

  async function start(f: File, replaceId?: string) {
    setStep("working");
    setActual(0);
    setShown(0);
    try {
      const { document } = await api.uploadWithProgress(f, setUploadFrac, replaceId);
      setUploadFrac(1);
      const v = document.pending ?? document.versions[0];
      setDoc(document);
      setVersionId(v.id);
      setActual(1);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setStep("error");
    }
  }

  const ready = doc?.current;
  const overall = Math.min(1, (shown + (shown === 0 ? uploadFrac : shown === 3 ? embedFrac : 0)) / READY);

  return (
    <Modal open={open} onClose={onClose} label="Upload a document" className="max-w-[560px] overflow-hidden">
      <AnimatePresence mode="wait">
        {step === "pick" && (
          <Pane key="pick">
            <h2 className="text-xl font-semibold tracking-tight">
              {replaceTarget ? `New version of ${replaceTarget.name}` : firstTime ? "Upload a document to get started" : "Add a document"}
            </h2>
            <p className="mt-1 text-sm text-neutral-400">
              {replaceTarget
                ? "Answers will switch to the new version as soon as it's ready."
                : "Pick the file you want answers from. You can add more later."}
            </p>
            <div
              role="button"
              tabIndex={0}
              onClick={() => input.current?.click()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) choose(f);
              }}
              className={`group relative mt-6 flex h-60 cursor-pointer flex-col items-center justify-center rounded-2xl transition ${dragging ? "bg-white/[0.07]" : "bg-white/[0.02] hover:bg-white/[0.04]"}`}
            >
              <svg className="pointer-events-none absolute inset-[1px] h-[calc(100%-2px)] w-[calc(100%-2px)] overflow-visible" aria-hidden>
                <rect
                  width="100%"
                  height="100%"
                  rx="15"
                  fill="none"
                  stroke={dragging ? "#fff" : "rgba(255,255,255,0.25)"}
                  strokeWidth="1.5"
                  strokeDasharray="8 4"
                  className="march"
                />
              </svg>
              <div className="relative h-16 w-24">
                {[-14, 0, 14].map((r, i) => (
                  <motion.div
                    key={i}
                    className="absolute left-1/2 top-0 flex h-16 w-12 -translate-x-1/2 items-center justify-center rounded-lg border border-white/20 bg-neutral-900"
                    animate={{ rotate: dragging ? r * 1.6 : r * 0.6, x: dragging ? r * 1.8 : r * 0.9, y: dragging ? -6 : 0 }}
                    whileHover={{ y: -4 }}
                    transition={{ type: "spring", stiffness: 300, damping: 18 }}
                    style={{ zIndex: i === 1 ? 2 : 1 }}
                  >
                    {i === 1 ? <UploadCloud size={18} /> : <FileText size={14} className="text-neutral-500" />}
                  </motion.div>
                ))}
              </div>
              <p className="mt-6 font-medium">{dragging ? "Drop it" : "Drop your file here"}</p>
              <p className="mt-1 text-sm text-neutral-500">
                or <span className="text-white underline decoration-white/30 underline-offset-4 group-hover:decoration-white">browse</span>
              </p>
              <div className="mt-5 flex gap-1.5">
                {["PDF", "DOCX", "TXT", "MD"].map((t) => (
                  <span key={t} className="rounded-md border border-white/10 px-2 py-0.5 font-mono text-[10px] text-neutral-400">
                    {t}
                  </span>
                ))}
                <span className="px-1 font-mono text-[10px] leading-5 text-neutral-600">≤ 30 MB</span>
              </div>
            </div>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) choose(f);
                e.target.value = "";
              }}
            />
          </Pane>
        )}

        {step === "conflict" && file && conflict && (
          <Pane key="conflict">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5">
              <FileText size={18} />
            </div>
            <h2 className="mt-5 text-xl font-semibold tracking-tight">Is this a newer version?</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-400">
              You already have <span className="text-white">{conflict.name}</span>. Replacing it means answers only use the new file, and the old one is deleted.
            </p>
            <div className="mt-7 flex flex-col gap-2 sm:flex-row">
              <button onClick={() => start(file, conflict.id)} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-medium text-black transition hover:bg-neutral-200">
                Replace with new version
              </button>
              <button onClick={() => start(file)} className="flex-1 rounded-xl border border-white/15 py-2.5 text-sm transition hover:bg-white/5">
                Keep both
              </button>
            </div>
          </Pane>
        )}

        {step === "working" && (
          <Pane key="working">
            <div className="flex items-center gap-2 text-sm text-neutral-400">
              <FileText size={14} />
              <span className="truncate">{file?.name}</span>
            </div>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">
              <ShinyText>{shown >= READY ? "Ready" : `${STEPS[Math.min(shown, STEPS.length - 1)]}…`}</ShinyText>
            </h2>

            <div className="mt-4 rounded-2xl border border-white/10 bg-black/40">
              <ProcessingVisual stage={shown} uploadFrac={uploadFrac} embedFrac={embedFrac} />
            </div>

            <ol className="mt-5 space-y-2.5">
              {STEPS.map((label, i) => {
                const state = i < shown ? "done" : i === shown ? "active" : "todo";
                const pct = i === 0 ? uploadFrac : i === 3 ? embedFrac : null;
                return (
                  <li key={label} className={`flex items-center gap-3 text-sm transition-colors ${state === "todo" ? "text-neutral-600" : state === "active" ? "text-white" : "text-neutral-400"}`}>
                    <span className="flex h-5 w-5 items-center justify-center">
                      {state === "done" ? (
                        <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-black">
                          <Check size={12} strokeWidth={3} />
                        </motion.span>
                      ) : state === "active" ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-neutral-700" />
                      )}
                    </span>
                    <span className="flex-1">{label}</span>
                    {state === "active" && pct != null && pct > 0 && <span className="font-mono text-xs tabular-nums text-neutral-400">{Math.round(pct * 100)}%</span>}
                  </li>
                );
              })}
            </ol>

            <div className="relative mt-6 h-1 overflow-hidden rounded-full bg-white/10">
              <motion.div className="absolute inset-y-0 left-0 rounded-full bg-white" animate={{ width: `${overall * 100}%` }} transition={{ ease: "easeOut" }} />
              <div className="sweep absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" />
            </div>
            <p className="mt-3 text-xs text-neutral-600">You can close this. Processing continues in the background.</p>
          </Pane>
        )}

        {step === "ready" && doc && (
          <Pane key="ready">
            <div className="flex flex-col items-center text-center">
              <DrawnCheck />
              <motion.h2 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="mt-5 text-xl font-semibold tracking-tight">
                {doc.name} is ready
              </motion.h2>
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }} className="mt-1 text-sm text-neutral-500">
                {[ready?.pageCount ? `${ready.pageCount} page${ready.pageCount === 1 ? "" : "s"}` : null, ready?.chunkCount ? `${ready.chunkCount} passage${ready.chunkCount === 1 ? "" : "s"} indexed` : null].filter(Boolean).join(" · ")}
              </motion.p>
            </div>
            {ready?.summary && (
              <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }} className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-relaxed text-neutral-300">
                {ready.summary}
              </motion.p>
            )}
            {ready?.warnings.map((w) => (
              <p key={w} className="mt-3 flex gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs text-neutral-300">
                <AlertCircle size={14} className="mt-px shrink-0" /> {w}
              </p>
            ))}
            {ready?.suggestedQuestions && ready.suggestedQuestions.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 text-xs font-medium text-neutral-500">Try asking</div>
                <div className="space-y-1.5">
                  {ready.suggestedQuestions.slice(0, 3).map((q, i) => (
                    <motion.button
                      key={q}
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.85 + i * 0.08 }}
                      onClick={() => {
                        onAsk(q, doc.id);
                        onClose();
                      }}
                      className="group flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 px-3.5 py-2.5 text-left text-sm text-neutral-300 transition hover:border-white/30 hover:bg-white/[0.04] hover:text-white"
                    >
                      {q}
                      <ArrowRight size={14} className="shrink-0 opacity-0 transition group-hover:opacity-100" />
                    </motion.button>
                  ))}
                </div>
              </div>
            )}
            <motion.button
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1 }}
              onClick={onClose}
              className="mt-6 w-full rounded-xl bg-white py-3 text-sm font-medium text-black transition hover:bg-neutral-200"
            >
              Start chatting
            </motion.button>
          </Pane>
        )}

        {step === "error" && (
          <Pane key="error">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5">
              <AlertCircle size={18} />
            </div>
            <h2 className="mt-5 text-xl font-semibold tracking-tight">That didn't work</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-400">{error}</p>
            <button onClick={() => setStep("pick")} className="mt-7 w-full rounded-xl bg-white py-2.5 text-sm font-medium text-black transition hover:bg-neutral-200">
              Try another file
            </button>
          </Pane>
        )}
      </AnimatePresence>
    </Modal>
  );
}

function Pane({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      className="p-7 sm:p-8"
      initial={{ opacity: 0, x: 24, filter: "blur(4px)" }}
      animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
      exit={{ opacity: 0, x: -24, filter: "blur(4px)" }}
      transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
    >
      {children}
    </motion.div>
  );
}
