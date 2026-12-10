/**
 * Greetings, thanks and "what can you do?" are not questions about the documents. Searching
 * the documents for "hi" finds nothing and produced "I couldn't find this in your documents",
 * which reads as broken. These get a fixed, friendly reply instead: no retrieval and no
 * model call (so no quota), and nothing is claimed about the documents beyond their names
 * and the questions their summaries suggested.
 */

export type SmallTalk = "greeting" | "thanks" | "bye" | "help";

const PATTERNS: [SmallTalk, RegExp][] = [
  ["greeting", /^(?:hi+|hello+|hey+|heya|hiya|yo|sup|what'?s up|howdy|hola|namaste|good (?:morning|afternoon|evening|day))(?: (?:there|again|all|docchat|bot|buddy|friend))?$/],
  ["thanks", /^(?:(?:ok(?:ay)?|great|cool|nice|perfect|awesome) )?(?:thanks?(?: you)?(?: (?:so much|a lot|very much))?|thank u|thx|ty|tysm|cheers)$/],
  ["thanks", /^(?:ok(?:ay)?|cool|great|nice|perfect|awesome|got it|understood|alright|k)$/],
  ["bye", /^(?:bye+|goodbye|good bye|see (?:you|ya)(?: later)?|cya|later|good night)$/],
  ["help", /^(?:help|what can you do|what do you do|who are you|what are you|how does this work|how do i use (?:this|you|it)|what is this|how can you help(?: me)?)$/],
];

export function smallTalkKind(message: string): SmallTalk | null {
  const m = message
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' ]+/gu, " ") // punctuation, emoji
    .replace(/\s+/g, " ")
    .trim();
  if (!m || m.split(" ").length > 7) return null;
  for (const [kind, re] of PATTERNS) if (re.test(m)) return kind;
  return null;
}

export interface ReadyDocument {
  name: string;
  suggestedQuestions: string[];
}

export function smallTalkReply(kind: SmallTalk, docs: ReadyDocument[]): string {
  if (kind === "thanks") return "You're welcome! Ask another question whenever you're ready.";
  if (kind === "bye") return "Bye! Your chats and documents will be here when you come back.";

  const intro =
    kind === "help"
      ? "I'm **DocChat**. I answer questions using only the documents you upload, and every sentence links to the exact passage it came from. If your documents don't say, I tell you instead of guessing."
      : "Hi! I answer questions using only your documents, and every answer links to the exact passage it came from.";

  if (docs.length === 0) {
    return `${intro}\n\nYou don't have any documents ready yet. Upload a PDF, Word or text file with the **paperclip** button below, then ask me anything about it.`;
  }

  const shown = docs.slice(0, 5);
  const more = docs.length - shown.length;
  const list = shown.map((d) => `- **${d.name.replace(/([*_`[\]])/g, "\\$1")}**`).join("\n");
  const questions = docs
    .flatMap((d) => d.suggestedQuestions.slice(0, 2))
    .slice(0, 3)
    .map((q) => `- ${q}`)
    .join("\n");

  return [
    intro,
    `\n\nYou have **${docs.length} document${docs.length === 1 ? "" : "s"}** ready:\n${list}${more > 0 ? `\n- …and ${more} more` : ""}`,
    questions ? `\n\nTry asking:\n${questions}` : `\n\nAsk me anything about ${docs.length === 1 ? "it" : "them"}.`,
  ].join("");
}
