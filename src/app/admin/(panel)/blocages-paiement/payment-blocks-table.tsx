"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, MessageCircle, ShieldAlert, XCircle } from "lucide-react";

import type { PaymentBlockAdminRow } from "@/lib/payment-block";
import { paymentBlockThreshold } from "@/lib/payment-block-core";

function adminDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Tripoli",
  });
}

const TYPE_LABELS = {
  email: "E-mail",
  ip: "IP",
} as const;

/**
 * Tableau des identités qui enchaînent les paiements sans succès.
 *
 * Le déblocage est le geste de support attendu par le message envoyé au
 * client (« contactez le support ou WhatsApp ») : un clic lève le blocage et
 * remet le compteur d'échecs consécutifs à zéro (les totaux restent, pour
 * l'audit). `router.refresh()` relit l'état en base après chaque action.
 */
export function PaymentBlocksTable({ rows }: { rows: PaymentBlockAdminRow[] }) {
  const router = useRouter();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [identityType, setIdentityType] = useState<"email" | "ip">("email");
  const [identityKey, setIdentityKey] = useState("");
  const [reason, setReason] = useState("");
  const threshold = paymentBlockThreshold();

  const notify = (ok: boolean, text: string) => {
    setToast({ ok, text });
    setTimeout(() => setToast(null), 8000);
  };

  const blockIdentity = async () => {
    const cleanKey = identityKey.trim();
    const cleanReason = reason.trim();
    if (!cleanKey || !cleanReason) {
      notify(false, "Saisissez une identité et le motif du blocage.");
      return;
    }
    setBusyKey("manual-block");
    try {
      const res = await fetch("/api/admin/payment-blocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "block", identityType, identityKey: cleanKey, reason: cleanReason }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; blocked?: boolean; message?: string };
      if (res.ok && data.ok) {
        notify(true, `Blocage permanent activé pour ${cleanKey}.`);
        setIdentityKey("");
        setReason("");
        router.refresh();
      } else {
        notify(false, data.message ?? "Blocage impossible : vérifiez l'identité.");
      }
    } catch {
      notify(false, "Réseau indisponible — blocage non effectué.");
    } finally {
      setBusyKey(null);
    }
  };

  const unblock = async (row: PaymentBlockAdminRow) => {
    setBusyKey(`${row.identityType}:${row.identityKey}`);
    try {
      const res = await fetch("/api/admin/payment-blocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unblock", identityKey: row.identityKey }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; unblocked?: boolean };
      if (res.ok && data.ok) {
        notify(
          true,
          data.unblocked
            ? `Débloqué : ${row.identityKey} peut de nouveau payer.`
            : `Aucune ligne active pour ${row.identityKey} (déjà relâchée ?).`,
        );
        router.refresh();
      } else {
        notify(false, "Déblocage impossible — réessayez ou vérifiez les logs.");
      }
    } catch {
      notify(false, "Réseau indisponible — déblocage non effectué.");
    } finally {
      setBusyKey(null);
    }
  };

  const whatsappHref = (row: PaymentBlockAdminRow) => {
    const digits = (row.email ?? row.identityKey).replace(/\D/g, "");
    if (row.identityType === "email" || !digits) return null;
    return `https://wa.me/${digits}`;
  };

  const manualBlockForm = (
    <form onSubmit={(event) => { event.preventDefault(); void blockIdentity(); }} className="grid gap-3 rounded-2xl border border-red-200 bg-red-50/60 p-4 sm:grid-cols-[130px_minmax(180px,1fr)_minmax(220px,1.2fr)_auto] sm:items-end">
      <label className="block text-[11px] font-bold text-stone-700">
        Type d’identité
        <select value={identityType} onChange={(event) => setIdentityType(event.target.value as "email" | "ip")} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-[12px]">
          <option value="email">E-mail</option><option value="ip">Adresse IP</option>
        </select>
      </label>
      <label className="block text-[11px] font-bold text-stone-700">
        E-mail ou IP
        <input value={identityKey} onChange={(event) => setIdentityKey(event.target.value)} placeholder={identityType === "email" ? "client@exemple.com" : "192.0.2.10"} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-[12px]" maxLength={254} required />
      </label>
      <label className="block text-[11px] font-bold text-stone-700">
        Motif de suspicion de fraude
        <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ex. preuve falsifiée / activité suspecte" className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-[12px]" maxLength={500} required />
      </label>
      <button type="submit" disabled={busyKey === "manual-block"} className="inline-flex items-center justify-center gap-1.5 rounded-full bg-red-700 px-4 py-2.5 text-[11.5px] font-bold text-white hover:bg-red-800 disabled:opacity-60">
        {busyKey === "manual-block" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
        Bloquer définitivement
      </button>
    </form>
  );

  if (rows.length === 0) {
    return (
      <div className="space-y-3">
        {manualBlockForm}
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12.5px] font-semibold text-emerald-800">
          Aucun blocage ni compteur en cours. Le seuil est de {threshold} échecs consécutifs ; tout blocage est permanent jusqu’à réactivation manuelle.
        </p>
        {toast && <p className="text-[12px] font-semibold text-stone-700">{toast.text}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {manualBlockForm}
      <p className="text-[12px] text-stone-600">
        Seuil automatique : <strong>{threshold} échecs consécutifs</strong>. Tous les blocages sont permanents.
        Un paiement réussi ne réactive pas une identité déjà bloquée ; seule l’action manuelle ci-dessous le peut.
      </p>
      <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full min-w-[760px] text-start text-[12.5px]">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50 text-start text-[11px] uppercase tracking-wide text-stone-500">
              <th className="px-4 py-2.5 text-start font-bold">Identité</th>
              <th className="px-4 py-2.5 text-start font-bold">Échecs consécutifs</th>
              <th className="px-4 py-2.5 text-start font-bold">Total échecs / succès</th>
              <th className="px-4 py-2.5 text-start font-bold">Dernier échec</th>
              <th className="px-4 py-2.5 text-start font-bold">Bloqué depuis</th>
              <th className="px-4 py-2.5 text-start font-bold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const key = `${row.identityType}:${row.identityKey}`;
              const wa = whatsappHref(row);
              return (
                <tr key={key} className="border-b border-stone-100 last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {row.blocked ? (
                        <ShieldAlert className="h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                      )}
                      <div>
                        <p className="font-bold text-stone-800" dir="ltr">
                          {row.identityKey}
                        </p>
                        <p className="text-[11px] text-stone-500">
                          {TYPE_LABELS[row.identityType as keyof typeof TYPE_LABELS] ?? row.identityType}
                          {row.blockedByAdmin ? " · blocage manuel / suspicion de fraude" : row.blockReason === "failed_attempts" ? " · blocage automatique" : ""}
                          {row.totalFailures > 0 ? ` · ${row.totalFailures} échec(s) au total` : ""}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                        row.blocked
                          ? "border-red-200 bg-red-50 text-red-800"
                          : row.consecutiveFailures >= threshold - 1
                            ? "border-amber-200 bg-amber-50 text-amber-800"
                            : "border-stone-200 bg-stone-50 text-stone-700"
                      }`}
                    >
                      {row.consecutiveFailures} / {threshold}
                      {row.blocked ? " — permanent" : ""}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-stone-700">
                    {row.totalFailures} / {row.totalSuccesses}
                  </td>
                  <td className="px-4 py-3 text-stone-600">{adminDate(row.lastFailureAt)}</td>
                  <td className="px-4 py-3 text-stone-600">
                    {row.blocked ? <>{adminDate(row.blockedAt)}{row.blockNote ? <p className="mt-1 max-w-[220px] text-[10px] text-red-700">{row.blockNote}</p> : null}</> : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => unblock(row)}
                        disabled={busyKey === key}
                        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2 text-[11.5px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                      >
                        {busyKey === key ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Débloquer
                      </button>
                      {wa && (
                        <a
                          href={wa}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 px-3.5 py-2 text-[11.5px] font-bold text-stone-700 transition-colors hover:bg-stone-50"
                        >
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          WhatsApp
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {toast && (
        <p
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[12.5px] font-semibold ${
            toast.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {toast.ok ? (
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <XCircle className="h-4 w-4" aria-hidden="true" />
          )}
          {toast.text}
        </p>
      )}
    </div>
  );
}
