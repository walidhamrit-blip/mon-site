#!/usr/bin/env node
/**
 * GET public du catalogue FazerCards : lecture STRICTE.
 *
 * Preuves comportementales : le module catalogue réel est bundlé avec de
 * fausses dépendances (fournisseur, base, `after()`), puis chaque scénario
 * compte les appels fournisseur, les tâches `after()` et les écritures du
 * catalogue. Aucun appel réseau, aucune base, aucune synchro réelle.
 *
 * Exécution : node --test scripts/fazercards-readonly-get.test.mjs
 */
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const temp = mkdtempSync(join(tmpdir(), "fzr-readonly-"));
after(() => rmSync(temp, { recursive: true, force: true }));

const fixtures = {
  "@/lib/fazercards": `
    const list = (family, n) => async () => { globalThis.__fzr.calls += 1; return { items: Array.from({ length: n }, (_, i) => ({ category_id: String(i), game_id: String(i), name: family + " " + i, region: "GLOBAL", platform: "PC" })) }; };
    export const fazercardsTopups = list("Topup", 1);
    export const fazercardsGiftCards = list("Gift", 0);
    export const fazercardsGameKeys = list("Game", 0);
    export const fazercardsTopupOffers = async () => { globalThis.__fzr.calls += 1; return { offers: [{ offer_id: "o1", name: "100", price: "1.00", currency: "USD" }], fields: [] }; };
    export const fazercardsGiftCardCards = async () => { globalThis.__fzr.calls += 1; return { offers: [] }; };
    export const fazercardsGameKeyKeys = async () => { globalThis.__fzr.calls += 1; return { keys: [] }; };
    export const fazercardsErrorMessage = (error) => String(error);
    export const fazercardsConfigured = () => true;
  `,
  "next/server": `export function after(task) { globalThis.__fzr.after += 1; }`,
  "next/cache":
    "export function revalidatePath() {} export function revalidateTag() {} export function updateTag() {}",
  "@/lib/fazercards-catalog-store": `
    export async function readStoredFazercardsCatalog() { return globalThis.__fzr.stored; }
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

const DAY = 24 * 60 * 60 * 1000;
const storedProduct = (id) => ({
  id,
  slug: `fzr-${id}`,
  kind: "topup",
  platform: "PC",
  countryCode: "US",
  regions: ["US"],
  denominations: [],
  refreshedAt: Date.now(),
});
/** Copie persistée de forme `StoredFazercardsCatalog`. */
const storedCopy = (fetchedAt) => ({
  result: { products: [storedProduct("topup-0")], total: 1, errors: [], rotation: undefined },
  fetchedAt,
  rotation: undefined,
});

let fetchCalls = 0;
const realFetch = globalThis.fetch;

beforeEach(() => {
  globalThis.__fzr = { status: "ok", stored: null, writes: [], calls: 0, after: 0 };
  fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("aucun appel réseau autorisé dans ce test");
  };
});
after(() => {
  globalThis.fetch = realFetch;
  delete globalThis.__fzr;
});

const assertNoSideEffects = (label) => {
  assert.equal(globalThis.__fzr.calls, 0, `${label} : aucun appel fournisseur`);
  assert.equal(globalThis.__fzr.after, 0, `${label} : aucune tâche after()`);
  assert.deepEqual(globalThis.__fzr.writes, [], `${label} : aucune écriture du catalogue`);
  assert.equal(fetchCalls, 0, `${label} : aucun appel réseau`);
};

/* ----------------------- GET : lecture stricte ----------------------- */

test("GET cache frais (instance froide, copie Neon) : lecture seule", async () => {
  globalThis.__fzr.stored = storedCopy(Date.now());
  const { getFazercardsCatalog } = await coldInstance();
  const catalog = await getFazercardsCatalog({ readOnly: true });
  assert.equal(catalog.products.length, 1);
  assert.equal(catalog.stale, false);
  assertNoSideEffects("cache frais");
});

test("GET cache périmé : copie servie, marquée stale, aucune tâche after()", async () => {
  globalThis.__fzr.stored = storedCopy(Date.now() - 3 * DAY);
  const { getFazercardsCatalog } = await coldInstance();
  const catalog = await getFazercardsCatalog({ readOnly: true });
  assert.equal(catalog.products.length, 1, "la copie périmée reste servie");
  assert.equal(catalog.stale, true);
  assertNoSideEffects("cache périmé");
});

test("GET cache périmé répété sur la même instance : jamais de after(), même après throttle", async () => {
  globalThis.__fzr.stored = storedCopy(Date.now() - 3 * DAY);
  const { getFazercardsCatalog } = await coldInstance();
  for (let i = 0; i < 5; i += 1) {
    const catalog = await getFazercardsCatalog({ readOnly: true });
    assert.equal(catalog.stale, true);
  }
  assertNoSideEffects("cache périmé x5");
});

test("GET instance froide avec copie Neon : aucun rattrapage synchrone", async () => {
  globalThis.__fzr.stored = storedCopy(Date.now() - 3 * DAY);
  const { getFazercardsCatalog } = await coldInstance();
  await getFazercardsCatalog({ readOnly: true });
  assertNoSideEffects("instance froide + copie");
});

test("GET sans copie Neon : réponse dégradée explicite, aucun rattrapage", async () => {
  globalThis.__fzr.stored = null;
  globalThis.__fzr.status = "missing";
  const { getFazercardsCatalog, FazercardsNoCopyError } = await coldInstance();
  await assert.rejects(getFazercardsCatalog({ readOnly: true }), (error) => error instanceof FazercardsNoCopyError);
  assertNoSideEffects("sans copie");
});

test("GET base injoignable (copie illisible) : dégradé, aucun rattrapage", async () => {
  globalThis.__fzr.stored = null;
  globalThis.__fzr.status = "error";
  const { getFazercardsCatalog, FazercardsNoCopyError } = await coldInstance();
  await assert.rejects(getFazercardsCatalog({ readOnly: true }), (error) => error instanceof FazercardsNoCopyError);
  assertNoSideEffects("base injoignable");
});

test("GET copie vide : traitée comme absente, aucun rattrapage", async () => {
  globalThis.__fzr.stored = { result: { products: [], total: 0, errors: [], rotation: undefined }, fetchedAt: Date.now(), rotation: undefined };
  const { getFazercardsCatalog, FazercardsNoCopyError } = await coldInstance();
  await assert.rejects(getFazercardsCatalog({ readOnly: true }), (error) => error instanceof FazercardsNoCopyError);
  assertNoSideEffects("copie vide");
});

/* ------------------- Témoins : les autres chemins restent inchangés ------------------- */

test("témoin : le mode noSync des pages publiques planifie toujours after() sur cache périmé", async () => {
  globalThis.__fzr.stored = storedCopy(Date.now() - 3 * DAY);
  const { getFazercardsCatalog } = await coldInstance();
  const catalog = await getFazercardsCatalog({ noSync: true });
  assert.equal(catalog.stale, true);
  assert.equal(globalThis.__fzr.after, 1, "le rendu des pages garde son rafraîchissement d'arrière-plan");
});

test("témoin : le POST (force) synchronise et écrit la copie", async () => {
  globalThis.__fzr.stored = storedCopy(Date.now() - 3 * DAY);
  const { getFazercardsCatalog } = await coldInstance();
  const catalog = await getFazercardsCatalog({ force: true });
  assert.ok(globalThis.__fzr.calls > 0, "la synchro forcée interroge le fournisseur");
  assert.ok(globalThis.__fzr.writes.length > 0, "la synchro forcée écrit la copie");
  assert.ok(catalog.products.length >= 1);
});

/* ------------------- Garde-fou source (route) ------------------- */

test("route GET : appelle uniquement le mode strict, et ignore refresh", () => {
  const route = readFileSync("src/app/api/fazercards/catalog/route.ts", "utf8");
  const get = route.slice(route.indexOf("export async function GET("), route.indexOf("export async function POST("));
  assert.match(get, /getFazercardsDigitalCatalog\(\{ readOnly: true \}\)/);
  assert.doesNotMatch(get, /noSync|force|refresh|searchParams|req\b/, "le GET ne lit ni ne transmet aucun paramètre de synchro");
  assert.match(get, /FazercardsNoCopyError/);
  assert.match(get, /degraded: true/);
});
