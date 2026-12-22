#!/usr/bin/env node
/**
 * Fusion et persistance du catalogue fournisseur, exécutées pour de vrai
 * (réseau, base et cache Next simulés) :
 *   - une synchro partielle ne remplace ni n'efface une région déjà publiée ;
 *   - une base muette n'est jamais prise pour une absence de copie.
 */
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const temp = mkdtempSync(join(tmpdir(), "fzr-merge-"));
after(() => rmSync(temp, { recursive: true, force: true }));

const fixtures = {
  "@/lib/fazercards": `
    const list = (family, n) => async () => { globalThis.__fzr.calls += 1; return { items: Array.from({ length: n }, (_, i) => ({ category_id: String(i), game_id: String(i), name: family + " " + i, region: "GLOBAL", platform: "PC" })) }; };
    export const fazercardsTopups = list("Topup", 1);
    export const fazercardsGiftCards = list("Gift", 0);
    export const fazercardsGameKeys = list("Game", 0);
    export const fazercardsTopupOffers = async () => ({ offers: [{ offer_id: "o1", name: "100", price: "1.00", currency: "USD" }], fields: [] });
    export const fazercardsGiftCardCards = async () => ({ offers: [] });
    export const fazercardsGameKeyKeys = async () => ({ keys: [] });
    export const fazercardsErrorMessage = (error) => String(error);
    export const fazercardsConfigured = () => true;
  `,
  "next/server": "export function after() {}",
  "next/cache":
    "export function revalidatePath() {} export function revalidateTag() {} export function updateTag() {}",
  "@/lib/fazercards-catalog-store": `
    export async function readStoredFazercardsCatalog() { return globalThis.__fzr.status === "ok" ? globalThis.__fzr.stored : null; }
    export async function readStoredFazercardsCatalogStatus() { return { status: globalThis.__fzr.status, products: 0, fetchedAt: null, message: null }; }
    export async function writeStoredFazercardsCatalog(result) { globalThis.__fzr.writes.push(result.products.map((p) => p.id)); return true; }
  `,
};

let version = 0;
/** Module neuf à chaque appel : une instance froide, sans cache mémoire. */
async function coldInstance() {
  const outfile = join(temp, `catalog-${(version += 1)}.cjs`);
  await build({
    entryPoints: ["src/lib/fazercards-catalog.ts"],
    outfile,
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "silent",
    plugins: [
      {
        name: "fixtures",
        setup(builder) {
          builder.onResolve(
            { filter: /^(next\/server|next\/cache|@\/lib\/fazercards|@\/lib\/fazercards-catalog-store)$/ },
            ({ path }) => ({ path, namespace: "fixture" }),
          );
          builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
            contents: fixtures[path],
            loader: "js",
          }));
        },
      },
    ],
  });
  return createRequire(import.meta.url)(outfile);
}

const product = (id, slug, region, refreshedAt = 100) => ({
  id,
  slug,
  countryCode: region,
  regions: [region],
  refreshedAt,
});

beforeEach(() => {
  globalThis.__fzr = { status: "missing", stored: null, writes: [], calls: 0 };
});
after(() => {
  delete globalThis.__fzr;
});

test("une synchro partielle garde l'identité et le slug de chaque région", async () => {
  const { mergeFazercardsCatalog } = await coldInstance();
  const previous = [product("us", "fzr-gamekey-same", "US"), product("eu", "fzr-gamekey-same-eu", "EU")];
  // Seules EU et GB sont dans la fenêtre du jour : leur slug provisoire est
  // celui de la région US.
  const fresh = [product("eu", "fzr-gamekey-same", "EU"), product("gb", "fzr-gamekey-same", "GB")];
  const merged = mergeFazercardsCatalog(previous, fresh, { now: 200, maxAgeMs: 1000 });
  const slugOf = (id) => merged.find((item) => item.id === id)?.slug;
  assert.equal(merged.length, 3);
  assert.equal(slugOf("us"), "fzr-gamekey-same");
  assert.equal(slugOf("eu"), "fzr-gamekey-same-eu");
  assert.equal(slugOf("gb"), "fzr-gamekey-same-gb");
});

test("un doublon hérité garde la version la plus fraîche, une fiche expirée sort", async () => {
  const { mergeFazercardsCatalog } = await coldInstance();
  const previous = [
    product("a", "recent", "US", 900),
    product("a", "ancien", "US", 500),
    product("b", "expire", "US", 1),
  ];
  const merged = mergeFazercardsCatalog(previous, [], { now: 1000, maxAgeMs: 800 });
  assert.deepEqual(merged.map((item) => item.slug), ["recent"]);
});

test("copie absente : l'instance froide se rattrape et enregistre", async () => {
  const { getFazercardsCatalog } = await coldInstance();
  const catalog = await getFazercardsCatalog({ noSync: true });
  assert.equal(catalog.products.length, 1);
  assert.deepEqual(globalThis.__fzr.writes, [["fzr-topup-0"]]);
});

test("base muette : ni appel fournisseur pendant un rendu, ni écriture", async () => {
  globalThis.__fzr.status = "error";
  const { getFazercardsCatalog } = await coldInstance();
  await assert.rejects(getFazercardsCatalog({ noSync: true }), /indisponible/);
  assert.equal(globalThis.__fzr.calls, 0);
  assert.deepEqual(globalThis.__fzr.writes, []);
});

test("base muette : une synchro forcée n'écrase pas la copie complète", async () => {
  globalThis.__fzr.status = "error";
  const { getFazercardsCatalog } = await coldInstance();
  const catalog = await getFazercardsCatalog({ force: true });
  assert.equal(catalog.products.length, 1);
  assert.deepEqual(globalThis.__fzr.writes, []);
});
