// Règle de sécurité : aucun achat inférieur à 5 USD, incompressible.
//
// 1. Comportement pur du module (plancher, valeurs limites, tolérance d'arrondi).
// 2. Câblage : chaque chemin d'achat appelle le contrôle AVANT toute facture.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_PURCHASE_MINIMUM_USD,
  PURCHASE_MINIMUM_ENV,
  PURCHASE_MINIMUM_FLOOR_USD,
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
const env = (value) => ({ MIN_PURCHASE_USD: value });

test("constantes : variable MIN_PURCHASE_USD, défaut et plancher à 5", () => {
  assert.equal(PURCHASE_MINIMUM_ENV, "MIN_PURCHASE_USD");
  assert.equal(DEFAULT_PURCHASE_MINIMUM_USD, 5);
  assert.equal(PURCHASE_MINIMUM_FLOOR_USD, 5);
});

test("variable absente, vide, invalide ou ≤ 0 → 5 USD", () => {
  for (const e of [{}, env(""), env("   "), env("abc"), env("0"), env("-3"), env("Infinity"), env("NaN")]) {
    assert.equal(purchaseMinimumUsd(e), 5, JSON.stringify(e));
  }
});

// Valeurs demandées : 1, 4, 4.99, 5, 7.5.
test("valeur 1 → 5 USD (ne peut pas abaisser le minimum)", () => {
  assert.equal(purchaseMinimumUsd(env("1")), 5);
});

test("valeur 4 → 5 USD (ne peut pas abaisser le minimum)", () => {
  assert.equal(purchaseMinimumUsd(env("4")), 5);
});

test("valeur 4.99 → 5 USD (ne peut pas abaisser le minimum)", () => {
  assert.equal(purchaseMinimumUsd(env("4.99")), 5);
});

test("valeur 5 → 5 USD", () => {
  assert.equal(purchaseMinimumUsd(env("5")), 5);
});

test("valeur 7.5 → 7.5 USD (relèvement autorisé)", () => {
  assert.equal(purchaseMinimumUsd(env("7.5")), 7.5);
  assert.equal(purchaseMinimumUsd(env("7,5")), 7.5);
  assert.equal(purchaseMinimumUsd(env(" 10 ")), 10);
});

test("aucune valeur positive ne descend sous le plancher", () => {
  for (let v = 0.01; v < 5; v += 0.37) {
    assert.ok(purchaseMinimumUsd(env(String(v))) >= 5, `v=${v}`);
  }
});

test("seuil : un total réel de 4,99 $ est refusé ; 5 $ est accepté", () => {
  assert.equal(belowPurchaseMinimum(4.99, 5), true);
  assert.equal(belowPurchaseMinimum(4, 5), true);
  assert.equal(belowPurchaseMinimum(1, 5), true);
  assert.equal(belowPurchaseMinimum(0.01, 5), true);
  assert.equal(belowPurchaseMinimum(5, 5), false);
  assert.equal(belowPurchaseMinimum(5.5, 5), false);
});

test("tolérance d'arrondi : bruit flottant (< 1e-6) accepté, 4,99 $ refusé", () => {
  assert.equal(belowPurchaseMinimum(4.9999995, 5), false);
  assert.equal(belowPurchaseMinimum(4.99999, 5), true);
  assert.equal(belowPurchaseMinimum(4.999999, 5), false); // à la limite exacte de tolérance : accepté
  assert.equal(belowPurchaseMinimum(4.99, 5), true);
});

test("montant non fini (NaN, ±Infini) : toujours refusé", () => {
  assert.equal(belowPurchaseMinimum(Number.NaN, 5), true);
  assert.equal(belowPurchaseMinimum(Number.POSITIVE_INFINITY, 5), true);
  assert.equal(belowPurchaseMinimum(Number.NEGATIVE_INFINITY, 5), true);
});

test("seuil par défaut : la fonction lit la variable du processus si aucun minimum n'est fourni", () => {
  // Sans MIN_PURCHASE_USD dans l'environnement de test, le défaut 5 s'applique.
  const saved = process.env.MIN_PURCHASE_USD;
  delete process.env.MIN_PURCHASE_USD;
  try {
    assert.equal(belowPurchaseMinimum(4.99), true);
    assert.equal(belowPurchaseMinimum(5), false);
  } finally {
    if (saved !== undefined) process.env.MIN_PURCHASE_USD = saved;
  }
});

test("fiches digitales : contrôle serveur avant la facture", () => {
  const flat = code(read("src/lib/digital-orders.ts"));
  assert.match(flat, /if \(belowPurchaseMinimum\(quote\.totalUsd\)\) \{ throw new DigitalOrderError\("below_purchase_minimum", 400, purchaseMinimumMessage\(\)\);/);
  assert.ok(flat.indexOf("below_purchase_minimum") < flat.indexOf("const ref = newOrderReference(\"DGC\")"));
});

test("FazerCards (web et bot) : contrôle pour TOUS les moyens de paiement, avant le contrôle existant", () => {
  const flat = code(read("src/lib/fazercards-orders.ts"));
  assert.match(flat, /if \(belowPurchaseMinimum\(totalUsd\)\) \{ throw new FazercardsOrderError\("below_purchase_minimum", 400, purchaseMinimumMessage\(\)\);/);
  assert.ok(flat.indexOf("below_purchase_minimum") < flat.indexOf("\"below_minimum\""));
  assert.match(flat, /!usesPhoneCard && !usesManualPayment && !usesPayGate && totalUsd < minOrderUsd/);
});

test("bot Telegram : passe par createFazercardsCheckout (donc couvert)", () => {
  const flat = code(read("src/lib/telegram-shop.ts"));
  assert.match(flat, /await createFazercardsCheckout\(/);
});

test("paiement flexible : les deux chemins imposent le plancher", () => {
  const flat = code(read("src/app/api/payments/create/route.ts"));
  const hits = flat.match(/const minUsd = Math\.max\(Number\(flex\.minUsd\) > 0 \? Number\(flex\.minUsd\) : 1, purchaseMinimumUsd\(\)\);/g) ?? [];
  assert.equal(hits.length, 2);
});

test("imports : aucun import inutilisé de purchaseMinimumUsd hors de la route flexible", () => {
  assert.doesNotMatch(read("src/lib/digital-orders.ts"), /purchaseMinimumUsd/);
  assert.doesNotMatch(read("src/lib/fazercards-orders.ts"), /purchaseMinimumUsd/);
});

test("le minimum FazerCards existant (1,50 USDT) est conservé, la règle s'y ajoute", () => {
  const flat = code(read("src/lib/fazercards.ts"));
  assert.match(flat, /envNumber\("FAZERCARDS_MIN_ORDER_USD", MIN_CRYPTO_INVOICE_USD\)/);
});
