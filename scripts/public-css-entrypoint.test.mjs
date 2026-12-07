import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const layout = readFileSync("src/app/(site)/layout.tsx", "utf8");
const providers = readFileSync("src/components/website-providers.tsx", "utf8");

test("public CSS is imported by the server route layout, not the dynamically loaded client provider", () => {
  for (const stylesheet of ["globals.css", "gaming.css", "universes.css"]) {
    assert.match(layout, new RegExp('import "@/app/' + stylesheet.replace(".", "\\.") + '"'));
    assert.doesNotMatch(providers, new RegExp('import "@/app/' + stylesheet.replace(".", "\\.") + '"'));
  }
});


test("the preloaded Arabic headline font does not cause a late font swap", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const arabic = css.match(/@font-face\s*\{[^}]*font-family: "Cairo";[^}]*unicode-range: U\+0600[\s\S]*?\}/);
  const latin = css.match(/@font-face\s*\{[^}]*font-family: "Cairo";[^}]*unicode-range: U\+0000[\s\S]*?\}/);
  assert.ok(arabic, "Arabic Cairo font face must exist");
  assert.ok(latin, "Latin Cairo font face must exist");
  assert.match(arabic[0], /font-display: optional/);
  assert.match(latin[0], /font-display: swap/);
  const rootLayout = readFileSync("src/app/layout.tsx", "utf8");
  assert.match(rootLayout, /preload[\s\S]*cairo-arabic-var\.woff2/);
  assert.match(rootLayout, /fontFamily: "var\(--font-cairo\), system-ui"/);
  assert.doesNotMatch(rootLayout, /fontFamily: "var\(--font-cairo\), var\(--font-plex-ar\)/);
});
