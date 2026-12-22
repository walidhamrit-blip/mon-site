/**
 * Deux univers sous une marque mère (« endorsed brand ») :
 *
 * - `store`  : Nokhba Store — cartes cadeaux, clés de jeux, recharges.
 *              Public B2C, achat rapide, identité gaming (palette du visiteur).
 * - `studio` : Nokhba Studio — création de sites et d'applications.
 *              Public B2B, décision réfléchie, identité sobre (encre + or).
 * - `hub`    : la marque Nokhba elle-même (accueil, contact, pages légales,
 *              paiement). Identité sobre, oriente vers les deux univers.
 *
 * Les URL ne changent pas (aucun risque SEO) : l'univers est déduit du chemin.
 * C'est la seule source de vérité pour la navigation, le pied de page, le
 * style (`data-universe` sur `.public-shell`) et les données structurées.
 * Voir docs/architecture-deux-univers.md.
 */

export type Universe = "store" | "studio" | "hub";

/** Préfixes de chemin propres à chaque univers (les autres pages sont `hub`). */
export const universePrefixes: Record<Exclude<Universe, "hub">, readonly string[]> = {
  store: ["/codes"],
  studio: [
    "/creation-sites",
    "/demos",
    "/pricing",
    "/services",
    "/sectors",
    "/abonnements",
    "/audit",
    "/badge",
    "/livraison",
    "/apps",
    "/products",
    "/compare",
    "/blog",
  ],
};

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Déduit l'univers d'un chemin public (`/en/...` est traité comme sa version arabe). */
export function universeForPath(pathname: string | null | undefined): Universe {
  let path = (pathname ?? "/").split(/[?#]/)[0] || "/";
  if (path === "/en" || path.startsWith("/en/")) path = path.slice(3) || "/";
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (universePrefixes.store.some((prefix) => matchesPrefix(path, prefix))) return "store";
  if (universePrefixes.studio.some((prefix) => matchesPrefix(path, prefix))) return "studio";
  return "hub";
}

export interface UniverseLink {
  href: string;
  ar: string;
  en: string;
  /** Rubrique annoncée, pas encore ouverte (badge « قريباً / Soon »). */
  soon?: boolean;
}

export interface UniverseBrand {
  /** Nom de la sous-marque affiché à côté du logo. */
  nameAr: string;
  nameEn: string;
  /** Mention sous le nom (`{city}` est remplacé par la ville du marché). */
  taglineAr: string;
  taglineEn: string;
  /** Destination du logo : l'accueil de l'univers. */
  home: string;
}

export const universeBrands: Record<Universe, UniverseBrand> = {
  hub: {
    nameAr: "نخبة",
    nameEn: "Nokhba",
    taglineAr: "{city} · خدمات رقمية",
    taglineEn: "{city} · Digital services",
    home: "/",
  },
  store: {
    nameAr: "متجر نخبة",
    nameEn: "Nokhba Store",
    taglineAr: "بطاقات · مفاتيح ألعاب · شحن",
    taglineEn: "Cards · game keys · top-ups",
    home: "/codes",
  },
  studio: {
    nameAr: "استوديو نخبة",
    nameEn: "Nokhba Studio",
    taglineAr: "{city} · مواقع وتطبيقات",
    taglineEn: "{city} · Websites & apps",
    home: "/creation-sites",
  },
};

/** Menus propres aux deux univers (le `hub` garde `primaryNavigation`). */
export const universeNavigation: Record<Exclude<Universe, "hub">, readonly UniverseLink[]> = {
  store: [
    { href: "/codes", ar: "المتجر", en: "Store" },
    { href: "/codes/category/gift_card", ar: "بطاقات هدايا", en: "Gift cards" },
    { href: "/codes/category/software_key", ar: "مفاتيح ألعاب وبرامج", en: "Game & software keys" },
    { href: "/codes/category/game_topup", ar: "شحن الألعاب", en: "Top-ups" },
    { href: "/codes/category/subscription_code", ar: "اشتراكات", en: "Subscriptions" },
  ],
  studio: [
    // Deux catégories non chevauchantes (refonte 2026-12-21) : création
    // complète de sites & applications, puis services à la carte. Les
    // applications restent une sous-offre de la première (page /apps liée
    // depuis la carte création et le pied de page), pas une porte à part.
    { href: "/creation-sites", ar: "إنشاء المواقع والتطبيقات", en: "Websites & apps" },
    { href: "/services", ar: "خدمات الإنشاء", en: "Creation services" },
    { href: "/demos", ar: "النماذج", en: "Examples" },
    { href: "/pricing", ar: "الأسعار", en: "Pricing" },
    { href: "/contact", ar: "تواصل معنا", en: "Contact" },
  ],
};

/** Action principale de l'en-tête : une seule, adaptée à l'intention du visiteur. */
export const universePrimaryAction: Record<Universe, UniverseLink> = {
  hub: { href: "/creation-sites#lead-form", ar: "طلب عرض", en: "Get quote" },
  studio: { href: "/creation-sites#lead-form", ar: "طلب عرض", en: "Get quote" },
  store: { href: "/codes/commande", ar: "تتبع طلبي", en: "Track my order" },
};

/**
 * Barre de marque : l'endossement « un service Nokhba », visible partout.
 * Même ordre que le menu principal : sites et applications, puis produits
 * numériques.
 */
export const universeSwitcher: readonly (UniverseLink & { universe: Universe })[] = [
  { universe: "hub", href: "/", ar: "نخبة", en: "Nokhba" },
  { universe: "studio", href: "/creation-sites", ar: "مواقع وتطبيقات", en: "Websites & apps" },
  { universe: "store", href: "/codes", ar: "منتجاتنا الرقمية", en: "Our digital products" },
];

/**
 * Univers qui suivent la palette choisie par le visiteur.
 *
 * Depuis la mission « thèmes sur tout le Studio », les huit palettes
 * s'appliquent partout : accueil, Studio, pages de prestations et boutique.
 * La palette signature (cyber-violet) conserve l'identité papier/encre du
 * Studio ; les autres repeignent réellement la coque.
 */
export function universeUsesVisitorPalette(_universe: Universe): boolean {
  return true;
}

/** Données structurées « agence » (ProfessionalService, catalogue d'offres) : hors boutique. */
export function universeShowsAgencySchema(universe: Universe): boolean {
  return universe !== "store";
}
