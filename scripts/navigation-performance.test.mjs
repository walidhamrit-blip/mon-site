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

test("mobile navigation does not import Framer Motion into the shared navbar bundle", () => {
  assert.doesNotMatch(navbar, /from ["']framer-motion["']/);
  assert.doesNotMatch(navbar, /<AnimatePresence|<m\.div/);
  assert.match(navbar, /mobile-menu-overlay/);
  const css = readFileSync("src/app/globals.css", "utf8");
  assert.match(css, /\.mobile-menu-overlay\s*\{[^}]*animation:\s*mobile-menu-enter/);
  assert.match(css, /prefers-reduced-motion:\s*reduce[\s\S]*?\.mobile-menu-overlay\s*\{\s*animation:\s*none/);
});
