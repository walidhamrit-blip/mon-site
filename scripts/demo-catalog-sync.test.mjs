import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { drizzle } from "drizzle-orm/pg-proxy";
import * as schema from "../src/db/schema.ts";

/**
 * Le catalogue public vient de `settings.content_demos` en base lorsque
 * l'administrateur a enregistré sa liste. Les modèles toujours inclus
 * (Atelier Véra, Olfa Création, Élara, ARGIMA) doivent y être réinjectés
 * depuis le catalogue codé quand une sauvegarde admin les a perdus —
 * sans ressusciter les autres suppressions.
 *
 * On exécute le vrai store avec une base hors ligne factice (même patron
 * que scripts/neon-cost.test.mjs) : aucun réseau, aucune vraie base.
 */
mkdirSync(".scratch", { recursive: true });
const dir = mkdtempSync(resolve(".scratch", "demo-catalog-"));
after(() => {
  rmSync(dir, { recursive: true, force: true });
  delete globalThis.__demoCatalogDb;
});
const outfile = join(dir, "store.mjs");
const offlineBuild = {
  entryPoints: ["src/lib/store.ts"], outfile, bundle: true, format: "esm",
  platform: "node", packages: "external", logLevel: "silent",
  plugins: [{ name: "offline-db", setup(builder) {
    builder.onResolve({ filter: /^@\/db$/ }, () => ({ path: "db", namespace: "offline" }));
    builder.onLoad({ filter: /^db$/, namespace: "offline" }, () => ({ contents: `
      export const db = {
        select: (...args) => globalThis.__demoCatalogDb.select(...args),
        insert() { throw new Error("Unexpected write during settings read"); }
      };
      export async function ensureSchema() {}
    ` }));
    builder.onResolve({ filter: /^@\/lib\/cache-invalidate$/ }, () => ({ path: "cache", namespace: "offline" }));
    builder.onLoad({ filter: /^cache$/, namespace: "offline" }, () => ({ contents: "export function invalidateSiteCaches() {}" }));
    builder.onResolve({ filter: /^@\// }, args => ({ path: resolve("src", args.path.slice(2) + ".ts") }));
  } }],
};
await build(offlineBuild);
const { getSiteData, SETTINGS_KEYS } = await import(pathToFileURL(outfile).href);

function database(rows = []) {
  globalThis.__demoCatalogDb = drizzle(async (sql, params) => {
    const selected = rows.filter(([key]) => params.length === 0 || params.includes(key));
    return {
      rows: selected.map(row =>
        sql.includes('"updated_at"') ? [...row, "2026-12-27T00:00:00Z"] : row),
    };
  }, { schema });
}

let seq = 0;
function storedDemo(overrides = {}) {
  seq += 1;
  return {
    slug: `demo-${seq}`,
    sector: "beauty",
    sectorAr: "عطور وتجميل فاخر",
    sectorEn: "Perfumes & Beauty",
    title: "نموذج محفوظ في القاعدة",
    titleEn: "Stored demo",
    description: "Description stockée en base par l'administrateur.",
    descriptionEn: "Description stored by the administrator.",
    image: "/previews/olfa-visual.webp",
    color: "#123456",
    features: ["Fonction"],
    featuresEn: ["Feature"],
    previewUrl: "https://example.com/",
    planId: "boutique",
    categoryTier: 3,
    ...overrides,
  };
}

async function resolvedSlugs(stored) {
  database(stored === null ? [] : [[SETTINGS_KEYS.demos, stored]]);
  const data = await getSiteData();
  return data.content.demos;
}

test("les modèles toujours inclus absents de la base sont réinjectés depuis le code", async () => {
  const demos = await resolvedSlugs([
    storedDemo({ slug: "myphone-tripoli", previewUrl: "https://myphone-tripoli.pages.dev" }),
    storedDemo({ slug: "site-10", previewUrl: "https://al-manhaj-company.pages.dev" }),
  ]);
  const slugs = demos.map((d) => d.slug);
  // Les entrées en base restent en tête, inchangées et dans le même ordre.
  assert.deepEqual(slugs.slice(0, 2), ["myphone-tripoli", "site-10"]);
  // Atelier Véra, Olfa Création, Élara et ARGIMA sont de retour, avec les
  // données du catalogue codé (URLs, titres, dates de publication).
  for (const slug of ["fashion-2", "boutique-vetements-orientales", "elara-maison-beaute", "argima-maison-beaute"]) {
    assert.ok(slugs.includes(slug), `modèle toujours inclus manquant : ${slug}`);
  }
  const olfa = demos.find((d) => d.slug === "boutique-vetements-orientales");
  assert.equal(olfa.previewUrl, "https://boutiques-vetements-orientales.pages.dev/");
  assert.equal(olfa.publishedAt, "2026-12-24");
  const elara = demos.find((d) => d.slug === "elara-maison-beaute");
  assert.equal(elara.publishedAt, "2026-12-27");
});

test("pas de doublon quand la fiche en base a un slug renommé mais la même URL", async () => {
  const demos = await resolvedSlugs([
    storedDemo({
      slug: "mode-femmes-renommee",
      // Slash final différent de la valeur codée : la déduplication doit
      // normaliser les URL d'aperçu avant de comparer.
      previewUrl: "https://boutiques-vetements-orientales.pages.dev/",
    }),
  ]);
  const slugs = demos.map((d) => d.slug);
  assert.ok(slugs.includes("mode-femmes-renommee"));
  assert.ok(!slugs.includes("boutique-vetements-orientales"), "doublon Olfa Création réinjecté");
  assert.equal(slugs.filter((s) => s === "mode-femmes-renommee").length, 1);
});

test("la version enregistrée en base prime sur le défaut codé, sans doublon", async () => {
  const demos = await resolvedSlugs([
    storedDemo({
      slug: "fashion-2",
      titleEn: "Ma version Véra",
      previewUrl: "https://atelier-vera.walidhamrit.workers.dev/",
    }),
  ]);
  const matches = demos.filter((d) => d.slug === "fashion-2");
  assert.equal(matches.length, 1);
  assert.equal(matches[0].titleEn, "Ma version Véra");
});

test("les autres suppressions de l'admin restent respectées (pas de réinjection générale)", async () => {
  const demos = await resolvedSlugs([
    storedDemo({ slug: "myphone-tripoli", previewUrl: "https://myphone-tripoli.pages.dev" }),
  ]);
  const slugs = demos.map((d) => d.slug);
  // alssadaka-sanitary et al-manhaj-company sont dans le catalogue codé mais
  // absents de la liste en base : ils ne doivent pas réapparaître.
  assert.ok(!slugs.includes("alssadaka-sanitary"));
  assert.ok(!slugs.includes("al-manhaj-company"));
});

test("une URL saisie en majuscules dans l'admin déduplique quand même", async () => {
  const demos = await resolvedSlugs([
    storedDemo({
      slug: "site-16",
      titleEn: "ELARA",
      previewUrl: "HTTPS://goood-perfume-cosmetic.pages.dev",
    }),
  ]);
  const slugs = demos.map((d) => d.slug);
  assert.ok(slugs.includes("site-16"));
  assert.ok(!slugs.includes("elara-maison-beaute"), "doublon Élara malgré le même hôte en majuscules");
});

test("sans liste en base, le catalogue par défaut complet est retourné", async () => {
  const demos = await resolvedSlugs(null);
  const slugs = demos.map((d) => d.slug);
  for (const slug of ["fashion-2", "boutique-vetements-orientales", "elara-maison-beaute", "argima-maison-beaute", "alssadaka-sanitary"]) {
    assert.ok(slugs.includes(slug), `défaut manquant : ${slug}`);
  }
});
