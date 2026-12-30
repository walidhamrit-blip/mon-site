#!/usr/bin/env node
/**
 * Chemin PUBLIC du catalogue (/codes, caisse, bot, GET API) : lecture seule.
 *
 * Le code réel (digital-store, fazercards-catalog, fazercards-catalog-store,
 * digital-overrides) est bundlé avec de fausses dépendances uniquement :
 *  - `@/db` : enregistre chaque DDL (`ensureSchema`), chaque écriture
 *    (insert/update/delete) et chaque lecture ; peut simuler une base muette ;
 *  - `@/lib/fazercards` : compte chaque appel fournisseur ;
 *  - `next/server` : compte chaque tâche `after()`.
 * Aucun appel réseau, aucune base, aucune synchronisation réelle.
 *
 * Exécution : node --test scripts/fazercards-public-readonly.test.mjs
 */
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "fzr-public-"));
after(() => rmSync(temp, { recursive: true, force: true }));

const CATALOG_KEY = "fazercards:catalog";
const OVERRIDES_KEY = "digital:product-overrides";

const fixtures = {
  "@/lib/fazercards": `
    const list = (family, n) => async () => { globalThis.__pub.calls += 1; return { items: Array.from({ length: n }, (_, i) => ({ category_id: String(i), game_id: String(i), name: family + " " + i, region: "GLOBAL", platform: "PC" })) }; };
    export const fazercardsTopups = list("Topup", 1);
    export const fazercardsGiftCards = list("Gift", 0);
    export const fazercardsGameKeys = list("Game", 0);
    export const fazercardsTopupOffers = async () => { globalThis.__pub.calls += 1; return { offers: [{ offer_id: "o1", name: "100", price: "1.00", currency: "USD" }], fields: [] }; };
    export const fazercardsGiftCardCards = async () => { globalThis.__pub.calls += 1; return { offers: [] }; };
    export const fazercardsGameKeyKeys = async () => { globalThis.__pub.calls += 1; return { keys: [] }; };
    export const fazercardsErrorMessage = (error) => String(error);
    export const fazercardsConfigured = () => true;
  `,
  "next/server": `export function after(task) { globalThis.__pub.after += 1; }`,
  "next/cache":
    "export function revalidatePath() {} export function revalidateTag() {} export function updateTag() {} export function unstable_cache(fn) { return fn; }",
  "@/lib/telegram-performance": `export async function measureTelegram(_name, fn) { return fn(); }`,
  "@/db": `
    import { settings, digitalProducts, digitalDenominations } from "@/db/schema";
    const st = () => globalThis.__pub;
    // Toutes les chaînes atteignables (clés de settings) dans une condition SQL.
    function strings(value, depth = 0, seen = new Set()) {
      if (typeof value === "string") return [value];
      if (!value || typeof value !== "object" || depth > 6 || seen.has(value)) return [];
      seen.add(value);
      const out = [];
      for (const v of Object.values(value)) out.push(...strings(v, depth + 1, seen));
      return out;
    }
    function rowsFor(table, cond) {
      if (table === settings) {
        const wanted = cond ? strings(cond) : null;
        return Object.entries(st().settings)
          .filter(([key]) => !wanted || wanted.includes(key))
          .map(([key, value]) => ({ key, value }));
      }
      if (table === digitalProducts) return st().products;
      if (table === digitalDenominations) return st().denominations;
      return [];
    }
    function select() {
      let table = null;
      let cond = null;
      const b = {
        from(t) { table = t; return b; },
        where(c) { cond = c; return b; },
        orderBy() { return b; },
        limit() { return b; },
        then(resolve, reject) {
          return (async () => {
            if (st().failRead) throw new Error('relation "settings" does not exist');
            st().reads.push(table === settings ? "settings" : "table");
            return rowsFor(table, cond);
          })().then(resolve, reject);
        },
      };
      return b;
    }
    function write(kind) {
      const b = {
        values() { return b; },
        onConflictDoNothing() { return b; },
        onConflictDoUpdate() { return b; },
        set() { return b; },
        where() { return b; },
        returning() { return b; },
        then(resolve, reject) {
          st().writes.push(kind);
          return Promise.resolve([]).then(resolve, reject);
        },
      };
      return b;
    }
    export const db = {
      select: () => select(),
      insert: () => write("insert"),
      update: () => write("update"),
      delete: () => write("delete"),
    };
    export async function ensureSchema() { st().ddl += 1; }
    export const pool = { query: async () => { st().ddl += 1; throw new Error("requête brute interdite"); } };
    export const queryPool = pool;
  `,
};

const ENTRY = `
  export * as digitalStore from "@/lib/digital-store";
  export * as catalog from "@/lib/fazercards-catalog";
  export * as overrides from "@/lib/digital-overrides";
`;

let version = 0;
/** Module neuf : une instance froide (aucun cache mémoire). */
async function coldInstance() {
  const outfile = join(temp, `public-${(version += 1)}.cjs`);
  await build({
    stdin: { contents: ENTRY, resolveDir: ROOT, loader: "ts", sourcefile: "entry.ts" },
    outfile,
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "silent",
    plugins: [
      {
        name: "fixtures",
        setup(builder) {
          builder.onResolve({ filter: /^(next\/server|next\/cache|@\/lib\/fazercards|@\/lib\/telegram-performance|@\/db)$/ }, ({ path }) => ({
            path,
            namespace: "fixture",
          }));
          builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
            contents: fixtures[path],
            loader: "js",
            resolveDir: join(ROOT, "src"),
          }));
        },
      },
    ],
  });
  return createRequire(import.meta.url)(outfile);
}

const DAY = 24 * 60 * 60 * 1000;
// Fiche de forme réelle (FazercardsProduct) : une dénomination vendable,
// sinon le catalogue la filtre et le test ne prouverait rien.
const storedProduct = {
  id: "topup-0",
  slug: "fzr-topup-0",
  kind: "topup",
  platform: "PC",
  categoryId: "0",
  countryCode: "US",
  titleAr: "شحن",
  titleEn: "Top-up",
  descriptionAr: "",
  descriptionEn: "",
  image: "",
  regions: ["US"],
  denominations: [
    {
      id: "offer-1",
      label: "100",
      faceValue: "100 USD",
      region: "US",
      priceUsd: 1.5,
      available: true,
      stock: null,
      minOrderQuantity: 1,
      maxOrderQuantity: 10,
      supplierOfferId: "offer-1",
      supplierCostUsd: 1,
      fields: [],
    },
  ],
  fulfillment: "auto",
  marginPercent: null,
  supplierFeePercent: null,
  supplierDiscountPercent: null,
  refreshedAt: Date.now(),
};
// Forme exacte persistée en `settings` (JSON plat, voir fazercards-catalog-store).
const storedCopy = (fetchedAt) => ({
  products: [storedProduct],
  errors: [],
  fetchedAt,
  rotation: { topups: 0, giftcards: 0, gamekeys: 0 },
});

let fetchCalls = 0;
const realFetch = globalThis.fetch;
const savedDbUrl = process.env.DATABASE_URL;

beforeEach(() => {
  globalThis.__pub = { settings: {}, products: [], denominations: [], calls: 0, after: 0, ddl: 0, writes: [], reads: [], failRead: false };
  fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("aucun appel réseau autorisé dans ce test");
  };
  process.env.DATABASE_URL = "postgresql://fixture.invalid/nokhba";
});
after(() => {
  globalThis.fetch = realFetch;
  if (savedDbUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = savedDbUrl;
  delete globalThis.__pub;
});

/** Aucun effet de bord : ni fournisseur, ni synchro, ni DDL, ni écriture. */
function assertPublicReadIsPure(label) {
  assert.equal(globalThis.__pub.calls, 0, `${label} : aucun appel fournisseur`);
  assert.equal(globalThis.__pub.after, 0, `${label} : aucune tâche after()`);
  assert.equal(globalThis.__pub.ddl, 0, `${label} : aucun DDL (ensureSchema / pool)`);
  assert.deepEqual(globalThis.__pub.writes, [], `${label} : aucune écriture en base`);
  assert.equal(fetchCalls, 0, `${label} : aucun appel réseau`);
}

/* ------------------- /codes : visite publique ------------------- */

test("/codes avec cache périmé : copie servie, aucune synchronisation, aucun DDL", async () => {
  globalThis.__pub.settings[CATALOG_KEY] = storedCopy(Date.now() - 3 * DAY);
  const { digitalStore } = await coldInstance();
  const products = await digitalStore.getDigitalCatalog({ publicOnly: true });
  assert.ok(products.length >= 1, "la dernière copie disponible est servie");
  assertPublicReadIsPure("/codes cache périmé");
});

test("instance froide avec copie Neon : lecture de la copie, sans appel fournisseur", async () => {
  globalThis.__pub.settings[CATALOG_KEY] = storedCopy(Date.now());
  const { digitalStore } = await coldInstance();
  const products = await digitalStore.getDigitalCatalog({ publicOnly: true });
  assert.ok(products.length >= 1);
  assert.equal(digitalStore.digitalCatalogStatus().degraded, false, "copie saine : pas de bandeau");
  assertPublicReadIsPure("instance froide + copie");
});

test("absence de copie (fournisseur configuré) : repli explicitement dégradé, aucun rattrapage", async () => {
  const { digitalStore } = await coldInstance();
  const products = await digitalStore.getDigitalCatalog({ publicOnly: true });
  assert.ok(products.length >= 1, "le repli reste affiché");
  const status = digitalStore.digitalCatalogStatus();
  assert.equal(status.degraded, true, "l'état dégradé est déclaré");
  assert.equal(status.reason, "supplier_unavailable");
  assertPublicReadIsPure("sans copie");
});

test("base muette : catalogue public refusé (fail-closed), état dégradé, aucun DDL ni écriture", async () => {
  globalThis.__pub.failRead = true;
  const { digitalStore } = await coldInstance();
  const products = await digitalStore.getDigitalCatalog({ publicOnly: true });
  // Surcharges illisibles : aucune fiche servie (une fiche masquée pourrait
  // réapparaître, un prix personnalisé pourrait être ignoré).
  assert.equal(products.length, 0);
  const status = digitalStore.digitalCatalogStatus();
  assert.equal(status.degraded, true);
  assert.equal(status.reason, "database_unreachable");
  assertPublicReadIsPure("base muette");
});

test("sans base configurée (CI, développement) : catalogue par défaut servi, aucune écriture", async () => {
  delete process.env.DATABASE_URL;
  const { digitalStore } = await coldInstance();
  const products = await digitalStore.getDigitalCatalog({ publicOnly: true });
  assert.ok(products.length >= 1, "aucune surcharge ne peut exister : le catalogue par défaut est servi");
  assertPublicReadIsPure("sans base");
});

test("surcharges admin appliquées en lecture publique : une fiche masquée reste masquée", async () => {
  // 1) Catalogue sans surcharge : on récupère un identifiant réel.
  globalThis.__pub.settings[CATALOG_KEY] = storedCopy(Date.now());
  const first = await coldInstance();
  const before = await first.digitalStore.getDigitalCatalog({ publicOnly: true });
  const target = before[0].id;

  // 2) Même copie + fiche masquée par l'administration.
  globalThis.__pub = { ...globalThis.__pub, ddl: 0, writes: [], calls: 0, after: 0, reads: [] };
  globalThis.__pub.settings[OVERRIDES_KEY] = { deletedIds: [target], overrides: {}, customProducts: [], updatedAt: new Date().toISOString() };
  const second = await coldInstance();
  const after2 = await second.digitalStore.getDigitalCatalog({ publicOnly: true });
  assert.equal(after2.some((p) => p.id === target), false, "la fiche masquée n'apparaît pas");
  assertPublicReadIsPure("surcharges");
});

test("instance chaude : la copie persistée est relue au plus une fois par TTL (pas un SELECT par requête)", async () => {
  globalThis.__pub.settings[CATALOG_KEY] = storedCopy(Date.now());
  const { catalog } = await coldInstance();
  for (let i = 0; i < 5; i += 1) {
    await catalog.getFazercardsCatalog({ readOnly: true });
  }
  const catalogReads = globalThis.__pub.reads.filter((r) => r === "settings").length;
  assert.ok(catalogReads <= 1, `relectures de la base : ${catalogReads} (attendu ≤ 1 par TTL)`);
  assert.equal(globalThis.__pub.calls, 0, "aucun appel fournisseur");
  assert.equal(globalThis.__pub.ddl, 0);
});

/* ------------------- Lecture des surcharges : aucun DDL ------------------- */

test("lecture publique des surcharges : aucun DDL, même base muette (indisponibilité explicite)", async () => {
  globalThis.__pub.failRead = true;
  const { overrides } = await coldInstance();
  await assert.rejects(
    overrides.readDigitalOverrides({ readOnly: true }),
    (error) => error instanceof overrides.DigitalOverridesUnavailableError,
  );
  assert.equal(globalThis.__pub.ddl, 0);
  assert.deepEqual(globalThis.__pub.writes, []);
});

/* ------------------- Témoins : les chemins internes gardent leur comportement ------------------- */

test("témoin : l'administration (publicOnly:false) garde son seed, donc du DDL et des écritures", async () => {
  const { digitalStore } = await coldInstance();
  await digitalStore.getDigitalCatalog({ publicOnly: false });
  assert.ok(globalThis.__pub.ddl > 0, "le chemin admin garde ensureSchema (détecteur fonctionnel)");
  assert.ok(globalThis.__pub.writes.length > 0, "le seed admin garde ses écritures (détecteur fonctionnel)");
});

test("témoin : le cron / POST (force) synchronise et écrit toujours la copie", async () => {
  globalThis.__pub.settings[CATALOG_KEY] = storedCopy(Date.now() - 3 * DAY);
  const { catalog } = await coldInstance();
  const result = await catalog.getFazercardsCatalog({ force: true });
  assert.ok(globalThis.__pub.calls > 0, "la synchro forcée interroge le fournisseur");
  assert.ok(result.products.length >= 1);
  assert.ok(globalThis.__pub.writes.length > 0, "la synchro forcée écrit la copie");
});

test("témoin : refresh sans copie et sans autorisation n'est pas possible depuis le chemin public", async () => {
  const { catalog } = await coldInstance();
  await assert.rejects(catalog.getFazercardsCatalog({ readOnly: true }), /aucune copie/);
  assertPublicReadIsPure("lecture stricte sans copie");
});

/* ------------------- Garde-fous structurels (tout src/) ------------------- */

import { readFileSync, readdirSync, statSync } from "node:fs";

function listSources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) listSources(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(path);
  }
  return out;
}
const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** Texte des arguments d'un appel, depuis la parenthèse ouvrante. */
function callArgs(source, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    if (source[i] === "(") depth += 1;
    if (source[i] === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(openIndex, i + 1);
    }
  }
  return source.slice(openIndex);
}

test("aucun appel `noSync: true` dans le code (le mode n'a plus aucun appelant)", () => {
  for (const file of listSources(join(ROOT, "src"))) {
    const code = stripComments(readFileSync(file, "utf8"));
    assert.doesNotMatch(code, /noSync:\s*true/, `${file} : appel noSync interdit`);
  }
});

test("chaque appel au catalogue FazerCards est soit lecture seule, soit synchro explicitement forcée", () => {
  const allowedForced = new Set([
    "src/app/api/cron/fazercards-catalog/route.ts", // cron planifié
    "src/app/api/fazercards/catalog/route.ts", // POST protégé (CRON_SECRET ou admin + origine)
  ]);
  const offenders = [];
  const calls = [];
  for (const file of listSources(join(ROOT, "src"))) {
    const rel = file.slice(ROOT.length);
    const code = stripComments(readFileSync(file, "utf8"));
    const pattern = /(getFazercardsCatalog|getFazercardsDigitalCatalog)\(/g;
    let match;
    while ((match = pattern.exec(code)) !== null) {
      // Définitions et imports ne sont pas des appels.
      const before = code.slice(Math.max(0, match.index - 20), match.index);
      if (/function\s+$/.test(before)) continue;
      const args = callArgs(code, match.index + match[0].length - 1);
      calls.push(`${rel} : ${match[1]}${args.replace(/\s+/g, " ").slice(0, 60)}`);
      const readOnly = /readOnly:\s*true/.test(args);
      const forced = /\bforce\b/.test(args);
      if (readOnly) continue;
      if (forced && allowedForced.has(rel)) continue;
      if (rel === "src/lib/fazercards-catalog.ts") continue; // définitions internes et chemin force
      offenders.push(`${rel} : ${match[1]}${args.replace(/\s+/g, " ").slice(0, 60)}`);
    }
  }
  assert.ok(calls.length >= 5, `détecteur actif (${calls.length} appels trouvés)`);
  assert.deepEqual(offenders, [], "appel non autorisé au catalogue fournisseur");
});

test("les chemins publics identifiés utilisent le mode lecture seule", () => {
  const read = (p) => readFileSync(join(ROOT, p), "utf8");
  assert.match(read("src/app/api/fazercards/checkout/route.ts"), /getFazercardsCatalog\(\{ readOnly: true \}\)/);
  assert.match(read("src/app/api/fazercards/checkout/route.ts"), /readDigitalOverrides\(\{ readOnly: true \}\)/);
  assert.match(read("src/lib/telegram-shop.ts"), /getFazercardsCatalog\(\{ readOnly: true \}\)/);
  assert.match(read("src/app/api/fazercards/validate-id/route.ts"), /getFazercardsCatalog\(\{ readOnly: true \}\)/);
  assert.match(read("src/app/admin/(panel)/digital/page.tsx"), /getFazercardsDigitalCatalog\(\{ readOnly: true \}\)/);
  assert.match(read("src/app/api/health/route.ts"), /readStoredFazercardsCatalogStatus\(\{ readOnly: true \}\)/);
  assert.match(read("src/lib/digital-store.ts"), /getFazercardsDigitalCatalog\(\{ readOnly: true \}\)/);
});

test("la voie publique n'appelle jamais le seed ni le DDL sans l'option lecture seule", () => {
  const store = stripComments(readFileSync(join(ROOT, "src/lib/digital-store.ts"), "utf8"));
  // Le seed n'est exécuté que hors lecture seule.
  assert.match(store, /if \(!readOnly\) \{\s*await measureTelegram\("db_catalog_init", \(\) => ensureSeeded\(\)\);/);
  const overrides = stripComments(readFileSync(join(ROOT, "src/lib/digital-overrides.ts"), "utf8"));
  assert.match(overrides, /if \(!options\.readOnly\) await ensureSchema\(\);/);
  const catalogStore = stripComments(readFileSync(join(ROOT, "src/lib/fazercards-catalog-store.ts"), "utf8"));
  assert.match(catalogStore, /if \(!options\.readOnly\) await ensureSchema\(\);/);
});
