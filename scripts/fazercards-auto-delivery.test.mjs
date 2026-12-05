#!/usr/bin/env node
/**
 * Coupe-circuit de livraison automatique FazerCards.
 *
 * Vérifie que `FAZERCARDS_AUTO_DELIVERY` n'arme le blocage QUE sur une valeur
 * explicite de désactivation, et reste activé par défaut (ne casse pas la
 * production existante).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fazercardsAutoDeliveryEnabled } from "../src/lib/fazercards-auto-delivery.ts";

test("défaut (variable absente) → livraison automatique activée", () => {
  assert.equal(fazercardsAutoDeliveryEnabled(undefined), true);
  assert.equal(fazercardsAutoDeliveryEnabled(null), true);
  assert.equal(fazercardsAutoDeliveryEnabled(""), true);
});

test("valeurs d'activation explicites → activée", () => {
  for (const v of ["1", "on", "true", "ON", "True", " 1 ", "yes", "123"]) {
    assert.equal(fazercardsAutoDeliveryEnabled(v), true, `attendu activé pour ${JSON.stringify(v)}`);
  }
});

test("valeurs de désactivation → COUPÉE", () => {
  for (const v of ["0", "off", "false", "no", "OFF", "False", " 0 ", "NO"]) {
    assert.equal(fazercardsAutoDeliveryEnabled(v), false, `attendu coupé pour ${JSON.stringify(v)}`);
  }
});
