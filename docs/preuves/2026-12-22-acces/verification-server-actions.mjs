#!/usr/bin/env node
// Appel anonyme direct des Server Actions du panneau.
//
// Une Server Action est joignable par HTTP dès que son identifiant est connu
// (en-tête `Next-Action`) : la protection ne peut donc venir que du code de
// l'action elle-même. Ce script récupère les identifiants réellement présents
// dans les pages admin, les appelle SANS cookie, puis vérifie que les données
// témoin sont intactes.
//
//   BASE_URL=http://127.0.0.1:3200 ADMIN_COOKIE="nukhba_admin_session=…" \
//   node docs/preuves/2026-12-22-acces/verification-server-actions.mjs
//
// À n'exécuter que contre un serveur de test : les actions visées modifient
// des données.

import { writeFileSync } from "node:fs";

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3200").replace(/\/$/, "");
const COOKIE = process.env.ADMIN_COOKIE ?? "";
const OUT = process.env.OUT ?? "docs/preuves/2026-12-22-acces/resultats-server-actions.json";
const CANARY = "CANARI-393-7f2a";

const SOURCES = [
  "/admin/leads",
  "/admin/orders",
  "/admin/digital/orders",
  "/admin/soldes",
  "/admin/settings",
  "/admin/content",
  "/admin/media",
];

if (!COOKIE) {
  console.error("ADMIN_COOKIE manquant.");
  process.exit(2);
}

const ids = new Map();

// 1. Source de vérité quand elle est disponible : le manifeste des références
//    serveur du build. Il liste toutes les Server Actions compilées, avec la
//    page qui les référence.
try {
  const manifest = JSON.parse(
    (await import("node:fs")).readFileSync(".next/server/server-reference-manifest.json", "utf8"),
  );
  for (const [id, entry] of Object.entries(manifest.node ?? {})) {
    const routes = Object.keys(entry.workers ?? {});
    const admin = routes.find((route) => route.includes("/admin/"));
    if (!admin) continue;
    // Clé du manifeste : "app/admin/(panel)/soldes/page" → route "/admin/soldes".
    const path = `/${admin}`
      .replace(/^\/app/, "")
      .replace("/(panel)", "")
      .replace(/\/page$/, "");
    ids.set(id, path);
  }
} catch {
  console.warn("Manifeste de build absent : extraction depuis le HTML des pages.");
}

// 2. Complément : identifiants présents dans le HTML rendu.
for (const path of SOURCES) {
  const response = await fetch(`${BASE}${path}`, { headers: { Cookie: COOKIE } });
  const html = await response.text();
  for (const match of html.matchAll(/\$ACTION_ID_([0-9a-f]{20,})/g)) {
    if (!ids.has(match[1])) ids.set(match[1], path);
  }
}

console.log(`${ids.size} identifiants d'action (${new Set([...ids.values()]).size} pages) à éprouver.`);

const rows = [];
for (const [id, page] of ids) {
  for (const args of ["[]", "[1]"]) {
    const response = await fetch(`${BASE}${page}`, {
      method: "POST",
      headers: {
        "Next-Action": id,
        "Content-Type": "text/plain;charset=UTF-8",
      },
      body: args,
      redirect: "manual",
    });
    const body = await response.text();
    rows.push({
      action: id.slice(0, 12),
      page,
      args,
      status: response.status,
      actionRedirect: response.headers.get("x-action-redirect"),
      canaryInBody: body.includes(CANARY),
      bodyStart: body.slice(0, 120),
    });
  }
}

// Les données témoin doivent être intactes après ces appels anonymes.
const after = await fetch(`${BASE}/admin/leads`, { headers: { Cookie: COOKIE } });
const afterHtml = await after.text();

const summary = {
  base: BASE,
  date: new Date().toISOString(),
  actionsTestees: ids.size,
  appels: rows.length,
  incidents: rows.filter((row) => row.canaryInBody),
  temoinIntact: afterHtml.includes(CANARY),
  details: rows,
};
writeFileSync(OUT, `${JSON.stringify(summary, null, 2)}\n`);

for (const row of rows) {
  console.log(
    `action ${row.action}… ${row.page} args=${row.args} → ${row.status}` +
      `${row.actionRedirect ? ` (redirect ${row.actionRedirect})` : ""}` +
      `${row.canaryInBody ? " FUITE" : ""}`,
  );
}
console.log(`témoin intact après les appels anonymes : ${summary.temoinIntact}`);

if (summary.incidents.length > 0 || !summary.temoinIntact) {
  console.error("ÉCHEC : une action anonyme a exposé ou modifié des données.");
  process.exit(1);
}
console.log("OK : aucune action anonyme n'a exposé ni modifié de données.");
