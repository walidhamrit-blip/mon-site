import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { isAdminAuthenticated } from "@/lib/auth";
import { totpStatus } from "@/lib/totp";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

// Défense en profondeur : robots.txt bloque déjà /admin, mais la page de
// connexion déclare aussi explicitement son noindex (elle héritait sinon
// des métadonnées publiques du layout racine).
export const metadata = {
  title: "Connexion — Administration",
  robots: { index: false, follow: false },
};

/**
 * Avertissement affiché UNIQUEMENT après une déconnexion dont la révocation
 * côté serveur n'a pas pu être persistée (panne d'écriture en base).
 * Message volontairement générique : aucun détail technique, aucune
 * information sur la base ou le jeton. Il distingue la déconnexion locale
 * (réussie, ce navigateur) de la révocation serveur (non confirmée).
 */
const REVOCATION_FAILED_ALERT =
  "Déconnexion effectuée dans ce navigateur, mais la révocation de la session précédente n'a pas pu être confirmée. Si vous avez partagé ou exposé cette session, révoquez toutes les sessions depuis le panneau d'administration, puis reconnectez-vous.";

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ logout?: string }>;
}) {
  if (await isAdminAuthenticated()) {
    redirect("/admin");
  }
  const { logout } = await searchParams;
  const revocationFailed = logout === "revocation_failed";

  return (
    <div
      style={{ colorScheme: "light" }}
      className="min-h-screen bg-[#F6F5F1] text-stone-900 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md">
        <div className="rounded-3xl border border-stone-200/90 bg-white p-8 shadow-[0_12px_40px_rgba(28,25,23,0.06)]">
          <div className="text-center mb-7">
            <div className="mx-auto mb-4 h-12 w-12 rounded-2xl bg-[#C6A664]/15 border border-[#C6A664]/35 text-[#8A6D2F] grid place-items-center text-xl font-black">
              ن
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-stone-100 text-stone-600 text-xs font-medium mb-3">
              <ShieldCheck className="h-3.5 w-3.5 text-[#9A7B38]" aria-hidden="true" />
              Administration sécurisée
            </div>
            <h1 className="text-2xl font-black tracking-tight text-stone-900">
              Espace Nokhba
            </h1>
            <p className="mt-1.5 text-sm text-stone-500">
              Gérez vos sections, sites, applications, tarifs et demandes clients.
            </p>
          </div>

          {revocationFailed && (
            <div
              role="alert"
              className="mb-5 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs leading-5 font-medium text-amber-900"
            >
              {REVOCATION_FAILED_ALERT}
            </div>
          )}

          <LoginForm totpRequired={totpStatus() === "enabled"} />
        </div>

        <p className="mt-5 text-center text-xs text-stone-500">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 hover:text-stone-900 font-medium transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Retour au site public
          </Link>
        </p>
      </div>
    </div>
  );
}
