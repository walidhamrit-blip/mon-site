import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { drizzle } from "drizzle-orm/pg-proxy";
import { createHash } from "node:crypto";
import ts from "typescript";
import * as schema from "../src/db/schema.ts";

// Exécuter le vrai store et générer le vrai SQL Drizzle, sans base ni réseau.
mkdirSync(".scratch", { recursive: true });
const dir = mkdtempSync(resolve(".scratch", "neon-cost-"));
after(() => {
  rmSync(dir, { recursive: true, force: true });
  delete globalThis.__neonCostDb;
});
const outfile = join(dir, "store.mjs");
const offlineBuild = {
  entryPoints: ["src/lib/store.ts"], outfile, bundle: true, format: "esm",
  platform: "node", packages: "external", logLevel: "silent",
  plugins: [{ name: "offline-db", setup(builder) {
    builder.onResolve({ filter: /^@\/db$/ }, () => ({ path: "db", namespace: "offline" }));
    builder.onLoad({ filter: /^db$/, namespace: "offline" }, () => ({ contents: `
      export const db = {
        select: (...args) => globalThis.__neonCostDb.select(...args),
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
const marker = "content_process_step06_migrated";

function database(rows = [], fail = false) {
  const queries = [];
  globalThis.__neonCostDb = drizzle(async (sql, params) => {
    queries.push({ sql, params });
    if (fail) throw new Error("simulated database failure");
    // Le pilote ne renvoie que les clés réellement demandées dans le WHERE.
    const selected = rows.filter(([key]) => params.length === 0 || params.includes(key));
    return { rows: selected.map(row => sql.includes('"updated_at"')
      ? [...row, "2026-12-02T00:00:00Z"] : row) };
  }, { schema });
  return queries;
}

test("les réglages filtrent en SQL toutes les clés requises, marqueur inclus", async () => {
  const queries = database();
  await getSiteData();
  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /^select "key", "value" from "settings" where "settings"\."key" in \(/i);
  assert.deepEqual(new Set(queries[0].params), new Set([...Object.values(SETTINGS_KEYS), marker]));
  for (const key of ["fazercards:catalog", "digital:overrides", "future:large-payload"]) {
    assert.ok(!queries[0].params.includes(key));
  }
  assert.doesNotMatch(queries[0].sql, /updated_at|select \*/i);
});

test("la configuration éditée et la pause de paiement restent fraîches en lecture directe", async () => {
  const rows = [
    [SETTINGS_KEYS.config, { name: "Edited company", phone: "+218999000111" }],
    [SETTINGS_KEYS.phoneCardPaymentsEnabled, false],
    [SETTINGS_KEYS.process, [{ num: "06", titleEn: "Custom handover" }]],
    [marker, { migratedAt: "2026-12-02" }],
    ["fazercards:catalog", { products: [{ id: "must-not-load" }] }],
  ];
  const queries = database(rows);
  const first = await getSiteData();
  assert.equal(first.config.name, "Edited company");
  assert.equal(first.config.phone, "+218999000111");
  assert.equal(first.config.fazercards.phoneCardPaymentsEnabled, false);
  assert.equal(first.content.process.length, 1);
  assert.equal(first.content.process[0].titleEn, "Custom handover");
  assert.ok(!JSON.stringify(first).includes("must-not-load"));
  rows[1][1] = true;
  assert.equal((await getSiteData()).config.fazercards.phoneCardPaymentsEnabled, true);
  assert.equal(queries.length, 2, "pas de nouveau cache sur le chemin admin frais");
});

test("base en panne : repli existant conservé, sans exception ni écriture", async () => {
  database([], true);
  const oldError = console.error;
  console.error = () => {};
  try {
    const data = await getSiteData();
    assert.ok(data.config.url);
    assert.ok(Array.isArray(data.content.demos));
  } finally { console.error = oldError; }
});

const read = path => readFileSync(path, "utf8");
test("layout et métadonnées racines utilisent le cache partagé existant", () => {
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /import \{ getSiteDataCachedShared \} from "@\/lib\/catalog-cache"/);
  assert.equal((layout.match(/await getSiteDataCachedShared\(\)/g) ?? []).length, 2);
  assert.doesNotMatch(layout, /from "@\/lib\/store"/);
  const cache = read("src/lib/catalog-cache.ts");
  assert.match(cache, /revalidate: SITE_DATA_REVALIDATE_SECONDS, tags: \[CACHE_TAGS.site\]/);
  assert.match(read("src/lib/cache-invalidate.ts"), /invalidateTags\(\[CACHE_TAGS.site, CACHE_TAGS.catalog\]\)/);
});

test("la présélection G2G ne transfère que les IDs ; la réclamation reste conditionnelle", () => {
  const worker = read("src/lib/g2g-delivery.ts");
  const selection = worker.slice(worker.indexOf("const due ="), worker.indexOf("const ids ="));
  assert.match(selection, /\.select\(\{ id: g2gDeliveries.id \}\)/);
  assert.match(selection, /eligible/);
  assert.match(selection, /\.limit\(limit\)/);
  const claim = worker.slice(worker.indexOf("const claimedRows ="), worker.indexOf("const results:", worker.indexOf("const claimedRows =")));
  assert.match(claim, /inArray\(g2gDeliveries.id, ids\)/);
  assert.match(claim, /eligible/);
  assert.match(claim, /\.returning\(\)/);
  assert.match(worker, /for \(const delivery of claimedRows\)/);
});

test("le cron G2G est suspendu, les autres fréquences restent inchangées", () => {
  const crons = JSON.parse(read("config/crons.json")).crons;
  assert.equal(crons.some(c => c.path === "/api/cron/g2g-delivery"), false);
  assert.equal(crons.find(c => c.path === "/api/cron/digital-orders").schedule, "*/5 * * * *");
});

// Référence immuable : lecture d'avant optimisation au commit de départ.
const originalStore = read("scripts/fixtures/neon-store-before.ts.txt");
assert.equal(createHash("sha256").update(originalStore).digest("hex"),
  "2b2b0116bdac0d44f001e92cb0b4368b5d1dde23dcb1ea03eba54d9b043934dc");
const oldOutfile = join(dir, "original-store.mjs");
await build({ ...offlineBuild, entryPoints: undefined,
  stdin: { contents: originalStore, loader: "ts", resolveDir: resolve("src/lib") },
  outfile: oldOutfile });
const { getSiteData: originalGetSiteData } = await import(pathToFileURL(oldOutfile).href);

test("ancienne et nouvelle lecture : résultats identiques pour tous les réglages et leurs absences", async () => {
  const previousKeys = [...originalStore.matchAll(/^const KEY_\w+ = "([^"]+)";/gm)].map(match => match[1]);
  assert.equal(previousKeys.length, 14);
  assert.deepEqual(new Set(Object.values(SETTINGS_KEYS)), new Set(previousKeys));
  const all = [
    [SETTINGS_KEYS.config, { name: "Parity company", phone: "+218900000000", appearance: { themeId: "neon-lime" } }],
    [SETTINGS_KEYS.phoneCardPaymentsEnabled, false],
    [SETTINGS_KEYS.demos, []], [SETTINGS_KEYS.faqs, []], [SETTINGS_KEYS.testimonials, []],
    [SETTINGS_KEYS.hero, { titleEn: "Custom hero" }], [SETTINGS_KEYS.ribbon, { itemsEn: ["Custom ribbon"] }],
    [SETTINGS_KEYS.whyUs, []], [SETTINGS_KEYS.process, [{ num: "06", titleEn: "Custom handover" }]],
    [SETTINGS_KEYS.headings, { process: { titleEn: "Custom process" } }],
    [SETTINGS_KEYS.layout, { entries: [], customSections: [] }],
    [SETTINGS_KEYS.appsPage, { titleEn: "Custom apps", items: [] }],
    [SETTINGS_KEYS.productsPage, { titleEn: "Custom products", items: [] }],
    [SETTINGS_KEYS.visuals, {}], [marker, { migratedAt: "2026-12-02" }],
    ["fazercards:catalog", { products: [{ id: "large-supplier-payload" }] }],
    ["unknown:future-setting", { ignored: true }],
  ];
  // Toutes présentes, aucune présente, chaque clé absente isolément,
  // chaque clé seule, puis valeurs JSON null (défauts/résolveurs existants).
  const cases = [all, [],
    ...Object.values(SETTINGS_KEYS).map(key => all.filter(([k]) => k !== key)),
    ...Object.values(SETTINGS_KEYS).map(key => all.filter(([k]) => k === key || k === marker)),
    all.map(([key, value]) => [key, key === marker ? value : null]),
  ];
  for (const [index, rows] of cases.entries()) {
    const queries = database(rows);
    const previous = await originalGetSiteData();
    const current = await getSiteData();
    // Divergence intentionnelle depuis le 2026-12-27 (voir
    // scripts/demo-catalog-sync.test.mjs) : les modèles toujours inclus
    // absents de la liste en base sont réinjectés depuis le catalogue codé.
    // On retire cet ajout de la comparaison de parité — tout le reste doit
    // rester identique à la lecture d'origine.
    const forcedSlugs = new Set([
      "fashion-2", "boutique-vetements-orientales",
      "elara-maison-beaute", "argima-maison-beaute",
    ]);
    const normalizeUrl = (url) => {
      const trimmed = String(url ?? "").trim();
      try {
        const parsed = new URL(trimmed);
        parsed.hash = "";
        parsed.search = "";
        return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
      } catch {
        return trimmed.replace(/[#?].*$/, "").replace(/\/+$/, "");
      }
    };
    const previousSlugs = new Set(previous.content.demos.map((d) => d.slug));
    const previousUrls = new Set(previous.content.demos.map((d) => normalizeUrl(d.previewUrl)).filter(Boolean));
    const additions = current.content.demos.filter((d) =>
      forcedSlugs.has(d.slug) && !previousSlugs.has(d.slug) && !previousUrls.has(normalizeUrl(d.previewUrl)));
    const expected = structuredClone(previous);
    expected.content.demos = [...previous.content.demos, ...additions];
    assert.deepEqual(current, expected, `différence sur le jeu ${index}`);
    assert.match(queries[0].sql, /select "key", "value", "updated_at" from "settings"$/);
    assert.ok(queries[1].sql.includes('where "settings"."key" in'));
  }
});

function executable(source) {
  return ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true })
    .replace(/\s+/g, " ").trim();
}

test("G2G : seul le SELECT projeté diffère ; le reste du module est identique au commit de départ", () => {
  // Empreinte du code transpilé au commit 576ed2e1d3daf61afcfde37164e8ff8ac39d613b.
  // Aucune dépendance à l’historique Git (checkout CI peu profond).
  const current = read("src/lib/g2g-delivery.ts");
  assert.equal(createHash("sha256").update(executable(current.replace(".select({ id: g2gDeliveries.id })", ".select()"))).digest("hex"),
    "5aea14b64bd0fe11bfc10d2b7dd05227ce12c904a5d884385693bf6c4e8b8fe9");
  // Comparaison de tout le code exécutable : WHERE, tri, LIMIT, réclamation,
  // baux, nombre de tentatives et logique d'envoi ne peuvent pas diverger.
});

test("diagnostic : transaction en lecture seule, aucun DML/DDL, clés alignées", () => {
  const sql = read("docs/sql/neon-transfer-diagnostic.sql").replace(/--[^\n]*/g, "");
  assert.match(sql, /BEGIN READ ONLY;/);
  assert.match(sql, /SET LOCAL statement_timeout = '10s';/);
  assert.match(sql, /COMMIT;/);
  assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|ALTER|DROP|TRUNCATE|CALL|COPY|DO)\b/i);
  for (const key of [...Object.values(SETTINGS_KEYS), marker]) assert.ok(sql.includes(`'${key}'`));
});

// Intégration locale avec les VRAIES API de cache Next 16.4.2.
// Seuls le pilote SQL et le stockage distribué sont remplacés par des doubles.
// Deux IncrementalCache distincts partagent le backend de test : ce n'est PAS
// une preuve d'exécution sur deux instances réelles de l'infrastructure Vercel.
async function cacheRuntime() {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  globalThis.AsyncLocalStorage ??= AsyncLocalStorage;
  const { IncrementalCache } = await import("next/dist/server/lib/incremental-cache/index.js");
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external.js");
  const { executeRevalidates } = await import("next/dist/server/revalidation-utils.js");
  const entries = new Map();
  const invalidations = [];
  class SharedTestBackend {
    async get(key) { return entries.get(key) ?? null; }
    async set(key, value, context) {
      entries.set(key, { value, lastModified: Date.now(), tags: context.tags ?? [] });
    }
    async revalidateTag(tags, durations) {
      invalidations.push({ tags, durations });
      for (const [key, entry] of entries) {
        if (entry.tags.some(tag => tags.includes(tag))) entries.delete(key);
      }
    }
  }
  const instance = () => new IncrementalCache({
    dev: false, requestHeaders: {}, CurCacheHandler: SharedTestBackend,
    previewProps: { previewModeId: "test-only", previewModeSigningKey: "test-only", previewModeEncryptionKey: "test-only" },
    prerenderManifest: { version: 4, routes: {}, dynamicRoutes: {}, notFoundRoutes: [], preview: {} },
  });
  const modules = [];
  for (const name of ["instance-a", "instance-b"]) {
    const file = join(dir, `${name}.mjs`);
    await build({ ...offlineBuild, entryPoints: undefined, outfile: file,
      stdin: { resolveDir: process.cwd(), loader: "ts", contents: `
        export { getSiteDataCachedShared } from "./src/lib/catalog-cache";
        export { upsertSetting, deleteSetting } from "./src/lib/store";
      ` },
      plugins: [{ name: "runtime-boundaries", setup(builder) {
        builder.onResolve({ filter: /^next\/cache$/ }, () => ({ path: "next/cache.js", external: true }));
        builder.onResolve({ filter: /^@\/db$/ }, () => ({ path: "db", namespace: "runtime" }));
        builder.onLoad({ filter: /^db$/, namespace: "runtime" }, () => ({ contents: `
          export const db = new Proxy({}, { get: (_, key) => (...args) => globalThis.__neonRuntimeDb[key](...args) });
          export async function ensureSchema() {}
        ` }));
        builder.onResolve({ filter: /^@\/lib\/digital-store$/ }, () => ({ path: "catalog", namespace: "runtime" }));
        builder.onLoad({ filter: /^catalog$/, namespace: "runtime" }, () => ({ contents: `
          export const digitalCatalogStatus = () => ({ degraded: false });
          export async function getDigitalCatalog() { throw new Error("Catalogue must not be read"); }
        ` }));
        builder.onResolve({ filter: /^@\// }, args => ({ path: resolve("src", args.path.slice(2) + ".ts") }));
      } }],
    });
    modules.push(await import(pathToFileURL(file).href));
  }
  async function request(cache, work, route = "/admin/settings/page") {
    const store = { incrementalCache: cache, page: route, route, cacheLifeProfiles: {} };
    return workAsyncStorage.run(store, async () => {
      const result = await work();
      await executeRevalidates(store);
      return result;
    });
  }
  return { a: instance(), b: instance(), modules, request, invalidations };
}

test("cache Next réel : lecture partagée, modification admin, requêtes suivantes et suppression", async () => {
  const runtime = await cacheRuntime();
  const [a, b] = runtime.modules;
  const rows = new Map([
    ["site_config", { name: "Before admin edit" }],
    [marker, { migratedAt: "2026-12-02" }],
  ]);
  let selects = 0;
  globalThis.__neonRuntimeDb = drizzle(async (sql, params) => {
    if (sql.startsWith("select")) {
      selects++;
      return { rows: [...rows].filter(([key]) => params.includes(key)) };
    }
    if (sql.startsWith("insert")) rows.set(params[0], JSON.parse(params[1]));
    else if (sql.startsWith("delete")) rows.delete(params[0]);
    else throw new Error("Unexpected statement");
    return { rows: [] };
  }, { schema });
  try {
    const r = runtime.request;
    assert.equal((await r(runtime.a, a.getSiteDataCachedShared)).config.name, "Before admin edit");
    assert.equal((await r(runtime.b, b.getSiteDataCachedShared)).config.name, "Before admin edit");
    assert.equal(selects, 1, "la seconde instance doit utiliser l'entrée partagée");
    await r(runtime.a, async () => {
      await a.upsertSetting("site_config", { name: "After admin edit" });
      assert.equal((await a.getSiteDataCachedShared()).config.name, "After admin edit", "read-your-own-writes");
    });
    for (const [cache, module] of [[runtime.b, b], [runtime.a, a], [runtime.b, b]]) {
      assert.equal((await r(cache, module.getSiteDataCachedShared)).config.name, "After admin edit");
    }
    assert.ok(runtime.invalidations.some(event => event.tags.includes("site-data")));
    assert.ok(runtime.invalidations.some(event => event.tags.includes("digital-catalog")));
    assert.ok(runtime.invalidations.some(event => event.tags.includes("_N_T_/layout")));
    // Une route HTTP ne peut pas appeler updateTag : vérifier le repli réel
    // vers revalidateTag(tag, {expire: 0}), puis une requête sur l'autre instance.
    await r(runtime.a, () => a.upsertSetting("site_config", { name: "Route edit" }), "/api/test/route");
    assert.ok(runtime.invalidations.some(event => event.tags.includes("site-data") && event.durations?.expire === 0));
    assert.equal((await r(runtime.b, b.getSiteDataCachedShared)).config.name, "Route edit");
    await r(runtime.b, () => b.deleteSetting("site_config"));
    const fallback = await r(runtime.a, a.getSiteDataCachedShared);
    const again = await r(runtime.b, b.getSiteDataCachedShared);
    assert.notEqual(fallback.config.name, "Route edit");
    assert.deepEqual(again, fallback);
  } finally { delete globalThis.__neonRuntimeDb; }
});
