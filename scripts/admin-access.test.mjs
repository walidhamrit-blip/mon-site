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
  // Deux portes, volontairement : le layout redirige, mais ses enfants sont
  // sérialisés avant que le `redirect()` ne se propage — la page doit donc se
  // garder elle-même pour ne rien envoyer à un visiteur non authentifié.
  assert.match(page, /await requireAdmin\(\);/);
  assert.match(readFileSync(panel + "layout.tsx", "utf8"), /await requireAdmin\(\);/);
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
  // Chaque type écrit par `admin-security.ts` doit avoir un libellé.
  for (const type of ["login_failed", "login_rate_limited", "sessions_revoked"]) {
    assert.match(security, new RegExp(`"${type}"`));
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
  assert.match(page, /Vercel Web Analytics/);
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

test("chaque page du panneau se garde elle-même avant de lire la base", () => {
  // Le `redirect()` du layout ne suffit pas : Next sérialise les enfants dans
  // la charge RSC avant que l'erreur de redirection ne se propage, donc une
  // page non gardée livre ses données à un visiteur anonyme. Constaté sur
  // /admin/leads (nom + e-mail d'une demande lisibles sans cookie).
  const aliases = new Set(["codes/page.tsx", "creation-sites/page.tsx"]);
  const pages = readdirSync(panel, { recursive: true })
    .map((entry) => String(entry).replaceAll("\\", "/"))
    .filter((entry) => entry.endsWith("page.tsx"));

  assert.ok(pages.length >= 20, `pages trouvées : ${pages.length}`);
  for (const entry of pages) {
    if (aliases.has(entry)) continue;
    const source = readFileSync(panel + entry, "utf8");
    assert.match(source, /await requireAdmin\(\);/, `${entry} doit appeler requireAdmin()`);
  }
  // Les deux alias ne lisent rien : ils redirigent immédiatement.
  for (const alias of aliases) {
    const source = readFileSync(panel + alias, "utf8");
    assert.doesNotMatch(source, /from "@\/db"|from "@\/lib\/store"/);
    assert.match(source, /redirect\("\/admin\/media"\)/);
  }
  assert.match(readFileSync(panel + "layout.tsx", "utf8"), /await requireAdmin\(\);/);
});
