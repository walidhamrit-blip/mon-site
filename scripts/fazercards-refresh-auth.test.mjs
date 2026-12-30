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

const { planFazercardsCatalogRead, isRefreshRequested } = await import(
  "../src/lib/fazercards-refresh-auth.ts"
);
const { hasCronSecret } = await import("../src/lib/server-secret.ts");

const SECRET = "secret-de-test-32-caracteres-minimum";

/* ------------------------- Lecture publique ------------------------- */

test("seul refresh=1 demande une synchro (valeurs strictes)", () => {
  assert.equal(isRefreshRequested("1"), true);
  for (const value of [null, "", "0", "true", "yes", "01", " 1"]) {
    assert.equal(isRefreshRequested(value), false, `refresh=${JSON.stringify(value)}`);
  }
});

test("lecture publique (sans refresh=1) : accessible sans authentification, sans synchro", () => {
  const plan = planFazercardsCatalogRead(false, false);
  assert.equal(plan.reject, false);
  assert.equal(plan.force, false);
  assert.equal(plan.noSync, true);
});

test("lecture publique avec un appelant autorisé : toujours sans synchro", () => {
  const plan = planFazercardsCatalogRead(false, true);
  assert.equal(plan.reject, false);
  assert.equal(plan.force, false, "sans refresh=1, même un appelant autorisé ne synchronise pas");
  assert.equal(plan.noSync, true);
});

/* --------------------------- Accès refusé --------------------------- */

test("refresh=1 sans autorisation : 401 (reject), aucune synchro", () => {
  const plan = planFazercardsCatalogRead(true, false);
  assert.equal(plan.reject, true);
  assert.equal(plan.force, false);
  assert.equal(plan.noSync, true);
});

/* --------------------------- Accès autorisé --------------------------- */

test("refresh=1 avec autorisation valide (CRON_SECRET ou admin) : synchro forcée", () => {
  const plan = planFazercardsCatalogRead(true, true);
  assert.equal(plan.reject, false);
  assert.equal(plan.force, true);
  assert.equal(plan.noSync, false);
});

test("invariant : une synchro n'est JAMAIS demandée sans demande ET autorisation", () => {
  for (const refreshRequested of [false, true]) {
    for (const authorized of [false, true]) {
      const plan = planFazercardsCatalogRead(refreshRequested, authorized);
      assert.equal(plan.force, refreshRequested && authorized, `force (${refreshRequested}, ${authorized})`);
      assert.equal(plan.noSync, !plan.force, `noSync (${refreshRequested}, ${authorized})`);
      assert.equal(plan.reject, refreshRequested && !authorized, `reject (${refreshRequested}, ${authorized})`);
      if (plan.force) assert.equal(authorized, true, "force exige une autorisation");
    }
  }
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

test("route : l'autorisation est calculée sans dépendre de refresh (pas de contrôle conditionné par l'entrée)", () => {
  const route = code(read("src/app/api/fazercards/catalog/route.ts"));
  assert.match(route, /const authorized = hasCronSecret\(req\) \|\| \(await isAdminAuthenticated\(\)\);/);
  // La ligne d'autorisation ne lit jamais le paramètre utilisateur.
  const authLine = route.split("\n").find((line) => line.includes("const authorized ="));
  assert.doesNotMatch(authLine, /refresh/i);
  assert.equal((route.match(/isAdminAuthenticated\(\)/g) ?? []).length, 1, "une seule vérification admin");
  assert.match(route, /planFazercardsCatalogRead\(\s*isRefreshRequested\(/);
});

test("route : le refus précède toute synchro et toute réponse « non configuré »", () => {
  const route = code(read("src/app/api/fazercards/catalog/route.ts"));
  const rejectAt = route.indexOf("if (plan.reject)");
  const configAt = route.indexOf("if (!fazercardsConfigured())");
  const syncAt = route.indexOf("getFazercardsDigitalCatalog({");
  assert.ok(rejectAt > 0, "garde présente");
  assert.ok(rejectAt < configAt, "401 avant 503");
  assert.ok(configAt < syncAt, "aucune synchro avant la vérification");
  assert.match(route, /status: 401/);
});

test("route : la synchro n'est pilotée que par plan.force, et la lecture par plan.noSync", () => {
  const route = code(read("src/app/api/fazercards/catalog/route.ts"));
  assert.match(route, /const force = plan\.force;/);
  assert.match(route, /force,\s*\n\s*noSync: plan\.noSync/);
  assert.doesNotMatch(route, /url\.searchParams\.get\("refresh"\) === "1"/, "plus de comparaison directe au paramètre");
  assert.doesNotMatch(route, /process\.env\.CRON_SECRET/, "la route ne lit pas le secret elle-même");
  assert.doesNotMatch(route, /supplierCostUsd/, "le coût fournisseur reste interne");
});

test("route : la réponse 401 ne contient aucune valeur de secret", () => {
  const route = code(read("src/app/api/fazercards/catalog/route.ts"));
  const rejectBlock = route.slice(route.indexOf("if (plan.reject)"), route.indexOf("if (!fazercardsConfigured())"));
  assert.doesNotMatch(rejectBlock, /CRON_SECRET|FAZERCARDS_API_KEY|secret/i);
});

test("route : la lecture publique reste en cache HTTP", () => {
  const route = read("src/app/api/fazercards/catalog/route.ts");
  assert.match(route, /Cache-Control": "public, max-age=60, stale-while-revalidate=300"/);
});

test("le module de décision ne dépend d'aucune API Next ni de l'environnement", () => {
  const source = code(read("src/lib/fazercards-refresh-auth.ts"));
  assert.doesNotMatch(source, /process\.env|from "next|@\/lib/);
});
