"use client";

import { ChevronDown, ExternalLink, Settings, FileText, Loader2, LogOut, MessageSquare, PanelLeftClose, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { Conversation, DocumentInfo } from "@/lib/api";
import { Logo } from "../ui/Logo";
import { ShinyText } from "../ui/ShinyText";

interface Props {
  email: string;
  conversations: Conversation[];
  activeId: string | null;
  documents: DocumentInfo[];
  scope: Set<string>;
  onScopeChange: (s: Set<string>) => void;
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onUpload: () => void;
  onNewVersion: (doc: DocumentInfo) => void;
  onDeleteDocument: (doc: DocumentInfo) => Promise<void>;
  onAsk: (question: string, documentId: string) => void;
  onLogout: () => void;
  onSettings: () => void;
  onClose?: () => void;
  /** Desktop: hide the sidebar. */
  onCollapse?: () => void;
}

const STAGE_LABEL: Record<string, string> = {
  parsing: "Reading pages",
  chunking: "Splitting",
  embedding: "Embedding",
  summarizing: "Summarising",
  indexing: "Indexing",
};

function DocStatus({ doc }: { doc: DocumentInfo }) {
  const p = doc.pending;
  if (p && (p.status === "queued" || p.status === "processing")) {
    const label = p.status === "queued" ? "Queued" : STAGE_LABEL[p.stage ?? ""] ?? "Processing";
    const pct = p.stage === "embedding" && p.progress != null ? ` ${Math.round(p.progress * 100)}%` : "";
    return (
      <span className="flex items-center gap-1.5">
        <Loader2 size={10} className="animate-spin" />
        <ShinyText>
          {doc.current ? `v${p.version} · ` : ""}
          {label}
          {pct}…
        </ShinyText>
      </span>
    );
  }
  if (p?.status === "failed") return <span className="text-neutral-300">v{p.version} failed</span>;
  if (doc.current)
    return (
      <span>
        v{doc.current.version}
        {doc.current.pageCount ? ` · ${doc.current.pageCount} page${doc.current.pageCount === 1 ? "" : "s"}` : ""}
      </span>
    );
  return null;
}

export function Sidebar(props: Props) {
  const { email, conversations, activeId, documents, scope, onScopeChange } = props;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirmChat, setConfirmChat] = useState<string | null>(null);

  const toggleScope = (id: string) => {
    const next = new Set(scope);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onScopeChange(next);
  };

  return (
    <div className="flex h-full w-72 flex-col border-r border-white/[0.08] bg-neutral-950">
      <div className="flex h-14 items-center justify-between px-4">
        <Logo className="text-[15px]" />
        {props.onClose && (
          <button onClick={props.onClose} className="rounded-full p-1.5 text-neutral-500 hover:bg-white/10 hover:text-white md:hidden" aria-label="Close menu">
            <X size={16} />
          </button>
        )}
        {props.onCollapse && (
          <button
            onClick={props.onCollapse}
            className="hidden rounded-lg p-1.5 text-neutral-500 transition hover:bg-white/10 hover:text-white md:block"
            aria-label="Collapse sidebar"
            title="Collapse sidebar (⌘B)"
          >
            <PanelLeftClose size={17} />
          </button>
        )}
      </div>

      <div className="px-3">
        <button
          onClick={props.onNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2 text-sm font-medium text-black transition hover:bg-neutral-200 active:scale-[0.98]"
        >
          <Plus size={15} /> New chat
        </button>
      </div>

      <div className="scrollbar-thin mt-4 min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <SectionTitle>Chats</SectionTitle>
        {conversations.length === 0 && <p className="px-2 py-1 text-xs text-neutral-600">No chats yet.</p>}
        <ul className="space-y-px">
          <AnimatePresence initial={false}>
            {conversations.map((c) => (
              <motion.li
                key={c.id}
                layout
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, height: 0, transition: { duration: 0.18 } }}
                className="group relative"
              >
                {activeId === c.id && <motion.div layoutId="active-chat" className="absolute inset-0 rounded-lg bg-white/[0.08]" transition={{ type: "spring", stiffness: 400, damping: 34 }} />}
                <AnimatePresence mode="wait" initial={false}>
                  {confirmChat === c.id ? (
                    <InlineConfirm
                      key="confirm"
                      label="Delete this chat?"
                      onConfirm={() => {
                        setConfirmChat(null);
                        props.onDeleteChat(c.id);
                      }}
                      onCancel={() => setConfirmChat(null)}
                    />
                  ) : (
                    <motion.div key="row" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="relative flex items-center">
                      <button
                        onClick={() => props.onOpenChat(c.id)}
                        className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition ${activeId === c.id ? "text-white" : "text-neutral-400 hover:text-white"}`}
                        title={c.title}
                      >
                        <MessageSquare size={13} className="shrink-0 opacity-60" />
                        <span className="truncate">{c.title}</span>
                      </button>
                      <RowDeleteButton label={`Delete chat "${c.title}"`} visible={activeId === c.id} onClick={() => setConfirmChat(c.id)} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>

        <div className="mt-6 flex items-center justify-between pr-1">
          <SectionTitle>Documents</SectionTitle>
          <button onClick={props.onUpload} className="mb-1.5 rounded-md p-1 text-neutral-400 transition hover:bg-white/10 hover:text-white" aria-label="Upload a document" title="Upload a document">
            <Plus size={14} />
          </button>
        </div>
        {scope.size > 0 && (
          <button onClick={() => onScopeChange(new Set())} className="mb-1 px-2 text-[11px] text-neutral-500 underline-offset-2 hover:text-white hover:underline">
            Searching {scope.size} selected · search all
          </button>
        )}
        {documents.length === 0 && (
          <button onClick={props.onUpload} className="mx-1 mt-1 w-[calc(100%-8px)] rounded-xl border border-dashed border-white/15 px-3 py-4 text-xs text-neutral-500 transition hover:border-white/40 hover:text-white">
            Upload your first document
          </button>
        )}
        <ul className="space-y-1">
          <AnimatePresence initial={false}>
            {documents.map((doc) => {
              const v = doc.current;
              const open = expanded === doc.id;
              const inScope = scope.has(doc.id);
              return (
                <motion.li
                  key={doc.id}
                  layout
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: deleting === doc.id ? 0.4 : 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  className={`group overflow-hidden rounded-xl border transition-colors ${open ? "border-white/10 bg-white/[0.03]" : "border-transparent hover:bg-white/[0.04]"}`}
                >
                  <div className="flex items-start gap-2 px-2 py-2">
                    <button
                      onClick={() => v && toggleScope(doc.id)}
                      disabled={!v}
                      title={inScope ? "Searching only selected documents — click to remove" : "Only search this document"}
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition ${
                        inScope ? "border-white bg-white text-black" : "border-white/10 text-neutral-400 hover:border-white/30"
                      }`}
                    >
                      <FileText size={12} />
                    </button>
                    <button onClick={() => setExpanded(open ? null : doc.id)} aria-expanded={open} className="min-w-0 flex-1 text-left">
                      <div className="truncate text-[13px] text-neutral-200" title={doc.name}>
                        {doc.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-neutral-500">
                        <DocStatus doc={doc} />
                      </div>
                    </button>
                    <RowDeleteButton label={`Delete ${doc.name}`} visible={open || confirmDelete === doc.id} onClick={() => setConfirmDelete(confirmDelete === doc.id ? null : doc.id)} className="mt-0.5" />
                    <button
                      onClick={() => setExpanded(open ? null : doc.id)}
                      aria-expanded={open}
                      aria-label={open ? `Hide details for ${doc.name}` : `Show details for ${doc.name}`}
                      className="-mr-1 mt-0.5 shrink-0 rounded-md p-1 text-neutral-500 transition hover:bg-white/10 hover:text-white"
                    >
                      <ChevronDown size={14} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
                    </button>
                  </div>

                  <AnimatePresence initial={false}>
                    {confirmDelete === doc.id && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="mx-2 mb-2 rounded-lg border border-red-500/30 bg-red-500/[0.06] p-2.5 text-xs">
                          <p className="leading-relaxed text-neutral-300">Delete <span className="font-medium text-white">{doc.name}</span>? This removes the file, every version, its index and any answers that quoted it. It can&apos;t be undone.</p>
                          <div className="mt-2 flex gap-1.5">
                            <button
                              onClick={async () => {
                                setConfirmDelete(null);
                                setDeleting(doc.id);
                                await props.onDeleteDocument(doc);
                                setDeleting(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-red-500 px-2 py-1 font-medium text-white transition hover:bg-red-400"
                            >
                              <Trash2 size={11} /> Delete permanently
                            </button>
                            <button onClick={() => setConfirmDelete(null)} className="rounded-md px-2 py-1 text-neutral-400 transition hover:bg-white/10 hover:text-white">
                              Cancel
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }}>
                        <div className="space-y-3 px-3 pb-3 text-xs">
                          {!v && doc.pending?.status === "failed" && <p className="text-neutral-300">{doc.pending.error ?? "Processing failed."}</p>}
                          {v && doc.pending?.status === "failed" && (
                            <p className="text-neutral-400">
                              Version {doc.pending.version} failed: {doc.pending.error}. Answers still use version {v.version}.
                            </p>
                          )}
                          {v?.summary && <p className="leading-relaxed text-neutral-400">{v.summary}</p>}
                          {v?.warnings.map((w) => (
                            <p key={w} className="rounded-lg border border-white/10 px-2 py-1.5 text-neutral-400">
                              ⚠ {w}
                            </p>
                          ))}
                          {v?.suggestedQuestions && v.suggestedQuestions.length > 0 && (
                            <div className="space-y-1">
                              {v.suggestedQuestions.map((q) => (
                                <button
                                  key={q}
                                  onClick={() => props.onAsk(q, doc.id)}
                                  className="block w-full rounded-lg border border-white/10 px-2 py-1.5 text-left text-neutral-300 transition hover:border-white/30 hover:text-white"
                                >
                                  {q}
                                </button>
                              ))}
                            </div>
                          )}
                          {doc.versions.length > 1 && (
                            <p className="text-neutral-600">
                              {doc.versions
                                .map((x) => `v${x.version} ${x.status === "superseded" ? "replaced" : x.id === doc.currentVersionId ? "current" : x.status}`)
                                .join(" · ")}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-1.5">
                            {v && (
                              <a href={`/api/documents/${doc.id}/file`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-neutral-300 hover:border-white/30 hover:text-white">
                                <ExternalLink size={11} /> Open
                              </a>
                            )}
                            <button onClick={() => props.onNewVersion(doc)} className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-neutral-300 hover:border-white/30 hover:text-white">
                              <RefreshCw size={11} /> New version
                            </button>
                            <button onClick={() => setConfirmDelete(doc.id)} className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-neutral-300 hover:border-white/30 hover:text-white">
                              <Trash2 size={11} /> Delete
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      </div>

      <div className="flex items-center gap-2.5 border-t border-white/[0.08] px-3 py-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-xs font-semibold uppercase text-black">{email[0]}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-neutral-400" title={email}>
          {email}
        </span>
        <button onClick={props.onSettings} aria-label="Settings" title="Settings" className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-white/10 hover:text-white">
          <Settings size={14} />
        </button>
        <button onClick={props.onLogout} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-neutral-400 transition hover:bg-white/10 hover:text-white" title="Log out">
          <LogOut size={13} /> Log out
        </button>
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-1.5 px-2 text-[10px] font-medium uppercase tracking-[0.16em] text-neutral-600">{children}</h2>;
}

/** Trash icon for a sidebar row: shown on hover/focus on desktop, always on touch screens. */
function RowDeleteButton({ label, onClick, visible, className = "" }: { label: string; onClick: () => void; visible?: boolean; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title="Delete"
      className={`shrink-0 rounded-md p-1 text-neutral-500 transition hover:bg-red-500/15 hover:text-red-400 focus-visible:opacity-100 ${
        visible ? "opacity-100" : "opacity-100 md:opacity-0 md:group-hover:opacity-100"
      } ${className}`}
    >
      <Trash2 size={13} />
    </button>
  );
}

/** Replaces a chat row with "Delete this chat? Delete / Cancel" (no browser dialog). */
function InlineConfirm({ label, onConfirm, onCancel }: { label: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, x: 8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -8 }}
      transition={{ duration: 0.14 }}
      className="relative flex items-center gap-1 rounded-lg bg-red-500/[0.08] px-2 py-1 text-xs"
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
    >
      <span className="flex-1 truncate text-neutral-300">{label}</span>
      <button autoFocus onClick={onConfirm} className="rounded-md bg-red-500 px-2 py-0.5 font-medium text-white transition hover:bg-red-400">
        Delete
      </button>
      <button onClick={onCancel} className="rounded-md px-1.5 py-0.5 text-neutral-400 transition hover:bg-white/10 hover:text-white">
        Cancel
      </button>
    </motion.div>
  );
}
