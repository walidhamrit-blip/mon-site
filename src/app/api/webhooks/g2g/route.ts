import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, ensureSchema, pool } from "@/db";
import { g2gDeliveries, g2gOfferMappings, webhookEvents, type G2gOfferMapping } from "@/db/schema";
import { parseG2gExpiresAt } from "@/lib/g2g-dispatch-intent";
import {
  applyKillSwitch,
  g2gAutoDeliveryEnabled,
  g2gFeePercent,
  planG2gFulfilment,
  type G2gFulfilmentDecision,
  type G2gFulfilmentPlan,
} from "@/lib/g2g-fulfilment-core";
import {
  g2gConfig,
  g2gConfigured,
  g2gGetOffer,
  type G2gOffer,
} from "@/lib/g2g";
import {
  parseG2gDeliveryEvent,
  verifyG2gWebhookSignature,
} from "@/lib/g2g-core";
import { payloadHash, settleWebhookEvent } from "@/lib/delivery-queue";
import { webhookEventKey } from "@/lib/delivery-queue-core";
import { purchaseG2gDelivery, type G2gPurchaseOutcome } from "@/lib/g2g-purchase";
import { fazercardsGiftCardCards } from "@/lib/fazercards";
import {
  PILOT_CANDIDATE_OFFER_ID,
  automaticDeliveryVerified,
  isRetiredG2gOffer,
  isSyntheticDelivery,
  pilotOfferId,
} from "@/lib/g2g-pilot";
import { notifyTelegramAdmin } from "@/lib/telegram";

/**
 * Réception des webhooks G2G OpenAPI v2 (PHASE 1 : « shadow mode »).
 *
 * À déclarer dans g2g.com → Avatar → API Integration → Webhook :
 *   Callback URL : https://<domaine>/api/webhooks/g2g
 *   Secret token : généré par G2G, stocké dans G2G_WEBHOOK_SECRET_TOKEN
 *   Events       : order.api_delivery
 *
 * La signature `g2g-signature` est vérifiée AVANT toute lecture du corps.
 * Le corps brut n'est jamais journalisé, et AUCUN code ni secret n'est
 * renvoyé. Les événements sont dédupliqués par `delivery_id` via la table
 * `webhook_events` (déjà utilisée par l'IPN NOWPayments).
 *
 * ⚠️ ACHAT PILOTE CONDITIONNEL — Ce webhook contient bien un chemin d'achat
 * fournisseur (brique 1 de la phase 2), mais il est inerte par défaut. Il ne
 * peut dépenser que si TOUTES les conditions sont réunies : coupe-circuit
 * `G2G_AUTO_DELIVERY=1`, offre pilote `G1795521210943KM` désignée par
 * `G2G_PILOT_OFFER_ID`, événement réel (non synthétique) sur cette offre en
 * quantité 1, correspondance activée, marge et échéance valides, solde
 * fournisseur suffisant. Hors de ce périmètre, ou coupe-circuit baissé,
 * aucune dépense n'est possible. Tant que le pilote n'est pas validé,
 * garder `api_qty = 0` sur les offres G2G.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function noStoreJson(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}

/**
 * Réponse explicite pour qui ouvre l'URL dans un navigateur.
 *
 * La route n'accepte QUE les `POST` signés de G2G. Sans ce handler, un `GET`
 * produisait une page d'erreur nue (« This page isn't working right now » /
 * HTTP ERROR 405) qui laissait croire à une route absente ou cassée — alors
 * qu'un 405 est au contraire la preuve qu'elle est déployée (une route
 * inexistante renvoie 404).
 *
 * On garde strictement le même statut 405 : aucune information sur la
 * configuration, aucun secret, aucune donnée d'événement n'est exposé.
 */
export async function GET() {
  return noStoreJson(
    {
      ok: false,
      error: "method_not_allowed",
      message:
        "Cette URL est un webhook G2G : elle n'accepte que les POST signés (événement order.api_delivery). Ce 405 est normal et confirme que la route est déployée.",
    },
    405,
    { Allow: "POST" },
  );
}

export async function POST(req: Request) {
  // Corps brut : la signature porte sur l'URL + userId + timestamp (pas sur
  // le corps), mais on garde le texte exact pour l'empreinte d'idempotence.
  const rawBody = await req.text();
  const cfg = g2gConfig();
  const signature = req.headers.get("g2g-signature") ?? "";
  const timestamp = req.headers.get("g2g-timestamp") ?? "";
  const headerUserId = (req.headers.get("g2g-userid") ?? "").trim();

  if (!cfg.webhookSecretToken || !cfg.webhookUrl || !cfg.userId) {
    console.warn("[g2g][webhook] secret token / callback URL / user id absent");
    return noStoreJson({ ok: false, error: "not_configured" }, 503);
  }

  // La doc ne liste que `g2g-signature` et `g2g-timestamp` côté webhook ;
  // si G2G ajoute `g2g-userid`, on l'accepte comme second candidat. Dans
  // tous les cas la vérification exige le secret token.
  const userIds = Array.from(new Set([cfg.userId, headerUserId].filter(Boolean)));
  const verified = userIds.some((userId) =>
    verifyG2gWebhookSignature({
      secretToken: cfg.webhookSecretToken,
      webhookUrl: cfg.webhookUrl,
      userId,
      apiKey: cfg.apiKey,
      timestamp,
      signature,
    }),
  );
  if (!verified) {
    console.warn("[g2g][webhook] signature ou timestamp invalide — rejet");
    return noStoreJson({ ok: false, error: "invalid_signature" }, 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return noStoreJson({ ok: false, error: "invalid_json" }, 400);
  }

  const parsed = parseG2gDeliveryEvent(payload);
  if (!parsed.ok) {
    if (parsed.reason === "unsupported_event") {
      // Les autres événements (order.created, offer.updated …) ne doivent
      // jamais déclencher d'achat : on les accuse réception sans les traiter.
      return noStoreJson({ ok: true, ignored: true, eventType: parsed.eventType });
    }
    return noStoreJson({ ok: false, error: parsed.reason }, 400);
  }
  const event = parsed.event;
  // Un événement de test interne ne doit jamais déclencher d’achat réel.
  const isSyntheticTest = isSyntheticDelivery(event.deliveryId, event.orderId);

  // Réservation et trace minimale sont insérées dans une même transaction.
  // Un crash ultérieur laisse une ligne planned, surveillée par la file et
  // soumise à rapprochement humain, jamais à un nouvel achat automatique.
  const webhookKey = webhookEventKey("g2g", event.deliveryId, event.eventType);
  if (!webhookKey) return noStoreJson({ ok: false, error: "invalid_event_key" }, 400);
  try {
    await ensureSchema();
    const hash = await payloadHash(rawBody);
    const fresh = await db.transaction(async (tx) => {
      const reserved = await tx.insert(webhookEvents).values({
        provider: "g2g", eventKey: webhookKey, payloadHash: hash,
        eventStatus: event.eventType, outcome: "received",
      }).onConflictDoNothing({ target: webhookEvents.eventKey }).returning({ id: webhookEvents.id });
      if (reserved.length === 0) return false;
      const delivery = await tx.insert(g2gDeliveries).values({
        deliveryId: event.deliveryId, orderId: event.orderId, offerId: event.offerId,
        requestedQty: event.requestedQty, decision: "pending_review", status: "planned",
        detail: "Réception enregistrée ; décision en cours.",
      }).onConflictDoNothing({ target: g2gDeliveries.deliveryId }).returning({ id: g2gDeliveries.id });
      return delivery.length > 0;
    });
    if (!fresh) return noStoreJson({ ok: true, duplicate: true });
  } catch (error) {
    console.warn("[g2g][webhook] réservation et trace indisponibles :", error instanceof Error ? error.message : error);
    return noStoreJson({ ok: false, error: "idempotency_unavailable" }, 503);
  }

  let mappingFound = false;
  let mappingEnabled = false;
  let mapping: G2gOfferMapping | null = null;
  try {
    await ensureSchema();
    const rows = await db
      .select()
      .from(g2gOfferMappings)
      .where(eq(g2gOfferMappings.offerId, event.offerId))
      .limit(1);
    mapping = rows[0] ?? null;
    mappingFound = rows.length > 0;
    mappingEnabled = rows[0]?.enabled === true;
  } catch (error) {
    console.error(
      "[g2g][webhook] mapping illisible :",
      error instanceof Error ? error.message : error,
    );
    // La trace planned sera escaladée pour un rapprochement manuel.
    return noStoreJson({ ok: false, error: "db_unavailable" }, 503);
  }

  // Coupe-circuit global : tant qu'il n'est pas activé, AUCUN achat n'est
  // possible, quel que soit l'état de la correspondance.
  const autoDeliveryEnabled = g2gAutoDeliveryEnabled(process.env.G2G_AUTO_DELIVERY);

  /**
   * Répétition générale de la phase 2.
   *
   * On calcule la décision qu'on PRENDRAIT, et on la consigne. Le calcul
   * lui-même ne dépense rien : l'achat éventuel passe ensuite par
   * `shouldPurchaseNow()` et les gardes strictes du pilote. Cela permet de
   * voir, sur des événements réels, exactement ce que l'automation ferait
   * avant de l'autoriser.
   */
  let decision: G2gFulfilmentDecision = mappingFound ? "offer_unreadable" : "mapping_disabled";
  let plan: G2gFulfilmentPlan | null = null;
  let offerUnreadable: string | null = null;

  if (mapping) {
    let offer: G2gOffer | null = null;
    if (g2gConfigured()) {
      try {
        const response = await g2gGetOffer(event.offerId);
        offer = response.payload ?? null;
      } catch (error) {
        offerUnreadable = error instanceof Error ? error.message : String(error);
        console.warn("[g2g][webhook] offre illisible :", offerUnreadable);
      }
    } else {
      offerUnreadable = "clés API G2G absentes";
    }

    if (offer) {
      // Vérifier le SKU et son coût actuel, jamais le seul prix mis en cache.
      let supplierCostUsd = 0;
      if (mapping.supplierKind === "gift_card" && mapping.categoryId && mapping.supplierSkuId) {
        try {
          const cards = await fazercardsGiftCardCards(mapping.categoryId);
          const sku = cards.offers.find((item) => item.card_id === mapping.supplierSkuId);
          if (sku && sku.stock >= event.requestedQty && event.requestedQty >= sku.min_order_quantity && event.requestedQty <= sku.max_order_quantity) {
            supplierCostUsd = Number(sku.price_usd);
          }
        } catch (error) {
          console.warn("[g2g][webhook] SKU fournisseur illisible :", error instanceof Error ? error.message : error);
        }
      }
      plan = planG2gFulfilment({
        mappingEnabled: mapping.enabled,
        /**
         * « Comme si » l'automation était activée — VOLONTAIRE, et sans
         * risque puisqu'aucun achat n'est câblé.
         *
         * Le coupe-circuit est vérifié en tête de `planG2gFulfilment` : le
         * laisser ici masquerait marge, plafond et format de code derrière
         * un sempiternel `kill_switch_off`, et la répétition générale
         * n'apprendrait rien. On calcule donc la décision hypothétique,
         * puis `applyKillSwitch()` la retient si elle aurait acheté.
         */
        autoDeliveryEnabled: true,
        feePercent: g2gFeePercent(process.env.G2G_FEE_PERCENT),
        offerUnitPrice: offer.unit_price ?? null,
        offerCurrency: offer.currency ?? "",
        offerDeliveryType: offer.delivery_type ?? null,
        offerCodeLabel: offer.code_label ?? null,
        supplierCostUsd,
        saleCurrency: mapping.saleCurrency,
        conversionRateUsd: Number(mapping.conversionRateUsd ?? 1),
        conversionCostUsd: Number(mapping.conversionCostUsd ?? 0),
        minMarginPercent: mapping.minMarginPercent,
        maxCostUsd: Number(mapping.maxCostUsd ?? 0) || 0,
        requestedQty: event.requestedQty,
      });
      decision = applyKillSwitch(plan.decision, autoDeliveryEnabled);
    }
  }

  // Journal de la décision : identifiants, montants et verdict uniquement.
  // Jamais de code, jamais de donnée acheteur, jamais de secret.
  console.info(
    `[g2g][webhook] order.api_delivery order=${event.orderId} offer=${event.offerId} delivery=${event.deliveryId} qty=${event.requestedQty} mapping=${mappingFound ? (mappingEnabled ? "enabled" : "disabled") : "absent"} decision=${decision}${plan ? ` hypothetique=${plan.decision}` : ""}${plan ? ` prix=${plan.unitPrice} cout=${plan.supplierCostUsd} commission=${plan.feePercent}% net=${plan.netRevenueUsd} marge=${plan.netMarginPercent}%` : ""}${offerUnreadable ? ` offer_illisible=1` : ""} coupe_circuit=${autoDeliveryEnabled ? "on" : "off"} achat=aucun`,
  );

  const eligibleForAutoPurchase =
    decision === "proceed" && !isSyntheticTest && automaticDeliveryVerified();

  try {
    await db.update(g2gDeliveries).set({
      decision,
      status: offerUnreadable ? "failed" : eligibleForAutoPurchase ? "planned" : "skipped",
      unitPriceUsd: plan && plan.unitPrice > 0 ? String(plan.unitPrice) : null,
      supplierCostUsd: plan && plan.supplierCostUsd > 0 ? String(plan.supplierCostUsd) : null,
      netMarginPercent: plan ? String(plan.netMarginPercent) : null,
      detail: offerUnreadable ? `Offre G2G illisible : ${offerUnreadable}` :
        plan
          ? eligibleForAutoPurchase
            ? `${plan.summary} — contrôle d'échéance et achat pilote en cours.`
            : `${plan.summary} — livraison automatique non vérifiée : intervention manuelle.`
          : decision,
      updatedAt: new Date(),
    }).where(eq(g2gDeliveries.deliveryId, event.deliveryId));
  } catch (error) {
    // La trace minimale planned reste en base et sera escaladée après délai.
    console.warn("[g2g][webhook] décision non enregistrée :", error instanceof Error ? error.message : error);
    return noStoreJson({ ok: false, error: "delivery_log_unavailable" }, 503);
  }

  /**
   * Achat juste-à-temps (brique 1 de la phase 2).
   *
   * La journalisation précède volontairement cet appel : la ligne doit
   * exister pour pouvoir être réclamée atomiquement.
   *
   * En pratique, ceci ne dépense rien tant que `G2G_AUTO_DELIVERY` n'est
   * pas à « 1 » — la porte `shouldPurchaseNow()` exige que la décision
   * RÉELLE soit `proceed`, ce qui est impossible coupe-circuit baissé.
   */
  let purchase: G2gPurchaseOutcome | null = null;
  if (decision === "proceed" && !isSyntheticTest && automaticDeliveryVerified()) {
    const normalizedOffer = event.offerId.trim().toUpperCase();
    const configuredPilot = pilotOfferId(process.env.G2G_PILOT_OFFER_ID);
    const parsedExpiresAt = parseG2gExpiresAt(event.expiredAt);
    const pilotScopeValid =
      configuredPilot === PILOT_CANDIDATE_OFFER_ID &&
      !isRetiredG2gOffer(normalizedOffer) &&
      normalizedOffer === PILOT_CANDIDATE_OFFER_ID &&
      event.requestedQty === 1;
    const deadlineValid =
      parsedExpiresAt !== null && parsedExpiresAt.getTime() > Date.now() + 15_000;

    if (!pilotScopeValid || !deadlineValid) {
      const guardReason = !pilotScopeValid
        ? "Achat refusé : commande hors périmètre strict du pilote unique."
        : "Achat refusé : échéance G2G absente ou trop proche.";
      purchase = { outcome: "not_eligible", reason: guardReason };
      await db
        .update(g2gDeliveries)
        .set({
          status: "skipped",
          nextAttemptAt: null,
          detail: guardReason,
          updatedAt: new Date(),
        })
        .where(eq(g2gDeliveries.deliveryId, event.deliveryId))
        .catch(() => {});
    } else {
      try {
        // Persistance obligatoire de l'échéance G2G AVANT tout achat fournisseur.
        // Si la migration SQL n'a pas été appliquée, cet UPDATE échoue et aucun achat n'est lancé.
        await pool.query(
          "UPDATE g2g_deliveries SET expires_at = $1 WHERE delivery_id = $2",
          [parsedExpiresAt, event.deliveryId],
        );
        purchase = await purchaseG2gDelivery({
          deliveryId: event.deliveryId,
          orderId: event.orderId,
          offerId: event.offerId,
          requestedQty: event.requestedQty,
          categoryId: mapping?.categoryId,
          cardId: mapping?.supplierSkuId,
          plan,
          autoDeliveryEnabled,
        });
        console.info(
          `[g2g][webhook] achat delivery=${event.deliveryId} issue=${purchase.outcome}${
            purchase.outcome === "purchased" ? ` ref=${purchase.supplierOrderRef}` : ""
          }`,
        );
      } catch (error) {
        // Ne jamais propager : l'événement a été reçu et tracé. Mieux vaut
        // une alerte qu'un 503 qui ferait rejouer G2G sans fin.
        const errMsg = error instanceof Error ? error.message : String(error);
        console.error("[g2g][webhook] achat impossible :", errMsg);
        purchase = { outcome: "failed", reason: "Persistance d'échéance ou achat impossible." };
        await db
          .update(g2gDeliveries)
          .set({
            status: "failed",
            nextAttemptAt: null,
            detail: "Achat bloqué avant dépense (échéance non persistée ou erreur interne).",
            updatedAt: new Date(),
          })
          .where(eq(g2gDeliveries.deliveryId, event.deliveryId))
          .catch(() => {});
      }
    }
  }

  // Une seule voie de livraison : la file réclame la ligne avant traitement.
  const deliveredSync = false;

  try {
    await notifyTelegramAdmin(
      [
        purchase?.outcome === "purchased"
          ? deliveredSync
            ? "💳 G2G — ACHAT EFFECTUÉ ET LIVRÉ"
            : "💳 G2G — ACHAT EFFECTUÉ, livraison en cours"
          : "🛰️ G2G — événement reçu (aucun achat automatique)",
        `Commande : ${event.orderId}`,
        `Offre : ${event.offerId}`,
        `Livraison : ${event.deliveryId} · qté ${event.requestedQty}`,
        `Mapping : ${mappingFound ? (mappingEnabled ? "actif" : "désactivé") : "absent"}`,
        plan
          ? `Décision : ${decision} — ${plan.summary}`
          : `Décision : ${decision}${offerUnreadable ? " (offre illisible)" : ""}`,
        plan
          ? `Prix ${plan.unitPrice} $ · coût ${plan.supplierCostUsd} $ · commission ${plan.feePercent} %`
          : null,
        plan
          ? `Net ${plan.netRevenueUsd} $ → marge ${plan.netMarginPercent} % (seuil ${mapping?.minMarginPercent ?? "?"} %)`
          : null,
        plan && !autoDeliveryEnabled
          ? `Si l'automation était activée : ${plan.decision} (marge ${plan.netMarginPercent} %)`
          : null,
        purchase
          ? `Achat : ${purchase.outcome}${
              purchase.outcome === "purchased" ? ` (réf. ${purchase.supplierOrderRef})` : ""
            }`
          : null,
        // De l'argent est sorti sans livraison automatique : c'est le seul
        // cas qui exige une intervention humaine immédiate.
        purchase?.outcome === "purchased" && !deliveredSync
          ? "⚠️ À LIVRER À LA MAIN — le code n'a pas encore été récupéré chez FazerCards ; la file de livraison retry automatiquement."
          : null,
        purchase?.outcome === "failed"
          ? `⚠️ Échec d'achat : ${purchase.reason}`
          : null,
        purchase?.outcome === "insufficient_balance"
          ? `⚠️ Solde fournisseur insuffisant : ${purchase.balanceUsd} $ pour ${purchase.neededUsd} $ nécessaires. Recharger FazerCards.`
          : null,
        purchase?.outcome === "balance_unknown"
          ? `⚠️ Solde fournisseur illisible : ${purchase.reason} — aucun achat tenté.`
          : null,
        purchase?.outcome === "purchased" && !deliveredSync
          ? "Action : si la file ne livre pas dans quelques minutes, récupérer le code chez FazerCards et livrer manuellement sur G2G."
          : purchase?.outcome === "purchased"
            ? "Action : livraison tentée en synchrone ; vérifier le statut si l'acheteur ne reçoit rien."
            : "Action : garder api_qty = 0 et traiter manuellement si une vente est en cours.",
      ]
        .filter((line): line is string => Boolean(line))
        .join("\n"),
    );
  } catch (error) {
    console.warn(
      "[g2g][webhook] alerte Telegram impossible :",
      error instanceof Error ? error.message : error,
    );
  }

  await settleWebhookEvent(webhookKey, "ignored");

  const deliveryVerified = automaticDeliveryVerified();
  const didPurchase = purchase?.outcome === "purchased";

  return noStoreJson({
    ok: true,
    dry_run: !didPurchase,
    /** Vrai uniquement lorsque le pilote est armé et vérifié. */
    auto_delivery: deliveryVerified && autoDeliveryEnabled,
    auto_delivery_enabled: autoDeliveryEnabled,
    mapping: mappingFound ? (mappingEnabled ? "enabled" : "disabled") : "absent",
    decision,
    /** Ce qui se serait passé si le coupe-circuit était activé. */
    hypothetical_decision: plan?.decision ?? null,
    delivery_verified: deliveryVerified,
    net_margin_percent: plan?.netMarginPercent ?? null,
    /**
     * Prix de vente relu chez G2G et commission appliquée — de quoi
     * relire un verdict sans ouvrir les logs. Le coût fournisseur est
     * délibérément absent : cette réponse revient à G2G sur un vrai
     * événement, et notre prix d'achat ne les regarde pas.
     */
    unit_price_usd: plan?.unitPrice ?? null,
    fee_percent: plan?.feePercent ?? null,
    purchased: didPurchase,
    purchase_outcome: purchase?.outcome ?? null,
  });
}
