import { LocalizedLink as Link } from "@/components/localized-link";
import { categoryHref, getDigitalCategory } from "@/lib/digital-categories";
import type { Metadata } from "next";
import { pageLocale } from "@/lib/locale-server";
import type { LocalePageProps } from "@/lib/locale";
import { localizedAbsoluteUrl, localizedPath } from "@/lib/locale";
import { notFound, permanentRedirect } from "next/navigation";
import { digitalCatalogStatus, type DigitalCatalogSourceState } from "@/lib/digital-store";
import { catalogNoticeFromSource } from "@/lib/catalog-notice";
import {
  productPageFallback,
  resolveLegacyDigitalSlugRedirect,
} from "@/lib/digital-fallback";
import {
  absoluteUrl,
  breadcrumbJsonLd,
  digitalProductJsonLd,
  pageMetadata,
  siteLocale,
} from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { PreviewCatalogNotice, StoreUnavailableProduct } from "@/components/store-status-notice";
import { DigitalProductDetails } from "./digital-product-details";
import {
  getPublicCatalogCached,
  getSiteDataCachedShared as getSiteDataCached,
} from "@/lib/catalog-cache";
import { resolveMarket } from "@/lib/market";
import { lowestPriceUsd } from "@/lib/digital-types";
import {
  productFaqs,
  productSeoDescription,
  productSeoKeywords,
  productSeoName,
  productSeoTitle,
} from "@/lib/digital-seo";

/**
 * Rendu à la demande : le catalogue vient du fournisseur et la langue vient
 * de l'URL (`?lang=en`). Le layout racine lit cette langue côté serveur, la
 * fiche ne peut donc pas être pré-générée statiquement au build.
 */
/**
 * Les achats sont ouverts UNIQUEMENT sur l'environnement de production.
 *
 * La copie publique d'aperçu est déjà en `coming_soon` (donc non vendable),
 * mais ce drapeau rend l'intention explicite côté fiche : boutons retirés et
 * renvoi WhatsApp. Le serveur reste seul juge (voir `preview-guard.ts`).
 */
function purchasesEnabledHere(state: DigitalCatalogSourceState): boolean {
  return state.source === "fazercards-live" && state.origin === null;
}

export const dynamic = "force-dynamic";

/** Même raison que la liste : aucune synchronisation pendant le rendu. */
export const maxDuration = 60;

/**
 * Fiche produit lue dans le catalogue PARTAGÉ (cache de données Next).
 *
 * `getDigitalProductBySlug` interroge le catalogue complet : le faire sur une
 * instance froide relisait Neon et reconstruisait toutes les fiches pour
 * afficher UN produit. Ici la lecture passe par le même cache que la liste —
 * un seul remplissage sert la vitrine, les rayons et les fiches.
 */
async function productFromSharedCatalog(slug: string) {
  const { products } = await getPublicCatalogCached();
  return products.find((product) => product.slug === slug) ?? null;
}

/**
 * Fiche + fraîcheur de la source, lues dans le MÊME instantané de cache.
 * Séparer les deux faisait annoncer la date du fichier versionné sur une page
 * servie depuis la synchronisation du jour.
 */
async function productView(slug: string) {
  const snapshot = await getPublicCatalogCached();
  const product = snapshot.products.find((candidate) => candidate.slug === slug) ?? null;
  return { product, source: snapshot.source };
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
} & LocalePageProps): Promise<Metadata> {
  const { slug } = await params;
  // Lectures indépendantes en parallèle (point 2) : la configuration et la
  // fiche produit (catalogue partagé) ne dépendent pas l'une de l'autre.
  const [{ config }, product] = await Promise.all([
    getSiteDataCached(),
    productFromSharedCatalog(slug),
  ]);
  // Les métadonnées suivent la langue principale du site (/admin → Réglages) :
  // une fiche produit ne doit pas s'annoncer en arabe dans la version
  // anglaise (elle est indexée sur le mot-clé de la plateforme).
  const locale = await pageLocale(config, searchParams);
  if (!product) {
    return pageMetadata(config, {
    locale,
      path: `/codes/${slug}`,
      title:
        locale === "ar" ? "منتج غير متاح" : "Product not available",
      description:
        locale === "ar"
          ? "هذا المنتج غير متاح حالياً."
          : "This product is not available right now.",
      noindex: true,
    });
  }

  return pageMetadata(config, {
    locale,
    path: `/codes/${product.slug}`,
    title: productSeoTitle(product, locale),
    // Description unique par fiche (type + région + prix de départ) : la
    // description fournisseur était identique sur toutes les URLs.
    description: productSeoDescription(product, locale),
    image: product.image ? product.image : false,
    keywords: productSeoKeywords(product),
  });
}

export default async function DigitalProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
} & LocalePageProps) {
  const { slug } = await params;
  // Lectures indépendantes en parallèle (point 2) : configuration + fiche.
  const [{ config }, { product, source }] = await Promise.all([
    getSiteDataCached(),
    productView(slug),
  ]);
  if (!product) {
    // A05 : panne déclarée (base + fournisseur down) → JAMAIS de 404, qui
    // ferait désindexer une fiche encore existante. On rend une page
    // « temporairement indisponible » (200 + noindex, voir generateMetadata).
    if (productPageFallback(digitalCatalogStatus().degraded) === "unavailable") {
      return (
        <StoreUnavailableProduct
          ar={(await pageLocale(config, searchParams)) === "ar"}
          phone={config.phone}
        />
      );
    }
    const { products: activeProducts } = await getPublicCatalogCached();
    const legacyTarget = resolveLegacyDigitalSlugRedirect(slug, activeProducts);
    if (legacyTarget) {
      const targetLocale = await pageLocale(config, searchParams);
      permanentRedirect(
        localizedPath(legacyTarget, targetLocale, siteLocale(config)),
      );
    }
    notFound();
  }

  const market = resolveMarket(config.market);
  const locale = await pageLocale(config, searchParams);
  const ar = locale === "ar";
  const canonical = localizedAbsoluteUrl(config.url, `/codes/${product.slug}`, locale, siteLocale(config));
  // Nom nettoyé (« Game Top-Up — PUBG Mobile (Auto) » → « PUBG Mobile ») :
  // c'est lui qui sert de H1, de nom de produit structuré et de texte de
  // maillage. Les qualificatifs opérationnels du fournisseur n'ont pas leur
  // place dans un titre indexé. La région est conservée quand la fiche est
  // régionale (A01) : « Free Fire (MENA) » ≠ « Free Fire (EU) ».
  const category = getDigitalCategory(product.kind);
  const catalogNotice = catalogNoticeFromSource(source);
  const localeTitle = productSeoName(product, locale);
  const faqs = productFaqs(product, locale);

  // Fiches proches : même nature ou même plateforme. Elles créent un
  // maillage interne crawlable (le client, lui, reste sur son univers).
  const { products: catalog } = await getPublicCatalogCached();
  const related = catalog
    .filter(
      (candidate) =>
        candidate.id !== product.id &&
        (candidate.platform === product.platform || candidate.kind === product.kind),
    )
    .slice(0, 4)
    .map((candidate) => ({
      slug: candidate.slug,
      title: productSeoName(candidate, locale),
      titleAr: productSeoName(candidate, "ar"),
      titleEn: productSeoName(candidate, "en"),
      platform: candidate.platform,
      image: candidate.image,
      fromUsd: lowestPriceUsd(candidate),
    }));

  // A10 : une offre par montant vendu par notre boutique, jamais un
  // AggregateOffer de variantes. Le générateur centralisé exclut les prix
  // invalides et n'ouvre pas d'offre pour une fiche en liste d'attente.
  const productSchema = digitalProductJsonLd(config, product, locale);

  // FAQ propre à la fiche, strictement identique au bloc visible.
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${canonical}#faq`,
    inLanguage: ar ? market.locale : "en",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.q,
      acceptedAnswer: { "@type": "Answer", text: faq.a },
    })),
  };

  return (
    <>
      <JsonLd
        data={[
          breadcrumbJsonLd(config, [
            { name: ar ? "الرئيسية" : "Home", path: "/" },
            {
              name: ar
                ? "الأكواد وبطاقات الهدايا"
                : "Digital codes & gift cards",
              path: "/codes",
            },
            ...(category ? [{ name: ar ? category.ar : category.en, path: categoryHref(category.kind) }] : []),
            { name: localeTitle, path: `/codes/${product.slug}` },
          ], locale),
          productSchema,
          faqSchema,
        ]}
      />
      {category && <nav aria-label={ar ? "فئة المنتج" : "Product category"} className="site-container px-4 pt-4 sm:px-6 lg:px-8"><Link href={categoryHref(category.kind)} className="text-sm underline">{ar ? category.ar : category.en}</Link></nav>}
      {catalogNotice && (
        <PreviewCatalogNotice
          ar={ar}
          generatedAt={catalogNotice.generatedAt}
          ageDays={catalogNotice.ageDays}
          stale={catalogNotice.stale}
          phone={config.phone}
        />
      )}
      <DigitalProductDetails
        product={product}
        displayName={localeTitle}
        related={related}
        purchasesEnabled={purchasesEnabledHere(source)}
      />
    </>
  );
}
