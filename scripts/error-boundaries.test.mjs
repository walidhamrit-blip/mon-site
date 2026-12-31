#!/usr/bin/env node
/**
 * Garde-fou des frontières d'erreur.
 *
 * Constat du 18/11/2026 : le dépôt ne contenait aucun `error.tsx`,
 * `global-error.tsx` ni `instrumentation.ts`. Une exception affichait donc la
 * page générique de Next, sans marque, sans reprise et sans trace exploitable.
 *
 * Ces tests vérifient des déclarations (fichiers, exports, absence de fuite de
 * message technique) — pas le rendu React, qui reste couvert par le build.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");

const siteError = "src/app/(site)/error.tsx";
const adminError = "src/app/admin/(panel)/error.tsx";
const globalError = "src/app/global-error.tsx";
/**
 * Ancien emplacement du squelette de chargement global. Mesuré le 2026-12-08 :
 * une frontière `loading.tsx` fait envoyer la page en deux phases et coûtait
 * 10 à 12 points de performance sur toutes les pages. Elle est remplacée par
 * un indicateur par lien (`nav-pending-indicator.tsx`). Le fichier ne doit PAS
 * revenir sans une mesure qui le justifie.
 */
const loadingRemoved = "src/app/loading.tsx";
const navPending = "src/components/nav-pending-indicator.tsx";
const instrumentation = "src/instrumentation.ts";

test("les frontières d'erreur existent et sont des composants client", () => {
  for (const path of [siteError, adminError, globalError]) {
    assert.ok(existsSync(join(root, path)), `${path} manquant`);
    assert.match(read(path), /^"use client";/m, `${path} doit être client`);
  }
});

test("global-error remplace le layout racine avec un document complet", () => {
  const source = read(globalError);
  assert.match(source, /<html\b/, "global-error doit rendre <html>");
  assert.match(source, /<body\b/, "global-error doit rendre <body>");
  assert.match(source, /lang=/, "global-error doit déclarer la langue");
  assert.match(source, /dir=/, "global-error doit déclarer la direction");
});

test("les erreurs publiques proposent une reprise et un retour", () => {
  const source = read(siteError);
  assert.match(source, /onClick=\{reset\}/, "error.tsx doit appeler reset");
  assert.match(source, /href="\/"/, "error.tsx doit proposer l'accueil");
  assert.match(source, /href="\/contact"/, "error.tsx doit proposer le contact");
  assert.match(source, /digest/, "error.tsx doit afficher le digest");
  assert.doesNotMatch(
    source,
    /error\.message/,
    "error.tsx ne doit jamais rendre le message technique",
  );
});

test("l'erreur admin ne ressemble pas à une déconnexion", () => {
  const source = read(adminError);
  assert.match(source, /onClick=\{reset\}/);
  assert.match(source, /toujours connecté/i);
  assert.doesNotMatch(source, /error\.message/);
});

test("l'attente de navigation est annoncée aux lecteurs d'écran", () => {
  const source = read(navPending);
  // L'information ne doit pas être uniquement visuelle (point clignotant) :
  // l'état doit être publié sur le lien, sinon un lecteur d'écran n'apprend
  // jamais qu'une navigation est en cours.
  assert.match(source, /aria-busy/, "l'attente doit poser aria-busy sur le lien");
  assert.match(source, /useLinkStatus/, "l'état doit venir du routeur, pas d'un minuteur");
  assert.match(source, /aria-hidden="true"/, "le point visuel doit rester décoratif");
  // `aria-busy` seul est une propriété technique : le nom accessible doit
  // porter l'information, sinon un lecteur d'écran n'apprend rien.
  assert.match(source, /aria-label/, "le nom accessible doit annoncer l'attente");
  // Un nom posé sans restauration laisserait le lien définitivement étiqueté.
  assert.match(source, /removeAttribute\("aria-label"\)|setAttribute\("aria-label", originalLabel/, "le nom doit être restauré");
});

test("aucune frontière loading.tsx globale ne revient sans mesure", () => {
  assert.ok(
    !existsSync(join(root, loadingRemoved)),
    `${loadingRemoved} est de retour : vérifier le coût en deux phases (mesuré —10 à −12 points) avant de le réintroduire`,
  );
});

test("onRequestError journalise un JSON structuré sans en-têtes", () => {
  const source = read(instrumentation);
  assert.match(source, /export async function onRequestError/);
  assert.match(source, /console\.error\(JSON\.stringify\(payload\)\)/);
  assert.match(source, /level: "error"/);
  assert.match(source, /routePath/);
  assert.match(source, /digest/);
  assert.doesNotMatch(
    source,
    /request\.headers/,
    "ne jamais journaliser les en-têtes (cookies, jetons)",
  );
});

const sentryServerConfig = "src/sentry.server.config.ts";
const sentryEdgeConfig = "src/sentry.edge.config.ts";
const sentryClientConfig = "src/instrumentation-client.ts";
const sentryTunnel = "src/app/monitoring/route.ts";

test("Sentry reste inactif sans DSN et ne collecte aucune donnée personnelle", () => {
  for (const path of [sentryServerConfig, sentryEdgeConfig, sentryClientConfig]) {
    const source = read(path);
    assert.match(source, /userInfo: false/, `${path} ne doit pas envoyer d'identité`);
    assert.match(source, /cookies: false/, `${path} ne doit pas envoyer de cookies`);
    assert.match(source, /httpHeaders: false/, `${path} ne doit pas envoyer d'en-têtes`);
    assert.match(source, /httpBodies: \[\]/, `${path} ne doit pas envoyer de corps`);
    assert.match(source, /urlQueryParams: false/, `${path} ne doit pas envoyer de query`);
    assert.match(source, /tracesSampleRate: 0\.1/, `${path} doit échantillonner les traces`);
    assert.match(source, /traceLifecycle: "static"/, `${path} doit filtrer les transactions`);
    assert.match(source, /scrubSentryEvent/, `${path} doit filtrer les requêtes`);
    assert.doesNotMatch(
      source,
      /https:\/\/[a-f0-9]{16,}@/i,
      `${path} ne doit contenir aucun DSN en dur`,
    );
    assert.doesNotMatch(
      source,
      /replaysSessionSampleRate:\s*(?:0\.[1-9]|[1-9])/,
      `${path} ne doit pas enregistrer de session`,
    );
  }

  // Serveur/Edge : le SDK s'initialise mais reste désactivé sans DSN.
  for (const path of [sentryServerConfig, sentryEdgeConfig]) {
    assert.match(read(path), /enabled: Boolean\(dsn\)/);
  }
  // Navigateur : le SDK n'est même pas téléchargé sans DSN.
  assert.match(read(sentryClientConfig), /if \(dsn\) \{/);
});

test("le tunnel Sentry n'est pas un proxy ouvert", () => {
  const source = read(sentryTunnel);
  assert.match(source, /createSentryTunnelRoute/);
  assert.match(source, /allowedDsns/);
  assert.match(source, /SENTRY_DSN/);
  assert.match(source, /checkRateLimit/, "le tunnel doit limiter les abus");
  assert.match(source, /413|MAX_ENVELOPE_BYTES/, "le tunnel doit borner la taille");
  assert.match(read(sentryClientConfig), /tunnel: "\/monitoring"/);
});

test("les frontières et l'instrumentation transmettent les erreurs à Sentry", () => {
  for (const path of [siteError, adminError, globalError]) {
    const boundary = read(path);
    assert.match(boundary, /NEXT_PUBLIC_SENTRY_DSN/, `${path} doit vérifier le DSN`);
    assert.match(boundary, /captureException\(error\)/, `${path} doit remonter l'erreur`);
  }
  const source = read(instrumentation);
  assert.match(source, /export async function register/);
  assert.match(source, /sentry\.server\.config/);
  assert.match(source, /sentry\.edge\.config/);
  assert.match(source, /Sentry\.captureRequestError\(error, request, context\)/);
});
