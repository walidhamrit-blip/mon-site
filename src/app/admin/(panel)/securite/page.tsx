import type { Metadata } from "next";
import QRCode from "qrcode";

import { requireAdmin } from "@/lib/auth";
import { createTotpEnrolment, totpStatus } from "@/lib/totp";

export const metadata: Metadata = { title: "Sécurité — Admin" };

export const dynamic = "force-dynamic";

/**
 * Activation de la double authentification. La clé proposée n'est enregistrée
 * nulle part : elle ne prend effet qu'une fois copiée dans les variables
 * d'environnement. La clé active n'est jamais réaffichée.
 */
export default async function AdminSecurityPage() {
  await requireAdmin();
  const status = totpStatus();
  const enrolment = status === "enabled" ? null : createTotpEnrolment();
  const qr = enrolment ? await QRCode.toDataURL(enrolment.uri, { width: 220, margin: 2 }) : null;

  return (
    <div className="max-w-2xl space-y-5">
      <header>
        <h1 className="text-[20px] font-black text-stone-900">Double authentification</h1>
        <p className="mt-1 text-[12.5px] leading-6 text-stone-600">
          Un code à 6 chiffres de votre téléphone, demandé en plus du mot de passe.
        </p>
      </header>

      {status === "enabled" && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] font-semibold text-emerald-800">
          ✅ Activée. Pour la désactiver ou changer de téléphone, supprimez la variable
          ADMIN_TOTP_SECRET dans Railway.
        </p>
      )}

      {enrolment && qr && (
        <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 text-[13px] leading-6 text-stone-700">
          {status === "misconfigured" && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-800">
              La variable ADMIN_TOTP_SECRET est invalide : toute nouvelle connexion est refusée.
              Corrigez-la avant de vous déconnecter.
            </p>
          )}
          <p>
            <strong>1.</strong> Dans Google Authenticator (ou équivalent), touchez « + » puis
            scannez ce code.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL générée à la volée */}
          <img src={qr} alt="QR code de double authentification" width={220} height={220} />
          <p>
            <strong>2.</strong> Dans Railway → votre service → Variables, créez{" "}
            <code className="rounded bg-stone-100 px-1.5 py-0.5">ADMIN_TOTP_SECRET</code> avec
            cette valeur, puis cliquez sur Deploy :
          </p>
          <code className="block select-all break-all rounded-xl bg-stone-100 px-3 py-2 font-mono text-[14px]">
            {enrolment.secret}
          </code>
          <p>
            <strong>3.</strong> Après le redémarrage, ouvrez la page de connexion et utilisez
            « Révoquer toutes les sessions », puis reconnectez-vous avec le code.
          </p>
          <p className="text-[12px] text-stone-500">
            Gardez cette clé secrète. Ne rechargez pas la page entre les étapes 1 et 2 : une
            nouvelle clé serait proposée.
          </p>
        </section>
      )}
    </div>
  );
}
