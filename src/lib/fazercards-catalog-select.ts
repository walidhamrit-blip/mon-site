/**
 * Sélection des catégories FazerCards à détailler à chaque synchronisation.
 *
 * Module PUR (aucune I/O ; seuls des imports eux-mêmes purs) pour pouvoir
 * être testé directement
 * par `node --test` (Node ≥ 22.18 lit le TypeScript à syntaxe effaçable).
 *
 * Deux pannes constatées en production et corrigées ici :
 *
 *  1. 28/10/2026 — la synchro ne détaillait que les N premières catégories
 *     (ordre alphabétique de l'API) : les cartes s'arrêtaient à « Apex
 *     Legends Mobile », ni PlayStation ni Steam ni Google Play n'existaient
 *     dans la boutique. → pagination complète + marques prioritaires.
 *
 *  2. 03/11/2026 — « google play » existait bien chez le fournisseur (stock
 *     OK, prix OK) mais n'apparaissait jamais sur /codes. Deux causes :
 *     a) `brandPriority` exigeait la sous-chaîne exacte « google play » avec
 *        l'espace : une catégorie nommée « GooglePlay » ou « Google-Play »
 *        n'était PAS reconnue prioritaire et n'était atteinte que par la
 *        fenêtre glissante (qui peut ne jamais l'atteindre) ;
 *     b) le plafond s'appliquait d'abord aux marques prioritaires : non
 *        seulement les marques tardives (Google Play 5ᵉ) pouvaient manquer
 *        de slots, mais même AU SEIN d'une marque prioritaire, seules les
 *        premières variantes étaient retenues — « Google Play (US) », classée
 *        en dernier par l'ordre alphabétique de l'API, n'était JAMAIS
 *        synchronisée (constaté le 03/11/2026).
 *   → matching normalisé + TOUTES les catégories prioritaires sont
 *       sélectionnées à chaque synchro ; le plafond ne borne plus que la
 *       fenêtre glissante sur le reste du catalogue.
 *
 * Imports PUREMENT purs (`digital-types` / `catalog-labels` sont eux-mêmes
 * sans I/O) : le module reste testable directement par `node --test`.
 */

import { DIGITAL_REGIONS } from "./digital-types.ts";
import { REGION_NAMES } from "./catalog-labels.ts";

/**
 * Marques mises en tête de synchro, dans cet ordre.
 *
 * Ce sont celles que les clients cherchent : elles doivent TOUJOURS être
 * synchronisées, quel que soit le plafond de catégories.
 */
export const PRIORITY_BRANDS = [
  "playstation",
  "steam",
  "xbox",
  "roblox",
  "google play",
  "itunes",
  "apple",
  "nintendo",
  "amazon",
  "netflix",
  "spotify",
  "epic games",
  "fortnite",
  "free fire",
  "pubg",
  "mobile legends",
  "razer gold",
  "battlenet",
  "blizzard",
  "riot",
  "valorant",
  "minecraft",
  "discord",
  "paysafecard",
  "binance",
  "uber",
] as const;

/**
 * Normalise un texte pour la comparaison de marques : casse, accents et
 * séparateurs supprimés. « Google Play (US) », « GooglePlay » et
 * « google-play » donnent tous « googleplayus » / « googleplay ».
 */
export function normalizeBrandText(value: string): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

/** Rang de priorité d'une catégorie (0 = à synchroniser en premier). */
export function brandPriority(name: string): number {
  const haystack = normalizeBrandText(name);
  for (let index = 0; index < PRIORITY_BRANDS.length; index += 1) {
    const brand = normalizeBrandText(PRIORITY_BRANDS[index]);
    if (brand && haystack.includes(brand)) return index;
  }
  return PRIORITY_BRANDS.length;
}

/**
 * Fenêtre minimale réservée aux catégories HORS marques prioritaires quand
 * les prioritaires saturent le plafond.
 *
 * Panne constatée en production (30/11/2026) : les trois familles listent
 * des centaines de variantes de marques prioritaires (Free Fire ×16,
 * Mobile Legends ×13, PlayStation ×60…) — toutes toujours sélectionnées.
 * Dès que leur nombre dépasse le plafond (80), la fenêtre glissante tombait
 * à zéro et la longue traîne (jeux de niche, cartes régionales exotiques)
 * n'entrait JAMAIS dans la boutique : `remaining = max(0, cap − prioritaires)`
 * valait 0 à chaque passe. Ce plancher garantit qu'un lot du reste est au
 * moins TENTÉ à chaque passe (après les prioritaires, donc sans jamais les
 * priver) ; la rotation n'avance que sur les catégories réellement traitées.
 */
export const REST_WINDOW_FLOOR = 40;

/**
 * Position de reprise de la fenêtre glissante sur le reste.
 *
 * N'avance que du nombre de catégories du reste RÉELLEMENT traitées : une
 * fenêtre reportée faute de budget de temps est retentée à la passe
 * suivante au lieu d'être perdue pour un tour complet de rotation.
 *
 * @param restStart    position de départ de la fenêtre dans le reste
 * @param processedRest nombre de catégories du reste traitées à cette passe
 * @param restLength   longueur totale du reste (0 = aucun reste)
 */
export function nextRestOffset(
  restStart: number,
  processedRest: number,
  restLength: number,
): number {
  if (!Number.isFinite(restLength) || restLength <= 0) return 0;
  const start = Number.isFinite(restStart) ? Math.max(0, Math.floor(restStart)) : 0;
  const advance = Number.isFinite(processedRest) ? Math.max(0, Math.floor(processedRest)) : 0;
  return (start + advance) % Math.floor(restLength);
}

/**
 * Choisit les catégories à détailler :
 *   1. TOUTES les catégories des marques prioritaires, triées par marque
 *      (l'ordre de la liste API est conservé dans chaque marque) — le
 *      plafond ne s'applique JAMAIS aux prioritaires, sinon les variantes
 *      régionales classées en dernier (« Google Play (US) » en ordre
 *      alphabétique) ne seraient jamais synchronisées ;
 *   2. puis une FENÊTRE GLISSANTE sur le reste, bornée par `cap`, pour
 *      couvrir progressivement tout le catalogue sans dépasser le budget
 *      d'appels.
 *
 * @param offset position de départ dans le reste (reprise au passage suivant)
 * @returns les catégories retenues, la position suivante et les compteurs
 *   permettant à l'appelant de ne faire avancer la rotation que sur les
 *   catégories du reste réellement traitées (`nextRestOffset`)
 */
export interface SelectionResult<T> {
  /** Catégories retenues (prioritaires d'abord, puis fenêtre du reste). */
  selected: T[];
  /** Position suivante SI toute la fenêtre est traitée (comportement historique). */
  nextOffset: number;
  /** Nombre de catégories prioritaires dans `selected`. */
  priorityCount: number;
  /** Position de départ de la fenêtre dans le reste. */
  restStart: number;
  /** Nombre de catégories du reste retenues par la fenêtre. */
  restTaken: number;
  /** Longueur totale du reste (0 = aucun reste hors prioritaires). */
  restLength: number;
}

export function selectCategories<T>(
  items: T[],
  nameOf: (item: T) => string,
  cap: number,
  offset: number,
): SelectionResult<T> {
  const priority: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    if (brandPriority(nameOf(item)) < PRIORITY_BRANDS.length) priority.push(item);
    else rest.push(item);
  }
  // Tri stable par marque : chaque marque prioritaire est entièrement
  // retenue, dans l'ordre des marques prioritaires.
  priority.sort((a, b) => brandPriority(nameOf(a)) - brandPriority(nameOf(b)));

  const selected: T[] = [...priority];

  if (rest.length === 0) {
    return {
      selected,
      nextOffset: 0,
      priorityCount: priority.length,
      restStart: 0,
      restTaken: 0,
      restLength: 0,
    };
  }

  // Fenêtre glissante sur le reste : dans la limite restante du plafond ;
  // si les prioritaires saturent le plafond (cas des trois familles depuis
  // le 30/11/2026), une fenêtre minimale reste réservée au reste
  // (REST_WINDOW_FLOOR) — sinon la longue traîne n'entrait jamais.
  const headroom = cap - selected.length;
  const remaining = headroom > 0 ? headroom : REST_WINDOW_FLOOR;
  const start = Math.max(0, Math.floor(offset)) % rest.length;
  const taken: T[] = [];
  for (let index = 0; index < Math.min(remaining, rest.length); index += 1) {
    taken.push(rest[(start + index) % rest.length]);
  }
  return {
    selected: [...selected, ...taken],
    nextOffset: (start + taken.length) % rest.length,
    priorityCount: priority.length,
    restStart: start,
    restTaken: taken.length,
    restLength: rest.length,
  };
}

/* ----------------- Région dérivée du nom de catégorie fournisseur ----------------- */

/**
 * Codes de région reconnus : les zones du domaine (`DIGITAL_REGIONS`) et les
 * codes bilingues partagés avec le bot et la Mini App (`REGION_NAMES`).
 *
 * Le fournisseur met la région à la FIN du nom de catégorie (« Blood Strike
 * (Mena) », « PlayStation (US) », « Netflix GLOBAL »), mais colle aussi des
 * QUALIFICATIFS commerciaux (« PUBG Mobile (Fast) », « (Plus) ») : sans
 * garde, « (Fast) » deviendrait une région « FAST » affichée telle quelle.
 */
const KNOWN_REGION_CODES: ReadonlySet<string> = new Set([
  ...DIGITAL_REGIONS.map((code) => code.toUpperCase()),
  ...Object.keys(REGION_NAMES).map((code) => code.toUpperCase()),
]);

/**
 * Extrait la région d'un libellé de catégorie fournisseur :
 * « PlayStation (US) » → « US », « Netflix GLOBAL » → « GLOBAL »,
 * « Blood Strike (Mena) » → « MENA ». `null` quand le nom ne porte pas de
 * région connue (le mappeur retombe alors sur « GLOBAL »).
 */
export function regionFromCategoryName(name: string): string | null {
  const match = /\(([A-Za-z]{2,4})\)\s*$/.exec(name.trim());
  if (match) {
    const code = match[1].toUpperCase();
    // « (Fast) », « (Plus) »… : qualificatif commercial, pas une région.
    return KNOWN_REGION_CODES.has(code) ? code : null;
  }
  if (/\bGLOBAL\b/i.test(name)) return "GLOBAL";
  return null;
}

/**
 * Répare les COPIES STOCKÉES antérieures au correctif « région des
 * recharges » : `mapTopupCategory` forçait « GLOBAL » sur toutes les fiches
 * `game_topup`, alors que le nom de catégorie porte la région réelle
 * (« Blood Strike (Mena) »). La synchro est tournante : sans réparation à la
 * lecture, des fiches restaient « GLOBAL » des jours après déploiement.
 *
 * Ne touche qu'une fiche recharge ENTIÈREMENT « GLOBAL » (métadonnées ET
 * tous les montants) dont le nom porte une région connue — jamais une fiche
 * déjà correcte, une fiche d'une autre famille, ni un qualificatif
 * commercial (« PUBG Mobile (Fast) » reste mondial).
 */
export function healStoredTopupRegion<
  T extends {
    kind: string;
    platform: string;
    regions: string[];
    denominations: { region: string }[];
  },
>(product: T): T {
  const namedRegion =
    product.kind === "game_topup" ? regionFromCategoryName(product.platform) : null;
  if (
    namedRegion &&
    product.denominations.length > 0 &&
    product.denominations.every((denomination) => denomination.region.toUpperCase() === "GLOBAL") &&
    product.regions.every((region) => region.toUpperCase() === "GLOBAL")
  ) {
    return {
      ...product,
      regions: [namedRegion],
      denominations: product.denominations.map((denomination) => ({
        ...denomination,
        region: namedRegion,
      })),
    };
  }
  return product;
}
