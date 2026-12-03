/**
 * Mini App Telegram : vitrine visuelle du catalogue, ouverte depuis le bot.
 *
 * Le clavier inline du bot (`/shop`) ne peut afficher que du texte : aucun
 * bouton Telegram ne peut porter une image. La Mini App (`/tg`) comble ce
 * manque : grille de photos par famille, recherche, filtres par marque et
 * jaquettes produits, le tout dans une fenêtre Telegram plein écran.
 *
 * Choix structurants :
 *  - **Même catalogue que le site** : la page lit `getPublicCatalogCached()`.
 *    Aucun produit n'est inventé et aucun prix n'est recalculé ici.
 *  - **Même caisse que le site** : un appui sur un produit ouvre sa fiche
 *    `/codes/<slug>`. Montants, champs acheteur (identifiant joueur…), tous
 *    les moyens de paiement et le recalcul serveur du prix y vivent déjà.
 *    La Mini App ne crée donc aucune commande et ne manipule aucun secret.
 *  - **Charge utile légère** : seuls les champs affichés quittent le serveur
 *    (pas de descriptions, pas de champs internes fournisseur).
 *
 * Module PUR (aucun import Node/Next) : importable par la page serveur, par
 * le composant client et par un test `node --test`.
 */

import { PUBLIC_DIGITAL_STATUSES, type DigitalKind, type DigitalStatus, productDisplayName, primaryRegionOf, regionLabel } from "./digital-types.ts";
import { BRAND_LABELS_AR, regionName, REGION_NOTES } from "./catalog-labels.ts";

/** Chemin public de la Mini App (déclaré dans BotFather / `setChatMenuButton`). */
export const TELEGRAM_MINI_APP_PATH = "/tg";

/** Set and sanitized by proxy; never trust a browser-supplied value. */
export const TELEGRAM_SURFACE_HEADER = "x-nokhba-surface";

/** Origines autorisées à embarquer la Mini App (client Telegram Web). */
export const TELEGRAM_MINI_APP_FRAME_ANCESTORS = [
  "https://web.telegram.org",
  "https://*.telegram.org",
] as const;

/** Script officiel du SDK Telegram Web Apps. */
export const TELEGRAM_WEB_APP_SCRIPT = "https://telegram.org/js/telegram-web-app.js";

export type MiniAppLocale = "ar" | "en";

/** Photo et libellés d'une famille du catalogue. */
export interface MiniAppCategory {
  kind: DigitalKind;
  ar: string;
  en: string;
  /** Visuel local (`public/telegram-mini-app/*.webp`, 400×400). */
  image: string;
  count: number;
}

/** Ce que la grille affiche d'un produit, rien de plus. */
export interface MiniAppProduct {
  slug: string;
  kind: DigitalKind;
  platform: string;
  titleAr: string;
  titleEn: string;
  /** Prix « à partir de » en USD (déjà aligné côté serveur). */
  fromUsd: number;
  /** Jaquette ou visuel admin, `null` = visuel de repli dégradé + initiales. */
  image: string | null;
  /** `cover` = jaquette locale 2:3 plein cadre ; `contain` = visuel admin (ratio inconnu). */
  fit: "cover" | "contain";
  color: string;
  /** Régions de la fiche (jusqu'à 6 : filtres région + badge). */
  regions: string[];
  /**
   * Région affichée en BADGE sur la vignette : celle du montant le moins
   * cher vendable (`primaryRegionOf`) — jamais « GLOBAL » par défaut pour
   * une variante régionale (MENA…) dont tous les montants sont régionaux.
   * Toujours renseignée (« GLOBAL » en dernier repli).
   */
  region: string;
}

/** Photos des familles, dans l'ordre du catalogue du site. */
export const MINI_APP_CATEGORY_IMAGES: Record<string, string> = {
  gift_card: "/telegram-mini-app/gift-card.webp",
  game_topup: "/telegram-mini-app/game-topup.webp",
  software_key: "/telegram-mini-app/software-key.webp",
  subscription_code: "/telegram-mini-app/subscription-code.webp",
};

/** Entrée minimale lue dans le catalogue (sous-ensemble de `DigitalProduct`). */
export interface MiniAppSourceProduct {
  slug: string;
  kind: DigitalKind;
  status: string;
  platform: string;
  color?: string | null;
  titleAr: string;
  titleEn: string;
  regions?: readonly string[] | null;
  denominations: readonly { available: boolean; priceUsd: number; region?: string | null }[];
}

export interface MiniAppCategorySource {
  kind: DigitalKind;
  ar: string;
  en: string;
}

const FALLBACK_COLOR = "#6d5ae6";
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Plus petit prix vendable d'une fiche, ou `null` si rien n'est vendable. */
export function miniAppFromUsd(product: MiniAppSourceProduct): number | null {
  const prices = product.denominations
    .filter((item) => item.available && Number.isFinite(item.priceUsd) && item.priceUsd > 0)
    .map((item) => item.priceUsd);
  return prices.length ? Math.min(...prices) : null;
}

/**
 * Produits affichables : disponibles ET avec au moins un montant vendable.
 * L'ordre reçu est conservé (le serveur passe déjà par `sortByDemand`).
 */
export function buildMiniAppProducts(
  products: readonly MiniAppSourceProduct[],
  visualFor: (product: MiniAppSourceProduct) => { src: string | null; fit: "cover" | "contain" },
): MiniAppProduct[] {
  const items: MiniAppProduct[] = [];
  for (const product of products) {
    // Mêmes statuts publics que le site et le bot (`coming_soon` + `available`).
    if (!PUBLIC_DIGITAL_STATUSES.includes(product.status as DigitalStatus)) continue;
    const fromUsd = miniAppFromUsd(product);
    if (fromUsd === null) continue;
    const visual = visualFor(product);
    // Régions des montants réellement vendables : des fiches importées
    // gardent « GLOBAL » en métadonnée alors que tous leurs montants sont
    // « MENA » (ou l'inverse) — sans fusion, ni les puces de filtre ni la
    // recherche ne voyaient la région réellement vendue.
    const denominationRegions = product.denominations
      .filter((item) => item.available && Number.isFinite(item.priceUsd) && item.priceUsd > 0)
      .map((item) => String(item.region ?? "").trim())
      .filter(Boolean);
    const regions = Array.from(
      new Set([...(product.regions ?? []).filter(Boolean), ...denominationRegions]),
    ).slice(0, 6);
    items.push({
      slug: product.slug,
      kind: product.kind,
      platform: (product.platform ?? "").trim(),
      // Même nom nettoyé que les cartes du site (préfixe de famille +
      // qualificatif de région retirés — le badge porte la région).
      titleAr: productDisplayName(product, "ar") || product.titleAr || product.titleEn,
      titleEn: productDisplayName(product, "en") || product.titleEn || product.titleAr,
      fromUsd: Math.round(fromUsd * 100) / 100,
      image: visual.src,
      fit: visual.src ? visual.fit : "cover",
      color: product.color && HEX_COLOR.test(product.color) ? product.color : FALLBACK_COLOR,
      regions,
      region: primaryRegionOf(product),
    });
  }
  return items;
}

/** Familles avec photo et compteur. Une famille vide n'est pas affichée. */
export function buildMiniAppCategories(
  categories: readonly MiniAppCategorySource[],
  products: readonly MiniAppProduct[],
): MiniAppCategory[] {
  return categories
    .map((category) => ({
      kind: category.kind,
      ar: category.ar,
      en: category.en,
      image: MINI_APP_CATEGORY_IMAGES[category.kind] ?? MINI_APP_CATEGORY_IMAGES.gift_card,
      count: products.filter((product) => product.kind === category.kind).length,
    }))
    .filter((category) => category.count > 0);
}

/** Marques les plus représentées d'une liste (puces de filtre rapide). */
export function topMiniAppBrands(products: readonly MiniAppProduct[], limit = 12): string[] {
  const counts = new Map<string, number>();
  for (const product of products) {
    const brand = miniAppBrandBase(product.platform);
    if (!brand) continue;
    counts.set(brand, (counts.get(brand) ?? 0) + 1);
  }
  return Array.from(counts)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([brand]) => brand);
}

/** Carte de marque d'une famille, pour la navigation catégorie → marque. */
export interface MiniAppBrand {
  name: string;
  count: number;
  /** Jaquette du produit le plus demandé de la marque (ordre serveur). */
  image: string | null;
  color: string;
}

/** Toutes les marques d'une sélection (triées par nombre de produits). */
export function buildMiniAppBrands(products: readonly MiniAppProduct[]): MiniAppBrand[] {
  const groups = new Map<string, { count: number; image: string | null; color: string }>();
  for (const product of products) {
    // Groupe par MARQUE de base (sans région) : « Amazon (AE) » et
    // « Amazon (US) » forment une seule marque « Amazon ».
    const name = miniAppBrandBase(product.platform);
    if (!name) continue;
    const group = groups.get(name);
    if (group) group.count += 1;
    else groups.set(name, { count: 1, image: product.image, color: product.color });
  }
  return Array.from(groups, ([name, group]) => ({ name, ...group })).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
}

/** Intitulé de marque : « بلايستيشن » en arabe, nom d'origine en anglais. */
export function miniAppBrandLabel(brand: string, locale: MiniAppLocale): string {
  if (locale !== "ar") return brand;
  return BRAND_LABELS_AR[brand.trim().toLowerCase()] ?? brand;
}

/**
 * Base de marque : on retire le suffixe de région/store porté par le nom de
 * plateforme (« Amazon (AE) » → « Amazon », « Apex Legends™ (Xbox) » →
 * « Apex Legends™ »). Sans cela, chaque variante régionale devient une
 * « marque » distincte et le bandeau explose en centaines de vignettes —
 * la Mini App Telegram sature et plante.
 */
export function miniAppBrandBase(platform: string): string {
  return (platform ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim();
}

/** Titre de vue marque : « بلايستيشن (PlayStation) » en arabe (les deux lisible). */
export function miniAppBrandHeading(brand: string, locale: MiniAppLocale): string {
  if (locale !== "ar") return brand;
  const ar = BRAND_LABELS_AR[brand.trim().toLowerCase()];
  return ar ? `${ar} (${brand})` : brand;
}

/** Nom d'affichage COMPACT d'une région : « MENA », «عالمية», «السعودية». */
export function miniAppRegionLabel(region: string, locale: MiniAppLocale): string {
  return regionLabel(region, locale);
}

/**
 * Pays couverts par un code de région qui n'est pas un pays (MENA, GLOBAL,
 * EU…) — `null` pour un pays simple. Affiché en légende sous les filtres.
 */
export function miniAppRegionNote(region: string, locale: MiniAppLocale): string | null {
  const note = REGION_NOTES[region.trim().toUpperCase()];
  if (!note) return null;
  return locale === "ar" ? note.ar : note.en;
}

/** Codes de région présents dans une sélection (triés par nombre de produits). */
export function buildMiniAppRegionChips(products: readonly MiniAppProduct[]): string[] {
  const counts = new Map<string, number>();
  for (const product of products) {
    for (const region of product.regions) {
      counts.set(region, (counts.get(region) ?? 0) + 1);
    }
  }
  return Array.from(counts)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([region]) => region);
}

/** Normalise pour la recherche : minuscules, sans accents ni ponctuation. */
export function normalizeMiniAppQuery(value: string): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export interface MiniAppFilter {
  kind: string | null;
  brand: string | null;
  /** Région exacte (`GLOBAL`, `SA`, `MENA`…) ou `null` = toutes. */
  region: string | null;
  query: string;
  /** Seuil de prix : `null` = toutes les prix ; un nombre = `fromUsd < max`. */
  priceMax?: number | null;
}

/** Filtre combiné famille + marque + région + prix + recherche (AR et EN). */
export function filterMiniAppProducts(
  products: readonly MiniAppProduct[],
  filter: MiniAppFilter,
): MiniAppProduct[] {
  const priceMax = filter.priceMax ?? null;
  const terms = normalizeMiniAppQuery(filter.query).split(" ").filter(Boolean);
  return products.filter((product) => {
    if (filter.kind && product.kind !== filter.kind) return false;
    // Filtre par MARQUE de base (sans région), pour que toutes les régions d'une
    // même marque (« Amazon (AE) », « Amazon (US) ») soient rassemblées.
    if (filter.brand && miniAppBrandBase(product.platform) !== filter.brand) return false;
    if (filter.region && !product.regions.includes(filter.region)) return false;
    if (priceMax !== null && !(product.fromUsd < priceMax)) return false;
    if (!terms.length) return true;
    // La recherche couvre aussi les noms de régions en clair
    // («السعودية», «Saudi Arabia», «MENA»…), pas seulement les codes.
    const regionNames = product.regions
      .map((region) => `${regionName(region, "ar")} ${regionName(region, "en")}`)
      .join(" ");
    const haystack = normalizeMiniAppQuery(
      `${product.titleEn} ${product.titleAr} ${product.platform} ${product.regions.join(" ")} ${regionNames}`,
    );
    return terms.every((term) => haystack.includes(term));
  });
}

/** Langue de l'interface : `?lang=` explicite, sinon langue Telegram, sinon défaut du site. */
export function resolveMiniAppLocale(
  explicit: string | null | undefined,
  telegramLanguage: string | null | undefined,
  fallback: MiniAppLocale,
): MiniAppLocale {
  const pick = (value: string | null | undefined): MiniAppLocale | null => {
    const lower = String(value ?? "").toLowerCase();
    if (lower.startsWith("ar")) return "ar";
    if (lower.startsWith("en")) return "en";
    return null;
  };
  return pick(explicit) ?? (telegramLanguage ? (pick(telegramLanguage) ?? "en") : fallback);
}

/** Prix affiché : « $6.06 » (en) ou « 6.06 $ » (ar). */
export function formatMiniAppUsd(value: number, locale: MiniAppLocale): string {
  const amount = (Math.round(value * 100) / 100).toFixed(2);
  return locale === "ar" ? `${amount} $` : `$${amount}`;
}

/** Prix court (pour les puces de filtre) : « $10 » / « 10 $ », sans décimales inutiles. */
export function formatMiniAppPriceShort(value: number, locale: MiniAppLocale): string {
  const amount = Number.isInteger(value) ? String(value) : (Math.round(value * 100) / 100).toString();
  return locale === "ar" ? `${amount} $` : `$${amount}`;
}

/**
 * Tranches de prix du filtre « prix » de la Mini App.
 * Seuils fixes : le client filtre les produits dont le prix « à partir de »
 * est strictement inférieur au seuil. `null` = toutes les prix.
 */
export const MINI_APP_PRICE_THRESHOLDS: readonly number[] = [10, 20, 50, 100];

/** Puces de tranches de prix : « Tout » + chaque seuil. */
export interface MiniAppPriceChip {
  label: string;
  /** `null` = toutes les prix ; un nombre = prix `< max`. */
  max: number | null;
}

/** Puce « Tout » puis une puce par tranche de prix (localisée). */
export function buildMiniAppPriceChips(locale: MiniAppLocale): MiniAppPriceChip[] {
  return [
    { label: locale === "ar" ? "الكل" : "All", max: null },
    ...MINI_APP_PRICE_THRESHOLDS.map((max) => ({
      label: `${locale === "ar" ? "أقل من" : "<"} ${formatMiniAppPriceShort(max, locale)}`,
      max,
    })),
  ];
}

/** Puce de famille du bandeau : « Tout » + chaque famille non vide. */
export interface MiniAppFamilyChip {
  kind: string | null;
  label: string;
  count: number;
  /** Visuel local de la famille (`/telegram-mini-app/*.webp`), `null` pour « Tout ». */
  image: string | null;
}

/** Familles du bandeau (localisées), « Tout » en tête avec le total. */
export function buildMiniAppFamilyChips(
  categories: readonly MiniAppCategory[],
  locale: MiniAppLocale,
): MiniAppFamilyChip[] {
  const total = categories.reduce((sum, category) => sum + category.count, 0);
  return [
    { kind: null, label: locale === "ar" ? "الكل" : "All", count: total, image: null },
    ...categories.map((category) => ({
      kind: category.kind,
      label: locale === "ar" ? category.ar : category.en,
      count: category.count,
      image: category.image,
    })),
  ];
}

/** Initiales du visuel de repli (« Steam Wallet » → « SW »). */
export function miniAppInitials(name: string): string {
  const words = (name ?? "").replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter(Boolean);
  return (words[0]?.[0] ?? "?").toUpperCase() + (words[1]?.[0] ?? "").toUpperCase();
}

/**
 * Lien vers la fiche produit, depuis la Mini App.
 * `utm_source=telegram` permet de mesurer les ventes venues du bot.
 */
export function miniAppProductHref(
  slug: string,
  locale: MiniAppLocale,
  defaultLocale: MiniAppLocale,
): string {
  const params = new URLSearchParams({ utm_source: "telegram", utm_medium: "mini_app" });
  if (locale !== defaultLocale) params.set("lang", locale);
  return `/codes/${encodeURIComponent(slug)}?${params.toString()}`;
}

/**
 * Clients Telegram qui affichent la Mini App dans une <iframe> (Telegram Web).
 * Les fiches du site interdisent l'embarquement (anti-clickjacking) : sur ces
 * clients, la fiche s'ouvre dans un nouvel onglet au lieu de la même vue.
 */
export function miniAppOpensExternally(platform: string | null | undefined): boolean {
  return platform === "weba" || platform === "webk" || platform === "web";
}

/** CSP de la seule route `/tg` : la CSP du site + SDK Telegram + Telegram Web. */
export function telegramMiniAppCsp(baseDirectives: readonly string[]): string {
  return baseDirectives
    .map((directive) => {
      if (directive.startsWith("script-src ")) return `${directive} https://telegram.org`;
      if (directive.startsWith("frame-ancestors ")) {
        return `frame-ancestors 'self' ${TELEGRAM_MINI_APP_FRAME_ANCESTORS.join(" ")}`;
      }
      return directive;
    })
    .join("; ");
}

/** La route est-elle la Mini App (ou une sous-route) ? */
export function isTelegramMiniAppPath(pathname: string): boolean {
  return pathname === TELEGRAM_MINI_APP_PATH || pathname.startsWith(`${TELEGRAM_MINI_APP_PATH}/`);
}
