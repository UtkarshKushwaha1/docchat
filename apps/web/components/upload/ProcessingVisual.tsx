"use client";

import { motion } from "motion/react";

const LINES = [92, 78, 85, 60, 88, 72, 90, 55, 80, 66];
const GRID = 8;

/**
 * The document's journey, drawn live:
 *  0 upload    page fills from the bottom as bytes arrive
 *  1 reading   lines appear while a scan beam sweeps the page
 *  2 chunking  lines separate into passages
 *  3 embedding particles stream from the page into a vector grid that lights up with real progress
 *  4 summary   the grid ripples
 *  5 indexing  the grid settles
 */
export function ProcessingVisual({ stage, uploadFrac, embedFrac }: { stage: number; uploadFrac: number; embedFrac: number }) {
  const lit = stage < 3 ? 0 : stage === 3 ? Math.round(embedFrac * GRID * GRID) : GRID * GRID;
  const groups = stage >= 2;

  return (
    <div className="relative flex h-52 items-center justify-center gap-6 sm:gap-10">
      {/* Page */}
      <motion.div
        initial={{ y: 30, opacity: 0, rotate: -4 }}
        animate={{ y: 0, opacity: 1, rotate: stage >= 3 ? -2 : 0, scale: stage >= 3 ? 0.92 : 1 }}
        transition={{ type: "spring", stiffness: 200, damping: 20 }}
        className="relative h-44 w-32 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-neutral-900 p-3 shadow-[0_20px_60px_-20px_rgba(255,255,255,0.25)]"
      >
        {/* Upload fill */}
        <motion.div className="absolute inset-x-0 bottom-0 bg-white/[0.07]" animate={{ height: `${(stage === 0 ? uploadFrac : 1) * 100}%` }} transition={{ ease: "easeOut" }} />
        <div className="relative space-y-[7px]">
          {LINES.map((w, i) => (
            <motion.div
              key={i}
              className="h-[5px] rounded-full bg-white"
              initial={{ opacity: 0, width: 0 }}
              animate={{
                opacity: stage === 0 ? 0.12 : stage >= 3 ? 0.25 : 0.7,
                width: `${w}%`,
                marginTop: groups && (i === 3 || i === 7) ? 14 : 0,
              }}
              transition={{ delay: stage === 1 ? i * 0.07 : 0, duration: 0.5, ease: [0.2, 0.7, 0.2, 1] }}
            />
          ))}
        </div>
        {/* Passage outlines */}
        {groups &&
          [
            [8, 34],
            [58, 34],
            [108, 34],
          ].map(([top, h], i) => (
            <motion.div
              key={i}
              className="absolute inset-x-1.5 rounded-md border border-dashed border-white/40"
              style={{ top: top + (i === 1 ? 12 : i === 2 ? 25 : 0), height: h }}
              initial={{ opacity: 0, scale: 1.1 }}
              animate={{ opacity: stage >= 3 ? 0.25 : 1, scale: 1 }}
              transition={{ delay: i * 0.12 }}
            />
          ))}
        {/* Scan beam */}
        {stage <= 2 && (
          <motion.div
            className="absolute inset-x-0 h-10 bg-gradient-to-b from-transparent via-white/25 to-transparent"
            initial={{ top: "-20%" }}
            animate={{ top: ["-20%", "100%"] }}
            transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
          />
        )}
      </motion.div>

      {/* Particle stream */}
      <div className="relative h-24 w-14 shrink-0 sm:w-20">
        {stage === 3 &&
          Array.from({ length: 7 }).map((_, i) => (
            <motion.span
              key={i}
              className="absolute left-0 h-1.5 w-1.5 rounded-full bg-white"
              style={{ top: `${12 + ((i * 37) % 76)}%` }}
              initial={{ x: 0, opacity: 0 }}
              animate={{ x: ["0%", "1100%"], opacity: [0, 1, 0] }}
              transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.16, ease: "easeInOut" }}
            />
          ))}
        {stage !== 3 && <div className="absolute top-1/2 h-px w-full bg-gradient-to-r from-white/0 via-white/15 to-white/0" />}
      </div>

      {/* Vector grid */}
      <div className="grid shrink-0 gap-[5px]" style={{ gridTemplateColumns: `repeat(${GRID}, minmax(0, 1fr))` }}>
        {Array.from({ length: GRID * GRID }).map((_, i) => {
          const on = i < lit;
          const ripple = stage === 4;
          const row = Math.floor(i / GRID);
          const col = i % GRID;
          return (
            <motion.span
              key={i}
              className="h-[9px] w-[9px] rounded-[3px] bg-white"
              animate={
                ripple
                  ? { opacity: [0.35, 1, 0.35], scale: [0.8, 1, 0.8] }
                  : { opacity: on ? 1 : 0.08, scale: on ? 1 : 0.7 }
              }
              transition={
                ripple
                  ? { duration: 1.2, repeat: Infinity, delay: (row + col) * 0.06 }
                  : { type: "spring", stiffness: 400, damping: 22 }
              }
            />
          );
        })}
      </div>
    </div>
  );
}

/** Animated check: circle draws, then the tick. */
export function DrawnCheck({ size = 72 }: { size?: number }) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 72 72" initial="hidden" animate="shown">
      <motion.circle
        cx="36"
        cy="36"
        r="33"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        variants={{ hidden: { pathLength: 0, opacity: 0 }, shown: { pathLength: 1, opacity: 1 } }}
        transition={{ duration: 0.6, ease: "easeOut" }}
      />
      <motion.path
        d="M23 37.5 L32 46 L50 27"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        variants={{ hidden: { pathLength: 0 }, shown: { pathLength: 1 } }}
        transition={{ duration: 0.4, delay: 0.5, ease: "easeOut" }}
      />
    </motion.svg>
  );
}
