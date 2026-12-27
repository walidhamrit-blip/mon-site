/**
 * Fenêtre du catalogue public — logique PURE (aucune base, aucun réseau).
 *
 * ── Pourquoi une fenêtre ? ──
 * Le catalogue fournisseur (FazerCards) est persisté d'un bloc : une seule
 * ligne `settings` (`fazercards:catalog`) contenant toutes les fiches. Chaque
 * rafraîchissement du cache relit ce bloc entier depuis Neon. Avec ~1238
 * fiches il pèse ~3,8 Mo ; le plan Free de Neon plafonne le **transfert
 * réseau public** à 5 GB/projet/mois, et le dépassement **suspend le
 * compute** (incident du 24–27/12/2026 : `/api/health` en 503, boutique en
 * mode secours). Réduire la fenêtre réduit donc directement ce transfert.
 *
 * ── Pourquoi « les plus demandés » ? ──
 * 600 fiches suffisent à la vitrine. On garde celles qui se vendent
 * réellement (commandes payées enregistrées dans `digital_orders`), puis
 * l'ordre d'origine du fournisseur comme départage — l'ordre d'affichage,
 * lui, ne change pas : la fenêtre filtre, elle ne réordonne pas.
 *
 * Le reste du catalogue n'est PAS perdu côté fournisseur : la synchro
 * continue de tourner et de rafraîchir les fiches retenues, et un produit
 * qui remonte en demande entre dans la fenêtre au prochain passage.
 */

/** Nombre de fiches conservées dans le catalogue public par défaut. */
export const PUBLIC_CATALOG_MAX = 600;

/** Bornes de sécurité d'un réglage par variable d'environnement. */
export const PUBLIC_CATALOG_MAX_MIN = 60;
export const PUBLIC_CATALOG_MAX_MAX = 5000;

/**
 * Taille de fenêtre effective.
 *
 * `CATALOG_PUBLIC_MAX` permet d'ajuster sans toucher au code (Railway →
 * Variables). Une valeur absente, non numérique ou hors bornes retombe sur
 * `PUBLIC_CATALOG_MAX` : un réglage fautif ne doit jamais vider la boutique.
 */
export function publicCatalogMax(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.CATALOG_PUBLIC_MAX?.trim();
  if (!raw) return PUBLIC_CATALOG_MAX;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return PUBLIC_CATALOG_MAX;
  const rounded = Math.floor(parsed);
  if (rounded < PUBLIC_CATALOG_MAX_MIN || rounded > PUBLIC_CATALOG_MAX_MAX) {
    return PUBLIC_CATALOG_MAX;
  }
  return rounded;
}

/** Table de demande : identifiant de fiche → nombre de commandes payées. */
export type DemandCounts = Record<string, number> | Map<string, number>;

function demandOf(demand: DemandCounts, id: string): number {
  if (demand instanceof Map) return demand.get(id) ?? 0;
  return demand[id] ?? 0;
}

/**
 * Filtre `products` à la fenêtre `max`, en gardant les fiches les plus
 * demandées. **L'ordre d'entrée est préservé** pour les fiches retenues.
 *
 * - `products.length <= max` → renvoie la liste telle quelle (aucune copie
 *   inutile, comportement strictement inchangé sous la fenêtre).
 * - Demande à zéro partout (boutique neuve, pas encore de commandes) → les
 *   `max` premières fiches, c'est-à-dire l'ordre du fournisseur.
 * - Le résultat n'est jamais vide : si la sélection se vidait (données
 *   incohérentes), on renvoie les `max` premières fiches plutôt que rien.
 */
export function windowCatalogByDemand<T extends { id: string }>(
  products: T[],
  demand: DemandCounts = {},
  max: number = PUBLIC_CATALOG_MAX,
): T[] {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : PUBLIC_CATALOG_MAX;
  if (limit === 0) return products;
  if (products.length <= limit) return products;

  const ranked = products
    .map((product, index) => ({ index, score: demandOf(demand, product.id) }))
    // Demande décroissante, puis ordre d'origine (fournisseur) : le tri est
    // stable et ne dépend d'aucun aléatoire.
    .sort((a, b) => (b.score - a.score) || (a.index - b.index));

  const keep = new Set(ranked.slice(0, limit).map((entry) => entry.index));
  const selected = products.filter((_, index) => keep.has(index));
  return selected.length > 0 ? selected : products.slice(0, limit);
}
