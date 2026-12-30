import { belowPurchaseMinimum, purchaseMinimumMessage, purchaseMinimumUsd } from "@/lib/purchase-minimum";
import { fazercardsMaxQuantity, requiresTopupQuantityReview } from "@/lib/fazercards-quantity";
import { denominationMinQuantity, MIN_DIGITAL_ORDER_USD } from "@/lib/digital-types";
// Commandes digitales FazerCards — « vendre à la commande ».
//
// Flux complet :
//   1. le client choisit un code (catalogue FazerCards) et le paie en crypto
//      (facture hébergée NOWPayments) ;
//   2. l'IPN confirme le paiement → `deliverPaidFazercardsOrder` achète le
//      code chez FazerCards avec le solde du compte marchand ;
//   3. le code reçu est chiffré en base puis envoyé par e-mail au client.
//
// Aucun stock n'est acheté à l'avance : on achète uniquement après
// encaissement. Toute condition non remplie bascule la commande en
// livraison MANUELLE et notifie l'agence — jamais d'achat silencieux.
//
// Idempotence : chaque commande de création utilise un Idempotency-Key
// (référence DGC-…) pour éviter tout double débit chez FazerCards.
//
// Les colonnes de la table `digitalOrders` sont nommées autour de Reloadly
// (`reloadlyTransactionId`, `codesCipher`, `deliveredAt`, …) : FazerCards
// les réutilise telles quelles pour éviter toute modification de schéma.

import { desc, eq } from "drizzle-orm";
import { localizedPath } from "@/lib/locale";
import { db, ensureSchema } from "@/db";
import { digitalOrders, orders, type DigitalOrder } from "@/db/schema";
import { classifyDeliveryError, type DeliveryErrorClass } from "@/lib/delivery-queue-core";
import {
  fazercardsConfigured,
  fazercardsErrorMessage,
  fazercardsGameKeyOrder,
  fazercardsGiftCardOrder,
  fazercardsMaxOrderUsd,
  fazercardsDeliveryMaxOrderUsd,
  fazercardsMinOrderUsd,
  fazercardsOrder,
  fazercardsAutoDeliveryEnabled,
  fazercardsTopupOrder,
  isFazercardsError,
  type FazercardsOrderResponse,
} from "@/lib/fazercards";
import {
  decryptDigitalCodes,
  digitalCodesKey,
  encryptDigitalCodes,
} from "@/lib/digital-codes";
import { createInvoice } from "@/lib/nowpayments";
import { recordDigitalEmailOutcome } from "@/lib/digital-email-log";
import {
  adminNoticeFailureDetail,
  deliveryEmailStatusFromResult,
  type DigitalDeliveryEmailStatus,
} from "@/lib/digital-email-log-core";
import { reviewPromptForConfig } from "@/lib/review-emails";
import { createTrackingToken, newOrderReference } from "@/lib/order-tracking";
import { clientIpKeyFromHeaders } from "@/lib/rate-limit";
import { siteBaseUrl } from "@/lib/site-url";
import { telegramOrderUrlFromEnv } from "@/lib/telegram-core";
import { signTelegramWatchToken } from "@/lib/telegram-watch-token";
import { notifyTelegramOrderDelivered } from "@/lib/telegram-delivery";
import { getSiteData, resolveFazercardsMaxOrderUsd } from "@/lib/store";
import { alertAdminSupplierSpend } from "@/lib/admin-security";
import {
  sendDigitalCodePendingEmail,
  sendDigitalCodesEmail,
  sendDigitalManualNotice,
  sendDigitalTopupDeliveredEmail,
  sendManualPaymentReviewNotice,
  sendPhoneCardReviewNotice,
} from "@/lib/digital-emails";
import { checkFazercardsPlayerId } from "@/lib/fazercards-player-id";
import { playerIdGate } from "@/lib/fazercards-player-id-core";
import { balanceGate } from "@/lib/fazercards-balance-core";
import { getFazercardsBalanceStatus } from "@/lib/fazercards-balance";
import {
  classifyFazercardsDelivery,
  describeFazercardsPayload,
  extractFazercardsCodesFromOrder,
  redactFazercardsPayload,
} from "@/lib/fazercards-extract";
import {
  insertPreparedPhoneCardPayment,
  isPhoneCardDuplicateError,
  PhoneCardPaymentError,
  phoneCardDeliveryGate,
  preparePhoneCardPayment,
  type PreparedPhoneCardPayment,
} from "@/lib/phone-card-payments";
import {
  PHONE_CARD_DISABLED_ERROR,
  PHONE_CARD_MAX_ORDER_USD,
  phoneCardDeliveryRoute,
  phoneCardUnavailableNotice,
  type PhoneCardInput,
} from "@/lib/phone-card-core";
import { readPhoneCardAvailability } from "@/lib/phone-card-availability";
import { getPhoneCardLydQuote } from "@/lib/phone-card-rate";
import {
  phoneCardQuoteMatches,
  type PhoneCardLydQuote,
} from "@/lib/phone-card-pricing-core";
import {
  insertPreparedManualPayment,
  assertManualPaymentsAvailable,
  manualPaymentDeliveryGate,
  isManualPaymentDuplicateError,
  ManualPaymentError,
  prepareManualPayment,
  type PreparedManualPayment,
} from "@/lib/manual-payments";
import {
  manualPaymentQuoteMatches,
  manualPaymentDeliveryRoute,
  MANUAL_CODE_SHOP_MAX_USD,
  normalizeManualPaymentMethod,
  type ManualPaymentInput,
} from "@/lib/manual-payment-core";
import {
  createPayGateCardSession,
  isPayGateError,
  resolveLivePayGateConfig,
} from "@/lib/paygate";
import { payGateReady, type PayGateConfigData } from "@/lib/paygate-core";


/* --------------------------------- Types -------------------------------- */

export interface CreateFazercardsCheckoutInput {
  productId: string; // identifiant FazercardsProduct (slug)
  denominationId: string; // offer_id / card_id / key_id
  quantity: unknown;
  email: string;
  name?: string;
  phone?: string;
  locale?: "ar" | "en";
  // Champs acheteur dynamiques (top-ups : player_id, …)
  fields?: Record<string, string | number>;
  /**
   * Certification explicite de l'identifiant par le client, exigée quand le
   * fournisseur ne sait pas vérifier le jeu (`checked: false`). Sans elle, la
   * vente est refusée : un identifiant erroné sur un jeu non vérifiable
   * ouvrait auparavant la page de paiement sans le moindre garde-fou.
   */
  idConfirmed?: boolean;
  /**
   * Par défaut, la facture crypto historique ; sinon revue manuelle d'une
   * recharge téléphonique, ou d'un paiement manuel (Skrill / Neteller /
   * Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna).
   */
  paymentMethod?: "nowpayments" | "paygate" | "phone_card" | "manual";
  phoneCard?: PhoneCardInput & {
    /** Confirmation client obligatoire ; le devis est revérifié côté serveur. */
    quoteAccepted?: boolean;
    quote?: unknown;
  };
  manualPayment?: ManualPaymentInput & {
    /** Le devis recalculé côté serveur doit être confirmé par le client. */
    quoteAccepted?: boolean;
    quote?: unknown;
  };
}

export interface FazercardsCheckoutResult {
  orderRef: string;
  trackingToken: string;
  paymentUrl: string;
  trackingUrl?: string;
  billedUsd?: number;
  totalUsd: number;
  productTitle: string;
  denominationLabel: string;
  quantity: number;
}

export type FazercardsDeliveryOutcome =
  | "delivered"
  | "awaiting_codes"
  | "manual"
  | "already_delivered"
  | "not_paid"
  | "not_found"
  | "failed";

export interface FazercardsDeliveryResult {
  outcome: FazercardsDeliveryOutcome;
  ref: string;
  message?: string;
  /**
   * Verdict réel de l'e-mail de livraison (D3) quand la livraison a
   * abouti ; absent = inconnu/non vérifiable, jamais un succès d'envoi
   * présumé. Voir `DigitalDeliveryResult` dans `digital-orders.ts`.
   */
  emailStatus?: DigitalDeliveryEmailStatus;
  /** Motif du refus fournisseur, quand `emailStatus === "refused"`. */
  emailError?: string;
  /** Classe de l'échec (file de livraison : retry vs revue manuelle). */
  errorClass?: DeliveryErrorClass;
}

/* --------------------------------- Erreurs ------------------------------ */

export class FazercardsOrderError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "FazercardsOrderError";
    this.code = code;
    this.status = status;
  }
}

/* --------------------------------- Chargement --------------------------- */

async function loadFazercardsOrder(
  idOrRef: number | string,
): Promise<DigitalOrder | null> {
  await ensureSchema();
  const rows = await db
    .select()
    .from(digitalOrders)
    .where(
      typeof idOrRef === "number"
        ? eq(digitalOrders.id, idOrRef)
        : eq(digitalOrders.ref, String(idOrRef).trim().toUpperCase()),
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Nettoie les champs acheteur reçus du navigateur : clés non vides,
 * valeurs chaîne ou nombre uniquement, longueur bornée. Toute autre valeur
 * est ignorée plutôt que transmise au fournisseur.
 */
export function sanitizeBuyerFields(
  input: Record<string, unknown> | undefined,
): Record<string, string | number> {
  const fields: Record<string, string | number> = {};
  if (!input) return fields;
  for (const [rawKey, rawValue] of Object.entries(input)) {
    const key = rawKey.trim().slice(0, 60);
    if (!key) continue;
    if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
      fields[key] = rawValue;
      continue;
    }
    if (typeof rawValue === "string") {
      const value = rawValue.trim().slice(0, 200);
      if (value) fields[key] = value;
    }
  }
  return fields;
}

/**
 * Champs acheteur mémorisés sur une commande (colonne jsonb existante).
 *
 * Exporté pour l'admin : c'est la seule trace de l'identifiant RÉELLEMENT
 * transmis au fournisseur (ex. le `user_id` d'une recharge). Sans cet
 * affichage, un litige « ce n'est pas mon compte » ne se diagnostiquait
 * qu'en lisant la base.
 */
export function storedBuyerFields(order: {
  reloadlyResponse?: unknown;
}): Record<string, string | number> {
  const stored = order.reloadlyResponse;
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  const fields = (stored as { buyerFields?: unknown }).buyerFields;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return {};
  return sanitizeBuyerFields(fields as Record<string, unknown>);
}

/** Trace du contrôle d'identifiant mémorisée à la caisse (admin). */
export interface StoredPlayerIdCheck {
  checked: boolean;
  valid: boolean;
  playerName?: string;
  region?: string;
  reason?: string;
  confirmedByCustomer?: boolean;
}

/**
 * Relit le contrôle d'identifiant enregistré sur la commande.
 *
 * `null` = commande antérieure au garde-fou (aucune trace). C'est cette
 * information qui permet à l'admin de savoir si une recharge est partie sur
 * un identifiant vérifié, refusé, ou seulement certifié par le client.
 */
export function storedPlayerIdCheck(order: {
  reloadlyResponse?: unknown;
}): StoredPlayerIdCheck | null {
  const stored = order.reloadlyResponse;
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return null;
  const check = (stored as { playerIdCheck?: unknown }).playerIdCheck;
  if (!check || typeof check !== "object" || Array.isArray(check)) return null;
  const value = check as Record<string, unknown>;
  return {
    checked: value.checked === true,
    valid: value.valid === true,
    ...(typeof value.playerName === "string" && value.playerName
      ? { playerName: value.playerName }
      : {}),
    ...(typeof value.region === "string" && value.region ? { region: value.region } : {}),
    ...(typeof value.reason === "string" && value.reason ? { reason: value.reason } : {}),
    confirmedByCustomer: value.confirmedByCustomer === true,
  };
}

/* --------------------------------- Création ----------------------------- */

/**
 * Crée la commande FazerCards + la facture crypto.
 * Le prix est recalculé côté serveur à partir du catalogue FazerCards :
 * le navigateur ne transmet jamais un prix.
 */
export async function createFazercardsCheckout(
  input: CreateFazercardsCheckoutInput,
  products: {
    findBySlug: (slug: string) => {
      kind: string;
      /** category_id / game_id FazerCards (transmis à l'achat). */
      categoryId: string;
      denominations: {
        id: string;
        label: string;
        priceUsd: number;
        available: boolean;
        maxOrderQuantity: number;
        supplierOfferId: string;
        supplierCostUsd: number | null;
        fields: { key: string; label: string; type: string }[];
      }[];
    } | null;
  },
  req: Request,
): Promise<FazercardsCheckoutResult> {
  const usesPhoneCard = input.paymentMethod === "phone_card";
  const usesManualPayment = input.paymentMethod === "manual";
  const usesPayGate = input.paymentMethod === "paygate";
  const locale = input.locale === "en" ? "en" : "ar";
  let payGateConfig: PayGateConfigData | null = null;
  if (usesPayGate) {
    payGateConfig = await resolveLivePayGateConfig();
    if (!payGateReady(payGateConfig)) {
      throw new FazercardsOrderError(
        "paygate_disabled",
        503,
        locale === "ar"
          ? "الدفع بالبطاقة البنكية غير مفعّل حالياً. اختر العملات الرقمية أو طريقة أخرى."
          : "Card payment is currently disabled. Please choose Crypto or another method.",
      );
    }
  }
  // Garde serveur avant chiffrement, appel fournisseur ou création de commande.
  // Une page ouverte avant la désactivation ne peut donc pas contourner le bouton.
  const assertPhoneCardAvailable = async () => {
    const availability = await readPhoneCardAvailability();
    if (availability === "disabled") {
      throw new FazercardsOrderError(
        PHONE_CARD_DISABLED_ERROR,
        503,
        phoneCardUnavailableNotice(locale),
      );
    }
    if (availability === "unavailable") {
      throw new FazercardsOrderError(
        "phone_card_availability_unavailable",
        503,
        locale === "ar"
          ? "تعذر التحقق من توفر الدفع اليدوي. لم يُحفظ رمز البطاقة ولم يُنشأ طلب. حاول لاحقاً أو اختر العملات الرقمية."
          : "Manual payment availability could not be verified. No card code was saved and no order was created. Retry later or choose crypto.",
      );
    }
  };
  if (usesPhoneCard) await assertPhoneCardAvailable();
  let preparedPhoneCard: PreparedPhoneCardPayment | null = null;
  if (usesPhoneCard) {
    try {
      preparedPhoneCard = preparePhoneCardPayment(input.phoneCard);
    } catch (error) {
      if (error instanceof PhoneCardPaymentError) {
        throw new FazercardsOrderError(error.code, error.status, error.message);
      }
      throw error;
    }
  }

  if (usesPhoneCard && !input.phone?.trim()) {
    throw new FazercardsOrderError(
      "phone_required",
      400,
      "Le numéro de téléphone est obligatoire pour une commande payée par carte téléphonique.",
    );
  }

  // Paiement manuel (Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna) : on vérifie la méthode
  // et on valide la preuve AVANT toute création de commande, pour ne jamais
  // enregistrer une déclaration inexploitable.
  if (usesManualPayment) {
    try { await assertManualPaymentsAvailable(locale); } catch (error) {
      if (error instanceof ManualPaymentError) throw new FazercardsOrderError(error.code, error.status, error.message);
      throw error;
    }
    const method = normalizeManualPaymentMethod(input.manualPayment?.method);
    const { config } = await getSiteData();
    const settings = method ? config.manualPayments?.[method] : null;
    if (!method || !settings || settings.enabled !== true) {
      throw new FazercardsOrderError(
        "manual_payment_method_unavailable",
        409,
        locale === "ar"
          ? "طريقة الدفع اليدوي هذه غير متاحة حالياً. اختر طريقة أخرى أو الدفع بالعملات الرقمية."
          : "This manual payment method is not available right now. Choose another method or crypto payment.",
      );
    }
    if (input.manualPayment?.quoteAccepted !== true) {
      throw new FazercardsOrderError(
        "manual_payment_quote_unconfirmed",
        400,
        locale === "ar"
          ? "أكّد قراءتك لمبلغ التحويل المطلوب قبل إرسال بيانات الدفع."
          : "Confirm the amount to send before submitting your payment details.",
      );
    }
  }
  if (usesManualPayment && !input.phone?.trim()) {
    throw new FazercardsOrderError(
      "phone_required",
      400,
      "Le numéro de téléphone est obligatoire pour un paiement manuel : nous vous contactons si la vérification bloque.",
    );
  }

  if (!fazercardsConfigured()) {
    throw new FazercardsOrderError(
      "supplier_not_configured",
      503,
      "FazerCards n'est pas configuré sur ce serveur. Contactez-nous sur WhatsApp.",
    );
  }

  const product = products.findBySlug(input.productId);
  if (!product) {
    throw new FazercardsOrderError("product_not_found", 400, "Produit introuvable.");
  }

  const denomination = product.denominations.find(
    (d) => d.id === String(input.denominationId),
  );
  if (!denomination) {
    throw new FazercardsOrderError(
      "denomination_not_found",
      400,
      "Montant introuvable pour ce produit.",
    );
  }
  if (!denomination.available) {
    throw new FazercardsOrderError(
      "denomination_not_sellable",
      400,
      "Ce montant n'est plus disponible.",
    );
  }

  const quantity = Number(input.quantity ?? 1);
  const maxQuantity = fazercardsMaxQuantity(product.kind, denomination.maxOrderQuantity);
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > maxQuantity
  ) {
    throw new FazercardsOrderError(
      "invalid_quantity",
      400,
      `Quantité invalide (1 à ${maxQuantity}).`,
    );
  }

  const unitPriceUsd = Math.round(denomination.priceUsd * 100) / 100;
  if (!Number.isFinite(unitPriceUsd) || unitPriceUsd <= 0) {
    throw new FazercardsOrderError(
      "invalid_price",
      400,
      "Prix du produit non configuré.",
    );
  }

  const totalUsd = Math.round(unitPriceUsd * quantity * 100) / 100;

  // Plafond du paiement par carte téléphonique : le crédit est vérifié à la
  // main, au-delà de 20 USDT le risque et le temps de contrôle ne suivent
  // pas. Refusé AVANT chiffrement du code, appel fournisseur ou création de
  // commande — les autres moyens de paiement restent ouverts.
  if (usesPhoneCard && totalUsd > PHONE_CARD_MAX_ORDER_USD + 1e-9) {
    throw new FazercardsOrderError(
      "phone_card_amount_limit",
      400,
      locale === "ar"
        ? `الدفع ببطاقة الهاتف محدود بـ ${PHONE_CARD_MAX_ORDER_USD} USDT لكل طلب (المجموع ${totalUsd.toFixed(2)} $). قلّل الكمية أو اختر وسيلة دفع أخرى.`
        : `Phone card payment is limited to ${PHONE_CARD_MAX_ORDER_USD} USDT per order (total $${totalUsd.toFixed(
            2,
          )}). Reduce the quantity or choose another payment method.`,
    );
  }

  // Plafond de 25 USD réservé au paiement manuel de la boutique de codes.
  // Cette règle est volontairement limitée à ce tunnel : les paiements
  // manuels des abonnements et projets web ne sont pas concernés.
  if (usesManualPayment && totalUsd > MANUAL_CODE_SHOP_MAX_USD + 1e-9) {
    throw new FazercardsOrderError(
      "manual_payment_amount_limit",
      400,
      locale === "ar"
        ? `الدفع اليدوي في متجر الأكواد محدود بـ 25 دولاراً لكل طلب (المجموع ${totalUsd.toFixed(2)} $). اختر وسيلة دفع أخرى أو قلّل الكمية.`
        : `Manual payment in the code shop is limited to $25 per order (total $ ${totalUsd.toFixed(2)}). Choose another payment method or reduce the quantity.`,
    );
  }

  // Quantité minimale d'achat (seuil de commande 1,50 USDT) — appliquée à
  // TOUS les moyens de paiement (crypto, carte, carte téléphonique, manuel).
  // min = plafond(1,50 / prix unitaire). Un top-up limité à 1 unité n'est
  // jamais bloqué par cette règle (exception validée). Si le minimum dépasse
  // le maximum par commande, le montant ne peut pas être commandé seul.
  const requiredMinQuantity = denominationMinQuantity(unitPriceUsd, maxQuantity);
  if (quantity < requiredMinQuantity) {
    const exceedsMax = requiredMinQuantity > maxQuantity;
    throw new FazercardsOrderError(
      "below_min_quantity",
      400,
      locale === "ar"
        ? exceedsMax
          ? `الحد الأدنى للكمية: ${requiredMinQuantity} وحدات، وهو أعلى من الحد الأقصى (${maxQuantity}) لكل طلب — اختر فئة أعلى.`
          : `الحد الأدنى للكمية: ${requiredMinQuantity} وحدات (${MIN_DIGITAL_ORDER_USD.toFixed(2)} USDT على الأقل لكل طلب).`
        : exceedsMax
          ? `Minimum quantity: ${requiredMinQuantity} units, above the per-order maximum (${maxQuantity}) — choose a higher amount.`
          : `Minimum quantity: ${requiredMinQuantity} units (orders must be at least ${MIN_DIGITAL_ORDER_USD.toFixed(2)} USDT).`,
    );
  }

  // Règle de sécurité (MIN_PURCHASE_USD) : s'applique à TOUS les moyens de
  // paiement, y compris ceux que le contrôle ci-dessous exempte.
  if (belowPurchaseMinimum(totalUsd)) {
    throw new FazercardsOrderError("below_purchase_minimum", 400, purchaseMinimumMessage());
  }

  // Facture trop petite : la passerelle crypto la refuserait. On l'annonce
  // AVANT le paiement, avec l'action à faire (augmenter la quantité).
  const minOrderUsd = fazercardsMinOrderUsd();
  const minQuantity = Math.max(1, Math.ceil(minOrderUsd / unitPriceUsd - 1e-9));
  if (!usesPhoneCard && !usesManualPayment && !usesPayGate && totalUsd < minOrderUsd) {
    throw new FazercardsOrderError(
      "below_minimum",
      400,
      product.kind === "game_topup"
        ? `Montant minimum ${minOrderUsd.toFixed(2)} $ : choisissez une offre plus élevée ou un autre moyen de paiement.`
        : `Montant minimum ${minOrderUsd.toFixed(2)} $ par commande — choisissez au moins ${Math.min(
            minQuantity,
            maxQuantity,
          )} × ${denomination.label}.`,
    );
  }

  if (usesPayGate && payGateConfig && totalUsd + 1e-6 < payGateConfig.minOrderUsd) {
    const minCardQty = Math.max(1, Math.ceil(payGateConfig.minOrderUsd / unitPriceUsd));
    throw new FazercardsOrderError(
      "below_paygate_minimum",
      400,
      product.kind === "game_topup"
        ? (locale === "ar"
          ? `الحد الأدنى للدفع بالبطاقة ${payGateConfig.minOrderUsd.toFixed(2)} $ — اختر باقة أكبر أو وسيلة دفع أخرى.`
          : `The card minimum is $${payGateConfig.minOrderUsd.toFixed(2)} — choose a larger offer or another payment method.`)
        : locale === "ar"
          ? `الحد الأدنى للدفع بالبطاقة البنكية هو ${payGateConfig.minOrderUsd.toFixed(2)} $ — اختر ${Math.min(minCardQty, maxQuantity)} × ${denomination.label} على الأقل أو ادفع بالعملات الرقمية.`
          : `Minimum card payment is $${payGateConfig.minOrderUsd.toFixed(2)} — select at least ${Math.min(minCardQty, maxQuantity)} × ${denomination.label} or choose Crypto.`,
    );
  }

  // Plafond d'achat automatique (modifiable dans /admin/settings) : au-delà,
  // la livraison basculerait en manuel APRÈS encaissement. On refuse donc la
  // vente tout de suite — le client n'a aucune raison de payer un article
  // qu'on ne livrera pas seul.
  const maxOrderUsd = await resolveFazercardsMaxOrderUsd();
  if (totalUsd > maxOrderUsd) {
    const maxQuantityByCap = Math.max(1, Math.floor(maxOrderUsd / unitPriceUsd));
    const formattedMax = Number.isInteger(maxOrderUsd)
      ? maxOrderUsd.toFixed(0)
      : maxOrderUsd.toFixed(2);
    throw new FazercardsOrderError(
      "above_limit",
      409,
      `Montant maximum ${formattedMax} $ par commande — réduisez la quantité (au plus ${maxQuantityByCap}) ou écrivez-nous sur WhatsApp.`,
    );
  }

  // Garde-fou de SOLDE fournisseur AVANT paiement — la caisse tient sa
  // promesse : ne jamais encaisser un achat que le solde ne peut pas financer
  // (le solde est débité du COÛT fournisseur, jamais du prix de vente).
  // Sans cette porte, une vente au-dessus du solde était encaissée puis
  // basculait en livraison manuelle + remboursement.
  // Coût inconnu (dénomination sans coût renseigné) ou solde illisible
  // (passerelle muette) → la vente reste possible : une API muette ne doit
  // pas fermer toute la boutique, et la bascule manuelle reste le filet.
  const orderCostUsd =
    denomination.supplierCostUsd != null &&
    Number.isFinite(denomination.supplierCostUsd) &&
    denomination.supplierCostUsd > 0
      ? Math.round(denomination.supplierCostUsd * quantity * 100) / 100
      : null;
  const balanceStatus = await getFazercardsBalanceStatus();
  const balanceDecision = balanceGate({
    balanceUsd: balanceStatus.assessment.balanceUsd,
    orderCostUsd,
  });
  if (!usesPhoneCard && !usesManualPayment && balanceDecision.decision === "block") {
    // Le message client ne contient AUCUN montant interne (ni solde, ni coût).
    throw new FazercardsOrderError(
      "supplier_balance_insufficient",
      409,
      "Ce montant dépasse notre capacité d'achat immédiat : aucun montant n'a été débité. " +
        "Réduisez la quantité ou écrivez-nous sur WhatsApp — nous le commandons pour vous.",
    );
  }

  // Champs acheteur (top-ups : player_id, serveur…). Ils sont indispensables
  // à l'achat : sans eux FazerCards refuse la commande APRÈS encaissement,
  // donc on refuse la vente tout de suite s'ils sont exigés et absents.
  const buyerFields = sanitizeBuyerFields(input.fields);
  const requiredFields = denomination.fields.filter(
    (field) => !(buyerFields[field.key] ?? "").toString().trim(),
  );
  if (denomination.fields.length > 0 && requiredFields.length > 0) {
    throw new FazercardsOrderError(
      "buyer_fields_required",
      400,
      `Informations requises : ${requiredFields.map((field) => field.label || field.key).join(", ")}.`,
    );
  }

  // Vérification de l'identifiant joueur AVANT le paiement — la seule
  // protection contre une recharge partie sur le compte d'un autre joueur
  // (identifiant appartenant à un autre jeu, faute de frappe…). Une recharge
  // livrée est irréversible : mieux vaut refuser la vente que créditer un
  // inconnu.
  //
  // Deux issues, décidées par `playerIdGate` (même règle que le tunnel) :
  //  - identifiant refusé par le fournisseur → refus net ;
  //  - jeu NON vérifiable → vente possible, mais seulement si le client a
  //    certifié l'identifiant (`idConfirmed`). Sans cette certification, la
  //    facture n'est pas créée : c'était le trou constaté en production.
  let playerIdCheck: {
    checked: boolean;
    valid: boolean;
    playerName?: string;
    region?: string;
    reason?: string;
    confirmedByCustomer: boolean;
  } | null = null;
  if (product.kind === "game_topup" && Object.keys(buyerFields).length > 0) {
    const check = await checkFazercardsPlayerId({
      categoryId: product.categoryId,
      fields: buyerFields,
    });
    const confirmed = input.idConfirmed === true;
    playerIdCheck = {
      checked: check.checked,
      valid: check.valid,
      ...(check.playerName ? { playerName: check.playerName } : {}),
      ...(check.region ? { region: check.region } : {}),
      ...(check.reason ? { reason: check.reason } : {}),
      confirmedByCustomer: confirmed,
    };

    const gate = playerIdGate({
      checked: check.checked,
      valid: check.valid,
      confirmed,
    });
    if (gate === "block") {
      throw new FazercardsOrderError(
        "invalid_player_id",
        400,
        "Identifiant refusé par le fournisseur : aucun compte de jeu ne correspond. " +
          "Vérifiez que cet identifiant est bien celui de votre compte — aucun montant n'a été débité.",
      );
    }
    if (gate === "require_confirmation") {
      throw new FazercardsOrderError(
        "player_id_unconfirmed",
        400,
        "Nous ne pouvons pas vérifier automatiquement cet identifiant auprès du fournisseur. " +
          "Confirmez explicitement qu'il s'agit de votre compte dans ce jeu : une recharge est " +
          "irréversible — aucun montant n'a été débité.",
      );
    }
  }

  // Le client accepte un devis précis. Le serveur recalcule tout depuis le
  // total catalogue et refuse si le taux a changé entre l'affichage et l'envoi.
  let acceptedPhoneCardQuote: PhoneCardLydQuote | null = null;
  if (usesPhoneCard) {
    if (input.phoneCard?.quoteAccepted !== true) {
      throw new FazercardsOrderError(
        "phone_card_quote_unconfirmed",
        400,
        "Confirmez avoir compris le calcul indicatif en LYD avant d'envoyer la carte.",
      );
    }
    acceptedPhoneCardQuote = await getPhoneCardLydQuote(totalUsd);
    if (!acceptedPhoneCardQuote) {
      throw new FazercardsOrderError(
        "phone_card_rate_unavailable",
        503,
        "Le taux du marché parallèle n'est pas disponible. Réessayez plus tard ou choisissez la crypto ; aucun prix ne sera inventé.",
      );
    }
    if (!phoneCardQuoteMatches(input.phoneCard?.quote, acceptedPhoneCardQuote)) {
      throw new FazercardsOrderError(
        "phone_card_quote_changed",
        409,
        "Le taux ou le montant a changé. Vérifiez le nouveau calcul en LYD et confirmez-le avant de renvoyer la carte.",
      );
    }
  }

  // Paiement manuel : le devis (devise, taux, majoration, montant exact) est
  // recalculé ici à partir du total catalogue, puis comparé à ce que le
  // client a lu. Un réglage modifié entre l'affichage et l'envoi est refusé
  // plutôt que de faire payer un montant différent de celui affiché.
  let preparedManualPayment: PreparedManualPayment | null = null;
  if (usesManualPayment) {
    try { await assertManualPaymentsAvailable(locale); } catch (error) {
      if (error instanceof ManualPaymentError) throw new FazercardsOrderError(error.code, error.status, error.message);
      throw error;
    }
    const method = normalizeManualPaymentMethod(input.manualPayment?.method);
    if (!method) {
      throw new FazercardsOrderError(
        "manual_payment_method_unavailable",
        400,
        "Choisissez un moyen de paiement manuel valide.",
      );
    }
    const { config } = await getSiteData();
    const settings = config.manualPayments?.[method];
    let candidate: PreparedManualPayment | null = null;
    try {
      candidate = prepareManualPayment(input.manualPayment, settings, totalUsd);
    } catch (error) {
      if (error instanceof ManualPaymentError) {
        throw new FazercardsOrderError(error.code, error.status, error.message);
      }
      throw error;
    }
    if (!manualPaymentQuoteMatches(input.manualPayment?.quote, candidate.quote)) {
      throw new FazercardsOrderError(
        "manual_payment_quote_changed",
        409,
        locale === "ar"
          ? "تغيّر مبلغ التحويل المطلوب. راجع المبلغ الجديد وأكّده قبل إعادة إرسال بيانات الدفع."
          : "The amount to send has changed. Review the new amount and confirm it again before resubmitting.",
      );
    }
    preparedManualPayment = candidate;
  }

  // Relu après les contrôles fournisseur potentiellement lents, juste avant
  // d'enregistrer la carte : une désactivation pendant l'attente est respectée.
  if (usesPhoneCard) await assertPhoneCardAvailable();
  const ref = newOrderReference("DGC");
  const tracking = createTrackingToken();
  const title = `FazerCards — ${denomination.label}`;
  const label = `${title}${quantity > 1 ? ` ×${quantity}` : ""}`;

  await ensureSchema();

  // 1) Ligne de livraison (produit, destinataire, mode).
  const inserted = await db
    .insert(digitalOrders)
    .values({
      ref,
      trackingTokenHash: tracking.hash,
      // productId = category_id / game_id FazerCards (utilisé tel quel à
      // l'achat) ; productSlug = slug public `fzr-…`, qui sert aussi de
      // marqueur de fournisseur au moment de la livraison.
      productId: product.categoryId,
      productSlug: input.productId,
      productTitle: title,
      kind: product.kind,
      platform: product.kind,
      denominationId: denomination.id,
      denominationLabel: denomination.label,
      region: "GLOBAL",
      faceValue: denomination.label,
      quantity,
      unitPriceUsd: unitPriceUsd.toFixed(2),
      totalUsd: totalUsd.toFixed(2),
      recipientEmail: input.email,
      recipientName: input.name?.trim() || null,
      recipientPhone: input.phone?.trim() || null,
      locale,
      status: "pending",
      // Une recharge téléphonique est toujours vérifiée puis livrée par un humain.
      fulfillment: usesPhoneCard || usesManualPayment ? "manual" : "auto",
      reloadlyProductId: null,
      reloadlyUnitPrice: denomination.supplierCostUsd
        ? String(denomination.supplierCostUsd)
        : null,
      reloadlyCountryCode: "GLOBAL",
      // Aucune colonne dédiée : la colonne jsonb existante mémorise le
      // fournisseur et les champs acheteur nécessaires à l'achat différé
      // (après paiement). Aucun code n'y est jamais stocké.
      reloadlyResponse: {
        supplier: "fazercards",
        categoryId: product.categoryId,
        offerId: denomination.supplierOfferId,
        buyerFields,
        // Trace du contrôle d'identifiant (aucun secret) : l'admin voit si
        // l'identifiant a été vérifié, refusé, ou seulement certifié par le
        // client sur un jeu que le fournisseur ne sait pas vérifier.
        ...(playerIdCheck ? { playerIdCheck } : {}),
      },
    })
    .returning({ id: digitalOrders.id });
  const digitalOrderId = inserted[0]?.id;

  // 2) Ligne de paiement (table `orders`), reconnue par l'IPN NOWPayments.
  try {
    await db.insert(orders).values({
      ref,
      trackingTokenHash: tracking.hash,
      kind: "digital",
      planId: input.productId,
      planName: label.slice(0, 190),
      amountLyd: totalUsd.toFixed(2),
      amountUsd: totalUsd.toFixed(2),
      currency: "usd",
      installments: 1,
      installmentIndex: 1,
      clientName: input.name?.trim() || null,
      email: input.email,
      phone: input.phone?.trim() || null,
      locale,
      // IP du client à la création (compteur d'échecs + plafond impayés).
      checkoutIp: clientIpKeyFromHeaders(req.headers),
      paymentMethod: usesPhoneCard
        ? "phone_card"
        : usesManualPayment
          ? (normalizeManualPaymentMethod(input.manualPayment?.method) ?? "manual")
          : usesPayGate
            ? "paygate"
            : "nowpayments",
      digitalOrderId: digitalOrderId ?? null,
    });
  } catch (error) {
    await db.delete(digitalOrders).where(eq(digitalOrders.ref, ref)).catch(() => null);
    throw error;
  }

  const { config } = await getSiteData();
  const baseUrl = siteBaseUrl(req);
  const query = `ref=${encodeURIComponent(ref)}&t=${encodeURIComponent(tracking.token)}`;
  const trackingUrl = `${baseUrl}${localizedPath(`/codes/commande?${query}`, input.locale === "en" ? "en" : "ar")}`;

  // 3 bis) Carte téléphonique : aucune facture crypto et aucune livraison
  // automatique. La référence mène directement au suivi « à vérifier ».
  if (preparedPhoneCard) {
    try {
      await insertPreparedPhoneCardPayment(ref, preparedPhoneCard, acceptedPhoneCardQuote!);
    } catch (error) {
      await db.delete(orders).where(eq(orders.ref, ref)).catch(() => null);
      await db.delete(digitalOrders).where(eq(digitalOrders.ref, ref)).catch(() => null);
      if (isPhoneCardDuplicateError(error)) {
        throw new FazercardsOrderError(
          "phone_card_already_used",
          409,
          "Cette carte a déjà été envoyée avec une commande. Ne la ressaisissez pas : contactez-nous avec votre référence.",
        );
      }
      throw error;
    }

    // Notification interne sans le code secret : il reste exclusivement dans
    // la zone admin. L'échec d'e-mail ne supprime jamais la commande reçue.
    const created = await loadFazercardsOrder(ref);
    if (created) {
      const notice = await sendPhoneCardReviewNotice(
        created,
        preparedPhoneCard.operator,
        preparedPhoneCard.cardValueLyd,
        config.name,
        config.url,
        config.email,
      ).catch((error: unknown) => {
        console.warn(
          "[phone-card] notification admin impossible :",
          error instanceof Error ? error.message : error,
        );
        return null;
      });
      // D4 : `.catch` ne voit que les exceptions — un refus/échec du
      // fournisseur (`ok:false`) est journalisé avec son verdict réel.
      if (notice && !notice.ok) {
        console.warn(
          "[phone-card] notification admin non envoyée :",
          adminNoticeFailureDetail(notice),
        );
      }
    }

    return {
      orderRef: ref,
      trackingToken: tracking.token,
      paymentUrl: trackingUrl,
      totalUsd,
      productTitle: title,
      denominationLabel: denomination.label,
      quantity,
    };
  }

  // 3 bis) Paiement manuel (Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna) : le client a
  // DÉJÀ envoyé l'argent de son côté, on enregistre sa preuve déclarée.
  // Aucune facture crypto, aucune livraison : la revue admin est la seule
  // porte de sortie, exactement comme une carte téléphonique.
  if (preparedManualPayment) {
    try {
      await insertPreparedManualPayment(ref, preparedManualPayment);
    } catch (error) {
      await db.delete(orders).where(eq(orders.ref, ref)).catch(() => null);
      await db.delete(digitalOrders).where(eq(digitalOrders.ref, ref)).catch(() => null);
      if (error instanceof ManualPaymentError) throw new FazercardsOrderError(error.code, error.status, error.message);
      if (isManualPaymentDuplicateError(error)) {
        throw new FazercardsOrderError(
          "manual_payment_already_used",
          409,
          "Cette référence de paiement est déjà rattachée à une commande. Ne la ressaisissez pas : contactez-nous avec votre référence.",
        );
      }
      throw error;
    }

    const created = await loadFazercardsOrder(ref);
    if (created) {
      const notice = await sendManualPaymentReviewNotice(created, preparedManualPayment, config.name, config.url, config.email).catch(
        (error: unknown) => {
          console.warn(
            "[manual-payment] notification admin impossible :",
            error instanceof Error ? error.message : error,
          );
          return null;
        },
      );
      if (notice && !notice.ok) {
        console.warn(
          "[manual-payment] notification admin non envoyée :",
          adminNoticeFailureDetail(notice),
        );
      }
    }

    return {
      orderRef: ref,
      trackingToken: tracking.token,
      paymentUrl: trackingUrl,
      totalUsd,
      productTitle: title,
      denominationLabel: denomination.label,
      quantity,
    };
  }

  // 3 ter) Carte bancaire (Visa / Mastercard / Apple Pay / Google Pay → USDC Polygon
  // via PayGate.to) : paiement vérifié par callback RSA-SHA256, livraison automatique.
  if (usesPayGate) {
    let session;
    try {
      session = await createPayGateCardSession({
        orderRef: ref,
        baseAmountUsd: totalUsd,
        customerEmail: input.email,
        baseOrigin: baseUrl,
        locale: input.locale ?? "ar",
        accentColor: config.theme?.accent,
        config: payGateConfig ?? undefined,
      });
    } catch (error) {
      await db.delete(orders).where(eq(orders.ref, ref)).catch(() => null);
      await db.delete(digitalOrders).where(eq(digitalOrders.ref, ref)).catch(() => null);
      if (isPayGateError(error)) {
        throw new FazercardsOrderError(error.code, error.status, error.message);
      }
      throw error;
    }

    await db
      .update(orders)
      .set({
        paymentUrl: session.checkoutUrl,
        payAddress: session.polygonAddressIn,
        updatedAt: new Date(),
      })
      .where(eq(orders.ref, ref))
      .catch(() => null);

    return {
      orderRef: ref,
      trackingToken: tracking.token,
      paymentUrl: session.checkoutUrl,
      trackingUrl,
      billedUsd: session.quote.billedUsd,
      totalUsd,
      productTitle: title,
      denominationLabel: denomination.label,
      quantity,
    };
  }

  // 3) Facture hébergée NOWPayments pour le paiement crypto classique.
  let invoice: Awaited<ReturnType<typeof createInvoice>>;
  try {
    invoice = await createInvoice({
      priceAmount: totalUsd,
      orderId: ref,
      orderDescription: `${config.name} — ${label}`.slice(0, 190),
      ipnCallbackUrl: `${baseUrl}/api/payments/ipn`,
      successUrl: `${baseUrl}${localizedPath(`/codes/commande?${query}`, input.locale === "en" ? "en" : "ar")}`,
      cancelUrl: `${baseUrl}${localizedPath(`/pay/cancel?${query}`, input.locale === "en" ? "en" : "ar")}`,
    });
  } catch (error) {
    await db.delete(orders).where(eq(orders.ref, ref)).catch(() => null);
    await db.delete(digitalOrders).where(eq(digitalOrders.ref, ref)).catch(() => null);
    throw error;
  }

  await db
    .update(orders)
    .set({ paymentUrl: invoice.invoice_url, updatedAt: new Date() })
    .where(eq(orders.ref, ref))
    .catch(() => null);

  return {
    orderRef: ref,
    trackingToken: tracking.token,
    paymentUrl: invoice.invoice_url,
    totalUsd,
    productTitle: title,
    denominationLabel: denomination.label,
    quantity,
  };
}

/* --------------------------------- Livraison ---------------------------- */

/** Nombre de relectures du statut fournisseur après l'achat (code en cours d'émission). */
const FAZERCARDS_CODE_POLL_ATTEMPTS = 4;
/** Délai entre deux relectures (ms). 4 × 2,5 s = 10 s au total. */
const FAZERCARDS_CODE_POLL_DELAY_MS = 2_500;

/**
 * Nombre de tentatives après lequel une commande `completed` SANS code est
 * basculée en livraison manuelle.
 *
 * Sans cette sortie de secours, une carte que notre extraction ne sait pas
 * lire tournait indéfiniment en « livraison en cours » : le client avait payé,
 * n'avait ni code ni e-mail, et personne n'était alerté. Mieux vaut un humain
 * qui récupère le code dans le tableau de bord du fournisseur et le saisit
 * (le client reçoit alors l'e-mail automatiquement).
 */
const FAZERCARDS_NO_CODE_ESCALATE_ATTEMPTS = 2;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Livre une commande FazerCards déjà payée.
 *
 * Idempotent : une commande livrée n'est jamais rachetée ; si une
 * transaction FazerCards existe déjà mais que les codes manquent, on
 * récupère les codes au lieu de repasser commande.
 */
export async function deliverPaidFazercardsOrder(
  idOrRef: number | string,
  options: {
    force?: boolean;
    adminOverride?: boolean;
    phoneCardApproved?: boolean;
    manualPaymentApproved?: boolean;
  } = {},
): Promise<FazercardsDeliveryResult> {
  const loaded = await loadFazercardsOrder(idOrRef);
  if (!loaded) return { outcome: "not_found", ref: String(idOrRef) };

  if (loaded.status === "delivered") {
    return { outcome: "already_delivered", ref: loaded.ref };
  }

  // Défense en profondeur : même un appel direct à ce module ne peut pas
  // transformer une revue de carte téléphonique en achat fournisseur. Seule
  // une demande explicite d'un administrateur (`phoneCardApproved`), carte
  // déjà acceptée, ouvre le chemin d'achat.
  const phoneGate = await phoneCardDeliveryGate(loaded.ref);
  const phoneRoute = phoneCardDeliveryRoute({
    isPhoneCard: phoneGate.isPhoneCard,
    status: phoneGate.status,
    autoDeliver: options.phoneCardApproved === true,
  });
  if (phoneRoute === "blocked") {
    return {
      outcome: "not_paid",
      ref: loaded.ref,
      message: "Carte téléphonique non vérifiée : aucun achat fournisseur déclenché.",
    };
  }
  if (phoneRoute === "manual") {
    return {
      outcome: "manual",
      ref: loaded.ref,
      message: "Carte téléphonique acceptée : livraison manuelle requise, aucun achat fournisseur déclenché.",
    };
  }

  // Défense en profondeur, même si cet appel contourne le routeur générique.
  const manualGate = await manualPaymentDeliveryGate(loaded.ref);
  const manualRoute = manualPaymentDeliveryRoute({
    isManual: manualGate.isManual, status: manualGate.status,
    autoDeliver: options.manualPaymentApproved === true,
  });
  if (manualRoute === "blocked") {
    return { outcome: "not_paid", ref: loaded.ref, message: "Paiement manuel non vérifié : aucun achat fournisseur déclenché." };
  }
  if (manualRoute === "manual") {
    return { outcome: "manual", ref: loaded.ref, message: "Paiement manuel accepté : livraison manuelle requise." };
  }

  // Garde-fou absolu : jamais d'achat sans paiement confirmé.
  const payment = await db
    .select({ status: orders.status })
    .from(orders)
    .where(eq(orders.ref, loaded.ref))
    .limit(1);
  if (payment[0]?.status !== "paid") {
    return { outcome: "not_paid", ref: loaded.ref, message: "Paiement non confirmé." };
  }

  // Coupe-circuit de livraison automatique FazerCards (`FAZERCARDS_AUTO_DELIVERY`).
  // Quand il est désarmé (ex. =0), AUCUN achat fournisseur automatique n'est
  // déclenché : la commande bascule en revue manuelle, en attente qu'un humain
  // confirme le paiement et livre à la main. C'est le remède direct à
  // l'incident « paiement non-carte non reçu mais commande livrée ».
  //
  // Le coupe-circuit n'est contourné QUE par une décision humaine explicite :
  //   • `adminOverride`  — administrateur qui relance la livraison à la main ;
  //   • `phoneCardApproved` / `manualPaymentApproved` — validation déjà faite
  //     par un administrateur d'une carte téléphonique / d'un paiement manuel.
  // La file de livraison (cron, `force:true`) et l'IPN RESTENT bloquées :
  // `force` ne suffit pas à franchir le coupe-circuit, par conception.
  const killSwitchOff = !fazercardsAutoDeliveryEnabled(
    process.env.FAZERCARDS_AUTO_DELIVERY,
  );
  const humanOverride =
    options.adminOverride === true ||
    options.phoneCardApproved === true ||
    options.manualPaymentApproved === true;
  if (killSwitchOff && !humanOverride) {
    return flagManual(
      loaded,
      "Livraison automatique FazerCards désactivée (FAZERCARDS_AUTO_DELIVERY=0) : aucun achat fournisseur automatique. Vérifiez la réception du paiement côté fournisseur, puis livrez manuellement.",
    );
  }

  // Les anciennes commandes multiples exigent un rapprochement humain, même
  // si un achat fournisseur existe déjà : ne pas le répéter ni marquer livré.
  if (requiresTopupQuantityReview(loaded.kind, loaded.quantity)) {
    return flagManual(loaded, "Recharge multiple historique : vérifier le paiement et les achats déjà effectués chez FazerCards avant toute livraison ou régularisation. Aucun nouvel achat automatique.");
  }

  const key = digitalCodesKey();
  if (!key) {
    return flagManual(
      loaded,
      "DIGITAL_CODES_SECRET (ou SESSION_SECRET) absent : impossible de chiffrer et relire les codes en sécurité.",
    );
  }

  // Seconde vérification, juste avant l'achat : le compte a pu être renommé
  // ou supprimé entre le paiement et la livraison. Si l'identifiant n'existe
  // plus, on N'ACHÈTE PAS (une recharge livrée est irréversible) et on passe
  // la main à un humain pour remboursement ou correction.
  if (loaded.kind === "game_topup") {
    const fields = storedBuyerFields(loaded);
    if (Object.keys(fields).length > 0) {
      const check = await checkFazercardsPlayerId({
        categoryId: loaded.productId,
        fields,
      });
      if (check.checked && !check.valid) {
        return flagManual(
          loaded,
          "Identifiant joueur refusé par le fournisseur au moment de la livraison : aucun compte correspondant. Achat NON effectué — corriger l'identifiant avec le client ou rembourser.",
        );
      }
    }
  }

  const totalUsd = Number(loaded.totalUsd);
  const configuredMaxOrderUsd = await resolveFazercardsMaxOrderUsd();
  const cap = fazercardsDeliveryMaxOrderUsd(configuredMaxOrderUsd);
  if (!Number.isFinite(totalUsd) || totalUsd <= 0) {
    return flagManual(loaded, "Montant de commande invalide.");
  }
  if (totalUsd > cap) {
    return flagManual(
      loaded,
      `Montant ${totalUsd.toFixed(2)} $ au-delà du plafond d'achat automatique (${cap} $).`,
    );
  }

  // Numéro de la tentative en cours (1 = première livraison).
  const attemptNumber = (loaded.attempts ?? 0) + 1;

  // Marque comme « paid » avant l'achat fournisseur.
  await db
    .update(digitalOrders)
    .set({
      status: "paid",
      attempts: attemptNumber,
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(digitalOrders.id, loaded.id));

  let transactionId = loaded.reloadlyTransactionId ?? "";

  try {
    if (!transactionId) {
      const purchase = await placeFazercardsOrder(loaded);
      transactionId = purchase.order.id;
      await alertAdminSupplierSpend({
        orderRef: loaded.ref,
        supplierTransactionId: transactionId,
      });
      await db
        .update(digitalOrders)
        .set({
          reloadlyTransactionId: transactionId,
          reloadlyStatus: purchase.order.status,
          updatedAt: new Date(),
        })
        .where(eq(digitalOrders.id, loaded.id));
    }

    // Récupère le détail de la commande chez FazerCards (GET /orders/:id).
    let orderDetail = await getFazercardsOrderDetail(transactionId);
    if (!orderDetail.ok) {
      return flagManual(
        loaded,
        `FazerCards : statut inconnu (${orderDetail.status || "vide"}).`,
      );
    }

    const readDelivery = (raw: Record<string, unknown>, status: string) => {
      const supplierStatus = (status ?? "").trim().toLowerCase();
      const codes = extractFazercardsCodesFromOrder(raw);
      return {
        supplierStatus,
        codes,
        verdict: classifyFazercardsDelivery({
          kind: loaded.kind,
          status: supplierStatus,
          codes,
        }),
      };
    };

    let { supplierStatus, codes, verdict } = readDelivery(orderDetail.raw, orderDetail.status);

    // Sondage court : une carte cadeau est souvent émise quelques secondes
    // APRÈS la validation de la commande. Sans ces relectures, la commande
    // restait en « livraison en cours » jusqu'au cron du lendemain — le
    // client n'avait ni code ni e-mail (incident du 29/10/2026).
    // Durée totale bornée : 4 relectures × 2,5 s = 10 s, très en dessous du
    // temps d'exécution maximal d'une fonction serverless.
    if (loaded.kind !== "game_topup") {
      for (
        let poll = 1;
        poll < FAZERCARDS_CODE_POLL_ATTEMPTS && verdict === "processing";
        poll += 1
      ) {
        await sleep(FAZERCARDS_CODE_POLL_DELAY_MS);
        const next = await getFazercardsOrderDetail(transactionId);
        if (!next.ok) break;
        orderDetail = next;
        ({ supplierStatus, codes, verdict } = readDelivery(next.raw, next.status));
      }
    }

    // Journalise la FORME de la réponse quand un code est attendu mais absent
    // (valeurs masquées : jamais de clé en clair dans les logs). Sans cela,
    // un échec d'extraction ne se diagnostiquait qu'à l'aveugle.
    if (verdict !== "codes" && loaded.kind !== "game_topup") {
      console.warn(
        `[fazercards] aucun code lisible pour ${loaded.ref} (statut ${supplierStatus || "inconnu"}) — charges utiles :`,
        JSON.stringify(redactFazercardsPayload(orderDetail.raw ?? {})),
      );
    }

    // Commande annulée / refusée / remboursée chez le fournisseur alors que
    // le paiement client est confirmé : aucun code n'arrivera. Bascule en
    // traitement manuel sans tenter de racheter la recharge.
    if (verdict === "failed") {
      return flagManual(
        loaded,
        `FazerCards a annulé ou remboursé la commande (${supplierStatus}) — intervention manuelle requise.`,
      );
    }

    if (verdict === "processing") {
      // Le fournisseur dit « completed » mais aucun code n'est extrait :
      // ce n'est plus une question d'attente, c'est un cas HUMAIN. On
      // s'arrête là au lieu de boucler, et le motif porte la structure de
      // la réponse (noms de champs uniquement, jamais une valeur) pour que
      // le diagnostic soit possible sans accès aux logs.
      const stuck =
        supplierStatus === "completed" &&
        loaded.kind !== "game_topup" &&
        attemptNumber >= FAZERCARDS_NO_CODE_ESCALATE_ATTEMPTS;

      if (stuck) {
        const shape = describeFazercardsPayload(orderDetail.raw ?? {})
          .slice(0, 12)
          .join(" | ");
        return flagManual(
          loaded,
          `FazerCards annonce la commande « completed » mais aucun code n'a pu être lu (${attemptNumber} tentatives). Récupérez le code dans le tableau de bord du fournisseur puis saisissez-le manuellement. Structure reçue : ${shape}`.slice(
            0,
            800,
          ),
        );
      }

      await db
        .update(digitalOrders)
        .set({
          reloadlyStatus: supplierStatus || "processing",
          updatedAt: new Date(),
        })
        .where(eq(digitalOrders.id, loaded.id));

      // Première attente : le client doit savoir que son paiement est reçu et
      // que le code arrive. Sans cet e-mail, il n'avait AUCUNE nouvelle entre
      // le paiement et la livraison (jusqu'à plusieurs heures).
      //
      // D2 : cet e-mail ne contient AUCUN code — son verdict ne doit donc
      // jamais alimenter le journal des codes (`recordDigitalEmailOutcome`
      // pose `email_sent_at`). Seul l'e-mail contenant les codes, plus bas,
      // peut valider leur envoi. Ici on journalise seulement un échec
      // éventuel du message « en cours » lui-même.
      if (attemptNumber <= 1) {
        try {
          const { config } = await getSiteData();
          const email = await sendDigitalCodePendingEmail(
            loaded,
            config.name,
            config.url,
            config.email,
            telegramOrderUrlFromEnv(loaded.ref, signTelegramWatchToken(loaded.ref)),
          );
          if (!email.ok) {
            console.warn(
              "[fazercards] e-mail « code en cours » non envoyé :",
              email.error,
            );
          }
        } catch (error) {
          console.warn("[fazercards] e-mail « code en cours » non envoyé :", error);
        }
      }

      return {
        outcome: "awaiting_codes",
        ref: loaded.ref,
        message: `Code en cours de traitement chez FazerCards (${supplierStatus || "processing"}).`,
      };
    }

    // Recharge de jeu terminée : il n'y a PAS de code à attendre — le crédit
    // est appliqué directement au compte du joueur. La commande est donc
    // livrée, et le client reçoit un e-mail de confirmation. (Avant ce
    // correctif, elle basculait à tort en livraison manuelle.)
    if (verdict === "topup_completed") {
      const now = new Date();
      const updatedTopup = await db
        .update(digitalOrders)
        .set({
          status: "delivered",
          fulfillmentStatus: "delivered",
          nextRetryAt: null,
          reloadlyStatus: supplierStatus || "completed",
          deliveredAt: now,
          lastError: null,
          updatedAt: now,
        })
        .where(eq(digitalOrders.id, loaded.id))
        .returning();
      const deliveredTopup = updatedTopup[0] ?? { ...loaded, status: "delivered" };

      // D3 : verdict e-mail réel joint au résultat (inconnu si l'envoi
      // ou son enregistrement lève une exception).
      let emailStatus: DigitalDeliveryEmailStatus = "unknown";
      let emailError: string | undefined;
      try {
        const { config } = await getSiteData();
        const email = await sendDigitalTopupDeliveredEmail(
          deliveredTopup,
          config.name,
          config.url,
          config.email,
          reviewPromptForConfig(config, { kind: "digital", orderRef: deliveredTopup.ref }),
        );
        emailStatus = deliveryEmailStatusFromResult(email);
        if (!email.ok) emailError = email.error;
        await recordDigitalEmailOutcome(loaded.id, email);
      } catch (error) {
        console.warn("[fazercards] e-mail recharge non envoyé :", error);
      }

      return {
        outcome: "delivered",
        ref: loaded.ref,
        emailStatus,
        ...(emailError ? { emailError } : {}),
      };
    }

    // Chiffre et stocke les codes.
    const encrypted = encryptDigitalCodes(codes, key);
    const now = new Date();
    const updated = await db
      .update(digitalOrders)
      .set({
        status: "delivered",
        fulfillmentStatus: "delivered",
        nextRetryAt: null,
        codesCipher: encrypted,
        reloadlyStatus: supplierStatus || "completed",
        deliveredAt: now,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(digitalOrders.id, loaded.id))
      .returning();
    const delivered = updated[0] ?? { ...loaded, status: "delivered" };

    // Envoie l'e-mail au client.
    // D3 : le verdict réel de cet envoi accompagne le résultat — un
    // refus ne transforme pas la livraison réussie en échec d'achat, et
    // une exception avant verdict reste « inconnu », jamais « envoyé ».
    let siteName = "Nokhba";
    let siteUrl = siteBaseUrl();
    let emailStatus: DigitalDeliveryEmailStatus = "unknown";
    let emailError: string | undefined;
    try {
      const { config } = await getSiteData();
      siteName = config.name;
      siteUrl = config.url;
      const email = await sendDigitalCodesEmail(
        delivered,
        codes,
        config.name,
        config.url,
        config.email,
        reviewPromptForConfig(config, { kind: "digital", orderRef: delivered.ref }),
        telegramOrderUrlFromEnv(delivered.ref, signTelegramWatchToken(delivered.ref)),
      );
      emailStatus = deliveryEmailStatusFromResult(email);
      if (!email.ok) emailError = email.error;
      await recordDigitalEmailOutcome(loaded.id, email);
    } catch (error) {
      console.warn("[fazercards] e-mail codes non envoyé :", error);
    }

    // Canal additionnel (FazerCards emprunte le même chemin de livraison que
    // Reloadly) : le client abonné reçoit ses codes dans le chat.
    await notifyTelegramOrderDelivered(delivered.ref, siteUrl, siteName);

    return {
      outcome: "delivered",
      ref: loaded.ref,
      emailStatus,
      ...(emailError ? { emailError } : {}),
    };
  } catch (error) {
    const reason = isFazercardsError(error)
      ? fazercardsErrorMessage(error)
      : error instanceof Error
        ? error.message
        : "Échec fournisseur FazerCards.";
    // Un timeout, un 429 ou un 5xx se retente ; un refus métier (produit
    // inconnu, prix refusé, solde insuffisant) exige un humain.
    const errorClass = classifyDeliveryError({
      status: isFazercardsError(error) ? error.status : null,
      code: isFazercardsError(error) ? error.code : null,
      message: reason,
    });
    return flagManual(
      loaded,
      `Achat FazerCards échoué : ${reason}`.slice(0, 800),
      errorClass === "transient" ? "transient" : "permanent",
    );
  }
}

/**
 * Passe la commande chez FazerCards selon le type de produit.
 */
async function placeFazercardsOrder(
  order: DigitalOrder,
): Promise<FazercardsOrderResponse> {
  const categoryId = order.productId; // category_id / game_id FazerCards
  const offerId = order.denominationId; // offer_id / card_id / key_id
  const quantity = order.quantity;
  const idempotencyKey = order.ref; // DGC-… → clé d'idempotence FazerCards

  const kind = order.kind;

  if (kind === "game_topup") {
    // Les champs acheteur (player_id, serveur…) ont été saisis à la caisse
    // et mémorisés sur la commande : sans eux FazerCards refuse l'achat.
    return fazercardsTopupOrder({
      category_id: categoryId,
      offer_id: offerId,
      fields: storedBuyerFields(order),
      idempotencyKey,
    });
  }

  if (kind === "gift_card") {
    return fazercardsGiftCardOrder({
      category_id: categoryId,
      card_id: offerId,
      quantity,
      idempotencyKey,
    });
  }

  if (kind === "software_key") {
    return fazercardsGameKeyOrder({
      game_id: categoryId,
      key_id: offerId,
      quantity,
      idempotencyKey,
    });
  }

  throw new FazercardsOrderError(
    "unsupported_kind",
    400,
    `Type de produit non supporté par FazerCards : ${kind}`,
  );
}

/**
 * Récupère le détail d'une commande FazerCards (GET /orders/:id).
 *
 * ⚠️ On conserve l'objet ENTIER (`raw`), pas seulement `payload` : la réponse
 * n'est pas documentée (`additionalProperties: true`) et certaines familles
 * — les cartes cadeaux notamment — n'exposent pas leurs codes au même
 * endroit. Ne garder que `payload` faisait perdre le code et bloquait la
 * commande en « livraison en cours » (incident DGC-FE3D8287…, 29/10/2026).
 */
async function getFazercardsOrderDetail(
  orderId: string,
): Promise<{
  ok: boolean;
  status: string;
  raw: Record<string, unknown>;
}> {
  const detail = await fazercardsOrder(orderId);
  const raw = (detail.order ?? {}) as unknown as Record<string, unknown>;
  return {
    ok: detail.ok,
    status: String(detail.order?.status ?? ""),
    raw,
  };
}

/* --------------------------------- Utils -------------------------------- */

async function flagManual(
  order: DigitalOrder,
  reason: string,
  errorClass: DeliveryErrorClass = "permanent",
): Promise<FazercardsDeliveryResult> {
  const alreadyManual = order.status === "manual";
  await db
    .update(digitalOrders)
    .set({
      status: "manual",
      // Revue humaine explicite : la file de livraison ne réessaiera pas
      // indéfiniment, et l'admin voit la nuance dans son tableau.
      fulfillmentStatus: "manual_review",
      nextRetryAt: null,
      lastError: reason.slice(0, 800),
      updatedAt: new Date(),
    })
    .where(eq(digitalOrders.id, order.id));

  if (!alreadyManual || order.lastError !== reason.slice(0, 800)) {
    try {
      const { config } = await getSiteData();
      const notice = await sendDigitalManualNotice(
        { ...order, status: "manual", lastError: reason },
        reason,
        config.name,
        config.url,
        config.email,
      );
      // D4 : un échec fournisseur (`ok:false`, sans exception) est
      // journalisé avec son verdict réel au lieu d'être avalé.
      if (!notice.ok) {
        console.warn(
          "[fazercards] notification manuelle non envoyée :",
          adminNoticeFailureDetail(notice),
        );
      }
    } catch (error) {
      console.warn("[fazercards] notification manuelle non envoyée :", error);
    }
  }

  return { outcome: "manual", ref: order.ref, message: reason, errorClass };
}
