"use client";

import { AlertCircle, Check, ChevronDown, ExternalLink, History, Quote, SearchX, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, useRef, useState } from "react";
import type { AskStatus, Message, Source } from "@/lib/api";
import { ShinyText } from "../ui/ShinyText";

const WORD_MS = 26;

export function pageLabel(s: Pick<Source, "pageStart" | "pageEnd">) {
  if (!s.pageStart) return null;
  return s.pageEnd && s.pageEnd !== s.pageStart ? `pp. ${s.pageStart}–${s.pageEnd}` : `p. ${s.pageStart}`;
}

/**
 * Assigns each newly seen word a start time on one shared timeline, so words appear in order
 * at a steady pace even when whole sentences arrive at once. Delays are fixed on first sight,
 * so re-renders never restart an animation.
 */
function useRevealClock(enabled: boolean) {
  const delays = useRef(new Map<string, number>());
  const clock = useRef(0);
  return (key: string, step = WORD_MS) => {
    if (!enabled) return undefined;
    let d = delays.current.get(key);
    if (d === undefined) {
      const now = performance.now();
      d = Math.max(0, clock.current - now);
      clock.current = now + d + step;
      delays.current.set(key, d);
    }
    return d;
  };
}

/** Split into **bold** runs, then into words and whitespace. */
function tokens(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).flatMap((run) => {
    const bold = run.startsWith("**") && run.endsWith("**") && run.length > 4;
    const body = bold ? run.slice(2, -2) : run;
    return body.split(/(\s+)/).filter(Boolean).map((t) => ({ t, bold }));
  });
}

interface Props {
  message: Message;
  /** Animate text as it arrives (messages streamed in this session). */
  animate?: boolean;
  streaming?: boolean;
  status?: AskStatus[];
  activeSource: number | null;
  onSelectSource: (source: Source) => void;
}

export function AnswerView({ message, animate = false, streaming = false, status = [], activeSource, onSelectSource }: Props) {
  const delayFor = useRevealClock(animate);

  if (message.status === "redacted") {
    return (
      <div className="flex items-center gap-2 text-sm italic text-neutral-500">
        <X size={14} /> This answer was removed because a document it quoted was deleted.
      </div>
    );
  }

  const segments = message.segments ?? [{ text: message.content, cites: [] }];
  const bySource = new Map(message.sources.map((s) => [s.n, s]));
  const hasText = segments.some((s) => s.text.trim());

  return (
    <div className="group/answer">
      {streaming && !hasText && <StatusSteps status={status} />}

      {!streaming && message.status === "not_found" && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 text-xs text-neutral-400">
          <SearchX size={12} /> No supporting passage in your documents
        </motion.div>
      )}
      {!streaming && message.status === "error" && (
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-white/20 px-2.5 py-1 text-xs text-neutral-300">
          <AlertCircle size={12} /> Not answered
        </div>
      )}

      {hasText && (
        <div className="whitespace-pre-wrap text-[15.5px] leading-[1.75] text-neutral-200">
          {segments.map((seg, si) => (
            <Fragment key={si}>
              {tokens(seg.text).map(({ t, bold }, ti) => {
                if (/^\s+$/.test(t)) return t;
                const d = delayFor(`${si}:${ti}`);
                const cls = `${d !== undefined ? "word-in" : ""} ${bold ? "font-semibold text-white" : ""}`;
                return (
                  <span key={ti} className={cls} style={d !== undefined ? { animationDelay: `${d}ms` } : undefined}>
                    {t}
                  </span>
                );
              })}
              {seg.cites.map((n) => {
                const s = bySource.get(n);
                const d = delayFor(`${si}:cite:${n}`, 60);
                return (
                  <button
                    key={n}
                    onClick={() => s && onSelectSource(s)}
                    title={s ? `${s.documentName}${pageLabel(s) ? ` · ${pageLabel(s)}` : ""}` : undefined}
                    style={d !== undefined ? { animationDelay: `${d}ms` } : undefined}
                    className={`${d !== undefined ? "pop-in" : ""} relative -top-[3px] mx-[3px] inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md px-1 align-middle font-mono text-[10px] font-semibold transition ${
                      activeSource === n ? "bg-white text-black" : "bg-white/12 text-white hover:bg-white/25"
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </Fragment>
          ))}
          {streaming && <span className="caret ml-1 inline-block h-[1.05em] w-[2px] translate-y-[3px] bg-white" />}
        </div>
      )}

      {!streaming && message.sources.length > 0 && (
        <References sources={message.sources} activeSource={activeSource} onSelectSource={onSelectSource} delay={animate ? 0.2 : 0} />
      )}
    </div>
  );
}

/** Collapsible list of the passages an answer cites. Closed by default to keep answers clean. */
function References({ sources, activeSource, onSelectSource, delay }: { sources: Source[]; activeSource: number | null; onSelectSource: (s: Source) => void; delay: number }) {
  const [open, setOpen] = useState(false);
  const docs = new Set(sources.map((s) => s.documentName)).size;
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }} className="mt-4">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition ${
          open ? "border-white/25 bg-white/[0.06] text-white" : "border-white/10 text-neutral-400 hover:border-white/25 hover:text-white"
        }`}
      >
        <Quote size={12} />
        References
        <span className="rounded bg-white/10 px-1.5 font-mono text-[10px] text-neutral-300">{sources.length}</span>
        {docs > 1 && <span className="text-neutral-500">· {docs} documents</span>}
        <ChevronDown size={13} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.2, 0.7, 0.2, 1] }}
            className="overflow-hidden"
          >
            <ol className="mt-2 divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/10">
              {sources.map((s, i) => (
                <motion.li key={s.n} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}>
                  <button
                    onClick={() => onSelectSource(s)}
                    className={`flex w-full items-start gap-3 px-3 py-2.5 text-left transition ${activeSource === s.n ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"}`}
                  >
                    <span
                      className={`mt-0.5 flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-md px-1 font-mono text-[10px] font-semibold ${
                        activeSource === s.n ? "bg-white text-black" : "bg-white/12 text-white"
                      }`}
                    >
                      {s.n}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-xs text-neutral-300">
                        <span className="truncate">{s.documentName}</span>
                        {pageLabel(s) && <span className="shrink-0 text-neutral-500">· {pageLabel(s)}</span>}
                        {s.outdated && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-neutral-500">
                            · <History size={11} /> older version
                          </span>
                        )}
                      </span>
                      <span className="mt-1 line-clamp-2 font-mono text-[11.5px] leading-relaxed text-neutral-500">&ldquo;{s.citedText}&rdquo;</span>
                    </span>
                  </button>
                </motion.li>
              ))}
            </ol>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

const STATUS_LABEL = {
  searching: () => "Searching your documents",
  reading: (s: Extract<AskStatus, { stage: "reading" }>) =>
    `Reading ${s.passages} passage${s.passages === 1 ? "" : "s"} from ${s.documents} document${s.documents === 1 ? "" : "s"}`,
  writing: () => "Writing an answer and checking every quote",
};

function StatusSteps({ status }: { status: AskStatus[] }) {
  const steps = status.length ? status : [{ stage: "searching" } as AskStatus];
  return (
    <div className="space-y-2">
      {steps.map((s, i) => {
        const active = i === steps.length - 1;
        const label = s.stage === "reading" ? STATUS_LABEL.reading(s) : STATUS_LABEL[s.stage]();
        return (
          <motion.div key={s.stage} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-2.5 text-sm">
            {active ? (
              <span className="relative flex h-4 w-4 items-center justify-center">
                <span className="absolute h-4 w-4 animate-ping rounded-full bg-white/20" />
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
              </span>
            ) : (
              <Check size={14} className="text-neutral-500" />
            )}
            {active ? <ShinyText>{label}…</ShinyText> : <span className="text-neutral-500">{label}</span>}
          </motion.div>
        );
      })}
    </div>
  );
}

export function SourcePanel({ source, onClose }: { source: Source; onClose: () => void }) {
  return (
    <motion.aside
      initial={{ x: "100%", opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: "100%", opacity: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 34 }}
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-white/10 bg-neutral-950/95 backdrop-blur-xl lg:static lg:z-auto lg:w-[400px]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-widest text-neutral-500">
            <Quote size={11} /> Source {source.n}
          </div>
          <div className="mt-1 truncate font-medium" title={source.documentName}>
            {source.documentName}
          </div>
          <div className="mt-0.5 text-xs text-neutral-500">
            Version {source.version}
            {pageLabel(source) ? ` · ${pageLabel(source)}` : ""}
          </div>
        </div>
        <button onClick={onClose} className="rounded-full p-1.5 text-neutral-500 transition hover:bg-white/10 hover:text-white" aria-label="Close source">
          <X size={16} />
        </button>
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto px-5 py-5">
        {source.outdated && (
          <p className="mb-4 flex gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs leading-relaxed text-neutral-300">
            <History size={14} className="mt-px shrink-0" />
            This passage is from an older version that has since been replaced. Ask again to get an answer from the current version.
          </p>
        )}
        <div className="mb-2 text-xs text-neutral-500">Exact text the answer relies on</div>
        <motion.blockquote
          key={source.n + source.citedText}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="whitespace-pre-wrap rounded-xl border-l-2 border-white bg-white/[0.04] py-3 pl-4 pr-3 font-mono text-[13px] leading-relaxed text-neutral-100"
        >
          {source.citedText}
        </motion.blockquote>
        <div className="mt-3 flex items-center gap-1.5 text-xs text-neutral-500">
          <Check size={12} /> Quote verified against the document
        </div>
        {!source.outdated && (
          <a
            href={`/api/documents/${source.documentId}/file${source.pageStart ? `#page=${source.pageStart}` : ""}`}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-xs text-neutral-200 transition hover:border-white/40 hover:text-white"
          >
            Open the document{source.pageStart ? ` at page ${source.pageStart}` : ""} <ExternalLink size={12} />
          </a>
        )}
      </div>
    </motion.aside>
  );
}
