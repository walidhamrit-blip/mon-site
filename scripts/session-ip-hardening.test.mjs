/**
 * NEW-01 / NEW-02 (audit du 28/12/2026) — fonctions pures + câblage.
 *
 * NEW-01 : la déconnexion administrateur doit révoquer CETTE session
 * (empreinte SHA-256 du jeton persistée, jamais le jeton), sans invalider
 * les autres sessions ni changer le format v1 ni le TOTP.
 *
 * NEW-02 : l'IP des limiteurs ne doit jamais être le premier saut
 * `x-forwarded-for` (forgeable). Sur Railway, l'edge public écrase
 * `x-real-ip` avec l'IP distante observée : elle prime. Ailleurs, c'est le
 * dernier saut valide de la chaîne qui compte.
 *
 * Aucune base, aucun réseau : la persistance DB est couverte par
 * assertions de câblage (même patron que les autres suites du dépôt).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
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

test("NEW-01 : revokeAdminSession ne persiste que l'empreinte d'un jeton valide", () => {
  const security = read("src/lib/admin-security.ts");
  assert.match(security, /export async function revokeAdminSession\(token: string\): Promise<boolean>/);
  assert.ok(
    security.indexOf("verifySessionToken(token)") < security.indexOf("insert(settings)"),
    "aucune ligne avant vérification de la signature (anti-remplissage)",
  );
  assert.match(security, /sessionTokenFingerprint\(token\)/);
  assert.match(security, /admin:session-revoked:/);
  assert.match(security, /value: \{ v: 1, expiresAt \}/);
  assert.doesNotMatch(security, /values\(\{ key: token/, "le jeton brut ne doit jamais être stocké");
  assert.doesNotMatch(security, /values\(\{[^}]*token[,}]/, "aucune valeur ne doit porter le jeton brut");
  // Nettoyage opportuniste des lignes échues, jamais sur le chemin de lecture.
  assert.match(security, /like\(settings\.key/);
  assert.match(security, /expiresAt/);
});

test("NEW-01 : isAdminSessionRevoked couvre révocation globale ET individuelle", () => {
  const security = read("src/lib/admin-security.ts");
  const start = security.indexOf("export async function isAdminSessionRevoked");
  const end = security.indexOf("export async function revokeAdminSession");
  assert.ok(start > -1 && end > start);
  const body = security.slice(start, end);
  assert.match(body, /adminSecurityState/, "révocation globale toujours vérifiée");
  assert.match(body, /from\(settings\)/, "révocation individuelle vérifiée");
  assert.match(body, /revokedSessionExpiry/, "expiration de la révocation contrôlée");
  // Échec fermé : une ligne illisible révoque, elle ne rouvre pas la session.
  assert.match(body, /expiresAt === null \|\| expiresAt > Date\.now\(\)/);
});

test("NEW-01 : logout révoque le jeton présenté avant d'effacer le cookie", () => {
  const actions = read("src/app/admin/actions.ts");
  const start = actions.indexOf("export async function logout()");
  assert.ok(start > -1, "action logout trouvée");
  const body = actions.slice(start, actions.indexOf("function cookieCandidatesForDelete", start));
  const readAt = body.indexOf("store.get(name)");
  const revokeAt = body.indexOf("revokeAdminSession(token)");
  const deleteAt = body.indexOf("store.delete(name)");
  const redirectAt = body.indexOf('redirect("/admin/login")');
  assert.ok(readAt > -1 && revokeAt > readAt, "le jeton est lu puis révoqué");
  assert.ok(deleteAt > revokeAt, "cookie effacé après révocation");
  assert.ok(redirectAt > deleteAt, "redirection en dernier");
  // Le garde d'authentification passe toujours par la vérification de révocation.
  const auth = read("src/lib/auth.ts");
  assert.match(auth, /isAdminSessionRevoked\(token\)/);
  // TOTP inchangé sur le parcours de connexion.
  assert.ok(actions.indexOf("consumeTotp(") < actions.indexOf("createSessionToken()"));
});

/* ------------------------------------------------------------------ */
/* NEW-02 — extraction d'IP : Railway d'abord, jamais le 1er saut      */
/* ------------------------------------------------------------------ */

const headersOf = (obj) => new Headers(obj);

test("NEW-02 : sur Railway, x-real-ip (écrasé par l'edge) prime sur tout le reste", () => {
  const headers = headersOf({
    "x-real-ip": "5.6.7.8",
    "x-forwarded-for": "1.2.3.4",
    "cf-connecting-ip": "9.9.9.9",
  });
  assert.equal(clientIpFromHeaders(headers), "5.6.7.8");
  assert.equal(clientIpKeyFromHeaders(headers), "5.6.7.8");
});

test("NEW-02 : cf-connecting-ip forgé ne prime jamais sur x-real-ip", () => {
  // L'edge Railway laisse passer CF-Connecting-IP tel quel mais pose
  // x-real-ip depuis la connexion réelle : lire cf en premier rouvrirait
  // la falsification directe vers le domaine Railway.
  const headers = headersOf({ "x-real-ip": "5.6.7.8", "cf-connecting-ip": "1.2.3.4" });
  assert.equal(clientIpFromHeaders(headers), "5.6.7.8");
});

test("NEW-02 : sans x-real-ip, le dernier saut valide de x-forwarded-for compte", () => {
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
});

test("NEW-02 : x-vercel-forwarded-for reste prioritaire hors Railway", () => {
  const headers = headersOf({
    "x-vercel-forwarded-for": "203.0.113.9",
    "x-real-ip": "5.6.7.8",
    "x-forwarded-for": "1.2.3.4",
  });
  assert.equal(clientIpFromHeaders(headers), "203.0.113.9");
});

test("NEW-02 : IPv6 — extraction complète, clé normalisée en /64 comme avant", () => {
  const headers = headersOf({ "x-real-ip": "2001:db8:abcd:1234:5678::1" });
  assert.equal(clientIpFromHeaders(headers), "2001:db8:abcd:1234:5678::1");
  assert.equal(clientIpKeyFromHeaders(headers), "2001:db8:abcd:1234");
});

test("NEW-02 : tourner le premier saut forgé ne contourne plus le limiteur", () => {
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

test("NEW-02 : des clients légitimes distincts gardent des quotas séparés", () => {
  const limit = { windowMs: 60_000, max: 1, prefix: "test-new02-legit" };
  const from = (ip) =>
    checkRateLimit(limit, new Request("https://internal/", { headers: { "x-real-ip": ip } })).allow;
  assert.equal(from("5.6.7.8"), true);
  assert.equal(from("9.9.9.9"), true, "autre client, autre quota");
  assert.equal(from("5.6.7.8"), false, "premier client épuisé");
});

test("NEW-02 : PayGate transmet l'IP robuste, jamais le x-forwarded-for brut", () => {
  const route = read("src/app/api/payments/paygate/go/route.ts");
  assert.match(route, /clientIpFromHeaders\(req\.headers\)/);
  assert.doesNotMatch(route, /headers\.get\("x-forwarded-for"\)/);
  assert.doesNotMatch(route, /headers\.get\("x-real-ip"\)/);
});
