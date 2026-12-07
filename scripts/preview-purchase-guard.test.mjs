#!/usr/bin/env node
/**
 * Achats réels BLOQUÉS hors production — côté serveur, pas seulement dans
 * l'interface.
 *
 * Trois familles d'assertions :
 *   1. le noyau pur : verdict par environnement, échappatoire explicite,
 *      garde de livraison plus strict que le garde d'achat ;
 *   2. le câblage : CHAQUE route capable de créer une commande, d'encaisser ou
 *      d'acheter appelle le garde, et il le fait AVANT la lecture du corps ;
 *   3. la défense en profondeur dans les modules de livraison (aucun achat
 *      fournisseur, aucune libération de code).
 *
 * Aucun réseau, aucun achat : on lit les sources et on teste le noyau.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, "utf8");
/** Code exécuté seulement : commentaires retirés. */
const code = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");

/**
 * Suffixe du fichier où chercher un marqueur : sur le code APLATI, un marqueur
 * absent vaut -1, et `-1 < index` passerait à tort. On vérifie donc toujours
 * la présence avant de comparer les positions.
 */
function positionOf(text, needle) {
  const at = text.indexOf(needle);
  assert.notEqual(at, -1, `marqueur introuvable : ${needle}`);
  return at;
}

const guard = await import("../src/lib/preview-guard-core.ts");

/* ------------------------------ Noyau pur ------------------------------ */

test("seule la production autorise un achat réel", () => {
  assert.equal(guard.productionPaymentsEnabled({ vercelEnv: "production" }), true);
  for (const env of ["preview", "development", "", null, undefined]) {
    assert.equal(
      guard.productionPaymentsEnabled({ vercelEnv: env }),
      false,
      `environnement ${env} ne doit jamais encaisser`,
    );
  }
  // Environnement inconnu (pas de VERCEL_ENV) : bloqué, jamais « par défaut ».
  assert.equal(guard.productionPaymentsEnabled({}), false);
});

test("le verdict est structuré et testable", () => {
  const preview = guard.purchaseGuardDecision({ vercelEnv: "preview" }, "checkout");
  assert.equal(preview.blocked, true);
  assert.equal(preview.status, 402);
  assert.equal(preview.code, "preview_payments_disabled");
  assert.equal(preview.environment, "preview");
  assert.match(preview.message, /Aucune commande/);

  const prod = guard.purchaseGuardDecision({ vercelEnv: "production" });
  assert.equal(prod.blocked, false);
  assert.equal(prod.environment, "production");
});

test("l'échappatoire est explicite, bornée et jamais par défaut", () => {
  assert.equal(
    guard.purchaseGuardDecision({ vercelEnv: "preview", allowOverride: "1" }).blocked,
    false,
  );
  assert.equal(
    guard.purchaseGuardDecision({ vercelEnv: "preview", allowOverride: "0" }).blocked,
    true,
  );
  assert.equal(
    guard.purchaseGuardDecision({ vercelEnv: "preview", allowOverride: "peut-etre" }).blocked,
    true,
    "une valeur inconnue ne doit rien ouvrir",
  );
});

test("la LIVRAISON fournisseur est plus stricte que l'achat", () => {
  // L'échappatoire de test de caisse n'ouvre PAS l'achat fournisseur.
  assert.equal(guard.deliveryBlockedHere({ vercelEnv: "preview", allowOverride: "1" }), true);
  assert.equal(guard.deliveryBlockedHere({ vercelEnv: "production" }), false);
  assert.equal(guard.supplierDeliveryAllowed({ vercelEnv: "production" }), true);
  assert.equal(guard.supplierDeliveryAllowed({ vercelEnv: "preview" }), false);
});

test("le libellé d'environnement ne fuit aucun secret", () => {
  assert.equal(guard.purchaseEnvironmentLabel({ vercelEnv: "preview" }), "preview");
  assert.equal(guard.purchaseEnvironmentLabel({ nodeEnv: "production" }), "self-hosted");
  assert.ok(!JSON.stringify(guard.purchaseEnvironmentLabel({})).includes("KEY"));
});

/* ------------------------- Câblage des routes ------------------------- */

const PAYMENT_ROUTES = [
  "src/app/api/fazercards/checkout/route.ts",
  "src/app/api/digital/checkout/route.ts",
  "src/app/api/payments/create/route.ts",
  "src/app/api/payments/reserve/route.ts",
  "src/app/api/subscriptions/create/route.ts",
  "src/app/api/payments/paygate/go/route.ts",
  "src/app/api/payments/paygate/switch/route.ts",
];

for (const route of PAYMENT_ROUTES) {
  test(`${route} refuse tout achat hors production`, () => {
    const source = read(route);
    const flat = code(source);
    assert.ok(
      flat.includes("previewPaymentsBlocked(req"),
      "le garde doit être appelé sur la requête",
    );
    assert.ok(
      flat.includes("if (paymentsBlocked) return paymentsBlocked"),
      "le refus doit interrompre la route",
    );
    // Le garde doit précéder la lecture du corps ET toute création de
    // commande/facture DANS LE CORPS DU HANDLER (des utilitaires privés
    // définis plus haut dans le fichier appellent `createInvoice` : ils ne
    // sont atteignables qu'après le garde du handler).
    const handlerAt = positionOf(flat, "export async function ");
    const handler = flat.slice(handlerAt);
    const guardAt = positionOf(handler, "previewPaymentsBlocked(req");
    const bodyAt = handler.indexOf("await req.json()");
    if (bodyAt !== -1) {
      assert.ok(guardAt < bodyAt, "garde AVANT la lecture du corps (aucun écho, aucun coût)");
    }
    for (const marker of ["createFazercardsCheckout(", "createDigitalCheckout(", "createInvoice(", "createClientSubscription(", "createPayGateCardSession(", "resolvePayGateProcessorRedirect("]) {
      const at = handler.indexOf(marker);
      if (at !== -1) {
        assert.ok(guardAt < at, `garde AVANT ${marker} (positions ${guardAt} / ${at})`);
      }
    }
  });
}

test("la réponse de refus est explicite et non cacheable", () => {
  const adapter = read("src/lib/preview-guard.ts");
  assert.match(adapter, /orderCreated: false/);
  assert.match(adapter, /"Cache-Control": "no-store"/);
  assert.match(adapter, /"X-Robots-Tag": "noindex, nofollow"/);
});

test("aucune route de paiement ne contourne le garde par un commentaire", () => {
  for (const route of PAYMENT_ROUTES) {
    // Le garde doit être du CODE, pas seulement documenté : on exige
    // l'appel dans la version « commentaires retirés » de la source.
    assert.ok(code(read(route)).includes("previewPaymentsBlocked(req"), route);
  }
});

/* ------------------- Défense en profondeur : livraison ------------------- */

test("aucun achat fournisseur déclenché hors production (FazerCards)", () => {
  const source = read("src/lib/fazercards-orders.ts");
  const flat = code(source);
  assert.ok(flat.includes("supplierDeliveryBlockedHere()"));
  // Le garde est placé dans la livraison payée, avant l'achat.
  const deliveryAt = flat.indexOf("export async function deliverPaidFazercardsOrder");
  assert.notEqual(deliveryAt, -1);
  const body = flat.slice(deliveryAt);
  const guardAt = body.indexOf("supplierDeliveryBlockedHere()");
  assert.ok(guardAt !== -1, "garde de livraison présent");
  assert.ok(
    guardAt < body.indexOf("fazercardsBuy") || body.indexOf("fazercardsBuy") === -1,
    "garde AVANT l'appel d'achat fournisseur",
  );
});

test("aucune livraison de code déclenchée hors production (digital)", () => {
  const flat = code(read("src/lib/digital-orders.ts"));
  const deliveryAt = flat.indexOf("export async function deliverPaidDigitalOrder");
  assert.notEqual(deliveryAt, -1);
  const body = flat.slice(deliveryAt);
  assert.ok(body.indexOf("deliveryBlockedHere()") !== -1);
  // Le garde précède l'achat réel : le routage FazerCards (qui porte son
  // propre garde) et le retrait définitif de l'ancien fournisseur passent
  // avant, mais aucun achat ne peut se produire avant le garde.
  const guardAt = body.indexOf("deliveryBlockedHere()");
  const purchaseAt = body.indexOf("resyncFulfillmentConfig(");
  assert.ok(purchaseAt !== -1, "point d'achat introuvable");
  assert.ok(guardAt < purchaseAt, "garde AVANT le point d'achat fournisseur");
});

test("les fiches servies depuis une copie publique ne sont jamais vendables", () => {
  const core = read("src/lib/public-catalog-core.ts");
  const flat = code(core);
  const start = flat.indexOf("export function publicProductToDigital");
  const body = flat.slice(start, flat.indexOf("export function publicArtifactToDigital"));
  assert.match(body, /status: "coming_soon"/);
  assert.ok(!body.includes("supplier:"), "aucun routeur fournisseur sur une fiche d'aperçu");
});

test("la fiche produit retire le tunnel d'achat hors production", () => {
  const page = read("src/app/(site)/codes/[slug]/page.tsx");
  // La décision vient de l'instantané servi (source lue avec les produits).
  assert.match(page, /purchasesEnabled=\{purchasesEnabledHere\(source\)\}/);
  const details = read("src/app/(site)/codes/[slug]/digital-product-details.tsx");
  assert.match(details, /purchasesEnabled = true/);
  assert.match(details, /sellable && purchasesEnabled/);
  assert.match(details, /buyDenomination && purchasesEnabled/);
});

test("le garde est exposé dans /api/health sans secret", () => {
  const health = read("src/app/api/health/route.ts");
  assert.match(health, /purchases: \{/);
  assert.match(health, /blockedCode/);
  assert.match(health, /supplierDeliveryEnabled/);
  assert.match(health, /publicCatalog: digitalCatalogSourceState\(\)/);
});
