"use client";

import { useMemo, useState } from "react";
import { LocalizedLink as Link } from "@/components/localized-link";
import { useSiteConfig, useSiteContent } from "@/components/site-provider";
import { collectAllDemos } from "@/lib/site-types";
import { sortDemosByRecency } from "@/lib/demo-order";
import { demoCarouselItems } from "@/lib/demo-carousel-data";
import { useI18n } from "@/lib/i18n";
import {
  resolveDemoClassification,
  resolvePlanPriceBreakdown,
  type DemoClassification,
  type PlanPriceBreakdown,
} from "@/lib/classification";
import { ModelPriceBreakdown } from "@/components/model-price-breakdown";
import { DemoCard } from "@/components/demo-card";
import { DemoCarousel } from "@/components/demo-carousel";
import {
  ArrowUpRight,
  Search,
  X,
} from "lucide-react";

interface Entry {
  demo: ReturnType<typeof collectAllDemos>[number];
  classification: DemoClassification | null;
}

interface Group {
  tier: number;
  name: string;
  nameEn: string;
  priceUsd: number | null;
  breakdown: PlanPriceBreakdown;
  entries: Entry[];
}

/** One catalog, no design-based price categories. */
export function DemosClient() {
  const siteContent = useSiteContent();
  const demos = useMemo(
    () => sortDemosByRecency(collectAllDemos(siteContent)),
    [siteContent],
  );
  const config = useSiteConfig();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [q, setQ] = useState("");

  const entries = useMemo<Entry[]>(
    () =>
      demos.map((demo) => ({
        demo,
        classification: resolveDemoClassification(demo, config.pricing.plans),
      })),
    [demos, config.pricing.plans],
  );

  const groups = useMemo<Group[]>(() => {
    const byTier = new Map<number, Entry[]>();
    for (const entry of entries) {
      const t = entry.classification?.tier ?? 1;
      byTier.set(t, [...(byTier.get(t) ?? []), entry]);
    }
    return config.pricing.plans
      .map((plan, index) => {
        const t = index + 1;
        const breakdown = resolvePlanPriceBreakdown(plan);
        return {
          tier: t,
          name: plan.name,
          nameEn: plan.nameEn,
          priceUsd: breakdown.modelPriceUsd,
          breakdown,
          entries: byTier.get(t) ?? [],
        };
      })
      .filter((group) => group.entries.length > 0)
      .sort((a, b) => a.tier - b.tier);
  }, [entries, config.pricing.plans]);

  const query = q.trim().toLowerCase();
  const matches = (entry: Entry) =>
    !query ||
    (ar ? entry.demo.title : entry.demo.titleEn).toLowerCase().includes(query) ||
    (ar ? entry.demo.sectorAr : entry.demo.sectorEn).toLowerCase().includes(query) ||
    (ar ? entry.demo.description : entry.demo.descriptionEn)
      .toLowerCase()
      .includes(query);

  const visibleGroups = groups
    .map((group) => ({
      ...group,
      entries: group.entries.filter(
        (entry) => matches(entry),
      ),
    }))
    .filter((group) => group.entries.length > 0);

  const visibleDemos = entries.filter(matches).map(({ demo }) => demo);
  const totalVisible = visibleDemos.length;

  return (
    <div className="pt-6">
      {/* En-tête compact : un titre, une phrase, une recherche. */}
      <section className="pb-6 border-b border-[var(--border)]">
        <div className="site-container px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div>
              <h1 className="text-[32px] lg:text-[44px] font-black tracking-tight leading-none">
                {ar ? "اختر تصميم موقعك" : "Choose your website design"}
              </h1>
              <p className="mt-2.5 text-sm sm:text-base opacity-60 max-w-[58ch]">
                {ar
                  ? "أعمال حية ومواقع صمّمتها نخبة: كل النماذج بنفس السعر الأساسي مع تخصيص المحتوى المقدم عند التسليم الأول. أضف الوظائف حسب حاجتك."
                  : "Live portfolio of websites built by Nokhba: every model has the same base price, with initial personalization of your supplied content included. Add functions as needed."}
              </p>
              <p className="mt-2 inline-flex items-center gap-2 rounded-full border border-[#0B6B3A]/35 bg-[#0B6B3A]/10 px-4 py-1.5 text-xs font-bold text-[#0B6B3A] dark:text-emerald-400">
                {ar
                  ? "لغة واحدة وبدون قاعدة بيانات. وظائف الحجز والمتجر في المعاينة تحتاج إلى تفعيل وحداتها الإضافية."
                  : "One language, no database. Booking and store functions shown in previews require their additional modules."}
              </p>
            </div>

            <Link href="/pricing#website-guide" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4">{ar ? "ساعدني في اختيار الوظائف وتقدير الميزانية" : "Help me choose functions & estimate my budget"}<ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" /></Link>

            <div className="relative w-full lg:w-[280px] shrink-0">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 opacity-40" aria-hidden="true" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label={ar ? "بحث عن موقع" : "Search a site"}
                placeholder={ar ? "ابحث عن موقع أو قطاع…" : "Search a site or sector…"}
                className="h-11 w-full ps-9 pe-9 rounded-full border border-[var(--border)] bg-[var(--card)] text-sm outline-none focus:border-[var(--accent)]"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  aria-label={ar ? "مسح البحث" : "Clear search"}
                  className="absolute end-1 top-1/2 -translate-y-1/2 grid h-9 w-9 place-items-center rounded-full opacity-60 hover:opacity-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <p className="mt-5 text-xs text-[var(--muted-foreground)]">{ar ? `عدد النماذج: ${totalVisible}` : `${totalVisible} ${totalVisible === 1 ? "model" : "models"}`}</p>
        </div>
      </section>

      <div className="site-container px-4 sm:px-6 lg:px-8 pb-16">
        {visibleDemos.length > 1 && (
          <div className="pt-8">
            <DemoCarousel items={demoCarouselItems(visibleDemos, locale)} locale={locale} />
          </div>
        )}

        {/* Une section par catégorie tarifaire, avec les démos triées dans chaque groupe. */}
        {visibleGroups.map((group, index) => (
          <section
            key={group.tier}
            aria-labelledby={`tier-${group.tier}`}
            className={index === 0 ? "pt-8" : "pt-10"}
          >
            <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-[var(--border)] pb-4">
              <h2
                id={`tier-${group.tier}`}
                className="text-xl sm:text-[26px] font-black tracking-tight leading-tight"
              >
                {ar ? group.name : group.nameEn}
              </h2>

              <div className="w-full rounded-xl border border-[var(--border)]/70 bg-[var(--card)]/70 p-3 sm:w-auto sm:min-w-[260px]">
                <ModelPriceBreakdown
                  breakdown={group.breakdown}
                  compact
                />
                <p className="mt-1 text-[10px] text-[var(--muted-foreground)]">
                  {ar ? "الأسعار بالدولار — يحوّلها المتصفح إلى عملتك" : "Prices in USD — your browser converts them"}
                </p>
                {/* Remise du coupon : calculée sur le total affiché ci-dessus,
                    avec la même fonction que le serveur de paiement. */}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
              {group.entries.map(({ demo }, entryIndex) => (
                // Une catégorie peut ne contenir qu'un seul site : la carte
                // passe alors en format large pour remplir la ligne.
                <DemoCard
                  key={demo.slug}
                  demo={demo}
                  commonPrice={group.breakdown}
                  priority={index === 0 && entryIndex === 0}
                  solo={group.entries.length === 1}
                />
              ))}
            </div>
          </section>
        ))}

        {visibleGroups.length === 0 && (
          <div className="py-16 text-center opacity-60">
            {ar ? "لا توجد نتائج — جرّب كلمة أخرى" : "No results — try another search"}
          </div>
        )}
      </div>
    </div>
  );
}
