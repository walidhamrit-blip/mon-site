// @ts-check
/**
 * Garde-fou du payload de la grille `/codes`.
 *
 * La vitrine est un composant client : tout ce que le serveur lui passe est
 * sérialisé dans le payload RSC envoyé au navigateur. Passer la fiche
 * `DigitalProduct` entière y ferait entrer les contenus SEO/GEO bilingues
 * (FAQ, résumés, étapes d'activation, mots-clés) que la carte n'affiche
 * jamais — des centaines de kilo-octets de texte invisible à l'échelle du
 * catalogue fournisseur (~280 fiches).
 *
 * Ces tests échouent dès qu'un champ lourd revient dans la projection, ou
 * qu'un champ affiché en est retiré par mégarde.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SOURCE = readFileSync("src/lib/digital-catalog-item.ts", "utf8");
const PAGE = readFileSync("src/app/(site)/codes/page.tsx", "utf8");
const VIEW = readFileSync("src/components/digital-store-view.tsx", "utf8");
const CATALOG = readFileSync("src/components/digital-catalog.tsx", "utf8");

/** Champs que la carte affiche : ils DOIVENT rester dans la projection. */
const CHAMPS_AFFICHES = [
  "id",
  "slug",
  "kind",
  "status",
  "platform",
  "color",
  "titleAr",
  "titleEn",
  "image",
  "regions",
  "denominations",
  "sortOrder",
];

/** Champs lourds, jamais affichés par la grille : ils doivent rester dehors. */
const CHAMPS_EXCLUS = [
  "seo",
  "descriptionAr",
  "descriptionEn",
  "featuresAr",
  "featuresEn",
  "deliveryNoteAr",
  "deliveryNoteEn",
];

/** Métadonnées fournisseur des montants, utiles à la caisse seulement. */
const MONTANTS_EXCLUS = [
  "reloadlyUnitPrice",
  "supplierCostUsd",
  "supplierOfferId",
  "fields",
  "maxQuantity",
  "minQuantity",
];

test("la projection conserve tous les champs affichés par la carte", () => {
  for (const champ of CHAMPS_AFFICHES) {
    assert.match(
      SOURCE,
      new RegExp(`\\b${champ}\\b`),
      `le champ affiché « ${champ} » manque dans la projection`,
    );
  }
});

test("la projection n'expose aucun contenu éditorial lourd", () => {
  // On lit le corps des types exportés (`Pick<…>`) plutôt que les commentaires,
  // pour ne pas confondre une explication avec une propriété.
  const blocType = SOURCE.slice(SOURCE.indexOf("export type DigitalCatalogItem"));
  const corps = blocType.slice(0, blocType.indexOf(">;"));
  for (const champ of CHAMPS_EXCLUS) {
    assert.doesNotMatch(
      corps,
      new RegExp(`\\b${champ}\\b`),
      `le champ lourd « ${champ} » ne doit pas entrer dans la projection`,
    );
  }
});

test("les montants projetés ne portent pas les métadonnées fournisseur", () => {
  const bloc = SOURCE.slice(SOURCE.indexOf("export type DigitalCatalogDenomination"));
  const corps = bloc.slice(0, bloc.indexOf(">;"));
  for (const champ of MONTANTS_EXCLUS) {
    assert.doesNotMatch(
      corps,
      new RegExp(`\\b${champ}\\b`),
      `la métadonnée « ${champ} » reste côté serveur`,
    );
  }
});

test("la page /codes passe la projection à la grille, pas les fiches complètes", () => {
  // Le rendu serveur (JSON-LD, prix, filtres validés) continue de lire `products`.
  assert.match(PAGE, /const products = sortByDemand\(snapshot\.products\);/);
  assert.match(PAGE, /const catalogItems = toCatalogItems\(products\);/);
  assert.match(PAGE, /products=\{catalogItems\}/);
  assert.doesNotMatch(
    PAGE,
    /<DigitalStoreView[\s\S]{0,120}?products=\{products\}/,
    "la grille ne doit plus recevoir les fiches complètes",
  );
});

test("la grille client déclare le type projeté, pas DigitalProduct", () => {
  assert.match(VIEW, /products: DigitalCatalogItem\[\]/);
  assert.match(CATALOG, /products: DigitalCatalogItem\[\]/);
  assert.doesNotMatch(VIEW, /products: DigitalProduct\[\]/);
  assert.doesNotMatch(CATALOG, /products: DigitalProduct\[\]/);
});

test("la projection est dérivée sans modifier les fiches d'origine", () => {
  // `toCatalogItem` construit un objet neuf (pas d'écriture sur `product`).
  assert.doesNotMatch(SOURCE, /product\.\w+\s*=[^=]/);
  assert.doesNotMatch(SOURCE, /delete\s+product\./);
  // Les montants sont recopiés par `map`, pas partagés par référence modifiée.
  assert.match(SOURCE, /denominations: product\.denominations\.map\(toCatalogDenomination\)/);
});
