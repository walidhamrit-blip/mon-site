#!/usr/bin/env node
/**
 * Tests de la séquence persistance/invalidation FazerCards.
 *
 * Les fonctions externes (stockage et cache Next) sont simulées. Les produits
 * sont des fixtures synthétiques ; aucun accès réseau ou base n'est effectué.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { persistFazercardsCatalogAndInvalidate } from "../src/lib/fazercards-catalog-invalidation.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, "utf8");
const code = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");

const syntheticProducts = [
  {
    id: "fixture-fazercards-prey-latam",
    slug: "fixture-prey-latam",
    titleEn: "Prey LATAM — synthetic fixture",
    supplier: "fazercards",
    region: "LATAM",
  },
  {
    id: "fixture-ordinary-product",
    slug: "fixture-ordinary-product",
    titleEn: "Ordinary product — synthetic fixture",
    supplier: "reloadly",
    region: "global",
  },
];

const actions = (events) => ({
  invalidate: () => events.push("invalidate-shared"),
  revalidate: () => events.push("revalidate-pages"),
});

test("le rafraîchisseur branche le helper après le résultat fusionné", () => {
  const catalog = code(read("src/lib/fazercards-catalog.ts"));
  const invalidator = code(read("src/lib/cache-invalidate.ts"));
  assert.match(
    catalog,
    /await persistFazercardsCatalogAndInvalidate\(\s*result,\s*\(\) => writeStoredFazercardsCatalog\(result, fetchedAt, result\.rotation\),\s*invalidateCatalogCaches,\s*revalidateCatalogPages,\s*\)/,
  );
  assert.match(invalidator, /export function invalidateCatalogCaches\(\): void \{ invalidateTags\(\[CACHE_TAGS\.catalog\]\); revalidateCatalogPages\(\); \}/);
});

test("après une écriture réussie, invalide le cache partagé une fois", async () => {
  const events = [];
  const { invalidate, revalidate } = actions(events);
  const persisted = await persistFazercardsCatalogAndInvalidate(
    { products: syntheticProducts },
    async () => {
      events.push("persist-start");
      events.push("persist-success");
      return true;
    },
    invalidate,
    revalidate,
  );

  assert.equal(persisted, true);
  assert.deepEqual(events, ["persist-start", "persist-success", "invalidate-shared"]);
});

test("un échec de persistance revalide les pages, sans invalider le tag partagé", async () => {
  const events = [];
  const { invalidate, revalidate } = actions(events);
  const persisted = await persistFazercardsCatalogAndInvalidate(
    { products: syntheticProducts },
    async () => {
      events.push("persist-failed");
      return false;
    },
    invalidate,
    revalidate,
  );

  assert.equal(persisted, false);
  assert.deepEqual(events, ["persist-failed", "revalidate-pages"]);
});

test("une erreur de synchronisation ne déclenche ni écriture ni invalidation", async () => {
  const events = [];
  const { invalidate, revalidate } = actions(events);
  const refresh = async () => {
    events.push("sync-start");
    throw new Error("synthetic sync failure");
  };

  await assert.rejects(
    (async () => {
      const result = await refresh();
      return persistFazercardsCatalogAndInvalidate(
        result,
        async () => {
          events.push("persist");
          return true;
        },
        invalidate,
        revalidate,
      );
    })(),
    /synthetic sync failure/,
  );
  assert.deepEqual(events, ["sync-start"]);
});

test("un résultat vide ne tente ni écriture ni invalidation", async () => {
  const events = [];
  const { invalidate, revalidate } = actions(events);
  const persisted = await persistFazercardsCatalogAndInvalidate(
    { products: [] },
    async () => {
      events.push("persist");
      return true;
    },
    invalidate,
    revalidate,
  );

  assert.equal(persisted, false);
  assert.deepEqual(events, []);
});

test("Prey LATAM et un produit ordinaire utilisent la même invalidation générique", async () => {
  const events = [];
  let persistedProducts;
  const { invalidate, revalidate } = actions(events);
  const persisted = await persistFazercardsCatalogAndInvalidate(
    { products: syntheticProducts },
    async () => {
      persistedProducts = syntheticProducts;
      events.push("persist-success");
      return true;
    },
    invalidate,
    revalidate,
  );

  assert.equal(persisted, true);
  assert.deepEqual(
    persistedProducts.map(({ slug, titleEn }) => ({ slug, titleEn })),
    [
      {
        slug: "fixture-prey-latam",
        titleEn: "Prey LATAM — synthetic fixture",
      },
      {
        slug: "fixture-ordinary-product",
        titleEn: "Ordinary product — synthetic fixture",
      },
    ],
  );
  assert.deepEqual(events, ["persist-success", "invalidate-shared"]);
});
