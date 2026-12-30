import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createFazercardsCheckout,
  FazercardsOrderError,
} from "@/lib/fazercards-orders";
import {
  fazercardsCatalogMaxStaleMs,
  getFazercardsCatalog,
} from "@/lib/fazercards-catalog";
import {
  DigitalOverridesUnavailableError,
  readDigitalOverrides,
} from "@/lib/digital-overrides";
import { checkoutCatalogGate } from "@/lib/fazercards-checkout-gate";
import { resolveFazercardsCheckoutProduct } from "@/lib/digital-overrides-core";
import {
  MANUAL_PAYMENT_CURRENCIES,
  MANUAL_PAYMENT_LIMITS,
  MANUAL_PAYMENT_METHODS,
} from "@/lib/manual-payment-core";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  pendingCheckoutGuardResponse,
  paymentBlockGuardResponse,
} from "@/lib/payment-block";
import { enforceSameOrigin } from "@/lib/csrf";
import {
  containsScriptLikeSingleLine,
  containsScriptLikeText,
} from "@/lib/script-guard";

/**
 * Création d'une commande de code / carte cadeau chez FazerCards.
 *
 * Le client n'envoie QUE des identifiants (produit, montant, quantité)
 * et ses coordonnées : le prix est recalculé côté serveur à partir du
 * catalogue FazerCards, puis une facture crypto hébergée est créée.
 * Aucun achat n'est effectué chez FazerCards à ce stade — l'achat a lieu
 * APRÈS confirmation du paiement (IPN NOWPayments).
 */

export const runtime = "nodejs";

const checkoutSchema = z.object({
  productId: z.string().min(1).max(120),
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
  // Champs acheteur dynamiques (top-ups : player_id, …) — transmis tels quels,
  // mais sans écriture « script » (voir script-guard).
  fields: z
    .record(
      z.string(),
      z.union([
        z
          .string()
          .refine((value) => !containsScriptLikeSingleLine(value), "Valeur invalide."),
        z.number(),
      ]),
    )
    .optional(),
  // Certification explicite de l'identifiant : obligatoire quand le
  // fournisseur ne sait pas vérifier le jeu (voir `playerIdGate`).
  idConfirmed: z.boolean().optional(),
  paymentMethod: z.enum(["nowpayments", "paygate", "phone_card", "manual"]).default("nowpayments"),
  // Paiement manuel sans passerelle : le client envoie l'argent lui-même sur
  // le compte de l'agence puis déclare sa preuve. Aucune passerelle n'est
  // appelée, et rien n'est débloqué sans un geste admin.
  manualPayment: z.object({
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
    // Indicatif seulement : le serveur recalcule le devis et refuse tout écart
    // (taux modifié entre l'affichage et l'envoi).
    quote: z.object({
      method: z.enum(MANUAL_PAYMENT_METHODS),
      amountUsd: z.number(),
      payCurrency: z.enum(MANUAL_PAYMENT_CURRENCIES),
      payRate: z.number(),
      feePercent: z.number(),
      payAmount: z.number(),
    }).optional(),
  }).optional(),
  phoneCard: z.object({
    operator: z.enum(["libyana", "al_madar"]),
    code: z
      .string()
      .min(6)
      .max(64)
      .refine((value) => !containsScriptLikeSingleLine(value), "Code invalide."),
    valueLyd: z.union([
      z
        .string()
        .max(20)
        .refine((value) => !containsScriptLikeSingleLine(value), "Valeur invalide."),
      z.number(),
    ]),
    quoteAccepted: z.boolean().optional(),
    // Indicatif seulement : ces montants sont comparés à un devis entièrement
    // recalculé côté serveur, jamais utilisés pour valoriser la commande.
    quote: z.object({
      amountUsdt: z.number(),
      rateLyd: z.number(),
      totalLyd: z.number(),
      markupPercent: z.number(),
      source: z.enum(["community", "fulus", "manual"]),
      rateUpdatedAt: z.string().max(40).nullable(),
      fetchedAt: z.string().max(40),
      stale: z.boolean(),
      references: z.array(z.object({
        label: z
          .string()
          .max(100)
          .refine((value) => !containsScriptLikeSingleLine(value), "Libellé invalide."),
        url: z
          .string()
          .url()
          .max(200)
          .refine((value) => !containsScriptLikeSingleLine(value), "URL invalide."),
        rateLyd: z.number(),
        rateUpdatedAt: z.string().max(40),
        views: z.number().int().nonnegative().nullable(),
      })).max(3).optional(),
    }).optional(),
  }).optional(),
});

const CHECKOUT_LIMIT = {
  windowMs: 10 * 60 * 1000,
  max: 8,
  minIntervalMs: 1200,
  prefix: "fazercards-checkout",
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

  // Blocage après N paiements consécutifs sans succès (même compteur que
  // la boutique `/codes` et les projets web) : message support / WhatsApp.
  const blockResponse = await paymentBlockGuardResponse(
    req,
    parsed.data.email,
    parsed.data.locale === "en" ? "en" : "ar",
  );
  if (blockResponse) return blockResponse;

  // Plafond de commandes impayées simultanées (spam « commandes répétées
  // sans payer ») : mêmes clés (e-mail + IP de checkout) que le compteur.
  const pendingResponse = await pendingCheckoutGuardResponse(
    req,
    parsed.data.email,
    parsed.data.locale === "en" ? "en" : "ar",
  );
  if (pendingResponse) return pendingResponse;

  // Catalogue FazerCards : LECTURE SEULE. Une visite de caisse ne déclenche
  // jamais de synchronisation fournisseur ; la dernière copie disponible est
  // servie (même périmée). Les prix sont recalculés côté serveur à partir de
  // cette copie. La copie est rafraîchie par le cron quotidien et par le POST
  // administrateur.
  let catalog;
  try {
    catalog = await getFazercardsCatalog({ readOnly: true });
  } catch (error) {
    console.error("[fazercards][checkout] synchronisation catalogue :", error);
    return NextResponse.json(
      {
        ok: false,
        error: "catalog_unavailable",
        message: "Catalogue fournisseur indisponible pour le moment.",
      },
      { status: 502 },
    );
  }

  const staleRefusal = checkoutCatalogGate(catalog.fetchedAt, fazercardsCatalogMaxStaleMs());
  if (staleRefusal) {
    return NextResponse.json(
      { ok: false, error: staleRefusal.code, message: staleRefusal.message },
      { status: staleRefusal.status },
    );
  }

  let overridesState;
  try {
    overridesState = await readDigitalOverrides({ readOnly: true });
  } catch (error) {
    if (error instanceof DigitalOverridesUnavailableError) {
      console.error("[fazercards][checkout] surcharges indisponibles :", error.message);
      return NextResponse.json(
        {
          ok: false,
          error: "catalog_unavailable",
          message: "Catalogue indisponible pour le moment. Commande refusée.",
        },
        { status: 503 },
      );
    }
    throw error;
  }
  const matchedProduct = resolveFazercardsCheckoutProduct(
    catalog.products,
    overridesState,
    parsed.data.productId,
  );
  // Conserve toujours l'identifiant canonique `fzr-*` dans la commande afin que
  // `digitalOrderSupplier` route bien la livraison auto même si le slug public est personnalisé.
  const canonicalProductId = matchedProduct?.id ?? parsed.data.productId;

  const productsAdapter = {
    findBySlug: (slug: string) => {
      const p =
        slug === canonicalProductId && matchedProduct
          ? matchedProduct
          : resolveFazercardsCheckoutProduct(catalog.products, overridesState, slug);
      if (!p) return null;
      return {
        kind: p.kind,
        categoryId: p.categoryId,
        denominations: p.denominations.map((d) => ({
          id: d.id,
          label: d.label,
          priceUsd: d.priceUsd,
          available: d.available,
          maxOrderQuantity: d.maxOrderQuantity,
          supplierOfferId: d.supplierOfferId,
          supplierCostUsd: d.supplierCostUsd,
          fields: d.fields,
        })),
      };
    },
  };

  try {
    const result = await createFazercardsCheckout(
      {
        productId: canonicalProductId,
        denominationId: parsed.data.denominationId,
        quantity: parsed.data.quantity,
        email: parsed.data.email,
        name: parsed.data.name,
        phone: parsed.data.phone,
        locale: parsed.data.locale,
        fields: parsed.data.fields,
        idConfirmed: parsed.data.idConfirmed,
        paymentMethod: parsed.data.paymentMethod,
        phoneCard: parsed.data.phoneCard,
        manualPayment: parsed.data.manualPayment,
      },
      productsAdapter,
      req,
    );
    return NextResponse.json({
      ok: true,
      orderRef: result.orderRef,
      trackingToken: result.trackingToken,
      paymentUrl: result.paymentUrl,
      trackingUrl: result.trackingUrl,
      billedUsd: result.billedUsd,
      totalUsd: result.totalUsd,
      productTitle: result.productTitle,
      denominationLabel: result.denominationLabel,
      quantity: result.quantity,
    });
  } catch (error) {
    if (error instanceof FazercardsOrderError) {
      return NextResponse.json(
        { ok: false, error: error.code, message: error.message },
        { status: error.status },
      );
    }
    console.error("[fazercards][checkout] échec :", error);
    return NextResponse.json(
      { ok: false, error: "checkout_failed", message: "Commande impossible pour le moment." },
      { status: 500 },
    );
  }
}
