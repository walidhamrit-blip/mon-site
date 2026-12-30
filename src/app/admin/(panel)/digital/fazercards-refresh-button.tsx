"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

/**
 * Synchronisation manuelle du catalogue FazerCards.
 *
 * POST uniquement : un GET ne synchronise jamais (protection CSRF). Le
 * navigateur envoie automatiquement l'en-tête `Origin` sur ce POST same-origin,
 * que le serveur vérifie avant d'accepter la session administrateur.
 */
export function FazercardsRefreshButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function run() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/fazercards/catalog", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; total?: number; error?: string }
        | null;
      if (res.ok && data?.ok) {
        setMessage({ kind: "ok", text: `Catalogue synchronisé : ${data.total ?? 0} fiches.` });
        router.refresh();
      } else if (res.status === 401 || res.status === 403) {
        setMessage({
          kind: "err",
          text: "Session expirée ou requête refusée. Reconnectez-vous à l'administration puis réessayez.",
        });
      } else {
        setMessage({
          kind: "err",
          text: `Synchronisation impossible (${data?.error ?? `HTTP ${res.status}`}).`,
        });
      }
    } catch (error) {
      setMessage({
        kind: "err",
        text: `Synchronisation impossible : ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-2 text-[12px] font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
        {busy ? "Synchronisation…" : "Synchroniser maintenant"}
      </button>
      {message && (
        <p
          role="status"
          className={`max-w-xs text-right text-[11px] ${message.kind === "ok" ? "text-emerald-700" : "text-red-700"}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
