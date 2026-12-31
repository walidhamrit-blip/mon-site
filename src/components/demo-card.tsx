"use client";

import { ArrowUpRight, ExternalLink, Eye, Heart } from "lucide-react";
import { LocalizedLink as Link } from "@/components/localized-link";
import { ModelPurchaseButton } from "@/components/model-purchase-button";
import { Price } from "@/components/price";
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
 * et `/creation-sites`. Le détail d'achat reste replié dans les cartes pour
 * garder une grille courte et lisible.
 */
export function DemoCard({
  demo,
  commonPrice,
  priority = false,
  solo = false,
  onQuickPreview,
  favorite,
}: {
  demo: Demo;
  /** Prix déjà détaillé ailleurs sur la page ; signalé seulement s'il diffère. */
  commonPrice: PlanPriceBreakdown;
  priority?: boolean;
  /** Carte unique de sa liste : image et texte côte à côte. */
  solo?: boolean;
  /**
   * Aperçu rapide sur place (page /demos refondue) : quand il est fourni,
   * l'image et le bouton principal ouvrent l'aperçu sans quitter la page ;
   * le titre reste le lien vers la fiche détaillée. Absent sur
   * /creation-sites : comportement inchangé.
   */
  onQuickPreview?: () => void;
  /** Bouton favori optionnel (page /demos uniquement). */
  favorite?: { active: boolean; onToggle: () => void };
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
  const title = ar ? demo.title : demo.titleEn;
  const media = (
    <>
      <ProjectPreview demo={demo} priority={priority} />
      <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
      <span className="absolute top-2.5 start-2.5 inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-black">
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: demo.color || "var(--accent)" }}
          aria-hidden="true"
        />
        {ar ? demo.sectorAr : demo.sectorEn}
      </span>
      {live && (
        <span className="absolute top-2.5 end-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2 py-1 text-[10px] font-black text-white shadow">
          <span className="h-1.5 w-1.5 rounded-full bg-white" />
          {ar ? "حي" : "LIVE"}
        </span>
      )}
      {onQuickPreview && (
        <span
          className="pointer-events-none absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-within:opacity-100"
          aria-hidden="true"
        >
          <span className="inline-flex min-h-11 translate-y-3 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-foreground)] transition-transform duration-300 group-hover:translate-y-0 group-focus-within:translate-y-0">
            <Eye className="h-4 w-4" aria-hidden="true" />
            {ar ? "معاينة حية" : "Live preview"}
          </span>
        </span>
      )}
    </>
  );

  return (
    <article
      className={`card-surface card-interactive group flex overflow-hidden rounded-2xl ${
        solo ? "flex-col lg:col-span-2 lg:flex-row" : "flex-col"
      }`}
    >
      <div
        className={`relative shrink-0 overflow-hidden bg-[var(--secondary)] ${
          solo ? "aspect-[16/10] lg:aspect-auto lg:w-[52%]" : "aspect-[16/9]"
        }`}
      >
        {onQuickPreview ? (
          <button
            type="button"
            onClick={onQuickPreview}
            aria-label={`${ar ? "معاينة حية" : "Live preview"}: ${title}`}
            className="relative block h-full w-full cursor-pointer text-start"
          >
            {media}
          </button>
        ) : (
          <Link
            href={`/demos/${demo.slug}`}
            className="relative block h-full w-full"
          >
            {media}
          </Link>
        )}
        {favorite && (
          <button
            type="button"
            onClick={favorite.onToggle}
            aria-pressed={favorite.active}
            aria-label={
              favorite.active
                ? ar
                  ? "أزل من المفضلة"
                  : "Remove from favourites"
                : ar
                  ? "أضف إلى المفضلة"
                  : "Add to favourites"
            }
            title={
              favorite.active
                ? ar
                  ? "أزل من المفضلة"
                  : "Remove from favourites"
                : ar
                  ? "أضف إلى المفضلة"
                  : "Add to favourites"
            }
            className={`absolute bottom-2.5 end-2.5 z-10 grid h-11 w-11 cursor-pointer place-items-center rounded-full border shadow-sm transition-transform hover:scale-105 ${
              favorite.active
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                : "border-[var(--border)] bg-white/90 text-black"
            }`}
          >
            <Heart
              className="h-5 w-5"
              fill={favorite.active ? "currentColor" : "none"}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[15px] font-black leading-snug">
            <Link href={`/demos/${demo.slug}`} className="hover:underline">
              {ar ? demo.title : demo.titleEn}
            </Link>
          </h3>
          {classification?.totalPriceUsd != null && (
            <span className="shrink-0 text-xs font-black text-[var(--accent)]">
              <Price usd={classification.totalPriceUsd} />
            </span>
          )}
        </div>

        {/* Ne rappeler un écart de prix que s'il existe réellement. */}
        {classification && !hasSamePrice(classification, commonPrice) && (
          <p className="mt-1 text-[11px] leading-5 text-[var(--muted-foreground)]">
            {ar ? "التخصيص يؤكد قبل الدفع" : "Personalization confirmed before checkout"}
          </p>
        )}
        {!classification && (
          <p className="mt-1 text-xs font-bold text-[var(--muted-foreground)]">
            {ar ? "السعر النهائي حسب الطلب" : "Final price on request"}
          </p>
        )}
        <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-[var(--muted-foreground)]">
          {ar ? demo.description : demo.descriptionEn}
        </p>

        <div className="mt-auto pt-3">
          {plan && (
            frontEndModule ? (
              <DemoOfferChoices
                demo={demo}
                plan={plan}
                module={frontEndModule}
                compact
              />
            ) : (
              <ModelPurchaseButton
                plan={plan}
                demo={demo}
                compact
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-3 py-2 text-center text-[11px] font-black hover:bg-[var(--accent)]/20 transition-colors"
              />
            )
          )}

          <div className="mt-2 flex items-center gap-2 border-t border-[var(--border)]/70 pt-2">
            {onQuickPreview ? (
              <button
                type="button"
                onClick={onQuickPreview}
                className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--primary)] px-3 text-xs font-bold text-[var(--primary-foreground)] hover:opacity-90 transition-opacity"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                {ar ? "معاينة حية" : "Live preview"}
              </button>
            ) : (
              <Link
                href={`/demos/${demo.slug}`}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--primary)] px-3 text-xs font-bold text-[var(--primary-foreground)] hover:opacity-90 transition-opacity"
              >
                {ar ? "معاينة الموقع" : "View site"}
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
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
