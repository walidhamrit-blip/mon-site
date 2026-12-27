"use client";

import { ArrowUpRight, ExternalLink } from "lucide-react";
import { LocalizedLink as Link } from "@/components/localized-link";
import { ModelPriceBreakdown } from "@/components/model-price-breakdown";
import { ModelPurchaseButton } from "@/components/model-purchase-button";
import { DemoOfferChoices } from "@/components/demo-offer-choices";
import { getFrontEndModuleOffer } from "@/lib/website-offer";
import { ProjectPreview } from "@/components/project-preview";
import { useSiteConfig } from "@/components/site-provider";
import {
  hasSamePrice,
  resolveDemoClassification,
  type PlanPriceBreakdown,
} from "@/lib/classification";
import { useI18n } from "@/lib/i18n";
import type { Demo } from "@/lib/site-types";

function isRealUrl(url?: string): boolean {
  return Boolean(url && url !== "#" && /^https?:\/\//i.test(url.trim()));
}

/**
 * Carte d'un modèle de site : la seule présentation des modèles sur `/demos`
 * et `/creation-sites`. Toute évolution se fait ici, pour que les deux pages
 * restent identiques.
 */
export function DemoCard({
  demo,
  commonPrice,
  priority = false,
  solo = false,
}: {
  demo: Demo;
  /** Prix déjà détaillé ailleurs sur la page ; répété seulement s'il diffère. */
  commonPrice: PlanPriceBreakdown;
  priority?: boolean;
  /** Carte unique de sa liste : image et texte côte à côte. */
  solo?: boolean;
}) {
  const config = useSiteConfig();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const live = isRealUrl(demo.previewUrl);
  const classification = resolveDemoClassification(demo, config.pricing.plans);
  const plan = classification
    ? config.pricing.plans.find((candidate) => candidate.id === classification.planId)
    : null;
  const frontEndModule = getFrontEndModuleOffer(demo.slug);

  return (
    <article
      className={`card-surface card-interactive group flex overflow-hidden ${
        solo ? "flex-col lg:col-span-2 lg:flex-row" : "flex-col"
      }`}
    >
      <Link
        href={`/demos/${demo.slug}`}
        className={`relative block shrink-0 overflow-hidden bg-[var(--secondary)] ${
          solo ? "aspect-[16/10] lg:aspect-auto lg:w-[52%]" : "aspect-[16/10]"
        }`}
      >
        <ProjectPreview demo={demo} priority={priority} />
        <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
        <span className="absolute top-2.5 start-2.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-black">
          {ar ? demo.sectorAr : demo.sectorEn}
        </span>
        {live && (
          <span className="absolute top-2.5 end-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2 py-1 text-[10px] font-black text-white shadow">
            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
            {ar ? "حي" : "LIVE"}
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col p-4">
        <h3 className="text-[16px] font-black leading-snug">
          <Link href={`/demos/${demo.slug}`} className="hover:underline">
            {ar ? demo.title : demo.titleEn}
          </Link>
        </h3>

        {/* Prix commun déjà détaillé sur la page : repris seulement s'il diffère. */}
        {classification && !hasSamePrice(classification, commonPrice) && (
          <div className="mt-2 rounded-xl bg-[var(--secondary)]/50 p-3">
            <ModelPriceBreakdown
              breakdown={classification}
              compact
            />
          </div>
        )}
        {!classification && (
          <p className="mt-2 text-sm font-bold opacity-70">
            {ar ? "السعر النهائي حسب الطلب" : "Final price on request"}
          </p>
        )}

        {/* `mt-auto` : boutons alignés sur une même ligne, que le
            titre tienne sur une ou deux lignes. */}
        <div className="mt-auto pt-3">
          {plan && (
            frontEndModule ? (
              <DemoOfferChoices
                demo={demo}
                plan={plan}
                module={frontEndModule}
              />
            ) : (
              <ModelPurchaseButton
                plan={plan}
                demo={demo}
                className="inline-flex min-h-11 w-full flex-wrap items-center justify-center gap-1.5 rounded-full border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-3 py-2 text-center text-[11.5px] font-black hover:bg-[var(--accent)]/20 transition-colors"
              />
            )
          )}

          <div className="mt-3 flex items-center gap-2 pt-3 border-t border-[var(--border)]/70">
            <Link
              href={`/demos/${demo.slug}`}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--primary)] px-3 text-xs font-bold text-[var(--primary-foreground)] hover:opacity-90 transition-opacity"
            >
              {ar ? "معاينة الموقع" : "View site"}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            {live && (
              <a
                href={demo.previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={ar ? "فتح الموقع الكامل" : "Open full site"}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-[var(--border)] px-3 text-xs font-bold hover:border-[var(--accent)] transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                {ar ? "زيارة" : "Visit"}
              </a>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
