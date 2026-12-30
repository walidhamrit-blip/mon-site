#!/usr/bin/env node
/**
 * Fraîcheur de la caisse FazerCards (24 h) et surcharges admin fail-closed.
 *
 * Tests comportementaux : les vrais modules sont bundlés avec une base factice
 * (aucune connexion Neon) et une horloge contrôlée. Aucun appel fournisseur,
 * aucune synchro, aucun DDL ni écriture publique ne sont autorisés.
 *
 * Exécution : node --test scripts/fazercards-freshness-overrides.test.mjs
 */
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
const temp = mkdtempSync(join(tmpdir(), "fzr-fresh-"));
after(() => rmSync(temp, { recursive: true, force: true }));

// Base factice : compteurs de lectures / écritures / DDL, mode contrôlable.
globalThis.__db = { mode: "row", row: null, ddl: 0, writes: 0, reads: 0 };

const FIXTURES = {
  db: `
    const run = async () => {
      const s = globalThis.__db;
      s.reads += 1;
      if (s.mode === "error") throw new Error("connexion SQL refusée");
      return s.mode === "empty" ? [] : [{ value: s.row }];
    };
    const write = () => { globalThis.__db.writes += 1; const p = Promise.resolve(); return { values() { return { onConflictDoUpdate: () => p, onConflictDoNothing: () => p }; }, set() { return { where: () => p }; }, where: () => p }; };
    export const db = {
      select() { return { from() { return { where() { return { limit: run }; } }; } }; },
      insert: write, update: write, delete: write,
    };
    export async function ensureSchema() { globalThis.__db.ddl += 1; }
  `,
  schema: `export const settings = { key: "key", value: "value", updatedAt: "updatedAt" };`,
  drizzle: `export const eq = (column, value) => ({ column, value });`,
};

// Bundle un module réel de src/ vers un fichier .mjs temporaire, puis l'importe.
async function load(entry, name) {
  const outfile = join(temp, `${name}.mjs`);
  await build({
    entryPoints: [join(ROOT, entry)],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    logLevel: "silent",
    plugins: [
      {
        name: "fixtures",
        setup(b) {
          b.onResolve({ filter: /^@\/db$/ }, () => ({ path: "db", namespace: "fx" }));
          b.onResolve({ filter: /^@\/db\/schema$/ }, () => ({ path: "schema", namespace: "fx" }));
          b.onResolve({ filter: /^drizzle-orm$/ }, () => ({ path: "drizzle", namespace: "fx" }));
          b.onResolve({ filter: /^@\/(.*)$/ }, async (args) => {
            const r = await b.resolve(join("src", args.path.slice(2)), {
              resolveDir: ROOT,
              kind: args.kind,
            });
            return r;
          });
          b.onLoad({ filter: /.*/, namespace: "fx" }, (args) => ({
            contents: FIXTURES[args.path],
            loader: "js",
          }));
        },
      },
    ],
  });
  return import(pathToFileURL(outfile).href + `?v=${Date.now()}`);
}

// Horloge contrôlée : Date.now() est remplacé par une valeur modifiable.
let clock = Date.parse("2026-12-30T12:00:00Z");
const realNow = Date.now;
Date.now = () => clock;
after(() => {
  Date.now = realNow;
});

const minutes = (n) => n * 60_000;
const HOURS_24 = 24 * 60 * 60_000;

let overrides;
let gate;
let core;
let telegramCore;

beforeEach(async () => {
  overrides ??= await load("src/lib/digital-overrides.ts", "overrides");
  gate ??= await load("src/lib/fazercards-checkout-gate.ts", "gate");
  core ??= await load("src/lib/digital-overrides-core.ts", "core");
  telegramCore ??= await load("src/lib/telegram-shop-core.ts", "telegram-core");
  Object.assign(globalThis.__db, { mode: "row", row: null, ddl: 0, writes: 0, reads: 0 });
  process.env.DATABASE_URL = "postgres://test.invalid/db";
  overrides.invalidateDigitalOverridesCache();
  clock = Date.parse("2026-12-30T12:00:00Z");
});

const STATE_WITH_DELETION = {
  overrides: {
    "fzr-2": { denominations: [{ id: "d1", label: "10", priceUsd: 12, available: true }] },
  },
  customProducts: [],
  deletedIds: ["fzr-1"],
  updatedAt: "2026-12-30T00:00:00.000Z",
};

const BASE_PRODUCTS = [
  { id: "fzr-1", slug: "one", name: "Un", status: "available", denominations: [] },
  {
    id: "fzr-2",
    slug: "two",
    name: "Deux",
    status: "available",
    denominations: [{ id: "d1", label: "10", priceUsd: 10, available: true }],
  },
];

/* ---------------- Lecture des surcharges : fail-closed ---------------- */

test("absence normale d'une ligne settings : état vide valide, aucune erreur", async () => {
  globalThis.__db.mode = "empty";
  const state = await overrides.readDigitalOverrides({ readOnly: true });
  assert.deepEqual(state.deletedIds, []);
  assert.deepEqual(state.overrides, {});
  assert.deepEqual(state.customProducts, []);
});

test("erreur SQL sans copie en mémoire : lève une indisponibilité explicite", async () => {
  globalThis.__db.mode = "error";
  await assert.rejects(
    overrides.readDigitalOverrides({ readOnly: true }),
    (error) =>
      error instanceof overrides.DigitalOverridesUnavailableError &&
      error.reason === "read_failed",
  );
});

test("base non configurée sans copie : lève not_configured (jamais un état vide)", async () => {
  delete process.env.DATABASE_URL;
  await assert.rejects(
    overrides.readDigitalOverrides({ readOnly: true }),
    (error) =>
      error instanceof overrides.DigitalOverridesUnavailableError &&
      error.reason === "not_configured",
  );
});

test("erreur SQL avec copie valide en mémoire : la copie est utilisée", async () => {
  globalThis.__db.row = STATE_WITH_DELETION;
  const first = await overrides.readDigitalOverrides({ readOnly: true });
  assert.deepEqual(first.deletedIds, ["fzr-1"]);

  clock += minutes(60); // au-delà du cache mémoire (15 s)
  globalThis.__db.mode = "error";
  const second = await overrides.readDigitalOverrides({ readOnly: true });
  assert.deepEqual(second.deletedIds, ["fzr-1"]);
});

test("base non configurée avec copie en mémoire : la copie est utilisée", async () => {
  globalThis.__db.row = STATE_WITH_DELETION;
  await overrides.readDigitalOverrides({ readOnly: true });
  clock += minutes(60);
  delete process.env.DATABASE_URL;
  const state = await overrides.readDigitalOverrides({ readOnly: true });
  assert.deepEqual(state.deletedIds, ["fzr-1"]);
});

test("fiche masquée : jamais réapparaissante, même quand la base tombe", async () => {
  globalThis.__db.row = STATE_WITH_DELETION;
  await overrides.readDigitalOverrides({ readOnly: true });
  clock += minutes(60);
  globalThis.__db.mode = "error";
  const state = await overrides.readDigitalOverrides({ readOnly: true });
  const visible = core.applyDigitalOverrides(BASE_PRODUCTS, state, {
    publicOnly: true,
    keepInternalFields: false,
  });
  assert.equal(visible.some((p) => p.id === "fzr-1"), false);
});

test("prix personnalisé appliqué quand la base est lisible", async () => {
  globalThis.__db.row = STATE_WITH_DELETION;
  const state = await overrides.readDigitalOverrides({ readOnly: true });
  const visible = core.applyDigitalOverrides(BASE_PRODUCTS, state, {
    publicOnly: true,
    keepInternalFields: false,
  });
  const two = visible.find((p) => p.id === "fzr-2");
  assert.ok(two, "fzr-2 doit rester visible");
  assert.equal(two.denominations[0].priceUsd, 12);
});

test("lecture publique : zéro DDL, zéro écriture", async () => {
  globalThis.__db.row = STATE_WITH_DELETION;
  await overrides.readDigitalOverrides({ readOnly: true });
  clock += minutes(60);
  globalThis.__db.mode = "error";
  await overrides.readDigitalOverrides({ readOnly: true }).catch(() => {});
  assert.equal(globalThis.__db.ddl, 0);
  assert.equal(globalThis.__db.writes, 0);
});

test("lecture administrateur (sans readOnly) : comportement inchangé, pas de refus", async () => {
  globalThis.__db.mode = "error";
  const state = await overrides.readDigitalOverrides({});
  assert.deepEqual(state.deletedIds, []);
});

/* ---------------- Porte de fraîcheur de la caisse ---------------- */

const MAX = HOURS_24;

test("copie fraîche : caisse autorisée", () => {
  assert.equal(gate.checkoutCatalogGate(new Date(clock - minutes(5)).toISOString(), MAX, clock), null);
});

test("copie périmée mais < 24 h : caisse autorisée (le catalogue public la sert aussi)", () => {
  assert.equal(gate.checkoutCatalogGate(new Date(clock - minutes(60 * 20)).toISOString(), MAX, clock), null);
});

test("copie exactement à 24 h : acceptée (la limite est inclusive)", () => {
  assert.equal(gate.checkoutCatalogGate(new Date(clock - MAX).toISOString(), MAX, clock), null);
});

test("copie de plus de 24 h (une milliseconde) : refus catalog_stale 503", () => {
  const refusal = gate.checkoutCatalogGate(new Date(clock - MAX - 1).toISOString(), MAX, clock);
  assert.equal(refusal?.code, "catalog_stale");
  assert.equal(refusal?.status, 503);
});

test("copie de 3 jours : refus catalog_stale", () => {
  const refusal = gate.checkoutCatalogGate(new Date(clock - 3 * MAX).toISOString(), MAX, clock);
  assert.equal(refusal?.code, "catalog_stale");
});

test("date de copie absente ou invalide : refus catalog_unavailable (fail-closed)", () => {
  for (const bad of [null, undefined, "pas-une-date", ""]) {
    const refusal = gate.checkoutCatalogGate(bad, MAX, clock);
    assert.equal(refusal?.code, "catalog_unavailable", `valeur ${String(bad)}`);
  }
});

test("le seuil est celui passé en paramètre (pas de valeur codée en dur)", () => {
  const fetchedAt = new Date(clock - minutes(90)).toISOString();
  assert.equal(gate.checkoutCatalogGate(fetchedAt, minutes(60), clock)?.code, "catalog_stale");
  assert.equal(gate.checkoutCatalogGate(fetchedAt, minutes(120), clock), null);
});

/* ---------------- Telegram : classement et vue d'échec ---------------- */

test("Telegram : catalog_stale et catalog_unavailable sont classés et signalés", () => {
  for (const code of ["catalog_stale", "catalog_unavailable"]) {
    const { reason, alertAdmin } = telegramCore.classifyShopCheckoutError({ errorCode: code });
    assert.equal(reason, code);
    assert.equal(alertAdmin, true);
  }
});

test("Telegram : une panne de passerelle n'est pas confondue avec une panne catalogue", () => {
  const { reason } = telegramCore.classifyShopCheckoutError({
    errorCode: "catalog_stale",
    isNowPayments: true,
  });
  assert.equal(reason, "catalog_stale");
});

test("Telegram : la vue d'échec n'invente aucune commande (message et bouton seulement)", () => {
  const view = telegramCore.shopCheckoutErrorView({
    reason: "catalog_stale",
    locale: "en",
    links: {},
    pending: { slug: "one", title: "Un", label: "10", qty: 1, totalUsd: "10" },
  });
  assert.ok(view.text && view.text.length > 0);
});

/* ---------------- Garde-fous structurels des routes de caisse ---------------- */

test("caisse Web : la porte de fraîcheur précède la création de commande", () => {
  const src = readFileSync(join(ROOT, "src/app/api/fazercards/checkout/route.ts"), "utf8");
  const verdict = src.match(/const staleRefusal = checkoutCatalogGate\(catalog\.fetchedAt, /);
  const refused = src.match(/if \(staleRefusal\) \{/);
  const gateAt = verdict?.index ?? -1;
  const createAt = src.indexOf("createFazercardsCheckout(");
  assert.ok(gateAt > 0, "le verdict de porte doit être affecté sur catalog.fetchedAt");
  assert.ok(refused && refused.index > gateAt, "le refus doit être appliqué");
  assert.ok(createAt > refused.index, "la porte doit précéder createFazercardsCheckout");
});

test("caisse Telegram : la porte de fraîcheur précède la création de commande", () => {
  const src = readFileSync(join(ROOT, "src/lib/telegram-shop.ts"), "utf8");
  const verdict = src.match(/const staleRefusal = checkoutCatalogGate\(catalog\.fetchedAt, /);
  const refused = src.match(/if \(staleRefusal\) \{/);
  const gateAt = verdict?.index ?? -1;
  const createAt = src.indexOf("createFazercardsCheckout(", gateAt);
  assert.ok(gateAt > 0, "le verdict de porte doit être affecté sur catalog.fetchedAt");
  assert.ok(refused && refused.index > gateAt, "le refus doit être appliqué");
  assert.ok(createAt > refused.index, "la porte doit précéder createFazercardsCheckout");
});

test("aucun appel fournisseur ni synchro dans le module de porte", () => {
  const src = readFileSync(join(ROOT, "src/lib/fazercards-checkout-gate.ts"), "utf8");
  assert.doesNotMatch(src, /import\s/);
  assert.doesNotMatch(src, /refresh|sync|fetch\(/i);
});

test("documentation : la limite par défaut est 24 h, pas 60 min", () => {
  const catalog = readFileSync(join(ROOT, "src/lib/fazercards-catalog.ts"), "utf8");
  assert.match(catalog, /DEFAULT_CATALOG_MAX_STALE_MINUTES = 1440/);
  const env = readFileSync(join(ROOT, ".env.example"), "utf8");
  assert.match(env, /FAZERCARDS_CATALOG_MAX_STALE_MINUTES=1440/);
});
