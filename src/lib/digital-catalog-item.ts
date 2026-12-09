import type { DigitalDenomination, DigitalProduct } from "./digital-types";

/**
 * Fiche allégée pour la **grille de la vitrine** `/codes`.
 *
 * ## Pourquoi cette projection existe
 *
 * `DigitalProduct` porte des contenus éditoriaux complets et bilingues :
 * `descriptionAr`/`descriptionEn`, `featuresAr`/`featuresEn`,
 * `deliveryNoteAr`/`deliveryNoteEn`, et surtout un bloc `seo` qui contient
 * `geoSummaryAr/En`, `redeemStepsAr/En`, `faqs[]`, `keywordsAr/En`…
 *
 * Ces champs n'intéressent QUE la fiche `/codes/<slug>` (rendue côté serveur,
 * qui les lit directement en base). La grille, elle, est un composant client
 * (`DigitalCatalog`) et ne lit que ce que la carte affiche : l'identité de la
 * fiche, son visuel, sa couleur, ses régions et les montants vendables.
 *
 * Or le serveur passait le `DigitalProduct` **entier** au composant client :
 * React sérialise alors ces contenus SEO/GEO pour chaque fiche dans le payload
 * RSC — deux fois (JSON-LD + props) — puis le navigateur les parse et les
 * garde en mémoire. Avec le catalogue fournisseur de production (~280 fiches),
 * cela représente des centaines de kilo-octets de texte invisible, sur la
 * route la plus commerciale du site.
 *
 * La projection ci-dessous réduit la charge utile au strict nécessaire. Elle
 * ne change **aucun** contenu du catalogue : les fiches restent complètes en
 * base et sur leur page dédiée ; seule la charge transmise à la grille client
 * est réduite.
 *
 * ## Ce qui est conservé
 *
 * Tous les champs que `DigitalCatalog` et `digital-store-view` lisent :
 * identité (`id`, `slug`), nature (`kind`, `status`), présentiel
 * (`platform`, `color`, `image`), libellés (`titleAr`, `titleEn`), filtrage et
 * tri (`regions`, `sortOrder`, `pinned`) et les montants (`denominations`).
 *
 * Si un futur composant de la grille a besoin d'un champ supplémentaire, il
 * faut l'ajouter ici — et un test le signalera (voir
 * `scripts/catalog-grid-payload.test.mjs`).
 */
export type DigitalCatalogItem = Pick<
  DigitalProduct,
  | "id"
  | "slug"
  | "kind"
  | "status"
  | "platform"
  | "color"
  | "titleAr"
  | "titleEn"
  | "image"
  | "regions"
  | "denominations"
  | "sortOrder"
  | "pinned"
>;

/**
 * Réduit une fiche complète aux champs affichés par la grille.
 *
 * Les propriétés optionnelles ne sont recopiées **que si elles sont définies** :
 * sérialiser `{ pinned: undefined }` n'ajoute rien d'utile mais alourdit le
 * payload de quelques octets par fiche, multipliés par le nombre de fiches.
 */
export function toCatalogItem(product: DigitalProduct): DigitalCatalogItem {
  const item: DigitalCatalogItem = {
    id: product.id,
    slug: product.slug,
    kind: product.kind,
    status: product.status,
    platform: product.platform,
    color: product.color,
    titleAr: product.titleAr,
    titleEn: product.titleEn,
    image: product.image,
    regions: product.regions,
    denominations: product.denominations.map(toCatalogDenomination),
    sortOrder: product.sortOrder,
  };
  if (product.pinned !== undefined) item.pinned = product.pinned;
  return item;
}

/**
 * Même logique pour les montants : la carte n'affiche que le libellé, la
 * région, le prix et la disponibilité. Les métadonnées fournisseur
 * (`reloadlyUnitPrice`, `supplierCostUsd`, `fields`, `supplierOfferId`…)
 * servent à la caisse, pas à l'affichage — elles restent côté serveur.
 */
export type DigitalCatalogDenomination = Pick<
  DigitalDenomination,
  | "id"
  | "label"
  | "faceValue"
  | "region"
  | "priceUsd"
  | "available"
  | "noteAr"
  | "noteEn"
>;

function toCatalogDenomination(entry: DigitalDenomination): DigitalCatalogDenomination {
  const amount: DigitalCatalogDenomination = {
    id: entry.id,
    label: entry.label,
    faceValue: entry.faceValue,
    region: entry.region,
    priceUsd: entry.priceUsd,
    available: entry.available,
  };
  if (entry.noteAr !== undefined) amount.noteAr = entry.noteAr;
  if (entry.noteEn !== undefined) amount.noteEn = entry.noteEn;
  return amount;
}

/** Projection d'une liste entière (ordre préservé). */
export function toCatalogItems(products: DigitalProduct[]): DigitalCatalogItem[] {
  return products.map(toCatalogItem);
}
