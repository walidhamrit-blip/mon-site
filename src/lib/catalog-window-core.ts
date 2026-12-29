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
 * 400 fiches suffisent à la vitrine. On garde celles qui se vendent
 * réellement (commandes payées enregistrées dans `digital_orders`), puis
 * l'ordre d'origine du fournisseur comme départage — l'ordre d'affichage,
 * lui, ne change pas : la fenêtre filtre, elle ne réordonne pas.
 *
 * Le reste du catalogue n'est PAS perdu côté fournisseur : la synchro
 * continue de tourner et de rafraîchir les fiches retenues, et un produit
 * qui remonte en demande entre dans la fenêtre au prochain passage.
 */

/** Nombre de fiches conservées dans le catalogue public par défaut. */
export const PUBLIC_CATALOG_MAX = 400;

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

/** Nombre maximal d'épinglés acceptés (garde-fou : une variable reste courte). */
export const PUBLIC_CATALOG_PINNED_MAX = 200;

/**
 * Fiches épinglées : `CATALOG_PINNED_IDS="fzr-giftcard-steam-wallet-global, ..."`.
 *
 * Elles entrent toujours dans la fenêtre, même sans aucune commande — le
 * propriétaire garde ainsi la main sur une poignée de fiches stratégiques
 * (promo, produit d'appel, référence à ne jamais voir disparaître). Elles
 * occupent une place dans les `max` : le bloc relu ne grossit pas.
 *
 * Tolérant par construction : virgules, espaces ou retours à la ligne comme
 * séparateurs, doublons ignorés, casse normalisée. Une variable vide ou
 * illisible donne une liste vide (comportement d'avant, sans épinglés).
 */
export function publicCatalogPinnedIds(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const raw = env.CATALOG_PINNED_IDS;
  if (!raw) return [];
  const seen = new Set<string>();
  for (const token of raw.split(/[\s,;]+/)) {
    const id = token.trim().toLowerCase();
    if (!id) continue;
    seen.add(id);
    if (seen.size >= PUBLIC_CATALOG_PINNED_MAX) break;
  }
  return [...seen];
}

/** Table de demande : identifiant de fiche → nombre de commandes payées. */
export type DemandCounts = Record<string, number> | Map<string, number>;

/** Fiche minimale manipulée par la fenêtre. */
export interface WindowProduct {
  id: string;
  /** Slug d'URL — souvent différent de l'id (soulignés → tirets). */
  slug?: string;
}

/**
 * Clés d'une fiche pour la comparaison avec les épinglés.
 *
 * L'`id` fournisseur garde les soulignés (`fzr-topup-free_fire_bd`) alors que
 * le slug d'URL les remplace par des tirets (`fzr-topup-free-fire-bd`). Le
 * propriétaire copie naturellement l'URL : on accepte donc les deux formes,
 * et les deux casse.
 */
export function productPinKeys(product: WindowProduct): string[] {
  const id = product.id.toLowerCase();
  const slug = product.slug?.toLowerCase();
  const keys = new Set<string>([id, id.replace(/_/g, "-"), id.replace(/-/g, "_")]);
  if (slug) {
    keys.add(slug);
    keys.add(slug.replace(/-/g, "_"));
    keys.add(slug.replace(/_/g, "-"));
  }
  return [...keys];
}

/** Vrai si la fiche correspond à l'un des épinglés. */
export function matchesPinnedId(
  product: WindowProduct,
  pinned: Set<string>,
): boolean {
  if (pinned.size === 0) return false;
  return productPinKeys(product).some((key) => pinned.has(key));
}

function demandOf(demand: DemandCounts, id: string): number {
  if (demand instanceof Map) return demand.get(id) ?? 0;
  return demand[id] ?? 0;
}

/**
 * Filtre `products` à la fenêtre `max`, en gardant les fiches les plus
 * demandées. **L'ordre d'entrée est préservé** pour les fiches retenues.
 *
 * Priorité de sélection :
 *   1. les fiches **épinglées** (`pinnedIds`) — toujours retenues ;
 *   2. les fiches les plus **demandées** (commandes payées) ;
 *   3. à égalité, l'ordre d'origine du fournisseur.
 *
 * - `products.length <= max` → renvoie la liste telle quelle (aucune copie
 *   inutile, comportement strictement inchangé sous la fenêtre).
 * - Demande à zéro partout (boutique neuve) → ordre du fournisseur.
 * - Des épinglés plus nombreux que `max` ne sont jamais perdus : la fenêtre
 *   s'élargit à leur nombre (choix explicite du propriétaire).
 * - Le résultat n'est jamais vide : sélection vide (données incohérentes) →
 *   les `max` premières fiches.
 */
export function windowCatalogByDemand<T extends WindowProduct>(
  products: T[],
  demand: DemandCounts = {},
  max: number = PUBLIC_CATALOG_MAX,
  pinnedIds: string[] = [],
): T[] {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : PUBLIC_CATALOG_MAX;
  if (limit === 0 && pinnedIds.length === 0) return products;
  if (products.length <= limit) return products;

  const pinned = new Set(pinnedIds.map((id) => id.trim().toLowerCase()));
  const ranked = products
    .map((product, index) => ({
      index,
      pinned: matchesPinnedId(product, pinned),
      score: demandOf(demand, product.id),
    }))
    // Épinglé d'abord, puis demande décroissante, puis ordre d'origine : tri
    // stable, sans aléatoire.
    .sort((a, b) =>
      (Number(b.pinned) - Number(a.pinned)) ||
      (b.score - a.score) ||
      (a.index - b.index));

  const pinnedCount = ranked.filter((entry) => entry.pinned).length;
  const keepCount = Math.max(limit, pinnedCount);
  const keep = new Set(ranked.slice(0, keepCount).map((entry) => entry.index));
  const selected = products.filter((_, index) => keep.has(index));
  return selected.length > 0 ? selected : products.slice(0, Math.max(limit, pinnedCount));
}
