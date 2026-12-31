# Cartes produits et filtres contextualisés à la région — 08/12/2026

Branche : `fix/cards-region-context`, **empilée sur #367** (`89c39d2`).
PR indépendante. Aucune fusion, aucun déploiement, aucune donnée modifiée.

> **Pourquoi empilée sur #367 ?** `main` (`5cce4e4`) ne contient pas encore le
> correctif de filtrage de #367. Partir de `main` aurait dupliqué
> `src/lib/catalog-region.ts` et créé un conflit garanti. La branche reprend
> donc #367 telle quelle et ajoute le contexte régional par-dessus. Si #367
> était rejetée, cette PR devrait être rebasée.

---

## Le défaut signalé

Région **السعودية** + catégorie **بطاقة هدايا** affichait :

| Produit | Badge | Prix | Réalité |
|---|---|---|---|
| PlayStation | الولايات المتحدة | 10,80 USDT | coupure **US** — aucune offre US n'est activable en Arabie saoudite |
| Xbox | عالمية | 10,80 USDT | correct (coupures GLOBAL) |
| Steam | عالمية | 5,40 USDT | correct (coupures GLOBAL) |

Le filtre était juste (PlayStation **doit** apparaître : `SAR 70` = 19,10 USDT
est vendable sur place). C'est la **carte** qui n'était pas contextualisée.

## Cause racine — trois fonctions ignoraient la région

| Fonction | Fichier | Défaut |
|---|---|---|
| `lowestPriceUsd` | `digital-types.ts:519` | minimum **toutes régions** → 10,80 au lieu de 19,10 |
| `primaryRegionOf` | `digital-types.ts:559` | région de la coupure la moins chère du **catalogue** → « US » |
| liste des montants | `digital-catalog.tsx:706` | `filter(available).slice(0,4)` — aucun filtre régional |
| dialogue d'achat | `digital-buy-dialog.tsx:70` | proposait **toutes** les coupures, y compris US |
| fiche produit | `digital-product-details.tsx:85` | idem |
| compteurs | `digital-catalog.tsx:187` | calculés sur tout le catalogue, ignorant catégorie/plateforme/prix/recherche |

## Correction

Source unique : `src/lib/catalog-region.ts` (+5 fonctions) :

- `denominationMatchesRegion` — coupure proposable = vendable **et** (région demandée **ou** `GLOBAL`).
- `denominationsForRegion` — liste des coupures réellement sélectionnables.
- `lowestPriceInRegion` — prix d'appel **dans la région**, `null` si aucune offre.
- `primaryRegionInContext` — badge issu de la coupure la moins chère **réellement proposable**.
- `hasNoOfferInRegion` — évite d'afficher un prix fabriqué.

**Portée mondiale de `GLOBAL`** : confirmée par `REGION_NOTES.GLOBAL`
(« Worldwide — works in any country, no regional restriction ») et par le fait
que `GLOBAL` est une région fournisseur explicite (nom de catégorie).
**Aucune donnée commerciale inventée** : les coupures `US` ne sont jamais
assimilées à du mondial.

**Rien n'est supprimé** : les coupures masquées dans un contexte restent dans
le catalogue et réapparaissent dans leur propre région (vérifié par test).

### Compteurs contextuels

Les facettes se calculent désormais sur un sous-ensemble filtré par
**catégorie, plateforme, prix et recherche** — mais **pas par région**
(c'est la dimension que le sélecteur sert à choisir). Les sélecteurs de
catégorie et de plateforme conservent toutes leurs entrées, même à 0.

### Parcours d'achat

La région est propagée de la vitrine à la fiche (`?region=SA`), puis au
dialogue d'achat. `productHref` ajoute la région aux liens de carte : sans
cela, le contexte était perdu au clic.

## Résultat mesuré

| Contexte | Avant | Après |
|---|---|---|
| SA + gift_card — résultat | 3 | **3** |
| SA + gift_card — compteur السعودية | 6 | **3** |
| PlayStation sous SA | US · 10,80 | **السعودية · 19,10** (SAR 70/100) |
| Coupures US sous SA | 3 sélectionnables | **0** |
| PlayStation sous US | US · 10,80 | US · 10,80 (inchangé) |
| PlayStation sous EG | absent | absent |
| Google Play / Amazon sous AE | absents | absents |
| Steam / Xbox | عالمية | عالمية (inchangé) |

## Fichiers modifiés

| Fichier | Nature |
|---|---|
| `src/lib/catalog-region.ts` | +5 fonctions de contexte |
| `src/components/digital-catalog.tsx` | prix, badge, montants, liens, compteurs |
| `src/components/digital-buy-dialog.tsx` | coupures sélectionnables par région |
| `src/app/(site)/codes/[slug]/digital-product-details.tsx` | montants par région |
| `src/app/(site)/codes/[slug]/page.tsx` | lecture de `?region=` |
| `scripts/catalog-region-context.test.mjs` | **créé** — 15 tests |
| `scripts/digital-categories.test.mjs` | href attendu (`?region=US`) |
| `package.json` | tests enregistrés |

## Vérifications

- `node --test scripts/*.test.mjs` → **1513/1513**
- `scripts/catalog-region-context.test.mjs` → **15/15**
- `npx tsc --noEmit` → 0 erreur
- `npm run lint` → 0 erreur (1 avertissement préexistant)
- `npm run build` → succès
- Navigateur (`next start`) : scénario SA, 7 régions, fiche et parcours d'achat
- Temps de réponse `/codes` : ~30 ms, stable sur 3 mesures

## Points non vérifiés / limites

- **Dialogue d'achat non cliquable en local** : les 9 fiches servies ici sont
  `coming_soon` (FazerCards non configuré), sans bouton d'achat. Le dialogue
  utilise la **même** fonction testée (`denominationsForRegion`, 15 tests),
  mais son rendu réel n'a pas été observé.
- **Preview Vercel** : egress du sandbox bloqué vers `*.vercel.app`
  (vérifié : `github.com` répond 200, `vercel.com` échoue en SSL). Tests
  effectués sur un build local du même commit.
- **Steam/Xbox** : portée mondiale `GLOBAL` conforme à la règle du dépôt,
  mais non contre-vérifiée dans l'API FazerCards en direct (non configurée).
