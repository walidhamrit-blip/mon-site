import type { Faq } from "./site-types";

export interface NavigationItem {
  href: string;
  ar: string;
  en: string;
  /** Rubrique annoncée mais pas encore ouverte (badge « قريباً / Soon »). */
  soon?: boolean;
  /** Sous-rubriques affichées dans un sous-menu (et en liste sur mobile). */
  children?: readonly { href: string; ar: string; en: string }[];
}

/**
 * Deux grandes catégories de services, non chevauchantes (refonte accueil
 * 2026-12-21, inspirée de Panda Design) :
 *
 * 1. « Création de sites & applications » (/creation-sites) — le projet
 *    complet, de l'idée au lancement : site vitrine, boutique en ligne,
 *    application web/mobile (annoncée, bientôt). Exemples, prix publiés,
 *    devis gratuit.
 * 2. « Services de création à la carte » (/services) — la mission ponctuelle
 *    à périmètre fixe : restyle, nouvelle section, landing page, identité
 *    visuelle, slides, correctifs. Prix publié, livraison rapide.
 *
 * Les applications ne forment plus une porte à part : elles sont une
 * sous-offre de la catégorie 1 (page /apps conservée, liée depuis la carte
 * création et le pied de page). La boutique (/codes) n'est plus une
 * catégorie de l'accueil : elle reste accessible via le menu, mais sur la
 * page d'accueil elle n'apparaît qu'en tout dernier, comme un simple lien
 * « Nos produits numériques ».
 */
export const primaryNavigation: readonly NavigationItem[] = [
  { href: "/", ar: "الرئيسية", en: "Home" },
  { href: "/creation-sites", ar: "إنشاء المواقع والتطبيقات", en: "Websites & apps" },
  { href: "/services", ar: "خدمات الإنشاء", en: "Creation services" },
  {
    href: "/codes",
    ar: "منتجاتنا الرقمية",
    en: "Our digital products",
    children: [
      { href: "/codes/category/gift_card", ar: "بطاقات هدايا", en: "Gift cards" },
      { href: "/codes/category/software_key", ar: "مفاتيح ألعاب وبرامج", en: "Game & software keys" },
      { href: "/codes/category/game_topup", ar: "شحن الألعاب", en: "Game top-ups" },
      { href: "/codes/category/subscription_code", ar: "اشتراكات", en: "Subscriptions" },
    ],
  },
  { href: "/contact", ar: "تواصل معنا", en: "Contact" },
];

// Legacy ?kind= facets stay supported; SEO categories live under /codes/category/[kind].
// The supplier classifies game keys and software together as software_key.
export const storeCategories = [
  { kind: "all", ar: "الكل", en: "All products" },
  { kind: "gift_card", ar: "بطاقات هدايا", en: "Gift cards" },
  { kind: "software_key", ar: "مفاتيح ألعاب وبرامج", en: "Game & software keys" },
  { kind: "game_topup", ar: "شحن الألعاب", en: "Game top-ups" },
  { kind: "subscription_code", ar: "اشتراكات", en: "Subscriptions" },
] as const;

export const homeFaqs: Faq[] = [
  { qAr: "ماذا تقدم نخبة؟", qEn: "What does Nukhba offer?", aAr: "خدمات إنشاء رقمية بمسارين واضحين: إنشاء مواقع وتطبيقات كاملة لنشاطك، وخدمات إنشاء حسب الطلب بنطاق ثابت وسعر معلن. متجر المنتجات الرقمية (بطاقات ومفاتيح وشحن) خدمة مستقلة تجدها في نهاية هذه الصفحة.", aEn: "Digital creation services with two clear paths: complete websites and apps for your business, and à la carte creation services with a fixed scope and published price. The digital products shop (cards, keys, top-ups) is a separate service, linked at the end of this page." },
  { qAr: "ما الفرق بين إنشاء موقع وخدمة حسب الطلب؟", qEn: "What is the difference between website creation and an à la carte service?", aAr: "إنشاء موقع يعني مشروعاً كاملاً: تختار نموذجاً من المعرض ويُخصص بمحتواك حتى الإطلاق. الخدمة حسب الطلب مهمة واحدة محددة: إعادة تصميم، قسم جديد، صفحة هبوط، هوية بصرية، شرائح أو إصلاح — بنطاق وسعر وتسليم متفق عليها مسبقاً.", aEn: "Website creation is a complete project: you choose a model from the gallery and it is personalized with your content up to launch. An à la carte service is one defined mission: restyle, new section, landing page, branding, slides or fixes — with an agreed scope, price and delivery." },
  { qAr: "كيف أبدأ؟", qEn: "How do I start?", aAr: "اختر المسار المناسب، راجع الأمثلة والأسعار، ثم اطلب عرض سعر مجانياً. نراجع النطاق والتكلفة معك قبل بدء أي مشروع.", aEn: "Choose the right path, review the examples and prices, then request a free quote. We review the scope and cost with you before starting any project." },
];
