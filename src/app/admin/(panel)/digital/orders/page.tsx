import Link from "next/link";
import { ArrowLeft } from "lucide-react";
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
import { listDigitalOrderPaymentMethods } from "@/lib/manual-payments";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Commandes de codes — Administration",
  robots: { index: false, follow: false },
};

/**
 * Commandes de codes / cartes cadeaux.
 *
 * C'est ici que se pilote la livraison à la commande : état de la
 * connexion fournisseur, solde marchand, commandes payées à livrer, erreurs
 * fournisseur et relance en un clic.
 */
export default async function AdminDigitalOrdersPage() {
  await requireAdmin();
  let orders: AdminDigitalOrder[] = [];
  let phoneCardPayments: AdminPhoneCardPaymentRow[] = [];
  let paymentMethods: Record<string, string> = {};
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
      paymentMethods = await listDigitalOrderPaymentMethods(orders.map((order) => order.ref));
    } catch (error) {
      phoneCardError = describeDbError(error);
    }
    try {
      phoneCardPayments = await listPhoneCardPayments(200);
    } catch (error) {
      phoneCardError = describeDbError(error);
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
          toRow(order, phoneCardPayments.find((payment) => payment.ref === order.ref), paymentMethods[order.ref] ?? "unknown"),
        )}
      />
    </div>
  );
}

/**
 * Sérialise une date pour le composant client sans jamais lever :
 * `Date` → ISO, chaîne (si le pilote renvoie du texte) → telle quelle,
 * absent → null. Évite qu'une seule ligne mal typée fasse tomber toute
 * la section dans la frontière d'erreur.
 */
function isoDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

/** Aplatit la ligne pour le composant client (dates sérialisées). */
function toRow(
  order: AdminDigitalOrder,
  phoneCard?: AdminPhoneCardPaymentRow,
  storedPaymentMethod = "unknown",
): AdminDigitalOrderRow {
  return {
    ref: order.ref,
    createdAt: isoDate(order.createdAt) ?? "",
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
    paymentMethod: phoneCard ? "phone_card" : storedPaymentMethod as AdminDigitalOrderRow["paymentMethod"],
    phoneCardStatus: phoneCard?.status ?? null,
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
    deliveredAt: isoDate(order.deliveredAt),
    emailSentAt: isoDate(order.emailSentAt),
    emailProviderId: order.emailProviderId,
    emailLastError: order.emailLastError,
    deliveryChannel: order.deliveryChannel ?? null,
    deliveryNote: order.deliveryNote ?? null,
    attempts: order.attempts,
    lastError: order.lastError,
    fulfillmentStatus: normalizeFulfillmentStatus(
      order.fulfillmentStatus ?? fulfillmentStatusFromLegacy(order.status),
    ),
    nextRetryAt: isoDate(order.nextRetryAt),
    codes: order.codes,
  };
}
