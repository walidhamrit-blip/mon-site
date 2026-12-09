# Charge utile de la grille `/codes` — réduction du payload client (2026-12-09)

Branche `perf/codes-render`, base `main` @ `5cce4e4`. **Aucune fusion dans cette
branche : PR de proposition uniquement.**

> Ce document distingue **mesuré** et **reste à vérifier**. Aucun chiffre de
> production n'est estimé sans le dire.

## 1. Le problème

`/codes` est une route commerciale, rendue à chaque requête
(`export const dynamic = "force-dynamic"`). Le serveur lit le catalogue partagé
(≈ 280 fiches en production), en dérive le JSON-LD, puis passe le tableau au
composant **client** `DigitalStoreView`.

Or `DigitalStoreView` reçoit des `DigitalProduct` **complets**. React sérialise
alors, pour chaque fiche, dans le payload RSC :

- `descriptionAr` / `descriptionEn` (2 textes),
- `featuresAr` / `featuresEn` (listes),
- `deliveryNoteAr` / `deliveryNoteEn`,
- un bloc `seo` entier : `seoTitle*`, `seoDescription*`, `h1*`, `imageAlt*`,
  `keywordsAr/En`, `geoSummaryAr/En`, `redeemStepsAr/En`, `faqs[]`.

**Aucun de ces champs n'est lu par la grille.** Vérifié par lecture du code :
`DigitalCatalog` n'accède qu'à `id`, `slug`, `kind`, `platform`, `color`,
`titleAr`, `titleEn`, `image`, `regions`, `denominations` (+ `sortOrder`,
`pinned` pour le tri). Les contenus éditoriaux n'apparaissent que sur la fiche
`/codes/<slug>`, rendue côté serveur, qui les lit directement en base.

Côté montants, `DigitalDenomination` transporte aussi des métadonnées
strictement serveur (`reloadlyUnitPrice`, `supplierCostUsd`, `supplierOfferId`,
`fields`, `minQuantity`, `maxQuantity`) qui n'ont rien à faire dans le
navigateur.

## 2. La correction

Nouveau module `src/lib/digital-catalog-item.ts` : une projection typée
(`DigitalCatalogItem`, `DigitalCatalogDenomination`) qui ne conserve que les
champs affichés. La page applique `toCatalogItems(products)` **une seule fois**
et passe le résultat à la grille ; le rendu serveur (JSON-LD, prix minimum,
filtres validés) continue de lire les fiches complètes.

Les fonctions de calcul (`lowestPriceUsd`, `highestPriceUsd`,
`validPlatformsFromProducts`, `validRegionsFromProducts`) passent à une
signature **structurelle** : elles n'ont jamais lu que les montants, les
plateformes et les régions, et servent désormais les deux formes.

**Aucune donnée n'est modifiée** : les fiches restent intactes en base et sur
leur page. Seule la charge transmise au navigateur change.

## 3. Mesuré

Sur le catalogue de démonstration (8 fiches, celui que sert un serveur local
sans base — donc **pas** le catalogue fournisseur) :

| Mesure | Avant | Après | Écart |
|---|---|---|---|
| Fiche sérialisée (seed, 8 fiches) | 10 712 o | 5 997 o | **−44,0 %** |
| Réponse HTTP `/codes` complète | 328 762 o | 320 378 o | **−8 384 o** |

Projection sur le catalogue de production (~280 fiches), à partir de la
moyenne mesurée par fiche : ≈ 366 Ko → ≈ 205 Ko de données de catalogue.
**Ce chiffre est une extrapolation, pas une mesure de production** — il ne
compte pas le bloc `seo`, vide dans le seed de démonstration mais renseigné sur
les fiches réelles, qui augmenterait l'écart.

## 4. Vérifications

- `npm test` : **1502/1502** (1496 avant + 6 nouveaux).
- `npm run typecheck` : 0 erreur. `npx eslint` sur les fichiers touchés : 0.
- `npm run build` : succès.
- Prix identiques avant/après projection sur les données réelles du seed
  (comparaison montant par montant : OK).
- Contrôles d'intégrité : `slug`, `titleAr`, nombre de montants préservés.

Nouveau garde-fou `scripts/catalog-grid-payload.test.mjs` (6 tests) : il échoue
si un champ lourd (`seo`, `description*`, `features*`, `deliveryNote*`) revient
dans la projection, si un champ affiché disparaît, si la page repasse les
fiches complètes à la grille, ou si la projection se met à modifier les fiches
d'origine.

Test existant adapté : `scripts/store-degraded.test.mjs` vérifiait
`products={products}` ; il vérifie désormais `products={catalogItems}` **et** la
dérivation `toCatalogItems(products)`.

## 5. Reste à vérifier (non mesuré ici)

- **Poids réel en production** : le sandbox n'a pas accès au domaine ni à la
  base. La mesure ci-dessus porte sur le catalogue de démonstration.
- **Lighthouse avant/après** : non relancé (Chromium du sandbox ne peut pas
  atteindre `nokhba.net.ly`). Les optimisations de la PR #360 restent en place
  et leurs garde-fous passent, mais l'effet de cette PR sur le score n'est pas
  mesuré.
- **Fiche produit et caisse** : inchangées par construction (elles ne
  consomment pas la projection), vérifiées par la suite de tests, pas par un
  parcours manuel.

## 6. Ce que cette PR ne fait pas

- Elle ne touche ni aux prix, ni aux stocks, ni aux commandes, ni aux données.
- Elle ne change aucun contenu éditorial, aucun libellé, aucun badge, aucun
  filtre.
- Elle ne modifie pas les PR #367 / #368 : elle part de `main` et sera à
  réconcilier avec elles après leur fusion.
