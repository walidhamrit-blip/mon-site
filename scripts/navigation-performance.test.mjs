import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const navbar = readFileSync("src/components/navbar.tsx", "utf8");

test("store-only navigation controls are split from the shared navbar bundle", () => {
  assert.match(navbar, /import dynamic from "next\/dynamic"/);
  assert.match(navbar, /const ThemeSwitcher = dynamic\(/);
  assert.match(navbar, /const ThemeList = dynamic\(/);
  assert.match(navbar, /const TelegramShopLink = dynamic\(/);
  assert.match(navbar, /const TelegramIcon = dynamic\(/);
});

test("desktop Telegram category links are mounted only while their submenu is open", () => {
  assert.match(navbar, /<div id=\{submenuId\} hidden=\{!expanded\}[\s\S]*?\{expanded \? \([\s\S]*?<\/ul>[\s\S]*?\) : null\}/);
});


const floatingWidgets = readFileSync("src/components/floating-widgets.tsx", "utf8");

test("the global chatbot bundle is loaded only after the visitor opens it", () => {
  assert.match(floatingWidgets, /const SiteChatbot = dynamic\(/);
  assert.match(floatingWidgets, /if \(loaded\) return <SiteChatbot initialOpen \/>/);
  assert.match(floatingWidgets, /onClick=\{\(\) => setLoaded\(true\)\}/);
  assert.doesNotMatch(navbar, /from "framer-motion"/);
});
