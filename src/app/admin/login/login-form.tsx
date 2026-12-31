"use client";

import { useActionState } from "react";
import { Lock } from "lucide-react";
import { emergencyRevokeAdminSessions, login, type ActionResult } from "@/app/admin/actions";

const initialState: ActionResult = { ok: false };

export function LoginForm({ totpRequired }: { totpRequired: boolean }) {
  const [state, formAction, pending] = useActionState(login, initialState);
  const [revokeState, revokeAction, revokePending] = useActionState(emergencyRevokeAdminSessions, initialState);

  return (
    <div className="space-y-4">
    <form action={formAction} className="space-y-4">
      <div>
        <label
          htmlFor="password"
          className="block text-xs font-semibold uppercase tracking-wider text-stone-600 mb-2"
        >
          Mot de passe administrateur
        </label>
        <div className="relative">
          <Lock className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            id="password"
            name="password"
            type="password"
            required
            autoFocus
            autoComplete="current-password"
            placeholder="••••••••••••"
            className="w-full h-11 rounded-xl bg-[#FAF9F6] border border-stone-300 pl-10 pr-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:bg-white focus:border-[#B8923F] focus:ring-2 focus:ring-[#C6A664]/20"
          />
        </div>
      </div>

      {totpRequired && (
        <div>
          <label
            htmlFor="code"
            className="block text-xs font-semibold uppercase tracking-wider text-stone-600 mb-2"
          >
            Code à 6 chiffres
          </label>
          <input
            id="code"
            name="code"
            type="text"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            placeholder="123456"
            className="w-full h-11 rounded-xl bg-[#FAF9F6] border border-stone-300 px-3.5 text-sm tracking-[0.3em] text-stone-900 placeholder:text-stone-400 focus:outline-none focus:bg-white focus:border-[#B8923F] focus:ring-2 focus:ring-[#C6A664]/20"
          />
        </div>
      )}

      {state.error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {state.error}
        </div>
      )}

      <button
        type="submit"
        disabled={pending}
        className="w-full h-11 rounded-xl bg-stone-900 text-white font-semibold text-sm hover:bg-stone-800 disabled:opacity-50 cursor-pointer transition-colors shadow-sm"
      >
        {pending ? "Connexion en cours…" : "Accéder au panneau"}
      </button>
    </form>

    <div className="mt-6 border-t border-stone-200 pt-4">
      <p className="text-xs font-bold text-stone-700">Accès d&apos;urgence</p>
      <p className="mt-1 text-xs leading-5 text-stone-500">
        Si vous suspectez une session compromise, révoquez toutes les sessions actives. Le mot de passe administrateur est demandé pour confirmer.
      </p>
      <form action={revokeAction} className="mt-3 space-y-2">
        <input
          name="confirmPassword"
          type="password"
          required
          autoComplete="current-password"
          aria-label="Confirmer le mot de passe pour révoquer les sessions"
          placeholder="Confirmer le mot de passe administrateur"
          className="h-10 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm outline-none focus:border-red-400"
        />
        {revokeState.error && <p className="text-xs font-medium text-red-700">{revokeState.error}</p>}
        {revokeState.message && <p className="text-xs font-medium text-emerald-700">{revokeState.message}</p>}
        <button
          type="submit"
          disabled={revokePending}
          className="w-full h-10 rounded-xl border border-red-300 bg-red-50 text-xs font-bold text-red-800 hover:bg-red-100 disabled:opacity-50"
        >
          {revokePending ? "Révocation en cours…" : "Révoquer toutes les sessions"}
        </button>
      </form>
    </div>
    </div>
  );
}
