"use client";

import { Pencil } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState } from "react";

function fit(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
}

interface Props {
  content: string;
  animate: boolean;
  /** Editing is off while an answer is streaming, or for a message not yet saved. */
  canEdit: boolean;
  onSave: (text: string) => void;
}

/** A question bubble that can be edited in place; saving re-asks it. */
export function UserMessage({ content, animate, canEdit, onSave }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(content);
  const area = useRef<HTMLTextAreaElement | null>(null);

  // The editor mounts only after the bubble's exit animation (AnimatePresence mode="wait"),
  // so focus and size it when the element actually appears, not when `editing` flips.
  const attach = (el: HTMLTextAreaElement | null) => {
    if (el && !area.current) {
      fit(el);
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
    area.current = el;
  };

  const save = () => {
    const text = draft.trim();
    if (!text) return;
    setEditing(false);
    // Always re-ask, even if unchanged: that doubles as "retry" after a failed answer.
    onSave(text);
  };
  const cancel = () => {
    setDraft(content);
    setEditing(false);
  };

  return (
    <motion.div
      initial={animate ? { opacity: 0, y: 12, scale: 0.98 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 380, damping: 30 }}
      className="group flex items-start justify-end gap-2"
    >
      <AnimatePresence mode="wait" initial={false}>
        {editing ? (
          <motion.div
            key="edit"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="w-full max-w-[85%] rounded-2xl border border-white/25 bg-neutral-950 p-3 shadow-[0_0_0_4px_rgba(255,255,255,0.05)]"
          >
            <textarea
              ref={attach}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                fit(e.target);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  save();
                } else if (e.key === "Escape") cancel();
              }}
              rows={1}
              aria-label="Edit your question"
              className="w-full resize-none bg-transparent px-1 text-[15px] leading-relaxed text-white outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[11px] text-neutral-600">Enter to save · Esc to cancel</span>
              <div className="flex gap-1.5">
                <button onClick={cancel} className="rounded-lg px-3 py-1.5 text-xs text-neutral-400 transition hover:bg-white/10 hover:text-white">
                  Cancel
                </button>
                <button
                  onClick={save}
                  disabled={!draft.trim()}
                  className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-black transition hover:bg-neutral-200 disabled:opacity-40"
                >
                  Save &amp; ask
                </button>
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.div key="view" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="flex max-w-[85%] items-start gap-2">
            {canEdit && (
              <button
                onClick={() => {
                  setDraft(content);
                  setEditing(true);
                }}
                className="mt-1.5 rounded-lg p-1.5 text-neutral-500 opacity-0 transition hover:bg-white/10 hover:text-white focus:opacity-100 group-hover:opacity-100"
                aria-label="Edit question"
                title="Edit question"
              >
                <Pencil size={13} />
              </button>
            )}
            <div className="whitespace-pre-wrap rounded-2xl rounded-br-md bg-white px-4 py-2.5 text-[15px] leading-relaxed text-black">{content}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
