import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findDigitalProductBySlug } from "../src/lib/digital-product-identity.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");
const scratchRoot = join(root, ".scratch");
mkdirSync(scratchRoot, { recursive: true });
const outDir = mkdtempSync(join(scratchRoot, "digital-product-identity-"));
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const aliasPlugin = {
  name: "alias-at-src",
  setup(builder) {
    builder.onResolve({ filter: /^@\// }, (args) => {
      const base = join(root, "src", args.path.slice(2));
      const found = [base, `${base}.ts`, `${base}.tsx`].find(
        (path) => existsSync(path) && statSync(path).isFile(),
      );
      return { path: found ?? base };
    });
  },
};

const overridesBundle = join(outDir, "digital-overrides-core.mjs");
await build({
  entryPoints: [join(root, "src/lib/digital-overrides-core.ts")],
  outfile: overridesBundle,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  packages: "external",
  plugins: [aliasPlugin],
  logLevel: "silent",
});
const { applyDigitalOverrides, EMPTY_DIGITAL_OVERRIDES_STATE } = await import(
  pathToFileURL(overridesBundle).href
);

const preyProducts = [
  {
    id: "fzr-gamekey-prey_latam_instant_use",
    slug: "fzr-gamekey-prey-instant-use",
    status: "available",
    sortOrder: 0,
    denominations: [],
  },
  {
    id: "fzr-gamekey-prey_latam_instant_use",
    slug: "fzr-gamekey-prey-instant-use-latam",
    status: "available",
    sortOrder: 1,
    denominations: [],
  },
];

test("deux fiches avec le même ID restent distinctes par slug dans le catalogue public", () => {
  const publicProducts = applyDigitalOverrides(preyProducts, EMPTY_DIGITAL_OVERRIDES_STATE);

  assert.equal(publicProducts.length, 2);
  assert.deepEqual(publicProducts.map((product) => product.id), [
    "fzr-gamekey-prey_latam_instant_use",
    "fzr-gamekey-prey_latam_instant_use",
  ]);
  assert.deepEqual(publicProducts.map((product) => product.slug), [
    "fzr-gamekey-prey-instant-use",
    "fzr-gamekey-prey-instant-use-latam",
  ]);

  const slugs = publicProducts.map((product) => product.slug);
  assert.equal(new Set(slugs).size, 2);
  assert.match(read("src/components/digital-catalog.tsx"), /<CardShell key=\{product\.slug\}/);
});

test("les deux fiches sont retrouvées par leur slug exact, sans résolution par ID", () => {
  const publicProducts = applyDigitalOverrides(preyProducts, EMPTY_DIGITAL_OVERRIDES_STATE);

  assert.equal(
    findDigitalProductBySlug(publicProducts, "fzr-gamekey-prey-instant-use"),
    publicProducts[0],
  );
  assert.equal(
    findDigitalProductBySlug(publicProducts, "fzr-gamekey-prey-instant-use-latam"),
    publicProducts[1],
  );
  assert.equal(
    findDigitalProductBySlug(publicProducts, "fzr-gamekey-prey_latam_instant_use"),
    null,
  );

  assert.match(
    read("src/lib/digital-store.ts"),
    /findDigitalProductBySlug\(catalog, slug\)/,
  );
  assert.match(
    read("src/app/(site)/codes/[slug]/page.tsx"),
    /findDigitalProductBySlug\(products, slug\)/,
  );
});
