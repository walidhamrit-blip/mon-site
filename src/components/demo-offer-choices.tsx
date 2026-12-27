"use client";

import { useI18n } from "@/lib/i18n";
import type { ClassificationPlan } from "@/lib/classification";
import type { Demo } from "@/lib/site-types";
import type { FrontEndModuleOffer } from "@/lib/website-offer";
import { ModelPurchaseButton } from "@/components/model-purchase-button";
import { Price } from "@/components/price";

const buttonClass =
  "inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full px-3 py-2 text-center text-xs font-black transition-colors cursor-pointer";

/**
 * Deux choix explicites pour les modèles éligibles :
 * front-end de base, ou front-end + module supplémentaire.
 * Le bouton de paiement recalcule le total avec le module côté serveur.
 */
export function DemoOfferChoices({
  demo,
  plan,
  module,
  className = "",
}: {
  demo: Demo;
  plan: ClassificationPlan;
  module: FrontEndModuleOffer;
  className?: string;
}) {
  const { locale } = useI18n();
  const ar = locale === "ar";

  return (
    <div
      data-demo-offer-choices={module.id}
      className={`rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent)]/5 p-4 ${className}`}
    >
      <p className="text-xs font-bold leading-6">
        {ar
          ? "اختر بين الموقع الأمامي الأساسي أو الموقع مع الوحدات الأمامية الإضافية."
          : "Choose the basic front-end site or the site with additional front-end modules."}
      </p>
      <p className="mt-1 text-xs leading-6 text-[var(--muted-foreground)]">
        {ar ? module.nameAr : module.nameEn} · +
        <Price usd={module.priceUsd} />
      </p>
      <p className="mt-1 text-xs leading-6 text-[var(--muted-foreground)]">
        {ar ? module.descriptionAr : module.descriptionEn}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div data-offer-choice="base">
          <ModelPurchaseButton
            plan={plan}
            demo={demo}
            className={`${buttonClass} border border-[var(--accent)]/50 bg-[var(--accent)]/10 hover:bg-[var(--accent)]/20`}
          />
        </div>
        <div data-offer-choice="module">
          <ModelPurchaseButton
            plan={plan}
            demo={demo}
            frontEndModule={module}
            className={`${buttonClass} bg-[var(--accent)] text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)]`}
          />
        </div>
      </div>
      <p className="mt-3 text-[11px] leading-5 text-[var(--muted-foreground)]">
        {ar
          ? "الوحدات الأخرى مثل الحجز والمتجر والدفع الإلكتروني تبقى بعرض سعر."
          : "Other modules such as booking, store and online payment remain on quote."}
      </p>
    </div>
  );
}
