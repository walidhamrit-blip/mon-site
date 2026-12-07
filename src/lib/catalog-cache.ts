/**
 * Couche de cache PARTAGÉE des Pages Router / Routes (Next.js `unstable_cache`).
 *
 * ── Le problème ──
 * Le catalogue (`/codes`, `/codes/category/[kind]`, `/codes/[slug]`) est rendu
 * à chaque requête (`force-dynamic`, indispensable pour ne jamais figer un
 * repli). Le mémo interne de `digital-store.ts` ne survit que dans
 * l'instance qui l'a rempli : sur Vercel, chaque instance serverless froide
 * relisait Neon et reconstruisait les ~280 fiches. Résultat : TTFB élevé et
 * consommation de quota de calcul Neon proportionnelle au trafic.
 *
 * ── La solution ──
 * `unstable_cache` (Next 16) : le résultat est mémorisé dans le cache de
 * données de Next, donc **partagé entre requêtes et entre instances**, avec
 * une durée de vie (`revalidate`, en secondes) et une invalidation par
 * **tag** (`revalidateTag`) — plus `revalidatePath` pour le HTML.
 *
 * ── Ce qui n'est JAMAIS mis en cache ici ──
 * - le stock / la disponibilité au moment du panier : `createDigitalCheckout`
 *   relit la fiche et son montant en base à chaque commande
 *   (`checkSupplierUnitPrice`), et `companyPasses`/`quoteDigitalOrder`
 *   recalculent le prix côté serveur ;
 * - la création de facture NOWPayments, les commandes, les codes livrés ;
 * - l'état de panne (`digitalCatalogStatus`) : une panne ne doit pas être
 *   mémorisée (elle serait servie 5 minutes de plus après le retour de la
 *   base).
 *
 * ── Invalidations ──
 * Toute écriture appelle `invalidateDigitalCaches()` / `invalidateSiteCaches()`
 * (voir `cache-tags.ts`). En complément, la durée de vie courte (60 s pour la
 * vitrine) borne la fenêtre de fraîcheur si une invalidation est manquée
 * (écriture par un autre déploiement, seed, script).
 */

import { unstable_cache } from "next/cache";
import { digitalCatalogStatus, getDigitalCatalog } from "@/lib/digital-store";
import { getSiteData } from "@/lib/store";
import type { SiteData } from "@/lib/store";
import { lowestPriceUsd, type DigitalProduct } from "@/lib/digital-types";
import { productDisplayName, productSeoName } from "@/lib/digital-seo";
import { sortByDemand } from "@/lib/digital-priority";
import {
  CACHE_TAGS,
  DIGITAL_CATALOG_REVALIDATE_SECONDS,
  SITE_DATA_REVALIDATE_SECONDS,
} from "@/lib/cache-tags";

/**
 * Réglages du site (configuration + contenu éditorial), partagés entre
 * instances. Invalidation : `revalidateTag(CACHE_TAGS.site)` à chaque
 * écriture admin (`upsertSetting`, `deleteSetting`).
 */
export const getSiteDataCachedShared = unstable_cache(
  async (): Promise<SiteData> => getSiteData(),
  ["site-data", "website-offer-35-v3-closing-22"],
  { revalidate: SITE_DATA_REVALIDATE_SECONDS, tags: [CACHE_TAGS.site] },
);

export interface SharedCatalogSnapshot {
  products: DigitalProduct[];
  /** État de panne relevé pendant la lecture du catalogue. */
  degraded: boolean;
}

/**
 * Vercel refuse de mémoriser un objet de cache supérieur à 2 Mo. Le catalogue
 * complet dépasse désormais cette limite (plus de 3 Mo en production).
 * On conserve donc un index léger (slug → bloc) et des blocs de 75 fiches.
 */
export const PUBLIC_CATALOG_CACHE_CHUNK_SIZE = 75;

interface SharedCatalogIndex {
  chunkCount: number;
  totalProducts: number;
  chunkBySlug: Array<{ slug: string; chunkIndex: number }>;
  relatedProducts: CachedRelatedProduct[];
  showcaseProducts: CachedShowcaseProduct[];
}

export interface CachedRelatedProduct {
  id: string;
  slug: string;
  kind: DigitalProduct["kind"];
  platform: string;
  titleAr: string;
  titleEn: string;
  image: string;
  fromUsd: number | null;
}


export interface CachedShowcaseProduct {
  id: string;
  slug: string;
  kind: DigitalProduct["kind"];
  platform: string;
  titleAr: string;
  titleEn: string;
  image: string;
  fromUsd: number | null;
}

function toCachedShowcaseProduct(product: DigitalProduct): CachedShowcaseProduct {
  return {
    id: product.id,
    slug: product.slug,
    kind: product.kind,
    platform: product.platform,
    titleAr: productDisplayName(product, "ar"),
    titleEn: productDisplayName(product, "en"),
    image: product.image,
    fromUsd: lowestPriceUsd(product),
  };
}

function toCachedRelatedProduct(product: DigitalProduct): CachedRelatedProduct {
  return {
    id: product.id,
    slug: product.slug,
    kind: product.kind,
    platform: product.platform,
    titleAr: productSeoName(product, "ar"),
    titleEn: productSeoName(product, "en"),
    image: product.image,
    fromUsd: lowestPriceUsd(product),
  };
}

interface SharedCatalogChunk {
  products: DigitalProduct[];
}

const getPublicCatalogIndexCached = unstable_cache(
  async (): Promise<SharedCatalogIndex> => {
    const products = await getDigitalCatalog({ publicOnly: true });
    if (digitalCatalogStatus().degraded) {
      // Une exception empêche unstable_cache de mémoriser un repli de panne.
      throw new Error("PUBLIC_CATALOG_DEGRADED");
    }

    const chunkBySlug = products.map((product, index) => ({
      slug: product.slug,
      chunkIndex: Math.floor(index / PUBLIC_CATALOG_CACHE_CHUNK_SIZE),
    }));

    return {
      chunkCount: Math.max(1, Math.ceil(products.length / PUBLIC_CATALOG_CACHE_CHUNK_SIZE)),
      totalProducts: products.length,
      chunkBySlug,
      relatedProducts: products.map(toCachedRelatedProduct),
      showcaseProducts: sortByDemand(products).slice(0, 6).map(toCachedShowcaseProduct),
    };
  },
  ["public-catalog-index-v2"],
  { revalidate: DIGITAL_CATALOG_REVALIDATE_SECONDS, tags: [CACHE_TAGS.catalog] },
);

const getPublicCatalogChunkCached = unstable_cache(
  async (chunkIndex: number): Promise<SharedCatalogChunk> => {
    const products = await getDigitalCatalog({ publicOnly: true });
    if (digitalCatalogStatus().degraded) {
      throw new Error("PUBLIC_CATALOG_DEGRADED");
    }

    const start = chunkIndex * PUBLIC_CATALOG_CACHE_CHUNK_SIZE;
    return {
      products: products.slice(start, start + PUBLIC_CATALOG_CACHE_CHUNK_SIZE),
    };
  },
  ["public-catalog-chunk-v1"],
  { revalidate: DIGITAL_CATALOG_REVALIDATE_SECONDS, tags: [CACHE_TAGS.catalog] },
);

/** Catalogue public complet, reconstitué depuis les blocs partagés. */
export async function getPublicCatalogCached(): Promise<SharedCatalogSnapshot> {
  try {
    const index = await getPublicCatalogIndexCached();
    const products: DigitalProduct[] = [];

    for (let chunkIndex = 0; chunkIndex < index.chunkCount; chunkIndex += 1) {
      const chunk = await getPublicCatalogChunkCached(chunkIndex);
      products.push(...chunk.products);
    }

    return { products, degraded: false };
  } catch {
    // Le cache partagé est indisponible ou la base est en panne :
    // la lecture directe existante fournit le repli et son état de santé.
    const products = await getDigitalCatalog({ publicOnly: true });
    return { products, degraded: digitalCatalogStatus().degraded };
  }
}

/**
 * Fiche unique par slug : l'index léger désigne le bloc utile, sans charger
 * les autres blocs ni sérialiser les 3+ Mo du catalogue sur chaque fiche.
 */
export async function getPublicProductCached(slug: string): Promise<DigitalProduct | null> {
  try {
    const index = await getPublicCatalogIndexCached();
    const entry = index.chunkBySlug.find((candidate) => candidate.slug === slug);
    if (!entry) return null;
    const chunkIndex = entry.chunkIndex;

    const chunk = await getPublicCatalogChunkCached(chunkIndex);
    return chunk.products.find((product) => product.slug === slug) ?? null;
  } catch {
    const products = await getDigitalCatalog({ publicOnly: true });
    return products.find((product) => product.slug === slug) ?? null;
  }
}

/**
 * Suggestions de maillage interne : l'index contient déjà les métadonnées
 * légères nécessaires, donc une fiche produit ne recharge pas tout le
 * catalogue uniquement pour afficher quatre produits proches.
 */
export async function getPublicRelatedProductsCached(
  productId: string,
  platform: string,
  kind: DigitalProduct["kind"],
  limit = 4,
): Promise<CachedRelatedProduct[]> {
  try {
    const index = await getPublicCatalogIndexCached();
    return index.relatedProducts
      .filter((candidate) => candidate.id !== productId &&
        (candidate.platform === platform || candidate.kind === kind))
      .slice(0, limit);
  } catch {
    const products = await getDigitalCatalog({ publicOnly: true });
    return products
      .filter((candidate) => candidate.id !== productId &&
        (candidate.platform === platform || candidate.kind === kind))
      .slice(0, limit)
      .map(toCachedRelatedProduct);
  }
}

/**
 * Accueil : ne récupère que les six produits de la vitrine depuis l'index
 * léger. Il n'est plus nécessaire de charger tous les blocs du catalogue.
 */
export async function getPublicShowcaseCached(): Promise<{
  products: CachedShowcaseProduct[];
  total: number;
  degraded: boolean;
}> {
  try {
    const index = await getPublicCatalogIndexCached();
    return {
      products: index.showcaseProducts,
      total: index.totalProducts,
      degraded: false,
    };
  } catch {
    const products = await getDigitalCatalog({ publicOnly: true });
    return {
      products: sortByDemand(products).slice(0, 6).map(toCachedShowcaseProduct),
      total: products.length,
      degraded: digitalCatalogStatus().degraded,
    };
  }
}
