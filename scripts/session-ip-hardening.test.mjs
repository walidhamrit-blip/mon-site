/**
 * NEW-01 / NEW-02 (audit du 28/12/2026) — fonctions pures + câblage.
 *
 * NEW-01 : la déconnexion administrateur doit révoquer CETTE session
 * (empreinte SHA-256 du jeton persistée, jamais le jeton), sans invalider
 * les autres sessions ni changer le format v1 ni le TOTP.
 *
 * NEW-02 : l'IP des limiteurs ne doit jamais être le premier saut
 * `x-forwarded-for` (forgeable). NOKHBA n'est hébergé que sur Railway :
 * en production, seul `x-real-ip` — écrasé par l'edge public — est lu,
 * sans aucun repli sur un en-tête contrôlable par le client et sans
 * aucune compatibilité avec un ancien hébergeur. Hors production, seuls
 * les comportements nécessaires aux tests locaux sont conservés
 * (`x-real-ip` local, sinon dernier saut valide de `x-forwarded-for`).
 *
 * Aucune base réelle, aucun réseau : NEW-01 est démontré sur le cœur réel
 * de révocation avec un adaptateur mémoire (même interface que Drizzle).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, "utf8");

process.env.SESSION_SECRET = "secret-de-session-test-new01-0123456789";
delete process.env.ADMIN_PASSWORD;

const {
  createSessionToken,
  verifySessionToken,
  sessionTokenExpiresAt,
  sessionTokenFingerprint,
} = await import("../src/lib/session-token.ts");
const { checkRateLimit, clientIpFromHeaders, clientIpKeyFromHeaders } =
  await import("../src/lib/rate-limit.ts");
const {
  REVOKED_SESSION_KEY_PREFIX,
  isAdminSessionRevokedWithStore,
  revokeAdminSessionWithStore,
  revokeAdminSessionWithStoreResult,
} = await import("../src/lib/admin-session-revocation.ts");

/* ------------------------------------------------------------------ */
/* NEW-01 — empreinte et expiration des jetons de session              */
/* ------------------------------------------------------------------ */

test("NEW-01 : l'empreinte est déterministe, hexadécimale et liée au jeton", async () => {
  const a = await createSessionToken();
  const b = await createSessionToken();
  const [fa1, fa2, fb] = await Promise.all([
    sessionTokenFingerprint(a),
    sessionTokenFingerprint(a),
    sessionTokenFingerprint(b),
  ]);
  assert.equal(fa1, fa2, "même jeton → même empreinte");
  assert.match(fa1, /^[0-9a-f]{64}$/);
  assert.notEqual(fa1, a, "l'empreinte ne doit jamais être le jeton lui-même");
  assert.notEqual(fa1, fb, "deux sessions distinctes → deux empreintes");
});

test("NEW-01 : l'expiration lue dans le jeton borne la durée de révocation", async () => {
  const token = await createSessionToken();
  const exp = sessionTokenExpiresAt(token);
  assert.ok(Number.isFinite(exp));
  assert.ok(exp > Date.now(), "jeton frais non expiré");
  assert.ok(exp - Date.now() <= 7 * 24 * 60 * 60 * 1000 + 1000, "durée de vie 7 jours");
  assert.equal(sessionTokenExpiresAt("n-importe-quoi"), null);
  assert.equal(sessionTokenExpiresAt("v1.pas-un-nombre.x"), null);
  assert.equal(sessionTokenExpiresAt("v2.123.x"), null);
});

test("NEW-01 : un changement de secret invalide les anciens jetons (attaque)", async () => {
  const token = await createSessionToken();
  assert.equal(await verifySessionToken(token), true, "jeton légitime accepté");
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "secret-rotationne-test-987654321";
  try {
    assert.equal(await verifySessionToken(token), false, "ancien secret → jeton refusé");
  } finally {
    process.env.SESSION_SECRET = previous;
  }
  assert.equal(await verifySessionToken(token), true, "secret restauré → jeton de nouveau valide");
});

/* ------------------------------------------------------------------ */
/* NEW-01 — câblage : logout → révocation persistée, auth vérifie      */
/* ------------------------------------------------------------------ */

test("NEW-01 : le cœur ne persiste que l'empreinte d'un jeton valide", () => {
  const core = read("src/lib/admin-session-revocation.ts");
  assert.match(core, /export async function revokeAdminSessionWithStore/);
  assert.ok(
    core.indexOf("verifySessionToken(token)") < core.indexOf("store.put("),
    "aucune ligne avant vérification de la signature (anti-remplissage)",
  );
  assert.match(core, /sessionTokenFingerprint\(token\)/);
  assert.match(core, /admin:session-revoked:/);
  assert.match(core, /store\.put\(key, \{ v: 1, expiresAt \}\)/);
  assert.doesNotMatch(core, /put\(token/, "le jeton brut ne doit jamais être persisté");
  // Implémentation Drizzle : upsert dans settings existant + nettoyage des échues.
  const security = read("src/lib/admin-security.ts");
  const storeStart = security.indexOf("export function createDbAdminSessionRevocationStore");
  const storeEnd = security.indexOf("export async function isAdminSessionRevoked", storeStart);
  assert.ok(storeStart > -1 && storeEnd > storeStart);
  const storeBody = security.slice(storeStart, storeEnd);
  assert.match(storeBody, /insert\(settings\)/);
  assert.match(storeBody, /values\(\{ key, value, updatedAt: new Date\(\) \}\)/);
  assert.match(storeBody, /like\(settings\.key/);
});

test("NEW-01 : isAdminSessionRevoked couvre révocation globale ET individuelle", () => {
  const core = read("src/lib/admin-session-revocation.ts");
  const coreStart = core.indexOf("export async function isAdminSessionRevokedWithStore");
  const coreBody = core.slice(coreStart, core.indexOf("export async function revokeAdminSessionWithStore", coreStart));
  assert.match(coreBody, /globalRevokedAt/, "révocation globale toujours vérifiée");
  assert.match(coreBody, /hasRevokedRow/, "révocation individuelle vérifiée");
  assert.match(coreBody, /revokedSessionExpiry/, "expiration de la révocation contrôlée");
  // Échec fermé : une ligne illisible révoque, elle ne rouvre pas la session.
  assert.match(coreBody, /expiresAt === null \|\| expiresAt > now/);
  const security = read("src/lib/admin-security.ts");
  const storeStart = security.indexOf("export function createDbAdminSessionRevocationStore");
  const storeBody = security.slice(storeStart, security.indexOf("export async function isAdminSessionRevoked", storeStart));
  assert.match(storeBody, /adminSecurityState/, "lecture globale en base");
  assert.match(storeBody, /from\(settings\)/, "lecture individuelle en base");
  assert.match(security, /return isAdminSessionRevokedWithStore\(token, createDbAdminSessionRevocationStore\(\)\)/);
});

test("NEW-01 : logout révoque le jeton présenté avant d'effacer le cookie", () => {
  const actions = read("src/app/admin/actions.ts");
  const start = actions.indexOf("export async function logout()");
  assert.ok(start > -1, "action logout trouvée");
  const body = actions.slice(start, actions.indexOf("function cookieCandidatesForDelete", start));
  const readAt = body.indexOf("store.get(name)");
  const revokeAt = body.indexOf("revokeAdminSessionResult(token)");
  const deleteAt = body.indexOf("store.delete(name)");
  const failureRedirectAt = body.indexOf('redirect(revocationFailed ? "/admin/login?logout=revocation_failed" : "/admin/login")');
  assert.ok(readAt > -1 && revokeAt > readAt, "le jeton est lu puis révoqué");
  assert.ok(deleteAt > revokeAt, "cookie effacé après révocation");
  assert.ok(failureRedirectAt > deleteAt, "redirection en dernier");
  // Échec de persistance d'une session vivante : jamais présenté comme un
  // succès de révocation ; le booléen historique seul ne suffit pas, le
  // corps doit consommer le résultat détaillé et brancher l'avertissement.
  assert.match(body, /=== "persistence-failed"/, "l'échec d'écriture est distingué");
  assert.match(body, /logout=revocation_failed/, "la redirection d'échec est explicite");
  // Le garde d'authentification passe toujours par la vérification de révocation.
  const auth = read("src/lib/auth.ts");
  assert.match(auth, /isAdminSessionRevoked\(token\)/);
  // TOTP inchangé sur le parcours de connexion.
  assert.ok(actions.indexOf("consumeTotp(") < actions.indexOf("createSessionToken()"));
});

/* ------------------------------------------------------------------ */
/* NEW-01 — preuve réelle sur adaptateur mémoire (aucun Neon)          */
/* ------------------------------------------------------------------ */

/** Jeton forgé avec node:crypto (interopérable Web Crypto, expirations distinctes). */
const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function forgeSession(exp) {
  const payload = `v1.${exp}`;
  const sig = b64url(createHmac("sha256", process.env.SESSION_SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

/** Adaptateur mémoire rejouant exactement l'interface Drizzle de production. */
class MemoryRevocationStore {
  constructor() {
    this.rows = new Map();
    this.globalRevokedAt = null;
    this.failLoad = false;
    this.failPut = false;
    this.failCleanup = false;
  }
  async load(fingerprint) {
    if (this.failLoad) throw new Error("db down (test)");
    const key = `${REVOKED_SESSION_KEY_PREFIX}${fingerprint}`;
    return {
      globalRevokedAt: this.globalRevokedAt,
      hasRevokedRow: this.rows.has(key),
      revokedValue: this.rows.get(key),
    };
  }
  async put(key, value) {
    if (this.failPut) throw new Error("db down (test)");
    this.rows.set(key, value);
  }
  async deleteExpired(now) {
    if (this.failCleanup) throw new Error("cleanup down (test)");
    for (const [key, value] of this.rows) {
      if (typeof value?.expiresAt === "number" && value.expiresAt < now) this.rows.delete(key);
    }
  }
}

/** Décision d'authentification équivalente à `isAdminAuthenticated` (échec fermé). */
async function presentedSessionAccepted(token, store) {
  try {
    return (await verifySessionToken(token)) && !(await isAdminSessionRevokedWithStore(token, store));
  } catch {
    return false;
  }
}

test("NEW-01 : deux sessions, révocation de la première, rejeu refusé, seconde conservée", async () => {
  const now = Date.now();
  const first = forgeSession(now + 7 * 24 * 60 * 60 * 1000);
  const second = forgeSession(now + 7 * 24 * 60 * 60 * 1000 + 60_000);
  assert.notEqual(first, second);
  const store = new MemoryRevocationStore();

  assert.equal(await presentedSessionAccepted(first, store), true, "session 1 légitime avant révocation");
  assert.equal(await presentedSessionAccepted(second, store), true, "session 2 légitime avant révocation");

  assert.equal(await revokeAdminSessionWithStore(first, store), true, "révocation persistée");
  assert.equal(store.rows.size, 1, "une seule ligne de révocation");
  const [[key, value]] = [...store.rows.entries()];
  assert.match(key, /^admin:session-revoked:[0-9a-f]{64}$/);
  assert.ok(!key.includes(first) && !JSON.stringify(value).includes(first), "le jeton brut n'est pas stocké");
  assert.equal(value.expiresAt, sessionTokenExpiresAt(first), "borne = expiration du jeton révoqué");

  assert.equal(await presentedSessionAccepted(first, store), false, "rejeu de la session révoquée refusé");
  assert.equal(await presentedSessionAccepted(second, store), true, "seconde session toujours valide");

  // Idempotence : révoquer encore la même session ne crée aucune ligne en plus.
  assert.equal(await revokeAdminSessionWithStore(first, store), true);
  assert.equal(store.rows.size, 1);
});

test("NEW-01 : panne DB en lecture → aucun jeton accepté (échec fermé)", async () => {
  const token = forgeSession(Date.now() + 60_000);
  const store = new MemoryRevocationStore();
  assert.equal(await presentedSessionAccepted(token, store), true, "nominal avant panne");
  store.failLoad = true;
  await assert.rejects(isAdminSessionRevokedWithStore(token, store), /db down/);
  assert.equal(await presentedSessionAccepted(token, store), false, "pendant la panne, rien ne passe");
});

test("NEW-01 : échec de persistance au logout n'est jamais un faux succès", async () => {
  const token = forgeSession(Date.now() + 120_000);
  const store = new MemoryRevocationStore();
  store.failPut = true;
  assert.equal(
    await revokeAdminSessionWithStore(token, store),
    false,
    "écriture impossible → retour false, pas de révocation présentée comme réussie",
  );
  assert.equal(
    await revokeAdminSessionWithStoreResult(token, store),
    "persistence-failed",
    "session vivante non révoquée → échec signalé à l'appelant",
  );
  assert.equal(store.rows.size, 0, "aucune ligne écrite");
  store.failPut = false;
  assert.equal(await presentedSessionAccepted(token, store), true, "non révoquée tant que rien n'est persisté");
  assert.equal(await revokeAdminSessionWithStoreResult(token, store), "revoked", "révocation possible une fois la base revenue");
  assert.equal(await presentedSessionAccepted(token, store), false);
});

test("NEW-01 : ligne de révocation illisible → révoquée ; ligne échue → ignorée", async () => {
  const token = forgeSession(Date.now() + 180_000);
  const store = new MemoryRevocationStore();
  assert.equal(await revokeAdminSessionWithStore(token, store), true);
  const key = [...store.rows.keys()][0];

  store.rows.set(key, "valeur-illisible");
  assert.equal(await isAdminSessionRevokedWithStore(token, store), true, "illisible = échec fermé");

  store.rows.set(key, { expiresAt: "pas-un-nombre" });
  assert.equal(await isAdminSessionRevokedWithStore(token, store), true, "expiration illisible = échec fermé");

  store.rows.set(key, { v: 1, expiresAt: Date.now() - 1 });
  assert.equal(await isAdminSessionRevokedWithStore(token, store), false, "révocation échue ignorée");

  // Un jeton invalide ne crée aucune ligne (anti-remplissage du store).
  const before = store.rows.size;
  assert.equal(await revokeAdminSessionWithStore("v1.9999999999999.fauxjeton", store), false);
  assert.equal(store.rows.size, before);
});

test("NEW-01 : jeton invalide ou expiré → not-a-live-session, sans écriture", async () => {
  const store = new MemoryRevocationStore();
  assert.equal(await revokeAdminSessionWithStoreResult("v1.9999999999999.fauxjeton", store), "not-a-live-session");
  assert.equal(store.rows.size, 0, "aucun remplissage par des chaînes forgées");
  assert.equal(
    await revokeAdminSessionWithStoreResult(forgeSession(Date.now() - 60_000), store),
    "not-a-live-session",
    "un jeton déjà expiré n'a rien à révoquer",
  );
  assert.equal(store.rows.size, 0);
});

test("NEW-01 : la page de connexion n'affiche l'avertissement que sur échec explicite", () => {
  const page = read("src/app/admin/login/page.tsx");
  assert.match(page, /searchParams: Promise<\{ logout\?: string \}>/, "paramètre de retour lu");
  assert.match(page, /logout === "revocation_failed"/, "seule la valeur d'échec explicite avertit");
  assert.match(page, /role="alert"/, "avertissement visible");
  assert.match(page, /révocation de la session précédente n'a pas pu être confirmée/, "déconnexion locale ≠ révocation serveur");
  assert.doesNotMatch(page, /revocation_failed.*redirect\("\/admin\"\)/, "l'avertissement ne force jamais une session");
  // L'action logout cible exactement la même valeur sur échec, et le
  // parcours normal (révocation réussie ou jeton déjà mort) ne la pose pas.
  const actions = read("src/app/admin/actions.ts");
  assert.match(actions, /redirect\(revocationFailed \? "\/admin\/login\?logout=revocation_failed" : "\/admin\/login"\)/);
});

test("NEW-01 : preuve PostgreSQL réel câblée en CI, jamais contre la production", () => {
  const workflow = read(".github/workflows/new01-postgres.yml");
  assert.match(workflow, /image: postgres:16/, "service PostgreSQL éphémère comme sauvegardes.yml");
  assert.match(
    workflow,
    /DATABASE_URL: postgresql:\/\/postgres:postgres@localhost:5432\/test/,
    "URL de test locale uniquement",
  );
  assert.match(workflow, /node scripts\/new01-postgres-integration\.mjs/);
  const script = read("scripts/new01-postgres-integration.mjs");
  // Le véritable adaptateur Drizzle est compilé et exécuté, pas simulé.
  assert.match(script, /createDbAdminSessionRevocationStore/);
  assert.match(script, /revokeAdminSessionResult/);
  assert.match(script, /isAdminSessionRevoked/);
  // Garde-fous : hôte local et base de test obligatoires.
  assert.match(script, /hôte non-local/);
  assert.match(script, /test", "new01_test"/);
  // Harnais non destructif : aucune destruction de tables, attestation
  // d'isolation exigée et base vierge vérifiée en lecture seule avant DDL.
  assert.doesNotMatch(script, /DROP\s+TABLE/i, "aucune table préexistante n'est jamais détruite");
  assert.match(script, /NEW01_EPHEMERAL_OK/);
  assert.match(script, /base non vierge/);
  assert.match(workflow, /NEW01_EPHEMERAL_OK: "1"/);
  // Panne d'écriture réelle par trigger de test, retiré en finally.
  assert.match(script, /new01_fail_revocation_write/);
  assert.match(script, /"persistence-failed"/);
  // La fonction de test ne remplace jamais une fonction préexistante :
  // collision vérifiée avant création, création suivie par drapeaux, et
  // suppression limitée aux objets créés par l'exécution.
  assert.doesNotMatch(script, /CREATE OR REPLACE FUNCTION/i, "aucun remplacement de fonction préexistante");
  assert.match(script, /pg_proc/);
  assert.match(script, /collision : fonction préexistante détectée/);
  assert.match(script, /functionCreated/);
  assert.match(script, /triggerCreated/);
  assert.match(script, /fonction préexistante intacte/);
  // Chronologie globale sans date future artificielle.
  assert.match(script, /now - 90_000/);
  assert.doesNotMatch(script, /now \+ 300_000/);
  // Seuls les modules périphériques sans rapport avec l'adaptateur sont
  // stubés ; @/db (Drizzle réel) ne l'est jamais.
  assert.match(script, /\^@\\\/lib\\\/telegram\$/);
  assert.doesNotMatch(script, /onResolve\(\{ filter: \/\^@\\\/db\$/, "l'adaptateur Drizzle réel n'est jamais stubé");
});

/* ------------------------------------------------------------------ */
/* NEW-02 — extraction d'IP : Railway d'abord, jamais le 1er saut      */
/* ------------------------------------------------------------------ */

const headersOf = (obj) => new Headers(obj);

const ENV_KEYS = [
  "RAILWAY_ENVIRONMENT", "RAILWAY_SERVICE_ID", "RAILWAY_SERVICE_NAME", "RAILWAY_PUBLIC_DOMAIN",
  "NODE_ENV",
];
/** Exécute `fn` dans un environnement explicite (sync), puis restaure l'original. */
function withEnv(overrides, fn) {
  const saved = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const key of ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}
const onRailway = (fn) => withEnv({ RAILWAY_ENVIRONMENT: "production", NODE_ENV: "production" }, fn);
const onGenericDev = (fn) => withEnv({ NODE_ENV: "development" }, fn);

test("NEW-02 : sur Railway, x-real-ip (écrasé par l'edge) prime sur tout le reste", () => {
  onRailway(() => {
    const headers = headersOf({
      "x-real-ip": "5.6.7.8",
      "x-forwarded-for": "1.2.3.4",
      "cf-connecting-ip": "9.9.9.9",
    });
    assert.equal(clientIpFromHeaders(headers), "5.6.7.8");
    assert.equal(clientIpKeyFromHeaders(headers), "5.6.7.8");
  });
});

test("NEW-02 : attaque Railway — en-tête historique falsifié ignoré", () => {
  onRailway(() => {
    // Un en-tête portant le nom de l'ancien hébergeur ne doit jamais être
    // lu : NOKHBA n'y est plus hébergé et rien ne prouve qu'il y soit écrasé.
    const headers = headersOf({
      "x-vercel-forwarded-for": "1.2.3.4",
      "x-real-ip": "5.6.7.8",
      "x-forwarded-for": "9.9.9.9",
      "cf-connecting-ip": "8.8.8.8",
    });
    assert.equal(clientIpFromHeaders(headers), "5.6.7.8");
  });
});

test("NEW-02 : sur Railway, x-real-ip absent → aucun repli sur un en-tête forgeable", () => {
  onRailway(() => {
    const forgedOnly = headersOf({
      "x-vercel-forwarded-for": "1.2.3.4",
      "x-forwarded-for": "9.9.9.9",
      "cf-connecting-ip": "8.8.8.8",
    });
    assert.equal(clientIpFromHeaders(forgedOnly), null);
    assert.equal(clientIpKeyFromHeaders(forgedOnly), null);
    assert.equal(clientIpFromHeaders(headersOf({ "x-real-ip": "pas-une-ip" })), null);
  });
});

test("NEW-02 : cf-connecting-ip forgé ne prime jamais sur x-real-ip", () => {
  // L'edge Railway laisse passer CF-Connecting-IP tel quel mais pose
  // x-real-ip depuis la connexion réelle : lire cf en premier rouvrirait
  // la falsification directe vers le domaine Railway.
  onRailway(() => {
    const headers = headersOf({ "x-real-ip": "5.6.7.8", "cf-connecting-ip": "1.2.3.4" });
    assert.equal(clientIpFromHeaders(headers), "5.6.7.8");
  });
});

test("NEW-02 : hors production, sans x-real-ip le dernier saut valide de x-forwarded-for compte", () => {
  onGenericDev(() => {
    // Attaque : premier saut forgé par le client, IP réelle ajoutée par le proxy.
    assert.equal(
      clientIpFromHeaders(headersOf({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" })),
      "5.6.7.8",
    );
    // Cas légitime habituel à un seul saut : inchangé.
    assert.equal(clientIpFromHeaders(headersOf({ "x-forwarded-for": "5.6.7.8" })), "5.6.7.8");
    // Saut final illisible : on retombe sur le dernier saut VALIDE.
    assert.equal(
      clientIpFromHeaders(headersOf({ "x-forwarded-for": "5.6.7.8, pas-une-ip" })),
      "5.6.7.8",
    );
    // Tout est illisible : aucune IP (le limiteur bascule sur « unknown »).
    assert.equal(clientIpFromHeaders(headersOf({ "x-forwarded-for": "pas-une-ip, non-plus" })), null);
    assert.equal(clientIpFromHeaders(headersOf({})), null);
    // Hors production, seuls les comportements locaux nécessaires subsistent :
    // pas de repli sur cf-connecting-ip.
    assert.equal(clientIpFromHeaders(headersOf({ "cf-connecting-ip": "1.2.3.4" })), null);
  });
});

test("NEW-02 : production non identifiée → x-real-ip seul, aucun repli forgeable", () => {
  withEnv({ NODE_ENV: "production" }, () => {
    assert.equal(
      clientIpFromHeaders(headersOf({ "x-real-ip": "5.6.7.8", "x-forwarded-for": "1.2.3.4" })),
      "5.6.7.8",
    );
    assert.equal(clientIpFromHeaders(headersOf({ "x-forwarded-for": "1.2.3.4" })), null);
    assert.equal(clientIpFromHeaders(headersOf({ "x-vercel-forwarded-for": "1.2.3.4" })), null);
    assert.equal(clientIpFromHeaders(headersOf({ "cf-connecting-ip": "1.2.3.4" })), null);
  });
});

test("NEW-02 : aucune branche ni lecture de l'ancien hébergeur dans l'extraction", () => {
  const rateLimit = read("src/lib/rate-limit.ts");
  assert.doesNotMatch(rateLimit, /isVercelRuntime|x-vercel-forwarded-for|VERCEL_ENV|process\.env\.VERCEL\b/);
  const paygate = read("src/app/api/payments/paygate/go/route.ts");
  assert.doesNotMatch(paygate, /x-vercel-ip-country/);
  assert.match(paygate, /cf-ipcountry/, "seule la source géographique actuelle subsiste");
});

test("NEW-02 : IPv6 — extraction complète, clé normalisée en /64 comme avant", () => {
  const headers = headersOf({ "x-real-ip": "2001:db8:abcd:1234:5678::1" });
  assert.equal(clientIpFromHeaders(headers), "2001:db8:abcd:1234:5678::1");
  assert.equal(clientIpKeyFromHeaders(headers), "2001:db8:abcd:1234");
});

test("NEW-02 : tourner le premier saut forgé ne contourne plus le limiteur", () => {
  onGenericDev(() => {
    const limit = { windowMs: 60_000, max: 2, prefix: "test-new02-attack" };
    const attempts = ["1.1.1.1", "2.2.2.2", "3.3.3.3"].map((spoofed) =>
      checkRateLimit(
        limit,
        new Request("https://internal/", {
          headers: { "x-forwarded-for": `${spoofed}, 5.6.7.8` },
        }),
      ).allow,
    );
    assert.deepEqual(attempts, [true, true, false], "la limite suit l'IP réelle, pas le saut forgé");
  });
});

test("NEW-02 : sur Railway, tourner tous les en-têtes forgés ne contourne pas le limiteur", () => {
  onRailway(() => {
    const limit = { windowMs: 60_000, max: 2, prefix: "test-new02-railway-attack" };
    const attempts = ["1.1.1.1", "2.2.2.2", "3.3.3.3"].map((spoofed) =>
      checkRateLimit(
        limit,
        new Request("https://internal/", {
          headers: {
            "x-real-ip": "5.6.7.8",
            "x-vercel-forwarded-for": spoofed,
            "x-forwarded-for": spoofed,
            "cf-connecting-ip": spoofed,
          },
        }),
      ).allow,
    );
    assert.deepEqual(attempts, [true, true, false], "la limite suit x-real-ip, jamais les en-têtes forgés");
  });
});

test("NEW-02 : des clients légitimes distincts gardent des quotas séparés", () => {
  onGenericDev(() => {
    const limit = { windowMs: 60_000, max: 1, prefix: "test-new02-legit" };
    const from = (ip) =>
      checkRateLimit(limit, new Request("https://internal/", { headers: { "x-real-ip": ip } })).allow;
    assert.equal(from("5.6.7.8"), true);
    assert.equal(from("9.9.9.9"), true, "autre client, autre quota");
    assert.equal(from("5.6.7.8"), false, "premier client épuisé");
  });
});

test("NEW-02 : PayGate transmet l'IP robuste, jamais le x-forwarded-for brut", () => {
  const route = read("src/app/api/payments/paygate/go/route.ts");
  assert.match(route, /clientIpFromHeaders\(req\.headers\)/);
  assert.doesNotMatch(route, /headers\.get\("x-forwarded-for"\)/);
  assert.doesNotMatch(route, /headers\.get\("x-real-ip"\)/);
  assert.doesNotMatch(route, /x-vercel-ip-country/);
  assert.match(route, /headers\.get\("cf-ipcountry"\)/);
});
