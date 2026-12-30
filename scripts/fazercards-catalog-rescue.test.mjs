#!/usr/bin/env node
/**
 * Rattrapage d'instance froide du catalogue FazerCards —
 * `node --test scripts/fazercards-catalog-rescue.test.mjs`
 *
 * Constat de production du 05/12/2026 : `/codes` rendait les 11 fiches de
 * démonstration pendant que `/api/digital/products` (instance hydratée)
 * renvoyait 1087 produits. Cause : une instance froide sans copie en
 * mémoire ni copie lisible en base levait immédiatement, et le repli seed
 * était mis en cache comme un catalogue sain.
 *
 * Deux familles d'assertions, sans base ni serveur :
 *   1. le noyau PUR (`fazercards-catalog-rescue.ts`) : budget et throttle ;
 *   2. le CÂBLAGE (lecture de source) : le chemin `noSync` tente le
 *      rattrapage AVANT de lever, le repli seed est marqué dégradé quand le
 *      fournisseur est configuré (pas de mémo, pas d'ItemList à Google),
 *      et `/api/health` expose l'état de la copie persistée.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  COLD_START_RESYNC_BUDGET_MS,
  coldStartResyncBudget,
  shouldAttemptColdStartResync,
} from "../src/lib/fazercards-catalog-rescue.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, "utf8");
/** Retire commentaires et espaces pour ne comparer que le code exécuté. */
const code = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");

const catalogSource = code(read("src/lib/fazercards-catalog.ts"));
const digitalStoreSource = code(read("src/lib/digital-store.ts"));
const healthSource = code(read("src/app/api/health/route.ts"));

/* ------------------------- Noyau pur : budget ------------------------- */

test("coldStartResyncBudget : défaut borné, budget explicite respecté ou borné", () => {
  assert.equal(COLD_START_RESYNC_BUDGET_MS, 8000);
  // Sans budget explicite : le budget court par défaut.
  assert.equal(coldStartResyncBudget(), 8000);
  // Un budget plus petit est respecté (cron, tests).
  assert.equal(coldStartResyncBudget(3000), 3000);
  // Un budget plus grand est borné : le rendu reste sous maxDuration.
  assert.equal(coldStartResyncBudget(60000), 8000);
  assert.equal(coldStartResyncBudget(120000), 8000);
  // Plancher : un budget dérisoire ne produit pas une synchro vide de sens.
  assert.equal(coldStartResyncBudget(0), 1000);
  assert.equal(coldStartResyncBudget(-5000), 1000);
});

/* ------------------------ Noyau pur : throttle ------------------------ */

test("shouldAttemptColdStartResync : jamais si synchro en vol", () => {
  assert.equal(
    shouldAttemptColdStartResync({
      inflight: true,
      lastRefreshAttempt: 0,
      now: 1_000_000,
      ttlMs: 600_000,
    }),
    false,
  );
});

test("shouldAttemptColdStartResync : throttlé à une demi-période de cache", () => {
  const ttlMs = 600_000; // 10 min par défaut → demi-période 5 min
  // Tentative il y a 4 min : refusée.
  assert.equal(
    shouldAttemptColdStartResync({
      inflight: false,
      lastRefreshAttempt: 1_000_000,
      now: 1_000_000 + 4 * 60_000,
      ttlMs,
    }),
    false,
  );
  // Tentative il y a 5 min exactement : autorisée.
  assert.equal(
    shouldAttemptColdStartResync({
      inflight: false,
      lastRefreshAttempt: 1_000_000,
      now: 1_000_000 + ttlMs / 2,
      ttlMs,
    }),
    true,
  );
  // Instance très froide (jamais de tentative depuis l'epoch) : autorisée.
  assert.equal(
    shouldAttemptColdStartResync({
      inflight: false,
      lastRefreshAttempt: 0,
      now: 1_772_800_000_000,
      ttlMs,
    }),
    true,
  );
});

/* --------------------------- Câblage noSync --------------------------- */

test("le chemin noSync tente le rattrapage AVANT de lever", () => {
  // Le throw « aucune copie en cache » ne doit plus être le premier geste :
  // le rattrapage borné passe avant.
  const throwIndex = catalogSource.indexOf(
    'throw new Error("Catalogue FazerCards indisponible (aucune copie en cache).")',
  );
  assert.ok(throwIndex > 0, "le message d'échec doit rester présent");
  const rescueIndex = catalogSource.indexOf("await resyncColdInstance(");
  assert.ok(rescueIndex > 0, "le rattrapage doit être branché");
  assert.ok(
    rescueIndex < throwIndex,
    "le rattrapage doit précéder le throw (noSync)",
  );
  // Le déclenchement passe par le throttle commun (module pur).
  assert.ok(
    catalogSource.includes("shouldAttemptColdStartResync({"),
    "le throttle doit encadrer le rattrapage",
  );
});

test("resyncColdInstance marque la tentative AVANT de synchroniser (anti-tempête)", () => {
  // Constat de revue du 05/12/2026 : sans cette marque, un rattrapage ÉCHOUÉ
  // laissait le throttle inerte et chaque rendu de page relançait une synchro
  // de 8 s pendant une panne fournisseur.
  const fnSource = catalogSource.slice(
    catalogSource.indexOf("async function resyncColdInstance"),
    catalogSource.indexOf("Purge le cache des pages"),
  );
  assert.ok(
    fnSource.includes("lastRefreshAttempt = Date.now();"),
    "la tentative doit être marquée dans resyncColdInstance",
  );
  assert.ok(
    fnSource.indexOf("lastRefreshAttempt = Date.now();") <
      fnSource.indexOf("await refreshFazercardsCatalog("),
    "la marque doit précéder l'appel à refreshFazercardsCatalog",
  );
  // Un rattrapage sur une synchro déjà en vol n'en marque pas une nouvelle :
  // il converge sur celle en cours.
  assert.ok(
    fnSource.indexOf("if (catalogInflight)") <
      fnSource.indexOf("lastRefreshAttempt = Date.now();"),
    "la convergence inflight doit précéder la marque",
  );
});

/* ----------------------- Repli seed ≠ catalogue sain ---------------------- */

test("digital-store : le repli seed est marqué dégradé quand le fournisseur est configuré", () => {
  assert.ok(
    digitalStoreSource.includes(
      "if (fazercardsConfigured()) { recordSupplierCatalogFailure(); }",
    ),
    "la branche de repli doit enregistrer la panne fournisseur",
  );
  // Une base en panne reste la cause racine (priorité au premier échec).
  assert.ok(
    digitalStoreSource.includes("if (catalogFailure) return;"),
    "la panne base déjà enregistrée doit rester prioritaire",
  );
  // Le statut public expose la nouvelle cause.
  assert.ok(
    digitalStoreSource.includes('"supplier_unavailable"'),
    "le motif supplier_unavailable doit exister",
  );
});

test("digital-store : la panne fournisseur se purge quand la copie revient", () => {
  // Sans ce clear, un rétablissement du fournisseur laisserait la vitrine
  // en bandeau dégradé pour toujours.
  const liveStart = digitalStoreSource.indexOf("if (live) {");
  const liveBranch = digitalStoreSource.slice(
    liveStart,
    digitalStoreSource.indexOf("} else {", liveStart),
  );
  assert.ok(
    liveBranch.includes("clearCatalogFailure()"),
    "la branche live doit effacer l'état dégradé",
  );
});

test("digital-store : le mémo 2 min n'est pas écrit pour un repli dégradé", () => {
  // Garde-fou historique, toujours vrai : condition inchangée.
  assert.ok(
    digitalStoreSource.includes(
      "if (live || !digitalCatalogStatus().degraded) {",
    ),
  );
});

/* ----------------------------- Diagnostics ----------------------------- */

test("/api/health expose l'état de la copie persistée et prévient", () => {
  assert.ok(
    healthSource.includes("storedCatalog: await readStoredFazercardsCatalogStatus({ readOnly: true })"),
    "la santé doit inclure la copie persistée",
  );
  assert.ok(
    healthSource.includes('fazercards.storedCatalog.status !== "ok"'),
    "un avertissement doit accompagner une copie absente/illisible",
  );
  assert.ok(
    healthSource.includes("Synchroniser maintenant"),
    "l'avertissement doit indiquer le remède",
  );
});
