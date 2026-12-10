"use client";

import { Check } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";

/**
 * Looping illustration of retrieval-augmented generation, in four phases:
 *  0 ingest    documents send passages into a vector space, where they settle as points
 *  1 query     a question drops into the space; a radar pulse searches outwards
 *  2 retrieve  the nearest passages light up, linked to the query with similarity scores
 *  3 answer    a cited, verified answer is composed from them
 */

const SIZE = 560;
const CENTER = { x: 320, y: 262 };
const RADIUS = 172;
const QUERY = { x: 350, y: 232 };
const DOCS = [
  { x: 40, y: 172 },
  { x: 40, y: 262 },
  { x: 40, y: 352 },
];
const PHASES = ["Ingest", "Embed", "Retrieve", "Answer"] as const;
const DURATIONS = [2600, 1500, 1900, 3600];

// Deterministic points (same on server and client) inside the vector-space circle.
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}
const rand = seeded(42);
const POINTS = Array.from({ length: 56 }, (_, i) => {
  const a = rand() * Math.PI * 2;
  const r = Math.sqrt(rand()) * (RADIUS - 18);
  return { id: i, x: CENTER.x + Math.cos(a) * r, y: CENTER.y + Math.sin(a) * r, doc: i % 3 };
});
const NEAREST = [...POINTS]
  .sort((a, b) => Math.hypot(a.x - QUERY.x, a.y - QUERY.y) - Math.hypot(b.x - QUERY.x, b.y - QUERY.y))
  .slice(1, 4); // skip the closest one so lines are visible
const SCORES = ["0.86", "0.81", "0.77"];
const nearestIds = new Set(NEAREST.map((p) => p.id));

const pct = (v: number) => `${(v / SIZE) * 100}%`;

export function RagGraphic() {
  const [phase, setPhase] = useState(0);
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => {
      if (phase === PHASES.length - 1) {
        setPhase(0);
        setCycle((c) => c + 1);
      } else setPhase((p) => p + 1);
    }, DURATIONS[phase]);
    return () => clearTimeout(t);
  }, [phase]);

  const retrieving = phase >= 2;

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[min(560px,72vh)] select-none">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        <defs>
          <radialGradient id="rg-space" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.07" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <filter id="rg-glow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>

        {/* Vector space: soft fill, rings, slowly rotating dashed orbit, axes */}
        <circle cx={CENTER.x} cy={CENTER.y} r={RADIUS} fill="url(#rg-space)" />
        {[1, 0.66, 0.33].map((k) => (
          <circle key={k} cx={CENTER.x} cy={CENTER.y} r={RADIUS * k} fill="none" stroke="#fff" strokeOpacity={0.08} />
        ))}
        <motion.circle
          cx={CENTER.x}
          cy={CENTER.y}
          r={RADIUS + 14}
          fill="none"
          stroke="#fff"
          strokeOpacity={0.18}
          strokeDasharray="2 10"
          style={{ originX: `${CENTER.x}px`, originY: `${CENTER.y}px` }}
          animate={{ rotate: 360 }}
          transition={{ duration: 60, repeat: Infinity, ease: "linear" }}
        />
        <line x1={CENTER.x - RADIUS} y1={CENTER.y} x2={CENTER.x + RADIUS} y2={CENTER.y} stroke="#fff" strokeOpacity={0.05} />
        <line x1={CENTER.x} y1={CENTER.y - RADIUS} x2={CENTER.x} y2={CENTER.y + RADIUS} stroke="#fff" strokeOpacity={0.05} />

        {/* Documents */}
        {DOCS.map((d, i) => (
          <g key={i}>
            <motion.rect
              x={d.x}
              y={d.y - 30}
              width={46}
              height={60}
              rx={7}
              fill="#0a0a0a"
              stroke="#fff"
              animate={{ strokeOpacity: phase === 0 ? [0.25, 0.8, 0.25] : 0.25 }}
              transition={{ duration: 1.2, repeat: phase === 0 ? Infinity : 0, delay: i * 0.2 }}
            />
            {[0, 1, 2, 3, 4].map((l) => (
              <rect key={l} x={d.x + 8} y={d.y - 20 + l * 9} width={l === 4 ? 18 : 30} height={3} rx={1.5} fill="#fff" fillOpacity={0.35} />
            ))}
          </g>
        ))}

        {/* Passage points: fly in from their document during ingest, then stay */}
        {POINTS.map((p) => {
          const from = DOCS[p.doc];
          const hit = retrieving && nearestIds.has(p.id);
          return (
            <motion.circle
              key={`${cycle}-${p.id}`}
              r={hit ? 6 : 3}
              fill="#fff"
              initial={{ cx: from.x + 46, cy: from.y, opacity: 0 }}
              animate={{
                cx: p.x,
                cy: p.y,
                opacity: hit ? 1 : phase === 3 ? 0.18 : retrieving ? 0.25 : 0.55,
              }}
              transition={{
                cx: { duration: 0.9, delay: (p.id % 28) * 0.05, ease: [0.2, 0.7, 0.2, 1] },
                cy: { duration: 0.9, delay: (p.id % 28) * 0.05, ease: [0.2, 0.7, 0.2, 1] },
                opacity: { duration: 0.4, delay: phase === 0 ? (p.id % 28) * 0.05 : 0 },
              }}
            />
          );
        })}

        {/* Glow behind retrieved points */}
        {retrieving &&
          NEAREST.map((p) => (
            <motion.circle key={`glow-${p.id}`} cx={p.x} cy={p.y} r={10} fill="#fff" filter="url(#rg-glow)" initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} />
          ))}

        {/* Query node with radar pulses */}
        <AnimatePresence>
          {phase >= 1 && (
            <motion.g key={`q-${cycle}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {[0, 0.5].map((delay) => (
                <motion.circle
                  key={delay}
                  cx={QUERY.x}
                  cy={QUERY.y}
                  fill="none"
                  stroke="#fff"
                  initial={{ r: 0, strokeOpacity: 0.8 }}
                  animate={{ r: 110, strokeOpacity: 0 }}
                  transition={{ duration: 1.6, delay, repeat: phase === 1 ? Infinity : 0, ease: "easeOut" }}
                />
              ))}
              <motion.circle cx={QUERY.x} cy={QUERY.y} fill="#fff" filter="url(#rg-glow)" initial={{ r: 0 }} animate={{ r: 12 }} />
              <motion.circle
                cx={QUERY.x}
                cy={QUERY.y}
                fill="#fff"
                initial={{ r: 0, cy: QUERY.y - 120 }}
                animate={{ r: 7, cy: QUERY.y }}
                transition={{ type: "spring", stiffness: 220, damping: 16 }}
              />
            </motion.g>
          )}
        </AnimatePresence>

        {/* Similarity links */}
        {retrieving &&
          NEAREST.map((p, i) => (
            <g key={`link-${cycle}-${p.id}`}>
              <motion.line
                x1={QUERY.x}
                y1={QUERY.y}
                x2={p.x}
                y2={p.y}
                stroke="#fff"
                strokeWidth={1.25}
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 0.85 }}
                transition={{ duration: 0.5, delay: i * 0.18 }}
              />
              <motion.text
                x={(QUERY.x + p.x) / 2 + 6}
                y={(QUERY.y + p.y) / 2 - 6}
                fill="#fff"
                fontSize={11}
                className="font-mono"
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.75 }}
                transition={{ delay: 0.4 + i * 0.18 }}
              >
                {SCORES[i]}
              </motion.text>
            </g>
          ))}

        {/* Retrieved passages flow down into the answer */}
        {phase === 3 &&
          NEAREST.map((p, i) => (
            <motion.path
              key={`flow-${cycle}-${p.id}`}
              d={`M ${p.x} ${p.y} C ${p.x} ${p.y + 120}, ${300} ${400}, ${300} ${448}`}
              fill="none"
              stroke="#fff"
              strokeDasharray="3 5"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 0.45 }}
              transition={{ duration: 0.7, delay: i * 0.12 }}
            />
          ))}
      </svg>

      {/* Query pill */}
      <AnimatePresence>
        {phase >= 1 && (
          <motion.div
            key={`pill-${cycle}`}
            className="absolute -translate-x-1/2 whitespace-nowrap rounded-full border border-white/20 bg-black/80 px-3.5 py-1.5 text-xs text-white shadow-[0_0_30px_-5px_rgba(255,255,255,0.4)] backdrop-blur"
            style={{ left: pct(QUERY.x), top: pct(QUERY.y - 92) }}
            initial={{ opacity: 0, y: -10, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.45 }}
          >
            What&apos;s the hotel cap in Europe?
          </motion.div>
        )}
      </AnimatePresence>

      {/* Answer card */}
      <AnimatePresence>
        {phase === 3 && (
          <motion.div
            key={`ans-${cycle}`}
            className="absolute w-[min(78%,340px)] -translate-x-1/2 rounded-2xl border border-white/15 bg-neutral-950/90 p-4 shadow-[0_30px_80px_-20px_rgba(255,255,255,0.25)] backdrop-blur"
            style={{ left: pct(300), top: pct(450) }}
            initial={{ opacity: 0, y: 16, scale: 0.96, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: 8, filter: "blur(4px)" }}
            transition={{ duration: 0.55, delay: 0.45, ease: [0.2, 0.7, 0.2, 1] }}
          >
            <p className="text-[13px] leading-relaxed text-neutral-200">
              Hotels in Europe are capped at <span className="font-semibold text-white">220 EUR</span> per night
              <span className="relative -top-0.5 mx-1 inline-flex h-4 min-w-4 items-center justify-center rounded bg-white px-1 font-mono text-[10px] font-semibold text-black">1</span>
            </p>
            <div className="mt-2.5 flex items-center justify-between border-t border-white/10 pt-2.5 text-[10px] text-neutral-500">
              <span className="font-mono">Travel-Policy.pdf · p. 3</span>
              <span className="flex items-center gap-1 text-neutral-300">
                <Check size={11} /> quote verified
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Phase indicator */}
      <div className="absolute inset-x-0 top-0 flex justify-center gap-1.5">
        {PHASES.map((label, i) => (
          <div key={label} className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors duration-300 ${i === phase ? "border-white/40 text-white" : "border-white/10 text-neutral-600"}`}>
            <span className="relative h-1 w-1 rounded-full bg-current" />
            {String(i + 1).padStart(2, "0")} {label}
          </div>
        ))}
      </div>
    </div>
  );
}

