import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("editorial hero images do not wait for a long entrance animation before LCP", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const rule = css.match(/\.editorial-visual-image\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /object-fit:\s*cover/);
  assert.doesNotMatch(rule, /animation\s*:/);
});
