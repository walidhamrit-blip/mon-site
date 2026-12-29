/**
 * Tags et durées de vie du cache partagé (Next `unstable_cache`).
 *
 * Module PUR (aucun import de Next, aucune base) : il peut être importé par
 * un composant client, par une route, par un script de maintenance et par
 * les tests sans tirer `next/cache`.
 *
 * Règle de nommage : un tag décrit une DONNÉE, pas une page. Le HTML des
 * pages est revalidé par `revalidatePath` ; les données le sont par
 * `revalidateTag`. Les deux sont appelés ensemble après une écriture.
 */

export const CACHE_TAGS = {
  /** Réglages + contenu éditorial (`getSiteData`). */
  site: "site-data",
  /** Catalogue public (fiches + dénominations + surcharges). */
  catalog: "digital-catalog",
} as const;

export type CacheTag = (typeof CACHE_TAGS)[keyof typeof CACHE_TAGS];

/**
 * Durées de vie (secondes). Volontairement courtes : ce sont des bornes de
 * sécurité, pas la fraîcheur attendue. La fraîcheur réelle vient des
 * invalidations explicites ; ces TTL garantissent qu'un oubli (écriture par
 * un script, un autre déploiement, un seed) ne bloque jamais une mise à
 * jour plus longtemps que cette fenêtre.
 */
export const SITE_DATA_REVALIDATE_SECONDS = 300;

/**
 * Prix et disponibilité — mais surtout : **poids réseau**.
 *
 * Le catalogue complet (1238 fiches, ≈ 3,8 Mo) est renvoyé par Neon à chaque
 * rafraîchissement de cette entrée. Une minute de TTL consommait jusqu'à
 * ~45 relectures/jour, soit ~170 Mo/jour : le quota « public network
 * transfer » du plan Free (5 GB/projet/mois) était épuisé avant la fin du
 * mois. Or quand ce quota est atteint, Neon **suspend le compute** et toutes
 * les connexions échouent (SQLSTATE 53000) jusqu'au cycle suivant ou à un
 * passage au plan Launch — incident du 24–27/12/2026, /api/health en 503
 * pendant trois jours, boutique en mode secours.
 *
 * Le TTL de 650 secondes (10 min 50 s) réduit le transfert par rapport au
 * réglage précédent de 300 secondes. La fraîcheur réelle ne vient pas d'ici :
 * chaque écriture admin et chaque synchronisation fournisseur appelle
 * `revalidateTag(CACHE_TAGS.catalog)`, et le prix est de toute façon relu en
 * base au moment de la commande (`checkSupplierUnitPrice`) — le montant
 * facturé n'est jamais celui du cache.
 */
export const DIGITAL_CATALOG_REVALIDATE_SECONDS = 650;

/**
 * Décrit l'effet d'une invalidation, pour les journaux et les tests.
 * Pur : permet d'asserter la politique sans exécuter `revalidateTag`.
 */
export function invalidationPlan(kind: "catalog" | "site" | "both"): {
  tags: CacheTag[];
  paths: string[];
} {
  const catalogPaths = ["/codes", "/codes/[slug]", "/codes/category/[kind]"];
  switch (kind) {
    case "catalog":
      return { tags: [CACHE_TAGS.catalog], paths: catalogPaths };
    case "site":
      return { tags: [CACHE_TAGS.site], paths: ["/(site)"] };
    case "both":
      return {
        tags: [CACHE_TAGS.site, CACHE_TAGS.catalog],
        paths: ["/(site)", ...catalogPaths],
      };
  }
}
