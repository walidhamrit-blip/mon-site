"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  ShieldAlert,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  deliverManualPaymentOrderAction,
  reviewManualPaymentAction,
} from "@/app/admin/manual-payments-actions";
import { manualOnchainExplorerUrl } from "@/lib/manual-onchain-core";
import type { AdminManualPaymentRow } from "@/lib/manual-payments";

const STATUS_LABELS = {
  pending: "À vérifier",
  approved: "Accepté",
  rejected: "Refusé",
} as const;

const STATUS_TONES = {
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  approved: "border-emerald-200 bg-emerald-50 text-emerald-800",
  rejected: "border-red-200 bg-red-50 text-red-800",
} as const;

const KIND_LABELS = {
  digital: "Code digital",
  order: "Projet web",
  subscription: "Abonnement",
} as const;

function adminDate(value: string): string {
  return new Date(value).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Tripoli",
  });
}

/**
 * File de vérification des virements manuels (Skrill, Neteller, Airtm, D17, Volet, WebMoney, Kashy et IZI Zitouna).
 *
 * L'argent n'est jamais confirmé automatiquement : l'administrateur compare
 * la preuve déclarée à son propre relevé, puis accepte (avec ou sans
 * livraison) ou refuse avec un motif. Un refus ne déclenche aucun achat.
 */
export function ManualPaymentsTable({ rows }: { rows: AdminManualPaymentRow[] }) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [pendingRef, setPendingRef] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  // Confirmation CONTRACTUELLE de l'acceptation (post-arnaque) : montant
  // réellement constaté sur le relevé + 4 derniers caractères de la référence.
  const [received, setReceived] = useState<Record<string, string>>({});
  const [tails, setTails] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  const notify = (ok: boolean, text: string) => {
    setToast({ ok, text });
    setTimeout(() => setToast(null), 12000);
  };

  const review = (row: AdminManualPaymentRow, decision: "approved" | "rejected", autoDeliver = false) => {
    if (decision === "approved") {
      if (!(received[row.ref] ?? "").trim()) {
        notify(false, "Saisissez le montant RÉELLEMENT reçu (relevé) avant d'accepter.");
        return;
      }
      if ((tails[row.ref] ?? "").trim().length !== 4) {
        notify(false, "Saisissez les 4 derniers caractères de l'identifiant de transaction.");
        return;
      }
      if (autoDeliver) {
        const question = `Le site achètera le code chez le fournisseur (débit du solde) pour ${row.ref} (${row.payAmount} ${row.payCurrency}). Confirmez-vous le montant reçu de ${(received[row.ref] ?? "").trim()} ${row.payCurrency} ?`;
        if (!window.confirm(question)) return;
      }
    }
    setPendingRef(row.ref);
    startTransition(async () => {
      const result = await reviewManualPaymentAction(row.ref, decision, notes[row.ref] ?? "", {
        autoDeliver: decision === "approved" && autoDeliver,
        receivedAmount: received[row.ref],
        confirmRefTail: tails[row.ref],
      });
      notify(result.ok, result.message ?? result.error ?? "Vérification terminée.");
      setPendingRef(null);
      if (result.ok) router.refresh();
    });
  };

  const deliver = (row: AdminManualPaymentRow) => {
    const code = (codes[row.ref] ?? "").trim();
    if (code.length < 3) {
      notify(false, "Saisissez le code à livrer.");
      return;
    }
    setPendingRef(row.ref);
    startTransition(async () => {
      const result = await deliverManualPaymentOrderAction(row.ref, code, notes[row.ref] ?? "");
      notify(result.ok, result.message ?? result.error ?? "Livraison terminée.");
      setPendingRef(null);
      if (result.ok) {
        setCodes((current) => ({ ...current, [row.ref]: "" }));
        router.refresh();
      }
    });
  };

  const pendingCount = rows.filter((row) => row.status === "pending").length;

  return (
    <section className="space-y-3 rounded-2xl border border-[#C6A664]/40 bg-[#C6A664]/5 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-[15px] font-black text-stone-900">
            <Wallet className="h-4 w-4 text-[#8A6D2F]" aria-hidden="true" />
            Paiements manuels à vérifier
          </h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-5 text-stone-600">
            Binance Pay, OKX, Bybit, RedotPay, USDT direct, Skrill, Neteller, Airtm, D17, Volet, WebMoney, Kashy et IZI Zitouna. Confrontez le compte expéditeur et
            l’identifiant de transaction à votre relevé AVANT d’accepter : le site
            ne peut pas vérifier la réception à votre place. Sans votre
            acceptation, aucun code n’est livré et aucun achat fournisseur n’est fait.
          </p>
        </div>
        <span className="rounded-full border border-[#C6A664]/50 bg-white px-3 py-1 text-[11px] font-bold text-[#8A6D2F]">
          {pendingCount} en attente
        </span>
      </div>

      {toast && (
        <p
          className={`rounded-xl border px-3 py-2 text-[12px] font-semibold ${
            toast.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {toast.text}
        </p>
      )}

      {rows.length === 0 ? (
        <p className="rounded-xl border border-stone-200 bg-white px-4 py-5 text-center text-[12.5px] text-stone-500">
          Aucun paiement manuel reçu.
        </p>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => {
            const isBusy = busy && pendingRef === row.ref;
            const delta = Number(row.amountUsd) > 0 ? Number(row.payAmount) / Number(row.amountUsd) : null;
            return (
              <article key={row.ref} className="rounded-xl border border-stone-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="font-mono text-[12px] font-bold text-stone-900">{row.ref}</code>
                      <span className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${STATUS_TONES[row.status]}`}>
                        {STATUS_LABELS[row.status]}
                      </span>
                      <span className="rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[10.5px] font-bold text-stone-600">
                        {KIND_LABELS[row.kind]} · {row.methodLabel}
                      </span>
                    </div>
                    <h3 className="mt-1 text-[13.5px] font-bold text-stone-900">{row.productTitle}</h3>
                    <p className="mt-1 break-words text-[11.5px] text-stone-500">
                      {row.recipientName || "Client"} · {row.recipientEmail || "—"}
                      {row.recipientPhone ? ` · ${row.recipientPhone}` : ""} · {adminDate(row.createdAt)}
                    </p>
                  </div>
                  <div className="text-end text-[12px]">
                    <div className="font-black text-stone-900" dir="ltr">
                      {row.payAmount} {row.payCurrency}
                    </div>
                    <div className="mt-0.5 text-stone-500" dir="ltr">
                      Commande : {row.amountUsd} USD
                      {delta && Math.abs(delta - 1) > 0.001 ? ` · taux ${row.payRate}` : ""}
                      {Number(row.feePercent) > 0 ? ` · +${row.feePercent}%` : ""}
                    </div>
                  </div>
                </div>

                {/* Preuve déclarée par le client — à confronter au relevé. */}
                <div className="mt-3 grid gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5 text-[11.5px] sm:grid-cols-2">
                  <div>
                    <div className="text-[10.5px] font-bold uppercase tracking-wide text-stone-500">
                      Compte expéditeur déclaré
                    </div>
                    <div className="mt-0.5 break-all font-bold text-stone-900" dir="ltr">
                      {row.senderAccount}
                    </div>
                    <div className="text-stone-500">{row.senderName}</div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-bold uppercase tracking-wide text-stone-500">
                      Identifiant de transaction
                    </div>
                    <div className="mt-0.5 break-all font-mono font-bold text-stone-900" dir="ltr">
                      {row.transactionRef}
                    </div>
                    {manualOnchainExplorerUrl(row.method, row.transactionRef) && (
                      <a
                        href={manualOnchainExplorerUrl(row.method, row.transactionRef)!}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 hover:underline"
                        dir="ltr"
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        Ouvrir la transaction ({row.method.replace("usdt_", "").toUpperCase()})
                      </a>
                    )}
                  </div>
                  {/* Avertissements anti-rejeu (post-arnaque) : preuve déjà
                      déclarée ou compte expéditeur qui se répète. */}
                  {(row.duplicateTxCount > 0 || row.duplicateSenderCount > 0 || row.txFingerprint?.includes("#legacy-dup-")) && (
                    <div className="sm:col-span-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[11.5px] font-bold text-red-800">
                      <p className="flex items-center gap-1.5">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Doublon suspecté — vérifiez avant toute acceptation :
                      </p>
                      <ul className="mt-1 list-disc pl-5 font-normal text-red-700">
                        {row.duplicateTxCount > 0 && (
                          <li>
                            {row.duplicateTxCount > 1
                              ? `${row.duplicateTxCount} autres commandes partagent cette référence de transaction (rejeu).`
                              : "1 autre commande partage cette référence de transaction (rejeu)."}
                          </li>
                        )}
                        {row.duplicateSenderCount > 0 && (
                          <li>
                            {row.duplicateSenderCount > 1
                              ? `${row.duplicateSenderCount} autres déclarations proviennent du même compte expéditeur.`
                              : "1 autre déclaration provient du même compte expéditeur."}
                          </li>
                        )}
                        {row.txFingerprint?.includes("#legacy-dup-") && (
                          <li>
                            Doublon historique de l&apos;arnaque de novembre : la preuve canonique
                            existe déjà sur une autre commande.
                          </li>
                        )}
                      </ul>
                    </div>
                  )}
                  {/* Verdict de la vérification on-chain automatique (USDT). */}
                  {row.onchainCheck && (
                    <div
                      className={`sm:col-span-2 rounded-lg border px-3 py-2 text-[11.5px] ${
                        row.onchainCheck.status === "verified"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : row.onchainCheck.status === "mismatch"
                            ? "border-red-300 bg-red-50 text-red-800"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                      }`}
                    >
                      <div className="font-bold">
                        {row.onchainCheck.status === "verified"
                          ? "Vérification on-chain : transfert confirmé"
                          : row.onchainCheck.status === "mismatch"
                            ? "Vérification on-chain : preuve contredite"
                            : row.onchainCheck.status === "skipped"
                              ? "Vérification on-chain : non automatique sur cette chaîne"
                              : "Vérification on-chain : indisponible"}
                      </div>
                      {row.onchainCheck.reason && (
                        <p className="mt-0.5 font-normal">{row.onchainCheck.reason}</p>
                      )}
                      {row.onchainCheck.chainAmount && (
                        <p className="mt-0.5 font-normal" dir="ltr">
                          On-chain : {row.onchainCheck.chainAmount} USDT · attendu : {row.onchainCheck.expectedAmount} USDT
                        </p>
                      )}
                    </div>
                  )}
                  <div className="sm:col-span-2 border-t border-stone-200 pt-2">
                    <div className="text-[10.5px] font-bold uppercase tracking-wide text-stone-500">
                      Compte à créditer (celui affiché au client)
                    </div>
                    <div className="mt-0.5 break-all text-stone-700" dir="ltr">
                      {row.targetAccount}
                      {row.targetBeneficiary ? ` · ${row.targetBeneficiary}` : ""}
                    </div>
                    {row.targetBankRib && (
                      <div className="mt-1 break-all font-mono text-stone-600" dir="ltr">
                        RIB : {row.targetBankRib}
                      </div>
                    )}
                  </div>
                  {row.verifiedAmount && (
                    <div className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-1.5 text-[11.5px] text-emerald-800">
                      Montant constaté par l&apos;admin : <strong dir="ltr">{row.verifiedAmount} {row.payCurrency}</strong>
                    </div>
                  )}
                  {row.note && (
                    <p className="sm:col-span-2 border-t border-stone-200 pt-2 text-stone-600">
                      Note du client : {row.note}
                    </p>
                  )}
                  {row.reviewNote && (
                    <p className="sm:col-span-2 border-t border-stone-200 pt-2 text-stone-600">
                      Note de vérification : {row.reviewNote}
                      {row.reviewedAt ? ` · ${adminDate(row.reviewedAt)}` : ""}
                    </p>
                  )}
                </div>

                {row.status === "pending" && (
                  <div className="mt-3 space-y-2.5">
                    {/* Confirmation CONTRACTUELLE : sans ces deux champs,
                        l'acceptation est refusée côté serveur (post-arnaque). */}
                    <div className="grid gap-2.5 rounded-lg border border-[#C6A664]/50 bg-[#C6A664]/5 px-3 py-2.5 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-bold text-stone-600">
                          Montant réellement reçu ({row.payCurrency}) *
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={received[row.ref] ?? ""}
                          onChange={(event) =>
                            setReceived((current) => ({ ...current, [row.ref]: event.target.value }))
                          }
                          placeholder={row.payAmount}
                          className="h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-[12px] outline-none focus:border-[#C6A664]"
                          dir="ltr"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-bold text-stone-600">
                          4 derniers caractères de la référence *
                        </span>
                        <input
                          value={tails[row.ref] ?? ""}
                          onChange={(event) =>
                            setTails((current) => ({ ...current, [row.ref]: event.target.value.toUpperCase() }))
                          }
                          maxLength={4}
                          placeholder={row.transactionRef.replace(/[\s-]/g, "").slice(-4)}
                          className="h-10 w-full rounded-lg border border-stone-300 bg-white px-3 font-mono text-[12px] outline-none focus:border-[#C6A664]"
                          dir="ltr"
                        />
                      </label>
                      <p className="sm:col-span-2 text-[10.5px] leading-4 text-stone-500">
                        Ces deux saisies prouvent que vous confrontez la BONNE ligne de votre relevé :
                        un montant inférieur au devis ou une référence erronée refuse l&apos;acceptation,
                        et une preuve déjà déclarée ailleurs (rejeu) est bloquée même si les champs sont corrects.
                      </p>
                    </div>
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-bold text-stone-500">
                        Note interne (obligatoire en cas de refus)
                      </span>
                      <input
                        value={notes[row.ref] ?? ""}
                        onChange={(event) =>
                          setNotes((current) => ({ ...current, [row.ref]: event.target.value }))
                        }
                        maxLength={500}
                        placeholder="Ex. montant reçu / référence introuvable / montant différent"
                        className="h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-[12px] outline-none focus:border-[#C6A664]"
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {row.kind === "digital" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => review(row, "approved", true)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-[12px] font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Virement reçu — accepter et livrer
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => review(row, "approved", false)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 text-[12px] font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        {row.kind === "subscription"
                          ? "Accepter et activer l’abonnement"
                          : "Accepter sans livrer"}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || !(notes[row.ref] ?? "").trim()}
                        onClick={() => review(row, "rejected")}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 text-[12px] font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Refuser
                      </button>
                    </div>
                  </div>
                )}

                {row.status === "approved" && row.kind === "digital" && row.deliveryStatus !== "delivered" && (
                  <div className="mt-3 space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
                    <div className="text-[11px] font-bold text-emerald-900">
                      Paiement accepté — livraison du code
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        value={codes[row.ref] ?? ""}
                        onChange={(event) =>
                          setCodes((current) => ({ ...current, [row.ref]: event.target.value }))
                        }
                        placeholder="Code cadeau à envoyer au client"
                        dir="ltr"
                        className="h-10 min-w-0 flex-1 rounded-lg border border-emerald-300 bg-white px-3 font-mono text-[12px] outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => deliver(row)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-[12px] font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ArrowDownToLine className="h-3.5 w-3.5" />
                        )}
                        Livrer
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
