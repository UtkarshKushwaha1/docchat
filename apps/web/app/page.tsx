"use client";

import { ArrowRight } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthModal, type AuthMode } from "@/components/AuthModal";
import { BlurText } from "@/components/ui/BlurText";
import { RagGraphic } from "@/components/hero/RagGraphic";
import { DotGrid } from "@/components/ui/DotGrid";
import { Logo } from "@/components/ui/Logo";
import { ShinyText } from "@/components/ui/ShinyText";
import { api } from "@/lib/api";

const ease = [0.2, 0.7, 0.2, 1] as const;

export default function Landing() {
  const router = useRouter();
  const [auth, setAuth] = useState<AuthMode | null>(null);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    api.me().then(() => setSignedIn(true)).catch(() => {});
    const want = new URLSearchParams(window.location.search).get("auth");
    if (want === "login" || want === "signup") setAuth(want);
  }, []);

  async function logout() {
    await api.logout().catch(() => {});
    setSignedIn(false);
  }

  const start = () => (signedIn ? router.push("/chat") : setAuth("signup"));

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-black lg:h-dvh">
      {/* Background: interactive dot grid, a slowly breathing light, and a vignette */}
      <motion.div className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1.6 }}>
        <DotGrid />
      </motion.div>
      <motion.div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[70vmin] w-[70vmin] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/[0.07] blur-[120px] lg:left-[72%]"
        animate={{ scale: [1, 1.18, 1], opacity: [0.7, 1, 0.7] }}
        transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_65%_at_50%_50%,transparent_0%,#000_80%)]" />

      {/* Nav */}
      <motion.header
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease }}
        className="relative z-10 mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-6"
      >
        <Link href="/" aria-label="DocChat home">
          <Logo />
        </Link>
        <div className="flex items-center gap-2">
          {signedIn ? (
            <>
              <button onClick={logout} className="rounded-full px-4 py-2 text-sm text-neutral-300 transition hover:bg-white/10 hover:text-white">
                Log out
              </button>
              <Link href="/chat" className="rounded-full bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-neutral-200">
                Open app
              </Link>
            </>
          ) : (
            <button onClick={() => setAuth("login")} className="rounded-full bg-white px-5 py-2 text-sm font-medium text-black transition hover:bg-neutral-200">
              Log in
            </button>
          )}
        </div>
      </motion.header>

      {/* Hero */}
      <main className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 items-center gap-10 px-6 pb-12 pt-6 lg:grid-cols-[1.05fr_1fr] lg:gap-6 lg:pt-0">
        <div className="text-center lg:text-left">
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.2, ease }}
          className="mb-8 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1 text-xs backdrop-blur"
        >
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-60" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
          </span>
          <ShinyText>Answers you can verify, not just trust</ShinyText>
        </motion.div>

        <h1 className="text-[clamp(2.4rem,4.2vw,4.25rem)] font-semibold leading-[1.02] tracking-[-0.045em]">
          <BlurText text="Ask your documents." delay={0.35} />
          <br />
          <BlurText text="Get answers with proof." delay={0.75} className="text-neutral-500" />
        </h1>

        <motion.p
          initial={{ opacity: 0, y: 12, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{ duration: 0.8, delay: 1.35, ease }}
          className="mx-auto mt-7 max-w-xl text-base leading-relaxed text-neutral-400 md:text-lg lg:mx-0"
        >
          Upload contracts, policies, reports or manuals. DocChat answers from them alone, and every sentence links to the exact quote it came from.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 1.6, ease }}
          className="mt-9 flex flex-wrap items-center justify-center gap-3 lg:justify-start"
        >
          <motion.button
            onClick={start}
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            className="group relative inline-flex items-center gap-2 overflow-hidden rounded-full bg-white px-7 py-3.5 text-[15px] font-medium text-black shadow-[0_0_50px_-8px_rgba(255,255,255,0.55)]"
          >
            <span aria-hidden className="sweep absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-black/10 to-transparent" />
            <span className="relative">{signedIn ? "Open your documents" : "Get started"}</span>
            <ArrowRight size={16} className="relative transition-transform group-hover:translate-x-1" />
          </motion.button>
          {!signedIn && (
            <motion.button
              onClick={() => setAuth("login")}
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              className="rounded-full border border-white/15 bg-black/40 px-7 py-3.5 text-[15px] text-white backdrop-blur transition-colors hover:border-white/40"
            >
              Log in
            </motion.button>
          )}
        </motion.div>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 2 }}
            className="mt-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 font-mono text-[11px] uppercase tracking-wider text-neutral-600 lg:justify-start"
          >
            <span>Hybrid search</span>
            <span className="h-1 w-1 rounded-full bg-neutral-700" />
            <span>Verified citations</span>
            <span className="h-1 w-1 rounded-full bg-neutral-700" />
            <span>Private per user</span>
          </motion.div>
        </div>

        <motion.div
          initial={{ opacity: 0, scale: 0.92, filter: "blur(10px)" }}
          animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
          transition={{ duration: 1.1, delay: 0.6, ease }}
          className="hidden px-4 pb-6 md:block"
        >
          <RagGraphic />
        </motion.div>
      </main>

      <AuthModal mode={auth} onModeChange={setAuth} onClose={() => setAuth(null)} />
    </div>
  );
}
