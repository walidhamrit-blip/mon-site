// Lecteurs du catalogue public : sitemap et assistant passent par le cache
// partagé (`getPublicCatalogCached`, tag `digital-catalog`, 650 s).
//
// Sans base ni serveur : lecture de source + constantes pures. Ces tests
// gardent trois garanties :
//   1. sitemap et chat ne relisent plus Neon directement ;
//   2. les chemins qui doivent rester en temps réel (Telegram, administration,
//      compteurs de l'admin) ne sont PAS mis en cache ;
//   3. le filtre `publicOnly` reste en JavaScript après les surcharges : aucun
//      filtre SQL ne doit être ajouté sur la colonne brute (il contournerait
//      les surcharges qui changent le statut).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CACHE_TAGS, DIGITAL_CATALOG_REVALIDATE_SECONDS, invalidationPlan } from "../src/lib/cache-tags.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, "utf8");
/** Retire commentaires et espaces : ne compare que le code exécuté. */
const code = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");

const sitemap = code(read("src/app/sitemap.ts"));
const chat = code(read("src/app/api/chat/route.ts"));
const digitalStore = code(read("src/lib/digital-store.ts"));
const adminLayout = code(read("src/app/admin/(panel)/layout.tsx"));
const telegram = code(read("src/lib/telegram-shop.ts"));
const codesPage = read("src/app/(site)/codes/page.tsx");

test("TTL de référence du catalogue : 650 s, invalidation par tag", () => {
  assert.equal(DIGITAL_CATALOG_REVALIDATE_SECONDS, 650);
  assert.ok(invalidationPlan("catalog").tags.includes(CACHE_TAGS.catalog));
  assert.ok(invalidationPlan("both").tags.includes(CACHE_TAGS.catalog));
});

test("sitemap : lit le cache partagé, sans relecture directe de Neon", () => {
  assert.match(sitemap, /getPublicCatalogCached\(\)/);
  assert.doesNotMatch(sitemap, /getDigitalCatalog\(/);
  // Panne : l'état stocké avec le snapshot OU l'état courant vide le sitemap.
  assert.match(sitemap, /snapshot\.degraded \|\| digitalCatalogStatus\(\)\.degraded/);
  assert.match(sitemap, /\? \[\] : snapshot\.products/);
});

test("assistant (chat) : lit le cache partagé, panne combinée", () => {
  assert.match(chat, /getPublicCatalogCached\(\)/);
  assert.doesNotMatch(chat, /getDigitalCatalog\(/);
  assert.match(chat, /const degraded = snapshotDegraded \|\| digitalCatalogStatus\(\)\.degraded/);
  // Le mémo de 2 min ne mémorise jamais une réponse dégradée.
  assert.match(chat, /if \(!degraded\) knowledgeCache = /);
});

test("commentaire de /codes : TTL 650 s, plus de 60 s", () => {
  assert.match(codesPage, /digital-catalog`, TTL 650 s\)/);
  assert.doesNotMatch(codesPage, /digital-catalog`, TTL 60 s\)/);
});

test("filtre publicOnly : aucun appelant SQL avec publicOnly:true, chemin public inchangé", () => {
  // Le chemin public lit TOUTES les lignes, applique les surcharges, puis filtre.
  assert.match(digitalStore, /if \(!publicOnly\) return getStoredCatalog\(\{ publicOnly: false \}\);/);
  assert.match(digitalStore, /getStoredCatalog\(\{ publicOnly: false, readOnly: true \}\)/);
  assert.doesNotMatch(digitalStore, /getStoredCatalog\(\{ publicOnly: true/);
  assert.match(digitalStore, /applyDigitalOverrides\(storedBase, overridesState, \{\s*publicOnly: true/);
});

test("administration : compteurs leads / commandes NON mis en cache", () => {
  assert.doesNotMatch(adminLayout, /catalog-cache|unstable_cache|revalidate/);
  assert.match(adminLayout, /count\(\*\) filter \(where \$\{leads\.status\} = 'new'\)/);
  assert.match(adminLayout, /count\(\*\) filter \(where \$\{orders\.status\} = 'paid'\)/);
});

test("Telegram : exclu de cette optimisation, loadCatalog inchangé", () => {
  assert.match(telegram, /getDigitalCatalog\(\)/);
  assert.doesNotMatch(telegram, /getPublicCatalogCached/);
});
