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
import type { DigitalProduct } from "@/lib/digital-types";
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
 * complet dépasse désormais cette limite (plus de 3 Mo en production) :
 * chaque fiche était donc relue/reconstruite au lieu d'être partagée.
 *
 * On stocke des blocs compacts de 75 fiches sous le même tag. Le wrapper
 * recompose le tableau public attendu par les pages sans changer leur contrat.
 * Les blocs sont chargés séquentiellement : le premier remplit le mémo
 * d'instance de digital-store.ts, les suivants le réutilisent.
 */
export const PUBLIC_CATALOG_CACHE_CHUNK_SIZE = 75;

interface SharedCatalogChunk {
  products: DigitalProduct[];
  chunkCount: number;
}

const getPublicCatalogChunkCached = unstable_cache(
  async (chunkIndex: number): Promise<SharedCatalogChunk> => {
    const products = await getDigitalCatalog({ publicOnly: true });
    const status = digitalCatalogStatus();

    // Ne jamais mémoriser le catalogue de repli pendant une panne Neon.
    // Une exception empêche unstable_cache d'enregistrer cette valeur.
    if (status.degraded) {
      throw new Error("PUBLIC_CATALOG_DEGRADED");
    }

    const chunkCount = Math.max(1, Math.ceil(products.length / PUBLIC_CATALOG_CACHE_CHUNK_SIZE));
    const start = chunkIndex * PUBLIC_CATALOG_CACHE_CHUNK_SIZE;
    return {
      products: products.slice(start, start + PUBLIC_CATALOG_CACHE_CHUNK_SIZE),
      chunkCount,
    };
  },
  ["public-catalog-chunk-v1"],
  { revalidate: DIGITAL_CATALOG_REVALIDATE_SECONDS, tags: [CACHE_TAGS.catalog] },
);

/**
 * Catalogue public reconstitué depuis plusieurs entrées de cache.
 * En cas de panne du cache partagé ou de Neon, repli sur la lecture directe
 * existante et transmission de l'état dégradé à la page.
 */
export async function getPublicCatalogCached(): Promise<SharedCatalogSnapshot> {
  try {
    const first = await getPublicCatalogChunkCached(0);
    const products = [...first.products];

    for (let chunkIndex = 1; chunkIndex < first.chunkCount; chunkIndex += 1) {
      const chunk = await getPublicCatalogChunkCached(chunkIndex);
      products.push(...chunk.products);
    }

    return { products, degraded: false };
  } catch {
    const products = await getDigitalCatalog({ publicOnly: true });
    return { products, degraded: digitalCatalogStatus().degraded };
  }
}
