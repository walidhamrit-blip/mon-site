/**
 * Règle de correspondance RÉGION ↔ PRODUIT pour la vitrine `/codes`.
 *
 * ── Le problème constaté (08/12/2026) ──
 * En choisissant « Égypte », la vitrine affichait des cartes dont le badge
 * disait « الولايات المتحدة » (États-Unis). Trois défauts se cumulaient.
 *
 *  1. **`GLOBAL` n'était jamais inclus dans une région.** Le prédicat faisait
 *     `.includes("EG")` : un produit réellement mondial disparaissait du filtre
 *     égyptien, alors que la règle commerciale du dépôt dit le contraire
 *     (`catalog-labels.ts`, `REGION_NOTES.GLOBAL` : « worldwide — works in any
 *     country, no regional restriction »).
 *
 *  2. **La métadonnée `regions` primait sur la vendabilité réelle.** Une fiche
 *     peut déclarer `regions: ["US","SA","AE","EG","global"]` alors que ses
 *     SEULES coupures portent `US` et `SA` (voir `digital-seed.ts`, fiche
 *     `playstation-store`). Sélectionner « Égypte » listait donc cette fiche,
 *     dont chaque montant — et donc le badge de carte — affichait « US ».
 *     C'est exactement le symptôme signalé.
 *
 *  3. **La facette comptait une chose, le filtre une autre.** Le compteur
 *     d'une région additionnait les fiches DÉCLARANT cette région (« مصر 4 »)
 *     pendant que la liste en affichait 8. Compteur et résultats ne parlaient
 *     pas du même ensemble.
 *
 * ── La règle appliquée ──
 * La vérité commerciale d'une fiche est **la région de ses coupures** : c'est
 * elle que le client achète, elle qui porte le prix, et le dépôt la désigne
 * explicitement comme telle (« une carte PlayStation US ne s'active que dans
 * son pays — premier motif de litige », `fazercards-catalog.ts`).
 *
 *  - **Zones de vente** = régions des coupures réellement vendables
 *    (`available` et prix > 0). Si la fiche n'a aucune coupure vendable
 *    (fiche annoncée `coming_soon`, fiche admin sans montant), on retombe sur
 *    les `regions` déclarées : on ne fait pas disparaître une fiche annoncée.
 *  - **Un produit est retenu pour une région** si une de ses zones de vente
 *    vaut cette région, **ou** si une de ses zones vaut `GLOBAL` (valable
 *    partout — règle commerciale EXISTANTE, pas une tolérance ajoutée).
 *  - **Les zones agrégées (`MENA`, `EU`, `LATAM`…)** ne sont pas dépliées en
 *    pays : le dépôt ne contient aucune table pays→zone, l'inventer ferait
 *    entrer des produits sans base commerciale. Limite assumée, documentée.
 *  - **Compteurs de facettes** : calculés avec `matchableZones`, c'est-à-dire
 *    avec le MÊME prédicat que le filtrage. Un compteur annonce donc
 *    exactement le nombre de fiches que le clic fera apparaître.
 *
 * ── Ce que ce module ne fait pas ──
 * Il ne modifie aucune donnée : ni produit, ni prix, ni stock, ni commande,
 * ni paiement. Il ne fait que décider de l'affichage d'une fiche existante.
 * Aucune fiche n'est supprimée du catalogue : « كل المنتجات » les liste
 * toujours toutes ; c'est seulement le filtre régional qui devient exact.
 */

/** Une zone régionale telle que déclarée par une fiche ou une coupure. */
export type RegionCode = string;

/** Coupure minimale dont la décision a besoin. */
export interface RegionScopedDenomination {
  region?: string | null;
  available?: boolean | null;
  priceUsd?: number | null;
}

/** Le produit minimal dont la décision a besoin (aucun import Node/Next). */
export interface RegionScopedProduct {
  regions?: readonly (string | null | undefined)[] | null;
  denominations?: readonly RegionScopedDenomination[] | null;
}

/**
 * Zone « valable partout ». Le libellé commercial est explicite dans
 * `catalog-labels.ts` (`REGION_NOTES.GLOBAL`) : « Worldwide — works in any
 * country, no regional restriction ». Un produit GLOBAL est donc
 * commercialement disponible dans toute région — règle EXISTANTE, pas une
 * tolérance ajoutée pour faire passer le filtre.
 *
 * Cette portée mondiale n'est PAS déduite d'un libellé commercial : chez
 * FazerCards, `GLOBAL` est une région fournisseur explicite (nom de catégorie
 * contenant « GLOBAL », voir `regionFromCategoryName`). Une coupure étiquetée
 * `US` reste une coupure US ; elle n'est jamais assimilée à du mondial.
 */
export const GLOBAL_REGION = "GLOBAL";

/**
 * Zones agrégées connues. Elles décrivent un ensemble de pays que ce dépôt ne
 * modélise pas (aucune table pays→zone). On les affiche telles quelles et on
 * ne les déplie pas dans le filtre : prétendre que `MENA` « contient » `EG`
 * sans base commerciale serait une invention.
 */
export const AGGREGATE_REGIONS: ReadonlySet<string> = new Set([
  "MENA",
  "EU",
  "LATAM",
  "APAC",
  "NA",
  "ASIA",
  "CIS",
  "ROW",
  "AFRICA",
  "SEA",
]);

/** Normalise une zone : trim + majuscules (les fiches mélangent les casses). */
export function normalizeRegion(value: string | null | undefined): RegionCode {
  return (value ?? "").trim().toUpperCase();
}

/** Une coupure est-elle réellement vendable (disponible ET chiffrée > 0) ? */
export function denominationIsSellable(denomination: RegionScopedDenomination): boolean {
  return (
    Boolean(denomination?.available) &&
    Number.isFinite(denomination?.priceUsd) &&
    (denomination?.priceUsd ?? 0) > 0
  );
}

/**
 * Zones RÉELLEMENT vendables d'une fiche : celles de ses coupures disponibles
 * et chiffrées.
 *
 * C'est la source de vérité commerciale. Une fiche qui déclare `EG` dans
 * `regions` mais dont toutes les coupures sont `US` n'est PAS vendable en
 * Égypte : le client y verrait un prix en dollars US qui ne s'active pas chez
 * lui (motif de litige documenté dans `fazercards-catalog.ts`).
 *
 * Vide si la fiche n'a aucune coupure vendable — l'appelant décide alors du
 * repli (voir `zonesOfProduct`).
 */
export function sellableZonesOf(product: RegionScopedProduct): RegionCode[] {
  const zones = new Set<RegionCode>();
  for (const denomination of product.denominations ?? []) {
    if (!denominationIsSellable(denomination)) continue;
    const value = normalizeRegion(denomination.region);
    if (value) zones.add(value);
  }
  return [...zones];
}

/**
 * Zones déclarées par la fiche (métadonnée `regions`), normalisées.
 * Sert de repli pour les fiches annoncées mais pas encore vendables.
 */
export function declaredZonesOf(product: RegionScopedProduct): RegionCode[] {
  const zones = new Set<RegionCode>();
  for (const region of product.regions ?? []) {
    const value = normalizeRegion(region);
    if (value) zones.add(value);
  }
  return [...zones];
}

/**
 * Zones qui décident du filtrage : les zones vendables si la fiche en a,
 * sinon les zones déclarées.
 *
 * Pourquoi ce repli : une fiche `coming_soon` (ou une fiche admin sans montant
 * encore chiffré) n'a aucune coupure vendable. La faire disparaître de toute
 * région la rendrait introuvable, ce qui reviendrait à retirer du catalogue
 * une fiche annoncée — interdit.
 */
export function zonesOfProduct(product: RegionScopedProduct): RegionCode[] {
  const sellable = sellableZonesOf(product);
  if (sellable.length > 0) return sellable;
  return declaredZonesOf(product);
}

/**
 * TOUTES les zones qu'une fiche peut revendiquer pour l'affichage : zones de
 * vente ∪ zones déclarées. Sert à construire le rail de facettes, pour ne
 * jamais retirer une région du rail parce qu'elle n'est plus vendable
 * (prudence : on ne réduit pas l'offre de filtres).
 *
 * Le COMPTAGE, lui, ne se fait pas avec cette fonction mais avec
 * `matchableZones`, afin que compteur et résultats soient identiques.
 */
export function regionsOfProduct(product: RegionScopedProduct): RegionCode[] {
  const zones = new Set<RegionCode>(zonesOfProduct(product));
  for (const region of declaredZonesOf(product)) zones.add(region);
  return [...zones];
}

/**
 * Le produit est-il commercialement disponible dans la région demandée ?
 *
 * @param product fiche (avec ses coupures)
 * @param region  région demandée (`"all"` ou vide ⇒ pas de filtre)
 */
export function productMatchesRegion(
  product: RegionScopedProduct,
  region: RegionCode,
): boolean {
  const wanted = normalizeRegion(region);
  if (!wanted || wanted === "ALL") return true;
  const zones = zonesOfProduct(product);
  if (zones.includes(wanted)) return true;
  // Règle commerciale existante : un produit mondial est vendable partout.
  return zones.includes(GLOBAL_REGION);
}

/**
 * Le produit est-il VRAIMENT mondial (aucune contrainte régionale) ?
 *
 * Décidé sur les zones de vente : une fiche qui déclare `global` en
 * métadonnée parce qu'elle existe en plusieurs pays (PlayStation US/SA) n'est
 * PAS mondiale — son badge de carte affiche d'ailleurs « US ». Sans cela, la
 * facette « Mondial » mélangerait de vrais produits mondiaux et des fiches
 * multi-pays.
 */
export function productIsGlobal(product: RegionScopedProduct): boolean {
  return zonesOfProduct(product).includes(GLOBAL_REGION);
}

/**
 * Les régions pour lesquelles `productMatchesRegion` répond vrai.
 *
 * `universe` = toutes les zones présentes dans le catalogue (voir
 * `regionUniverse`), PLUS les régions que le rail propose déjà. Elle n'est
 * nécessaire que pour un produit mondial, qui répond « oui » à CHAQUE région :
 * sans elle, on ne saurait pas quelles facettes incrémenter.
 *
 * Point important : un produit mondial est compté dans TOUTES les régions de
 * l'univers, y compris celles qu'aucune fiche ne déclare (ex. `TR`). Sans
 * cela, le compteur d'une région (« تركيا 0 ») contredirait la liste qu'un
 * clic afficherait (les 8 produits mondiaux) — exactement l'incohérence
 * compteur/résultats à corriger.
 *
 * Complexité : O(zones de la fiche) hors produit mondial, O(universe) pour un
 * produit mondial. Le calcul des facettes reste donc linéaire en pratique.
 */
export function matchableZones(
  product: RegionScopedProduct,
  universe: Iterable<RegionCode>,
): RegionCode[] {
  const zones = zonesOfProduct(product);
  if (zones.includes(GLOBAL_REGION)) {
    // Mondial : retenu partout, plus sa propre zone « GLOBAL ».
    return [...new Set([...universe, GLOBAL_REGION])];
  }
  return zones;
}

/**
 * Zones RÉGIONALES du rail de facettes : l'univers du catalogue, élargi des
 * régions déjà proposées par l'appelant (`configuredRegions` — le rail lit ce
 * que la page lui donne), SANS les fiches régionales du produit mondial.
 *
 * Renvoie les zones triables directement : `COUNTED_REGIONS = universe ∪
 * configuredRegions ∪ {GLOBAL}`. Les compteurs, eux, se calculent avec
 * `matchableZones(product, COUNTED_REGIONS)` — ainsi un produit mondial est
 * compté dans chaque facette affichée, et seulement dans celles-là.
 */
export function facetRegions(
  products: Iterable<RegionScopedProduct>,
  configuredRegions: Iterable<RegionCode> = [],
): Set<RegionCode> {
  const regions = regionUniverse(products);
  for (const region of configuredRegions) {
    const value = normalizeRegion(region);
    if (value) regions.add(value);
  }
  regions.add(GLOBAL_REGION);
  return regions;
}

/**
 * Toutes les zones présentes dans un catalogue — l'« univers » des facettes
 * régionales. Une seule passe, à réutiliser pour tous les comptages.
 */
export function regionUniverse(products: Iterable<RegionScopedProduct>): Set<RegionCode> {
  const universe = new Set<RegionCode>();
  for (const product of products) {
    for (const zone of regionsOfProduct(product)) universe.add(zone);
  }
  return universe;
}

/**
 * Faut-il afficher la région demandée dans le rail de facettes avec un
 * compteur ? Une zone agrégée reste utile au filtrage (le produit la déclare)
 * mais ne se déplie pas — voir `AGGREGATE_REGIONS`.
 */
export function isAggregateRegion(region: RegionCode): boolean {
  return AGGREGATE_REGIONS.has(normalizeRegion(region));
}

/* ========================================================================== */
/*  CONTEXTE RÉGIONAL : quelles coupures proposer, à quel prix, sous quel     */
/*  badge. Corrige le défaut constaté le 08/12/2026 : sous l'Arabie saoudite, */
/*  la carte PlayStation affichait « États-Unis » et 10,80 USDT (coupure US)  */
/*  alors que la seule offre vendable sur place était SAR 70 = 19,10 USDT.    */
/* ========================================================================== */

/**
 * Une coupure est-elle proposable dans la région demandée ?
 *
 * `region` vide ou `all` ⇒ contexte global : on ne restreint rien (la vitrine
 * non filtrée doit rester un catalogue complet).
 *
 * Sinon : la coupure est retenue si elle est vendable ET si sa région est
 * soit celle demandée, soit `GLOBAL` (portée mondiale confirmée, voir
 * `GLOBAL_REGION`). Une coupure `US` n'est JAMAIS proposée dans le contexte
 * saoudien : elle ne s'active qu'aux États-Unis, et le dépôt documente que
 * c'est le premier motif de litige.
 */
export function denominationMatchesRegion(
  denomination: RegionScopedDenomination,
  region: RegionCode,
): boolean {
  const wanted = normalizeRegion(region);
  if (!wanted || wanted === "ALL") return true;
  if (!denominationIsSellable(denomination)) return false;
  const zone = normalizeRegion(denomination.region);
  return zone === wanted || zone === GLOBAL_REGION;
}

/**
 * Coupures réellement proposables dans une région, dans l'ordre fournisseur.
 *
 * Aucune donnée n'est modifiée : on ne fait que choisir ce qui est AFFICHÉ et
 * SÉLECTIONNABLE dans ce contexte. Les coupures écartées restent dans le
 * catalogue global et réapparaissent dans leur propre région.
 */
export function denominationsForRegion<T extends RegionScopedDenomination>(
  denominations: readonly T[] | null | undefined,
  region: RegionCode,
): T[] {
  return (denominations ?? []).filter((denomination) =>
    denominationMatchesRegion(denomination, region),
  );
}

/**
 * Prix d'appel d'une fiche DANS la région demandée : le moins cher des
 * montants réellement proposables.
 *
 * Sans région (vitrine non filtrée), on retombe sur le comportement d'origine
 * (minimum toutes régions) : le catalogue complet n'a pas de contexte.
 *
 * Renvoie `null` si la région n'a aucune coupure vendable — la carte ne doit
 * alors jamais afficher un prix emprunté à une autre région.
 */
export function lowestPriceInRegion(
  product: RegionScopedProduct & { denominations?: readonly (RegionScopedDenomination & { priceUsd?: number | null })[] | null },
  region: RegionCode,
): number | null {
  const candidates = denominationsForRegion(product.denominations, region);
  const prices = candidates
    .map((denomination) => denomination.priceUsd)
    .filter((price): price is number => Number.isFinite(price) && (price ?? 0) > 0);
  return prices.length === 0 ? null : Math.min(...prices);
}

/**
 * Région à afficher en badge pour cette fiche DANS ce contexte :
 * celle de la coupure la moins chère réellement proposable.
 *
 * Sous l'Arabie saoudite, PlayStation renvoie donc `SA` (SAR 70), jamais `US`
 * — c'était exactement le défaut signalé. Si la meilleure offre est mondiale,
 * on renvoie `GLOBAL` pour que le badge dise « عالمية » et non le nom d'un
 * pays où le client n'achète rien.
 */
export function primaryRegionInContext(
  product: RegionScopedProduct & { denominations?: readonly (RegionScopedDenomination & { priceUsd?: number | null })[] | null },
  region: RegionCode,
): RegionCode {
  const candidates = denominationsForRegion(product.denominations, region)
    .filter((denomination) => Number.isFinite(denomination.priceUsd) && (denomination.priceUsd ?? 0) > 0)
    .map((denomination) => ({
      priceUsd: denomination.priceUsd as number,
      zone: normalizeRegion(denomination.region),
    }))
    .filter((entry) => entry.zone !== "");

  if (candidates.length > 0) {
    // Tri par prix, puis par zone pour un résultat déterministe (SSR = client).
    candidates.sort((a, b) => a.priceUsd - b.priceUsd || (a.zone < b.zone ? -1 : a.zone > b.zone ? 1 : 0));
    return candidates[0].zone;
  }

  // Aucune coupure vendable dans cette région : repli documenté sur la
  // première zone déclarée (fiche annoncée, pas encore chiffrée).
  const declared = declaredZonesOf(product);
  return declared[0] ?? GLOBAL_REGION;
}

/**
 * La fiche n'a-t-elle AUCUNE coupure proposable dans cette région ?
 * Sert à éviter d'afficher un prix fabriqué : la carte montre alors
 * « prix sur demande » plutôt qu'un montant venu d'ailleurs.
 */
export function hasNoOfferInRegion(product: RegionScopedProduct, region: RegionCode): boolean {
  const wanted = normalizeRegion(region);
  if (!wanted || wanted === "ALL") return false;
  return denominationsForRegion(product.denominations, region).length === 0;
}
