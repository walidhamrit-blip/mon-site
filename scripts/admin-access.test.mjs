import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  ACCESS_EVENT_LIMIT,
  ACCESS_WINDOW_DAYS,
  ADMIN_SESSION_TTL_DAYS,
  accessCounters,
  accessEventMeta,
  fingerprintBadge,
  sessionRevocationState,
  utcStamp,
} from "../src/lib/admin-access.ts";
import { analyse, pageViolations } from "./helpers/admin-guard-scan.mjs";

const panel = "src/app/admin/(panel)/";
const page = readFileSync(panel + "acces/page.tsx", "utf8");
const nav = readFileSync(panel + "admin-nav.tsx", "utf8");
const security = readFileSync("src/lib/admin-security.ts", "utf8");
const analytics = readFileSync("src/lib/analytics.ts", "utf8");

const NOW = new Date("2026-12-22T12:00:00Z");
const event = (over) => ({
  id: 1,
  createdAt: NOW,
  eventType: "login_success",
  ip: null,
  fingerprint: null,
  details: null,
  ...over,
});

/* ------------------------------------------------------------------ */
/* La page /admin/acces                                               */
/* ------------------------------------------------------------------ */

test("la page /admin/acces existe et figure dans le menu", () => {
  assert.ok(existsSync(panel + "acces/page.tsx"));
  assert.match(nav, /href: "\/admin\/acces", label: "Accès & trafic"/);
  assert.match(page, /export const dynamic = "force-dynamic"/);
  assert.match(page, /robots: \{ index: false, follow: false \}/);
});

test("la page est strictement en lecture seule", () => {
  assert.doesNotMatch(page, /db\s*\.\s*(insert|update|delete|execute)\b/);
  assert.doesNotMatch(page, /"use server"|useActionState|<form/);
  assert.match(page, /listRecentAdminAccessEvents/);
  assert.match(page, /listAdminAccessEventsSince/);
  assert.match(page, /adminSessionsRevokedAt/);
  // Aucune colonne sensible n'est sélectionnée.
  assert.doesNotMatch(security, /adminSecurityEvents\.(token|password|cookie)/);
});

test("les compteurs respectent la fenêtre glissante", () => {
  const rows = [
    event({ id: 1, eventType: "login_success", createdAt: new Date("2026-12-22T09:05:00Z") }),
    event({ id: 2, eventType: "login_success", createdAt: new Date("2026-12-20T08:00:00Z") }),
    event({ id: 3, eventType: "login_failed", createdAt: new Date("2026-12-21T08:00:00Z") }),
    event({ id: 4, eventType: "login_rate_limited", createdAt: new Date("2026-12-21T09:00:00Z") }),
    event({ id: 5, eventType: "login_success", createdAt: new Date("2026-12-10T08:00:00Z") }),
    event({ id: 6, eventType: "sessions_revoked", createdAt: new Date("2026-12-22T10:00:00Z") }),
  ];
  const counters = accessCounters(rows, NOW);
  assert.equal(counters.successes, 2, "la connexion hors fenêtre est exclue");
  assert.equal(counters.failures, 1);
  assert.equal(counters.blocked, 1);
  assert.equal(counters.lastSuccessAt?.toISOString(), "2026-12-22T09:05:00.000Z");
  assert.equal(ACCESS_WINDOW_DAYS, 7);
});

test("les identités distinctes combinent IP et empreinte sans les confondre", () => {
  const rows = [
    event({ id: 1, ip: "10.0.0.1", fingerprint: "aaaaaaaaaa" }),
    event({ id: 2, ip: "10.0.0.1", fingerprint: "bbbbbbbbbb" }),
    event({ id: 3, ip: "10.0.0.1", fingerprint: "aaaaaaaaaa" }),
    event({ id: 4, ip: "10.0.0.2", fingerprint: "aaaaaaaaaa" }),
    event({ id: 5, ip: null, fingerprint: null }),
  ];
  assert.equal(accessCounters(rows, NOW).identities, 3);
});

test("l'empreinte affichée est tronquée et jamais inventée", () => {
  assert.equal(fingerprintBadge(null), "non calculée");
  assert.equal(fingerprintBadge("0123456789abcdef"), "0123456789");
});

test("les libellés d'événements couvrent le journal réel", () => {
  assert.deepEqual(accessEventMeta("login_success"), { label: "Connexion réussie", tone: "ok" });
  assert.equal(accessEventMeta("login_failed").tone, "alert");
  assert.equal(accessEventMeta("login_rate_limited").tone, "warn");
  assert.equal(accessEventMeta("sessions_revoked").tone, "warn");
  assert.equal(accessEventMeta("supplier_balance_spent").tone, "neutral");
  assert.deepEqual(accessEventMeta("type_inconnu"), {
    label: "Événement de sécurité",
    tone: "neutral",
  });
  // Les types réellement émis vivent dans admin-security.ts (révocation) et
  // dans actions.ts (connexion) : on vérifie l'ensemble, pas un seul fichier.
  const emissions = [security, readFileSync("src/app/admin/actions.ts", "utf8")].join("\n");
  for (const type of ["login_failed", "login_rate_limited", "sessions_revoked"]) {
    assert.match(emissions, new RegExp(`"${type}"`), `${type} doit être émis par le code admin`);
    assert.notEqual(accessEventMeta(type).label, "Événement de sécurité");
  }
});

test("la révocation globale est datée en UTC, sans dépendre du fuseau du serveur", () => {
  assert.deepEqual(sessionRevocationState(null), {
    revoked: false,
    label: "Aucune révocation globale",
  });
  const state = sessionRevocationState(new Date("2026-12-22T09:05:00Z"));
  assert.equal(state.revoked, true);
  assert.equal(state.label, "Révocation globale le 22/12/2026 à 09:05 UTC");
  assert.equal(utcStamp(new Date("2026-01-02T03:04:00Z")), "02/01/2026 à 03:04 UTC");
});

test("la durée annoncée dans la page est celle du jeton réel", () => {
  const token = readFileSync("src/lib/session-token.ts", "utf8");
  assert.match(token, /const SESSION_MS = 7 \* 24 \* 60 \* 60 \* 1000;/);
  assert.equal(ADMIN_SESSION_TTL_DAYS, 7);
  assert.match(page, /ADMIN_SESSION_TTL_DAYS\} jours/);
});

test("la page ne promet ni session en direct ni chiffre de trafic inventé", () => {
  assert.match(page, /Pas de «\s*session en direct »/);
  assert.match(page, /connexions horodatées/i);
  assert.match(page, /pas de compte client/i);
  assert.match(page, /aucun service de\s+mesure externe/i);
  assert.match(page, /ne les estime pas/);
  assert.doesNotMatch(page, /Visiteurs? en (direct|ligne)/i);
  assert.doesNotMatch(page, /\d+\s*visiteurs?/i);
  assert.equal(ACCESS_EVENT_LIMIT, 50);
});

test("les événements de parcours décrits sont exactement ceux envoyés", () => {
  const declared = [...analytics.matchAll(/name:\s*"([a-z_]+)"/g)].map((match) => match[1]).sort();
  const described = [...page.matchAll(/name: "([a-z_]+)", label:/g)].map((match) => match[1]).sort();
  assert.deepEqual(described, declared);
});

/* ------------------------------------------------------------------ */
/* Contrôle structurel des pages du panneau                          */
/* ------------------------------------------------------------------ */

const ALIAS_PAGES = new Set(["codes/page.tsx", "creation-sites/page.tsx"]);
const PUBLIC_PAGES = new Set(["login/page.tsx"]);

function panelPages() {
  return readdirSync(panel, { recursive: true })
    .map((entry) => String(entry).replaceAll("\\", "/"))
    .filter((entry) => entry.endsWith("page.tsx"))
    .sort();
}

test("chaque page du panneau se garde AVANT toute lecture de données", () => {
  // Le `redirect()` du layout ne suffit pas : Next sérialise les enfants dans
  // la charge RSC avant que l'erreur de redirection ne se propage, donc une
  // page non gardée livre ses données à un visiteur anonyme (constaté sur
  // /admin/leads : nom + e-mail lisibles sans cookie).
  const pages = panelPages();
  assert.ok(pages.length >= 24, `pages trouvées : ${pages.length}`);

  const problems = [];
  for (const entry of pages) {
    if (ALIAS_PAGES.has(entry) || PUBLIC_PAGES.has(entry)) continue;
    const source = readFileSync(panel + entry, "utf8");
    const report = analyse(source, { filename: entry });
    const violations = pageViolations(report.defaultExport);
    if (report.moduleScopeDataCalls.length > 0) {
      violations.push(`lecture au niveau module : ${report.moduleScopeDataCalls.map((c) => c.text).join(", ")}`);
    }
    if (violations.length > 0) problems.push(`${entry} → ${violations.join(" ; ")}`);
  }
  assert.deepEqual(problems, [], problems.join("\n"));
});

test("le layout du panneau garde avant de rendre ses enfants", () => {
  const source = readFileSync(panel + "layout.tsx", "utf8");
  const report = analyse(source, { filename: "layout.tsx" });
  assert.deepEqual(pageViolations(report.defaultExport), []);
});

test("le layout racine de /admin ne lit aucune donnée", () => {
  const source = readFileSync("src/app/admin/layout.tsx", "utf8");
  const report = analyse(source, { filename: "layout.tsx" });
  assert.deepEqual(report.moduleScopeDataCalls, []);
  for (const fn of report.functions) assert.deepEqual(fn.dataCalls, [], fn.name);
  if (report.defaultExport) assert.deepEqual(report.defaultExport.dataCalls, []);
});

test("la page de connexion reste publique mais ne lit aucune donnée", () => {
  const source = readFileSync("src/app/admin/login/page.tsx", "utf8");
  const report = analyse(source, { filename: "login/page.tsx" });
  const info = report.defaultExport;
  assert.ok(info, "export par défaut attendu");
  assert.equal(info.guardStart, null, "la connexion ne doit pas exiger de session");
  assert.deepEqual(info.dataCalls, []);
  assert.match(source, /isAdminAuthenticated\(\)/);
});

test("les alias redirigent immédiatement, sans lire de données", () => {
  for (const entry of ALIAS_PAGES) {
    const source = readFileSync(panel + entry, "utf8");
    const report = analyse(source, { filename: entry });
    const info = report.defaultExport;
    assert.ok(info, `${entry} : export par défaut attendu`);
    assert.match(String(info.firstStatement), /^redirect\("\/admin\/media"\)/, entry);
    assert.deepEqual(info.dataCalls, [], entry);
    assert.deepEqual(report.moduleScopeDataCalls, [], entry);
    // Aucun import de la base ni du magasin de contenu.
    assert.doesNotMatch(source, /from "@\/db"|from "@\/lib\/store"/, entry);
  }
});

/* ------------------------------------------------------------------ */
/* Server Actions                                                     */
/* ------------------------------------------------------------------ */

// Exceptions documentées : elles ne peuvent pas exiger de session, mais
// doivent prouver une autre protection et n'accéder à aucune donnée avant.
const ACTION_EXCEPTIONS = new Set(["login", "logout", "emergencyRevokeAdminSessions"]);

test("chaque Server Action admin s'authentifie avant d'agir", () => {
  const path = "src/app/admin/actions.ts";
  const source = readFileSync(path, "utf8");
  const report = analyse(source, { filename: "actions.ts" });
  const actions = report.functions.filter((fn) => fn.isAsync);
  assert.ok(actions.length >= 39, `actions async trouvées : ${actions.length}`);

  const problems = [];
  for (const action of actions) {
    const body = source.slice(action.bodyStart, action.bodyEnd);
    if (!ACTION_EXCEPTIONS.has(action.name)) {
      if (action.firstStatement !== "await requireAdmin();") {
        problems.push(`${action.name} → première instruction : ${action.firstStatement}`);
      }
      if (action.dataCallsBeforeGuard.length > 0) {
        problems.push(`${action.name} → lecture avant le garde`);
      }
      continue;
    }
    if (action.name === "login") {
      // Anti-force-brute puis mot de passe, avant toute émission de jeton.
      assert.match(body, /adminLoginGate\(/, "login doit vérifier le blocage persistant");
      assert.match(body, /checkRateLimitHeaders\(/, "login doit limiter la fréquence");
      assert.match(body, /checkPassword\(/, "login doit vérifier le mot de passe");
      assert.ok(body.indexOf("checkPassword(") < body.indexOf("createSessionToken("), "aucun jeton avant le mot de passe");
    }
    if (action.name === "emergencyRevokeAdminSessions") {
      assert.match(body, /checkRateLimitHeaders\(/);
      assert.match(body, /checkPassword\(/);
      assert.ok(body.indexOf("checkPassword(") < body.indexOf("revokeAllAdminSessions("), "aucune révocation avant le mot de passe");
    }
    if (action.name === "logout") {
      assert.deepEqual(action.dataCalls, [], "logout ne touche qu'aux cookies");
    }
  }
  assert.deepEqual(problems, [], problems.join("\n"));
});

/* ------------------------------------------------------------------ */
/* Route handlers administratifs                                      */
/* ------------------------------------------------------------------ */

const GUARD_NAMES = ["requireAdmin", "isAdminAuthenticated"];
const HANDLER_NAMES = /^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)$/;

function routeFiles() {
  const files = [];
  const collect = (dir) => {
    for (const entry of readdirSync(dir, { recursive: true })) {
      const rel = String(entry).replaceAll("\\", "/");
      if (rel.endsWith("route.ts")) files.push(`${dir}/${rel}`);
    }
  };
  collect("src/app/api/admin");
  collect("src/app/admin");
  return [...new Set(files)].sort();
}

test("chaque route handler admin authentifie avant de lire", () => {
  const files = routeFiles();
  assert.ok(files.length >= 17, `routes trouvées : ${files.length}`);
  assert.ok(files.some((file) => file.endsWith("/leads/export/route.ts")), "export des demandes couvert");

  const problems = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const report = analyse(source, { filename: file, guardNames: GUARD_NAMES });
    assert.deepEqual(report.moduleScopeDataCalls, [], `${file} : lecture au niveau module`);
    const handlers = report.functions.filter((fn) => HANDLER_NAMES.test(fn.name));
    if (handlers.length === 0) problems.push(`${file} → aucun handler HTTP exporté`);
    for (const handler of handlers) {
      if (handler.guardStart === null) {
        // Une méthode retirée (stub 405) ne touche à rien : elle doit le dire
        // explicitement et n'exécuter aucune lecture.
        const retired = handler.dataCalls.length === 0 && /method_not_allowed/.test(source);
        if (!retired) problems.push(`${file} ${handler.name} → aucun garde`);
      }
      if (handler.dataCallsBeforeGuard.length > 0) {
        problems.push(`${file} ${handler.name} → lecture avant le garde`);
      }
    }
    // Refus explicite : 401/403 pour un handler qui teste le cookie, ou
    // redirection vers la connexion quand il passe par `requireAdmin()`.
    const usesRequireAdmin = /requireAdmin\(/.test(source);
    if (!usesRequireAdmin && !/\b(401|403)\b/.test(source)) {
      problems.push(`${file} → aucun refus explicite`);
    }
  }
  assert.deepEqual(problems, [], problems.join("\n"));
});

test("l'export CSV des demandes se garde avant d'imposer sa limite de débit", () => {
  const source = readFileSync(panel + "leads/export/route.ts", "utf8");
  const report = analyse(source, { filename: "export/route.ts", guardNames: GUARD_NAMES });
  const handler = report.functions.find((fn) => fn.name === "GET");
  assert.ok(handler, "GET attendu");
  assert.equal(handler.firstStatement, "await requireAdmin();");
  assert.deepEqual(handler.dataCallsBeforeGuard, []);
  assert.ok(source.indexOf("requireAdmin()") < source.indexOf("checkRateLimit("), "garde avant la limite");
  assert.match(source, /Cache-Control",\s*"no-store|"Cache-Control": "no-store"/);
});

/* ------------------------------------------------------------------ */
/* Le détecteur détecte réellement les régressions (mutations)        */
/* ------------------------------------------------------------------ */

const LEADS_PAGE = "src/app/admin/(panel)/leads/page.tsx";
const LEADS_SOURCE = readFileSync(LEADS_PAGE, "utf8");

test("mutation : retirer le garde d'une page est détecté", () => {
  assert.deepEqual(pageViolations(analyse(LEADS_SOURCE, { filename: "leads.tsx" }).defaultExport), []);
  const mutated = LEADS_SOURCE.replace("  await requireAdmin();\n", "");
  assert.notEqual(mutated, LEADS_SOURCE, "la mutation doit s'appliquer");
  const violations = pageViolations(analyse(mutated, { filename: "leads.tsx" }).defaultExport);
  assert.ok(violations.some((v) => v.includes("absent")), violations.join(" ; "));
});

test("mutation : déplacer le garde après une lecture est détecté", () => {
  const mutated = LEADS_SOURCE.replace(
    "  await requireAdmin();",
    "  const probe = await ensureSchema();\n  await requireAdmin();",
  );
  assert.notEqual(mutated, LEADS_SOURCE);
  const violations = pageViolations(analyse(mutated, { filename: "leads.tsx" }).defaultExport);
  assert.ok(violations.some((v) => v.includes("lecture avant le garde")), violations.join(" ; "));
});

test("mutation : une nouvelle page admin sans garde est détectée", () => {
  const synthetic = `import { db } from "@/db";
import { leads } from "@/db/schema";

export default async function Page() {
  const rows = await db.select().from(leads);
  return null;
}
`;
  const violations = pageViolations(analyse(synthetic, { filename: "nouvelle/page.tsx" }).defaultExport);
  assert.ok(violations.length > 0);
  assert.ok(violations.some((v) => v.includes("absent")), violations.join(" ; "));
});

test("mutation : une action ou une route sans garde est détectée", () => {
  const action = `export async function deleteEverything(id: number) {
  await db.delete(leads);
  return { ok: true };
}
`;
  const report = analyse(action, { filename: "actions.ts" });
  const fn = report.functions[0];
  assert.notEqual(fn.firstStatement, "await requireAdmin();");
  assert.ok(fn.dataCalls.length > 0);

  const route = `export async function GET() {
  const rows = await db.select().from(leads);
  return Response.json(rows);
}
`;
  const routeReport = analyse(route, { filename: "route.ts", guardNames: GUARD_NAMES });
  assert.equal(routeReport.functions[0].guardStart, null);
  assert.ok(routeReport.functions[0].dataCallsBeforeGuard.length > 0);
});

test("mutation : un garde placé seulement dans un commentaire ne compte pas", () => {
  const synthetic = `export default async function Page() {
  // await requireAdmin();
  const rows = await db.select().from(leads);
  return null;
}
`;
  const violations = pageViolations(analyse(synthetic, { filename: "page.tsx" }).defaultExport);
  assert.ok(violations.some((v) => v.includes("absent")), violations.join(" ; "));
});
