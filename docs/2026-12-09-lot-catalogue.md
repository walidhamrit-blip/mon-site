# Lot de corrections catalogue — 09/12/2026

Branche : `fix/catalog-cards-visuals` — base : `main` @ `edbc061` (merge #371).
Aucune donnée commerciale modifiée : prix, devises, montants, stocks, slugs et
identifiants de produits sont intacts.

## Ce qui a été corrigé

### 1 & 3. Visuels — prix incrustés supprimés, ratio unifié

**Six visuels portaient un prix imprimé** (constat sur les fichiers d'origine,
600 × 900, `public/digital-products/`) :

| Produit | Prix incrusté (avant) | Après |
|---|---|---|
| `playstation-store` | `$25 USD` | visuel neuf, aucun montant |
| `steam-wallet` | `$50` | visuel neuf, aucun montant |
| `xbox-gift-card` | `$25` | visuel neuf, aucun montant |
| `amazon-gift-card` | `€50` | visuel neuf, aucun montant |
| `google-play-gift` | `$50` | visuel neuf, aucun montant |
| `nvidia-redeem` | `$50` | visuel neuf, aucun montant |

Les six fichiers sont désormais en **900 × 1350 (2:3 exact, 0,6667)** et pèsent
31 à 66 Ko (contre 24 à 72 Ko avant). Les deux visuels déjà propres
(`robux-roblox`, `spotify-premium`) sont **inchangés**.

Les prix réels restent affichés par l'interface, calculés depuis les montants
du fournisseur : rien n'a été retiré du tunnel d'achat.

**Ratio et recadrage.** Le conteneur porte le ratio (`aspect-[2/3]`,
`w-full shrink-0`) : toutes les cartes ont la même hauteur d'image, quelle que
soit la source. Ajout d'`object-center` sur les trois chemins d'affichage.

**Recadrage excessif corrigé sur la page produit.** Le visuel y était forcé en
`object-cover` dans un cadre `16:9` de 380 px : « DIGITAL CODE » s'affichait
« DIGITAL CO… ». Cadre passé en `2:3` (max 380 px), visuel entier
(`object-contain`) posé sur une copie floue du même fichier. Aucune image
rognée, aucun agrandissement flou.

### 2. Cartes plus compactes

| Mesure (build de production, 1440 px) | Avant | Après | Gain |
|---|---|---|---|
| Hauteur de carte | 553 px | 524 px | −29 px (−5,2 %) |
| Bloc contenu | 197 px | 167 px | −30 px |
| Hauteur de jaquette | 355 px | 355 px | **inchangée** (ratio préservé) |
| Hauteur carte, mobile 390 px | 547 px | 510 px | −37 px (−6,8 %) |

Réglages : padding `p-3` → `p-2.5`, titre `14/15 px` → `13.5/14.5 px`,
interlignes resserrés, montants `mt-1` → `mt-0.5`, alerte région `mt-2` →
`mt-1.5`, bloc prix `pt-3` → `pt-2`, badges bas `inset-2` → `inset-1.5`.

**Deux valeurs ont été volontairement laissées** : le prix reste en `16 px`
(lisibilité) et le bouton « Détails » en `min-h-11` (44 px). Des tests
d'accessibilité existants les verrouillent — les réduire aurait dégradé
l'usage mobile pour un gain cosmétique.

### 4. Compteurs de catégories

Nouveau composant `FacetCount` : nombre réel dès que le catalogue est chargé,
`…` pulsant avec `aria-live` sinon — plus de « 0 » transitoire. Branché sur
les **9 facettes** (familles, plateformes, régions, prix).

Cohérence vérifiée sur un vrai build, un filtre par page : **10/10 facettes**
affichent exactement le nombre de cartes rendues (par ex. « الولايات المتحدة 8 »
→ 8 cartes ; « 30 – 100 $ 0 » → 0 carte).

### 5. Classification à la source

Nouveau `src/lib/digital-classification.ts`. Le flux fournisseur `topups` ne
contient pas que des jeux : **CapCut** y figurait et s'affichait « شحن ألعاب » /
« Game top-up ».

- **abonnements → `subscription_code`, testés EN PREMIER**
- licences perpétuelles → `software_key`
- marques de jeux → `game_topup` (documentaire)
- **marque inconnue → `game_topup`**, par prudence : aucune fiche ne quitte le
  rail « شحن ألعاب » sur une supposition.

### Ce que la revue du propriétaire a corrigé (2e passe)

**1. Précédence inversée — le bug principal.** Les licences étaient testées
avant les abonnements. « Microsoft 365 » contient à la fois « microsoft »
(licence) et « 365 » (abonnement) : la première correspondance gagnait, donc
Microsoft 365 et Office 365 partaient dans `software_key`. **L'ordre est
désormais : abonnement, puis licence.** Les vraies clés perpétuelles
(`Microsoft Office 2021`, `Windows 11 Pro`, `ESET NOD32`, `WinRAR`,
`Internet Download Manager`, `Adobe Acrobat Reader DC`) restent en
`software_key` ; les formules 365 et les abonnements Adobe (`Acrobat Pro DC`,
`Creative Cloud`) passent en `subscription_code`.

**2. Correspondance trop large.** `mentions()` acceptait une sous-chaîne
libre et les clés courtes matchaient n'importe quel mot. Relevé et corrigé :

| Nom | Avant | Après | Pourquoi |
|---|---|---|---|
| `Office Depot Gift Card` | `software_key` | `game_topup` | « Office » est une enseigne, pas une suite |
| `Minecraft Office Pack` | `software_key` | `game_topup` | contenu de jeu |
| `Windows of the World Skin` | `software_key` | `game_topup` | cosmétique de jeu |
| `IDM PUBG UC` | `software_key` | `game_topup` | recharge de jeu |
| `Antivirus Game Credits` | `software_key` | `game_topup` | crédits de jeu |
| `Notion Press` | `subscription_code` | `game_topup` | maison d'édition |
| `Internet Download Manager` | `game_topup` | `software_key` | vrai logiciel, mal orthographié |

La règle est maintenant : **mot entier** ; pour les noms compactés
(`CapCutPro`, `NetflixUS`, `IDMLifetime`), le suffixe doit couvrir toute la fin
du nom et figurer dans une liste fermée. Trois marques (`windows`, `office`,
`idm`) n'acceptent que le mot seul, une version ou une édition — jamais une
composition : c'est ce qui élimine « Windows of the World » et « IDM PUBG UC ».

**3. `Notion` resserré.** « Notion » est aussi le nom d'une maison d'édition.
Seules les formules explicites (`Notion Plus/Pro/AI`) sont classées.

**4. Audit du catalogue fournisseur — limite honnête.** Le catalogue réel n'a
pas pu être consulté : `api.fzr.cards` est **injoignable depuis cet
environnement** (connexion refusée, aucune clé API disponible) et le dépôt ne
contient pas de capture du flux `topups`. L'audit a donc été mené sur les
**9 familles réellement présentes** dans `docs/audit-rentabilite-boutique-2026-12-04.json`
(Steam, PlayStation, Xbox, Roblox, Google Play, Amazon, Spotify, NVIDIA, Steam
Top-Up) : toutes sont correctement classées. Les autres logiciels restent à
vérifier sur le flux réel — voir la section « À valider ».

Branché dans `mapTopupCategory` : `kind` calculé une fois, puis utilisé pour le
titre, les descriptions (ar/en) et la famille. Aucune fiche supprimée ni
renommée.

Les libellés arabes sont reconnus via une table d'alias explicite
(`ARABIC_BRAND_ALIASES`) — une correspondance phonétique automatique aurait été
hasardeuse.

## Tests

- `npm test` : **1548/1548** (1533 avant + 14 du lot + 1 test de classement
  ajouté à `fazercards-routing.test.mjs`)
- `npx tsc --noEmit` : 0 erreur
- `npx eslint .` : 0 erreur, 1 avertissement préexistant (`cta-form.tsx`,
  `react-hooks/incompatible-library`)
- `npm run build` : OK (80/80 pages statiques)

Nouveau fichier `scripts/catalog-cards-visuals.test.mjs` (**14 tests**) : ordre
abonnement/ licence (Microsoft 365, Office 365, Office 2021, Windows, ESET,
IDM), faux positifs de correspondance trop large (Office Depot, Windows of the
World, IDM PUBG UC…), verrou explicite CapCut, libellés arabes (CapCut, Canva,
Netflix, Windows + repli), repli sur marque inconnue, insensibilité à la casse,
`null` toléré, branchement effectif dans le mapper, absence de compteur brut,
présence et poids des six visuels, ratio constant.

**Trois tests existants ont été mis à jour**, chacun pour une raison explicite :

1. `fazercards-routing.test.mjs` — il exigeait un appel littéral
   `titleFor("game_topup"`, devenu faux par construction (le type est calculé).
   Remplacé par une assertion sur le libellé, plus un test neuf qui verrouille
   le classement à la source.
2. `digital-priority.test.mjs` — `containIntrinsicSize` passe de `460px` à
   `430px`, valeur alignée sur la carte réellement mesurée (524 px).
3. `package.json` — le nouveau fichier de test est enregistré dans
   `test:digital` (contrôlé par `ci-plumbing`).

## Vérifications fonctionnelles (build de production, Chromium)

Cartes cassées, débordement horizontal et erreurs JS : **aucun** sur
`/codes` en `region=SA`, `US`, `EG`, `TR`, `lang=en`, en desktop 1440 px et
mobile 390 px (12 mesures). Les sept pages produits testées répondent 200.

Les montants restent ceux du fournisseur : PlayStation `$10/$25/$50` (US) et
`SAR 70 / SAR 100` (SA), prix en USDT inchangés.

Captures : `docs/preuves/2026-12-09-lot-catalogue/`
(`01`/`02` avant, `03`/`04` après desktop et mobile, `05` région Arabie
saoudite, `06` page produit au visuel entier).

## À valider par le propriétaire

1. **Audit du flux `topups` réel** : impossible depuis cet environnement
   (`api.fzr.cards` injoignable, aucune clé API, aucune capture du flux dans le
   dépôt). Seules les 9 familles de l'audit du 04/12 ont pu être vérifiées. Les
   marques logicielles absentes des listes retombent en `game_topup` — un
   relevé du catalogue réel est nécessaire pour compléter les tables.
2. **Catalogue réellement vide** : `catalogReady = products.length > 0` traite
   un catalogue vide comme « en chargement » (`…` permanent). Le cas ne se
   produit pas avec le seed, mais mérite une décision (état vide explicite).
3. **Visuels générés** : les six nouveaux fichiers sont des créations
   graphiques, pas des visuels officiels des marques. À valider avant mise en
   avant commerciale.
4. **`steam-wallet` et `steam-account-topup` partagent le même fichier** :
   deux fiches (« بطاقة محفظة Steam » et « شحن محفظة Steam بالحساب »)
   affichent le même visuel. Aucun visuel distinct n'existe pour l'instant.
5. **Recadrage de la page produit** : le passage de 16:9 à 2:3 change
   sensiblement le rendu de cette zone ; à confirmer visuellement.
6. **Non vérifié** : la preview Vercel et le rendu sur données de production
   (base distante inaccessible ici).
