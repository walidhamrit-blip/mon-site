import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("editorial hero images do not wait for a long entrance animation before LCP", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const rule = css.match(/\.editorial-visual-image\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /object-fit:\s*cover/);
  assert.doesNotMatch(rule, /animation\s*:/);
});

test("public stylesheets are loaded by the server route layout, not the deferred client provider", () => {
  const layout = readFileSync("src/app/(site)/layout.tsx", "utf8");
  const providers = readFileSync("src/components/website-providers.tsx", "utf8");
  for (const stylesheet of ["globals.css", "gaming.css", "universes.css"]) {
    assert.match(layout, new RegExp('import ["'] + "@/" + "app/" + stylesheet + '["']'));
    assert.doesNotMatch(providers, new RegExp('import ["'] + "@/" + "app/" + stylesheet + '["']'));
  }
});
