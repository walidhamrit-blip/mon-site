#!/usr/bin/env node
/**
 * Rafraîchissement manuel du catalogue FazerCards : protection CSRF.
 *
 * - GET : lecture publique, jamais de synchronisation (même avec ?refresh=1).
 * - POST : synchronisation, uniquement sur preuve valide :
 *     • `Authorization: Bearer <CRON_SECRET>`, ou
 *     • session administrateur ET origine du même site (enforceSameOrigin).
 *
 * Exécution : node --test scripts/fazercards-refresh-auth.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, "utf8");
// Retire commentaires et chaînes simples pour ne tester que le code exécutable.
const code = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const { decideCatalogRefresh } = await import("../src/lib/fazercards-refresh-auth.ts");
const { hasCronSecret } = await import("../src/lib/server-secret.ts");

const SECRET = "secret-de-test-32-caracteres-minimum";
const ROUTE = "src/app/api/fazercards/catalog/route.ts";

/* ---------------------- Décision (table complète) ---------------------- */

test("POST avec session admin et origine du même site : autorisé", () => {
  const d = decideCatalogRefresh({ cronSecret: false, adminSession: true, sameOrigin: true, foreignOrigin: false });
  assert.deepEqual(d, { allowed: true, via: "admin-session" });
});

test("POST avec session admin mais origine étrangère : 403 csrf_rejected", () => {
  const d = decideCatalogRefresh({ cronSecret: false, adminSession: true, sameOrigin: false, foreignOrigin: false });
  assert.equal(d.allowed, false);
  assert.equal(d.status, 403);
  assert.equal(d.error, "csrf_rejected");
});

test("POST avec session admin sans aucune preuve d'origine (ni Origin ni Referer) : 403", () => {
  // enforceSameOrigin renvoie false sans Origin/Referer : même traitement qu'une origine étrangère.
  const d = decideCatalogRefresh({ cronSecret: false, adminSession: true, sameOrigin: false, foreignOrigin: false });
  assert.equal(d.status, 403);
});

test("POST avec Bearer CRON_SECRET valide : autorisé, sans exiger d'origine", () => {
  const d = decideCatalogRefresh({ cronSecret: true, adminSession: false, sameOrigin: false, foreignOrigin: false });
  assert.deepEqual(d, { allowed: true, via: "cron-secret" });
});

test("mauvais secret ou session invalide, sans autre preuve : 401", () => {
  const badSecret = decideCatalogRefresh({ cronSecret: false, adminSession: false, sameOrigin: true, foreignOrigin: false });
  assert.equal(badSecret.allowed, false);
  assert.equal(badSecret.status, 401);
  assert.equal(badSecret.error, "unauthorized");

  const badSession = decideCatalogRefresh({ cronSecret: false, adminSession: false, sameOrigin: false, foreignOrigin: false });
  assert.equal(badSession.status, 401);
});

test("invariant exhaustif : synchro ⇔ CRON_SECRET valide OU (session admin ET même origine)", () => {
  for (const cronSecret of [false, true]) {
    for (const adminSession of [false, true]) {
      for (const sameOrigin of [false, true]) {
        for (const foreignOrigin of [false, true]) {
          const d = decideCatalogRefresh({ cronSecret, adminSession, sameOrigin, foreignOrigin });
          const expected = !foreignOrigin && (cronSecret || (adminSession && sameOrigin));
          assert.equal(
            d.allowed,
            expected,
            `cron=${cronSecret} admin=${adminSession} sameOrigin=${sameOrigin} foreign=${foreignOrigin}`,
          );
          if (!d.allowed) assert.ok([401, 403].includes(d.status));
        }
      }
    }
  }
});

test("POST Bearer CRON_SECRET valide MAIS origine étrangère : 403 (refus prioritaire)", () => {
  const d = decideCatalogRefresh({ cronSecret: true, adminSession: false, sameOrigin: false, foreignOrigin: true });
  assert.equal(d.allowed, false);
  assert.equal(d.status, 403);
  assert.equal(d.error, "csrf_rejected");
});

test("POST session admin + origine étrangère : 403 csrf_rejected", () => {
  const d = decideCatalogRefresh({ cronSecret: false, adminSession: true, sameOrigin: false, foreignOrigin: true });
  assert.equal(d.status, 403);
  assert.equal(d.error, "csrf_rejected");
});

test("POST Bearer valide sans en-tête d'origine (serveur à serveur) : autorisé", () => {
  const d = decideCatalogRefresh({ cronSecret: true, adminSession: false, sameOrigin: false, foreignOrigin: false });
  assert.equal(d.allowed, true);
});

/* ------------------------- Secret Bearer (serveur) ------------------------- */

test("CRON_SECRET : Bearer valide accepté ; mauvais secret et format sans « Bearer » refusés", () => {
  process.env.CRON_SECRET = SECRET;
  const url = "https://nokhba.net.ly/api/fazercards/catalog";
  assert.equal(hasCronSecret(new Request(url, { method: "POST", headers: { authorization: `Bearer ${SECRET}` } })), true);
  assert.equal(hasCronSecret(new Request(url, { method: "POST", headers: { authorization: "Bearer faux-secret" } })), false);
  assert.equal(hasCronSecret(new Request(url, { method: "POST", headers: { authorization: SECRET } })), false);
  assert.equal(hasCronSecret(new Request(url, { method: "POST" })), false);
});

test("CRON_SECRET : le paramètre ?key= n'est jamais accepté", () => {
  process.env.CRON_SECRET = SECRET;
  assert.equal(
    hasCronSecret(new Request(`https://nokhba.net.ly/api/fazercards/catalog?key=${SECRET}`, { method: "POST" })),
    false,
  );
});

test("CRON_SECRET absent : échec fermé", () => {
  delete process.env.CRON_SECRET;
  assert.equal(
    hasCronSecret(
      new Request("https://nokhba.net.ly/api/fazercards/catalog", {
        method: "POST",
        headers: { authorization: "Bearer " },
      }),
    ),
    false,
  );
  process.env.CRON_SECRET = SECRET;
});

/* ------------------------------ GET : lecture ------------------------------ */

test("GET : lecture publique stricte (readOnly), jamais de synchronisation, y compris avec refresh=1", () => {
  const route = code(read(ROUTE));
  const get = route.slice(route.indexOf("export async function GET("), route.indexOf("export async function POST("));
  assert.ok(get.length > 0, "GET présent");
  // Le GET ne reçoit aucun paramètre : il ne peut pas lire `refresh`.
  assert.match(get, /export async function GET\(\)/);
  assert.match(get, /getFazercardsDigitalCatalog\(\{ readOnly: true \}\)/);
  assert.doesNotMatch(get, /noSync/, "le GET n'utilise plus le mode noSync (qui planifiait after() et rattrapait)");
  assert.doesNotMatch(get, /force/, "le GET ne demande jamais de synchro forcée");
  assert.doesNotMatch(get, /decideCatalogRefresh|isAdminAuthenticated|hasCronSecret/, "le GET n'exige pas d'autorisation");
});

test("GET : cache HTTP public inchangé", () => {
  assert.match(read(ROUTE), /PUBLIC_CACHE = "public, max-age=60, stale-while-revalidate=300"/);
});

/* ----------------------------- POST : synchro ----------------------------- */

test("POST : seul point d'entrée qui synchronise, après décision d'autorisation", () => {
  const route = code(read(ROUTE));
  const post = route.slice(route.indexOf("export async function POST("));
  assert.match(post, /decideCatalogRefresh\(\{/);
  assert.match(post, /cronSecret: hasCronSecret\(req\)/);
  assert.match(post, /adminSession: await isAdminAuthenticated\(\)/);
  assert.match(post, /sameOrigin: enforceSameOrigin\(req\)/);

  const decideAt = post.indexOf("if (!decision.allowed)");
  const syncAt = post.indexOf("getFazercardsDigitalCatalog({");
  assert.ok(decideAt > 0 && syncAt > decideAt, "aucune synchro avant la décision");
  assert.match(post, /force: true/);
  assert.match(post, /noSync: false/);
});

test("POST : refus renvoyé avec le statut de la décision (401 ou 403), sans secret", () => {
  const route = code(read(ROUTE));
  assert.match(route, /status: decision\.status/);
  const post = route.slice(route.indexOf("export async function POST("));
  const refusal = post.slice(post.indexOf("if (!decision.allowed)"), post.indexOf("if (!fazercardsConfigured())"));
  assert.doesNotMatch(refusal, /CRON_SECRET|FAZERCARDS_API_KEY|secret/i);
  assert.match(post, /"Cache-Control": "no-store"/);
});

test("route : aucune synchro n'est possible hors POST (une seule occurrence de force: true)", () => {
  const route = code(read(ROUTE));
  assert.equal((route.match(/force: true/g) ?? []).length, 1);
  assert.equal((route.match(/getFazercardsDigitalCatalog\(/g) ?? []).length, 2, "GET (readOnly) et POST uniquement");
});

test("route : le secret et les variables sensibles ne sont jamais lus ni renvoyés par la route", () => {
  const route = code(read(ROUTE));
  assert.doesNotMatch(route, /process\.env\.CRON_SECRET/);
  assert.doesNotMatch(route, /process\.env\.FAZERCARDS_API_KEY/);
  assert.doesNotMatch(route, /supplierCostUsd/, "le coût fournisseur reste interne");
});

test("route : importe la protection CSRF existante (enforceSameOrigin, hasForeignOrigin)", () => {
  assert.match(read(ROUTE), /import \{ enforceSameOrigin, hasForeignOrigin \} from "@\/lib\/csrf";/);
  assert.match(read(ROUTE), /foreignOrigin: hasForeignOrigin\(req\)/);
});

/* ------------------------------ Interface admin ------------------------------ */

test("interface admin : le rafraîchissement est un POST vers /api/fazercards/catalog", () => {
  const button = code(read("src/app/admin/(panel)/digital/fazercards-refresh-button.tsx"));
  assert.match(button, /fetch\("\/api\/fazercards\/catalog", \{\s*method: "POST"/);
  assert.match(button, /credentials: "same-origin"/);
  assert.doesNotMatch(button, /process\.env|CRON_SECRET|FAZERCARDS_API_KEY/);
});

test("interface admin : le panneau affiche le bouton et ne cite plus l'URL GET", () => {
  const panel = read("src/app/admin/(panel)/digital/fazercards-catalog-panel.tsx");
  assert.match(panel, /<FazercardsRefreshButton \/>/);
  assert.doesNotMatch(panel, /refresh=1/);
});

test("aucune référence restante à un rafraîchissement par GET dans le code", () => {
  for (const file of [
    "src/app/api/health/route.ts",
    "src/lib/fazercards-catalog.ts",
    "src/lib/digital-store.ts",
  ]) {
    assert.doesNotMatch(read(file), /refresh=1/, file);
  }
});

/* ------------------------------ Module pur ------------------------------ */

test("le module de décision ne dépend ni de l'environnement ni de Next", () => {
  const source = code(read("src/lib/fazercards-refresh-auth.ts"));
  assert.doesNotMatch(source, /process\.env|from "next|@\/lib/);
});

/* ------------------- hasForeignOrigin : comportement réel ------------------- */

const { build } = await import("esbuild");
const { mkdtempSync, rmSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const { createRequire } = await import("node:module");
const csrfTemp = mkdtempSync(join(tmpdir(), "fzr-csrf-"));
await build({
  entryPoints: [`${root}src/lib/csrf.ts`],
  outfile: join(csrfTemp, "csrf.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  logLevel: "silent",
  absWorkingDir: root,
});
// Module chargé en mémoire tout de suite, puis le dossier temporaire supprimé.
const { hasForeignOrigin, enforceSameOrigin } = createRequire(import.meta.url)(join(csrfTemp, "csrf.cjs"));
rmSync(csrfTemp, { recursive: true, force: true });
const siteReq = (headers = {}) =>
  new Request("https://nokhba.net.ly/api/fazercards/catalog", {
    method: "POST",
    headers: { host: "nokhba.net.ly", ...headers },
  });

test("hasForeignOrigin : origine du site = pas étrangère ; autre site = étrangère", () => {
  assert.equal(hasForeignOrigin(siteReq({ origin: "https://nokhba.net.ly" })), false);
  assert.equal(hasForeignOrigin(siteReq({ origin: "https://attaquant.exemple" })), true);
  assert.equal(hasForeignOrigin(siteReq({ origin: "null" })), true, "origine opaque = étrangère");
});

test("hasForeignOrigin : sans en-tête d'origine, rien d'étranger (la preuve manque, voir enforceSameOrigin)", () => {
  assert.equal(hasForeignOrigin(siteReq()), false);
  assert.equal(enforceSameOrigin(siteReq()), false);
});

test("hasForeignOrigin : Referer étranger seul = étranger", () => {
  assert.equal(hasForeignOrigin(siteReq({ referer: "https://attaquant.exemple/page" })), true);
  assert.equal(hasForeignOrigin(siteReq({ referer: "https://nokhba.net.ly/admin" })), false);
});
