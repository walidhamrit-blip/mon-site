"use client";

import { ArrowUpRight } from "lucide-react";
import { DemoCard } from "@/components/demo-card";
import { DemoCarousel } from "@/components/demo-carousel";
import { LocalizedLink as Link } from "@/components/localized-link";
import { SectionHeading } from "@/components/section-heading";
import { useSectionHeading, useSiteConfig, useSiteContent } from "@/components/site-provider";
import { resolvePlanPriceBreakdown } from "@/lib/classification";
import { useI18n } from "@/lib/i18n";
import { collectAllDemos } from "@/lib/site-types";
import { sortDemosByRecency } from "@/lib/demo-order";
import { demoCarouselItems } from "@/lib/demo-carousel-data";

/** Extrait du catalogue : la liste complète et la recherche sont sur `/demos`. */
const GALLERY_LIMIT = 6;

/**
 * Modèles de `/creation-sites` : mêmes cartes, même ordre et même grille que
 * `/demos`. Le prix commun est détaillé dans la section tarifs de la page.
 */
export function DemosGallery() {
  const { locale, t } = useI18n();
  const demos = sortDemosByRecency(collectAllDemos(useSiteContent())).slice(0, GALLERY_LIMIT);
  const { pricing } = useSiteConfig();
  const heading = useSectionHeading("demos");
  const plan = pricing.plans[0];
  if (demos.length === 0 || !plan) return null;
  const commonPrice = resolvePlanPriceBreakdown(plan);

  return (
    <section id="demos" className="section">
      <div className="site-container px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow={locale === "ar" ? "المعارض والأعمال الحية" : "LIVE SHOWCASES & REAL WORK"}
          title={heading.title}
          lead={heading.subtitle}
          aside={
            <Link
              href="/demos"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-foreground)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              {t.demos.all} <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        />
        {demos.length > 1 && (
          <div className="mt-6">
            <DemoCarousel items={demoCarouselItems(demos, locale)} locale={locale} />
          </div>
        )}
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
          {demos.map((demo) => (
            <DemoCard
              key={demo.slug}
              demo={demo}
              commonPrice={commonPrice}
              solo={demos.length === 1}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
