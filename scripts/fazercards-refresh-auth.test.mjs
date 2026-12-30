#!/usr/bin/env node
/**
 * Garde du rafraîchissement manuel du catalogue FazerCards.
 *
 * `GET /api/fazercards/catalog?refresh=1` lance une synchronisation complète
 * (un appel fournisseur par catégorie, écriture en base). Elle doit exiger
 * `CRON_SECRET` (Bearer) ou une session administrateur. La lecture publique
 * reste ouverte et ne synchronise jamais.
 *
 * Exécution : node --test scripts/fazercards-refresh-auth.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, "utf8");
const code = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const { planFazercardsCatalogRead } = await import("../src/lib/fazercards-refresh-auth.ts");
const { hasCronSecret } = await import("../src/lib/server-secret.ts");

const SECRET = "secret-de-test-32-caracteres-minimum";
const NONE = { cronSecret: false, admin: false };
const CRON = { cronSecret: true, admin: false };
const ADMIN = { cronSecret: false, admin: true };

/* ------------------------- Lecture publique ------------------------- */

test("lecture publique (sans refresh) : accessible sans authentification, sans synchro", () => {
  for (const param of [null, "", "0", "true", "yes"]) {
    const plan = planFazercardsCatalogRead(param, NONE);
    assert.equal(plan.reject, false, `refresh=${param} ne doit pas être refusé`);
    assert.equal(plan.force, false, `refresh=${param} ne doit pas forcer la synchro`);
    assert.equal(plan.noSync, true, `refresh=${param} ne doit jamais synchroniser`);
  }
});

test("lecture publique : une session ou un secret ne déclenche pas non plus de synchro sans refresh=1", () => {
  const plan = planFazercardsCatalogRead(null, ADMIN);
  assert.equal(plan.force, false);
  assert.equal(plan.noSync, true);
});

/* --------------------------- Accès refusé --------------------------- */

test("refresh=1 sans autorisation : 401 (reject), aucune synchro", () => {
  const plan = planFazercardsCatalogRead("1", NONE);
  assert.equal(plan.refreshRequested, true);
  assert.equal(plan.refreshAllowed, false);
  assert.equal(plan.reject, true);
  assert.equal(plan.force, false);
  assert.equal(plan.noSync, true);
});

/* --------------------------- Accès autorisé --------------------------- */

test("refresh=1 avec CRON_SECRET valide : synchro forcée autorisée", () => {
  const plan = planFazercardsCatalogRead("1", CRON);
  assert.equal(plan.reject, false);
  assert.equal(plan.force, true);
  assert.equal(plan.noSync, false);
});

test("refresh=1 avec session administrateur : synchro forcée autorisée", () => {
  const plan = planFazercardsCatalogRead("1", ADMIN);
  assert.equal(plan.reject, false);
  assert.equal(plan.force, true);
  assert.equal(plan.noSync, false);
});

/* ------------------ Vérification du secret (serveur) ------------------ */

test("CRON_SECRET : Bearer valide accepté ; mauvais secret, absence d'en-tête et format sans « Bearer » refusés", () => {
  process.env.CRON_SECRET = SECRET;
  const url = "https://nokhba.net.ly/api/fazercards/catalog?refresh=1";
  assert.equal(hasCronSecret(new Request(url, { headers: { authorization: `Bearer ${SECRET}` } })), true);
  assert.equal(hasCronSecret(new Request(url, { headers: { authorization: "Bearer faux-secret" } })), false);
  assert.equal(hasCronSecret(new Request(url, { headers: { authorization: SECRET } })), false);
  assert.equal(hasCronSecret(new Request(url)), false);
});

test("CRON_SECRET : le paramètre ?key= n'est jamais accepté pour le rafraîchissement", () => {
  process.env.CRON_SECRET = SECRET;
  assert.equal(
    hasCronSecret(new Request(`https://nokhba.net.ly/api/fazercards/catalog?refresh=1&key=${SECRET}`)),
    false,
  );
});

test("CRON_SECRET absent : aucune voie serveur-à-serveur ouverte (échec fermé)", () => {
  delete process.env.CRON_SECRET;
  assert.equal(
    hasCronSecret(
      new Request("https://nokhba.net.ly/api/fazercards/catalog?refresh=1", {
        headers: { authorization: "Bearer " },
      }),
    ),
    false,
  );
  process.env.CRON_SECRET = SECRET;
});

/* ------------------------- Câblage de la route ------------------------- */

test("route : la garde précède toute synchro et répond 401 sans fuite de secret", () => {
  const route = code(read("src/app/api/fazercards/catalog/route.ts"));
  assert.match(route, /planFazercardsCatalogRead\(refreshParam/);
  assert.match(route, /hasCronSecret\(req\)/);
  assert.match(route, /isAdminAuthenticated\(\)/);
  assert.match(route, /if \(plan\.reject\)[\s\S]*?status: 401/);

  const rejectAt = route.indexOf("if (plan.reject)");
  const syncAt = route.indexOf("getFazercardsDigitalCatalog({");
  const configAt = route.indexOf("if (!fazercardsConfigured())");
  assert.ok(rejectAt > 0 && syncAt > rejectAt, "le refus doit intervenir avant tout appel de synchro");
  assert.ok(rejectAt < configAt, "le refus 401 doit précéder la réponse 503 « non configuré »");

  assert.match(route, /noSync: plan\.noSync/);
  assert.doesNotMatch(route, /process\.env\.CRON_SECRET/, "la route ne doit pas lire le secret elle-même");
  assert.doesNotMatch(route, /supplierCostUsd/, "le coût fournisseur reste interne");
});

test("route : la réponse 401 ne contient aucune valeur de secret", () => {
  const route = code(read("src/app/api/fazercards/catalog/route.ts"));
  const rejectBlock = route.slice(route.indexOf("if (plan.reject)"), route.indexOf("if (!fazercardsConfigured())"));
  assert.doesNotMatch(rejectBlock, /CRON_SECRET|FAZERCARDS_API_KEY|secret/i);
});

test("route : la lecture publique reste en cache HTTP et sans secret", () => {
  const route = read("src/app/api/fazercards/catalog/route.ts");
  assert.match(route, /Cache-Control": "public, max-age=60, stale-while-revalidate=300"/);
});

test("le module de décision ne dépend d'aucune API Next ni de l'environnement", () => {
  const source = code(read("src/lib/fazercards-refresh-auth.ts"));
  assert.doesNotMatch(source, /process\.env|from "next|@\/lib/);
});
