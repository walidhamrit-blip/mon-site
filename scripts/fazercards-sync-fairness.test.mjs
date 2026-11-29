import { test, after } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const temp = mkdtempSync(join(tmpdir(), "fzr-fairness-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const outfile = join(temp, "test.cjs");
const fixtures = {
  "@/lib/fazercards": `
    const list = (family) => async () => ({ items: Array.from({length: 4}, (_, i) => ({category_id: String(i), game_id: String(i), name: family + ' ' + i, region: 'GLOBAL', platform: 'PC'})) });
    const detail = (family, key) => async (id) => { globalThis.__syncCalls.push(family + id); globalThis.__syncNow++; return { [key]: [] }; };
    export const fazercardsTopups = list('topup'); export const fazercardsGiftCards = list('giftcard'); export const fazercardsGameKeys = list('gamekey');
    export const fazercardsTopupOffers = detail('topup', 'offers'); export const fazercardsGiftCardCards = detail('giftcard', 'offers'); export const fazercardsGameKeyKeys = detail('gamekey', 'keys');
    export const fazercardsErrorMessage = (e) => String(e);
  `,
  "next/server": "export function after() {}",
  "next/cache": "export function revalidatePath() {}",
  "@/lib/fazercards-catalog-store": "export async function readStoredFazercardsCatalog() {} export async function writeStoredFazercardsCatalog() {}",
};
await build({
  entryPoints: ["src/lib/fazercards-catalog.ts"], outfile, bundle: true, platform: "node", format: "cjs", logLevel: "silent",
  plugins: [{ name: "fixtures", setup(builder) {
    builder.onResolve({filter: /^(next\/server|next\/cache|@\/lib\/fazercards|@\/lib\/fazercards-catalog-store)$/}, ({path}) => ({ path, namespace: "fixture" }));
    builder.onLoad({filter: /.*/, namespace: "fixture"}, ({path}) => ({contents: fixtures[path], loader: "js"}));
  }}],
});
const { syncFazercardsCatalog } = createRequire(import.meta.url)(outfile);

test("limited sync gives each family a turn and only advances attempted categories", async () => {
  const originalNow = Date.now;
  const originalConcurrency = process.env.FAZERCARDS_CATALOG_CONCURRENCY;
  process.env.FAZERCARDS_CATALOG_CONCURRENCY = "1";
  globalThis.__syncNow = 0;
  globalThis.__syncCalls = [];
  Date.now = () => globalThis.__syncNow;
  try {
    const first = await syncFazercardsCatalog({timeBudgetMs: 2});
    assert.deepEqual(globalThis.__syncCalls, ["topup0", "giftcard0", "gamekey0"]);
    assert.deepEqual(first.rotation, {topups: 1, giftcards: 1, gamekeys: 1});
    assert.deepEqual(first.products.map((p) => p.kind), ["game_topup", "gift_card", "software_key"]);
    assert.match(first.errors.join(" "), /budget de temps atteint/);
    globalThis.__syncCalls = [];
    globalThis.__syncNow = 0;
    const second = await syncFazercardsCatalog({timeBudgetMs: 2, rotation: first.rotation});
    assert.deepEqual(globalThis.__syncCalls, ["topup1", "giftcard1", "gamekey1"]);
    assert.deepEqual(second.rotation, {topups: 2, giftcards: 2, gamekeys: 2});
  } finally {
    Date.now = originalNow;
    if (originalConcurrency === undefined) delete process.env.FAZERCARDS_CATALOG_CONCURRENCY;
    else process.env.FAZERCARDS_CATALOG_CONCURRENCY = originalConcurrency;
    delete globalThis.__syncNow;
    delete globalThis.__syncCalls;
  }
});

test("partial updates preserve product identity and published slugs for different regions", () => {
  const { mergeFazercardsCatalog } = createRequire(import.meta.url)(outfile);
  const product = (id, slug, region) => ({ id, slug, countryCode: region, regions: [region], refreshedAt: 100 });
  const previous = [product("a", "fzr-gamekey-same", "US"), product("b", "fzr-gamekey-same-eu", "EU")];
  const fresh = [product("b", "fzr-gamekey-same", "EU"), product("c", "fzr-gamekey-same", "GB")];
  const merged = mergeFazercardsCatalog(previous, fresh, {now: 200, maxAgeMs: 1000});
  assert.equal(merged.length, 3);
  assert.equal(merged.find((p) => p.id === "a").slug, "fzr-gamekey-same");
  assert.equal(merged.find((p) => p.id === "b").slug, "fzr-gamekey-same-eu");
  assert.equal(merged.find((p) => p.id === "c").slug, "fzr-gamekey-same-gb");
});
