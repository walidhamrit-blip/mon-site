import type { Metadata } from "next";

import { PaymentBlocksTable } from "./payment-blocks-table";
import { listPaymentBlockIdentities } from "@/lib/payment-block";

export const metadata: Metadata = {
  title: "Paiements bloqués — Admin",
};

export const dynamic = "force-dynamic";

/**
 * Identités (e-mail / IP) qui enchaînent les tentatives de paiement sans
 * aucun succès. Au 5ᵉ échec consécutif, le site refuse toute nouvelle
 * création de paiement avec un message « contacter le support ou WhatsApp »
 * ; cette page est l'action de support correspondante : débloquer en un
 * clic après vérification avec le client.
 */
export default async function AdminPaymentBlocksPage() {
  let rows: Awaited<ReturnType<typeof listPaymentBlockIdentities>> = [];
  let error: string | null = null;
  try {
    rows = await listPaymentBlockIdentities();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-[20px] font-black text-stone-900">Paiements bloqués</h1>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-6 text-stone-600">
            Compteur d&apos;échecs de paiement consécutifs par e-mail et par IP. Un
            paiement réussi remet tout à zéro ; au seuil, le client est bloqué au
            checkout avec un message l&apos;invitant à contacter le support ou
            WhatsApp. Après vérification avec lui, débloquez ici.
          </p>
        </div>
      </header>

      {error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-semibold text-red-800">
          Impossible de charger les compteurs : {error}
        </p>
      ) : (
        <PaymentBlocksTable rows={rows} />
      )}
    </div>
  );
}
