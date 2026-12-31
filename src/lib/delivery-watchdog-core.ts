// Watchdog de cohérence livraison/paiement — logique PURE.
//
// Détecte le motif d'incident du 05/12/2026 : une commande marquée « livrée »
// alors que son paiement n'est PAS confirmé (code acheté chez le fournisseur,
// argent jamais encaissé). Voir docs/incident-coupe-circuit-fazercards-2026-12-05.md.
//
// Règles métier vérifiées dans le code (ne pas inventer de statut) :
//   • `orders.status = 'paid'` est la confirmation universelle : écrite par
//     l'IPN NOWPayments (crypto, signature HMAC vérifiée) ou par l'approbation
//     admin d'un paiement manuel / d'une carte téléphonique (transaction SQL,
//     double vérification montant + 4 derniers caractères) ;
//   • `digital_orders.status = 'delivered'` est l'état livré ;
//   • une livraison HORS système (`delivery_channel` non nul) est une décision
//     admin explicite, tracée avec canal + note : elle est exclue du scan ;
//   • la création d'une commande n'est JAMAIS une confirmation de paiement.
//
// Ce module ne lit ni la base ni l'environnement : il est directement testable
// par `node --test` (comme `fazercards-auto-delivery.ts`).

/** Motifs d'anomalie, du plus grave au plus défensif. */
export type WatchdogAnomalyReason =
  /** Aucune ligne `orders` pour cette commande livrée. */
  | "no_payment_record"
  /** Ligne `orders` présente mais statut vide (défensif : colonne NOT NULL). */
  | "payment_status_missing"
  /** Statut de paiement différent de `paid` (pending, failed, expired…). */
  | "payment_not_confirmed";

export interface WatchdogOrderInput {
  ref: string;
  /** `digital_orders.status`. */
  status: string;
  /** `digital_orders.delivery_channel` : non nul = livraison hors système (décision admin). */
  deliveryChannel: string | null;
  /** `digital_orders.total_usd` (texte, ex. « 25.00 »). */
  totalUsd: string;
  /** `orders.payment_method` ; null si aucune ligne `orders`. */
  paymentMethod: string | null;
  /** `orders.status` ; null si aucune ligne `orders`. */
  paymentStatus: string | null;
}

export interface WatchdogAnomaly {
  ref: string;
  reason: WatchdogAnomalyReason;
  paymentMethod: string | null;
  paymentStatus: string | null;
  totalUsd: string;
}

/**
 * Classe une ligne (commande digitale + paiement lié) en anomalie ou non.
 *
 * `null` = pas d'anomalie (commande non livrée, livraison hors système tracée,
 * ou paiement confirmé `paid`).
 */
export function classifyDeliveryAnomaly(
  order: WatchdogOrderInput,
): WatchdogAnomaly | null {
  if ((order.status ?? "").trim() !== "delivered") return null;
  // Livraison hors système : l'admin a choisi de livrer par un autre canal et
  // consigné le motif (`delivery_note`). Décision humaine tracée, pas une
  // livraison automatique fantôme : hors périmètre du watchdog.
  if (order.deliveryChannel != null && String(order.deliveryChannel).trim() !== "")
    return null;

  const base = {
    ref: order.ref,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    totalUsd: order.totalUsd,
  } as const;

  if (order.paymentMethod == null && order.paymentStatus == null) {
    return { ...base, reason: "no_payment_record" };
  }
  if (order.paymentStatus == null) {
    return { ...base, reason: "payment_status_missing" };
  }
  if (String(order.paymentStatus).trim() !== "paid") {
    return { ...base, reason: "payment_not_confirmed" };
  }
  return null;
}

/** Libellé lisible d'un motif, pour l'alerte et la trace. */
export function watchdogReasonLabel(reason: WatchdogAnomalyReason): string {
  switch (reason) {
    case "no_payment_record":
      return "aucune ligne de paiement (orders) pour cette commande livrée";
    case "payment_status_missing":
      return "statut de paiement absent (null) sur une commande livrée";
    case "payment_not_confirmed":
      return "paiement non confirmé sur une commande livrée";
  }
}

/* ------------------------- Déduplication des alertes ------------------------ */

/** Délai avant de re-alerter sur une anomalie qui PERSISTE (6 h). */
export const WATCHDOG_ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export interface WatchdogAlertState {
  ref: string;
  lastAlertedAt: Date;
  alertCount: number;
}

export type WatchdogAlertDecision =
  /** Première détection : alerter et créer l'état. */
  | "alert_new"
  /** Anomalie toujours présente après le délai de répétition : re-alerter. */
  | "alert_repeat"
  /** Anomalie déjà signalée récemment : silence. */
  | "silent";

/**
 * Décide de l'envoi pour une anomalie détectée, à partir de son état connu.
 *
 * La résolution (anomalie disparue) n'est pas une décision d'envoi : l'appelant
 * supprime l'état, ce qui fait qu'une RÉAPPARITION ultérieure sera traitée
 * comme une première détection (`alert_new`).
 */
export function decideWatchdogAlert(
  state: WatchdogAlertState | null,
  now: Date,
  cooldownMs: number = WATCHDOG_ALERT_COOLDOWN_MS,
): WatchdogAlertDecision {
  if (!state) return "alert_new";
  const last = state.lastAlertedAt instanceof Date ? state.lastAlertedAt : null;
  if (!last || Number.isNaN(last.getTime())) return "alert_new";
  if (now.getTime() - last.getTime() >= cooldownMs) return "alert_repeat";
  return "silent";
}

/* ------------------------------ Interrupteur ------------------------------ */

/** Valeurs (insensibles à la casse) qui désactivent le watchdog. */
const DISABLED_VALUES = new Set(["0", "off", "false", "no"]);

/**
 * Lit l'état du watchdog (`DELIVERY_WATCHDOG`).
 *
 * Défaut : **activé** (la variable absente ne change rien en production).
 * `0` / `off` / `false` / `no` : désactivé — procédure de désactivation
 * documentée, sans modification de code.
 */
export function deliveryWatchdogEnabled(
  raw: string | undefined | null,
): boolean {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "") return true;
  return !DISABLED_VALUES.has(value);
}

/* -------------------------------- Alerte ---------------------------------- */

/** Échappe les caractères réservés au HTML de Telegram (parse_mode HTML). */
function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Texte de l'alerte Telegram. Aucune donnée sensible : ni e-mail, ni jeton de
 * suivi, ni code, ni nom de client — seulement ce qu'il faut pour agir.
 */
export function buildWatchdogAlertText(
  anomaly: WatchdogAnomaly,
  now: Date,
): string {
  const lines = [
    "🚨 <b>Livraison sans paiement confirmé</b>",
    `Référence : <code>${escapeHtml(anomaly.ref)}</code>`,
    `Montant : ${escapeHtml(anomaly.totalUsd || "—")} USD`,
    `Moyen de paiement : ${escapeHtml(anomaly.paymentMethod || "inconnu")}`,
    `Anomalie : ${escapeHtml(watchdogReasonLabel(anomaly.reason))}`,
    `Détecté le : ${now.toISOString().replace("T", " ").slice(0, 16)} UTC`,
    "Action : vérifier la commande dans /admin/digital/orders et l'historique fournisseur.",
  ];
  return lines.join("\n");
}
