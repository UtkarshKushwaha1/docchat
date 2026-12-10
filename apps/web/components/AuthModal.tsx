"use client";

import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Logo } from "./ui/Logo";
import { Modal } from "./ui/Modal";

export type AuthMode = "login" | "signup";

export function AuthModal({ mode, onModeChange, onClose }: { mode: AuthMode | null; onModeChange: (m: AuthMode) => void; onClose: () => void }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  useEffect(() => setError(null), [mode]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!mode) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") await api.login(email, password);
      else await api.signup(email, password);
      router.push("/chat");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setShakeKey((k) => k + 1);
      setBusy(false);
    }
  }

  return (
    <Modal open={mode !== null} onClose={busy ? undefined : onClose} label={mode === "signup" ? "Create account" : "Log in"} className="max-w-[420px]">
      <div className="p-8">
        <Logo className="text-sm" />
        <h2 className="mt-6 text-2xl font-semibold tracking-tight">{mode === "signup" ? "Create your account" : "Welcome back"}</h2>
        <p className="mt-1 text-sm text-neutral-400">
          {mode === "signup" ? "Your documents stay private to your account." : "Log in to keep asking your documents."}
        </p>

        <div className="relative mt-6 grid grid-cols-2 rounded-full border border-white/10 bg-white/[0.03] p-1 text-sm">
          {(["login", "signup"] as const).map((m) => (
            <button key={m} type="button" onClick={() => onModeChange(m)} className={`relative z-10 rounded-full py-1.5 transition-colors ${mode === m ? "text-black" : "text-neutral-400 hover:text-white"}`}>
              {mode === m && (
                <motion.span layoutId="auth-tab" className="absolute inset-0 -z-10 rounded-full bg-white" transition={{ type: "spring", stiffness: 420, damping: 34 }} />
              )}
              {m === "login" ? "Log in" : "Sign up"}
            </button>
          ))}
        </div>

        <form onSubmit={submit} key={shakeKey} className={`mt-6 space-y-3 ${shakeKey ? "shake" : ""}`}>
          <Field label="Email">
            <input
              type="email"
              required
              autoFocus
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="w-full bg-transparent px-4 py-3 text-[15px] outline-none placeholder:text-neutral-600"
            />
          </Field>
          <Field label="Password">
            <input
              type={show ? "text" : "password"}
              required
              minLength={8}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "At least 8 characters" : "••••••••"}
              className="w-full bg-transparent px-4 py-3 text-[15px] outline-none placeholder:text-neutral-600"
            />
            <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="px-3 text-neutral-500 hover:text-white">
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </Field>

          {error && (
            <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-sm text-neutral-200">
              {error}
            </motion.p>
          )}

          <button
            disabled={busy}
            className="group relative mt-2 flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-white py-3 text-[15px] font-medium text-black transition hover:bg-neutral-200 disabled:opacity-70"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : null}
            {busy ? "One moment…" : mode === "signup" ? "Create account" : "Log in"}
            {!busy && <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />}
          </button>
        </form>
      </div>
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-neutral-400">{label}</span>
      <span className="flex items-center rounded-xl border border-white/10 bg-white/[0.03] transition focus-within:border-white/40 focus-within:bg-white/[0.05] focus-within:shadow-[0_0_0_4px_rgba(255,255,255,0.06)]">
        {children}
      </span>
    </label>
  );
}
