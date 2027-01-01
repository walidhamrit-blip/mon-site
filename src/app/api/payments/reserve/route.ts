import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { orders } from "@/db/schema";
import { siteConfig } from "@/lib/config";
import { getSiteData } from "@/lib/store";
import { siteBaseUrl } from "@/lib/site-url";
import {
  containsScriptLikeSingleLine,
  containsScriptLikeText,
} from "@/lib/script-guard";
import { resolveDemoClassification } from "@/lib/classification";
import {
  createInvoice,
  nowPaymentsConfigured,
  type CreatedInvoice,
} from "@/lib/nowpayments";
import {
  createTrackingToken,
  newOrderReference,
  trackingQuery,
} from "@/lib/order-tracking";
import { checkRateLimit, clientIpKeyFromHeaders } from "@/lib/rate-limit";
import {
  pendingCheckoutGuardResponse,
  paymentBlockGuardResponse,
} from "@/lib/payment-block";
import {
  insertPreparedManualPayment,
  isManualPaymentDuplicateError,
  ManualPaymentError,
  prepareManualPaymentForSite,
} from "@/lib/manual-payments";
import {
  MANUAL_PAYMENT_CURRENCIES,
  MANUAL_PAYMENT_LIMITS,
  MANUAL_PAYMENT_METHODS,
} from "@/lib/manual-payment-core";
import { createPayGateCardSession, isPayGateError } from "@/lib/paygate";
import { sendManualPaymentReviewNotice } from "@/lib/digital-emails";
import { adminNoticeFailureDetail } from "@/lib/digital-email-log-core";
import { enforceSameOrigin } from "@/lib/csrf";
import { localizedPath } from "@/lib/locale";
import {
  gatewayDetail,
  databaseDetail,
  logPaymentError,
} from "@/lib/payment-error-response";

/**
 * Réservation prioritaire : le client verse un petit acompte (1 $ par
 * défaut, réglable dans /admin/settings) pour prendre une place en avance
 * dans le planning, sur un site précis du portfolio.
 *
 * Le montant est calculé côté serveur depuis la configuration « vivante » :
 * le navigateur ne peut pas choisir un autre prix. Une commande de type
 * `reservation` est créée puis une facture NOWPayments est générée ; la
 * confirmation arrive par le même webhook IPN que les formules.
 */

interface ErrorDetail {
  source: "config" | "database" | "nowpayments" | "paygate" | "input";
  status: number | null;
  message: string;
}

function errorResponse(error: string, httpStatus: number, detail: ErrorDetail) {
  return NextResponse.json({ ok: false, error, detail }, { status: httpStatus });
}

// `gatewayDetail` / `databaseDetail` sont importés du module PUR
// `@/lib/payment-error-response` : le masquage est TOUJOURS actif (pas de
// condition `NODE_ENV`), y compris en Preview / Staging. `logPaymentError`
// produit des logs structurés et expurgés (code + statut uniquement, jamais
// le corps brut du fournisseur).

/* Limitation par IP + empreinte UA (cf. src/lib/rate-limit.ts) : évite
 * qu'une même personne crée des dizaines de factures de 1 $.
 * Note : sur Railway, la limite s'applique par processus/réplica (la
 * mémoire n'est pas partagée entre réplicas) — c'est volontairement
 * plus permissif que la valeur affichée. */
const RESERVE_LIMIT = {
  windowMs: 10 * 60 * 1000,
  max: 8,
  // Anti-rafale : bloque les rafales courtes (5 requêtes en 1 s).
  minIntervalMs: 800,
  prefix: "reserve",
} as const;

const reserveSchema = z.object({
  demoSlug: z.string().min(1).max(120),
  name: z
    .string()
    .max(120)
    .refine((value) => !containsScriptLikeSingleLine(value), "Nom invalide.")
    .optional(),
  email: z
    .string()
    .email("Email invalide")
    .max(254)
    .refine((value) => !containsScriptLikeSingleLine(value), "Email invalide."),
  phone: z
    .string()
    .max(40)
    .refine((value) => !containsScriptLikeSingleLine(value), "Téléphone invalide.")
    .optional(),
  locale: z.enum(["ar", "en"]).optional(),
  utm: z
    .string()
    .max(500)
    .refine((value) => !containsScriptLikeSingleLine(value), "Origine invalide.")
    .optional(),
  paymentMethod: z.enum(["nowpayments", "paygate", "manual"]).optional(),
  /**
   * Acompte réglé par virement manuel (Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna).
   * Aucune facture crypto n'est alors créée et la réservation n'est
   * confirmée qu'après vérification humaine de la réception.
   */
  manualPayment: z
    .object({
      method: z.enum(MANUAL_PAYMENT_METHODS),
      senderName: z
        .string()
        .trim()
        .min(2)
        .max(MANUAL_PAYMENT_LIMITS.senderName)
        .refine((value) => !containsScriptLikeSingleLine(value), "Nom invalide."),
      senderAccount: z
        .string()
        .trim()
        .min(3)
        .max(MANUAL_PAYMENT_LIMITS.senderAccount)
        .refine((value) => !containsScriptLikeSingleLine(value), "Compte invalide."),
      transactionRef: z
        .string()
        .trim()
        .min(3)
        .max(MANUAL_PAYMENT_LIMITS.transactionRef)
        .refine((value) => !containsScriptLikeSingleLine(value), "Référence invalide."),
      note: z
        .string()
        .trim()
        .max(MANUAL_PAYMENT_LIMITS.note)
        .refine((value) => !containsScriptLikeText(value), "Note invalide.")
        .optional(),
      quoteAccepted: z.boolean().optional(),
      quote: z
        .object({
          method: z.enum(MANUAL_PAYMENT_METHODS),
          amountUsd: z.number(),
          payCurrency: z.enum(MANUAL_PAYMENT_CURRENCIES),
          payRate: z.number(),
          feePercent: z.number(),
          payAmount: z.number(),
        })
        .optional(),
    })
    .optional(),
});

export async function POST(req: Request) {
  // Anti-CSRF : la réservation est déclenchée depuis le site public. On
  // vérifie l'en-tête `Origin` (renvoyé par les navigateurs pour les
  // fetch AJAX cross-origin et par les soumissions POST). Les bots
  // légitimes (curl, Postman) doivent ajouter un en-tête `X-Requested-By`
  // (cf. lib/csrf.ts) — cela évite les soumissions déclenchées depuis un
  // site tiers malveillant à l'insu du visiteur.
  if (!enforceSameOrigin(req)) {
    return errorResponse("csrf", 403, {
      source: "input",
      status: null,
      message: "Origine non autorisée.",
    });
  }

  const decision = checkRateLimit(RESERVE_LIMIT, req);
  if (!decision.allow) {
    return errorResponse("rate_limited", 429, {
      source: "input",
      status: null,
      message: `Trop de réservations en peu de temps — réessayez dans ${Math.max(1, decision.retryAfterSec)} s.`,
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return errorResponse("invalid_json", 400, {
      source: "input",
      status: null,
      message: "Corps JSON invalide",
    });
  }

  const parsed = reserveSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_input", 400, {
      source: "input",
      status: null,
      message: parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "?"}: ${issue.message}`)
        .join(" ; "),
    });
  }

  const data = parsed.data;
  const { config, content } = await getSiteData();

  // Mêmes garde-fous que /api/payments/create : identités bloquées (5
  // échecs consécutifs) et plafond de commandes impayées simultanées.
  const localeForBlock = data.locale === "en" ? "en" : "ar";
  const blockResponse = await paymentBlockGuardResponse(
    req,
    data.email,
    localeForBlock,
  );
  if (blockResponse) return blockResponse;
  const pendingResponse = await pendingCheckoutGuardResponse(
    req,
    data.email,
    localeForBlock,
  );
  if (pendingResponse) return pendingResponse;

  const demo = content.demos.find((item) => item.slug === data.demoSlug);
  if (!demo) {
    return errorResponse("demo_not_found", 404, {
      source: "input",
      status: null,
      message: `Site « ${data.demoSlug} » introuvable`,
    });
  }

  const reservation = config.reservation ?? siteConfig.reservation;
  if (!reservation.enabled) {
    return errorResponse("reservation_disabled", 403, {
      source: "config",
      status: null,
      message:
        "L'offre de réservation est désactivée (Configuration → Réservation).",
    });
  }

  const depositUsd = Number(reservation.depositUsd);
  if (!Number.isFinite(depositUsd) || depositUsd <= 0) {
    return errorResponse("invalid_deposit", 400, {
      source: "config",
      status: null,
      message: `Acompte invalide : ${reservation.depositUsd}`,
    });
  }

  const usesPayGate = data.paymentMethod === "paygate" && !data.manualPayment;

  if (!nowPaymentsConfigured() && !data.manualPayment && !usesPayGate) {
    return errorResponse("gateway_not_configured", 503, {
      source: "config",
      status: null,
      message:
        "NOWPAYMENTS_API_KEY absente du serveur (variable d'environnement non définie ou non appliquée à l'environnement interrogé).",
    });
  }

  const classification = resolveDemoClassification(demo, config.pricing.plans);
  const tierInfo = classification ? `Cat. ${classification.tier}` : "Réservation";
  const categoryLabel = classification
    ? `Cat. ${classification.tier} · ${classification.nameEn}`
    : null;
  const ref = newOrderReference("RSV");
  const tracking = createTrackingToken();

  // 1) Commande en attente — trace immédiate dans /admin/orders.
  let orderId: number;
  try {
    await ensureSchema();
    const inserted = await db
      .insert(orders)
      .values({
        ref,
        trackingTokenHash: tracking.hash,
        kind: "reservation",
        demoSlug: demo.slug,
        planId: "reservation",
        planName: `Réservation — ${demo.titleEn}${
          categoryLabel ? ` (${categoryLabel})` : ""
        }`.slice(0, 190),
        // Colonne historique NOT NULL : montant USD (devise unique).
        amountLyd: String(depositUsd),
        amountUsd: String(depositUsd),
        currency: "usd",
        installments: 1,
        installmentIndex: 1,
        clientName: data.name?.trim() || null,
        email: data.email.trim(),
        phone: data.phone?.trim() || null,
        utm: data.utm || null,
        locale: data.locale ?? null,
        // IP à la création : compteur d'échecs par IP + plafond impayés.
        checkoutIp: clientIpKeyFromHeaders(req.headers),
        ...(data.manualPayment
          ? { paymentMethod: "manual" }
          : usesPayGate
            ? { paymentMethod: "paygate" }
            : {}),
      })
      .returning({ id: orders.id });
    orderId = inserted[0]?.id ?? 0;
  } catch (error) {
    logPaymentError("reservation.order_create_failed", error);
    return errorResponse("save_failed", 500, databaseDetail(error));
  }

  // 2 bis) Acompte réglé par virement manuel : aucune facture. La
  //    réservation reste en attente jusqu'à ce que l'administrateur
  //    constate la réception du montant.
  if (data.manualPayment) {
    let prepared;
    try {
      prepared = await prepareManualPaymentForSite(
        data.manualPayment,
        depositUsd,
        data.locale ?? "ar",
      );
    } catch (error) {
      await db.delete(orders).where(eq(orders.id, orderId)).catch(() => null);
      if (error instanceof ManualPaymentError) {
        return errorResponse(error.code, error.status, {
          source: "input",
          status: null,
          message: error.message,
        });
      }
      throw error;
    }

    try {
      await insertPreparedManualPayment(ref, prepared);
    } catch (error) {
      await db.delete(orders).where(eq(orders.id, orderId)).catch(() => null);
      if (error instanceof ManualPaymentError) return errorResponse(error.code, error.status, { source: "input", status: null, message: error.message });
      if (isManualPaymentDuplicateError(error)) {
        return errorResponse("manual_payment_already_used", 409, {
          source: "input",
          status: null,
          message:
            "Cette référence est déjà rattachée à une commande. Ne la ressaisissez pas : contactez-nous avec votre référence.",
        });
      }
      logPaymentError("reservation.manual_payment_not_recorded", error);
      return errorResponse("save_failed", 500, databaseDetail(error));
    }

    const notice = await sendManualPaymentReviewNotice(
      {
        ref,
        productTitle: `Réservation — ${demo.titleEn}${categoryLabel ? ` (${categoryLabel})` : ""}`,
        recipientName: data.name ?? null,
        recipientEmail: data.email,
        recipientPhone: data.phone ?? null,
      },
      prepared,
      config.name,
      config.url,
      config.email,
    ).catch((error: unknown) => {
      // Message brut de notification (peut contenir des détails internes) :
      // log structuré sans message.
      logPaymentError("reservation.admin_notification_failed", error);
      return null;
    });
    if (notice && !notice.ok) {
      // `adminNoticeFailureDetail` produit le verdict de diagnostic
      // (`refused` / `unknown`) côté serveur. Sa chaîne retournée contient
      // un message brut du fournisseur (provider / error) : elle n'est
      // JAMAIS journalisée. Le diagnostic est conservé (calcul + branchement) ;
      // le log reste structuré et expurgé (pas de détail brut).
      // Échec de notification admin impossible à transmettre : journalisé
      // via `logPaymentError` (scope structuré, sans détail brut).
      const noticeDetail = adminNoticeFailureDetail(notice);
      if (noticeDetail) {
        logPaymentError("reservation.admin_notice_failed", null);
      }
    }

    return NextResponse.json(
      {
        ok: true,
        orderRef: ref,
        trackingToken: tracking.token,
        groupRef: ref,
        installments: 1,
        installmentIndex: 1,
        trancheAmountUsd: depositUsd,
        paymentUrl: `${siteBaseUrl(req)}${localizedPath(
          `/pay/success?${trackingQuery(ref, tracking.token)}`,
          data.locale ?? "ar",
        )}`,
        manualPayment: {
          method: prepared.method,
          payAmount: prepared.quote.payAmount,
          payCurrency: prepared.quote.payCurrency,
          account: prepared.targetAccount,
        },
      },
      { status: 201 },
    );
  }

  const baseUrl = siteBaseUrl(req);
  const trackingParams = trackingQuery(ref, tracking.token);
  const trackingUrl = `${baseUrl}${localizedPath(`/pay/success?${trackingParams}`, data.locale ?? "ar")}`;

  if (usesPayGate) {
    let session;
    try {
      session = await createPayGateCardSession({
        orderRef: ref,
        baseAmountUsd: depositUsd,
        customerEmail: data.email.trim(),
        baseOrigin: baseUrl,
        locale: data.locale ?? "ar",
        accentColor: config.theme?.accent,
      });
    } catch (error) {
      await db.delete(orders).where(eq(orders.id, orderId)).catch(() => null);
      if (isPayGateError(error)) {
        return errorResponse(error.code, error.status, {
          source: error.status >= 500 ? "config" : "input",
          status: error.status,
          message: error.message,
        });
      }
      return errorResponse("gateway_error", 502, gatewayDetail(error));
    }

    await db
      .update(orders)
      .set({
        paymentMethod: "paygate",
        payAddress: session.polygonAddressIn,
        paymentUrl: session.checkoutUrl,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId))
      .catch(() => null);

    return NextResponse.json({
      ok: true,
      orderRef: ref,
      trackingToken: tracking.token,
      trackingUrl,
      demoSlug: demo.slug,
      depositUsd,
      paymentUrl: session.checkoutUrl,
      priceAmount: session.quote.billedUsd,
      priceCurrency: "usd",
    });
  }

  // 2) Facture NOWPayments à 1 $ (page de paiement hébergée).
  //    Les URLs de retour (succès/annulation/IPN) pointent vers
  //    l'environnement réellement utilisé (voir src/lib/site-url.ts).
  let invoice: CreatedInvoice;
  try {
    invoice = await createInvoice({
      priceAmount: depositUsd,
      orderId: ref,
      orderDescription: `${config.name} — ${tierInfo} — ${demo.titleEn} (réservation prioritaire)`,
      ipnCallbackUrl: `${baseUrl}/api/payments/ipn`,
      successUrl: `${baseUrl}${localizedPath(`/pay/success?${trackingParams}`, data.locale ?? "ar")}`,
      cancelUrl: `${baseUrl}${localizedPath(`/pay/cancel?${trackingParams}`, data.locale ?? "ar")}`,
    });
  } catch (error) {
    logPaymentError("reservation.nowpayments_rejected", error);
    // Aucune facture → on retire la ligne orpheline.
    await db.delete(orders).where(eq(orders.id, orderId)).catch(() => null);
    return errorResponse("gateway_error", 502, gatewayDetail(error));
  }

  try {
    await db
      .update(orders)
      .set({ paymentUrl: invoice.invoice_url, updatedAt: new Date() })
      .where(eq(orders.id, orderId));
  } catch (error) {
    logPaymentError("reservation.invoice_link_failed", error);
  }

  return NextResponse.json({
    ok: true,
    orderRef: ref,
    trackingToken: tracking.token,
    demoSlug: demo.slug,
    classification: classification
      ? {
          tier: classification.tier,
          planId: classification.planId,
          name: classification.name,
          nameEn: classification.nameEn,
          priceUsd: classification.priceUsd,
        }
      : null,
    depositUsd,
    paymentUrl: invoice.invoice_url,
    priceAmount: invoice.price_amount,
    priceCurrency: invoice.price_currency,
  });
}
