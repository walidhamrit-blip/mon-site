#!/usr/bin/env node
/**
 * NEW-01 — intégration réelle PostgreSQL de l'adaptateur Drizzle de
 * révocation des sessions administrateur (`createDbAdminSessionRevocationStore`,
 * `isAdminSessionRevoked`, `revokeAdminSessionResult` dans
 * `src/lib/admin-security.ts`).
 *
 * Le module est compilé avec esbuild comme les autres tests du dépôt
 * (alias `@/` -> `src/`) : seuls `@/lib/telegram`, `@/lib/store` et
 * `@/lib/mailer` sont remplacés par des stubs inertes, car l'adaptateur
 * testé ne les appelle pas. `@/db` et `@/db/schema` sont les VRAIS modules :
 * les requêtes Drizzle (insert/onConflictDoUpdate, select, delete avec
 * cast `::bigint`) s'exécutent réellement contre PostgreSQL.
 *
 * Sécurité : la base doit être un PostgreSQL LOCAL ou CI éphémère. Le
 * script refuse toute URL non-loopback, toute base autre que `test` /
 * `new01_test`, et toute exécution en NODE_ENV=production. Aucun accès
 * Neon/Railway n'est possible par construction. Le secret de session est
 * un secret de test forcé dans le processus (jetons forgés et vérifiés
 * par le même processus, jamais journalisés).
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Pool } from "pg";

const root = fileURLToPath(new URL("..", import.meta.url));

/* ------------------------------------------------------------------ */
/* Garde-fous d'environnement : boucle locale + base de test uniquement */
/* ------------------------------------------------------------------ */

function validatedTestDatabaseUrl() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("refus : NODE_ENV=production (base de test locale/CI uniquement)");
  }
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) {
    throw new Error(
      "DATABASE_URL de test requis (ex. postgresql://postgres:postgres@localhost:5432/test)",
    );
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL illisible");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL doit être une URL postgresql://");
  }
  const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error(`refus : hôte non-local (${host}) — Neon/Railway interdits ici`);
  }
  const dbName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!["test", "new01_test"].includes(dbName)) {
    throw new Error(`refus : base "${dbName || "(vide)"}" — seules test/new01_test sont autorisées`);
  }
  return raw;
}

const databaseUrl = validatedTestDatabaseUrl();
// Secret de test forcé : les jetons de ce script ne valent que dans ce
// processus. Le pooler éventuel est neutralisé pour que `@/db` lise la
// même URL validée ci-dessus.
process.env.DATABASE_URL = databaseUrl;
delete process.env.DATABASE_POOLED_URL;
process.env.SESSION_SECRET = "new01-integration-secret-de-test";
delete process.env.ADMIN_PASSWORD;

/* ------------------------------------------------------------------ */
/* Compilation du véritable adaptateur (stubs périphériques seulement) */
/* ------------------------------------------------------------------ */

const scratchDir = join(root, ".scratch");
mkdirSync(scratchDir, { recursive: true });
const bundleDir = mkdtempSync(join(scratchDir, "new01-postgres-"));

const peripheralStubs = {
  name: "new01-peripheral-stubs",
  setup(builder) {
    builder.onResolve({ filter: /^@\/lib\/telegram$/ }, () => ({ path: "telegram", namespace: "new01-stub" }));
    builder.onResolve({ filter: /^@\/lib\/store$/ }, () => ({ path: "store", namespace: "new01-stub" }));
    builder.onResolve({ filter: /^@\/lib\/mailer$/ }, () => ({ path: "mailer", namespace: "new01-stub" }));
    builder.onLoad({ filter: /^telegram$/, namespace: "new01-stub" }, () => ({
      loader: "js",
      contents:
        "export const telegramConfig = () => ({ adminChatId: '' });\n" +
        "export async function sendTelegramMessage() { return false; }\n",
    }));
    builder.onLoad({ filter: /^store$/, namespace: "new01-stub" }, () => ({
      loader: "js",
      contents: "export async function getSiteData() { return { config: {} }; }\n",
    }));
    builder.onLoad({ filter: /^mailer$/, namespace: "new01-stub" }, () => ({
      loader: "js",
      contents:
        "export const mailLeadRecipient = () => '';\n" +
        "export async function sendEmail() { return false; }\n",
    }));
  },
};

const aliasPlugin = {
  name: "alias-at-src",
  setup(builder) {
    builder.onResolve({ filter: /^@\// }, (args) => {
      const base = join(root, "src", args.path.slice(2));
      const candidates = [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        join(base, "index.ts"),
        join(base, "index.tsx"),
      ];
      const found = candidates.find((p) => existsSync(p) && statSync(p).isFile());
      return { path: found ?? base };
    });
  },
};

let bundle;
let sqlPool;
let step = 0;
const ok = (name) => console.log(`ok ${++step} - ${name}`);

try {
  const outfile = join(bundleDir, "bundle.mjs");
  await build({
    stdin: {
      contents: [
        'export { createDbAdminSessionRevocationStore, isAdminSessionRevoked, revokeAdminSession, revokeAdminSessionResult } from "@/lib/admin-security";',
        'export { ensureSchema, pool, queryPool } from "@/db";',
        'export { verifySessionToken, sessionTokenExpiresAt, sessionTokenFingerprint } from "@/lib/session-token";',
        'export { REVOKED_SESSION_KEY_PREFIX, revokedSessionSettingKey } from "@/lib/admin-session-revocation";',
      ].join("\n"),
      resolveDir: root,
      sourcefile: "new01-entry.ts",
      loader: "ts",
    },
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    packages: "external",
    plugins: [peripheralStubs, aliasPlugin],
    logLevel: "silent",
  });
  bundle = await import(pathToFileURL(outfile).href);

  sqlPool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
  const q = (text, params) => sqlPool.query(text, params);

  /** Jeton forgé avec node:crypto (interopérable Web Crypto, expirations distinctes). */
  const b64url = (buf) =>
    buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const forgeSession = (exp) => {
    const payload = `v1.${exp}`;
    const sig = b64url(
      createHmac("sha256", process.env.SESSION_SECRET).update(payload).digest(),
    );
    return `${payload}.${sig}`;
  };

  /** Décision équivalente à isAdminAuthenticated (signature + révocation, échec fermé). */
  async function presentedSessionAccepted(token) {
    try {
      return (
        (await bundle.verifySessionToken(token)) &&
        !(await bundle.isAdminSessionRevoked(token))
      );
    } catch {
      return false;
    }
  }

  const settingRow = async (key) => {
    const { rows } = await q("SELECT key, value, updated_at FROM settings WHERE key = $1", [key]);
    return rows[0] ?? null;
  };
  const putSetting = async (key, value) => {
    await q(
      "INSERT INTO settings (key, value, updated_at) VALUES ($1, $2::jsonb, now()) " +
        "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
      [key, JSON.stringify(value)],
    );
  };

  /* 1 — ensureSchema() sur base vide : tables et colonnes réelles. */
  await q("DROP TABLE IF EXISTS settings, admin_security_state CASCADE");
  const before = await q(
    "SELECT count(*)::int AS n FROM information_schema.tables " +
      "WHERE table_schema = 'public' AND table_name IN ('settings', 'admin_security_state')",
  );
  assert.equal(before.rows[0].n, 0, "les deux tables sont absentes au départ");
  await bundle.ensureSchema();
  const cols = await q(
    "SELECT table_name, column_name FROM information_schema.columns " +
      "WHERE table_schema = 'public' AND table_name IN ('settings', 'admin_security_state')",
  );
  const colSet = new Set(cols.rows.map((r) => `${r.table_name}.${r.column_name}`));
  for (const expected of [
    "settings.key",
    "settings.value",
    "settings.updated_at",
    "admin_security_state.id",
    "admin_security_state.sessions_revoked_at",
  ]) {
    assert.ok(colSet.has(expected), `colonne présente : ${expected}`);
  }
  const state0 = await q("SELECT id, sessions_revoked_at FROM admin_security_state WHERE id = 1");
  assert.equal(state0.rows.length, 1, "ligne d'état global id=1 créée par ensureSchema");
  assert.equal(state0.rows[0].sessions_revoked_at, null, "aucune révocation globale au départ");
  ok("ensureSchema() crée settings + admin_security_state sur une base vide");

  const now = Date.now();
  const first = forgeSession(now + 7 * 24 * 60 * 60 * 1000);
  const second = forgeSession(now + 7 * 24 * 60 * 60 * 1000 + 60_000);
  const firstKey = bundle.revokedSessionSettingKey(await bundle.sessionTokenFingerprint(first));
  const secondKey = bundle.revokedSessionSettingKey(await bundle.sessionTokenFingerprint(second));

  assert.equal(await presentedSessionAccepted(first), true, "session 1 légitime avant révocation");
  assert.equal(await presentedSessionAccepted(second), true, "session 2 légitime avant révocation");
  assert.equal(await bundle.isAdminSessionRevoked(first), false);
  assert.equal(await bundle.isAdminSessionRevoked(second), false);

  /* 2+3+5+6 — écriture Drizzle réelle, lecture, rejeu refusé, 2e session intacte. */
  assert.equal(await bundle.revokeAdminSessionResult(first), "revoked", "révocation persistée (Drizzle)");
  const firstRow = await settingRow(firstKey);
  assert.ok(firstRow, "ligne de révocation relue en base réelle");
  assert.match(firstRow.key, /^admin:session-revoked:[0-9a-f]{64}$/);
  assert.ok(!firstRow.key.includes(first), "le jeton brut n'est jamais stocké");
  assert.deepEqual(
    firstRow.value,
    { v: 1, expiresAt: bundle.sessionTokenExpiresAt(first) },
    "JSONB stocké = { v: 1, expiresAt: expiration du jeton }",
  );
  assert.equal(await bundle.verifySessionToken(first), true, "signature toujours valide (copie de jeton)");
  assert.equal(await bundle.isAdminSessionRevoked(first), true, "lecture réelle : session révoquée");
  assert.equal(await presentedSessionAccepted(first), false, "rejeu du jeton copié : refus effectif");
  assert.equal(await presentedSessionAccepted(second), true, "seconde session (autre appareil) intacte");

  // Idempotence via onConflictDoUpdate : même clé, toujours une seule ligne.
  assert.equal(await bundle.revokeAdminSessionResult(first), "revoked");
  const countFirst = await q("SELECT count(*)::int AS n FROM settings WHERE key = $1", [firstKey]);
  assert.equal(countFirst.rows[0].n, 1, "upsert idempotent : une seule ligne");
  assert.equal(await bundle.revokeAdminSession(first), true, "enveloppe booléenne historique");
  ok("insert(settings)+onConflictDoUpdate réels : JSONB conforme, rejeu refusé, session 2 conservée");

  /* 4 — lecture de l'état de révocation globale. L'horodatage global est
     posé APRÈS l'émission dérivée des jetons forgés (issuedAt = exp - 7 j ;
     les expirations décalées de 60 s placent issuedAt légèrement dans le
     futur par rapport au départ du script). */
  await q("UPDATE admin_security_state SET sessions_revoked_at = to_timestamp($1::double precision / 1000.0) WHERE id = 1", [now + 300_000]);
  assert.equal(await bundle.isAdminSessionRevoked(second), true, "révocation globale lue en base réelle");
  assert.equal(await presentedSessionAccepted(second), false);
  await q("UPDATE admin_security_state SET sessions_revoked_at = NULL WHERE id = 1");
  assert.equal(await bundle.isAdminSessionRevoked(second), false, "état global réinitialisé");
  assert.equal(await presentedSessionAccepted(second), true);
  ok("état de révocation globale lu/écrit en base réelle");

  /* 7 — ligne JSONB illisible : échec fermé des deux façons. */
  await putSetting(firstKey, "valeur-illisible");
  assert.equal(await bundle.isAdminSessionRevoked(first), true, "JSONB chaîne illisible = révoquée");
  await putSetting(firstKey, { expiresAt: "pas-un-nombre" });
  assert.equal(await bundle.isAdminSessionRevoked(first), true, "expiresAt non numérique = révoquée");
  assert.equal(await bundle.revokeAdminSessionResult(first), "revoked", "réécriture propre possible");
  assert.deepEqual((await settingRow(firstKey)).value, {
    v: 1,
    expiresAt: bundle.sessionTokenExpiresAt(first),
  });
  ok("ligne JSONB illisible : échec fermé, aucune réouverture");

  /* 8 — expiration ignorée à la lecture, nettoyage opportuniste à l'écriture. */
  const third = forgeSession(now + 7 * 24 * 60 * 60 * 1000 + 120_000);
  const thirdKey = bundle.revokedSessionSettingKey(await bundle.sessionTokenFingerprint(third));
  await putSetting(thirdKey, { v: 1, expiresAt: Date.now() - 1_000 });
  assert.equal(await bundle.isAdminSessionRevoked(third), false, "révocation échue ignorée à la lecture");
  assert.equal(await bundle.revokeAdminSessionResult(second), "revoked");
  assert.equal(await settingRow(thirdKey), null, "nettoyage deleteExpired réel : ligne échue supprimée");
  assert.deepEqual((await settingRow(secondKey)).value, {
    v: 1,
    expiresAt: bundle.sessionTokenExpiresAt(second),
  });
  assert.equal(await presentedSessionAccepted(second), false, "session 2 désormais révoquée");
  ok("expiration + nettoyage réels (cast ::bigint) vérifiés en SQL");

  /* 10 — échec du nettoyage opportuniste : la révocation écrite reste acquise. */
  const fourth = forgeSession(now + 7 * 24 * 60 * 60 * 1000 + 180_000);
  const fourthKey = bundle.revokedSessionSettingKey(await bundle.sessionTokenFingerprint(fourth));
  const poisonKey = `${bundle.REVOKED_SESSION_KEY_PREFIX}${"0".repeat(64)}`;
  await putSetting(poisonKey, { expiresAt: "pas-un-nombre" });
  assert.equal(
    await bundle.revokeAdminSessionResult(fourth),
    "revoked",
    "le deleteExpired casse sur le cast ::bigint, mais le put déjà fait tient",
  );
  assert.deepEqual((await settingRow(fourthKey)).value, {
    v: 1,
    expiresAt: bundle.sessionTokenExpiresAt(fourth),
  });
  assert.equal(await bundle.isAdminSessionRevoked(fourth), true);
  await q("DELETE FROM settings WHERE key = $1", [poisonKey]);
  ok("nettoyage en échec (cast SQL réel) : révocation déjà persistée conservée");

  /* 9 — erreur de lecture DB : aucun jeton accepté (échec fermé). */
  const fifth = forgeSession(now + 7 * 24 * 60 * 60 * 1000 + 240_000);
  assert.equal(await presentedSessionAccepted(fifth), true, "session 5 légitime avant panne simulée");
  await q("ALTER TABLE settings RENAME TO settings_hidden_new01_test");
  try {
    await assert.rejects(bundle.isAdminSessionRevoked(fifth), "lecture impossible : l'erreur se propage");
    assert.equal(await presentedSessionAccepted(fifth), false, "pendant la panne, rien ne passe");
  } finally {
    await q("ALTER TABLE settings_hidden_new01_test RENAME TO settings");
  }
  assert.equal(await presentedSessionAccepted(fifth), true, "table restaurée : session 5 de nouveau lue");
  ok("erreur de lecture réelle : propagation + échec fermé de la décision d'accès");

  /* État final cohérent. */
  assert.equal(await presentedSessionAccepted(first), false);
  assert.equal(await presentedSessionAccepted(second), false);
  assert.equal(await presentedSessionAccepted(fourth), false);
  assert.equal(await presentedSessionAccepted(fifth), true);
  const finalCount = await q(
    "SELECT count(*)::int AS n FROM settings WHERE key LIKE $1",
    [`${bundle.REVOKED_SESSION_KEY_PREFIX}%`],
  );
  assert.equal(finalCount.rows[0].n, 3, "3 lignes de révocation vivantes (1re, 2e, 4e session)");
  ok("état final : 3 révocations persistées, sessions non révoquées intactes");

  console.log(`NEW-01 PostgreSQL réel : ${step} scénarios OK (base de test locale/CI uniquement).`);
} catch (error) {
  // Diagnostic CI : annotation GitHub visible sans accès aux logs bruts.
  // Message expurgé de toute URL de connexion, sans aucun secret.
  const safe = String(error?.message ?? error)
    .replace(/postgresql:\/\/[^\s"']+/gi, "postgresql://***")
    .replace(/\s+/g, " ")
    .slice(0, 400);
  console.log(`::error::NEW01_PG_FAILURE step=${step} code=${error?.code ?? "-"} ${safe}`);
  throw error;
} finally {
  if (sqlPool) await sqlPool.end().catch(() => {});
  if (bundle) {
    for (const pool of new Set([bundle.pool, bundle.queryPool])) {
      if (pool) await pool.end().catch(() => {});
    }
  }
  rmSync(bundleDir, { recursive: true, force: true });
}
