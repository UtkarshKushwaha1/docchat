"use client";

import type { Element, ElementContent, Root, Text } from "hast";
import { useMemo, useRef } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Segment, Source } from "@/lib/api";
import { pageLabel } from "./AnswerView";

const CITE = "#cite-";

/**
 * Joins verified segments into one Markdown document, with each segment's citations as
 * `[n](#cite-n)` links right after its text. In a table row the markers go inside the last
 * cell (before the closing pipe), so they don't create an extra column.
 */
const LIST_ITEM = /^(?:[-*+] |\d+[.)] )/;
const BLOCK_START = /^(?:[-*+] |\d+[.)] |#{1,6} |\|)/;

/** Gives a segment that starts a list item, heading or table row the line break it needs (older answers lack them). */
function withBlockBreak(text: string, prev: string | undefined): string {
  if (prev === undefined || /^\s*\n/.test(text)) return text;
  const body = text.trimStart();
  const prevLine = prev.split("\n").pop()!.trim();
  if (/^#{1,6} /.test(prevLine)) return "\n\n" + body; // nothing continues a heading's line
  if (!BLOCK_START.test(body)) return text;
  const sameBlock = (LIST_ITEM.test(body) && LIST_ITEM.test(prevLine)) || (body.startsWith("|") && prevLine.startsWith("|"));
  return (sameBlock ? "\n" : "\n\n") + body;
}

export function segmentsToMarkdown(segments: Segment[]): string {
  return segments
    .map(({ text: raw, cites }, i) => {
      const text = withBlockBreak(raw, segments[i - 1]?.text);
      if (!cites.length) return text;
      const marks = cites.map((n) => `[${n}](${CITE}${n})`).join("");
      const m = text.match(/^([\s\S]*?)(\s*\|\s*)?(\s*)$/);
      const body = m?.[1] ?? text;
      const pipe = m?.[2] ?? "";
      const tail = m?.[3] ?? "";
      return `${body} ${marks}${pipe}${tail}`;
    })
    .join("");
}

/** Rehype plugin: wraps each word in <span class="w" data-k="i"> (i = position in the answer) for the streaming reveal. */
function rehypeWords() {
  return (tree: Root) => {
    let k = 0;
    const walk = (node: Root | Element) => {
      const out: ElementContent[] = [];
      for (const child of node.children as ElementContent[]) {
        if (child.type === "text") {
          for (const part of (child as Text).value.split(/(\s+)/)) {
            if (!part) continue;
            if (/^\s+$/.test(part)) out.push({ type: "text", value: part });
            else out.push({ type: "element", tagName: "span", properties: { className: ["w"], dataK: k++ }, children: [{ type: "text", value: part }] });
          }
        } else {
          if (child.type === "element" && child.tagName !== "code" && child.tagName !== "pre") walk(child);
          out.push(child);
        }
      }
      node.children = out as typeof node.children;
    };
    walk(tree);
  };
}

interface Props {
  markdown: string;
  sources: Map<number, Source>;
  activeSource: number | null;
  onSelectSource: (s: Source) => void;
  /** Returns the reveal delay (ms) for a word/citation key, or undefined to not animate. */
  delayFor: (key: string, step?: number) => number | undefined;
}

export function AnswerMarkdown(props: Props) {
  // Renderers must keep the same identity across renders, or React remounts every word and
  // the reveal animation replays. They read the latest props through a ref instead.
  const latest = useRef(props);
  latest.current = props;
  const components = useMemo<Components>(() => ({
    span: ({ node: _node, className, children, ...rest }) => {
      if (className !== "w") return <span className={className} {...rest}>{children}</span>;
      const d = latest.current.delayFor(`w:${(rest as Record<string, unknown>)["data-k"]}`);
      return (
        <span className={d !== undefined ? "word-in" : undefined} style={d !== undefined ? { animationDelay: `${d}ms` } : undefined}>
          {children}
        </span>
      );
    },
    a: ({ node: _node, href, children, ...rest }) => {
      if (href?.startsWith(CITE)) {
        const { sources, activeSource, onSelectSource, delayFor, markdown } = latest.current;
        const n = Number(href.slice(CITE.length));
        const s = sources.get(n);
        const d = delayFor(`cite:${n}:${markdown.indexOf(`(${CITE}${n})`)}`, 60);
        return (
          <button
            type="button"
            onClick={() => s && onSelectSource(s)}
            title={s ? `${s.documentName}${pageLabel(s) ? ` · ${pageLabel(s)}` : ""}` : undefined}
            style={d !== undefined ? { animationDelay: `${d}ms` } : undefined}
            className={`${d !== undefined ? "pop-in" : ""} cite relative -top-[2px] mx-[2px] inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md px-1 align-middle font-mono text-[10px] font-semibold not-italic transition ${
              activeSource === n ? "bg-white text-black" : "bg-white/12 text-white hover:bg-white/25"
            }`}
          >
            {n}
          </button>
        );
      }
      return (
        <a href={href} target="_blank" rel="noreferrer noopener" {...rest}>
          {children}
        </a>
      );
    },
    table: ({ node: _node, children }) => (
      <div className="md-table">
        <table>{children}</table>
      </div>
    ),
  }), []);

  return (
    <div className="md">
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeWords]} components={components} skipHtml>
        {props.markdown}
      </Markdown>
    </div>
  );
}
