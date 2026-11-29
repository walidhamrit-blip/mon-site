import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("store product cards are visible on initial render and keep individual images and links", () => {
  const source = readFileSync("src/components/digital-catalog.tsx", "utf8");
  const shell = source.slice(source.indexOf("function CardShell("), source.indexOf("function RailButton("));
  assert.match(shell, /<article className=\{CARD_CLASS\}/);
  assert.doesNotMatch(shell, /opacity:\s*0|whileInView|<m\.article/);
  assert.match(source, /filtered\.map\(\(product, index\)/);
  assert.match(source, /const visual = productVisual\(product\)/);
  assert.match(source, /href=\{`\/codes\/\$\{product\.slug\}`\}/);
});
