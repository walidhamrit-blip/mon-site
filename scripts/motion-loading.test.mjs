import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("src/components/motion-provider.tsx", "utf8");
const providers = readFileSync("src/components/website-providers.tsx", "utf8");

test("Framer Motion feature bundle is loaded only when an animated component needs it", () => {
  assert.match(source, /import \{ LazyMotion, MotionConfig \} from "framer-motion"/);
  assert.doesNotMatch(source, /import \{[^}]*domAnimation[^}]*\} from "framer-motion"/);
  assert.match(source, /import\("\.\/motion-features"\)\.then\(\(features\) => features\.default\)/);
  const features = readFileSync("src/components/motion-features.ts", "utf8");
  assert.match(features, /import \{ domAnimation \} from "framer-motion"/);
  assert.match(features, /export default domAnimation/);
  assert.match(source, /<LazyMotion features=\{loadDomAnimation\}>/);
});


test("the homepage does not mount the global Framer Motion provider", () => {
  assert.match(providers, /const MotionProvider = dynamic\(/);
  assert.match(providers, /const needsMotion = pathname !== "\/"/);
  assert.match(providers, /needsMotion \? <MotionProvider>/);
  assert.doesNotMatch(providers, /import \{ MotionProvider \} from/);
});
