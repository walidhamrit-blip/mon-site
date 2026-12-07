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
