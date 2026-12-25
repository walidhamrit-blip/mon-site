/**
 * Production Railway — la notion de « production » ne dépend pas de
 * `VERCEL_ENV` (variable de plateforme, absente ici).
 *
 * Sur Vercel, `VERCEL_ENV` fait foi : une Preview (NODE_ENV=production) garde
 * l'accès diagnostic `?key=` et les en-têtes souples qui permettent l'aperçu
 * en iframe. Hors Vercel (Docker, VPS, Railway…), `VERCEL_ENV` est absent et
 * `NODE_ENV=production` doit fermer les mêmes portes : sinon, déployé sur un
 * serveur classique, le secret cron serait accepté dans les URL (journalisées)
 * et les pages seraient embarquables en iframe par n'importe quel site.
 *
 * Voir docs/hebergement-production.md.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`..${p}`, import.meta.url), "utf8");

async function withEnv(overrides, fn) {
  const keys = ["CRON_SECRET", "VERCEL_ENV", "NODE_ENV"];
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

test("hors Vercel, NODE_ENV=production refuse le secret cron dans l'URL", async () => {
  const { hasServerSecret } = await import("../src/lib/server-secret.ts");
  await withEnv(
    { CRON_SECRET: "secret-hors-vercel", VERCEL_ENV: undefined, NODE_ENV: "production" },
    () => {
      assert.equal(
        hasServerSecret(new Request("https://nokhba.net.ly/api/health?key=secret-hors-vercel")),
        false,
        "?key= doit être refusé en production, même sans VERCEL_ENV",
      );
      assert.equal(
        hasServerSecret(
          new Request("https://nokhba.net.ly/api/health", {
            headers: { authorization: "Bearer secret-hors-vercel" },
          }),
        ),
        true,
        "l'en-tête Authorization reste la voie serveur-à-serveur",
      );
    },
  );
});

test("hors Vercel, le diagnostic ?key= reste ouvert en développement", async () => {
  const { hasServerSecret } = await import("../src/lib/server-secret.ts");
  await withEnv(
    { CRON_SECRET: "secret-hors-vercel", VERCEL_ENV: undefined, NODE_ENV: "development" },
    () => {
      assert.equal(
        hasServerSecret(new Request("http://127.0.0.1:3000/api/health?key=secret-hors-vercel")),
        true,
      );
    },
  );
});

test("sur Vercel, une Preview garde le diagnostic ?key= (non-régression)", async () => {
  const { hasServerSecret } = await import("../src/lib/server-secret.ts");
  await withEnv(
    { CRON_SECRET: "secret-hors-vercel", VERCEL_ENV: "preview", NODE_ENV: "production" },
    () => {
      assert.equal(
        hasServerSecret(new Request("https://preview.example/api/health?key=secret-hors-vercel")),
        true,
        "VERCEL_ENV=preview doit primer sur NODE_ENV (aperçu Vercel)",
      );
    },
  );
});

test("les en-têtes stricts et IndexNow suivent NODE_ENV hors Vercel", () => {
  for (const path of ["/next.config.ts", "/src/proxy.ts", "/src/lib/indexnow.ts"]) {
    const source = read(path);
    assert.match(
      source,
      /VERCEL_ENV/,
      `${path} doit lire VERCEL_ENV quand il est défini`,
    );
    assert.match(
      source,
      /NODE_ENV === "production"/,
      `${path} doit retomber sur NODE_ENV=production hors Vercel`,
    );
  }
});

test("aucun script de mesure d'une plateforme de déploiement n'est monté", () => {
  // Détachement : le layout public ne monte plus Analytics / Speed Insights.
  // Sur Railway, ces scripts n'auraient rien pour répondre (404 sur
  // `/_vercel/…` à chaque page) et appelleraient un domaine tiers.
  const layout = read("/src/app/(site)/layout.tsx");
  assert.doesNotMatch(layout, /<Analytics|<SpeedInsights|vercelAnalyticsEnabled/);
  assert.doesNotMatch(layout, /@vercel\//, "aucune dépendance npm à une plateforme");
  const envelope = read("/src/lib/analytics.ts");
  assert.doesNotMatch(envelope, /@vercel\//);
  // Les événements de funnel restent émis (contrat `window.va` / file `vaq`).
  assert.match(envelope, /export function trackEvent/);
  assert.match(envelope, /w\.vaq\.push\(\["event", \{ name, data: properties \}\]\)/);
});

test("le build autonome reste opt-in (STANDALONE_OUTPUT) pour ne rien changer sur Vercel", () => {
  const config = read("/next.config.ts");
  assert.match(config, /STANDALONE_OUTPUT === "1"/);
  assert.match(config, /output: "standalone"/);
});
