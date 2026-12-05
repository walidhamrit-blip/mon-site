"use client";

import { useState, useTransition } from "react";
import { Loader2, ShieldOff } from "lucide-react";
import { revokeAllAdminSessionsAction } from "@/app/admin/actions";

/**
 * Révocation d'urgence de toutes les sessions admin, accessible SANS session
 * valide (cas d'usage : cookie volé ou session restée ouverte sur un appareil
 * perdu). L'action est bornée par le même gate persistant que la connexion et
 * chaque révocation est journalisée + notifiée sur Telegram.
 */
export function RevokeSessionsButton() {
  const [busy, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const revoke = () => {
    if (
      !window.confirm(
        "Révoquer TOUTES les sessions admin (tous les appareils devront se reconnecter) ?",
      )
    ) {
      return;
    }
    startTransition(async () => {
      const response = await revokeAllAdminSessionsAction();
      setResult({
        ok: response.ok,
        text: response.message ?? response.error ?? "Révocation terminée.",
      });
    });
  };

  return (
    <div className="mt-4 space-y-2 border-t border-stone-200 pt-4">
      <button
        type="button"
        onClick={revoke}
        disabled={busy}
        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-[12px] font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        Révoquer toutes les sessions (urgence)
      </button>
      {result && (
        <p
          className={`rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold ${
            result.ok
              ? "bg-emerald-50 text-emerald-800"
              : "bg-red-50 text-red-700"
          }`}
        >
          {result.text}
        </p>
      )}
    </div>
  );
}
