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
 * `new01_test`, et toute exécution en NODE_ENV=production. Localhost seul
 * ne prouve JAMAIS qu'une base est éphémère : l'exécution exige en plus
 * l'attestation explicite NEW01_EPHEMERAL_OK=1 (posée uniquement par le
 * workflow, sur son service PostgreSQL jetable) et une base VIERGE —
 * vérifiée en lecture seule avant tout DDL (zéro table dans public).
 * Tout refus ne modifie aucune donnée ; aucune table préexistante n'est
 * jamais détruite. Aucun accès Neon/Railway n'est possible par
 * construction. Le secret de session est un secret de test forcé dans
 * le processus (jetons forgés et vérifiés par le même processus, jamais
 * journalisés).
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

  /* 0 — préflight lecture seule, AVANT tout DDL : attestation d'isolation
     (NEW01_EPHEMERAL_OK=1, posée par le workflow sur son service jetable
     uniquement) + base vierge (zéro table dans public, donc rien de
     préexistant à risquer). Un refus ici ne modifie aucune donnée : seuls
     des SELECT ont été émis avant lui. */
  assert.equal(
    process.env.NEW01_EPHEMERAL_OK,
    "1",
    "refus : NEW01_EPHEMERAL_OK=1 requis (attestation de base jetable locale/CI ; localhost ne suffit pas)",
  );
  const expectedDb = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ""));
  const dbNameRow = await q("SELECT current_database() AS db");
  assert.equal(dbNameRow.rows[0].db, expectedDb, "la base connectée est celle de l'URL validée");
  const virgin = await q(
    "SELECT count(*)::int AS n FROM information_schema.tables " +
      "WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
  );
  assert.equal(
    virgin.rows[0].n,
    0,
    "refus : base non vierge (tables préexistantes détectées) — aucune donnée modifiée",
  );

  /* 1 — ensureSchema() sur base vierge : tables et colonnes réelles. */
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

  /* Chronologie cohérente : issuedAt dérivé = expiration - 7 j. Chaque
     expiration est décalée dans le PASSÉ (émissions entre now-240s et
     now-10s) pour garder des jetons distincts sans jamais émettre dans le
     futur. La révocation globale de test (now-90s) se place alors entre
     l'émission de la session 2 (now-180s) et celle d'une session
     post-révocation (now-45s). */
  const now = Date.now();
  const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
  const first = forgeSession(now + SESSION_TTL - 240_000);
  const second = forgeSession(now + SESSION_TTL - 180_000);
  const afterGlobal = forgeSession(now + SESSION_TTL - 45_000);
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

  /* 4 — révocation globale : horodatage réel situé ENTRE deux émissions.
     La session 2 (émise now-180s) est antérieure à la révocation globale
     (now-90s) : révoquée. La session post-révocation (émise now-45s) lui
     est postérieure : elle reste valide. Aucune date future n'est posée. */
  assert.equal(await presentedSessionAccepted(afterGlobal), true, "session post-révocation légitime avant pose globale");
  await q("UPDATE admin_security_state SET sessions_revoked_at = to_timestamp($1::double precision / 1000.0) WHERE id = 1", [now - 90_000]);
  assert.equal(await bundle.isAdminSessionRevoked(second), true, "session antérieure à la révocation globale : révoquée");
  assert.equal(await presentedSessionAccepted(second), false);
  assert.equal(await presentedSessionAccepted(afterGlobal), true, "session émise après la révocation globale : toujours valide");
  await q("UPDATE admin_security_state SET sessions_revoked_at = NULL WHERE id = 1");
  assert.equal(await bundle.isAdminSessionRevoked(second), false, "état global réinitialisé");
  assert.equal(await presentedSessionAccepted(second), true);
  assert.equal(await presentedSessionAccepted(afterGlobal), true);
  ok("révocation globale : sessions antérieures révoquées, postérieures intactes");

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
  const third = forgeSession(now + SESSION_TTL - 120_000);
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
  const fourth = forgeSession(now + SESSION_TTL - 60_000);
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
  const fifth = forgeSession(now + SESSION_TTL - 30_000);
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

  /* Panne d'écriture réelle : un trigger de test fait échouer tout INSERT
     sur settings. L'adaptateur Drizzle doit répondre persistence-failed
     (jamais un faux succès) et n'écrit rien. Objets de test créés sans
     remplacement possible : absence de collision vérifiée avant création,
     création suivie explicitement, et le finally ne supprime QUE les
     objets que cette exécution a réellement créés. Une fonction
     préexistante de même nom interrompt le scénario sans être ni
     modifiée ni supprimée (functionCreated reste false). */
  const sixth = forgeSession(now + SESSION_TTL - 10_000);
  const sixthKey = bundle.revokedSessionSettingKey(await bundle.sessionTokenFingerprint(sixth));
  assert.equal(await presentedSessionAccepted(sixth), true, "session 6 légitime avant panne d'écriture");
  const failFunctionQuery =
    "SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace " +
    "WHERE p.proname = 'new01_fail_revocation_write' AND n.nspname = current_schema()";
  const createFailFunction = async () => {
    const existing = await q(failFunctionQuery);
    assert.equal(
      existing.rows[0].n,
      0,
      "collision : fonction préexistante détectée — refus sans modification",
    );
    await q(
      "CREATE FUNCTION new01_fail_revocation_write() RETURNS trigger " +
        "AS $$ BEGIN RAISE EXCEPTION 'new01 forced write failure (test)'; END; $$ LANGUAGE plpgsql",
    );
    return true;
  };
  let functionCreated = false;
  let triggerCreated = false;
  try {
    functionCreated = await createFailFunction();
    const existingTrigger = await q(
      "SELECT count(*)::int AS n FROM pg_trigger " +
        "WHERE tgrelid = 'settings'::regclass AND tgname = 'new01_fail_revocation_write_trg'",
    );
    assert.equal(
      existingTrigger.rows[0].n,
      0,
      "collision : trigger préexistant détecté — refus sans modification",
    );
    await q(
      "CREATE TRIGGER new01_fail_revocation_write_trg BEFORE INSERT OR UPDATE ON settings " +
        "FOR EACH ROW EXECUTE FUNCTION new01_fail_revocation_write()",
    );
    triggerCreated = true;
    assert.equal(
      await bundle.revokeAdminSessionResult(sixth),
      "persistence-failed",
      "écriture SQL refusée par le trigger : échec exact, jamais un faux succès",
    );
    assert.equal(await bundle.revokeAdminSession(sixth), false, "enveloppe booléenne : aucune révocation annoncée");
    assert.equal(await settingRow(sixthKey), null, "aucune ligne écrite pendant la panne");
    assert.equal(await presentedSessionAccepted(sixth), true, "non révoquée tant que rien n'est persisté");
  } finally {
    if (triggerCreated) await q("DROP TRIGGER IF EXISTS new01_fail_revocation_write_trg ON settings");
    if (functionCreated) await q("DROP FUNCTION IF EXISTS new01_fail_revocation_write()");
  }
  assert.equal(await bundle.revokeAdminSessionResult(sixth), "revoked", "objets de test retirés : la révocation réussit");
  assert.deepEqual((await settingRow(sixthKey)).value, {
    v: 1,
    expiresAt: bundle.sessionTokenExpiresAt(sixth),
  });
  assert.equal(await presentedSessionAccepted(sixth), false, "session 6 révoquée après restauration");
  ok("panne d'écriture réelle (trigger) : persistence-failed exact, puis révocation normale après retrait");

  /* Démonstration collision : une fonction préexistante de même nom doit
     provoquer un refus AVANT toute création, modification ou suppression,
     et rester intacte (même oid). La fonction factice est créée puis
     retirée par ce seul sous-scénario de démonstration. */
  const failFunctionOid = async () => {
    const { rows } = await q(
      "SELECT p.oid::text AS oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace " +
        "WHERE p.proname = 'new01_fail_revocation_write' AND n.nspname = current_schema()",
    );
    return rows;
  };
  let demoCreated = false;
  try {
    await q(
      "CREATE FUNCTION new01_fail_revocation_write() RETURNS trigger " +
        "AS $$ BEGIN RETURN NEW; END; $$ LANGUAGE plpgsql",
    );
    demoCreated = true;
    const beforeRows = await failFunctionOid();
    assert.equal(beforeRows.length, 1, "fonction factice de démonstration créée");
    await assert.rejects(createFailFunction(), /collision/, "le garde-fou refuse avant toute création");
    const afterRows = await failFunctionOid();
    assert.equal(afterRows.length, 1, "toujours une seule fonction après le refus");
    assert.equal(afterRows[0].oid, beforeRows[0].oid, "fonction préexistante intacte (même oid) après refus");
  } finally {
    if (demoCreated) await q("DROP FUNCTION IF EXISTS new01_fail_revocation_write()");
  }
  ok("collision préexistante : refus propre, fonction intacte, aucune suppression");

  /* État final cohérent. */
  assert.equal(await presentedSessionAccepted(first), false);
  assert.equal(await presentedSessionAccepted(second), false);
  assert.equal(await presentedSessionAccepted(fourth), false);
  assert.equal(await presentedSessionAccepted(sixth), false);
  assert.equal(await presentedSessionAccepted(fifth), true);
  const finalCount = await q(
    "SELECT count(*)::int AS n FROM settings WHERE key LIKE $1",
    [`${bundle.REVOKED_SESSION_KEY_PREFIX}%`],
  );
  assert.equal(finalCount.rows[0].n, 4, "4 lignes de révocation vivantes (1re, 2e, 4e, 6e session)");
  ok("état final : 4 révocations persistées, sessions non révoquées intactes");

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
