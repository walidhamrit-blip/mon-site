// Stockage et revue admin des paiements manuels sans passerelle
// (Skrill, Neteller, Airtm, D17, Volet, WebMoney, Kashy et IZI Zitouna).
//
// Serveur uniquement. Contrairement aux cartes téléphoniques, il n'y a ici
// aucun secret à chiffrer : on conserve seulement une PREUVE DÉCLARÉE
// (titulaire, compte expéditeur, identifiant de transaction) que
// l'administrateur confronte à son relevé avant d'accepter.
//
// Règle centrale : rien ne se débloque tout seul. `approved` est le seul
// statut qui autorise la livraison, et il n'est atteint que par un geste
// humain authentifié.

import { and, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { readManualPaymentsAvailability } from "@/lib/manual-payment-availability";
import {
  digitalOrders,
  manualPayments,
  subscriptions,
  subscriptionPlans,
  orders,
  type ManualPayment,
} from "@/db/schema";
import type {
  ManualPaymentOnchainCheck,
} from "@/lib/manual-onchain-core";
import {
  calculateManualPaymentQuote,
  canonicalTxFingerprint,
  checkManualPaymentRefTail,
  formatManualPaymentAmount,
  manualPaymentCoversQuote,
  manualPaymentCurrencyAndRate,
  manualPaymentMethodReady,
  manualPaymentSelfTransfer,
  manualPaymentTxFingerprint,
  MANUAL_PAYMENT_METHOD_LABELS,
  normalizeManualPaymentBankRib,
  normalizeManualPaymentMethod,
  normalizeManualPaymentReviewStatus,
  resolveManualPaymentGate,
  manualPaymentQuoteMatches,
  validateManualPaymentInput,
  type ManualPaymentInput,
  type ManualPaymentQuote,
  type ManualPaymentReviewStatus,
  type ManualPaymentMethodSettings,
} from "@/lib/manual-payment-core";
import { isDirectCryptoWalletMethod } from "@/lib/manual-payment-core";
import { verifyManualPaymentOnchain } from "@/lib/manual-onchain-verify";
import { recordPaymentFailure, recordPaymentSuccess } from "@/lib/payment-block";
import {
  DECLARED_PAYMENT_FAILURE_WEIGHT,
  paymentBlockEmailKey,
} from "@/lib/payment-block-core";
import { clientIpKeyFromString } from "@/lib/rate-limit";

export class ManualPaymentError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ManualPaymentError";
  }
}

export interface PreparedManualPayment {
  method: NonNullable<ReturnType<typeof normalizeManualPaymentMethod>>;
  targetAccount: string;
  targetBeneficiary: string | null;
  /** RIB bancaire alternatif affiché au client (ex. IZI Zitouna), sinon null. */
  targetBankRib: string | null;
  senderName: string;
  senderAccount: string;
  transactionRef: string;
  note: string | null;
  quote: ManualPaymentQuote;
}

/**
 * Valide l'entrée, vérifie que la méthode est bien ouverte et recalcule le
 * devis AVANT d'ouvrir la commande. Le montant envoyé par le navigateur
 * n'est jamais repris : `quote` vient exclusivement du réglage serveur.
 */
export function prepareManualPayment(
  input: ManualPaymentInput | null | undefined,
  settings: ManualPaymentMethodSettings | null | undefined,
  amountUsd: number,
): PreparedManualPayment {
  const validated = validateManualPaymentInput(input);
  if (!validated.ok) {
    throw new ManualPaymentError("invalid_manual_payment", 400, validated.error);
  }
  if (!settings || settings.enabled !== true || !manualPaymentMethodReady(settings)) {
    throw new ManualPaymentError(
      "manual_payment_method_unavailable",
      409,
      "Ce moyen de paiement n’est pas proposé actuellement. Choisissez-en un autre ou le paiement crypto.",
    );
  }
  const currencyAndRate = manualPaymentCurrencyAndRate(settings);
  if (!currencyAndRate) {
    throw new ManualPaymentError(
      "manual_payment_rate_unavailable",
      503,
      "Le taux de change de ce moyen de paiement n’est pas configuré. Aucun prix ne sera inventé — choisissez la crypto ou écrivez-nous.",
    );
  }

  const { method, senderName, senderAccount, transactionRef, note } = validated.value;
  // Un client qui déclare le COMPTE À CRÉDITER comme « compte expéditeur »
  // n'a envoyé rien à personne : incohérence manifeste, refusée d'office
  // (signature typique des fausses déclarations de l'arnaque de novembre).
  if (manualPaymentSelfTransfer(senderAccount, settings.account)) {
    throw new ManualPaymentError(
      "manual_payment_sender_invalid",
      400,
      "Le compte expéditeur doit être VOTRE compte (celui depuis lequel vous avez payé), pas le compte à créditer de la boutique.",
    );
  }
  const quote = calculateManualPaymentQuote(amountUsd, method, settings);
  if (!quote) {
    throw new ManualPaymentError(
      "manual_payment_quote_unavailable",
      400,
      "Montant de commande invalide pour ce moyen de paiement.",
    );
  }

  return {
    method,
    targetAccount: settings.account.trim(),
    targetBeneficiary: settings.beneficiary.trim() || null,
    targetBankRib: normalizeManualPaymentBankRib(settings.bankRib) || null,
    senderName,
    senderAccount,
    transactionRef,
    note,
    quote,
  };
}

/** Un formulaire déjà ouvert ne peut pas contourner la fermeture. */
export async function assertManualPaymentsAvailable(locale: "ar" | "en" = "en"): Promise<void> {
  const availability = await readManualPaymentsAvailability();
  if (availability.status !== "enabled") {
    throw new ManualPaymentError("manual_payment_unavailable", 503,
      locale === "ar"
        ? "الدفع اليدوي متوقف مؤقتاً. لا ترسل أي تحويل؛ إذا دفعت بالفعل، تواصل معنا مع مرجع العملية."
        : "Manual payments are temporarily unavailable. Do not transfer money; if you already paid, contact us with your transaction reference.");
  }
}

/**
 * Enregistre la preuve déclarée, une seule fois par commande ET une seule
 * fois par empreinte de transaction (`tx_fingerprint`, index unique partiel).
 *
 * Méthodes USDT directes : la preuve est en plus confrontée À LA CHAÎNE avant
 * l'écriture (contrat officiel, destinataire, expéditeur, montant, fraîcheur).
 * Une preuve contredite par la blockchain est refusée immédiatement — c'est le
 * verrou qui a manqué pendant l'arnaque au TxHash inventé. Une panne du RPC
 * n'empêche jamais l'enregistrement (fail-open, revue humaine conservée).
 */
export async function insertPreparedManualPayment(
  orderRef: string,
  prepared: PreparedManualPayment,
  options: { subscriptionId?: number } = {},
): Promise<void> {
  await assertManualPaymentsAvailable();
  await ensureSchema();

  // Vérification on-chain (BSC / Polygon / TRON) : uniquement les méthodes
  // USDT directes, avec le montant exact du devis accepté.
  let onchainCheck: ManualPaymentOnchainCheck | null = null;
  if (isDirectCryptoWalletMethod(prepared.method)) {
    onchainCheck = await verifyManualPaymentOnchain({
      method: prepared.method,
      txHash: prepared.transactionRef,
      senderAccount: prepared.senderAccount,
      targetAccount: prepared.targetAccount,
      expectedPayAmount: prepared.quote.payAmount.toFixed(2),
    });
    if (onchainCheck.status === "mismatch") {
      throw new ManualPaymentError(
        "manual_payment_onchain_mismatch",
        422,
        `Paiement refusé après vérification on-chain : ${onchainCheck.reason} Si votre transfert est réel, vérifiez le hash et le réseau puis réessayez ; sinon contactez-nous.`,
      );
    }
  }

  const txFingerprint = manualPaymentTxFingerprint(prepared.method, prepared.transactionRef);
  try {
    await db.insert(manualPayments).values({
      orderRef,
      ...(options.subscriptionId ? { subscriptionId: options.subscriptionId } : {}),
      method: prepared.method,
      targetAccount: prepared.targetAccount,
      targetBeneficiary: prepared.targetBeneficiary,
      targetBankRib: prepared.targetBankRib,
      amountUsd: prepared.quote.amountUsd.toFixed(2),
      payCurrency: prepared.quote.payCurrency,
      payRate: prepared.quote.payRate.toFixed(6),
      feePercent: prepared.quote.feePercent.toFixed(2),
      payAmount: prepared.quote.payAmount.toFixed(2),
      senderName: prepared.senderName,
      senderAccount: prepared.senderAccount,
      transactionRef: prepared.transactionRef,
      note: prepared.note,
      ...(txFingerprint ? { txFingerprint } : {}),
      ...(onchainCheck ? { onchainCheck } : {}),
    });
  } catch (error) {
    // Doublon d'empreinte (preuve déjà déclarée sur une autre commande) :
    // message identique au doublon de commande, la déclaration est un rejeu.
    if (isManualPaymentDuplicateError(error)) {
      throw new ManualPaymentError(
        "manual_payment_already_used",
        409,
        "Cette référence de paiement est déjà rattachée à une commande. Ne la ressaisissez pas : contactez-nous avec votre référence.",
      );
    }
    throw error;
  }
}

/**
 * Prépare un paiement manuel depuis la configuration VIVANTE du site.
 *
 * Factorisé parce que trois tunnels l'utilisent (boutique de codes, création
 * de sites, abonnements) : la règle « méthode activée + compte présent +
 * taux disponible + devis recalculé » est ainsi écrite une seule fois.
 *
 * `confirmQuote` est fourni par le client ; il ne sert qu'à refuser un écart
 * (réglage modifié entre l'affichage et l'envoi). Le devis retenu est
 * TOUJOURS celui recalculé ici.
 */
export async function prepareManualPaymentForSite(
  input: ManualPaymentInput | null | undefined,
  amountUsd: number,
  locale: "ar" | "en" = "ar",
): Promise<PreparedManualPayment> {
  await assertManualPaymentsAvailable(locale);
  const method = normalizeManualPaymentMethod(input?.method);
  if (!method) {
    throw new ManualPaymentError(
      "manual_payment_method_unavailable",
      400,
      locale === "ar"
        ? "اختر وسيلة دفع يدوي صحيحة."
        : "Choose a valid manual payment method.",
    );
  }
  const { getSiteData } = await import("@/lib/store");
  const { config } = await getSiteData();
  const settings = config.manualPayments?.[method];
  if (!settings || settings.enabled !== true) {
    throw new ManualPaymentError(
      "manual_payment_method_unavailable",
      409,
      locale === "ar"
        ? "طريقة الدفع اليدوي هذه غير متاحة حالياً. اختر طريقة أخرى أو الدفع بالعملات الرقمية."
        : "This manual payment method is not available right now. Choose another method or crypto payment.",
    );
  }
  const prepared = prepareManualPayment(input, settings, amountUsd);
  if (input?.quoteAccepted !== true) {
    throw new ManualPaymentError(
      "manual_payment_quote_unconfirmed",
      400,
      locale === "ar"
        ? "أكّد قراءتك لمبلغ التحويل المطلوب قبل إرسال بيانات الدفع."
        : "Confirm the amount to send before submitting your payment details.",
    );
  }
  if (!manualPaymentQuoteMatches(input?.quote, prepared.quote)) {
    throw new ManualPaymentError(
      "manual_payment_quote_changed",
      409,
      locale === "ar"
        ? "تغيّر مبلغ التحويل المطلوب. راجع المبلغ الجديد وأكّده قبل إعادة المحاولة."
        : "The amount to send has changed. Review the new amount and confirm it again.",
    );
  }
  return prepared;
}

export function isManualPaymentDuplicateError(error: unknown): boolean {
  const candidate = error as { code?: string; constraint?: string; message?: string } | null;
  if (!candidate) return false;
  if (candidate.constraint === "manual_payments_order_ref_unique") return true;
  // Anti-rejeu : index unique partiel sur `tx_fingerprint` — une preuve déjà
  // déclarée (même référence, même rail) ne peut pas ouvrir une 2e commande.
  if (candidate.constraint === "manual_payments_tx_fingerprint_idx") return true;
  if (candidate.code === "23505") {
    return /order_ref|tx_fingerprint/i.test(candidate.message ?? "");
  }
  return false;
}

export interface ManualPaymentDeliveryGate {
  isManual: boolean;
  method: string | null;
  status: ManualPaymentReviewStatus;
}

/**
 * Garde-fou partagé par la livraison automatique et la saisie manuelle.
 * Une commande qui n'est pas un paiement manuel renvoie `isManual: false`.
 */
export async function manualPaymentDeliveryGate(ref: string): Promise<ManualPaymentDeliveryGate> {
  await ensureSchema();
  const rows = await db
    .select({ paymentMethod: orders.paymentMethod, id: manualPayments.id,
      method: manualPayments.method, status: manualPayments.status })
    .from(orders)
    .leftJoin(manualPayments, eq(manualPayments.orderRef, orders.ref))
    .where(eq(orders.ref, ref))
    .limit(1);
  const row = rows[0];
  return resolveManualPaymentGate({
    orderExists: Boolean(row), paymentMethod: row?.paymentMethod,
    recordExists: row?.id != null, recordMethod: row?.method, reviewStatus: row?.status,
  });
}

export async function getManualPaymentReviewStatus(
  ref: string,
): Promise<ManualPaymentReviewStatus | null> {
  await ensureSchema();
  const rows = await db
    .select({ status: manualPayments.status })
    .from(manualPayments)
    .where(eq(manualPayments.orderRef, ref))
    .limit(1);
  return rows[0] ? normalizeManualPaymentReviewStatus(rows[0].status) : null;
}

export interface AdminManualPaymentRow {
  ref: string;
  createdAt: string;
  method: string;
  methodLabel: string;
  productTitle: string;
  denominationLabel: string;
  quantity: number;
  totalUsd: string;
  recipientName: string | null;
  recipientEmail: string | null;
  recipientPhone: string | null;
  amountUsd: string;
  payCurrency: string;
  payRate: string;
  feePercent: string;
  payAmount: string;
  targetAccount: string;
  targetBeneficiary: string | null;
  targetBankRib: string | null;
  senderName: string;
  senderAccount: string;
  transactionRef: string;
  note: string | null;
  status: ManualPaymentReviewStatus;
  reviewedAt: string | null;
  reviewNote: string | null;
  /** Montant réellement constaté par l'admin à l'acceptation (sinon null). */
  verifiedAmount: string | null;
  /** Empreinte anti-rejeu (rail:référence) — suffixe legacy-dup = doublon. */
  txFingerprint: string | null;
  /** Verdict de la vérification on-chain automatique (USDT), sinon null. */
  onchainCheck: ManualPaymentOnchainCheck | null;
  /** Autres déclarations partageant la même référence de transaction (≥1 = rejeu). */
  duplicateTxCount: number;
  /** Autres déclarations du même compte expéditeur (≥1 = comportement répété). */
  duplicateSenderCount: number;
  /** Nature du paiement : code digital, projet web, ou abonnement. */
  kind: "digital" | "order" | "subscription";
  /** Référence d'une commande digitale (à livrer), sinon null. */
  digitalOrderRef: string | null;
  /** Traces utiles : la commande peut être digitale ou non. */
  orderKind: string;
  orderPlanName: string;
  orderEmail: string | null;
  orderPhone: string | null;
  orderClientName: string | null;
  deliveryStatus: string | null;
}

/**
 * File d'attente admin : la plus récente d'abord, quel que soit le tunnel
 * (codes, projets web, abonnements). Un paiement de projet web n'a pas de
 * ligne `digital_orders` — d'où la jointure externe.
 */
export async function listManualPayments(limit = 100): Promise<AdminManualPaymentRow[]> {
  await ensureSchema();
  const rows = await db
    .select({
      payment: manualPayments,
      orderKind: orders.kind,
      orderPlanName: orders.planName,
      orderEmail: orders.email,
      orderPhone: orders.phone,
      orderClientName: orders.clientName,
      productTitle: digitalOrders.productTitle,
      denominationLabel: digitalOrders.denominationLabel,
      quantity: digitalOrders.quantity,
      totalUsd: digitalOrders.totalUsd,
      recipientName: digitalOrders.recipientName,
      recipientEmail: digitalOrders.recipientEmail,
      recipientPhone: digitalOrders.recipientPhone,
      deliveryStatus: digitalOrders.status,
      subscriptionPlanId: subscriptions.planId,
      subscriptionPlanTitle: subscriptionPlans.title,
    })
    .from(manualPayments)
    // Jointure EXTERNE : un paiement d'abonnement n'a aucune ligne `orders`.
    .leftJoin(orders, eq(orders.ref, manualPayments.orderRef))
    .leftJoin(digitalOrders, eq(digitalOrders.ref, manualPayments.orderRef))
    .leftJoin(subscriptions, eq(subscriptions.id, manualPayments.subscriptionId))
    .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
    .orderBy(desc(manualPayments.createdAt))
    .limit(Math.min(300, Math.max(1, limit)));

  // Avertissements anti-rejeu : combien d'AUTRES déclarations partagent la
  // même référence (rail canonique, suffixe legacy-dup ignoré) ou le même
  // compte expéditeur. Deux requêtes d'agrégat seulement, quel que soit le
  // nombre de lignes affichées.
  let duplicateTxCounts = new Map<string, number>();
  let duplicateSenderCounts = new Map<string, number>();
  try {
    const txRows = await db
      .select({
        fingerprint: sql<string>`regexp_replace(${manualPayments.txFingerprint}, '#legacy-dup-\\d+$', '')`,
        total: sql<number>`count(*)::int`,
      })
      .from(manualPayments)
      .where(isNotNull(manualPayments.txFingerprint))
      .groupBy(sql`regexp_replace(${manualPayments.txFingerprint}, '#legacy-dup-\\d+$', '')`)
      .having(sql`count(*) > 1`);
    duplicateTxCounts = new Map(txRows.map((row) => [row.fingerprint, Number(row.total) - 1]));

    const senderRows = await db
      .select({
        senderKey: sql<string>`lower(btrim(${manualPayments.senderAccount}))`,
        total: sql<number>`count(*)::int`,
      })
      .from(manualPayments)
      .groupBy(sql`lower(btrim(${manualPayments.senderAccount}))`)
      .having(sql`count(*) > 1`);
    duplicateSenderCounts = new Map(
      senderRows.map((row) => [row.senderKey, Number(row.total) - 1]),
    );
  } catch (error) {
    // Les avertissements sont un plus : un échec d'agrégat ne casse pas la file.
    console.warn(
      "[manual-payments] agrégats anti-rejeu indisponibles :",
      error instanceof Error ? error.message : error,
    );
  }

  return rows.map(({ payment, ...rest }) => ({
    ref: payment.orderRef,
    createdAt: payment.createdAt.toISOString(),
    method: payment.method,
    methodLabel:
      MANUAL_PAYMENT_METHOD_LABELS[
        payment.method as keyof typeof MANUAL_PAYMENT_METHOD_LABELS
      ] ?? payment.method,
    productTitle:
      rest.productTitle ??
      rest.orderPlanName ??
      (rest.subscriptionPlanTitle
        ? `Abonnement — ${rest.subscriptionPlanTitle}`
        : "Abonnement"),
    kind: rest.deliveryStatus
      ? "digital"
      : rest.subscriptionPlanId
        ? "subscription"
        : "order",
    digitalOrderRef: rest.deliveryStatus ? payment.orderRef : null,
    denominationLabel: rest.denominationLabel ?? "—",
    quantity: rest.quantity ?? 1,
    totalUsd: rest.totalUsd ?? payment.amountUsd,
    recipientName: rest.recipientName ?? rest.orderClientName,
    recipientEmail: rest.recipientEmail ?? rest.orderEmail,
    recipientPhone: rest.recipientPhone ?? rest.orderPhone,
    amountUsd: payment.amountUsd,
    payCurrency: payment.payCurrency,
    payRate: payment.payRate,
    feePercent: payment.feePercent,
    payAmount: payment.payAmount,
    targetAccount: payment.targetAccount,
    targetBeneficiary: payment.targetBeneficiary,
    targetBankRib: payment.targetBankRib,
    senderName: payment.senderName,
    senderAccount: payment.senderAccount,
    transactionRef: payment.transactionRef,
    note: payment.note,
    status: normalizeManualPaymentReviewStatus(payment.status),
    reviewedAt: payment.reviewedAt?.toISOString() ?? null,
    reviewNote: payment.reviewNote,
    verifiedAmount: payment.verifiedAmount,
    txFingerprint: payment.txFingerprint,
    onchainCheck: payment.onchainCheck ?? null,
    duplicateTxCount: Math.max(
      0,
      duplicateTxCounts.get(canonicalTxFingerprint(payment.txFingerprint) ?? "") ?? 0,
    ),
    duplicateSenderCount: Math.max(
      0,
      duplicateSenderCounts.get(payment.senderAccount.trim().toLowerCase()) ?? 0,
    ),
    orderKind: rest.orderKind ?? (rest.subscriptionPlanId ? "subscription" : "order"),
    orderPlanName: rest.orderPlanName ?? (rest.subscriptionPlanTitle ?? "Abonnement"),
    orderEmail: rest.orderEmail,
    orderPhone: rest.orderPhone,
    orderClientName: rest.orderClientName,
    deliveryStatus: rest.deliveryStatus,
  }));
}

export interface ReviewManualPaymentResult {
  ok: boolean;
  status?: ManualPaymentReviewStatus;
  error?: string;
  payment?: ManualPayment;
  /** Commande digitale liée (si présente) : utilisée pour la livraison. */
  digitalOrderRef?: string | null;
  /** Abonnement réglé par ce virement (à activer après approbation). */
  subscriptionId?: number | null;
}

/**
 * Accepte ou refuse un paiement manuel en attente.
 *
 * Acceptation (post-arnaque : la confirmation est CONTRACTUELLE) :
 *  - `receivedAmount` ≥ devis accepté : l'administrateur saisit le montant
 *    RÉELLEMENT reçu sur son relevé — sans lui, aucun passage en « payée » ;
 *  - `confirmRefTail` : les 4 derniers caractères de la référence déclarée,
 *    pour prouver que la bonne ligne du relevé a été confrontée ;
 *  - aucune AUTRE déclaration ne partage la même empreinte de transaction
 *    (rejeu détecté → approbation refusée, même si l'index unique n'a pas
 *    encore été posé sur une base ancienne) ;
 *  - `orders.status = paid` → l'argent est réellement arrivé ;
 *  - une commande digitale bascule en livraison MANUELLE (`manual`) ; elle
 *    n'est jamais marquée « à livrer » automatiquement, exactement comme une
 *    carte téléphonique acceptée.
 * Refus : statut `failed`, motif obligatoire, aucune livraison.
 */
export async function reviewManualPayment(
  refInput: string,
  decision: "approved" | "rejected",
  noteInput?: string,
  options: {
    receivedAmount?: unknown;
    confirmRefTail?: unknown;
    reviewerIp?: string | null;
  } = {},
): Promise<ReviewManualPaymentResult> {
  await ensureSchema();
  const ref = refInput.trim().toUpperCase();
  if (!ref) return { ok: false, error: "Référence manquante." };
  const note = (noteInput ?? "").trim().slice(0, 500) || null;
  if (decision === "rejected" && !note) {
    return { ok: false, error: "Indiquez le motif du refus pour le suivi interne." };
  }
  const reviewerIp = typeof options.reviewerIp === "string" ? options.reviewerIp : null;

  // Une preuve peut porter sur une commande (`orders`) OU sur un abonnement
  // (aucune commande produit : le virement règle la période).
  const paymentRows = await db
    .select({
      subscriptionId: manualPayments.subscriptionId,
      payAmount: manualPayments.payAmount,
      transactionRef: manualPayments.transactionRef,
      txFingerprint: manualPayments.txFingerprint,
    })
    .from(manualPayments)
    .where(eq(manualPayments.orderRef, ref))
    .limit(1);
  if (!paymentRows[0]) return { ok: false, error: "Paiement manuel introuvable." };
  const subscriptionId = paymentRows[0].subscriptionId;
  const pendingPayment = paymentRows[0];

  // Garde-fous d'acceptation AVANT toute écriture : montant réellement reçu,
  // 4 derniers caractères, et unicité de la preuve (anti-rejeu durable).
  let verifiedAmount: string | null = null;
  if (decision === "approved") {
    if (options.receivedAmount == null || options.receivedAmount === "") {
      return {
        ok: false,
        error:
          "Saisissez le montant RÉELLEMENT reçu (celui de votre relevé) avant d'accepter : une commande sous-payée ne doit jamais passer en « payée ».",
      };
    }
    const received = Number(options.receivedAmount);
    if (!Number.isFinite(received) || received <= 0 || received > 1_000_000) {
      return { ok: false, error: "Montant reçu invalide (nombre positif attendu)." };
    }
    if (!manualPaymentCoversQuote(received, pendingPayment.payAmount)) {
      return {
        ok: false,
        error: `Montant insuffisant : ${received.toFixed(2)} reçus pour un devis accepté de ${pendingPayment.payAmount}. Refusez la déclaration ou demandez le complément au client.`,
      };
    }
    verifiedAmount = received.toFixed(2);
    const tailError = checkManualPaymentRefTail(
      options.confirmRefTail,
      pendingPayment.transactionRef,
    );
    if (tailError) return { ok: false, error: tailError };
    const canonical = canonicalTxFingerprint(pendingPayment.txFingerprint);
    if (canonical) {
      const duplicates = await db
        .select({ orderRef: manualPayments.orderRef, status: manualPayments.status })
        .from(manualPayments)
        .where(
          and(
            ne(manualPayments.orderRef, ref),
            sql`regexp_replace(${manualPayments.txFingerprint}, '#legacy-dup-\\d+$', '') = ${canonical}`,
          ),
        )
        .limit(5);
      if (duplicates.length > 0) {
        return {
          ok: false,
          error: `Preuve déjà déclarée sur la commande ${duplicates
            .map((row) => row.orderRef)
            .join(", ")} : le même identifiant de transaction ne peut pas payer deux commandes. Vérifiez votre relevé et refusez ce doublon.`,
        };
      }
    }
  }

  const result = await db.transaction(async (tx) => {
    const existing = subscriptionId
      ? [{ status: "pending", digitalOrderId: null }]
      : await tx
          .select({ status: orders.status, digitalOrderId: orders.digitalOrderId })
          .from(orders)
          .where(eq(orders.ref, ref))
          .limit(1);
    if (!existing[0]) return { ok: false, error: "Commande introuvable." };

    const now = new Date();
    const reviewed = await tx
      .update(manualPayments)
      .set({
        // Montant constaté par l'admin + IP de revue : audit durable de la
        // confirmation humaine (post-arnaque).
        status: decision, reviewedAt: now,
        reviewNote: note,
        updatedAt: now,
        ...(decision === "approved" && verifiedAmount ? { verifiedAmount } : {}),
        ...(reviewerIp ? { reviewedByIp: reviewerIp } : {}),
      })
      .where(and(eq(manualPayments.orderRef, ref), eq(manualPayments.status, "pending")))
      .returning();
    if (!reviewed[0]) {
      const current = await tx
        .select()
        .from(manualPayments)
        .where(eq(manualPayments.orderRef, ref))
        .limit(1);
      return current[0]
        ? {
            ok: false,
            error: "Ce paiement a déjà été traité.",
            status: normalizeManualPaymentReviewStatus(current[0].status),
          }
        : { ok: false, error: "Paiement manuel introuvable." };
    }

    if (!subscriptionId) {
      await tx
        .update(orders)
        .set({
          status: decision === "approved" ? "paid" : "failed",
          ipnStatus: `manual_payment_${decision}`,
          updatedAt: now,
        })
        .where(eq(orders.ref, ref));
    }

    if (existing[0].digitalOrderId != null) {
      if (decision === "approved") {
        // Jamais `paid` ici : ce statut laisserait le cron acheter tout seul.
        await tx
          .update(digitalOrders)
          .set({
            status: "manual",
            fulfillment: "manual",
            lastError: null,
            updatedAt: now,
          })
          .where(and(eq(digitalOrders.ref, ref), ne(digitalOrders.status, "delivered")));
      } else {
        await tx
          .update(digitalOrders)
          .set({
            status: "failed",
            fulfillment: "manual",
            lastError: `Paiement manuel refusé : ${note}`,
            updatedAt: now,
          })
          .where(and(eq(digitalOrders.ref, ref), ne(digitalOrders.status, "delivered")));
      }
    }

    return {
      ok: true,
      status: decision,
      payment: reviewed[0],
      digitalOrderRef: existing[0].digitalOrderId != null ? ref : null,
      subscriptionId: subscriptionId ?? null,
    };
  });

  // Compteur d'échecs consécutifs (blocage anti-abus, payment-block.ts) :
  //  - un virement REFUSÉ (preuve fausse ou montant non reçu) pèse TRIPLE :
  //    deux refus suffisent à bloquer e-mail + IP au seuil de 5 — les fausses
  //    déclarations ne doivent plus pouvoir revenir toutes les heures ;
  //  - un virement ACCEPTÉ est un succès → remise à zéro du compteur.
  // Hors transaction (fail-open) : le compteur ne doit jamais invalider
  // une revue déjà enregistrée.
  if (result.ok) {
    try {
      const [orderRow] = await db
        .select({ email: orders.email, checkoutIp: orders.checkoutIp })
        .from(orders)
        .where(eq(orders.ref, ref))
        .limit(1);
      if (orderRow) {
        const keys = {
          emailKey: paymentBlockEmailKey(orderRow.email),
          ipKey: clientIpKeyFromString(orderRow.checkoutIp),
        };
        if (decision === "rejected") {
          await recordPaymentFailure(keys, { weight: DECLARED_PAYMENT_FAILURE_WEIGHT });
        } else {
          await recordPaymentSuccess(keys);
        }
      }
    } catch (error) {
      console.warn(
        "[manual-payments] mise à jour du compteur d'échecs impossible :",
        error instanceof Error ? error.message : error,
      );
    }
  }

  return result;
}

/**
 * Résumé lisible du devis pour l'e-mail admin (jamais l'identifiant de
 * transaction complet côté public, mais l'admin en a besoin).
 */
export function manualPaymentQuoteLabel(payment: {
  payAmount: string;
  payCurrency: string;
  amountUsd: string;
}): string {
  return `${formatManualPaymentAmount(Number(payment.payAmount), payment.payCurrency as never)} (commande ${Number(payment.amountUsd).toFixed(2)} USD)`;
}
