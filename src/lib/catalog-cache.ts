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
 * (voir `cache-tags.ts`). En complément, la durée de vie courte (300 s pour la
 * vitrine) borne la fenêtre de fraîcheur si une invalidation est manquée
 * (écriture par un autre déploiement, seed, script).
 */

import { unstable_cache } from "next/cache";
import { digitalCatalogStatus, getDigitalCatalog } from "@/lib/digital-store";
import { getEmergencyStaticCatalog } from "@/lib/emergency-catalog";
import { emergencyCacheModeKey, isEmergencyStaticMode } from "@/lib/emergency-static-core";
import { getDefaultSiteData, getSiteData } from "@/lib/store";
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
/**
 * Identité de cache propre au mode (normal / secours), figée au démarrage :
 * les deux modes partagent tags et TTL, mais jamais leurs entrées — une
 * bascule ne sert ni le cache normal comme secours, ni l'inverse au retour.
 */
const CACHE_MODE_KEY = emergencyCacheModeKey();

export const getSiteDataCachedShared = unstable_cache(
  async (): Promise<SiteData> => {
    // Mode statique de secours (configuration explicite uniquement) : les
    // pages publiques partagent les valeurs par défaut codées en dur SANS
    // aucune requête Neon. `getSiteData` n'est pas modifié : l'administration
    // et les autres lecteurs gardent le chemin normal, base comprise.
    // Mode désactivé => ce branchement est inerte, comportement antérieur exact.
    if (isEmergencyStaticMode()) {
      return getDefaultSiteData();
    }
    return getSiteData();
  },
  ["site-data", CACHE_MODE_KEY, "website-offer-35-v3-closing-22"],
  { revalidate: SITE_DATA_REVALIDATE_SECONDS, tags: [CACHE_TAGS.site] },
);

export interface SharedCatalogSnapshot {
  products: DigitalProduct[];
  /**
   * État de panne relevé AU MOMENT de la lecture. Il est renvoyé avec les
   * données (et non lu après coup) pour que la valeur mise en cache ne
   * puisse jamais faire passer un repli de démonstration pour le catalogue.
   */
  degraded: boolean;
}

/**
 * Catalogue public du MODE NORMAL, partagé entre instances.
 *
 * Le tag `catalog` est purgé par les synchronisations fournisseur, les
 * écritures admin du catalogue et le cron ; la durée de vie de 300 s garantit
 * qu'une vitrine ne reste jamais plus de cinq minutes sur une version périmée
 * (le transfert réseau Neon se compte en GB/mois : voir cache-tags.ts).
 * Intégralement préservé : en mode normal, `getPublicCatalogCached` délègue
 * exclusivement à cette entrée `unstable_cache`.
 */
const getPublicCatalogCachedNormal = unstable_cache(
  async (): Promise<SharedCatalogSnapshot> => {
    const products = await getDigitalCatalog({ publicOnly: true });
    return { products, degraded: digitalCatalogStatus().degraded };
  },
  ["public-catalog", CACHE_MODE_KEY],
  { revalidate: DIGITAL_CATALOG_REVALIDATE_SECONDS, tags: [CACHE_TAGS.catalog] },
);

/**
 * Catalogue public selon le mode.
 *
 * Mode secours : le snapshot embarqué (plusieurs Mo pour le catalogue réel)
 * est servi DIRECTEMENT, sans passer par `unstable_cache` — le Data Cache
 * de Next refuse les entrées de plus de 2 Mo, et chaque tentative échouée
 * polluait les journaux. Aucune écriture de cache, aucune requête Neon :
 * le chargeur met le snapshot en cache module, il est donc déjà en mémoire.
 * Le garde-fou production (source `public-api` obligatoire) est appliqué
 * par le chargeur lui-même, sur les deux chemins de secours.
 *
 * Mode normal : délégation inchangée à l'entrée cachée ci-dessus.
 */
export async function getPublicCatalogCached(): Promise<SharedCatalogSnapshot> {
  if (isEmergencyStaticMode()) {
    return { products: getEmergencyStaticCatalog(), degraded: false };
  }
  return getPublicCatalogCachedNormal();
}
