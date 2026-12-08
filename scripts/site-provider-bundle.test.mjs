import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("src/components/site-provider.tsx", "utf8");

test("site provider does not bundle duplicate default editorial content into the client", () => {
  assert.doesNotMatch(source, /from "@\/lib\/content"/);
  assert.match(source, /import type \{ siteConfig \} from "@\/lib\/config"/);
  assert.match(source, /createContext<SiteContextValue \| null>\(null\)/);
  assert.match(source, /if \(!context\) throw new Error/);
});
