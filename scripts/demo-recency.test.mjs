import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import {
  isValidDemoPublicationDate,
  parseDemoPublicationDate,
  sortDemosByRecency,
} from "../src/lib/demo-order.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const validationModule = buildSync({
  entryPoints: [path.join(repoRoot, "src/lib/validation.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  alias: { "@": path.join(repoRoot, "src") },
});
const validation = await import(
  `data:text/javascript;base64,${Buffer.from(validationModule.outputFiles[0].text).toString("base64")}`
);

const baseDemo = {
  slug: "demo",
  sector: "other",
  sectorAr: "أعمال",
  sectorEn: "Business",
  title: "Démo",
  titleEn: "Demo",
  description: "Description",
  descriptionEn: "Description",
  image: "/demo.webp",
  color: "#123456",
  features: [],
  featuresEn: [],
  previewUrl: "#",
};

test("la date de publication exige un vrai jour calendaire au format AAAA-MM-JJ", () => {
  assert.equal(parseDemoPublicationDate("2028-02-29"), Date.parse("2028-02-29T00:00:00Z"));
  assert.equal(parseDemoPublicationDate("2026-02-29"), null);
  assert.equal(parseDemoPublicationDate("2026-13-01"), null);
  assert.equal(parseDemoPublicationDate("26-01-02"), null);
  assert.equal(parseDemoPublicationDate("2026-01-02T12:00:00Z"), null);
  assert.equal(isValidDemoPublicationDate(""), true, "une date vide reste possible dans le formulaire");
  assert.equal(isValidDemoPublicationDate("2026-12-27"), true);
});

test("le schéma du contenu accepte les dates valides et refuse les dates invalides", () => {
  const { demoSchema } = validation;
  assert.equal(demoSchema.safeParse(baseDemo).success, true, "les anciennes démos restent valides");
  assert.equal(
    demoSchema.safeParse({ ...baseDemo, publishedAt: "2026-12-27" }).success,
    true,
  );
  for (const publishedAt of ["2026-02-31", "2026-1-02", "27/12/2026", "2026-12-27T00:00:00Z"]) {
    assert.equal(demoSchema.safeParse({ ...baseDemo, publishedAt }).success, false, publishedAt);
  }
});

test("les démos datées sont les plus récentes d'abord, sans muter les props", () => {
  const demos = Object.freeze([
    { slug: "ancienne", publishedAt: "2025-01-01" },
    { slug: "sans-date", publishedAt: undefined },
    { slug: "même-jour-a", publishedAt: "2026-12-27" },
    { slug: "invalide", publishedAt: "2026-02-31" },
    { slug: "même-jour-b", publishedAt: "2026-12-27" },
  ]);
  const sorted = sortDemosByRecency(demos);
  assert.deepEqual(
    sorted.map((demo) => demo.slug),
    ["même-jour-a", "même-jour-b", "ancienne", "sans-date", "invalide"],
  );
  assert.notEqual(sorted, demos);
  assert.deepEqual(demos.map((demo) => demo.slug), [
    "ancienne",
    "sans-date",
    "même-jour-a",
    "invalide",
    "même-jour-b",
  ]);
});

const catalogModule = buildSync({
  stdin: {
    contents: `export { demos } from "./src/lib/content.ts";
      export { demoCarouselItems } from "./src/lib/demo-carousel-data.ts";
      export { sortDemosByRecency } from "./src/lib/demo-order.ts";`,
    resolveDir: repoRoot,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  alias: { "@": path.join(repoRoot, "src") },
  logLevel: "silent",
});
const catalog = await import(
  `data:text/javascript;base64,${Buffer.from(catalogModule.outputFiles[0].text).toString("base64")}`
);

test("le catalogue et le carrousel retiennent les six premières publications Nokhba", () => {
  const sorted = catalog.sortDemosByRecency(catalog.demos);
  assert.deepEqual(sorted.slice(0, 6).map((demo) => demo.slug), [
    "elara-maison-beaute",
    "argima-maison-beaute",
    "la-dolce-maison",
    "fashion-2",
    "boutique-vetements-orientales",
    "myphone-tripoli",
  ]);
  const items = catalog.demoCarouselItems(catalog.demos, "en");
  assert.equal(items.length, 6);
  assert.deepEqual(items.map((item) => item.slug), sorted.slice(0, 6).map((demo) => demo.slug));
  for (const item of items) {
    assert.match(item.image, /^\/previews\/.+-desktop\.webp\?v=/);
  }
});
