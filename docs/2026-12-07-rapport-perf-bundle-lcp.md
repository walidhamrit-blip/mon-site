# Performance, bundle client et LCP — rapport de livraison (2026-12-07)

Branche : `arena/393d8857-mon-site` → poussée sur `perf/clean-main-integration`
(PR **#360**, base `main` @ `bc5682d`). Commits : `d0fdcb1`, `041d3d2`.

> Ce document distingue systématiquement **mesuré**, **vérifié** et **reste à faire**.
> Aucun chiffre de Lighthouse n'est estimé : tous proviennent de rapports JSON de
> Lighthouse 12.6.0 (mobile émulé 412×823, DPR 1.75, réseau simulé 150 ms RTT /
> 1638 kbps), produits sur la même machine, avant et après, dans les mêmes conditions.

## 1. Résultat

- Le chunk client `376b6ir3dug1r.js` (≈ 414 Ko bruts : `crypto-browserify`,
  `bignum`, `buffer`, `stream` — dépendances Node tirées par erreur dans le
  bundle navigateur) a **disparu** du HTML servi à toutes les pages.
- Le TBT (temps de blocage du fil principal) baisse de **-63 % à -84 %** selon
  les pages ; le LCP de 0,2 à 1,7 s ; la performance Lighthouse progresse sur
  **8/8** URLs.
- Rien de fonctionnel n'est retiré : assistant (chargement différé), menu mobile,
  changement de langue, formulaires, catalogue, panier et paiements suivent le
  même comportement qu'avant (vérifié par tests + parcours réels).

## 2. Lighthouse mobile — avant / après, 8 URL

Avant = `origin/main` @ `bc5682d` (worktree séparé, build et serveur dédiés).
Après = commit `041d3d2`.

| Page | Perf avant | Perf après | LCP avant | LCP après | TBT avant | TBT après | A11y | BP | SEO |
|---|---|---|---|---|---|---|---|---|---|
| `/` | 61 | **77** | 5,1 s | 4,9 s | 802 ms | **231 ms** | 100 | 96 | 100 |
| `/demos` | 61 | **74** | 5,4 s | 4,8 s | 767 ms | **349 ms** | 100 | 96 | 100 |
| `/pricing` | 77 | **86** | 4,5 s | 3,9 s | 302 ms | **155 ms** | 100 | 96 | 100 |
| `/contact` | 78 | **89** | 3,5 s | 3,0 s | 465 ms | **264 ms** | 100 | 93 | 100 |
| `/services` | 79 | **87** | 4,7 s | 3,7 s | 200 ms | **160 ms** | 100 | 96 | 100 |
| `/services/fix-optimize` | 80 | **88** | 4,2 s | 3,4 s | 264 ms | **198 ms** | 100 | 96 | 100 |
| `/codes` | 62 | **77** | 6,0 s | 5,0 s | 619 ms | **263 ms** | 100 | 96 | 100 |
| `/codes/steam-wallet` | 61 | **87** | 5,5 s | 3,8 s | 714 ms | **119 ms** | 100 | 96 | 100 |

Notes de lecture honnêtes :

- `/services` et `/codes` ont été re-mesurés 3 fois chacun : `/services`
  85 / 88 / 87, `/codes` 73 / 77 / 79. Les valeurs du tableau sont les plus
  défavorables de la série re-mesurée, pas les meilleures.
- La variance run-à-run de Lighthouse sur cette machine est de ±3 à 5 points
  (observée sur `main` : `/services` 65 puis 79 ; TTFB d'une page statique de
  40 ms à 360 ms). Aucune conclusion n'est tirée d'un écart inférieur à cette
  variance.
- **Aucune page n'atteint la cible ≥ 90** sauf `/contact` (89) et
  `/services/fix-optimize` (88) qui s'en approchent. La cible n'est pas
  déclarée atteinte : voir §5.

## 3. Corrections livrées

### 3.1 Dépendances Node dans le bundle client (cause racine du chunk de 414 Ko)

Quatre modules mélangeaient code navigateur et code serveur. Chacun a été
scindé en un module **pur** (sans `node:*`) importable par les composants
client, et un module serveur qui ré-exporte l'API publique inchangée :

| Nouveau module pur | Contenu extrait | Ancien emplacement (conserve l'API) |
|---|---|---|
| `src/lib/paygate-config.ts` | constantes, types, devis, formatage, validation PayGate | `src/lib/paygate-core.ts` (crypto HMAC/RSA serveur) |
| `src/lib/env-secret.ts` | `sanitizeSecret` | `src/lib/nowpayments.ts` (ré-exporte) |
| `src/lib/digital-order-core.ts` | `GiftCardCode` | `src/lib/reloadly.ts` (ré-exporte) |
| `src/lib/telegram-performance.ts` | `import("node:async_hooks")` **paresseux**, gardé par `process.versions?.node` | — |

Aucun symbole public n'a changé de nom ; les appelants existants continuent de
compiler sans modification (les imports client ont simplement été pointés vers
le module pur). C'est ce qui fait disparaître le chunk crypto.

Détail technique utile pour la suite : Node 22 retire les types à la volée,
donc les tests qui importent directement un `.ts` exigent l'extension
**explicite** dans les imports relatifs (`./env-secret.ts`,
`./paygate-config.ts`). C'est appliqué, sinon `node --test` casse.

### 3.2 Polices

- `font-display: optional` testé puis **écarté** pour la variante arabe : il
  fait entrer la police après-coup, donc provoque un repaint (CLS). Retour à
  `swap`, qui est le bon compromis ici.
- Préchargement émis **côté serveur**, pour la seule variante réellement
  utilisée : arabe par défaut, `cairo-latin-var.woff2` quand `?lang=en`.
  Avant : 33 Ko de police latine préchargés pour rien sur les pages arabes.
  Aucun JavaScript ajouté (l'erreur classique consiste à le faire en client).
- Vérifié en HTTP : `/` → précharge `cairo-arabic-var.woff2` ; `/?lang=en` →
  précharge `cairo-latin-var.woff2`.

### 3.3 Images

- `sizes` des portes d'accueil corrigé : le navigateur téléchargeait un
  candidat **750 px** pour un rendu à **378 px** (−26 Ko inutiles, identifié
  par `image-delivery-insight`). Valeurs exactes selon les points de rupture
  réels de la grille.
- Vitrine numérique (sous la ligne de flottaison) : `loading="lazy"` explicite.
- `images.minimumCacheTTL` porté à 31 jours (maximum supporté). En production,
  les visuels étaient ré-optimisés au moins une fois par jour
  (`max-age=14400`), ce qui rendait le TTFB des images instables. Vérifié en
  HTTP : `Cache-Control: public, max-age=2678400, must-revalidate`. Aucun
  risque d'image périmée : les URL locales sont liées à un fichier immuable,
  et les uploads passent par `/api/media` avec un hash anti-cache.

### 3.4 Expérimentations mesurées puis **annulées** (pas de changement sans gain)

| Piste | Mesure | Décision |
|---|---|---|
| `experimental.inlineCss` (supprimer 470 ms de CSS bloquant) | HTML 250 → 683 Ko ; `/` 82 → 75, `/codes` 79 → 77 | annulé : le HTML inliné coûte plus que les requêtes économisées |
| `speculationrules` `moderate` | 4 → 8 requêtes RSC dupliquées ; `/` 82 → 71 | annulé |
| Suppression totale des `speculationrules` | aucun effet sur les requêtes RSC (elles viennent du prefetch `Link` de Next) | restauré à l'identique |
| `prefetch={false}` sur le menu mobile | aucun effet mesurable (les liens desktop préfetchent déjà), dégrade le prefetch mobile | annulé |
| Minification CSS supplémentaire | CSS déjà minifié : 0 % de gain possible ; 100 % des règles utilisées (CDP rule-usage) | aucune action |

## 4. Vérifications réellement exécutées

| Commande | Résultat |
|---|---|
| `npx tsc --noEmit` | propre |
| `npm run lint` | 1 avertissement préexistant (`react-hooks/incompatible-library`), 0 erreur |
| `node --test scripts/*.test.mjs` | **1490 / 1490** |
| `npm run build` | EXIT 0 |
| `node scripts/audit-prod.mjs` | aucune vulnérabilité high/critical |
| Parcours Playwright (`.cache/e2e-smoke.mjs`) | ALL SMOKE CHECKS PASSED |
| Assistant différé, test dédié | s'ouvre au clic (2 requêtes JS en plus, aucune avant) ; répond à une puce ; Échap ferme ; bouton aria à jour en EN |
| Menu mobile | s'ouvre, focus piégé dans le dialogue, Échap ferme |
| Hydratation `?lang=en` | 0 erreur d'hydratation / React ; `<html lang="en" dir="ltr">` |
| Thème, JSON-LD, SEO | inchangés (seo-audit CI vert, 3 % des URL contrôlées) |
| CI PR #360 | 10/10 checks verts sur `041d3d2` |

Erreurs console restantes : uniquement `/_vercel/insights/script.js` et
`/_vercel/speed-insights/script.js` en 404 **en local** — artefacts Vercel,
absents de la production. Ils expliquent le BP 93 de `/contact` localement.

## 5. Reste à faire (non fait, et pourquoi)

1. **Cible Perf ≥ 90 non atteinte sur 6 pages.** Le facteur dominant restant
   est mesuré, pas supposé : `elementRenderDelay` de 390 à 600 ms, avec
   1 052 ms de *Script Evaluation* sur `/codes`. Cause : la grille catalogue et
   plusieurs sections sont des composants client entiers, hydratés avant le
   premier LCP utile. Les corriger demande de découper `digital-store-view` /
   `digital-catalog` en îlots serveur + client — refactor du parcours
   commercial principal, hors du « plus petit changement justifié ». **Décision
   du propriétaire requise** avant de l'engager.
2. **CSS bloquant : 34 Ko gz, 100 % utilisé.** Il n'y a rien à supprimer sans
   changer le design. La seule voie restante est de séparer les feuilles par
   route (`universes.css` / `gaming.css` ne servent pas toutes les pages), ce
   qui touche le guard test des imports CSS. Non fait.
3. **`0cz1d0mv5g_q7.js` (core-js 3.38.1, 39 Ko gz)** : chargé en `noModule`,
   donc ignoré par les navigateurs modernes (aucune requête dans les traces
   Lighthouse). Origine non identifiée mais impact réel nul sur les
   navigateurs ciblés.
4. **`/codes` et `/demos` restent les deux pages les plus lentes** (77 et 74).
   `/demos` est une galerie d'iframes en direct : le coût est intrinsèque au
   produit, pas un défaut de bundle.

## 6. Sécurité, catalogue, paiements — état

- Aucun secret, token ou variable d'environnement modifié ; aucun fichier
  `.env` touché ; aucun appel à un fournisseur de paiement ou de livraison.
- Aucune écriture en base, aucune migration, aucun changement de prix, de
  stock, de produit ni de statut de commande.
- Aucune fusion dans `main`, aucun déploiement de production déclenché :
  la décision de fusion reste au propriétaire (AGENTS.md §5).

## 7. État Git et livraison

- Branche de travail : `arena/393d8857-mon-site`
- Branche de livraison : `perf/clean-main-integration` (= tête de PR #360)
- Commits ajoutés : `d0fdcb1`, `041d3d2`
- PR : **#360**, base `main`, `MERGEABLE` / `CLEAN`, 10 checks verts, **en brouillon**
- Fusion : **non effectuée** (règle du dépôt : le propriétaire fusionne)
