import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("src/components/motion-provider.tsx", "utf8");

test("Framer Motion feature bundle is loaded only when an animated component needs it", () => {
  assert.match(source, /import \{ LazyMotion, MotionConfig \} from "framer-motion"/);
  assert.doesNotMatch(source, /import \{[^}]*domAnimation[^}]*\} from "framer-motion"/);
  assert.match(source, /import\("framer-motion"\)\.then\(\(motion\) => motion\.domAnimation\)/);
  assert.match(source, /<LazyMotion features=\{loadDomAnimation\}>/);
});
