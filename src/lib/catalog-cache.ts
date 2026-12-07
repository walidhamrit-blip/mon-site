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
import {
  digitalCatalogSourceState,
  digitalCatalogStatus,
  getDigitalCatalog,
  type DigitalCatalogSourceState,
} from "@/lib/digital-store";
import { fazercardsConfigured } from "@/lib/fazercards";
import { getEffectivePublicCatalog, publicCatalogSourceState } from "@/lib/public-catalog";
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
  /**
   * Origine et fraîcheur de la source relevées AU MOMENT de la lecture.
   *
   * Même raison que `degraded` : lu après coup, l'état décrit l'instance qui
   * rend la page, pas les données sorties du cache partagé. Défaut constaté :
   * la vitrine servait 1 082 fiches synchronisées le jour même mais annonçait
   * « copie du 04 décembre » — la date du fichier, pas celle des données.
   */
  source: DigitalCatalogSourceState;
  /**
   * État de panne relevé AU MOMENT de la lecture. Il est renvoyé avec les
   * données (et non lu après coup) pour que la valeur mise en cache ne
   * puisse jamais faire passer un repli de démonstration pour le catalogue.
   */
  degraded: boolean;
}

/**
 * Catalogue public, partagé entre instances.
 *
 * Le tag `catalog` est purgé par les synchronisations fournisseur, les
 * écritures admin du catalogue et le cron ; la durée de vie de 60 s garantit
 * qu'une vitrine ne reste jamais plus d'une minute sur une version périmée.
 */
const PUBLIC_CATALOG_CACHE_KEY = ["public-catalog"];

/**
 * Empreinte de la SOURCE dans la clé de cache.
 *
 * Sans elle, le cache de données ne distingue pas deux instantanés de
 * qualités très différentes : celui écrit pendant `next build` (repli,
 * aucune synchronisation possible) et celui produit au runtime par la
 * synchronisation de production. Le premier gagnait, et la vitrine servait
 * 4 fiches en annonçant la date du fichier versionné, alors que
 * `/api/fazercards/catalog` en servait 1 082 — deux réponses incohérentes sur
 * le même déploiement (constaté et reproduit le 07/12/2026).
 *
 * Comme l'empreinte change dès que la copie change d'origine ou de date, une
 * nouvelle synchronisation rafraîchit aussi le cache sans attendre le TTL, et
 * un changement de site fonctionne sans purge manuelle.
 */
async function catalogSourceFingerprint(): Promise<string> {
  if (fazercardsConfigured()) return "live";
  const artifact = await getEffectivePublicCatalog();
  if (!artifact) return "none";
  const state = publicCatalogSourceState();
  return `${state.origin}:${artifact.generatedAt}:${artifact.products.length}`;
}

const readPublicCatalogSnapshot = unstable_cache(
  async (_fingerprint: string): Promise<SharedCatalogSnapshot> => {
    const products = await getDigitalCatalog({ publicOnly: true });
    return {
      products,
      degraded: digitalCatalogStatus().degraded,
      source: digitalCatalogSourceState(),
    };
  },
  PUBLIC_CATALOG_CACHE_KEY,
  { revalidate: DIGITAL_CATALOG_REVALIDATE_SECONDS, tags: [CACHE_TAGS.catalog] },
);

/**
 * Instantané lu PENDANT `next build`.
 *
 * Pourquoi ne jamais le mettre en cache : au build, `getLiveCatalog()`
 * renvoie volontairement `null` (un build ne doit pas dépendre du
 * fournisseur), donc la lecture produit l'un des replis — écrire ce repli
 * dans le cache de données partagé empoisonne le runtime pour toute sa durée
 * de vie. Défaut constaté et reproduit le 07/12/2026 : la Preview
 * synchronisait 1 082 fiches depuis la production, puis servait **4 fiches**
 * (l'artefact versionné du build) pendant que `/api/fazercards/catalog`
 * annonçait 1 082 — deux instantanés incohérents sur le même déploiement.
 *
 * Le repli de build n'est donc lu qu'une fois, sans être publié.
 */
export async function getPublicCatalogCached(): Promise<SharedCatalogSnapshot> {
  if (process.env.NEXT_PHASE === "phase-production-build") {
    const products = await getDigitalCatalog({ publicOnly: true });
    return {
      products,
      degraded: digitalCatalogStatus().degraded,
      source: digitalCatalogSourceState(),
    };
  }
  return readPublicCatalogSnapshot(await catalogSourceFingerprint());
}
