import { categorySitemapPaths } from "@/lib/digital-categories";
import type { MetadataRoute } from "next";
import { getAllKnownDemos } from "@/lib/store";
import { getPublicCatalogCached, getSiteDataCachedShared as getSiteDataCached } from "@/lib/catalog-cache";
import { blogArticles } from "@/lib/blog-articles";
import { getDemoCapturedAt, getDemoPreviewImages } from "@/lib/preview-manifest";
import { digitalCatalogStatus } from "@/lib/digital-store";
import { comparisonIds } from "@/lib/comparisons";
import { lowestPriceUsd } from "@/lib/digital-types";
import { languageAlternates, type Locale } from "@/lib/locale";
import { siteLocale } from "@/lib/seo";

/**
 * Le sitemap est rendu **à chaque requête**, jamais pré-généré au build.
 *
 * `revalidate = 60` ne suffisait pas : le rendu initial a lieu pendant le
 * build, où `getLiveCatalog()` renvoie volontairement `null` (un build ne doit
 * pas dépendre du fournisseur). Le fichier partait donc en production avec les
 * 10 fiches « seed » ; la revalidation ISR le laissait ensuite en place tant
 * qu'aucun rendu périmé n'était demandé, et les ~390 fiches réellement en
 * vente n'étaient jamais soumises à Google. Constat de production du
 * 29/10/2026 : 62 URLs au sitemap pour 399 produits affichés sur /codes.
 *
 * Le rendu par requête aligne le sitemap sur ce que la boutique sert
 * vraiment. Le coût est négligeable : un fichier de quelques dizaines de Ko,
 * lu par les moteurs quelques fois par jour.
 */
export const dynamic = "force-dynamic";

/**
 * Échappe les entités XML dans une URL d'image de sitemap (`<image:loc>`).
 * Next.js concatène `item.images` tel quel sans échapper `&` : une seule query
 * string externe (`?w=1200&q=80`) provoque une erreur XML dans Search Console.
 */
export function xmlSafeImageUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  return trimmed
    .replace(/&(?!amp;|lt;|gt;|quot;|apos;)/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Sitemap — uniquement des URLs canoniques et des dates RÉELLES.
 *
 * Constat de l'audit : toutes les entrées portaient `lastModified = now`
 * (date du build ou du démarrage du serveur). Google ignore une date qui
 * change à chaque crawl ; pire, cela lui apprend à ne plus faire confiance
 * au sitemap. On ne déclare donc une date que lorsqu'elle est vérifiable
 * (date de mise à jour d'un article, date de capture d'une réalisation) et
 * on omet le champ pour les pages institutionnelles.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { config, content } = await getSiteDataCached();
  const base = config.url.replace(/\/+$/, "");
  const defaultLocale = siteLocale(config);

  const mainRoutes: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/creation-sites`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/codes`, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/demos`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/services`, changeFrequency: "weekly", priority: 0.85 },
    { url: `${base}/audit`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/pricing`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/sectors`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/blog`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/compare`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/products`, changeFrequency: "weekly", priority: 0.75 },
    { url: `${base}/apps`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/abonnements`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/contact`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/badge`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/avis`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/remboursement`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/conditions`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/mentions-legales`, changeFrequency: "yearly", priority: 0.3 },
  ];

  const { sectorIds } = await import("@/lib/sectors");
  const sectorRoutes: MetadataRoute.Sitemap = sectorIds.map((id) => ({
    url: `${base}/sectors/${id}`,
    changeFrequency: "weekly",
    priority: 0.75,
  }));

  const serviceRoutes: MetadataRoute.Sitemap = config.standaloneServices.map((service) => ({
    url: `${base}/services/${service.id}`,
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  const articleRoutes: MetadataRoute.Sitemap = blogArticles.map((article) => ({
    url: `${base}/blog/${article.slug}`,
    lastModified: new Date(article.updatedAt),
    changeFrequency: "monthly",
    priority: 0.75,
  }));

  // Pages comparatives automatiques (/compare/[slug]) — une entrée par
  // comparaison déclarée dans src/lib/comparisons.ts.
  const comparisonRoutes: MetadataRoute.Sitemap = comparisonIds.map((id) => ({
    url: `${base}/compare/${id}`,
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  // Images : captures locales Playwright (desktop + mobile) quand elles
  // existent — stables, rapides et servies par notre propre domaine. À défaut,
  // on retombe sur l'image externe du portfolio. La date de capture n'est
  // déclarée que si elle existe réellement.
  const demoRoutes: MetadataRoute.Sitemap = getAllKnownDemos(content).map((d) => {
    const localPreviews = getDemoPreviewImages(d)
      .map((path) => xmlSafeImageUrl(`${base}${path}`))
      .filter((u): u is string => Boolean(u));
    const fallbackImg = d.image ? xmlSafeImageUrl(d.image.startsWith("http") ? d.image : `${base}${d.image}`) : null;
    const fallback = fallbackImg ? [fallbackImg] : [];
    const images = localPreviews.length > 0 ? localPreviews : fallback;
    const capturedAt = getDemoCapturedAt(d);
    return {
      url: `${base}/demos/${d.slug}`,
      ...(capturedAt ? { lastModified: capturedAt } : {}),
      changeFrequency: "weekly",
      priority: 0.7,
      ...(images.length > 0 ? { images } : {}),
    };
  });

  // Panne de base (quota épuisé, base suspendue…) : le catalogue lu n'est
  // qu'un repli de démonstration. On retire les fiches du sitemap plutôt que
  // de faire crawler des 404 et de laisser croire que la boutique vend 8
  // produits — constat de production du 29/10/2026. Les pages
  // institutionnelles, elles, restent valables : elles ne dépendent pas du
  // catalogue.
  // Catalogue digital : une entrée par fiche publiée (codes logiciels,
  // cartes cadeaux gaming, recharges). L'image est déclarée : elle est
  // éligible à Google Images, un canal important pour ce type de produit.
  //
  // L'état de panne se lit APRÈS la tentative de lecture — c'est cette
  // lecture qui l'enregistre. Pendant une panne, la liste est vide : un
  // sitemap ne doit pas proposer au crawl des 404, ni faire croire que la
  // boutique vend 8 fiches de démonstration.
  // Catalogue public partagé (cache de données `digital-catalog`, 650 s) :
  // le sitemap ne relit plus Neon à chaque passage de robot. L'état de panne
  // est celui stocké avec le snapshot, combiné à l'état courant.
  const snapshot = await getPublicCatalogCached();
  const categoryRoutes: MetadataRoute.Sitemap = categorySitemapPaths().map((path) => ({
    url: `${base}${path}`, changeFrequency: "daily", priority: 0.8,
  }));
  const digitalProducts = (snapshot.degraded || digitalCatalogStatus().degraded
    ? []
    : snapshot.products
  ).filter(
    // On ne soumet au crawl que les fiches qui ont un contenu transactionnel
    // réel : vendables, ou au moins dotées d'un prix. Une fiche vide
    // « bientôt disponible » reste accessible par le rayon, mais n'est pas
    // poussée dans le sitemap (budget de crawl et signal de qualité).
    (product) => product.status === "available" || lowestPriceUsd(product) != null,
  );
  const digitalRoutes: MetadataRoute.Sitemap = digitalProducts.map((product) => {
    const rawImage = product.image
      ? product.image.startsWith("http")
        ? product.image
        : `${base}${product.image.startsWith("/") ? "" : "/"}${product.image}`
      : null;
    const image = xmlSafeImageUrl(rawImage);
    return {
      url: `${base}/codes/${encodeURI(product.slug)}`,
      changeFrequency: "weekly",
      priority: lowestPriceUsd(product) != null ? 0.75 : 0.5,
      ...(image ? { images: [image] } : {}),
    };
  });

  const canonicalRoutes: MetadataRoute.Sitemap = [
    ...mainRoutes,
    ...sectorRoutes,
    ...serviceRoutes,
    ...articleRoutes,
    ...demoRoutes,
    ...digitalRoutes,
    ...categoryRoutes,
    ...comparisonRoutes,
  ];

  // Chaque page indexable existe en AR (URL historique) et EN (`?lang=en`).
  // On publie les deux URLs avec le même cluster hreflang réciproque, pour que
  // les moteurs découvrent la version anglaise même sans suivre le sélecteur.
  return canonicalRoutes.flatMap((entry) => {
    const path = entry.url.slice(base.length) || "/";
    const languages = languageAlternates(base, path, defaultLocale);
    return (["ar", "en"] as Locale[]).map((locale) => ({
      ...entry,
      url: languages[locale],
      alternates: { languages },
    }));
  });
}
