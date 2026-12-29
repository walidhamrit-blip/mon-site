import type { Metadata } from "next";
import { LocalizedLink as Link } from "@/components/localized-link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { DigitalCategoryCatalog } from "@/components/digital-category-catalog";
import { JsonLd } from "@/components/json-ld";
import { StoreUnavailableNotice } from "@/components/store-status-notice";
import { EmergencyStaticNotice } from "@/components/emergency-static-notice";
import { getEmergencyCatalogGeneratedAt } from "@/lib/emergency-catalog";
import { isEmergencyStaticMode } from "@/lib/emergency-static-core";
import { TelegramShopPanel } from "@/components/telegram-shop-cta";
import { categoryHref, getDigitalCategory, parseCategoryPage } from "@/lib/digital-categories";
import { productSeoName } from "@/lib/digital-seo";
import { digitalCatalogStatus } from "@/lib/digital-store";
import { sortByDemand } from "@/lib/digital-priority";
import { parseCatalogFilters, validPlatformsFromProducts, validRegionsFromProducts } from "@/lib/catalog-filters";
import { breadcrumbJsonLd, faqJsonLd, pageMetadata, siteLocale } from "@/lib/seo";
import { localizedAbsoluteUrl, localeFromSearchParams, type LocalePageProps, type RouteSearchParams } from "@/lib/locale";
import {
  getPublicCatalogCached,
  getSiteDataCachedShared as getSiteDataCached,
} from "@/lib/catalog-cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Props = {
  params: Promise<{ kind: string }>;
  searchParams: LocalePageProps["searchParams"];
};

// Metadata and HTML use the same catalogue snapshot during a request.
const loadCategory = cache(async (kind: string, params: RouteSearchParams) => {
  const category = getDigitalCategory(kind);
  const page = parseCategoryPage(params.page);
  if (!category || page === null) notFound();
  // Old numbered pages now lead to the complete illustrated category.
  // Keep language, search and other facets, but never split the grid again.
  if (params.page !== undefined) {
    const remaining = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (key === "page" || value == null) continue;
      for (const item of Array.isArray(value) ? value : [value]) remaining.append(key, item);
    }
    const search = remaining.toString();
    permanentRedirect(`${categoryHref(category.kind)}${search ? `?${search}` : ""}`);
  }
  const [{ config }, snapshot] = await Promise.all([
    getSiteDataCached(),
    getPublicCatalogCached(),
  ]);
  const degraded = snapshot.degraded || digitalCatalogStatus().degraded;
  const products = degraded ? [] : sortByDemand(snapshot.products);
  const categoryProducts = products.filter((product) => product.kind === category.kind);
  const initialFilters = {
    ...parseCatalogFilters(params, {
      platforms: validPlatformsFromProducts(products),
      regions: validRegionsFromProducts(products),
    }),
    kind: category.kind,
  };
  const locale = localeFromSearchParams(params, siteLocale(config));
  const ar = locale === "ar";
  const name = ar ? category.ar : category.en;
  const seoTitle = ar ? category.seoTitleAr : category.seoTitleEn;
  const description = ar ? category.descriptionAr : category.descriptionEn;
  return { category, config, degraded, products, categoryProducts, initialFilters, ar, locale, name, seoTitle, description };
});

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { kind } = await params;
  const query = await searchParams;
  const { category, config, degraded, categoryProducts, locale, seoTitle, description } =
    await loadCategory(kind, query);
  return pageMetadata(config, {
    locale,
    path: categoryHref(category.kind),
    title: seoTitle,
    description,
    // Un rayon sans aucun produit reste ouvert (il guide le visiteur vers la
    // recherche et le reste du catalogue) mais ne doit pas être indexé : c'est
    // une page morte pour Google (« 0 produit »), ni sitemap ni contenu.
    // Le jour où des fiches y reviennent, l'indexation reprend d'elle-même.
    noindex: degraded || categoryProducts.length === 0,
  });
}

export default async function DigitalCategoryPage({ params, searchParams }: Props) {
  const { kind } = await params;
  const query = await searchParams;
  const { category, config, degraded, products, categoryProducts, initialFilters, ar, locale, name, description } = await loadCategory(kind, query);
  const path = categoryHref(category.kind);
  const telegramBot = process.env.TELEGRAM_BOT_USERNAME;
  const faqs = category.faqs;
  const guideHeading = ar ? category.guideHeadingAr : category.guideHeadingEn;
  const guideParagraphs = ar ? category.guideParagraphsAr : category.guideParagraphsEn;
  const checklistTitle = ar ? category.checklistTitleAr : category.checklistTitleEn;
  const checklist = ar ? category.checklistAr : category.checklistEn;

  const schemas: Record<string, unknown>[] = [
    breadcrumbJsonLd(config, [
      { name: ar ? "الرئيسية" : "Home", path: "/" },
      { name: ar ? "الأكواد" : "Digital codes", path: "/codes" },
      { name, path },
    ], locale),
    {
      "@context": "https://schema.org", "@type": "CollectionPage",
      "@id": `${localizedAbsoluteUrl(config.url, path, locale, siteLocale(config))}#collection`, url: localizedAbsoluteUrl(config.url, path, locale, siteLocale(config)),
      name, description, inLanguage: ar ? "ar" : "en",
      ...(!degraded && categoryProducts.length > 0 ? { mainEntity: {
        "@type": "ItemList", numberOfItems: categoryProducts.length,
        itemListElement: categoryProducts.map((product, index) => ({
          "@type": "ListItem", position: index + 1,
          name: productSeoName(product, ar ? "ar" : "en"),
          url: localizedAbsoluteUrl(config.url, `/codes/${product.slug}`, locale, siteLocale(config)),
        })),
      } } : {}),
    },
  ];
  if (faqs.length > 0) {
    schemas.push(faqJsonLd(faqs, config.market, locale));
  }

  return (
    <>
      <JsonLd data={schemas} />
      <section className="site-container px-4 pb-5 pt-6 sm:px-6 lg:px-8" aria-labelledby="category-title">
        <Link href="/codes" className="inline-flex min-h-11 items-center text-sm text-[var(--muted-foreground)] underline">{ar ? "كل الأكواد" : "All digital codes"}</Link>
        <h1 id="category-title" className="mt-1 text-3xl font-black">{name}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted-foreground)]">{description}</p>
      </section>
      {isEmergencyStaticMode() && !degraded && (
        <div className="site-container px-4 pb-4 sm:px-6 lg:px-8">
          <EmergencyStaticNotice ar={ar} generatedAt={getEmergencyCatalogGeneratedAt()} />
        </div>
      )}
      {degraded ? <StoreUnavailableNotice ar={ar} phone={config.phone} /> : (
        <DigitalCategoryCatalog products={products} initialFilters={initialFilters} />
      )}
      {!isEmergencyStaticMode() && (
        <TelegramShopPanel bot={telegramBot} ar={ar} kind={category.kind} source="category-panel" />
      )}
      <section className="site-container border-t border-[var(--border)] px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
          <div>
            <h2 className="text-2xl font-black">{guideHeading}</h2>
            <div className="mt-4 space-y-4 leading-7 text-[var(--muted-foreground)]">
              {guideParagraphs.map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              ))}
            </div>
          </div>
          <aside className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6">
            <h3 className="text-lg font-bold">{checklistTitle}</h3>
            <ul className="mt-4 space-y-3 text-sm leading-6 text-[var(--muted-foreground)]">
              {checklist.map((item, idx) => (
                <li key={idx} className="flex gap-2.5">
                  <span aria-hidden="true" className="font-black text-[var(--accent)]">✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </aside>
        </div>
        {faqs.length > 0 && (
          <div className="mt-10">
            <h2 className="text-xl font-black">
              {ar ? `أسئلة شائعة حول ${name}` : `Frequently asked questions about ${name.toLowerCase()}`}
            </h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-3">
              {faqs.map((item, idx) => (
                <div key={idx} className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
                  <dt className="font-bold leading-snug">{ar ? item.qAr : item.qEn}</dt>
                  <dd className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">{ar ? item.aAr : item.aEn}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </section>
    </>
  );
}
