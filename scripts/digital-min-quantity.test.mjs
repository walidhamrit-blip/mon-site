import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MIN_DIGITAL_ORDER_USD,
  denominationMinQuantity,
  effectiveDenominationMinQuantity,
} from "../src/lib/digital-types.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("seuil de commande minimale = 1,50 USDT", () => {
  assert.equal(MIN_DIGITAL_ORDER_USD, 1.5);
});

test("quantité minimale = plafond(1,50 / prix unitaire)", () => {
  const cases = [
    [0.1, 15],
    [0.25, 6],
    [0.5, 3],
    [0.75, 2],
    [0.8, 2],
    [1.0, 2],
    [1.2, 2],
    [1.49, 2],
    [1.5, 1],
    [4.9, 1],
    [100, 1],
  ];
  for (const [price, expected] of cases) {
    assert.equal(denominationMinQuantity(price), expected, `prix ${price}`);
    // La règle garantit toujours une commande ≥ 1,50 USDT.
    assert.ok(price * expected >= 1.5 - 1e-9, `total ${price} × ${expected}`);
    // …et c'est bien le PLUS PETIT entier qui l'atteint.
    if (expected > 1) assert.ok(price * (expected - 1) < 1.5, `minimalité ${price}`);
  }
});

test("top-up (1 unité max) → 1 ; sinon minimum réel, même au-delà du maximum", () => {
  assert.equal(denominationMinQuantity(0.1, 1), 1);
  // Jamais plafonné : 10 × 0,10 = 1,00 USDT < 1,50 → le montant ne peut pas
  // être commandé seul plutôt que d'accepter une commande sous le seuil.
  assert.equal(denominationMinQuantity(0.1, 10), 15);
  assert.equal(denominationMinQuantity(0.5, 10), 3);
});

test("prix invalide → aucun minimum imposé", () => {
  assert.equal(denominationMinQuantity(0), 1);
  assert.equal(denominationMinQuantity(-1), 1);
  assert.equal(denominationMinQuantity(Number.NaN), 1);
});

test("quantité effective : valeur stockée prioritaire, sinon recalculée", () => {
  assert.equal(effectiveDenominationMinQuantity({ priceUsd: 0.25, minQuantity: 6 }), 6);
  assert.equal(effectiveDenominationMinQuantity({ priceUsd: 0.25 }), 6);
  assert.equal(effectiveDenominationMinQuantity({ priceUsd: 1.2, minQuantity: null }), 2);
  assert.equal(effectiveDenominationMinQuantity({ priceUsd: 0.1, maxQuantity: 1 }), 1);
  assert.equal(effectiveDenominationMinQuantity({ priceUsd: 5 }), 1);
});

test("schéma : colonne min_quantity (défaut 1) + DDL ensureSchema + migration", () => {
  assert.match(read("src/db/schema.ts"), /minQuantity: integer\("min_quantity"\)\.notNull\(\)\.default\(1\)/);
  const ddl = read("src/db/index.ts");
  assert.match(ddl, /min_quantity integer NOT NULL DEFAULT 1/);
  assert.match(ddl, /ALTER TABLE digital_denominations ADD COLUMN IF NOT EXISTS min_quantity/);
  const migration = read("drizzle/0000_add_min_quantity.sql");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS min_quantity integer NOT NULL DEFAULT 1/);
  assert.match(migration, /CEIL\(1\.50 \/ NULLIF\(price_usd::numeric, 0\)\)/);
});

test("le serveur refuse une quantité sous le minimum, pour TOUS les moyens de paiement", () => {
  const fazer = read("src/lib/fazercards-orders.ts");
  const block = fazer.slice(
    fazer.indexOf("const requiredMinQuantity"),
    fazer.indexOf("const minOrderUsd = fazercardsMinOrderUsd()"),
  );
  assert.match(block, /denominationMinQuantity\(unitPriceUsd, maxQuantity\)/);
  assert.match(block, /if \(quantity < requiredMinQuantity\)/);
  assert.match(block, /"below_min_quantity"/);
  // Aucune exemption par moyen de paiement dans ce contrôle.
  assert.doesNotMatch(block, /usesPhoneCard|usesManualPayment|usesPayGate/);

  const db = read("src/lib/digital-orders.ts");
  const checkout = db.slice(db.indexOf("export async function createDigitalCheckout"));
  assert.ok(
    checkout.indexOf("quote.quantity < requiredMinQuantity") <
      checkout.indexOf("const ref = newOrderReference"),
    "contrôle avant la création de commande",
  );
});

test("le client affiche la quantité minimale (fiche produit + caisse)", () => {
  const details = read("src/app/(site)/codes/[slug]/digital-product-details.tsx");
  assert.match(details, /effectiveDenominationMinQuantity\(denomination\) > 1/);
  assert.match(details, /Minimum quantity: /);
  const dialog = read("src/components/digital-buy-dialog.tsx");
  assert.match(dialog, /const orderMinQuantity/);
  assert.match(dialog, /\? orderMinQuantity\s*: minQuantity;/);
  assert.match(dialog, /Minimum quantity: \$\{orderMinQuantity\} units/);
  // Bouton d'achat désactivé sous le minimum ou si le minimum dépasse le maximum.
  assert.match(dialog, /minExceedsMax \|\|\s*quantity < orderMinQuantity \|\|/);
});
