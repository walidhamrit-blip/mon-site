#!/usr/bin/env node
/**
 * Diagnostic de mise en service — `npm run doctor`
 *
 * Vérifie, avant déploiement, tout ce qui est nécessaire pour que le site
 * quitte le mode « dégradé » (réglages non persistés, réservations
 * impossibles) :
 *   1. PostgreSQL   — connexion réelle + tables attendues ;
 *   2. Admin        — mot de passe et secret de session ;
 *   3. NOWPayments  — clé réellement acceptée (GET /currencies) ;
 *   4. E-mails      — facultatif.
 *
 * Aucun secret n'est affiché : seuls des booléens, codes HTTP et messages
 * d'erreur sont imprimés.
 */

import { existsSync } from "node:fs";
import dotenv from "dotenv";
import pg from "pg";

// .env.local est prioritaire, puis .env.production (hébergement classique :
// Docker/VPS — voir docs/hebergement-hors-vercel.md), puis .env ; les
// variables déjà exportées dans le shell restent prioritaires sur les trois
// (comportement de dotenv).
for (const file of [".env.local", ".env.production", ".env"]) {
  if (existsSync(file)) dotenv.config({ path: file, quiet: true });
}

const results = [];
const ok = (label, detail = "") => results.push({ level: "ok", label, detail });
const warn = (label, detail = "") =>
  results.push({ level: "warn", label, detail });
const fail = (label, detail = "") =>
  results.push({ level: "fail", label, detail });

function section(title) {
  console.log(`\n── ${title} ${"─".repeat(Math.max(0, 58 - title.length))}`);
}

/* ───────────────────────────── 1. PostgreSQL ───────────────────────────── */

section("PostgreSQL (réglages, demandes, paiements)");
const databaseUrl = process.env.DATABASE_URL?.trim();

if (!databaseUrl) {
  fail(
    "DATABASE_URL absente",
    "Créez une base PostgreSQL (Neon, Supabase ou Vercel Postgres), puis ajoutez sa chaîne de connexion dans .env.local / les variables Vercel.",
  );
} else {
  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10_000,
    ssl: /sslmode=disable/i.test(databaseUrl) ? false : undefined,
  });
  try {
    await client.connect();
    await client.query("select 1");
    ok("Connexion PostgreSQL", new URL(databaseUrl).host);

    const { rows } = await client.query(
      `select tablename from pg_tables
        where schemaname = 'public'
          and tablename = any($1::text[])`,
      [["leads", "settings", "orders"]],
    );
    const existing = new Set(rows.map((row) => row.tablename));
    const missing = ["leads", "settings", "orders"].filter(
      (t) => !existing.has(t),
    );
    if (missing.length === 0) {
      ok("Tables présentes", "leads, settings, orders");
    } else {
      warn(
        `Tables manquantes : ${missing.join(", ")}`,
        "Elles sont créées automatiquement au premier chargement du site (ensureSchema). Ouvrez /admin une fois, puis relancez ce diagnostic.",
      );
    }

    // File de livraison : une commande payée qui attend un retry ou une
    // revue manuelle doit être VISIBLE avant de déployer. Aucune requête
    // n'achète quoi que ce soit ici (lecture seule).
    const { rows: queueRows } = await client.query(
      `select status, count(*)::int as count
         from delivery_jobs
        group by status`,
    ).catch(() => ({ rows: [] }));
    if (queueRows.length === 0) {
      warn(
        "File de livraison vide ou absente",
        "Normale sur une base neuve : les tables sont créées au premier chargement (ensureSchema).",
      );
    } else {
      const counts = Object.fromEntries(
        queueRows.map((row) => [row.status, Number(row.count)]),
      );
      const stalled = (counts.dead_letter ?? 0) + (counts.queued ?? 0);
      if (stalled > 0) {
        warn(
          `File de livraison : ${stalled} job(s) à traiter`,
          `queued=${counts.queued ?? 0}, processing=${counts.processing ?? 0}, dead_letter=${counts.dead_letter ?? 0}. Voir /admin/digital/orders et les alertes Telegram.`,
        );
      } else {
        ok(
          "File de livraison saine",
          `done=${counts.done ?? 0}, failed=${counts.failed ?? 0}`,
        );
      }
    }
  } catch (error) {
    fail(
      "Base injoignable",
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    await client.end().catch(() => {});
  }
}

/* ──────────────────────────────── 2. Admin ─────────────────────────────── */

section("Panneau d'administration");
const adminPassword = process.env.ADMIN_PASSWORD?.trim();
const sessionSecret = process.env.SESSION_SECRET?.trim();

if (!adminPassword) {
  fail(
    "ADMIN_PASSWORD absente",
    "Sans elle, /admin/login reste fermé. Choisissez un mot de passe long et aléatoire.",
  );
} else if (adminPassword.length < 10) {
  warn("ADMIN_PASSWORD courte", "10 caractères minimum recommandés.");
} else {
  ok("ADMIN_PASSWORD définie");
}

if (!sessionSecret) {
  warn(
    "SESSION_SECRET absente",
    "La session sera signée avec ADMIN_PASSWORD. Recommandé : `openssl rand -hex 32`.",
  );
} else if (sessionSecret === adminPassword) {
  warn(
    "SESSION_SECRET identique à ADMIN_PASSWORD",
    "Utilisez deux secrets distincts.",
  );
} else {
  ok("SESSION_SECRET défini");
}

/* ───────────────────────────── 3. NOWPayments ──────────────────────────── */

section("NOWPayments (acompte 1 $ et paiements)");
const sandbox =
  (process.env.NOWPAYMENTS_SANDBOX ?? "")
    .replace(/["'\s]/g, "")
    .toLowerCase() === "true" ||
  (process.env.NOWPAYMENTS_SANDBOX ?? "").trim() === "1";
const apiKey = (process.env.NOWPAYMENTS_API_KEY ?? "").replace(/["'\s]/g, "");
const apiBase = (
  process.env.NOWPAYMENTS_API_BASE?.trim() ||
  (sandbox
    ? "https://api-sandbox.nowpayments.io/v1"
    : "https://api.nowpayments.io/v1")
).replace(/\/+$/, "");

if (!apiKey) {
  fail(
    "NOWPAYMENTS_API_KEY absente",
    "Sans clé, /api/payments/reserve répond `gateway_not_configured` (503). Créez un compte NOWPayments puis Settings → API keys.",
  );
} else {
  try {
    const response = await fetch(`${apiBase}/currencies`, {
      method: "GET",
      headers: { "x-api-key": apiKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      ok(
        "Clé API acceptée",
        sandbox ? "environnement sandbox" : "environnement production",
      );
    } else {
      const body = (await response.text().catch(() => "")).slice(0, 200);
      fail(
        `Clé API refusée (HTTP ${response.status})`,
        `${body || "réponse vide"} — vérifiez que la clé correspond à l'environnement (sandbox ↔ NOWPAYMENTS_SANDBOX=true) et qu'il s'agit bien de la clé API, pas du secret IPN.`,
      );
    }
  } catch (error) {
    fail(
      "Passerelle NOWPayments injoignable",
      error instanceof Error ? error.message : String(error),
    );
  }

  if (!process.env.NOWPAYMENTS_IPN_SECRET?.trim()) {
    warn(
      "NOWPAYMENTS_IPN_SECRET absente",
      "Le secret IPN retombe sur la clé API. Recommandé : Settings → IPN → copier le secret.",
    );
  } else {
    ok("NOWPAYMENTS_IPN_SECRET défini");
  }

  const siteUrl = process.env.SITE_URL?.trim();
  if (!siteUrl) {
    warn(
      "SITE_URL absente",
      "Les retours succès/annulation et l'IPN utiliseront l'URL par défaut du site. Renseignez le domaine public.",
    );
  } else {
    ok("SITE_URL défini", siteUrl.replace(/\/+$/, ""));
  }

  if (sandbox) {
    warn(
      "Mode sandbox actif",
      "Les paiements sont des tests. Pour encaisser réellement : clé de production + NOWPAYMENTS_SANDBOX vide/false.",
    );
  }
}

/* ───────────────────── 4. FazerCards (fournisseur principal) ────────── */

section("FazerCards (fournisseur principal de codes)");
const fazercardsKey = (process.env.FAZERCARDS_API_KEY ?? "").replace(/["'\s]/g, "");
const fazercardsBase = (
  process.env.FAZERCARDS_API_BASE?.trim() || "https://api.fzr.cards/api/v2"
).replace(/\/+$/, "");

if (!fazercardsKey) {
  warn(
    "FAZERCARDS_API_KEY absente",
    "Les produits du catalogue FazerCards (fzr-…) refuseront la vente. Clé : reseller.fazercards.com → Profile → API key.",
  );
} else {
  if (!fazercardsKey.startsWith("fc_")) {
    warn(
      "FAZERCARDS_API_KEY ne ressemble pas à une clé FazerCards",
      "Une clé valide commence par « fc_ ». Vérifiez qu'il ne s'agit pas du secret webhook ou d'un identifiant tronqué.",
    );
  }
  try {
    // /balance est authentifié : c'est la seule sonde qui prouve que la clé
    // est acceptée, sans créer de commande ni débiter le portefeuille.
    const res = await fetch(`${fazercardsBase}/balance`, {
      headers: { "X-API-Key": fazercardsKey, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 200);
      fail(
        `Clé FazerCards refusée (HTTP ${res.status})`,
        body || "réponse vide — clé révoquée, tronquée, ou recopiée avec des guillemets.",
      );
    } else {
      const data = await res.json().catch(() => ({}));
      const amount = Number(data.usd ?? data.balance?.usd ?? data.balance ?? 0);
      ok(
        "Connexion FazerCards acceptée",
        Number.isFinite(amount)
          ? `solde ${amount.toFixed(2)} USD`
          : "clé valide (solde non communiqué)",
      );
      if (Number.isFinite(amount) && amount <= 0) {
        warn(
          "Solde FazerCards à 0",
          "Aucun achat automatique ne peut aboutir : créditez le portefeuille (USDT-TRC20, Binance Pay…) avant d'ouvrir la vente.",
        );
      }
    }
  } catch (error) {
    warn(
      "FazerCards injoignable",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/*
 * La clé qui chiffre les codes doit être distincte de la clé de session :
 * sinon renouveler SESSION_SECRET (geste d'incident courant) rend illisibles
 * tous les codes déjà stockés — sans erreur visible, le déchiffrement renvoie
 * simplement une liste vide. Voir docs/chiffrement-codes.md.
 */
if (!process.env.DIGITAL_CODES_SECRET?.trim() && !sessionSecret) {
  warn(
    "DIGITAL_CODES_SECRET absent",
    "Définissez DIGITAL_CODES_SECRET (ou SESSION_SECRET) pour chiffrer les codes livrés en base.",
  );
} else if (!process.env.DIGITAL_CODES_SECRET?.trim()) {
  warn(
    "Repli sur SESSION_SECRET",
    "Les codes livrés sont chiffrés par la clé de session : renouveler SESSION_SECRET les rendrait illisibles. Définissez DIGITAL_CODES_SECRET (openssl rand -hex 32), puis lancez `npm run codes:rotate`.",
  );
} else {
  ok("Chiffrement des codes", "DIGITAL_CODES_SECRET");
  if (process.env.DIGITAL_CODES_DROP_LEGACY_FALLBACK?.trim() !== "true") {
    warn(
      "Repli de session encore actif",
      "DIGITAL_CODES_SECRET est défini, mais les codes stockés avant la séparation restent chiffrés par SESSION_SECRET. Lancez `npm run codes:rotate` (simulation puis --apply), vérifiez « 0 ligne à migrer », puis DIGITAL_CODES_DROP_LEGACY_FALLBACK=true.",
    );
  }
}

/* ─────────────────────────────── 5. E-mails ────────────────────────────── */

section("E-mails de confirmation (facultatif)");
if (process.env.RESEND_API_KEY?.trim()) {
  ok("Resend configuré");
} else if (process.env.SMTP_HOST?.trim()) {
  ok("SMTP configuré", process.env.SMTP_HOST.trim());
} else {
  warn(
    "Aucun fournisseur d'e-mail",
    "Les demandes restent enregistrées, mais aucune confirmation n'est envoyée. Ajoutez RESEND_API_KEY ou SMTP_HOST.",
  );
}

/* ───────────────────────── SEO & Référencement IA ───────────────────────── */

section("SEO & Référencement IA (facultatif)");

const googleEmail = process.env.GOOGLE_INDEXING_CLIENT_EMAIL?.trim();
const googleKey = process.env.GOOGLE_INDEXING_PRIVATE_KEY?.trim();
if (googleEmail && googleKey) {
  const normalizedKey = googleKey.replace(/\\n/g, "\n");
  if (/BEGIN [A-Z ]*PRIVATE KEY/.test(normalizedKey)) {
    ok(
      "Google Search Console (soumission sitemap)",
      `${googleEmail} — propriété ${process.env.GOOGLE_INDEXING_SITE_URL?.trim() || "domaine par défaut"}`,
    );
  } else {
    warn(
      "Clé Google au format inattendu",
      "GOOGLE_INDEXING_PRIVATE_KEY doit contenir une clé PEM (BEGIN PRIVATE KEY). Les sauts de ligne littéraux \\n sont acceptés.",
    );
  }
} else {
  warn(
    "Google Search Console non configuré",
    "La soumission automatique du sitemap est désactivée (le ping Google historique n'existe plus). IndexNow (Bing, Yandex, ChatGPT Search) reste actif. Ajoutez GOOGLE_INDEXING_CLIENT_EMAIL + GOOGLE_INDEXING_PRIVATE_KEY pour l'activer.",
  );
}

if (process.env.OPENAI_API_KEY?.trim()) {
  ok("Assistant SEO IA (OpenAI) configuré");
} else {
  warn(
    "Assistant SEO IA désactivé",
    "Facultatif : la génération de métadonnées utilise le gabarit optimisé local. Ajoutez OPENAI_API_KEY pour activer la rédaction IA.",
  );
}

if (!process.env.INDEXNOW_KEY?.trim()) {
  ok("IndexNow", "clé par défaut intégrée (public/496dc…txt)");
}

/* ──────────────────────────────── Résumé ───────────────────────────────── */

const failures = results.filter((r) => r.level === "fail");
const warnings = results.filter((r) => r.level === "warn");

console.log("\n── Résumé " + "─".repeat(49));
for (const { level, label, detail } of results) {
  const mark = level === "ok" ? "✓" : level === "warn" ? "!" : "✗";
  console.log(`${mark} ${label}`);
  if (detail) console.log(`   ${detail}`);
}

console.log(
  `\n${failures.length} bloquant(s), ${warnings.length} avertissement(s).`,
);
if (failures.length === 0) {
  console.log(
    "Tout est prêt. Vérifiez aussi /api/health après déploiement (ok:true).",
  );
} else {
  console.log(
    "Corrigez les points ✗ ci-dessus, puis relancez `npm run doctor`.",
  );
}

process.exitCode = failures.length > 0 ? 1 : 0;
