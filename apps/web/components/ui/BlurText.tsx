"use client";

import { motion } from "motion/react";

/** Words blur in one after another (in the spirit of ReactBits' Blur Text). */
export function BlurText({ text, className = "", delay = 0, step = 0.08 }: { text: string; className?: string; delay?: number; step?: number }) {
  const words = text.split(" ");
  return (
    <span className={className}>
      {words.map((word, i) => (
        <motion.span
          key={`${word}-${i}`}
          className="inline-block will-change-transform"
          initial={{ opacity: 0, filter: "blur(12px)", y: 14 }}
          animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
          transition={{ duration: 0.7, delay: delay + i * step, ease: [0.2, 0.7, 0.2, 1] }}
        >
          {word}
          {i < words.length - 1 ? " " : ""}
        </motion.span>
      ))}
    </span>
  );
}
