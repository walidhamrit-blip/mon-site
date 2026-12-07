import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const widgets = readFileSync("src/components/floating-widgets.tsx", "utf8");
const chatbot = readFileSync("src/components/site-chatbot.tsx", "utf8");

test("chatbot code is not mounted or downloaded until the visitor clicks its launcher", () => {
  assert.match(widgets, /const SiteChatbot = dynamic\(/);
  assert.match(widgets, /import\("@\/components\/site-chatbot"\)/);
  assert.match(widgets, /onClick=\{requestChat\}/);
  assert.match(widgets, /\{chatRequested && <SiteChatbot initialOpen=\{!chatReady\} onReady=\{markChatReady\} \/>\}/);
  assert.doesNotMatch(widgets, /import \{ SiteChatbot \} from/);
});

test("the first click opens the loaded chat and preserves language-change reset behaviour", () => {
  assert.match(chatbot, /initialOpen\?: boolean/);
  assert.match(chatbot, /useState\(initialOpen\)/);
  assert.match(chatbot, /const openedOnce = useRef\(initialOpen\)/);
  assert.match(chatbot, /<ChatShell key=\{locale\} initialOpen=\{initialOpen\} \/>/);
});
