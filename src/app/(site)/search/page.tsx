import type { Metadata } from "next";
import { LocalizedLink as Link } from "@/components/localized-link";
import { SiteSearch } from "@/components/site-search";
import { getPublicCatalogCached, getSiteDataCachedShared } from "@/lib/catalog-cache";
import { productDisplayName } from "@/lib/digital-seo";
import { pageLocale } from "@/lib/locale-server";
import type { LocalePageProps } from "@/lib/locale";
import { matchesDigitalSearch, matchesSearch } from "@/lib/search";
import { primaryNavigation } from "@/lib/site-hierarchy";
import { collectAllDemos } from "@/lib/site-types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "البحث في الموقع | Site search",
  robots: { index: false, follow: true },
};

export default async function SearchPage({ searchParams }: LocalePageProps) {
  const params = await searchParams;
  const query = (typeof params.q === "string" ? params.q : "").trim().slice(0, 200);
  // Do not load the digital catalogue for an empty search.
  const [{ config, content }, snapshot] = await Promise.all([
    getSiteDataCachedShared(),
    query ? getPublicCatalogCached() : Promise.resolve(null),
  ]);
  const locale = await pageLocale(config, searchParams);
  const ar = locale === "ar";
  const sections = [
    ...primaryNavigation,
    ...primaryNavigation.flatMap((item) => item.children ?? []),
    { href: "/services", ar: "الخدمات", en: "Services" },
    { href: "/pricing", ar: "الأسعار", en: "Pricing" },
    { href: "/demos", ar: "نماذج المواقع", en: "Website templates" },
    { href: "/blog", ar: "المدونة", en: "Blog" },
    { href: "/codes/commande", ar: "تتبع الطلب", en: "Track order" },
  ];
  const pages = query ? sections.filter((item) => matchesSearch(query, [item.ar, item.en])) : [];
  const demos = query ? collectAllDemos(content).filter((item) => matchesSearch(query, [item.title, item.titleEn, item.sectorAr, item.sectorEn])) : [];
  // Never advertise demonstration fallback products as real search results.
  const products = snapshot && !snapshot.degraded
    ? snapshot.products.filter((product) => matchesDigitalSearch(product, query))
    : [];
  const groups = [
    { title: ar ? "المنتجات الرقمية" : "Digital products", items: products.map((item) => ({ href: `/codes/${item.slug}`, title: productDisplayName(item, locale) })) },
    { title: ar ? "نماذج المواقع" : "Website templates", items: demos.map((item) => ({ href: `/demos/${item.slug}`, title: ar ? item.title : item.titleEn })) },
    { title: ar ? "أقسام الموقع" : "Site sections", items: pages.map((item) => ({ href: item.href, title: ar ? item.ar : item.en })) },
  ];
  const count = groups.reduce((total, group) => total + group.items.length, 0);

  return (
    <div className="site-container px-4 py-10 sm:px-6 sm:py-16">
      <h1 className="text-3xl font-black">{ar ? "نتائج البحث" : "Search results"}</h1>
      <div className="mt-6 max-w-3xl"><SiteSearch initialQuery={query} /></div>
      {snapshot?.degraded ? (
        <p role="status" className="mt-6 rounded-2xl border border-[var(--border)] p-4 text-sm">
          {ar ? "البحث في المنتجات غير متاح مؤقتاً. نتائج أقسام الموقع متاحة أدناه." : "Product search is temporarily unavailable. Site section results are still available below."}
        </p>
      ) : null}
      {!query ? (
        <p className="mt-8 text-[var(--muted-foreground)]">{ar ? "اكتب اسم المنتج أو الموقع أو الخدمة للبحث." : "Enter a product, website or service name to search."}</p>
      ) : count === 0 ? (
        <div role="status" className="mt-8 rounded-2xl border border-[var(--border)] p-8 text-center">
          <h2 className="text-xl font-bold">{snapshot?.degraded ? (ar ? "لا يوجد قسم مطابق" : "No matching site section") : (ar ? "غير موجود — لا توجد نتائج مطابقة" : "Does not exist — no matching results")}</h2>
          <p className="mt-2 break-words text-[var(--muted-foreground)]">{ar ? `لا توجد نتائج مطابقة لـ «${query}». جرّب اسماً آخر.` : `No results match “${query}”. Try another name.`}</p>
        </div>
      ) : (
        <>
          <p role="status" className="mt-6 break-words text-sm text-[var(--muted-foreground)]">{ar ? `${count} نتيجة لـ «${query}»` : `${count} results for “${query}”`}</p>
          {groups.filter((group) => group.items.length > 0).map((group) => (
            <section key={group.title} className="mt-8">
              <h2 className="text-xl font-bold">{group.title}</h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} className="flex min-h-14 h-full items-center rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 font-semibold transition-colors hover:bg-[var(--secondary)]">{item.title}</Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
