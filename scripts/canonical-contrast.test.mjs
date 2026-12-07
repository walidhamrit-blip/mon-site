import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const files = [
  "src/components/service-detail-view.tsx",
  "src/app/(site)/blog/[slug]/article-view.tsx",
];

test("canonical URL notes use the accessible muted foreground color", () => {
  for (const path of files) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /text-xs text-\[var\(--muted-foreground\)\]/, path);
    assert.doesNotMatch(source, /opacity-35/, path);
  }
});
