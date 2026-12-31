import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createClientSubscription,
  createManualClientSubscription,
} from "@/lib/subscriptions";
import {
  MANUAL_PAYMENT_CURRENCIES,
  MANUAL_PAYMENT_LIMITS,
  MANUAL_PAYMENT_METHODS,
} from "@/lib/manual-payment-core";
import { sendManualPaymentReviewNotice } from "@/lib/digital-emails";
import { adminNoticeFailureDetail } from "@/lib/digital-email-log-core";
import { getSiteData } from "@/lib/store";
import { getSubscriptionPlan } from "@/lib/subscription-plans";
import { checkRateLimit } from "@/lib/rate-limit";
import { enforceSameOrigin } from "@/lib/csrf";
import {
  containsScriptLikeSingleLine,
  containsScriptLikeText,
} from "@/lib/script-guard";
import { SUBSCRIPTION_GRACE_DAYS } from "@/lib/subscription-plans";
import { localizedPath } from "@/lib/locale";

export const runtime = "nodejs";

/* Limite la cadence des souscriptions par IP+UA : chaque appel crée un
 * abonné et une demande auprès de NOWPayments. */
const SUBSCRIBE_LIMIT = {
  windowMs: 10 * 60 * 1000,
  max: 5,
  minIntervalMs: 1500,
  prefix: "subscription",
} as const;

const subscribeSchema = z.object({
  planId: z.string().min(1).max(64),
  email: z
    .email()
    .max(254)
    .refine((value) => !containsScriptLikeSingleLine(value), "Email invalide."),
  name: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine((value) => !containsScriptLikeSingleLine(value), "Nom invalide."),
  phone: z
    .string()
    .trim()
    .min(6)
    .max(24)
    .refine((value) => !containsScriptLikeSingleLine(value), "Téléphone invalide."),
  /** Le client doit avoir pris connaissance de la règle de grâce (5 jours). */
  acceptGraceRule: z.literal(true),
  locale: z.enum(["ar", "en"]).optional(),
  /**
   * Virement manuel (Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna) au lieu d'un
   * abonnement NOWPayments : aucune facture récurrente, l'accès n'est ouvert
   * qu'après vérification humaine du versement.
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

/**
 * Ouvre un abonnement mensuel ou annuel. NOWPayments envoie au client le
 * lien de la première facture par e-mail ; cette réponse renvoie aussi
 * le lien de suivi (jeton affiché une seule fois).
 */
export async function POST(req: Request) {
  if (!enforceSameOrigin(req)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const decision = checkRateLimit(SUBSCRIBE_LIMIT, req);
  if (!decision.allow) {
    return NextResponse.json(
      { ok: false, error: "rate_limited" },
      {
        status: 429,
        headers: { "Retry-After": String(decision.retryAfterSec ?? 60) },
      },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "invalid_input", message: "Vérifiez les champs du formulaire." },
      { status: 400 },
    );
  }

  try {
    const manualPayment = parsed.data.manualPayment;
    const result = manualPayment
      ? await createManualClientSubscription({
          planId: parsed.data.planId,
          email: parsed.data.email,
          name: parsed.data.name,
          phone: parsed.data.phone,
          locale: parsed.data.locale,
          manualPayment,
        })
      : await createClientSubscription(parsed.data);
    if (!result.ok) {
      // Détail de la passerelle : affiché hors production seulement
      // (diagnostic). Production Railway = `NODE_ENV=production`.
      const inProduction = process.env.NODE_ENV === "production";
      const showDetail = !inProduction || result.code !== "gateway_error";
      return NextResponse.json(
        { ok: false, error: result.code, message: showDetail ? result.message : undefined },
        { status: result.status },
      );
    }

    if (result.manualPayment) {
      // Prévient l'administrateur qu'un versement attend sa vérification.
      const { config } = await getSiteData();
      const plan = getSubscriptionPlan(parsed.data.planId);
      const notice = await sendManualPaymentReviewNotice(
        {
          ref: result.ref,
          productTitle: `Abonnement — ${plan?.name ?? parsed.data.planId}`,
          recipientName: parsed.data.name,
          recipientEmail: parsed.data.email,
          recipientPhone: parsed.data.phone,
        },
        result.manualPayment,
        config.name,
        config.url,
        config.email,
      ).catch((error: unknown) => {
        console.warn(
          "[subscriptions] notification admin impossible :",
          error instanceof Error ? error.message : error,
        );
        return null;
      });
      if (notice && !notice.ok) {
        console.warn(
          "[subscriptions] notification admin non envoyée :",
          adminNoticeFailureDetail(notice),
        );
      }
    }

    const params = new URLSearchParams({
      ref: result.ref,
      t: result.trackingToken,
    });
    return NextResponse.json(
      {
        ok: true,
        ref: result.ref,
        planName: result.planName,
        priceUsd: result.priceUsd,
        intervalDay: result.intervalDay,
        trackingUrl: localizedPath(`/abonnements/suivi?${params.toString()}`, parsed.data.locale ?? "ar"),
        graceDays: SUBSCRIPTION_GRACE_DAYS,
        notice: `La période de grâce ne peut pas dépasser ${SUBSCRIPTION_GRACE_DAYS} jours selon les règles de la passerelle de paiement. Passé ce délai, l'abonnement est suspendu : vous pouvez alors vous réabonner.`,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error(
      "[subscriptions] création impossible :",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
