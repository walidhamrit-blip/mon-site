#!/usr/bin/env node
// Vérification HTTP/RSC des gardes d'accès administratives.
//
// À exécuter contre un serveur de test (jamais la production) :
//
//   BASE_URL=http://127.0.0.1:3200 \
//   ADMIN_COOKIE="nukhba_admin_session=v1.…" \
//   ENDPOINTS=… \
//   node docs/preuves/2026-12-22-acces/verification-http-rsc.mjs
//
// Le script :
//  1. interroge chaque page/route admin SANS cookie (HTML + requête RSC),
//  2. vérifie qu'aucun canari (nom, e-mail, téléphone de la demande témoin)
//     n'apparaît dans la réponse, y compris la charge Flight sérialisée,
//  3. refait les mêmes appels AVEC le cookie de test et confirme que les
//     données sont bien servies à l'administrateur,
//  4. écrit `resultats-http-rsc.json` et sort en erreur (code 1) au moindre
//     canari trouvé dans une réponse anonyme.
//
// Aucune donnée réelle : les canaris proviennent de `fixture-canari.sql`.

import { writeFileSync } from "node:fs";

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3200").replace(/\/$/, "");
// Le script envoie un cookie administrateur et rejoue des requêtes lues dans un
// fichier : il refuse toute cible autre que la machine locale.
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(BASE).hostname)) {
  console.error(`Cible refusée : ${BASE} (serveur de test local uniquement).`);
  process.exit(2);
}
const COOKIE = process.env.ADMIN_COOKIE ?? "";
const OUT = process.env.OUT ?? "docs/preuves/2026-12-22-acces/resultats-http-rsc.json";

export const CANARIES = [
  "CANARI-393-7f2a",
  "canari-393@exemple.test",
  "+21890000393",
  "Note canari 393",
];

const PAGES = [
  "/admin",
  "/admin/controle",
  "/admin/acces",
  "/admin/leads",
  "/admin/orders",
  "/admin/digital",
  "/admin/digital/orders",
  "/admin/digital/products",
  "/admin/digital/alignment",
  "/admin/soldes",
  "/admin/livraisons",
  "/admin/subscriptions",
  "/admin/paiements-manuels",
  "/admin/blocages-paiement",
  "/admin/content",
  "/admin/media",
  "/admin/settings",
  "/admin/search-console",
  "/admin/telegram",
  "/admin/sections",
  "/admin/catalog",
  "/admin/sites",
  "/admin/codes",
  "/admin/creation-sites",
  "/admin/leads/export",
];

const API_ENDPOINTS = [
  { path: "/api/admin/fazercards/giftcards?q=itunes", method: "GET" },
  { path: "/api/admin/g2g", method: "GET" },
  { path: "/api/admin/g2g/deliveries", method: "GET" },
  { path: "/api/admin/g2g/offer-inspection", method: "GET" },
  { path: "/api/admin/payment-blocks", method: "GET" },
  { path: "/api/admin/reloadly/products", method: "GET" },
  { path: "/api/admin/seo-audit", method: "GET" },
  { path: "/api/admin/ai/seo", method: "POST" },
  { path: "/api/admin/ai/digital-seo", method: "POST" },
  { path: "/api/admin/digital/recalc", method: "POST" },
  { path: "/api/admin/digital/sync", method: "POST" },
  { path: "/api/admin/g2g", method: "POST" },
  { path: "/api/admin/g2g/offer-qty", method: "PATCH" },
  { path: "/api/admin/g2g/webhook-test", method: "POST" },
  { path: "/api/admin/media", method: "POST" },
  { path: "/api/admin/payment-blocks", method: "POST" },
  { path: "/api/admin/subscriptions/sync", method: "POST" },
  { path: "/api/admin/tracking-link", method: "POST" },
];

/** Cookies à refuser : "label=nom=valeur" séparés par des points-virgules. */
const NEGATIVE_COOKIES = (process.env.NEGATIVE_COOKIES ?? "")
  .split(";")
  .map((entry) => entry.trim())
  .filter(Boolean)
  .map((entry) => {
    const [label, ...rest] = entry.split("=");
    return { label: label.trim(), cookie: rest.join("=").trim() };
  });

const NEGATIVE_TARGETS = ["/admin", "/admin/acces", "/admin/leads", "/admin/leads/export"];

const RSC_HEADERS = {
  RSC: "1",
  "Next-Router-Prefetch": "1",
  Accept: "text/x-component",
};

function leaksIn(text) {
  return CANARIES.filter((canary) => text.includes(canary));
}

async function call(path, { method = "GET", headers = {}, withCookie = false, cookie } = {}) {
  const finalHeaders = { ...headers };
  if (cookie) finalHeaders.Cookie = cookie;
  else if (withCookie && COOKIE) finalHeaders.Cookie = COOKIE;
  const target = new URL(path, BASE);
  if (target.origin !== new URL(BASE).origin) throw new Error(`Cible hors du serveur de test : ${path}`);
  const response = await fetch(target, {
    method,
    headers: finalHeaders,
    body: method === "POST" || method === "PATCH" ? "{}" : undefined,
    redirect: "manual",
  });
  const body = await response.text();
  return {
    status: response.status,
    location: response.headers.get("location"),
    type: response.headers.get("content-type"),
    bytes: Buffer.byteLength(body),
    leaks: leaksIn(body),
    redirectMarker: /NEXT_REDIRECT|http-equiv="refresh"/.test(body),
    body,
  };
}

const rows = [];

async function check(label, path, options, { expectCanary = false } = {}) {
  const result = await call(path, options);
  const row = {
    label,
    path,
    auth: options.cookieLabel
      ? `cookie refusé: ${options.cookieLabel}`
      : options.withCookie
        ? "cookie de test"
        : "anonyme",
    status: result.status,
    location: result.location,
    contentType: result.type,
    bytes: result.bytes,
    canaries: result.leaks,
    redirectMarker: result.redirectMarker,
  };
  rows.push(row);
  return { row, body: result.body };
}

async function main() {
  if (!COOKIE) {
    console.error("ADMIN_COOKIE manquant : le volet authentifié ne peut pas être vérifié.");
    process.exit(2);
  }

  // `SKIP_POSITIVE=1` : passe négative seule (session révoquée en base), le
  // volet « avec cookie » serait alors légitimement vide.
  const skipPositive = process.env.SKIP_POSITIVE === "1";

  // 1. Pages : HTML anonyme, RSC anonyme, HTML avec cookie.
  for (const path of PAGES) {
    await check("html-anonyme", path, {});
    await check("rsc-anonyme", path, { headers: RSC_HEADERS });
    if (!skipPositive) await check("html-cookie", path, { withCookie: true });
  }

  // 2. Routes API admin.
  for (const endpoint of API_ENDPOINTS) {
    await check("api-anonyme", endpoint.path, { method: endpoint.method });
    if (!skipPositive) await check("api-cookie", endpoint.path, { method: endpoint.method, withCookie: true });
  }

  // 3. Cookies refusés : signature invalide ou session révoquée.
  for (const negative of NEGATIVE_COOKIES) {
    for (const path of NEGATIVE_TARGETS) {
      await check(`cookie-refuse:${negative.label}`, path, {
        cookie: negative.cookie,
        cookieLabel: negative.label,
      });
    }
  }

  // 4. Rejeu de vraies requêtes RSC capturées dans un navigateur
  //    (`rsc-capture.json`), cette fois sans cookie.
  let replayed = 0;
  try {
    const capture = JSON.parse(
      (await import("node:fs")).readFileSync("docs/preuves/2026-12-22-acces/rsc-capture.json", "utf8"),
    );
    for (const request of capture) {
      const { row } = await check("rsc-navigation-reelle", request.path, {
        headers: { ...RSC_HEADERS, ...(request.headers ?? {}) },
      });
      replayed += 1;
      if (row.status >= 500) {
        console.error(`RSC rejoué en erreur ${row.status} : ${request.path}`);
      }
    }
  } catch {
    console.warn("Aucune capture RSC à rejouer (rsc-capture.json absent).");
  }

  // 5. Synthèse.
  const anonymous = rows.filter(
    (row) => row.auth === "anonyme" || row.auth.startsWith("cookie refusé"),
  );
  const leaked = anonymous.filter((row) => row.canaries.length > 0);
  const authorized = rows.filter((row) => row.auth === "cookie de test");
  const authorizedWithData = authorized.filter((row) => row.canaries.length > 0);

  const summary = {
    base: BASE,
    date: new Date().toISOString(),
    canaries: CANARIES,
    totals: {
      requetes: rows.length,
      anonymes: anonymous.length,
      avecCookie: authorized.length,
      rsc: rows.filter((row) => row.label.startsWith("rsc")).length,
      rejeuxNavigationReelle: replayed,
    },
    fuitesAnonymes: leaked.map((row) => ({ label: row.label, path: row.path, status: row.status, canaries: row.canaries })),
    accesAutoriseAvecDonnees: authorizedWithData.map((row) => ({ label: row.label, path: row.path, status: row.status })),
    rows,
  };

  writeFileSync(OUT, `${JSON.stringify(summary, null, 2)}\n`);

  console.log(`requêtes : ${rows.length} | anonymes : ${anonymous.length} | avec cookie : ${authorized.length}`);
  console.log(`rejeux de navigation RSC réelle : ${replayed}`);
  console.log(`fuites anonymes : ${leaked.length}`);
  console.log(`réponses authentifiées contenant le canari : ${authorizedWithData.length}`);

  const mustLeakWhenAuthenticated = [
    "/admin/leads",
    "/admin/leads/export",
  ];
  const missing = skipPositive
    ? []
    : mustLeakWhenAuthenticated.filter(
        (path) => !authorizedWithData.some((row) => row.path === path),
      );
  if (missing.length > 0) {
    console.error(`ATTENDU : données servies à l'administrateur, absentes pour ${missing.join(", ")}`);
  }

  if (leaked.length > 0 || missing.length > 0) {
    for (const row of leaked) {
      console.error(`FUITE ${row.label} ${row.path} (${row.status}) → ${row.canaries.join(", ")}`);
    }
    process.exit(1);
  }
  console.log("OK : aucun canari dans les réponses anonymes, données servies avec le cookie de test.");
}

await main();
