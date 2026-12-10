"use client";

import { ArrowUp, Gauge, LogOut, Menu, PanelLeftOpen, Paperclip, Settings, Square, Upload } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnswerView, SourcePanel } from "@/components/chat/AnswerView";
import { Sidebar } from "@/components/chat/Sidebar";
import { UserMessage } from "@/components/chat/UserMessage";
import { BlurText } from "@/components/ui/BlurText";
import { Logo } from "@/components/ui/Logo";
import { SpotlightCard } from "@/components/ui/SpotlightCard";
import { UploadFlow } from "@/components/upload/UploadFlow";
import { SettingsModal, usageColor, useResetsIn } from "@/components/SettingsModal";
import { api, ApiError, ask, type AskStatus, type Conversation, type DocumentInfo, type Message, type Source, type Usage } from "@/lib/api";

/** Client-side extras: a stable render key across the streaming → saved swap, and whether to animate. */
type UIMessage = Message & { uiKey?: string; animated?: boolean };

let streamCounter = 0;
function newDraft(): UIMessage {
  return { id: "streaming", uiKey: `stream-${++streamCounter}`, animated: true, role: "assistant", content: "", segments: [], status: "answered", createdAt: new Date().toISOString(), sources: [] };
}

export default function ChatApp() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [documents, setDocuments] = useState<DocumentInfo[] | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [streaming, setStreaming] = useState<UIMessage | null>(null);
  const [status, setStatus] = useState<AskStatus[]>([]);
  const [input, setInput] = useState("");
  const [scope, setScope] = useState<Set<string>>(new Set());
  const [source, setSource] = useState<{ key: string; source: Source } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<DocumentInfo | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<false | "usage" | "account">(false);
  const resetsIn = useResetsIn(usage?.resetsAt);
  const scroller = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const autoOpened = useRef(false);

  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) router.replace("/?auth=login");
      else setError(err instanceof Error ? err.message : "Something went wrong.");
    },
    [router],
  );

  const loadDocuments = useCallback(() => api.documents().then((r) => setDocuments(r.documents)).catch(handleError), [handleError]);
  const loadUsage = useCallback(() => api.usage().then((r) => setUsage(r.usage)).catch(() => {}), []);
  useEffect(() => {
    if (email) void loadUsage();
  }, [email, loadUsage]);
  const loadConversations = useCallback(() => api.conversations().then((r) => setConversations(r.conversations)).catch(handleError), [handleError]);

  useEffect(() => {
    api
      .me()
      .then((r) => {
        setEmail(r.user.email);
        void loadDocuments();
        void loadConversations();
      })
      .catch(handleError);
  }, [handleError, loadDocuments, loadConversations]);

  // Desktop sidebar: remember collapsed state; ⌘B / Ctrl+B toggles it.
  useEffect(() => {
    setCollapsed(localStorage.getItem("sidebar-collapsed") === "1");
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setCollapsed((c) => !c);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => localStorage.setItem("sidebar-collapsed", collapsed ? "1" : "0"), [collapsed]);

  // First visit with no documents: open the upload dialog straight away.
  useEffect(() => {
    if (documents && documents.length === 0 && !autoOpened.current) {
      autoOpened.current = true;
      setUploadOpen(true);
    }
  }, [documents]);

  // Keep sidebar statuses live while anything is processing.
  const processing = (documents ?? []).some((d) => d.pending && (d.pending.status === "queued" || d.pending.status === "processing"));
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(loadDocuments, 1500);
    return () => clearInterval(t);
  }, [processing, loadDocuments]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, streaming, status]);

  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input]);

  async function openConversation(id: string | null) {
    abortRef.current?.abort();
    setActiveId(id);
    setSource(null);
    setStreaming(null);
    setError(null);
    setMenuOpen(false);
    if (!id) {
      setMessages([]);
      textarea.current?.focus();
      return;
    }
    try {
      setMessages((await api.conversation(id)).messages);
    } catch (err) {
      handleError(err);
    }
  }

  async function deleteConversation(id: string) {
    setConversations((cs) => cs.filter((c) => c.id !== id)); // remove right away so the row animates out
    await api.deleteConversation(id).catch(handleError);
    if (activeId === id) await openConversation(null);
    void loadConversations();
  }

  async function deleteDocument(doc: DocumentInfo) {
    try {
      await api.deleteDocument(doc.id);
      setScope((s) => {
        const n = new Set(s);
        n.delete(doc.id);
        return n;
      });
      await loadDocuments();
      if (activeId) await openConversation(activeId);
    } catch (err) {
      handleError(err);
    }
  }

  /** Ask a question; with `editMessageId`, replace that earlier question and everything after it. */
  async function send(question: string, onlyDocument?: string, editMessageId?: string) {
    const text = question.trim();
    if (!text || streaming) return;
    setError(null);
    setInput("");
    setMenuOpen(false);
    let convId = activeId;
    try {
      if (!convId) {
        convId = (await api.createConversation()).conversation.id;
        setActiveId(convId);
      }
    } catch (err) {
      handleError(err);
      return;
    }

    const localId = `local-${Date.now()}`;
    const userMsg: UIMessage = { id: localId, uiKey: localId, role: "user", content: text, segments: null, status: "answered", createdAt: new Date().toISOString(), sources: [], animated: true };
    setSource(null);
    setMessages((m) => {
      const cut = editMessageId ? m.findIndex((x) => x.id === editMessageId) : -1;
      return [...(cut >= 0 ? m.slice(0, cut) : m), userMsg];
    });
    let draft = newDraft();
    setStreaming(draft);
    setStatus([]);

    const controller = new AbortController();
    abortRef.current = controller;
    const documentIds = onlyDocument ? [onlyDocument] : scope.size ? [...scope] : undefined;
    try {
      await ask(
        convId,
        text,
        documentIds,
        (e) => {
          if (e.event === "meta") {
            // Swap in the server id so this question can be edited later (uiKey keeps it mounted).
            setMessages((m) => m.map((x) => (x.id === localId ? { ...x, id: e.data.userMessageId } : x)));
            return;
          }
          if (e.event === "status") {
            setStatus((s) => [...s.filter((x) => x.stage !== e.data.stage), e.data]);
            return;
          }
          if (e.event === "reset") draft = newDraft();
          else if (e.event === "segment") draft = { ...draft, segments: [...(draft.segments ?? []), { text: "", cites: [] }] };
          else if (e.event === "delta") {
            const segs = [...(draft.segments ?? [])];
            if (!segs.length) segs.push({ text: "", cites: [] });
            segs[segs.length - 1] = { ...segs[segs.length - 1], text: segs[segs.length - 1].text + e.data.text };
            draft = { ...draft, segments: segs, content: draft.content + e.data.text };
          } else if (e.event === "citation") {
            const s = e.data.source;
            const segs = [...(draft.segments ?? [])];
            const last = segs[segs.length - 1];
            if (last && !last.cites.includes(s.n)) segs[segs.length - 1] = { ...last, cites: [...last.cites, s.n] };
            const sources = draft.sources.some((x) => x.n === s.n) ? draft.sources : [...draft.sources, { ...s, outdated: false }];
            draft = { ...draft, segments: segs, sources };
          } else if (e.event === "done") {
            // Same uiKey: the element that streamed the answer stays mounted, so nothing re-animates.
            const saved: UIMessage = { ...e.data.message, uiKey: draft.uiKey, animated: true };
            setMessages((m) => [...m, saved]);
            setStreaming(null);
            return;
          } else if (e.event === "error") {
            setError(e.data.error);
          }
          setStreaming(draft);
        },
        controller.signal,
        editMessageId,
      );
    } catch (err) {
      if (!controller.signal.aborted) handleError(err);
    } finally {
      setStreaming(null);
      setStatus([]);
      void loadConversations();
      void loadUsage();
    }
  }

  async function logout() {
    abortRef.current?.abort();
    await api.logout().catch(() => {});
    router.replace("/");
  }

  if (!email || !documents) {
    return (
      <div className="flex h-dvh items-center justify-center bg-black">
        <motion.div animate={{ opacity: [0.4, 1, 0.4] }} transition={{ duration: 1.6, repeat: Infinity }}>
          <Logo />
        </motion.div>
      </div>
    );
  }

  const readyDocs = documents.filter((d) => d.current);
  const scopeNames = documents.filter((d) => scope.has(d.id)).map((d) => d.name);
  const suggestions = readyDocs.flatMap((d) => (d.current?.suggestedQuestions ?? []).map((q) => ({ q, docId: d.id, doc: d.name }))).slice(0, 4);
  const title = conversations.find((c) => c.id === activeId)?.title ?? "New chat";
  const thread: UIMessage[] = streaming ? [...messages, streaming] : messages;

  const sidebar = (
    <Sidebar
      email={email}
      conversations={conversations}
      activeId={activeId}
      documents={documents}
      scope={scope}
      onScopeChange={setScope}
      onNewChat={() => openConversation(null)}
      onOpenChat={(id) => openConversation(id)}
      onDeleteChat={deleteConversation}
      onUpload={() => {
        setReplaceTarget(null);
        setUploadOpen(true);
      }}
      onNewVersion={(doc) => {
        setReplaceTarget(doc);
        setUploadOpen(true);
      }}
      onDeleteDocument={deleteDocument}
      onAsk={(q, id) => void send(q, id)}
      onLogout={logout}
      onSettings={() => setSettingsOpen("account")}
      onClose={() => setMenuOpen(false)}
      onCollapse={() => setCollapsed(true)}
    />
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-black">
      <motion.div
        className="hidden shrink-0 overflow-hidden md:block"
        initial={false}
        animate={{ width: collapsed ? 0 : 288, opacity: collapsed ? 0 : 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 38 }}
        aria-hidden={collapsed}
        inert={collapsed}
      >
        {sidebar}
      </motion.div>
      <AnimatePresence>
        {menuOpen && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm md:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMenuOpen(false)} />
            <motion.div className="fixed inset-y-0 left-0 z-50 md:hidden" initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ type: "spring", stiffness: 340, damping: 34 }}>
              {sidebar}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <main className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/[0.06] px-4">
          <button onClick={() => setMenuOpen(true)} className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white md:hidden" aria-label="Open menu">
            <Menu size={18} />
          </button>
          <AnimatePresence>
            {collapsed && (
              <motion.button
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                onClick={() => setCollapsed(false)}
                className="hidden rounded-lg p-1.5 text-neutral-400 transition hover:bg-white/10 hover:text-white md:block"
                aria-label="Expand sidebar"
                title="Expand sidebar (⌘B)"
              >
                <PanelLeftOpen size={17} />
              </motion.button>
            )}
          </AnimatePresence>
          <h1 className="min-w-0 flex-1 truncate text-sm text-neutral-300">{title}</h1>
          {usage && (
            <button
              onClick={() => setSettingsOpen("usage")}
              title="Usage limits"
              className="hidden items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-neutral-400 transition hover:bg-white/10 hover:text-white sm:inline-flex"
            >
              <Gauge size={13} />
              <span className="tabular-nums">{usage.limitReached ? "Limit reached" : `${usage.remaining} left today`}</span>
              <span className="h-1 w-10 overflow-hidden rounded-full bg-white/10">
                <span className={`block h-full rounded-full transition-[width,background-color] duration-700 ${usageColor(usage.used, usage.limit)}`} style={{ width: `${usage.limit ? Math.min(100, (usage.used / usage.limit) * 100) : 0}%` }} />
              </span>
            </button>
          )}
          <button onClick={() => setSettingsOpen("account")} aria-label="Settings" title="Settings" className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-white/10 hover:text-white">
            <Settings size={15} />
          </button>
          <button onClick={logout} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-neutral-400 transition hover:bg-white/10 hover:text-white">
            <LogOut size={13} /> Log out
          </button>
        </header>

        <div ref={scroller} className="scrollbar-thin flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-5 pb-10 pt-8">
            {thread.length === 0 && (
              <div className="pt-[8vh] text-center">
                <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
                  <BlurText text={readyDocs.length ? "What would you like to know?" : "Let's add your first document."} step={0.06} />
                </h2>
                <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }} className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-neutral-500">
                  {readyDocs.length
                    ? `Searching ${readyDocs.length} document${readyDocs.length === 1 ? "" : "s"}. Every sentence links to the exact quote it came from — and if your documents don't say, you'll hear that instead of a guess.`
                    : "Upload a PDF, Word or text file. As soon as it's indexed, ask anything about it."}
                </motion.p>
                {!readyDocs.length && (
                  <motion.button
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.6 }}
                    onClick={() => setUploadOpen(true)}
                    className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-black transition hover:bg-neutral-200"
                  >
                    <Upload size={15} /> Upload a document
                  </motion.button>
                )}
                {suggestions.length > 0 && (
                  <div className="mt-10 grid gap-2.5 text-left sm:grid-cols-2">
                    {suggestions.map((s, i) => (
                      <motion.div key={s.q} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 + i * 0.07 }}>
                        <button onClick={() => send(s.q, s.docId)} className="block h-full w-full text-left">
                          <SpotlightCard className="h-full p-4 transition hover:border-white/25">
                            <p className="text-sm leading-snug text-neutral-200">{s.q}</p>
                            <p className="mt-2 truncate text-[11px] text-neutral-600">{s.doc}</p>
                          </SpotlightCard>
                        </button>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-9">
              {thread.map((m) => {
                const key = m.uiKey ?? m.id;
                if (m.role === "user") {
                  return (
                    <UserMessage
                      key={key}
                      content={m.content}
                      animate={!!m.animated}
                      canEdit={!streaming && !m.id.startsWith("local-")}
                      onSave={(text) => void send(text, undefined, m.id)}
                    />
                  );
                }
                const isStreaming = streaming !== null && m === streaming;
                return (
                  <motion.div key={key} initial={m.animated ? { opacity: 0 } : false} animate={{ opacity: 1 }} className="flex gap-3.5">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5">
                      <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden>
                        <rect x="3" y="2" width="18" height="20" rx="4" fill="#fff" />
                      </svg>
                    </div>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <AnswerView
                        message={m}
                        animate={!!m.animated}
                        streaming={isStreaming}
                        status={isStreaming ? status : undefined}
                        activeSource={source?.key === key ? source.source.n : null}
                        onSelectSource={(s) => setSource({ key, source: s })}
                      />
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="shrink-0 px-4 pb-4 pt-2">
          <div className="mx-auto max-w-3xl">
            <AnimatePresence>
              {error && (
                <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-sm text-neutral-200">
                  {error}
                  <button onClick={() => setError(null)} className="text-neutral-500 hover:text-white" aria-label="Dismiss">
                    ✕
                  </button>
                </motion.p>
              )}
            </AnimatePresence>
            <AnimatePresence>
              {usage?.limitReached && (
                <motion.button
                  type="button"
                  onClick={() => setSettingsOpen("usage")}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  className="mb-2 flex w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-left text-xs text-neutral-300 transition hover:bg-white/[0.07]"
                >
                  <Gauge size={14} className="shrink-0" />
                  <span className="flex-1">Daily Gemini limit reached. Answers resume in {resetsIn}; documents and search still work.</span>
                  <span className="text-neutral-500">Details</span>
                </motion.button>
              )}
            </AnimatePresence>
            {scopeNames.length > 0 && (
              <p className="mb-2 truncate px-1 text-xs text-neutral-500">
                Only searching <span className="text-neutral-300">{scopeNames.join(", ")}</span>
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
              className="flex items-end gap-1 rounded-2xl border border-white/10 bg-neutral-950 p-2 transition focus-within:border-white/30 focus-within:shadow-[0_0_0_4px_rgba(255,255,255,0.05),0_0_60px_-15px_rgba(255,255,255,0.25)]"
            >
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={() => {
                  setReplaceTarget(null);
                  setUploadOpen(true);
                }}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-neutral-400 transition hover:bg-white/10 hover:text-white"
                aria-label="Upload a document"
                title="Upload a document"
              >
                <Paperclip size={17} />
              </motion.button>
              <textarea
                ref={textarea}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                rows={1}
                placeholder={readyDocs.length ? "Ask anything about your documents…" : "Upload a document to start asking"}
                disabled={!readyDocs.length}
                className="max-h-[200px] flex-1 resize-none bg-transparent py-2 text-[15px] leading-relaxed outline-none placeholder:text-neutral-600 disabled:cursor-not-allowed"
              />
              {streaming ? (
                <button type="button" onClick={() => abortRef.current?.abort()} className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 text-white transition hover:bg-white/10" aria-label="Stop">
                  <Square size={12} fill="currentColor" />
                </button>
              ) : (
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  disabled={!input.trim() || !readyDocs.length}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-black transition hover:bg-neutral-200 disabled:bg-white/10 disabled:text-neutral-600"
                  aria-label="Send"
                >
                  <ArrowUp size={16} />
                </motion.button>
              )}
            </form>
            <p className="mt-2 text-center text-[11px] text-neutral-600">Answers come only from your documents, and every quote is checked before it&apos;s shown.</p>
          </div>
        </div>
      </main>

      <AnimatePresence>{source && <SourcePanel key="source" source={source.source} onClose={() => setSource(null)} />}</AnimatePresence>

      <UploadFlow
        open={uploadOpen}
        firstTime={documents.length === 0}
        documents={documents}
        replaceTarget={replaceTarget}
        onClose={() => {
          setUploadOpen(false);
          setReplaceTarget(null);
        }}
        onChanged={() => {
          void loadDocuments();
          void loadUsage();
        }}
        onAsk={(q, id) => void send(q, id)}
      />

      <SettingsModal
        open={settingsOpen !== false}
        initialTab={settingsOpen || "account"}
        onClose={() => setSettingsOpen(false)}
        email={email}
        usage={usage}
        stats={{ documents: documents.length, chats: conversations.length }}
        onRefresh={loadUsage}
        onLogout={logout}
      />
    </div>
  );
}
