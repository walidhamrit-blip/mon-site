// Watchdog de cohérence livraison/paiement — exécution (base + Telegram).
//
// Scandale les commandes marquées « livrées » dont le paiement n'est pas
// confirmé (motif de l'incident du 05/12/2026) et alerte l'administrateur sur
// Telegram, avec déduplication par référence.
//
// ⚠️ Ce module est STRICTEMENT en lecture sur les commandes et les paiements :
// il ne modifie jamais `digital_orders` ni `orders`, ne déclenche aucun achat
// fournisseur et aucune livraison. Ses seules écritures sont son propre état
// de déduplication (`delivery_watchdog_alerts`) et une trace dans le journal
// de sécurité admin (`admin_security_events`).
//
// Fréquence : branché sur le cron existant `/api/cron/digital-orders`
// (ping toutes les 5 min) → détection en moins de 5 minutes.
// Désactivation : `DELIVERY_WATCHDOG=0` (voir delivery-watchdog-core.ts).

import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import {
  adminSecurityEvents,
  deliveryWatchdogAlerts,
  digitalOrders,
  orders,
} from "@/db/schema";
import { notifyTelegramAdmin } from "@/lib/telegram";
import {
  buildWatchdogAlertText,
  classifyDeliveryAnomaly,
  decideWatchdogAlert,
  deliveryWatchdogEnabled,
  watchdogReasonLabel,
  type WatchdogAlertState,
  type WatchdogAnomaly,
} from "@/lib/delivery-watchdog-core";

export interface DeliveryWatchdogReport {
  /** Faux si `DELIVERY_WATCHDOG=0` : rien n'a été exécuté. */
  enabled: boolean;
  /** Vrai en mode diagnostic : aucun envoi, aucune écriture. */
  dryRun: boolean;
  /** Commandes livrées examinées. */
  scanned: number;
  /** Anomalies détectées à ce passage. */
  anomalies: number;
  /** Alertes Telegram envoyées avec succès. */
  alertsSent: number;
  /** Échecs d'envoi : l'état n'est pas mis à jour, réessai au prochain passage. */
  alertFailures: number;
  /** États de déduplication supprimés (anomalie résolue). */
  cleared: number;
  /** Détail des anomalies (diagnostic / logs). */
  details: WatchdogAnomaly[];
}

/** Lignes livrées via le système (hors livraisons hors-système tracées). */
const DELIVERED_VIA_SYSTEM = and(
  eq(digitalOrders.status, "delivered"),
  or(
    isNull(digitalOrders.deliveryChannel),
    eq(digitalOrders.deliveryChannel, ""),
  ),
);

/**
 * Exécute un passage du watchdog.
 *
 * Ne lève jamais pour une anomalie métier : un échec d'envoi Telegram est
 * compté et réessayé au passage suivant, sans jamais bloquer le cron appelant.
 */
export async function runDeliveryWatchdog(
  options: { dryRun?: boolean; now?: Date } = {},
): Promise<DeliveryWatchdogReport> {
  const dryRun = options.dryRun === true;
  const now = options.now ?? new Date();
  const empty: DeliveryWatchdogReport = {
    enabled: true,
    dryRun,
    scanned: 0,
    anomalies: 0,
    alertsSent: 0,
    alertFailures: 0,
    cleared: 0,
    details: [],
  };

  if (!deliveryWatchdogEnabled(process.env.DELIVERY_WATCHDOG)) {
    return { ...empty, enabled: false };
  }

  await ensureSchema();

  // 1. Scan : commandes livrées via le système dont le paiement n'est pas
  //    confirmé (ligne orders absente, statut vide, ou statut ≠ paid).
  const rows = await db
    .select({
      ref: digitalOrders.ref,
      status: digitalOrders.status,
      deliveryChannel: digitalOrders.deliveryChannel,
      totalUsd: digitalOrders.totalUsd,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.status,
    })
    .from(digitalOrders)
    .leftJoin(orders, eq(orders.ref, digitalOrders.ref))
    .where(
      and(
        DELIVERED_VIA_SYSTEM,
        or(isNull(orders.status), ne(orders.status, "paid")),
      ),
    );

  const anomalies = rows
    .map((row) =>
      classifyDeliveryAnomaly({
        ref: row.ref,
        status: row.status,
        deliveryChannel: row.deliveryChannel,
        totalUsd: row.totalUsd,
        paymentMethod: row.paymentMethod,
        paymentStatus: row.paymentStatus,
      }),
    )
    .filter((anomaly): anomaly is WatchdogAnomaly => anomaly !== null);

  const [scannedRow] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(digitalOrders)
    .where(DELIVERED_VIA_SYSTEM);

  const report: DeliveryWatchdogReport = {
    ...empty,
    scanned: Number(scannedRow?.value ?? 0),
    anomalies: anomalies.length,
    details: anomalies,
  };

  // 2. État de déduplication connu.
  const states = await db.select().from(deliveryWatchdogAlerts);
  const stateByRef = new Map<string, WatchdogAlertState>(
    states.map((state) => [
      state.ref,
      {
        ref: state.ref,
        lastAlertedAt: state.lastAlertedAt,
        alertCount: state.alertCount,
      },
    ]),
  );

  // 3. Anomalies résolues : on oublie l'état pour qu'une réapparition
  //    ultérieure soit traitée comme une première détection.
  const currentRefs = new Set(anomalies.map((anomaly) => anomaly.ref));
  const resolved = states.filter((state) => !currentRefs.has(state.ref));
  if (!dryRun && resolved.length > 0) {
    for (const state of resolved) {
      await db
        .delete(deliveryWatchdogAlerts)
        .where(eq(deliveryWatchdogAlerts.ref, state.ref));
    }
    report.cleared = resolved.length;
  }

  // 4. Alertes, avec déduplication.
  for (const anomaly of anomalies) {
    const decision = decideWatchdogAlert(
      stateByRef.get(anomaly.ref) ?? null,
      now,
    );
    if (decision === "silent") continue;

    if (dryRun) {
      console.info(
        "[delivery][watchdog][dry]",
        JSON.stringify({ decision, ref: anomaly.ref, reason: anomaly.reason }),
      );
      continue;
    }

    const text = buildWatchdogAlertText(anomaly, now);
    const sent = await notifyTelegramAdmin(text, undefined, {
      parseMode: "HTML",
      timeoutMs: 8000,
    });

    if (!sent.ok) {
      // Échec d'envoi : l'état n'est PAS mis à jour → le prochain passage
      // réessaiera (la décision restera `alert_new` / `alert_repeat`).
      report.alertFailures += 1;
      console.warn(
        "[delivery][watchdog] alerte non envoyée :",
        sent.error ?? "erreur inconnue",
        JSON.stringify({ ref: anomaly.ref, reason: anomaly.reason }),
      );
      continue;
    }

    report.alertsSent += 1;
    const previous = stateByRef.get(anomaly.ref) ?? null;
    if (previous) {
      await db
        .update(deliveryWatchdogAlerts)
        .set({
          lastAlertedAt: now,
          alertCount: previous.alertCount + 1,
          lastReason: anomaly.reason,
        })
        .where(eq(deliveryWatchdogAlerts.ref, anomaly.ref));
    } else {
      await db.insert(deliveryWatchdogAlerts).values({
        ref: anomaly.ref,
        firstSeenAt: now,
        lastAlertedAt: now,
        alertCount: 1,
        lastReason: anomaly.reason,
      });
    }

    // Trace exploitable dans le journal admin existant (/admin/acces).
    await db.insert(adminSecurityEvents).values({
      eventType: "delivery_watchdog_alert",
      ip: null,
      fingerprint: null,
      details: `${anomaly.ref} · ${watchdogReasonLabel(anomaly.reason)} · paiement=${anomaly.paymentStatus ?? "absent"} · ${anomaly.totalUsd} USD`.slice(
        0,
        240,
      ),
    });

    console.info(
      "[delivery][watchdog] alerte envoyée",
      JSON.stringify({
        decision,
        ref: anomaly.ref,
        reason: anomaly.reason,
        paymentStatus: anomaly.paymentStatus,
      }),
    );
  }

  return report;
}
