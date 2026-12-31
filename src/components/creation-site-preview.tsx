"use client";

import { ProjectPreview } from "@/components/project-preview";
import { Price } from "@/components/price";
import { useI18n } from "@/lib/i18n";
import type { Demo } from "@/lib/site-types";
import { FRONT_END_MODULE_PRICE_USD, WEBSITE_BASE_PRICE_USD } from "@/lib/website-offer";

/** A concrete, product-led hero instead of a second generic banner carousel. */
export function CreationSitePreview({ demos }: { demos: readonly Demo[] }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [primary, ...secondary] = demos;
  if (!primary) return null;

  return (
    <div className="creation-hero-visual relative mx-auto w-full max-w-xl pb-4" aria-label={ar ? "أمثلة من المواقع الجاهزة للتخصيص" : "Examples of websites ready to personalize"}>
      <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-lg)]">
        <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <span className="h-2 w-2 rounded-full bg-[var(--accent)]/60" aria-hidden="true" />
          <span className="h-2 w-2 rounded-full bg-[var(--accent)]/35" aria-hidden="true" />
          <span className="h-2 w-2 rounded-full bg-[var(--accent)]/20" aria-hidden="true" />
          <span className="ms-2 text-[11px] font-bold text-[var(--muted-foreground)]">{ar ? "معاينة موقعك" : "Your future website"}</span>
        </div>
        <div className="grid grid-cols-[1.35fr_.65fr] gap-2 p-2 sm:gap-3 sm:p-3">
          <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[var(--secondary)]">
            <ProjectPreview demo={primary} priority sizes="(max-width: 1024px) 80vw, 420px" />
          </div>
          <div className="flex min-h-0 flex-col gap-2 sm:gap-3">
            {secondary.slice(0, 2).map((demo) => (
              <div key={demo.slug} className="relative min-h-0 flex-1 overflow-hidden rounded-xl bg-[var(--secondary)]">
                <ProjectPreview demo={demo} sizes="(max-width: 1024px) 30vw, 180px" />
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3">
          <p className="text-xs font-bold">{ar ? "اختر النموذج، ثم أضف فقط ما تحتاجه." : "Pick a model, then add only what you need."}</p>
          <span className="rounded-full bg-[var(--secondary)] px-3 py-1 text-[11px] font-black text-[var(--accent)]">{ar ? "جاهز للتخصيص" : "Ready to customize"}</span>
        </div>
      </div>
      <div className="absolute bottom-0 start-4 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2 shadow-[var(--shadow-md)]">
        <span className="text-lg font-black text-[var(--accent)]"><Price usd={WEBSITE_BASE_PRICE_USD} /></span>
        <span className="text-[11px] font-bold text-[var(--muted-foreground)]">{ar ? "أو" : "or"} + <Price usd={FRONT_END_MODULE_PRICE_USD} /></span>
      </div>
    </div>
  );
}
