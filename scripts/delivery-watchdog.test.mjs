#!/usr/bin/env node
/**
 * Watchdog de cohérence livraison/paiement — logique PURE + preuve de sécurité.
 *
 * Couvre : paiements confirmés / non confirmés, valeurs nulles, faux positifs
 * (livraison hors système tracée, commandes non livrées), déduplication des
 * alertes (nouvelle / répétition / silence / réapparition), interrupteur
 * d'environnement, contenu de l'alerte (aucune donnée sensible).
 *
 * La dernière section lit la source du module d'exécution et vérifie
 * structurellement qu'il ne modifie JAMAIS une commande et ne déclenche
 * aucune livraison.
 *
 * Exécution : npm run test:deliveries
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const {
  classifyDeliveryAnomaly,
  decideWatchdogAlert,
  deliveryWatchdogEnabled,
  buildWatchdogAlertText,
  watchdogReasonLabel,
  WATCHDOG_ALERT_COOLDOWN_MS,
} = await import("../src/lib/delivery-watchdog-core.ts");

const base = {
  ref: "DGC-TEST00000000000000000001",
  status: "delivered",
  deliveryChannel: null,
  totalUsd: "25.00",
  paymentMethod: "nowpayments",
  paymentStatus: "paid",
};

/* ===================== classification ===================== */

test("livrée + paiement confirmé (paid) : aucune anomalie", () => {
  assert.equal(classifyDeliveryAnomaly({ ...base }), null);
});

test("livrée + paiement pending : anomalie payment_not_confirmed", () => {
  const anomaly = classifyDeliveryAnomaly({ ...base, paymentStatus: "pending" });
  assert.equal(anomaly?.reason, "payment_not_confirmed");
  assert.equal(anomaly?.paymentStatus, "pending");
  assert.equal(anomaly?.ref, base.ref);
});

test("livrée + paiement failed / expired : anomalie", () => {
  assert.equal(
    classifyDeliveryAnomaly({ ...base, paymentStatus: "failed" })?.reason,
    "payment_not_confirmed",
  );
  assert.equal(
    classifyDeliveryAnomaly({ ...base, paymentStatus: "expired" })?.reason,
    "payment_not_confirmed",
  );
});

test("livrée sans ligne orders (jointure nulle) : anomalie no_payment_record", () => {
  const anomaly = classifyDeliveryAnomaly({
    ...base,
    paymentMethod: null,
    paymentStatus: null,
  });
  assert.equal(anomaly?.reason, "no_payment_record");
});

test("livrée + statut de paiement null (défensif) : anomalie payment_status_missing", () => {
  const anomaly = classifyDeliveryAnomaly({ ...base, paymentStatus: null });
  assert.equal(anomaly?.reason, "payment_status_missing");
});

test("commande non livrée : jamais d'anomalie, quel que soit le paiement", () => {
  for (const status of ["pending", "paid", "manual", "failed"]) {
    assert.equal(
      classifyDeliveryAnomaly({ ...base, status, paymentStatus: "pending" }),
      null,
      `statut ${status}`,
    );
  }
});

test("livraison hors système tracée (delivery_channel) : exclue, même sans paiement", () => {
  // Décision admin explicite avec canal + note : cas légitime, hors périmètre.
  assert.equal(
    classifyDeliveryAnomaly({
      ...base,
      deliveryChannel: "whatsapp",
      paymentStatus: "pending",
    }),
    null,
  );
  assert.equal(
    classifyDeliveryAnomaly({
      ...base,
      deliveryChannel: "telephone",
      paymentMethod: null,
      paymentStatus: null,
    }),
    null,
  );
});

test("chaîne de caractères vide dans delivery_channel : pas une exclusion", () => {
  const anomaly = classifyDeliveryAnomaly({
    ...base,
    deliveryChannel: "",
    paymentStatus: "pending",
  });
  assert.equal(anomaly?.reason, "payment_not_confirmed");
});

test("les moyens de paiement manuels suivent la même règle (approved → orders paid)", () => {
  for (const method of ["skrill", "neteller", "phone_card", "usdt_trc20"]) {
    assert.equal(
      classifyDeliveryAnomaly({ ...base, paymentMethod: method, paymentStatus: "paid" }),
      null,
      method,
    );
    assert.equal(
      classifyDeliveryAnomaly({ ...base, paymentMethod: method, paymentStatus: "pending" })
        ?.reason,
      "payment_not_confirmed",
      method,
    );
  }
});

/* ===================== déduplication ===================== */

test("première détection : alert_new", () => {
  const now = new Date("2026-12-23T10:00:00Z");
  assert.equal(decideWatchdogAlert(null, now), "alert_new");
});

test("anomalie déjà alertée dans les 6 h : silence", () => {
  const now = new Date("2026-12-23T10:00:00Z");
  const state = {
    ref: base.ref,
    lastAlertedAt: new Date("2026-12-23T07:00:00Z"),
    alertCount: 1,
  };
  assert.equal(decideWatchdogAlert(state, now), "silent");
});

test("anomalie persistante au-delà du délai : alert_repeat", () => {
  const now = new Date("2026-12-23T10:00:00Z");
  const state = {
    ref: base.ref,
    lastAlertedAt: new Date(now.getTime() - WATCHDOG_ALERT_COOLDOWN_MS),
    alertCount: 1,
  };
  assert.equal(decideWatchdogAlert(state, now), "alert_repeat");
});

test("état illisible (date invalide) : retraite en première détection", () => {
  const now = new Date();
  assert.equal(
    decideWatchdogAlert({ ref: base.ref, lastAlertedAt: new Date("nope"), alertCount: 0 }, now),
    "alert_new",
  );
});

/* ===================== interrupteur ===================== */

test("DELIVERY_WATCHDOG : activé par défaut, coupé uniquement sur valeur explicite", () => {
  for (const raw of [undefined, null, "", "1", "on", "true", "ON"]) {
    assert.equal(deliveryWatchdogEnabled(raw), true, JSON.stringify(raw));
  }
  for (const raw of ["0", "off", "false", "no", "OFF"]) {
    assert.equal(deliveryWatchdogEnabled(raw), false, JSON.stringify(raw));
  }
});

/* ===================== contenu de l'alerte ===================== */

test("l'alerte contient référence, montant, moyen de paiement et anomalie", () => {
  const anomaly = classifyDeliveryAnomaly({
    ...base,
    paymentStatus: "pending",
  });
  const text = buildWatchdogAlertText(anomaly, new Date("2026-12-23T10:00:00Z"));
  assert.match(text, /DGC-TEST00000000000000000001/);
  assert.match(text, /25\.00 USD/);
  assert.match(text, /nowpayments/);
  assert.match(text, /paiement non confirmé/);
  assert.match(text, /2026-12-23 10:00/);
});

test("l'alerte n'expose aucune donnée sensible", () => {
  const anomaly = classifyDeliveryAnomaly({
    ...base,
    paymentStatus: "pending",
  });
  const text = buildWatchdogAlertText(anomaly, new Date());
  // Ni e-mail, ni jeton de suivi, ni code, ni nom de client.
  assert.doesNotMatch(text, /@/);
  assert.doesNotMatch(text, /t=[A-Za-z0-9_-]{20,}/);
  assert.doesNotMatch(text, /cardNumber|pinCode|codesCipher/i);
});

test("l'alerte échappe les caractères réservés au HTML de Telegram", () => {
  const anomaly = classifyDeliveryAnomaly({
    ...base,
    ref: "DGC-<script>",
    totalUsd: "1&2",
    paymentStatus: "pending",
  });
  const text = buildWatchdogAlertText(anomaly, new Date());
  // `includes` plutôt qu'une regex : l'objet est de vérifier que la balise
  // brute a bien été échappée, pas de filtrer du HTML.
  assert.ok(!text.includes("<script>"), "la balise brute ne doit pas subsister");
  assert.ok(text.includes("&lt;script&gt;"), "la balise doit être échappée");
  assert.ok(text.includes("1&amp;2"), "l'esperluette doit être échappée");
});

test("chaque motif a un libellé lisible", () => {
  for (const reason of [
    "no_payment_record",
    "payment_status_missing",
    "payment_not_confirmed",
  ]) {
    assert.ok(watchdogReasonLabel(reason).length > 10, reason);
  }
});

/* ===================== preuve de sécurité (source) ===================== */

test("le module d'exécution ne modifie jamais une commande et ne livre rien", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const source = readFileSync(
    `${root}src/lib/delivery-watchdog.ts`,
    "utf8",
  );

  // Aucune écriture sur les commandes ou les paiements.
  assert.doesNotMatch(source, /\.update\(digitalOrders\)/);
  assert.doesNotMatch(source, /\.update\(orders\)/);
  assert.doesNotMatch(source, /\.insert\(digitalOrders\)/);
  assert.doesNotMatch(source, /\.insert\(orders\)/);
  assert.doesNotMatch(source, /\.delete\(digitalOrders\)/);
  assert.doesNotMatch(source, /\.delete\(orders\)/);

  // Aucun import de machinerie de livraison / achat fournisseur.
  for (const forbidden of [
    "delivery-queue",
    "fazercards-orders",
    "digital-orders",
    "digital-resume",
    "delivery-progress",
    "phone-card-payments",
    "manual-payments",
  ]) {
    assert.ok(
      !source.includes(`@/lib/${forbidden}`),
      `import interdit : ${forbidden}`,
    );
  }

  // Ses seules écritures autorisées : son état de déduplication et le journal.
  assert.match(source, /deliveryWatchdogAlerts/);
  assert.match(source, /adminSecurityEvents/);
});
