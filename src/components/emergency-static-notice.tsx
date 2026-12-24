import { LifeBuoy } from "lucide-react";

/**
 * Bandeau du mode statique de secours (affichage public uniquement).
 *
 * Rendu seulement quand `NOKHBA_EMERGENCY_STATIC_MODE=1` est activé côté
 * serveur : le visiteur sait que la boutique fonctionne en mode dégradé
 * manuel — catalogue issu d'une copie locale datée, commandes transmises
 * par WhatsApp sans enregistrement automatique, confirmation, paiement
 * et livraison des codes assurés manuellement par le propriétaire.
 */
export function EmergencyStaticNotice({
  ar,
  generatedAt,
}: {
  ar: boolean;
  /** Date ISO de régénération du snapshot, si connue. */
  generatedAt?: string | null;
}) {
  const date = generatedAt ? new Date(generatedAt) : null;
  const dateLabel =
    date && !Number.isNaN(date.getTime())
      ? date.toLocaleDateString(ar ? "ar" : "en", {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : null;
  return (
    <div
      role="status"
      data-testid="emergency-static-notice"
      className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[13px] leading-6 text-[var(--foreground)]"
    >
      <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <p>
        <strong>
          {ar ? "وضع الطوارئ — طلب يدوي عبر واتساب. " : "Emergency mode — manual orders via WhatsApp. "}
        </strong>
        {ar
          ? "هذه الكتالوجات معروضة من نسخة محلية"
          : "This catalogue is displayed from a local copy"}
        {dateLabel ? (
          <>
            {ar ? " محدثة في " : " last updated on "}
            <span dir={ar ? undefined : "ltr"}>{dateLabel}</span>
          </>
        ) : null}
        {ar
          ? ". لا يُسجَّل أي طلب تلقائياً ولا يُؤكَّد تلقائياً: التوفر وطريقة الدفع اليدوي وتسليم الرمز يُؤكَّد يدوياً من قِبل المالك عبر واتساب."
          : ". No order is registered or confirmed automatically: availability, the manual payment method and code delivery are confirmed manually by the owner over WhatsApp."}
      </p>
    </div>
  );
}
