// Règle de sécurité : aucun achat inférieur à MIN_PURCHASE_USD (5 USD par défaut).
//
// 1. Comportement pur du module (variable absente, invalide, valeurs limites).
// 2. Câblage : chaque chemin d'achat appelle le contrôle AVANT toute facture.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_PURCHASE_MINIMUM_USD,
  PURCHASE_MINIMUM_ENV,
  belowPurchaseMinimum,
  purchaseMinimumUsd,
} from "../src/lib/purchase-minimum.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, "utf8");
const code = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");

test("défaut sûr : 5 USD si la variable est absente, vide ou invalide", () => {
  assert.equal(DEFAULT_PURCHASE_MINIMUM_USD, 5);
  assert.equal(PURCHASE_MINIMUM_ENV, "MIN_PURCHASE_USD");
  for (const env of [{}, { MIN_PURCHASE_USD: "" }, { MIN_PURCHASE_USD: "   " }, { MIN_PURCHASE_USD: "abc" }, { MIN_PURCHASE_USD: "0" }, { MIN_PURCHASE_USD: "-3" }]) {
    assert.equal(purchaseMinimumUsd(env), 5, JSON.stringify(env));
  }
});

test("la variable Railway est lue (point et virgule décimaux acceptés)", () => {
  assert.equal(purchaseMinimumUsd({ MIN_PURCHASE_USD: "5" }), 5);
  assert.equal(purchaseMinimumUsd({ MIN_PURCHASE_USD: "7.5" }), 7.5);
  assert.equal(purchaseMinimumUsd({ MIN_PURCHASE_USD: "7,5" }), 7.5);
  assert.equal(purchaseMinimumUsd({ MIN_PURCHASE_USD: " 10 " }), 10);
});

test("seuil : strictement sous le minimum = refusé, à 5 $ = accepté", () => {
  assert.equal(belowPurchaseMinimum(4.99, 5), true);
  assert.equal(belowPurchaseMinimum(1.5, 5), true);
  assert.equal(belowPurchaseMinimum(0.01, 5), true);
  assert.equal(belowPurchaseMinimum(5, 5), false);
  assert.equal(belowPurchaseMinimum(5.5, 5), false);
  // Tolérance d'arrondi : 4,9999995 $ est accepté (écart < 1e-6).
  assert.equal(belowPurchaseMinimum(4.9999995, 5), false);
  // Montant invalide ou non fini : refusé (fail-closed).
  assert.equal(belowPurchaseMinimum(Number.NaN, 5), true);
  assert.equal(belowPurchaseMinimum(Number.POSITIVE_INFINITY, 5), true);
});

test("fiches digitales : contrôle serveur avant la facture", () => {
  const flat = code(read("src/lib/digital-orders.ts"));
  assert.match(flat, /if \(belowPurchaseMinimum\(quote\.totalUsd\)\) \{ throw new DigitalOrderError\("below_purchase_minimum", 400, purchaseMinimumMessage\(\)\);/);
  // Le contrôle précède la création de la facture.
  assert.ok(flat.indexOf("below_purchase_minimum") < flat.indexOf("const ref = newOrderReference(\"DGC\")"));
});

test("FazerCards : contrôle pour TOUS les moyens de paiement, avant le contrôle existant", () => {
  const flat = code(read("src/lib/fazercards-orders.ts"));
  assert.match(flat, /if \(belowPurchaseMinimum\(totalUsd\)\) \{ throw new FazercardsOrderError\("below_purchase_minimum", 400, purchaseMinimumMessage\(\)\);/);
  // Placé avant le contrôle existant, lui-même exempté pour carte téléphonique/manuel/PayGate.
  assert.ok(flat.indexOf("below_purchase_minimum") < flat.indexOf("\"below_minimum\""));
  assert.match(flat, /!usesPhoneCard && !usesManualPayment && !usesPayGate && totalUsd < minOrderUsd/);
});

test("paiement flexible : le minimum configuré ne descend jamais sous la règle (2 chemins)", () => {
  const flat = code(read("src/app/api/payments/create/route.ts"));
  const hits = flat.match(/const minUsd = Math\.max\(Number\(flex\.minUsd\) > 0 \? Number\(flex\.minUsd\) : 1, purchaseMinimumUsd\(\)\);/g) ?? [];
  assert.equal(hits.length, 2);
});

test("le minimum FazerCards existant (1,50 USDT) est conservé, la règle s'y ajoute", () => {
  const flat = code(read("src/lib/fazercards.ts"));
  assert.match(flat, /envNumber\("FAZERCARDS_MIN_ORDER_USD", MIN_CRYPTO_INVOICE_USD\)/);
});
