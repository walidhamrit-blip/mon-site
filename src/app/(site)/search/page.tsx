import type { Metadata } from "next";
import { LocalizedLink as Link } from "@/components/localized-link";
import { SearchProductCard } from "@/components/search-product-card";
import { SiteSearch } from "@/components/site-search";
import { getPublicCatalogCached, getSiteDataCachedShared } from "@/lib/catalog-cache";
import { productDisplayName } from "@/lib/digital-seo";
import { pageLocale } from "@/lib/locale-server";
import type { LocalePageProps } from "@/lib/locale";
import { matchesDigitalSearch, matchesSearch } from "@/lib/search";
import { sortByDemand } from "@/lib/digital-priority";
import type { DigitalProduct } from "@/lib/digital-types";
import { primaryNavigation } from "@/lib/site-hierarchy";
import { collectAllDemos } from "@/lib/site-types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "البحث في الموقع | Site search",
  robots: { index: false, follow: true },
};

/**
 * Nombre maximal de produits affichés. Au-delà, la page deviendrait un second
 * catalogue (coût de rendu et de transfert mesuré : ~36 nœuds DOM par carte,
 * 08/12/2026) alors que la vitrine `/codes` remplit déjà ce rôle. On affiche
 * les plus demandés, puis un lien vers la vitrine filtrée sur la recherche.
 */
const MAX_PRODUCT_RESULTS = 24;

/**
 * Recherche lue sur le serveur.
 *
 * ⚠️ Un échec de lecture du catalogue (base indisponible, cache corrompu) ne
 * doit PAS casser la page : la recherche de sections reste utile, et le
 * visiteur doit voir un message, pas une erreur 500. D'où ce `try`.
 */
async function readCatalogSafely(): Promise<{
  products: DigitalProduct[];
  degraded: boolean;
  failed: boolean;
}> {
  try {
    const snapshot = await getPublicCatalogCached();
    // Même garde que la page d'origine : un instantané dégradé n'alimente
    // JAMAIS la liste de résultats (ses fiches de repli ne sont pas de vraies
    // offres). La lecture, elle, est protégée contre une panne totale.
    const usable = snapshot && !snapshot.degraded ? snapshot.products : [];
    return { products: usable, degraded: snapshot?.degraded ?? false, failed: false };
  } catch {
    // Base ou cache illisible : on ne casse pas la page, on le DIT.
    return { products: [], degraded: false, failed: true };
  }
}

export default async function SearchPage({ searchParams }: LocalePageProps) {
  const params = await searchParams;
  const rawQuery = typeof params.q === "string" ? params.q : Array.isArray(params.q) ? params.q[0] ?? "" : "";
  const query = rawQuery.trim().slice(0, 200);

  // Ne charger le catalogue que s'il y a une recherche : une page vide ne doit
  // pas payer une lecture de catalogue.
  const [{ config, content }, catalog] = await Promise.all([
    getSiteDataCachedShared(),
    query ? readCatalogSafely() : Promise.resolve({ products: [], degraded: false, failed: false }),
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
  const demos = query
    ? collectAllDemos(content).filter((item) =>
        matchesSearch(query, [item.title, item.titleEn, item.sectorAr, item.sectorEn]),
      )
    : [];

  // Ne jamais présenter les fiches de démonstration comme de vrais résultats.
  // Ne jamais présenter une fiche de repli (`degraded`) comme un vrai
  // résultat, ni lister quoique ce soit si le catalogue n'a pas pu être lu.
  const productMatches =
    query && !catalog.degraded && !catalog.failed
      ? catalog.products.filter((product) => matchesDigitalSearch(product, query))
      : [];
  // Les plus demandés d'abord, puis un plafond : la vitrine reste le lieu du
  // parcours complet.
  const sortedProducts = sortByDemand(productMatches);
  const products = sortedProducts.slice(0, MAX_PRODUCT_RESULTS);
  const hiddenProducts = Math.max(0, sortedProducts.length - products.length);

  const totalResults = products.length + demos.length + pages.length;
  const productSearchUnavailable = catalog.degraded || catalog.failed;

  return (
    <div className="site-container px-4 py-10 sm:px-6 sm:py-16">
      <h1 className="text-3xl font-black">{ar ? "نتائج البحث" : "Search results"}</h1>
      <div className="mt-6 max-w-3xl">
        <SiteSearch initialQuery={query} />
      </div>

      {productSearchUnavailable && query ? (
        <p role="status" className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--secondary)]/40 p-4 text-sm">
          {catalog.failed
            ? ar
              ? "تعذّر تحميل كتالوج المنتجات. النتائج الأخرى أدناه، أو أعد المحاولة بعد قليل."
              : "The product catalogue could not be loaded. Other results are below, or retry in a moment."
            : ar
              ? "البحث في المنتجات غير متاح مؤقتاً. نتائج أقسام الموقع متاحة أدناه."
              : "Product search is temporarily unavailable. Site section results are still available below."}
        </p>
      ) : null}

      {!query ? (
        <p className="mt-8 text-[var(--muted-foreground)]">
          {ar ? "اكتب اسم المنتج أو الموقع أو الخدمة للبحث." : "Enter a product, website or service name to search."}
        </p>
      ) : totalResults === 0 ? (
        <div role="status" className="mt-8 rounded-2xl border border-[var(--border)] p-8 text-center">
          <h2 className="text-xl font-bold">
            {ar ? "غير موجود — لا توجد نتائج مطابقة" : "Does not exist — no matching results"}
          </h2>
          <p className="mt-2 break-words text-[var(--muted-foreground)]">
            {ar ? `لم نجد شيئاً مقابل «${query}». جرّب اسماً آخر.` : `Nothing matches “${query}”. Try another name.`}
          </p>
          <p className="mt-4">
            <Link href="/codes" className="inline-flex min-h-10 items-center rounded-full bg-[var(--accent)] px-4 text-sm font-black text-[var(--accent-foreground)]">
              {ar ? "تصفّح كل المنتجات" : "Browse all products"}
            </Link>
          </p>
        </div>
      ) : (
        <>
          <p role="status" className="mt-6 break-words text-sm text-[var(--muted-foreground)]">
            {ar ? `${totalResults} نتيجة لـ «${query}»` : `${totalResults} results for “${query}”`}
          </p>

          {/* Produits : de vraies cartes, pas des lignes de texte. */}
          {products.length > 0 ? (
            <section className="mt-8" aria-labelledby="search-products">
              <h2 id="search-products" className="text-xl font-bold">
                {ar ? "المنتجات الرقمية" : "Digital products"}
              </h2>
              <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {products.map((product, index) => (
                  <li key={product.id}>
                    <SearchProductCard product={product} locale={locale} priority={index < 2} />
                  </li>
                ))}
              </ul>
              {hiddenProducts > 0 ? (
                <p className="mt-4 text-sm">
                  <Link
                    href={`/codes?q=${encodeURIComponent(query)}`}
                    className="inline-flex min-h-10 items-center rounded-full border border-[var(--border)] px-4 font-black hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {ar
                      ? `عرض المنتجات الـ${sortedProducts.length} كلها في المتجر`
                      : `See all ${sortedProducts.length} products in the store`}
                  </Link>
                </p>
              ) : null}
            </section>
          ) : null}

          {demos.length > 0 ? (
            <section className="mt-8" aria-labelledby="search-demos">
              <h2 id="search-demos" className="text-xl font-bold">
                {ar ? "نماذج المواقع" : "Website templates"}
              </h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {demos.map((item) => (
                  <li key={item.slug}>
                    <Link
                      href={`/demos/${item.slug}`}
                      className="flex h-full min-h-14 items-center rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 font-semibold transition-colors hover:bg-[var(--secondary)]"
                    >
                      {ar ? item.title : item.titleEn}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {pages.length > 0 ? (
            <section className="mt-8" aria-labelledby="search-pages">
              <h2 id="search-pages" className="text-xl font-bold">
                {ar ? "أقسام الموقع" : "Site sections"}
              </h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {pages.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="flex h-full min-h-14 items-center rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 font-semibold transition-colors hover:bg-[var(--secondary)]"
                    >
                      {ar ? item.ar : item.en}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
