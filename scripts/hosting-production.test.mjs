/**
 * Production Railway uniquement — la notion de « production » ne dépend
 * que de `NODE_ENV=production`.
 *
 * NOKHBA n'est hébergé que sur Railway : aucune variable ni aucun en-tête
 * d'un ancien hébergeur n'est lu. En production, le secret cron est refusé
 * dans les URL et les en-têtes stricts sont appliqués ; hors production
 * (dev local/tests), le diagnostic `?key=` et les aperçus restent possibles.
 *
 * Voir docs/hebergement-production.md et la règle permanente dans AGENTS.md.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`..${p}`, import.meta.url), "utf8");

async function withEnv(overrides, fn) {
  const keys = ["CRON_SECRET", "NODE_ENV"];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test("Railway : NODE_ENV=production refuse le secret cron dans l'URL", async () => {
  const { hasServerSecret } = await import("../src/lib/server-secret.ts");
  await withEnv(
    { CRON_SECRET: "secret-railway-test", NODE_ENV: "production" },
    () => {
      assert.equal(
        hasServerSecret(new Request("https://nokhba.net.ly/api/health?key=secret-railway-test")),
        false,
        "?key= doit être refusé en production",
      );
      assert.equal(
        hasServerSecret(
          new Request("https://nokhba.net.ly/api/health", {
            headers: { authorization: "Bearer secret-railway-test" },
          }),
        ),
        true,
        "l'en-tête Authorization reste la voie serveur-à-serveur",
      );
    },
  );
});

test("Railway : le diagnostic ?key= reste ouvert hors production (dev local/tests)", async () => {
  const { hasServerSecret } = await import("../src/lib/server-secret.ts");
  await withEnv(
    { CRON_SECRET: "secret-railway-test", NODE_ENV: "development" },
    () => {
      assert.equal(
        hasServerSecret(new Request("http://127.0.0.1:3000/api/health?key=secret-railway-test")),
        true,
      );
    },
  );
});

test("les protections de production suivent NODE_ENV, sans variable d'ancien hébergeur", () => {
  for (const path of [
    "/next.config.ts",
    "/src/proxy.ts",
    "/src/lib/indexnow.ts",
    "/src/lib/server-secret.ts",
    "/src/lib/google-indexing.ts",
    "/src/lib/emergency-static-core.ts",
  ]) {
    const source = read(path);
    assert.match(
      source,
      /NODE_ENV === "production"|NODE_ENV\?\.trim\(\) === "production"|env\.NODE_ENV === "production"|env\?\.NODE_ENV\?\.trim\(\) === "production"/,
      `${path} doit décider la production depuis NODE_ENV`,
    );
    assert.doesNotMatch(
      source,
      /VERCEL_ENV|process\.env\.VERCEL\b|x-vercel/i,
      `${path} ne doit lire aucune compatibilité d'ancien hébergeur`,
    );
  }
});

test("aucun script de mesure d'une plateforme de déploiement n'est monté", () => {
  // Le layout public ne monte plus Analytics / Speed Insights de plateforme :
  // sur Railway, ces scripts n'auraient rien pour répondre.
  const layout = read("/src/app/(site)/layout.tsx");
  assert.doesNotMatch(layout, /<Analytics|<SpeedInsights/);
  assert.doesNotMatch(layout, /@vercel\//, "aucune dépendance npm à une plateforme");
  const envelope = read("/src/lib/analytics.ts");
  assert.doesNotMatch(envelope, /@vercel\//);
  // Les événements de funnel restent émis (contrat `window.va` / file `vaq`).
  assert.match(envelope, /export function trackEvent/);
  assert.match(envelope, /w\.vaq\.push\(\["event", \{ name, data: properties \}\]\)/);
});

test("le build autonome reste opt-in (STANDALONE_OUTPUT) pour le conteneur Railway", () => {
  const config = read("/next.config.ts");
  assert.match(config, /STANDALONE_OUTPUT === "1"/);
  assert.match(config, /output: "standalone"/);
});
