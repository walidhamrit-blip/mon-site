#!/usr/bin/env node
/**
 * Détachement de Vercel — garde-fous de non-régression.
 *
 * Le site est hébergé et déployé par Railway. Ces tests verrouillent trois
 * choses :
 *   1. aucune configuration, dépendance ni workflow Vercel ne subsiste ;
 *   2. le plan des tâches automatiques (`config/crons.json`) reste complet —
 *      en particulier `/api/cron/digital-orders` toutes les 5 minutes ;
 *   3. la chaîne de déploiement Railway (railway.toml + Dockerfile + image
 *      autonome) est intacte.
 *
 * Les tests lisent les sources ; aucune base, aucun appel fournisseur,
 * aucune action de déploiement n'est déclenché.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");

const plan = JSON.parse(read("config/crons.json"));
const byPath = Object.fromEntries(plan.crons.map((cron) => [cron.path, cron]));

/** Schedules réellement planifiées dans le workflow GitHub. */
const workflow = read(".github/workflows/cron-externe.yml");
const scheduled = [...workflow.matchAll(/^\s*-\s*cron:\s*"([^"]+)"/gm)].map((m) => m[1]);
const curls = [...workflow.matchAll(/"\$SITE_URL(\/api\/cron\/[a-z0-9-]+)"/g)].map((m) => m[1]);

test("aucun fichier de configuration Vercel ne subsiste à la racine", () => {
  for (const path of ["vercel.json", "vitest.config.ts", ".vercel", ".vercelignore"]) {
    assert.equal(existsSync(join(root, path)), false, `${path} ne doit plus exister`);
  }
});

test("aucun workflow GitHub ne mentionne Vercel", () => {
  const files = require("node:fs")
    .readdirSync(join(root, ".github/workflows"))
    .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"));
  assert.ok(files.length >= 10, "les workflows utiles doivent rester présents");
  for (const name of files) {
    const source = read(join(".github", "workflows", name));
    assert.equal(
      /vercel/i.test(source),
      false,
      `${name} fait encore référence à Vercel (déploiement, attente ou documentation)`,
    );
  }
});

test("plus aucune dépendance npm à Vercel", () => {
  const pkg = JSON.parse(read("package.json"));
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of Object.keys(all)) {
    assert.equal(name.startsWith("@vercel/"), false, `${name} doit être retirée`);
  }
  const layout = read("src/app/(site)/layout.tsx");
  assert.doesNotMatch(layout, /@vercel\//, "le layout ne doit plus monter de script Vercel");
  assert.doesNotMatch(layout, /SpeedInsights|<Analytics/, "aucun composant Vercel dans le layout");
  const config = read("next.config.ts");
  assert.doesNotMatch(config, /va\.vercel-scripts\.com|vitals\.vercel-insights\.com/, "CSP allégée");
});

test("le plan de cron couvre les cinq tâches métier", () => {
  assert.equal(byPath["/api/cron/digital-orders"].schedule, "*/5 * * * *");
  assert.equal(byPath["/api/cron/fazercards-balance"].schedule, "0 * * * *");
  assert.equal(byPath["/api/cron/subscriptions"].schedule, "0 8 * * *");
  assert.equal(byPath["/api/cron/fazercards-catalog"].schedule, "0 4 * * *");
  assert.equal(byPath["/api/cron/g2g-stock-price"].schedule, "0 6 * * *");
  // Volontairement suspendu : la livraison G2G reste sur le webhook + la file.
  assert.equal(byPath["/api/cron/g2g-delivery"], undefined);
});

test("digital-orders conserve sa fréquence de 5 minutes hors Vercel", () => {
  const entry = byPath["/api/cron/digital-orders"];
  assert.equal(entry.trigger, "external-pinger");
  // La route existe, exige CRON_SECRET et n'a pas été désactivée au passage.
  const route = read("src/app/api/cron/digital-orders/route.ts");
  assert.match(route, /hasCronSecret\(req\)/);
  assert.match(route, /runDigitalOrdersCron|processDeliveryQueue|export async function GET/);
});

test("les tâches planifiées sur GitHub Actions concordent avec le plan", () => {
  const expected = plan.crons
    .filter((cron) => cron.trigger === "github-actions")
    .map((cron) => cron.schedule)
    .sort();
  assert.deepEqual([...scheduled].sort(), expected);
  for (const cron of plan.crons) {
    if (cron.trigger !== "github-actions") continue;
    assert.ok(curls.includes(cron.path), `${cron.path} n'est appelé par aucun workflow`);
  }
  // Le ping manuel reste possible sans être facturé en continu.
  assert.match(workflow, /workflow_dispatch/);
  assert.ok(curls.includes("/api/cron/digital-orders"), "digital-orders reste déclenchable à la main");
});

test("aucune dépendance d'exécution à la passerelle IA de Vercel", () => {
  // Retirée avec `ai` et `@ai-sdk/anthropic` : ils entraînaient
  // `@ai-sdk/gateway` → `@vercel/oidc` (+ `@vercel/cli-config`, `@vercel/cli-exec`),
  // donc des paquets « Vercel » vivaient dans le bundle de production.
  const pkg = JSON.parse(read("package.json"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of Object.keys(deps)) {
    assert.equal(/^(ai|@ai-sdk\/|@vercel\/)/.test(name), false, `${name} doit rester hors du projet`);
  }
  const lock = JSON.parse(read("package-lock.json")).packages;
  for (const key of Object.keys(lock)) {
    assert.equal(
      /^node_modules\/(ai$|@ai-sdk\/|@vercel\/)/.test(key),
      false,
      `${key} est encore résolu par npm`,
    );
  }
  // L'assistant ne parle plus qu'à des API compatibles OpenAI, en fetch direct.
  const chat = read("src/app/api/chat/route.ts");
  assert.doesNotMatch(chat, /process\.env\.AI_GATEWAY|ai-gateway\.vercel\.sh/, "aucune lecture de clé de passerelle");
  assert.match(chat, /\/chat\/completions/, "fournisseurs compatibles OpenAI conservés");
});

test("la chaîne de déploiement Railway reste en place", () => {
  const railway = read("railway.toml");
  assert.match(railway, /builder\s*=\s*"DOCKERFILE"/);
  assert.match(railway, /healthcheckPath\s*=\s*"\/"/);
  const docker = read("Dockerfile");
  assert.match(docker, /CMD \["node", "server\.js"\]/);
  assert.match(docker, /ENV HOSTNAME=0\.0\.0\.0/);
  const config = read("next.config.ts");
  assert.match(config, /STANDALONE_OUTPUT/, "le mode autonome doit rester activable");
});

test("les variables de détection hors-Vercel ne sont pas supprimées", () => {
  // `VERCEL_ENV` n'est plus une dépendance : sa présence vaut preuve que la
  // détection « production » garde son repli hors plateforme (audit sécurité).
  assert.match(read("src/lib/server-secret.ts"), /VERCEL_ENV/);
  assert.match(read("src/lib/csrf.ts"), /VERCEL_URL|RAILWAY_PUBLIC_DOMAIN|SITE_URL/);
  assert.match(read("scripts/hosting-production.test.mjs"), /hors[- ]Vercel/);
});
