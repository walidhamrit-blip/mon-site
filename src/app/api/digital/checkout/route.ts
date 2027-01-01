import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createDigitalCheckout,
  DigitalOrderError,
} from "@/lib/digital-orders";
import { isNowPaymentsError } from "@/lib/nowpayments";
import { logPaymentError } from "@/lib/payment-error-response";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  pendingCheckoutGuardResponse,
  paymentBlockGuardResponse,
} from "@/lib/payment-block";
import { enforceSameOrigin } from "@/lib/csrf";
import { containsScriptLikeSingleLine } from "@/lib/script-guard";

/**
 * Création d'une commande de code / carte cadeau (boutique `/codes`).
 *
 * Le client n'envoie QUE des identifiants (produit, montant, quantité) et
 * ses coordonnées : le prix est recalculé côté serveur à partir du
 * catalogue, puis une facture crypto hébergée est créée. Aucun achat
 * n'est effectué chez Reloadly à ce stade — l'achat a lieu APRÈS
 * confirmation du paiement (IPN).
 */

export const runtime = "nodejs";

const checkoutSchema = z.object({
  productSlug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug invalide"),
  denominationId: z.string().min(1).max(100),
  quantity: z.coerce.number().int().min(1).max(10).default(1),
  email: z
    .string()
    .email()
    .max(254)
    .refine((value) => !containsScriptLikeSingleLine(value), "Email invalide."),
  name: z
    .string()
    .max(120)
    .refine((value) => !containsScriptLikeSingleLine(value), "Nom invalide.")
    .optional(),
  phone: z
    .string()
    .max(40)
    .refine((value) => !containsScriptLikeSingleLine(value), "Téléphone invalide.")
    .optional(),
  locale: z.enum(["ar", "en"]).optional(),
});

const CHECKOUT_LIMIT = {
  windowMs: 10 * 60 * 1000,
  max: 8,
  minIntervalMs: 1200,
  prefix: "digital-checkout",
} as const;

export async function POST(req: Request) {
  if (!enforceSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "csrf", message: "Origine non autorisée." },
      { status: 403 },
    );
  }

  const decision = checkRateLimit(CHECKOUT_LIMIT, req);
  if (!decision.allow) {
    return NextResponse.json(
      { ok: false, error: "rate_limited", retryAfterSec: decision.retryAfterSec },
      {
        status: 429,
        headers: { "Retry-After": String(Math.max(1, decision.retryAfterSec)) },
      },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_json", message: "Corps JSON invalide." },
      { status: 400 },
    );
  }

  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "invalid_input",
        message: parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "?"}: ${issue.message}`)
          .join(" ; "),
      },
      { status: 400 },
    );
  }

  // Blocage après N paiements consécutifs sans succès : l'e-mail est
  // obligatoire ici, il constitue la clé principale du compteur.
  const blockResponse = await paymentBlockGuardResponse(
    req,
    parsed.data.email,
    parsed.data.locale === "en" ? "en" : "ar",
  );
  if (blockResponse) return blockResponse;

  // Plafond de commandes impayées simultanées (spam « commandes répétées
  // sans payer ») : compte les groupes `pending` récents de cet e-mail/IP.
  const pendingResponse = await pendingCheckoutGuardResponse(
    req,
    parsed.data.email,
    parsed.data.locale === "en" ? "en" : "ar",
  );
  if (pendingResponse) return pendingResponse;

  try {
    const result = await createDigitalCheckout(parsed.data, req);
    return NextResponse.json({
      ok: true,
      orderRef: result.orderRef,
      trackingToken: result.trackingToken,
      paymentUrl: result.paymentUrl,
      totalUsd: result.totalUsd,
      productTitle: result.productTitle,
      denominationLabel: result.denominationLabel,
      quantity: result.quantity,
    });
  } catch (error) {
    if (error instanceof DigitalOrderError) {
      return NextResponse.json(
        { ok: false, error: error.code, message: error.message },
        { status: error.status },
      );
    }
    if (isNowPaymentsError(error)) {
      // Message brut de NOWPayments n'est JAMAIS journalisé : log structuré
      // expurgé (code + statut) uniquement.
      logPaymentError("digital.checkout.nowpayments_error", error);
      return NextResponse.json(
        {
          ok: false,
          error: "gateway_error",
          message: "Paiement indisponible pour le moment.",
        },
        { status: 502 },
      );
    }
    // Message brut d'erreur serveur n'est JAMAIS journalisé : log structuré
    // sans message.
    logPaymentError("digital.checkout.failed", error);
    return NextResponse.json(
      { ok: false, error: "checkout_failed", message: "Commande impossible pour le moment." },
      { status: 500 },
    );
  }
}
