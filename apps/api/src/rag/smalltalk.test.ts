import assert from "node:assert/strict";
import { test } from "node:test";
import { smallTalkKind, smallTalkReply } from "./smalltalk.ts";

test("recognises greetings, thanks, goodbyes and help requests", () => {
  for (const m of ["hi", "Hi!", "hii", "hello there", "Hey 👋", "good morning"]) assert.equal(smallTalkKind(m), "greeting", m);
  for (const m of ["thanks", "Thank you so much!", "ok thanks", "cool"]) assert.equal(smallTalkKind(m), "thanks", m);
  assert.equal(smallTalkKind("bye"), "bye");
  for (const m of ["What can you do?", "who are you", "help"]) assert.equal(smallTalkKind(m), "help", m);
});

test("real questions are not small talk", () => {
  for (const m of ["hi, what is the hotel cap in Europe?", "what is mercury", "help me find the refund policy", "thanks to whom is the report addressed?", "hello world program in the appendix"]) {
    assert.equal(smallTalkKind(m), null, m);
  }
});

test("the greeting reply lists documents and suggested questions", () => {
  const reply = smallTalkReply("greeting", [{ name: "Policy.pdf", suggestedQuestions: ["What is the hotel cap?", "Who approves business class?"] }]);
  assert.match(reply, /\*\*1 document\*\* ready/);
  assert.match(reply, /- \*\*Policy\.pdf\*\*/);
  assert.match(reply, /- What is the hotel cap\?/);
  assert.match(smallTalkReply("greeting", []), /paperclip/);
});
