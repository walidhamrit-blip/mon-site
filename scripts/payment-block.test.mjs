#!/usr/bin/env node
/**
 * Blocage après N tentatives de paiement consécutives sans succès —
 * logique PURE (payment-block-core.ts), sans base ni réseau.
 *
 * Un mauvais seuil, une clé d'identité mal normalisée ou une expiration
 * ratée bloquerait des clients légitimes au checkout : ces règles sont donc
 * testées comme le reste du cœur de paiement (npm run test:core).
 */
import test from "node:test";
import assert from "node:assert/strict";

const {
  PAYMENT_BLOCK_DEFAULT_THRESHOLD,
  PAYMENT_BLOCK_DEFAULT_DURATION_HOURS,
  paymentBlockThreshold,
  paymentBlockDurationHours,
  paymentBlockEmailKey,
  decidePaymentBlockAfterFailure,
  isPaymentBlockExpired,
  paymentBlockExpiry,
  mergePaymentBlockRows,
  paymentBlockMessage,
  paymentBlockSupportPath,
  paymentBlockWhatsAppUrl,
  paymentBlockPayload,
  paymentAttemptsPreview,
  PENDING_CHECKOUT_DEFAULT_LIMIT,
  pendingCheckoutLimit,
  pendingCheckoutWindowHours,
  decidePendingCheckoutOverLimit,
  pendingCheckoutMessage,
  pendingCheckoutPayload,
} = await import("../src/lib/payment-block-core.ts");

/* ------------------------------ Réglages env ------------------------------ */

test("le seuil par défaut est fixe à 3 échecs consécutifs", () => {
  assert.equal(PAYMENT_BLOCK_DEFAULT_THRESHOLD, 3);
  assert.equal(paymentBlockThreshold({}), 3);
  assert.equal(paymentBlockThreshold({ PAYMENT_FAILURE_BLOCK_THRESHOLD: " 5 " }), 3);
});

test("les anciennes variables ne peuvent pas assouplir le seuil de 3 échecs", () => {
  assert.equal(paymentBlockThreshold({ PAYMENT_FAILURE_BLOCK_THRESHOLD: "abc" }), 3);
  assert.equal(paymentBlockThreshold({ PAYMENT_FAILURE_BLOCK_THRESHOLD: "0" }), 3);
  assert.equal(paymentBlockThreshold({ PAYMENT_FAILURE_BLOCK_THRESHOLD: "99" }), 3);
});

test("tous les blocages sont permanents, même si une ancienne durée est configurée", () => {
  assert.equal(PAYMENT_BLOCK_DEFAULT_DURATION_HOURS, 0);
  assert.equal(paymentBlockDurationHours({}), 0);
  assert.equal(paymentBlockDurationHours({ PAYMENT_BLOCK_DURATION_HOURS: "0" }), 0);
  assert.equal(paymentBlockDurationHours({ PAYMENT_BLOCK_DURATION_HOURS: "24" }), 0);
  assert.equal(paymentBlockDurationHours({ PAYMENT_BLOCK_DURATION_HOURS: "99999" }), 0);
});

/* --------------------------- Clés d'identité ------------------------------ */

test("la clé e-mail est normalisée (minuscules, sans espaces)", () => {
  assert.equal(paymentBlockEmailKey("  Client@Example.COM "), "client@example.com");
});

test("une valeur vide ou invalide ne crée pas de clé", () => {
  assert.equal(paymentBlockEmailKey(""), null);
  assert.equal(paymentBlockEmailKey(null), null);
  assert.equal(paymentBlockEmailKey("pas-un-email"), null);
  assert.equal(paymentBlockEmailKey("x@y"), null);
});

/* --------------------------- Décision de blocage --------------------------- */

test("2 échecs puis le 3e franchit exactement le seuil", () => {
  const decision = decidePaymentBlockAfterFailure({
    previousConsecutiveFailures: 2,
    alreadyBlocked: false,
    threshold: 3,
  });
  assert.deepEqual(decision, { blocked: true, justBlocked: true, consecutiveFailures: 3 });
});

test("un échec isolé ne bloque pas", () => {
  const decision = decidePaymentBlockAfterFailure({
    previousConsecutiveFailures: 0,
    alreadyBlocked: false,
    threshold: 3,
  });
  assert.equal(decision.blocked, false);
  assert.equal(decision.justBlocked, false);
});

test("un client déjà bloqué le reste (jamais rétrogradé)", () => {
  const decision = decidePaymentBlockAfterFailure({
    previousConsecutiveFailures: 7,
    alreadyBlocked: true,
    threshold: 3,
  });
  assert.equal(decision.blocked, true);
  assert.equal(decision.justBlocked, false);
});

/* ------------------------------ Expiration -------------------------------- */

test("le blocage expire après la durée configurée", () => {
  const blockedAt = new Date("2026-01-01T00:00:00Z");
  assert.deepEqual(paymentBlockExpiry(blockedAt, 24), new Date("2026-01-02T00:00:00Z"));
  assert.equal(
    isPaymentBlockExpired(blockedAt, 24, new Date("2026-01-01T23:59:59Z")),
    false,
  );
  assert.equal(
    isPaymentBlockExpired(blockedAt, 24, new Date("2026-01-02T00:00:01Z")),
    true,
  );
});

test("durée 0 = permanent : jamais d'expiration", () => {
  assert.equal(paymentBlockExpiry(new Date("2026-01-01T00:00:00Z"), 0), null);
  assert.equal(
    isPaymentBlockExpired(new Date("2020-01-01T00:00:00Z"), 0, new Date("2026-01-01T00:00:00Z")),
    false,
  );
});

/* --------------------------- Fusion e-mail + IP --------------------------- */

test("aucune ligne : pas de blocage, toutes les tentatives disponibles", () => {
  const view = mergePaymentBlockRows([], 3, 0);
  assert.deepEqual(view, {
    blocked: false,
    attempts: 0,
    threshold: 3,
    remaining: 3,
    blockedAt: null,
    expiresAt: null,
    lastFailureAt: null,
  });
});

test("bloqué si l'UNE des identités l'est (e-mail OU IP)", () => {
  const view = mergePaymentBlockRows(
    [
      { identityType: "email", identityKey: "a@b.co", consecutiveFailures: 5, totalFailures: 5, totalSuccesses: 0, blocked: true, blockedAt: new Date("2026-01-01T00:00:00Z"), lastFailureAt: new Date("2026-01-01T00:00:00Z"), lastSuccessAt: null },
      { identityType: "ip", identityKey: "1.2.3.4", consecutiveFailures: 2, totalFailures: 2, totalSuccesses: 0, blocked: false, blockedAt: null, lastFailureAt: new Date("2026-01-01T00:00:00Z"), lastSuccessAt: null },
    ],
    3,
    0,
    new Date("2026-01-01T01:00:00Z"),
  );
  assert.equal(view.blocked, true);
  assert.equal(view.remaining, 0);
  assert.equal(view.expiresAt, null);
});

test("un blocage reste actif même plusieurs jours après (réactivation admin seulement)", () => {
  const view = mergePaymentBlockRows(
    [
      { identityType: "email", identityKey: "a@b.co", consecutiveFailures: 5, totalFailures: 5, totalSuccesses: 0, blocked: true, blockedAt: new Date("2026-01-01T00:00:00Z"), lastFailureAt: new Date("2026-01-01T00:00:00Z"), lastSuccessAt: null },
    ],
    3,
    0,
    new Date("2026-01-05T00:00:00Z"),
  );
  assert.equal(view.blocked, true);
  assert.equal(view.blockedAt, "2026-01-01T00:00:00.000Z");
  assert.equal(view.expiresAt, null);
});

test("le compteur affiché est le plus proche du seuil (jamais plus clément que la réalité)", () => {
  const view = mergePaymentBlockRows(
    [
      { identityType: "email", identityKey: "a@b.co", consecutiveFailures: 4, totalFailures: 4, totalSuccesses: 0, blocked: false, blockedAt: null, lastFailureAt: new Date("2026-01-01T00:00:00Z"), lastSuccessAt: null },
      { identityType: "ip", identityKey: "1.2.3.4", consecutiveFailures: 2, totalFailures: 2, totalSuccesses: 0, blocked: false, blockedAt: null, lastFailureAt: new Date("2026-01-01T00:00:00Z"), lastSuccessAt: null },
    ],
    3,
    0,
  );
  assert.equal(view.attempts, 4);
  assert.equal(view.remaining, 0);
  assert.equal(view.blocked, false);
});

/* ------------------------------ Messages ---------------------------------- */

test("le message cite le canal WhatsApp et est localisé", () => {
  const frLike = paymentBlockMessage("en", { attempts: 3, threshold: 3, expiresAt: null });
  assert.match(frLike, /WhatsApp/);
  assert.match(frLike, /3/);
  const ar = paymentBlockMessage("ar", { attempts: 3, threshold: 3, expiresAt: "2026-01-02T00:00:00.000Z" });
  assert.match(ar, /واتساب/);
});

test("le chemin support est localisé", () => {
  assert.equal(paymentBlockSupportPath("ar"), "/contact");
  assert.equal(paymentBlockSupportPath("en"), "/en/contact");
});

test("le lien WhatsApp ne garde que les chiffres du numéro", () => {
  const url = paymentBlockWhatsAppUrl("+218 91 344 2640", "en");
  assert.match(url, /^https:\/\/wa\.me\/218913442640\?text=/);
  assert.equal(paymentBlockWhatsAppUrl("", "en"), null);
  assert.equal(paymentBlockWhatsAppUrl("abc", "en"), null);
});

/* --------------------------- Charge utile 403 ----------------------------- */

test("la charge utile 403 est prête pour le navigateur", () => {
  const view = mergePaymentBlockRows(
    [
      { identityType: "email", identityKey: "a@b.co", consecutiveFailures: 5, totalFailures: 5, totalSuccesses: 0, blocked: true, blockedAt: new Date("2026-01-01T00:00:00Z"), lastFailureAt: new Date("2026-01-01T00:00:00Z"), lastSuccessAt: null },
    ],
    3,
    0,
    new Date("2026-01-01T01:00:00Z"),
  );
  const payload = paymentBlockPayload(view, { whatsapp: "218913442640", locale: "en" });
  assert.equal(payload.error ?? payload.reason, "consecutive_failed_payments");
  assert.equal(payload.attempts, 5);
  assert.equal(payload.threshold, 3);
  assert.equal(payload.remaining, 0);
  assert.equal(payload.supportUrl, "/en/contact");
  assert.match(payload.whatsappUrl, /^https:\/\/wa\.me\/218913442640/);
  assert.match(payload.message, /blocked/);
});

test("sans numéro WhatsApp configuré, le lien retombe sur la page support", () => {
  const payload = paymentBlockPayload(
    mergePaymentBlockRows([], 3, 0),
    { whatsapp: "", locale: "ar" },
  );
  assert.equal(payload.whatsappUrl, "/contact");
});

/* --------------------------- Aperçu pages suivi --------------------------- */

test("l'aperçu ne révèle que le compteur, jamais le détail des lignes", () => {
  const view = mergePaymentBlockRows(
    [
      { identityType: "email", identityKey: "a@b.co", consecutiveFailures: 3, totalFailures: 9, totalSuccesses: 6, blocked: false, blockedAt: null, lastFailureAt: new Date("2026-01-01T00:00:00Z"), lastSuccessAt: null },
    ],
    3,
    0,
  );
  assert.deepEqual(paymentAttemptsPreview(view), {
    failures: 3,
    threshold: 3,
    remaining: 0,
    blocked: false,
  });
});

/* ─────────────── Plafond de commandes impayées simultanées ─────────────── */

test("le plafond de commandes impayées par défaut est 3, borné [1, 10]", () => {
  assert.equal(PENDING_CHECKOUT_DEFAULT_LIMIT, 3);
  assert.equal(pendingCheckoutLimit({}), 3);
  assert.equal(pendingCheckoutLimit({ PENDING_CHECKOUT_LIMIT: "5" }), 5);
  assert.equal(pendingCheckoutLimit({ PENDING_CHECKOUT_LIMIT: "0" }), 1);
  assert.equal(pendingCheckoutLimit({ PENDING_CHECKOUT_LIMIT: "99" }), 10);
  assert.equal(pendingCheckoutLimit({ PENDING_CHECKOUT_LIMIT: "abc" }), 3);
});

test("la fenêtre de comptage par défaut est 24 h, bornée [1 h, 7 jours]", () => {
  assert.equal(pendingCheckoutWindowHours({}), 24);
  assert.equal(pendingCheckoutWindowHours({ PENDING_CHECKOUT_WINDOW_HOURS: "48" }), 48);
  assert.equal(pendingCheckoutWindowHours({ PENDING_CHECKOUT_WINDOW_HOURS: "0" }), 24);
  assert.equal(pendingCheckoutWindowHours({ PENDING_CHECKOUT_WINDOW_HOURS: "9999" }), 24 * 7);
});

test("le plafond se déclenche dès que le compteur ATTEINT la limite", () => {
  assert.equal(decidePendingCheckoutOverLimit(2, 3), false);
  assert.equal(decidePendingCheckoutOverLimit(3, 3), true);
  assert.equal(decidePendingCheckoutOverLimit(5, 3), true);
  assert.equal(decidePendingCheckoutOverLimit(-1, 3), false);
});

test("le message « commandes impayées » est bilingue et chiffré", () => {
  const en = pendingCheckoutMessage("en", { count: 3, limit: 3, windowHours: 24 });
  assert.match(en, /3 unpaid orders/);
  assert.match(en, /24 hours/);
  assert.match(en, /WhatsApp/);
  const ar = pendingCheckoutMessage("ar", { count: 3, limit: 3, windowHours: 24 });
  assert.match(ar, /3 طلبات/);
});

test("la charge utile du plafond porte la cause dédiée", () => {
  const payload = pendingCheckoutPayload(
    { count: 3, limit: 3, windowHours: 24 },
    { whatsapp: "218913442640", locale: "en" },
  );
  assert.equal(payload.reason, "too_many_pending_orders");
  assert.equal(payload.attempts, 3);
  assert.equal(payload.threshold, 3);
  assert.equal(payload.remaining, 0);
  assert.equal(payload.expiresAt, null);
  assert.match(payload.whatsappUrl, /^https:\/\/wa\.me\/218913442640/);
  assert.equal(payload.supportUrl, "/en/contact");
});
