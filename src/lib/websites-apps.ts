// Données de la page « sites & apps » (/creation-sites), refonte éditoriale.
//
// Le dossier de refonte (Google Drive « redesign page website creation mon site »)
// présente une page unique : vitrine de sites, intermèdes de marque, galerie
// filtrable, applications à venir puis estimateur de prix. Ce module traduit le
// catalogue du site (démos, applications) en objets serialisables pour le
// composant client, avec la catégorie et le nom court utilisés par la maquette.

import { getDemoPreview } from "@/lib/preview-manifest";
import type { Demo, UpcomingCatalogItem } from "@/lib/site-types";

export type ShowcaseCat =
  | "beauty"
  | "fashion"
  | "food"
  | "home"
  | "tech"
  | "kids";

export interface ShowcaseDemo {
  slug: string;
  nameAr: string;
  nameEn: string;
  kindAr: string;
  kindEn: string;
  cat: ShowcaseCat;
  img: string;
  mobile?: string;
  altAr: string;
  altEn: string;
}

export interface ShowcaseApp {
  id: string;
  nameAr: string;
  nameEn: string;
  lineAr: string;
  lineEn: string;
  featuresAr: string[];
  featuresEn: string[];
}

/** Catégorie de la maquette par démo (filtre de la galerie). */
export const DEMO_CAT: Record<string, ShowcaseCat> = {
  "elara-maison-beaute": "beauty",
  "argima-maison-beaute": "beauty",
  "la-dolce-maison": "beauty",
  "hala-perfumes": "beauty",
  "fashion-2": "fashion",
  "boutique-vetements-orientales": "fashion",
  "myphone-tripoli": "tech",
  "tripo-teck-outillage": "tech",
  "al-manhaj-company": "tech",
  "tulin-magazin": "home",
  "maison-tripoli-meubles": "home",
  "alssadaka-sanitary": "home",
  "toy-store-tripoly": "kids",
  "al-bay-family-restaurant": "food",
  "pizzeria-forno-tripoli": "food",
};

/** Nom court des applications, tel que la maquette les affiche sur le téléphone. */
export const APP_SHORT_NAMES: Record<string, { ar: string; en: string }> = {
  "nukhba-clinic-app": { ar: "كلينك", en: "Clinic" },
  "nukhba-shop-app": { ar: "شوب", en: "Shop" },
  "nukhba-food-order": { ar: "فود", en: "Food" },
  "nukhba-pilot-app": { ar: "بايلوت", en: "Pilot" },
  "nukhba-cloud-pos": { ar: "كاش", en: "POS" },
  "nukhba-whatsapp-crm": { ar: "واتساب", en: "WhatsApp" },
  "nukhba-medsuite": { ar: "ميد", en: "Med" },
  "nukhba-digital-kits": { ar: "كيتس", en: "Kits" },
};

/** « Maison Tripoli — Luxury Furniture » → « Maison Tripoli ». */
function shortTitle(title: string): string {
  return title.split(/\s+[—–]\s+/)[0].trim() || title.trim();
}

export function toShowcaseDemo(demo: Demo): ShowcaseDemo {
  const desktop = getDemoPreview(demo, "desktop");
  const mobile = getDemoPreview(demo, "mobile");
  return {
    slug: demo.slug,
    nameAr: shortTitle(demo.title),
    nameEn: shortTitle(demo.titleEn),
    kindAr: demo.sectorAr,
    kindEn: demo.sectorEn,
    cat: DEMO_CAT[demo.slug] ?? "home",
    img: desktop.src,
    mobile: mobile.src && mobile.src !== desktop.src ? mobile.src : undefined,
    altAr: demo.imageAltAr || `${demo.title} — ${demo.sectorAr}`,
    altEn: demo.imageAltEn || `${demo.titleEn} — ${demo.sectorEn}`,
  };
}

export function toShowcaseApps(
  items: ReadonlyArray<UpcomingCatalogItem>,
): ShowcaseApp[] {
  return items.map((item) => {
    const short = APP_SHORT_NAMES[item.slug];
    return {
      id: item.id,
      nameAr: short?.ar ?? shortTitle(item.titleAr),
      nameEn: short?.en ?? shortTitle(item.titleEn),
      lineAr: item.categoryAr,
      lineEn: item.categoryEn,
      featuresAr: item.featuresAr.slice(0, 3),
      featuresEn: item.featuresEn.slice(0, 3),
    };
  });
}
