import type { Locale } from "@/lib/locale";
import { getDemoPreview } from "@/lib/preview-manifest";
import { sortDemosByRecency } from "@/lib/demo-order";
import type { Demo } from "@/lib/site-types";

export const DEMO_CAROUSEL_LIMIT = 4;

/** Données minimales et sérialisables pour le carrousel public. */
export interface DemoCarouselItem {
  slug: string;
  title: string;
  sector: string;
  detail: string;
  image: string;
  alt: string;
}

/**
 * Adapt les quatre démos les plus récentes à la bannière, sans exposer le reste
 * de leur contenu. Les captures desktop locales sont préférées aux visuels de
 * repli ; leur date `capturedAt` ne participe jamais au tri.
 */
export function demoCarouselItems(
  demos: ReadonlyArray<Demo>,
  locale: Locale,
): DemoCarouselItem[] {
  const ar = locale === "ar";
  const latestDemos = sortDemosByRecency(demos).slice(0, DEMO_CAROUSEL_LIMIT);
  return latestDemos.map((demo) => {
    const title = ar ? demo.title : demo.titleEn;
    const sector = ar ? demo.sectorAr : demo.sectorEn;
    const features = ar ? demo.features : demo.featuresEn;
    const description = ar ? demo.description : demo.descriptionEn;
    const preview = getDemoPreview(demo, "desktop");
    return {
      slug: demo.slug,
      title,
      sector,
      detail: features.slice(0, 3).join(" · ") || description,
      image: preview.src,
      alt: (ar ? demo.imageAltAr : demo.imageAltEn) || `${title} — ${sector}`,
    };
  });
}
