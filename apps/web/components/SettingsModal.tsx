"use client";

import { Clock, FileText, Gauge, LogOut, MessageSquare, RefreshCw, ShieldCheck, User } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import type { Usage } from "@/lib/api";
import { Modal } from "./ui/Modal";

type Tab = "usage" | "account" | "privacy";

interface Props {
  open: boolean;
  onClose: () => void;
  email: string;
  usage: Usage | null;
  stats: { documents: number; chats: number };
  onRefresh: () => Promise<void>;
  onLogout: () => void;
  /** Tab to show when opened (the top-bar meter opens Usage). */
  initialTab?: Tab;
}

/** "7 hr 12 min", re-rendered every 30 s. */
export function useResetsIn(resetsAt: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!resetsAt) return "";
  const mins = Math.max(0, Math.round((new Date(resetsAt).getTime() - now) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h} hr ${m} min` : `${m} min`;
}

/** Colour by share of the limit used: green, then amber, then red when nearly or fully used. */
export function usageColor(used: number, limit: number) {
  const pct = limit > 0 ? used / limit : 0;
  if (pct >= 0.9) return "bg-red-500";
  if (pct >= 0.6) return "bg-amber-400";
  return "bg-emerald-400";
}

function usageStroke(used: number, limit: number) {
  const pct = limit > 0 ? used / limit : 0;
  if (pct >= 0.9) return "#ef4444";
  if (pct >= 0.6) return "#fbbf24";
  return "#34d399";
}

const TABS: { id: Tab; label: string; icon: typeof User }[] = [
  { id: "account", label: "Account", icon: User },
  { id: "usage", label: "Usage", icon: Gauge },
  { id: "privacy", label: "Privacy", icon: ShieldCheck },
];

export function SettingsModal({ open, onClose, email, usage, stats, onRefresh, onLogout, initialTab = "account" }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  useEffect(() => {
    if (open) {
      setTab(initialTab);
      void onRefresh();
    }
  }, [open, initialTab, onRefresh]);

  return (
    <Modal open={open} onClose={onClose} label="Settings" className="max-w-3xl overflow-hidden">
      <div className="flex h-[min(600px,86vh)] flex-col sm:flex-row">
        <nav className="flex shrink-0 gap-1 border-b border-white/[0.08] bg-white/[0.015] p-3 sm:w-52 sm:flex-col sm:border-b-0 sm:border-r sm:p-4">
          <h2 className="mb-3 hidden px-2 pt-1 text-[15px] font-semibold tracking-tight text-white sm:block">Settings</h2>
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition ${tab === id ? "text-white" : "text-neutral-400 hover:text-white"}`}
            >
              {tab === id && <motion.span layoutId="settings-tab" className="absolute inset-0 rounded-lg bg-white/[0.08]" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <Icon size={15} className="relative" />
              <span className="relative">{label}</span>
            </button>
          ))}
        </nav>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="p-6 sm:p-8"
            >
              {tab === "usage" && <UsageTab usage={usage} onRefresh={onRefresh} />}
              {tab === "account" && <AccountTab email={email} stats={stats} onLogout={onLogout} />}
              {tab === "privacy" && <PrivacyTab />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </Modal>
  );
}

function Header({ title, subtitle, action }: { title: string; subtitle: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4 pr-8">
      <div>
        <h3 className="text-lg font-semibold tracking-tight text-white">{title}</h3>
        <p className="mt-1 text-sm text-neutral-500">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

function Ring({ used, limit }: { used: number; limit: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const left = limit > 0 ? Math.max(0, 1 - used / limit) : 0;
  return (
    <svg viewBox="0 0 128 128" className="h-32 w-32 -rotate-90">
      <circle cx="64" cy="64" r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="10" />
      <motion.circle
        cx="64"
        cy="64"
        r={r}
        fill="none"
        stroke={usageStroke(used, limit)}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={c}
        initial={{ strokeDashoffset: c }}
        animate={{ strokeDashoffset: c * (1 - left) }}
        transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

function Bar({ used, limit, delay = 0 }: { used: number; limit: number; delay?: number }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
      <motion.div
        className={`h-full rounded-full ${usageColor(used, limit)}`}
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.9, delay, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  );
}

function UsageTab({ usage, onRefresh }: { usage: Usage | null; onRefresh: () => Promise<void> }) {
  const resetsIn = useResetsIn(usage?.resetsAt);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await onRefresh().finally(() => setRefreshing(false));
  };

  return (
    <>
      <Header
        title="Usage limits"
        subtitle="Free Gemini quota for this server's key. Resets daily."
        action={
          <button onClick={refresh} aria-label="Refresh usage" className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-neutral-400 transition hover:border-white/25 hover:text-white">
            <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      {!usage ? (
        <div className="space-y-3">
          <div className="h-40 animate-pulse rounded-2xl bg-white/[0.03]" />
          <div className="h-52 animate-pulse rounded-2xl bg-white/[0.03]" />
        </div>
      ) : (
        <>
          <div className="flex flex-col items-center gap-6 rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.04] to-transparent p-6 sm:flex-row">
            <div className="relative shrink-0">
              <Ring used={usage.used} limit={usage.limit} />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-semibold tabular-nums tracking-tight text-white">{usage.remaining}</span>
                <span className="text-[11px] text-neutral-500">left today</span>
              </div>
            </div>
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <p className="text-base font-medium text-white">{usage.limitReached ? "Daily limit reached" : `About ${usage.remaining} questions left`}</p>
              <p className="mt-1 text-sm leading-relaxed text-neutral-400">
                {usage.limitReached
                  ? "Every model is out of today's free quota. Documents and search still work."
                  : "Each question or document summary uses one request. When a model runs out, the next one takes over."}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
                <Chip icon={<Clock size={12} />}>Resets in {resetsIn}</Chip>
                <Chip icon={<Gauge size={12} />}>
                  {usage.used} of {usage.limit} used
                </Chip>
              </div>
            </div>
          </div>

          <h4 className="mb-3 mt-7 text-xs font-medium uppercase tracking-wider text-neutral-500">By model</h4>
          <ul className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08]">
            {usage.models.map((m, i) => (
              <li key={m.model} className="px-4 py-3.5">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${m.exhausted ? "bg-red-500" : usageColor(m.used, m.limit)}`} />
                    <span className="truncate font-mono text-[13px] text-neutral-200">{m.model}</span>
                    {i === 0 && <span className="shrink-0 rounded-full border border-white/15 px-1.5 py-px text-[10px] text-neutral-400">primary</span>}
                  </span>
                  <span className={`shrink-0 text-xs tabular-nums ${m.exhausted ? "text-red-400" : "text-neutral-400"}`}>
                    {m.exhausted ? "Limit reached" : `${m.remaining} left`}
                    <span className="text-neutral-600">
                      {" "}
                      · {m.used}/{m.limit}
                      {!m.limitConfirmed && "*"}
                    </span>
                  </span>
                </div>
                <Bar used={m.used} limit={m.limit} delay={0.06 * (i + 1)} />
              </li>
            ))}
          </ul>

          <p className="mt-4 text-[11.5px] leading-relaxed text-neutral-500">
            Counted by this server. Gemini doesn&apos;t report what&apos;s left on each call, only the limit once a model runs out
            {usage.models.some((m) => !m.limitConfirmed) ? ", so limits marked * are assumed until then" : ""}. Requests made with the same key elsewhere aren&apos;t counted.
          </p>
        </>
      )}
    </>
  );
}

function Chip({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs text-neutral-300">
      {icon}
      {children}
    </span>
  );
}

function AccountTab({ email, stats, onLogout }: { email: string; stats: { documents: number; chats: number }; onLogout: () => void }) {
  return (
    <>
      <Header title="Account" subtitle="You're signed in with email and password." />
      <div className="flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.04] to-transparent p-5">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-lg font-semibold uppercase text-black">{email[0]}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white">{email}</p>
          <p className="mt-0.5 text-xs text-neutral-500">Personal workspace</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Stat icon={<FileText size={15} />} value={stats.documents} label={stats.documents === 1 ? "document" : "documents"} />
        <Stat icon={<MessageSquare size={15} />} value={stats.chats} label={stats.chats === 1 ? "chat" : "chats"} />
      </div>

      <div className="mt-8 flex items-center justify-between gap-4 rounded-2xl border border-white/[0.08] p-5">
        <div>
          <p className="text-sm font-medium text-white">Log out</p>
          <p className="mt-0.5 text-xs text-neutral-500">Your documents and chats stay saved for next time.</p>
        </div>
        <button onClick={onLogout} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-medium text-black transition hover:bg-neutral-200 active:scale-[0.98]">
          <LogOut size={13} /> Log out
        </button>
      </div>
    </>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] p-4">
      <div className="text-neutral-500">{icon}</div>
      <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight text-white">{value}</p>
      <p className="text-xs text-neutral-500">{label}</p>
    </div>
  );
}

function PrivacyTab() {
  const items = [
    { title: "Only you can see your documents", body: "Every search and answer is limited to your own account. Other users can't find or open your files." },
    { title: "Answers come only from your documents", body: "Each sentence is checked against the exact passage it quotes before you see it. If the documents don't say, you're told so." },
    { title: "Deleting really deletes", body: "Deleting a document removes the file, every version, its search index and any answers that quoted it. It can't be undone." },
    { title: "What is sent to Gemini", body: "Only your question, the last few messages of the chat, and the passages relevant to it, plus excerpts when a document is first summarised. Search embeddings are computed on this server." },
  ];
  return (
    <>
      <Header title="Privacy" subtitle="How your documents are handled." />
      <ul className="space-y-3">
        {items.map((it, i) => (
          <motion.li
            key={it.title}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            className="flex gap-3 rounded-2xl border border-white/[0.08] p-4"
          >
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-neutral-400" />
            <div>
              <p className="text-sm font-medium text-white">{it.title}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-neutral-400">{it.body}</p>
            </div>
          </motion.li>
        ))}
      </ul>
    </>
  );
}
