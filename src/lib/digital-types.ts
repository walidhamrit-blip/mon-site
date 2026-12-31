/**
 * Catalogue digital — codes logiciels, cartes cadeaux gaming, recharges.
 *
 * Ce module définit le DOMAINE, indépendamment du stockage et de
 * l'affichage. Il est le contrat entre :
 *  - la base de données (`src/db/schema.ts` + DDL `ensureSchema`) ;
 *  - l'API publique (`/api/digital/products`) ;
 *  - l'admin (`/admin/digital`) ;
 *  - la vitrine publique (`/codes`).
 *
 * Choix structurants pour une boutique de codes :
 *  - la devise de référence est l'USD (celle facturée par la passerelle) ;
 *  - chaque « dénomination » porte sa RÉGION (« global », « US », « EU »…) :
 *    une carte Steam européenne n'est pas interchangeable avec une carte
 *    américaine, et une erreur de région est le premier motif de litige ;
 *  - le statut `coming_soon` permet de publier la fiche avant l'ouverture
 *    des ventes (le catalogue vit, la caisse n'existe pas encore).
 */

// Libellés de région partagés avec le bot et la Mini App (`catalog-labels`
// est un module pur, sans import Node/Next — importable par `node --test`).
import { regionName } from "./catalog-labels.ts";

/** Nature du produit digital. */
export const DIGITAL_KINDS = [
  /** Code d'activation logiciel (licence, abonnement, clé permanente). */
  "software_key",
  /** Carte cadeau (Steam, PlayStation, Amazon, Google Play…). */
  "gift_card",
  /** Recharge de monnaie de jeu (Robux, V-Bucks, Coins…). */
  "game_topup",
  /** Code d'abonnement (streaming, musique, cloud, VPN…). */
  "subscription_code",
] as const;

export type DigitalKind = (typeof DIGITAL_KINDS)[number];

/**
 * Libellés lisibles d'un type de produit (admin + filtres publics).
 * Le libellé « fr » sert au panneau d'administration, qui est en français.
 */
export const DIGITAL_KIND_LABELS: Record<
  DigitalKind,
  { ar: string; en: string; fr: string }
> = {
  software_key: { ar: "كود برمجي", en: "Software key", fr: "Code logiciel" },
  gift_card: { ar: "بطاقة هدايا", en: "Gift card", fr: "Carte cadeau" },
  game_topup: { ar: "شحن ألعاب", en: "Game top-up", fr: "Recharge de jeu" },
  subscription_code: {
    ar: "كود اشتراك",
    en: "Subscription code",
    fr: "Code d'abonnement",
  },
};

/**
 * Mode de livraison d'une fiche.
 *  - `manual` : le client paie, l'agence achète le code dans le tableau
 *    Reloadly puis le transmet (aucun débit automatique) ;
 *  - `auto`   : achat et livraison automatiques dès le paiement confirmé
 *    (nécessite un produit Reloadly relié à la fiche).
 */
export const DIGITAL_FULFILLMENTS = ["manual", "auto"] as const;
export type DigitalFulfillment = (typeof DIGITAL_FULFILLMENTS)[number];

/** Cycle de vie d'une fiche du catalogue. */
export const DIGITAL_STATUSES = ["draft", "coming_soon", "available", "archived"] as const;

export type DigitalStatus = (typeof DIGITAL_STATUSES)[number];

export const DIGITAL_STATUS_LABELS: Record<
  DigitalStatus,
  { ar: string; en: string; fr: string }
> = {
  draft: { ar: "مسودة", en: "Draft", fr: "Brouillon" },
  coming_soon: { ar: "قريباً", en: "Coming soon", fr: "Bientôt disponible" },
  available: { ar: "متاح", en: "Available", fr: "Disponible" },
  archived: { ar: "مؤرشف", en: "Archived", fr: "Archivé" },
};

/**
 * Régions de vente reconnues.
 *
 * `global` = valable partout. Les autres sont les zones d'un code-carte
 * classique (PlayStation, Xbox, Nintendo, Amazon, Google Play…).
 */
export const DIGITAL_REGIONS = [
  "global",
  "US",
  "CA",
  "UK",
  "EU",
  "TR",
  "SA",
  "AE",
  "EG",
  "LY",
  "MA",
  "DZ",
  "TN",
] as const;

export type DigitalRegion = (typeof DIGITAL_REGIONS)[number];

/**
 * Libellé lisible et COMPACT d'une région — badges de cartes, puces de
 * filtres, lignes de montants et noms structurés SEO.
 *
 * Les codes du switch restent compacts (le test `digital-seo.test.mjs`
 * fige « Free Fire (MENA) » et « Free Fire (Europe) » dans les noms SEO) ;
 * tout autre code retombe sur `regionName` (`catalog-labels.ts`), le nom
 * partagé avec le bot et la Mini App. Plus aucun code de zone ne s'affiche
 * brut (« MENA », « LATAM », « FR »…) : ils ont tous un libellé ar/EN.
 */
export function regionLabel(region: string, locale: "ar" | "en"): string {
  const value = String(region ?? "").trim();
  switch (value.toUpperCase()) {
    case "GLOBAL":
      // Unifié avec le bot et la Mini App (« عالمية », forme consacrée pour
      // une version/une carte — l'ancien « عالمي » créait deux graphies).
      return locale === "ar" ? "عالمية" : "Global";
    case "MENA":
      // Zone standard du gaming (Free Fire MENA, PUBG MENA, Blood Strike
      // MENA…) : « MENA » reste le libellé attendu, même en arabe.
      return "MENA";
    case "CIS":
      // Zone Steam/jeux (« Steam Wallet CIS ») : compacte pour les badges.
      return locale === "ar" ? "روسيا والدول المستقلة" : "CIS";
    case "ROW":
      return locale === "ar" ? "باقي العالم" : "ROW";
    case "US":
      return locale === "ar" ? "الولايات المتحدة" : "United States";
    case "CA":
      return locale === "ar" ? "كندا" : "Canada";
    case "UK":
      return locale === "ar" ? "المملكة المتحدة" : "United Kingdom";
    case "EU":
      return locale === "ar" ? "أوروبا" : "Europe";
    case "TR":
      return locale === "ar" ? "تركيا" : "Türkiye";
    case "SA":
      return locale === "ar" ? "السعودية" : "Saudi Arabia";
    case "AE":
      return locale === "ar" ? "الإمارات" : "UAE";
    case "EG":
      return locale === "ar" ? "مصر" : "Egypt";
    case "LY":
      return locale === "ar" ? "ليبيا" : "Libya";
    case "MA":
      return locale === "ar" ? "المغرب" : "Morocco";
    case "DZ":
      return locale === "ar" ? "الجزائر" : "Algeria";
    case "TN":
      return locale === "ar" ? "تونس" : "Tunisia";
    default:
      return regionName(value, locale);
  }
}

/**
 * Zones fermées d'une fiche — VIDE dès que `global` est annoncé.
 *
 * Un code PlayStation « US » ne s'active que sur un compte américain : c'est
 * la cause n°1 des litiges sur les cartes cadeaux. Mais une fiche qui annonce
 * aussi `global` n'est pas régionale (Steam, PlayStation, Xbox, Amazon) :
 * afficher un avertissement « carte régionale » y serait faux et ferait fuir
 * le client. On ne renvoie donc des zones que pour une fiche **strictement**
 * régionale.
 */
export function regionalOnlyRegions(regions: readonly string[] | null | undefined): string[] {
  const all = (regions ?? [])
    .map((region) => String(region ?? "").trim().toUpperCase())
    .filter((region) => region !== "");
  if (all.length === 0) return [];
  if (all.includes("GLOBAL")) return [];
  return Array.from(new Set(all));
}

/** Vrai si la fiche est vendue uniquement dans une ou plusieurs zones fermées. */
export function isRegionalOnly(regions: readonly string[] | null | undefined): boolean {
  return regionalOnlyRegions(regions).length > 0;
}

/**
 * Une dénomination vendable : « 50 $ », « 500 Robux », « 1 mois »…
 * Chaque dénomination a son prix de vente en USD et sa région.
 */
export interface DigitalDenomination {
  /** Identifiant stable (sert de clé côté admin et côté API). */
  id: string;
  /** Libellé affiché sur la carte (« $10 », « 500 Robux »). */
  label: string;
  /** Valeur faciale communiquée à l'utilisateur (« 10 USD »). */
  faceValue: string;
  /** Région de validité du code. */
  region: string;
  /** Prix de vente en USD (devise de facturation). */
  priceUsd: number;
  /** Note facultative (« bon przez région uniquement »). */
  noteAr?: string;
  noteEn?: string;
  /** Disponible à la vente. */
  available: boolean;
  /**
   * Valeur faciale envoyée au fournisseur Reloadly (`unitPrice`), ex. 50
   * pour une carte « 50 USD ». Vide = déduite de `faceValue`.
   */
  reloadlyUnitPrice?: number | null;
  /**
   * Devise de la valeur faciale : « USD » par défaut, « TRY », « EGP »…
   * Une carte de 500 TRY ne vaut pas 500 $ : sans cette devise, l'audit
   * comparerait le prix à un nombre qui n'est pas de l'argent américain.
   */
  faceCurrency?: string | null;
  /**
   * Coût réel en USD lu chez Reloadly pour ce montant (`null` = inconnu).
   * C'est la SEULE base fiable pour une face non-USD.
   */
  supplierCostUsd?: number | null;
  /**
   * Champs demandés par le fournisseur AVANT l'achat (top-ups : identifiant
   * de joueur, serveur…). Une recharge sans `player_id` est refusée : ces
   * champs sont donc saisis à la caisse et transmis au serveur.
   */
  fields?: { key: string; label: string; type: string }[];
  /** Quantité maximale autorisée par le fournisseur pour ce montant. */
  maxQuantity?: number | null;
  /**
   * Quantité minimale d'achat pour atteindre le seuil de commande minimale
   * (1,50 USDT) : le plus petit entier tel que `quantité × prix ≥ 1,50`.
   * `1` = pas de minimum imposé. Calculée par `denominationMinQuantity`.
   */
  minQuantity?: number | null;
  /** Identifiant d'offre chez FazerCards (`offer_id` / `card_id` / `key_id`). */
  supplierOfferId?: string;
}

/** Question / réponse bilingue d'une fiche produit (affichée + FAQPage JSON-LD). */
export interface DigitalProductFaqItem {
  qAr: string;
  aAr: string;
  qEn: string;
  aEn: string;
}

/**
 * Métadonnées et contenus SEO + GEO d'une fiche produit digitale.
 *
 * Tous les champs sont optionnels : lorsqu'un champ est vide ou omis, le site
 * retombe automatiquement sur les générateurs déterministes conformes à
 * l'audit SEO/GEO (A01 région, A02 mode de livraison, A10 offres, A11 faits).
 */
export interface DigitalProductSeo {
  /** Balise <title> personnalisée en arabe (≤ 60 car. recommandé). */
  seoTitleAr?: string;
  /** Balise <title> personnalisée en anglais (≤ 60 car. recommandé). */
  seoTitleEn?: string;
  /** Meta description personnalisée en arabe (≤ 155–160 car. recommandé). */
  seoDescriptionAr?: string;
  /** Meta description personnalisée en anglais (≤ 155–160 car. recommandé). */
  seoDescriptionEn?: string;
  /** Titre H1 & nom structuré Product JSON-LD personnalisé en arabe. */
  h1Ar?: string;
  /** Titre H1 & nom structuré Product JSON-LD personnalisé en anglais. */
  h1En?: string;
  /** Texte alternatif de l'image produit en arabe (≤ 125 car.). */
  imageAltAr?: string;
  /** Texte alternatif de l'image produit en anglais (≤ 125 car.). */
  imageAltEn?: string;
  /** Mots-clés SEO ciblés en arabe. */
  keywordsAr?: string[];
  /** Mots-clés SEO ciblés en anglais. */
  keywordsEn?: string[];
  /** Résumé factuel « Answer-First » GEO pour moteurs IA (ChatGPT, Perplexity, AI Overviews) en arabe. */
  geoSummaryAr?: string;
  /** Résumé factuel « Answer-First » GEO pour moteurs IA en anglais. */
  geoSummaryEn?: string;
  /** Étapes d'utilisation / activation personnalisées en arabe. */
  redeemStepsAr?: string[];
  /** Étapes d'utilisation / activation personnalisées en anglais. */
  redeemStepsEn?: string[];
  /** Questions fréquentes bilingues personnalisées (page + FAQPage JSON-LD). */
  faqs?: DigitalProductFaqItem[];
}

const ARABIC_SCRIPT = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/;

/**
 * Libellé public d'un montant dans la langue active.
 *
 * Les anciennes fiches Spotify déjà enregistrées en base possèdent un
 * `label` arabe (par exemple « 3 أشهر ») mais une `faceValue` anglaise
 * (« 3 months »). En version anglaise on préfère donc la valeur faciale
 * dès que le libellé contient de l'arabe. Cette normalisation côté rendu
 * corrige également les données existantes, sans écraser les modifications
 * faites dans l'administration.
 */
export function denominationLabel(
  denomination: Pick<DigitalDenomination, "label" | "faceValue">,
  locale: "ar" | "en",
): string {
  const label = denomination.label.trim();
  const faceValue = denomination.faceValue.trim();

  if (locale === "en" && ARABIC_SCRIPT.test(label) && faceValue && !ARABIC_SCRIPT.test(faceValue)) {
    return faceValue;
  }

  return label || faceValue;
}

/**
 * Nom d'affichage d'une fiche dans les listes (catalogue site, Mini App).
 *
 * Les fiches importées du fournisseur portent un préfixe de famille
 * (« Game Top-Up — », « شحن لعبة — » — y compris la graphie fautive
 * « شدن لعبٍ — » présente dans le catalogue réel) et un qualificatif
 * opérationnel en fin de nom (« (Auto) », « (Global) », « (MENA) », « (SA) »).
 * Ceux-là vivent dans des champs dédiés (kind, régions) : le nom affiché est
 * donc nettoyé — le badge de région et la famille reprennent l'information.
 */
export function productDisplayName(
  product: { titleAr: string; titleEn: string },
  locale: "ar" | "en",
): string {
  const raw = (locale === "ar" ? product.titleAr : product.titleEn).trim();
  const prefixes = [
    "بطاقة هدايا — ",
    "شحن لعبة — ",
    "شدن لعبٍ — ",
    "مفتاح لعبة — ",
    "كود اشتراك — ",
    "كود برمجي — ",
    "Game Top-Up — ",
    "Gift Card — ",
    "Game Key — ",
    "Subscription Code — ",
    "Software Key — ",
  ];
  let name = raw;
  for (const prefix of prefixes) {
    if (name.startsWith(prefix)) {
      name = name.slice(prefix.length);
      break;
    }
  }
  // Qualificatifs opérationnels en fin de nom : (Auto), (Global), (Fast),
  // (Exclusive), (MENA), (SA), (EU), (IN)… ou leurs équivalents arabes.
  name = name
    .replace(
      /\s*\((?:auto|global|fast|instant|exclusive|worldwide|mena|intl|[A-Z]{2,3})\)\s*$/i,
      "",
    )
    .replace(/\s*\((?:عالمي|عالمية|تلقائي|تلقائية|حصري|حصرية|سريع|فوري)\)\s*$/i, "")
    .trim();
  return name || raw;
}

/** Fiche produit du catalogue digital. */
export interface DigitalProduct {
  /** Identifiant stable (clé primaire en base). */
  id: string;
  /** Slug d'URL — `/codes/<slug>`. */
  slug: string;
  /** Nature du produit. */
  kind: DigitalKind;
  /** Cycle de vie. */
  status: DigitalStatus;
  /** Plateforme / marque (« Steam », « PlayStation », « Roblox »…). */
  platform: string;
  /** Couleur de la carte (hex). */
  color: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  /** Visuel de la carte (URL absolue ou chemin `/...`). */
  image: string;
  /** Régions couvertes par la fiche. */
  regions: string[];
  featuresAr: string[];
  featuresEn: string[];
  /** Note de livraison (« code reçu par e-mail en quelques minutes »). */
  deliveryNoteAr: string;
  deliveryNoteEn: string;
  /** Dénominations vendables. */
  denominations: DigitalDenomination[];
  /** Ordre d'affichage dans le catalogue (secondaire : voir `pinned`). */
  sortOrder: number;
  /**
   * Épingle la fiche en tête de la vitrine et de sa famille.
   *
   * `sortOrder` ne suffit pas : le classement public vient de
   * `sortByDemand()` (priorisation marchande), qui ignore l'ordre d'insertion.
   * Une fiche épinglée passe devant, quel que soit son poids de demande —
   * c'est le seul moyen fiable de mettre une ligne maison (recharge Steam)
   * au-dessus des marques les plus demandées.
   */
  pinned?: boolean;

  /* ---------- Livraison à la commande (Reloadly) ---------- */

  /** Mode de livraison (défaut : `manual`). */
  fulfillment?: DigitalFulfillment;
  /** Identifiant du produit chez Reloadly. */
  reloadlyProductId?: number | null;
  /** Pays du produit Reloadly (ISO 2 lettres). */
  reloadlyCountryCode?: string;
  /**
   * Marge NETTE visée sur cette fiche, en % du prix payé (null = prix
   * saisis à la main). Sert au calcul automatique des prix de vente.
   */
  marginPercent?: number | null;
  /**
   * Frais du fournisseur (`senderFeePercentage`), mémorisés sur la fiche.
   * `null` = inconnus : le contrôle de perte reste prudent.
   */
  supplierFeePercent?: number | null;
  /**
   * Remise du fournisseur (`discountPercentage`), mémorisée sur la fiche.
   * Une remise peut rendre rentable un prix inférieur à la valeur faciale.
   */
  supplierDiscountPercent?: number | null;
  /**
   * Fournisseur qui livre la fiche. Les fiches du catalogue live
   * (`fzr-…`) viennent de FazerCards ; les fiches historiques de la base
   * sont reliées à Reloadly. Ce champ décide de la caisse ET de la route
   * de livraison — jamais d'un préfixe de slug deviné côté navigateur.
   */
  supplier?: DigitalSupplier;
  /** Identifiant de catégorie / jeu chez FazerCards (`category_id` / `game_id`). */
  supplierCategoryId?: string;
  /** Métadonnées et contenus SEO + GEO personnalisés (éditables dans /admin). */
  seo?: DigitalProductSeo;
}

/** Fournisseur de codes d'une fiche. */
export type DigitalSupplier = "fazercards" | "reloadly";

/**
 * Montant minimal d'une facture crypto, en USD.
 *
 * Les passerelles de paiement refusent les factures trop petites (frais
 * réseau supérieurs au montant, minimum par cryptomonnaie). Le catalogue
 * réel contient des articles à 0,81 $ : sans ce garde-fou, le client
 * cliquait « Payer » pour obtenir une erreur après coup. La quantité est
 * donc bornée vers le HAUT pour atteindre ce minimum.
 */
export const MIN_CRYPTO_INVOICE_USD = 1.5;

/**
 * Seuil de commande minimale, en USD/USDT, partagé par tous les moyens de
 * paiement (crypto, carte bancaire, carte téléphonique, paiement manuel).
 * Toute commande doit atteindre au moins ce montant : la quantité minimale
 * d'une dénomination en découle (`denominationMinQuantity`). Réutilise le
 * seuil historique de la facture crypto pour rester cohérent avec l'existant.
 */
export const MIN_DIGITAL_ORDER_USD = MIN_CRYPTO_INVOICE_USD;

/**
 * Quantité minimale d'achat d'une dénomination pour atteindre le seuil de
 * commande minimale (1,50 USDT) : le plus petit entier `q` tel que
 * `q × prix ≥ MIN_DIGITAL_ORDER_USD`.
 *
 *  - prix ≥ seuil            → 1
 *  - prix < seuil            → plafond(seuil / prix) — NON plafonné par la
 *                              quantité maximale : si le minimum dépasse le
 *                              maximum par commande, ce montant ne peut pas
 *                              être commandé seul (jamais de commande < 1,50)
 *  - maxQty = 1 (top-up)     → 1 (offre unique : exception validée)
 *
 * Exemples : 0,10 → 15 · 0,25 → 6 · 0,50 → 3 · 0,75 → 2 · 1,00 → 2 · 1,50 → 1.
 */
export function denominationMinQuantity(priceUsd: number, maxQty = 10): number {
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return 1;
  if (priceUsd >= MIN_DIGITAL_ORDER_USD) return 1;
  // Tolérance 1e-9 : en flottant, 1,5 / 0,1 = 15,000000000000002 → plafond 16
  // au lieu de 15. La tolérance n'enlève rien de réel (les prix sont en cents).
  if (maxQty <= 1) return 1;
  return Math.max(1, Math.ceil(MIN_DIGITAL_ORDER_USD / priceUsd - 1e-9));
}

/**
 * Quantité minimale effective d'une dénomination : valeur persistée/mappée
 * (`minQuantity`) si présente, sinon recalculée depuis le prix unitaire et la
 * quantité maximale (fiches seed servies sans base, anciennes données).
 */
export function effectiveDenominationMinQuantity(
  denomination: Pick<DigitalDenomination, "priceUsd" | "minQuantity" | "maxQuantity">,
): number {
  const maxQty = Math.max(1, Number(denomination.maxQuantity ?? 10) || 10);
  if (maxQty <= 1) return 1;
  const stored = Number(denomination.minQuantity);
  if (Number.isInteger(stored) && stored > 1) return stored;
  return denominationMinQuantity(denomination.priceUsd, maxQty);
}

/** Statuts visibles publiquement (le catalogue public ignore les brouillons). */
export const PUBLIC_DIGITAL_STATUSES: DigitalStatus[] = ["coming_soon", "available"];

/** Fiche « plate » servie par l'API publique (sans notes internes). */
export interface PublicDigitalProduct extends Omit<DigitalProduct, "deliveryNoteAr" | "deliveryNoteEn"> {
  deliveryNoteAr: string;
  deliveryNoteEn: string;
}

/**
 * Calcule le prix d'entrée d'une fiche (en USD) : la dénomination la moins
 * chère disponible. `null` si aucune dénomination n'est vendable.
 *
 * Cache par `WeakMap` : la vitrine calcule ce prix à chaque itération
 * (facettes, filtrage, tri, rendu des cartes) sur jusqu'à 2 000 fiches —
 * sans cache, la même fiche est recomptée des dizaines de fois. Les fiches
 * sont immuables (copie du cache partagé), d'où un cache par référence sans
 * risque de valeurs stales — et sans fuite mémoire (`WeakMap`).
 */
/**
 * Une fiche allégée (projection de grille) ne porte que les montants : c'est
 * tout ce que ces calculs de prix lisent. La signature reste donc structurelle
 * plutôt que liée à `DigitalProduct`, pour servir les deux formes.
 */
type PricedProduct = {
  denominations: readonly { available?: boolean; priceUsd: number }[];
};

const lowestPriceCache = new WeakMap<PricedProduct, number | null>();

export function lowestPriceUsd(product: PricedProduct): number | null {
  const cached = lowestPriceCache.get(product);
  if (cached !== undefined) return cached;
  const prices = product.denominations
    .filter((d) => d.available && Number.isFinite(d.priceUsd) && d.priceUsd > 0)
    .map((d) => d.priceUsd);
  const price = prices.length === 0 ? null : Math.min(...prices);
  lowestPriceCache.set(product, price);
  return price;
}

/** Prix le plus élevé d'une fiche (en USD), ou `null`. */
export function highestPriceUsd(product: PricedProduct): number | null {
  const prices = product.denominations
    .filter((d) => d.available && Number.isFinite(d.priceUsd) && d.priceUsd > 0)
    .map((d) => d.priceUsd);
  if (prices.length === 0) return null;
  return Math.max(...prices);
}

/** Régions effectivement proposées par une fiche (dénominations disponibles). */
export function availableRegions(product: DigitalProduct): string[] {
  const regions = new Set<string>();
  for (const denomination of product.denominations) {
    if (denomination.available) regions.add(denomination.region.toUpperCase());
  }
  for (const region of product.regions) regions.add(region.toUpperCase());
  return Array.from(regions);
}

/**
 * Région à afficher en BADGE de carte : celle du montant le moins cher
 * réellement vendable.
 *
 * `product.regions[0]` n'est pas fiable : des fiches importées gardent
 * « GLOBAL » en métadonnée alors que tous leurs montants vendables sont
 * « MENA » (ou l'inverse) — la variante MENA d'un jeu affichait alors le
 * badge « عالمية » à l'identique de la variante mondiale. Le badge suit donc
 * le prix affiché (« ابتداءً من ») : le montant le moins cher porte SA région.
 */
export function primaryRegionOf(product: {
  regions?: readonly string[] | null;
  denominations?: readonly { available?: boolean; priceUsd?: number; region?: string | null }[] | null;
}): string {
  const sellable = (product.denominations ?? [])
    .filter(
      (denomination) =>
        Boolean(denomination?.available) &&
        Number.isFinite(denomination?.priceUsd) &&
        (denomination?.priceUsd ?? 0) > 0,
    )
    .map((denomination) => ({
      priceUsd: denomination.priceUsd as number,
      region: String(denomination.region ?? "").trim(),
    }))
    .filter((denomination) => denomination.region !== "")
    .sort((a, b) => a.priceUsd - b.priceUsd);
  if (sellable.length > 0) return sellable[0].region;
  const first = (product.regions ?? [])
    .map((region) => String(region ?? "").trim())
    .find(Boolean);
  return first || "GLOBAL";
}

/**
 * Régions affichées comme « disponibles » sur une fiche : celles des
 * montants réellement vendables, `product.regions` en secours (fiche sans
 * montant). Contrairement à `availableRegions` (union, sémantique filtre),
 * une métadonnée « GLOBAL » périmée ne fait PAS apparaître une région
 * qu'aucun montant ne propose — l'acheteur voit ce qu'il peut vraiment
 * acheter, et la légende de couverture (`REGION_NOTES`) reste juste.
 */
export function displayedRegions(product: DigitalProduct): string[] {
  const regions = new Set<string>();
  for (const denomination of product.denominations) {
    if (denomination.available) {
      const region = String(denomination.region ?? "").trim().toUpperCase();
      if (region) regions.add(region);
    }
  }
  if (regions.size > 0) return Array.from(regions);
  return product.regions
    .map((region) => String(region ?? "").trim().toUpperCase())
    .filter(Boolean);
}

/** Slug normalisé : minuscules, tirets, sans accent. */
export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/**
 * Mode de livraison effectif : un produit n'est acheté automatiquement
 * que si la fiche est en `auto` ET qu'un produit Reloadly est relié. Un
 * oubli de mappage retombe donc sur une livraison manuelle — jamais sur
 * un achat au hasard.
 */
export function effectiveFulfillment(product: DigitalProduct): DigitalFulfillment {
  if (product.fulfillment === "auto" && Number(product.reloadlyProductId) > 0) {
    return "auto";
  }
  return "manual";
}

/**
 * Vrai si la fiche peut être vendue en ligne : publiée (`available`) et
 * au moins un montant disponible. Les fiches « bientôt » restent en
 * liste d'attente.
 */
export function isSellable(product: DigitalProduct): boolean {
  return (
    product.status === "available" &&
    product.denominations.some(
      (denomination) =>
        denomination.available &&
        Number.isFinite(denomination.priceUsd) &&
        denomination.priceUsd > 0,
    )
  );
}

/**
 * Valeur faciale (Reloadly `unitPrice`) d'une dénomination : champ dédié
 * s'il est renseigné, sinon premier nombre trouvé dans `faceValue`
 * (« 50 USD », « 500 Robux » → 50 / 500).
 */
export function denominationUnitPrice(denomination: DigitalDenomination): number | null {
  const explicit = Number(denomination.reloadlyUnitPrice);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const match = denomination.faceValue.match(/\d+(?:[.,]\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0].replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
