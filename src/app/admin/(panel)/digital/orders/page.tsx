import Link from "next/link";
import { inArray } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { db } from "@/db";
import { ensureSchema } from "@/db";
import { manualPayments, orders as ordersTable } from "@/db/schema";
import {
  digitalOrderSupplier,
  listDigitalOrders,
  type AdminDigitalOrder,
} from "@/lib/digital-orders";
import { mailDiagnostics } from "@/lib/mailer";
import { storedBuyerFields, storedPlayerIdCheck } from "@/lib/fazercards-orders";
import {
  fulfillmentStatusFromLegacy,
  normalizeFulfillmentStatus,
} from "@/lib/delivery-queue-core";
import {
  DigitalOrdersTable,
  type AdminDigitalOrderRow,
} from "./digital-orders-table";
import { MailTestCard } from "./mail-test-card";
import { PhoneCardPaymentsTable } from "./phone-card-payments-table";
import { PhoneCardPaymentsToggle } from "../../phone-card-payments-toggle";
import { getSiteData } from "@/lib/store";
import {
  listPhoneCardPayments,
  type AdminPhoneCardPaymentRow,
} from "@/lib/phone-card-payments";
import { describeDbError } from "@/lib/db-error";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Commandes de codes — Administration",
  robots: { index: false, follow: false },
};

/** Canal de paiement réel d'une commande (post-arnaque : plus d'étiquette fausse). */
type OrderChannel = "nowpayments" | "paygate" | "phone_card" | "manual";

/**
 * Commandes de codes / cartes cadeaux.
 *
 * C'est ici que se pilote la livraison à la commande : état de la
 * connexion fournisseur, solde marchand, commandes payées à livrer, erreurs
 * fournisseur et relance en un clic.
 */
export default async function AdminDigitalOrdersPage() {
  let orders: AdminDigitalOrder[] = [];
  let phoneCardPayments: AdminPhoneCardPaymentRow[] = [];
  let dbError: string | null = null;
  // Une seule requête en échec (par exemple une colonne manquante sur
  // `phone_card_payments`) ne doit pas effacer tout l'écran : les commandes
  // restent affichées et seule la file des preuves est signalée.
  let phoneCardError: string | null = null;
  try {
    orders = await listDigitalOrders(200);
  } catch (error) {
    dbError = describeDbError(error);
  }
  if (!dbError) {
    try {
      phoneCardPayments = await listPhoneCardPayments(200);
    } catch (error) {
      phoneCardError = describeDbError(error);
    }
  }

  // Canaux RÉELS de paiement + statut de revue des virements déclarés
  // (post-arnaque : toutes les commandes étaient étiquetées « nowpayments »,
  // ce qui masquait les rejeux et autorisait des livraisons d'ordres
  // impayées). Best-effort : en cas d'échec, l'affichage reste celui d'avant.
  const orderRefs = orders.map((order) => order.ref);
  const orderChannels = new Map<string, string>();
  const orderPaymentStatus = new Map<string, string>();
  const manualReviewStatus = new Map<string, { method: string; status: string }>();
  if (orderRefs.length > 0 && !dbError) {
    try {
      await ensureSchema();
      const channelRows = await db
        .select({ ref: ordersTable.ref, paymentMethod: ordersTable.paymentMethod, status: ordersTable.status })
        .from(ordersTable)
        .where(inArray(ordersTable.ref, orderRefs));
      for (const row of channelRows) {
        if (row.paymentMethod) orderChannels.set(row.ref, row.paymentMethod);
        if (row.status) orderPaymentStatus.set(row.ref, row.status);
      }
    } catch {
      // Fail-open : les étiquettes restent déduites des preuves ci-dessous.
    }
    try {
      const proofRows = await db
        .select({
          ref: manualPayments.orderRef,
          method: manualPayments.method,
          status: manualPayments.status,
        })
        .from(manualPayments)
        .where(inArray(manualPayments.orderRef, orderRefs));
      for (const row of proofRows) {
        manualReviewStatus.set(row.ref, { method: row.method, status: row.status });
      }
    } catch {
      // Fail-open.
    }
  }

  const { config } = await getSiteData();
  const mail = mailDiagnostics();

  const toDeliver = orders.filter((order) =>
    ["paid", "manual"].includes(order.normalizedStatus),
  ).length;
  // Revue manuelle = commande payée qu'aucune machine ne débloquera : c'est
  // la file d'attente HUMAINE, distincte des livraisons en cours.
  const manualReview = orders.filter(
    (order) =>
      order.status !== "delivered" &&
      (order.fulfillmentStatus ?? "").trim() === "manual_review",
  ).length;

  return (
    <div className="space-y-5">
      <div>
        <Link
          href="/admin/digital"
          className="inline-flex items-center gap-1.5 text-[12px] font-bold text-stone-500 hover:text-stone-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Catalogue des codes
        </Link>
        <h1 className="mt-2 text-xl font-black tracking-tight text-stone-900">
          Commandes de codes &amp; cartes cadeaux
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Vente à la commande : le code est acheté chez FazerCards
          <strong> après</strong> confirmation du paiement, puis envoyé au client. Aucun
          stock n&apos;est acheté d&apos;avance.
        </p>
      </div>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 text-sm">
        <p><strong>À traiter : {dbError ? "indisponible" : toDeliver}</strong> commande(s) payée(s) ou manuelle(s).</p>
        <p className="mt-1">
          <strong>Revue manuelle : {dbError ? "indisponible" : manualReview}</strong>{" "}
          commande(s) où la livraison automatique s&apos;est arrêtée (fournisseur en échec
          répété) — une alerte Telegram a été envoyée pour chacune.
        </p>
        <p className="mt-2 text-stone-600">Le fournisseur actif est FazerCards. Les commandes historiques sont conservées sans achat automatique chez leur ancien fournisseur. Consultez le solde et les disponibilités dans le catalogue avant toute relance.</p>
        <Link href="/admin/digital" className="mt-3 inline-block font-bold underline">Catalogue & solde FazerCards</Link>
      </section>

      <PhoneCardPaymentsToggle enabled={config.fazercards.phoneCardPaymentsEnabled !== false} />

      <PhoneCardPaymentsTable rows={phoneCardPayments} />

      <MailTestCard
        provider={mail.provider}
        from={mail.from}
        fromExplicit={mail.fromExplicit}
        domain={mail.domain}
      />

      {dbError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Base de données inaccessible : {dbError}
        </div>
      )}

      {phoneCardError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Preuves de cartes téléphoniques illisibles (les commandes ci-dessous
          restent disponibles) : {phoneCardError}
        </div>
      )}

      <DigitalOrdersTable
        rows={orders.map((order) =>
          toRow(
            order,
            phoneCardPayments.find((payment) => payment.ref === order.ref),
            orderChannels.get(order.ref),
            orderPaymentStatus.get(order.ref),
            manualReviewStatus.get(order.ref),
          ),
        )}
      />
    </div>
  );
}

/** Aplatit la ligne pour le composant client (dates sérialisées). */
function toRow(
  order: AdminDigitalOrder,
  phoneCard?: AdminPhoneCardPaymentRow,
  orderChannel?: string,
  orderPaymentStatus?: string,
  manualPayment?: { method: string; status: string },
): AdminDigitalOrderRow {
  return {
    ref: order.ref,
    createdAt: order.createdAt.toISOString(),
    productTitle: order.productTitle,
    platform: order.platform,
    denominationLabel: order.denominationLabel,
    region: order.region,
    quantity: order.quantity,
    unitPriceUsd: order.unitPriceUsd,
    totalUsd: order.totalUsd,
    recipientEmail: order.recipientEmail,
    recipientName: order.recipientName,
    recipientPhone: order.recipientPhone,
    telegramChatId: order.telegramChatId,
    telegramUsername: order.telegramUsername,
    status: order.normalizedStatus,
    // Canal RÉEL de la commande (colonne `orders.payment_method`) : une
    // preuve déclarée n'est plus masquée derrière « nowpayments ».
    paymentMethod: resolveChannel(orderChannel, phoneCard, manualPayment),
    phoneCardStatus: phoneCard?.status ?? null,
    // Statut de PAIEMENT de la ligne `orders` (truth IPN/callback) : une
    // commande passerelle « failed » mais payée reste réparable, une commande
    // impayée reste verrouillée.
    orderPaymentStatus: orderPaymentStatus ?? null,
    manualPaymentMethod: manualPayment?.method ?? null,
    manualPaymentStatus: manualPayment
      ? (manualPayment.status as "pending" | "approved" | "rejected")
      : null,
    kind: order.kind,
    supplier: digitalOrderSupplier(order),
    // Identifiant réellement transmis au fournisseur (recharges : user_id…).
    buyerFields: storedBuyerFields(order),
    // Résultat du contrôle d'identifiant fait à la caisse (null = antérieur).
    playerIdCheck: storedPlayerIdCheck(order),
    fulfillment: order.fulfillment,
    reloadlyProductId: order.reloadlyProductId,
    reloadlyUnitPrice: order.reloadlyUnitPrice,
    reloadlyTransactionId: order.reloadlyTransactionId,
    reloadlyStatus: order.reloadlyStatus,
    deliveredAt: order.deliveredAt ? order.deliveredAt.toISOString() : null,
    emailSentAt: order.emailSentAt ? order.emailSentAt.toISOString() : null,
    emailProviderId: order.emailProviderId,
    emailLastError: order.emailLastError,
    deliveryChannel: order.deliveryChannel ?? null,
    deliveryNote: order.deliveryNote ?? null,
    attempts: order.attempts,
    lastError: order.lastError,
    fulfillmentStatus: normalizeFulfillmentStatus(
      order.fulfillmentStatus ?? fulfillmentStatusFromLegacy(order.status),
    ),
    nextRetryAt: order.nextRetryAt ? order.nextRetryAt.toISOString() : null,
    codes: order.codes,
  };
}

/** Déduit le canal réel affiché à l'admin (jamais « nowpayments » par défaut). */
function resolveChannel(
  orderChannel: string | undefined,
  phoneCard?: AdminPhoneCardPaymentRow,
  manualPayment?: { method: string; status: string },
): OrderChannel {
  if (phoneCard) return "phone_card";
  if (manualPayment) return "manual";
  const channel = String(orderChannel ?? "").trim().toLowerCase();
  if (channel === "paygate") return "paygate";
  if (channel === "phone_card") return "phone_card";
  // `manual` ou un moyen manuel explicite (skrill, usdt_trc20…) sur la ligne
  // orders : preuve déclarée sans ligne de revue lisible (base ancienne).
  if (channel === "manual" || (channel !== "nowpayments" && channel !== "")) return "manual";
  return "nowpayments";
}
