import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("canonical URL labels use the theme's readable muted foreground color", () => {
  for (const path of ["src/components/service-detail-view.tsx", "src/app/(site)/blog/[slug]/article-view.tsx"]) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /text-\[var\(--muted-foreground\)\]/);
    assert.doesNotMatch(source, /text-\[11px\]\s+opacity-35/);
  }
});
