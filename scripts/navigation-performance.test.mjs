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

test("the shared navbar does not load Framer Motion for its mobile menu", () => {
  assert.doesNotMatch(navbar, /framer-motion/);
  assert.match(navbar, /mobile-menu-panel/);
  const css = readFileSync("src/app/globals.css", "utf8");
  assert.match(css, /@media \\(prefers-reduced-motion: no-preference\\)[\\s\\S]*?\\.mobile-menu-panel/);
});

test("desktop Telegram category links are mounted only while their submenu is open", () => {
  assert.match(navbar, /<div id=\{submenuId\} hidden=\{!expanded\}[\s\S]*?\{expanded \? \([\s\S]*?<\/ul>[\s\S]*?\) : null\}/);
});
