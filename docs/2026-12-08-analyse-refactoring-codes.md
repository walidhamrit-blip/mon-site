# Refactoring `/codes` — analyse technique et architecture progressive

Date : 2026-12-08 · Branche : `refactor/codes-server-islands` (depuis `main` = `b04d74b`)
PR de référence (mergée, non touchée) : #360.

> Toutes les valeurs de ce document viennent de mesures réelles sur cette machine,
> avec le même navigateur (Chromium 158, comme avant), le même profil Lighthouse
> 12.6 (mobile 412×823, DPR 1.75, réseau simulé 150 ms / 1638 kbps) et le même serveur
> (`next start`, port 3100). Les commandes de reproduction sont en annexe A.

## 0. Décision demandée vs. travail déjà fait

Le propriétaire a validé la stratégie mais interdit le refactoring lourd dans la PR #360.
Ce document est l'**analyse** ; le code du refactoring n'est pas encore écrit.
Ce qui a été exécuté ici est sans risque : mesure de référence, cartographie du code,
profilage CPU, conception. Rien n'a été modifié dans le site.

## 1. Mesure de référence (`/codes`, état actuel de `main`)

| Indicateur | Valeur mesurée |
|---|---|
| Score Perf Lighthouse | **76** (a11y 100, BP 96, SEO 100) |
| LCP | **4,80 s** (`timeToFirstByte` 114 ms, `resourceLoadDelay` 60 ms, `resourceLoadDuration` 319 ms, `elementRenderDelay` **360 ms**) |
| TBT | **275 ms** |
| Script Evaluation (fil principal) | **1 018 ms** |
| Requêtes JS | 27 (dont 20 fichiers de chunk) |
| JS transféré | **336 Ko** compressé / **903 Ko** brut |
| HTML | 297 Ko brut / **55 Ko gzip** |
| CSS bloquant | 2 feuilles, 40 Ko compressé (100 % des règles utilisées) |
| DOM | 1 304 nœuds |
| Poids total | 635 Ko |

Détail des plus gros chunks de la route `/codes` :

| Chunk | Brut | Gzip | Contenu identifié |
|---|---|---|---|
| `2n8ftyl7qs4p_` | 229 Ko | 72 Ko | react-dom + runtime Next (incompressible) |
| `1pm-oh6q5_afh` | 113 Ko | 30 Ko | routeur Next (`assignLocation`) |
| `0cz1d0mv5g_q7` | 110 Ko | 39 Ko | polyfills `noModule` (ignoré par les navigateurs modernes, **aucune requête** dans la trace Lighthouse) |
| `2rb3ja6t6-wlx` | 60 Ko | 21 Ko | **`digital-catalog.tsx`** + framer-motion + lucide |
| `2vph7js1424df` | 57 Ko | 17 Ko | **i18n** (`nukhba-locale-choice`) |
| `3b6gdc_-e3z8j` | 42 Ko | 12 Ko | Vercel analytics + divers |

## 2. Ce que le HTML de `/codes` contient vraiment

Point contre-intuitif, vérifié : la page **n'est pas** un squelette vide.

- `self.__next_f.push` contient **déjà les 9 fiches complètes** (titres, prix, liens,
  visuels) — c'est du RSC « streamé ».
- En parallèle, un `<template id="B:0">` est associé à un `<div>` squelette
  (`جارٍ التحميل…`) qui occupe `min-h-[60vh]`.
- Le remplacement se fait par `$RC(...)` : React **remplace** les nœuds du squelette
  par les nœuds du payload. Ce n'est pas un simple démasquage.

Conséquence mesurée sur le rendu réel :

```
204 ms  first-contentful-paint        ← squelette
204 ms  LCP candidat #1  <p class="mt-5 …">  (texte du squelette, 2 236 unités)
516 ms  LCP candidat #2  <img class="editorial-visual-image"> (60 858 unités)
```

Deux conclusions :

1. **Le squelette de `src/app/loading.tsx` devient lui-même un candidat LCP**, car il
   est peint avant tout contenu utile. Un écran de chargement visible ne devrait pas
   être le plus grand élément de la page : c'est le signe que la frontière Suspense
   est placée trop haut dans l'arbre.
2. Le contenu réel arrive **80 à 90 ms après le squelette** (dès que le HTML est lu),
   donc le gros du délai perçu n'est pas le filtrage client mais le fait que le
   navigateur doive d'abord afficher un écran de chargement.

C'est cette observation qui oriente le refactoring : **il faut rendre plus de contenu
utile dès le premier octet et faire disparaître le squelette plein écran sur `/codes`**,
avant même de toucher à l'hydratation.

## 3. Cartographie précise : composants, fichiers, dépendances

### 3.1 Chaîne de rendu actuelle

```
src/app/(site)/codes/page.tsx            (Server Component, force-dynamic)
  ├─ getDigitalCatalog() / digitalCatalogStatus()        → Neon (caché 60 s)
  ├─ parseCatalogFilters(params)                        → src/lib/catalog-filters.ts
  ├─ generateMetadata / JSON-LD / breadcrumbs           → serveur
  └─ <DigitalStoreView products degraded initialFilters trustBadge telegramBot>
        src/components/digital-store-view.tsx  ← "use client" (230 l.)
          ├─ useCatalogFilters(...)            ← src/components/use-catalog-filters.ts (131 l.)
          ├─ <EditorialVisual kind="store">    ← "use client" (31 l.)
          ├─ <TelegramShopStrip> / <TelegramShopPanel>  ← "use client" (178 l.)
          ├─ <DigitalCatalog ... 14 props>     ← "use client" (1 152 l.)
          └─ section SEO (procédure + FAQ)     ← rendu client, contenu statique
```

### 3.2 Ce que le refactoring doit préserver (exhaustif)

| Fonctionnalité | Fichier concerné | Mécanisme à conserver |
|---|---|---|
| Filtre par famille | `use-catalog-filters.ts` + `digital-catalog.tsx` | `selectKind` → `history.pushState` |
| Filtre plateforme / région / prix | idem | 3 `select*` indépendants, `pushState` |
| Tri (populaire, prix ↑↓, nom) | idem | `selectSort`, `pushState` |
| Recherche texte (300 ms) | `use-catalog-filters.ts` | `replaceState` différé, pas d'entrée d'historique |
| Bouton retour navigateur | `popstate` dans `use-catalog-filters.ts` | **relecture complète de l'URL** |
| Réinitialisation | `resetFilters` | conserve le tri courant |
| Facettes + compteurs | calcul `useMemo` dans `digital-catalog.tsx` | 1 passe unique sur le catalogue |
| Tri « populaire » + badges | `src/lib/digital-priority.ts` | calcul sur l'ensemble, pas sur le filtré |
| Cartes : visuel, badges, prix | `digital-catalog.tsx` | `next/image`, `contain-intrinsic-size` |
| Animation d'apparition | `CardShell` (16 premières) | `m.article` + `whileInView`, désactivée si `prefers-reduced-motion` |
| Rail mobile repliable | `filtersOpen` | état d'interface local |
| Alertes région | `RegionalAlert` | — |
| Panne base | `StoreUnavailableNotice`, `degraded` | la grille n'est pas affichée |
| Liens de catégorie SEO | `nav` de `digital-store-view` | `/codes?kind=…`, Ctrl+clic respecté |
| CTA Telegram | `telegram-shop-cta.tsx` | suit le filtre actif |
| Contenu SEO (procédure, FAQ) | `digital-store-view.tsx` | texte FR/EN complet |

### 3.3 Ce qui est réellement bloquant aujourd'hui

| Blocage | Preuve | Effet |
|---|---|---|
| `"use client"` sur `digital-store-view.tsx` | source + chunk `2rb3ja6t6-wlx` | toute la page (en-tête SEO, FAQ, procédure) devient du JS client |
| `"use client"` sur `digital-catalog.tsx` | source | grille entière + framer-motion + 22 icônes lucide dans le chunk initial |
| `"use client"` sur `editorial-visual.tsx` | source | l'image LCP dépend de l'hydratation |
| `"use client"` sur `price.tsx` (utilisé dans l'en-tête) | source | prix convertis côté client uniquement |

Note : `Price` côté client est un **choix produit** (devise choisie par le visiteur).
Le refactoring ne doit pas le retirer, seulement éviter qu'il bloque l'affichage du
contenu.

## 4. Architecture progressive proposée

Quatre incréments, chacun mesurable et réversible indépendamment. Aucun ne supprime
de fonctionnalité ; chacun peut être annulé seul si la mesure ne justifie pas son coût.

### Incrément 1 — Frontière Suspense au bon niveau (aucun changement fonctionnel)

**Objectif** : supprimer le squelette plein écran qui devient candidat LCP.

- `src/app/(site)/codes/page.tsx` : envelopper **uniquement** la grille
  (`<DigitalCatalogSuspense>`) dans un `<Suspense>` avec un fallback qui réserve la
  hauteur réelle (mêmes `contain-intrinsic-size` que les cartes).
- Le reste de la page (en-tête, catégories, contenu SEO, FAQ) est rendu sans attente.
- Aucun `loading.tsx` dédié à `/codes` : le squelette global reste pour les autres
  routes, inchangé.

**Gain attendu** : le premier élément peint devient du contenu utile ; disparition du
LCP candidat « squelette » à 204 ms. Risque : faible. Réversible en un fichier.

### Incrément 2 — Extraire le contenu statique en composants serveur

**Objectif** : sortir du bundle client tout le contenu qui n'a pas d'interactivité.

- `src/components/store/store-hero.tsx` (serveur) : en-tête de rayon, H1, compteur,
  puces, `EditorialVisual`.
- `src/components/store/store-seo-sections.tsx` (serveur) : « Comment acheter », FAQ,
  mention région/devise. Le texte FR/EN est **déplacé tel quel**, sans réécriture.
- `src/components/store/store-category-nav.tsx` (serveur) : liens de catégorie SEO
  (`/codes?kind=…`). Le filtrage sur place reste géré par le client, mais la navigation
  par lien fonctionne sans JS (dégradation propre).
- `digital-store-view.tsx` devient un **shell serveur** qui ne rend plus que des enfants
  client (`StoreToolbar`, `DigitalCatalog`, `TelegramShop*`).

**Gain attendu** : `2rb3ja6t6-wlx` (60 Ko / 21 Ko gz) ne contient plus le HTML de la
FAQ ni les textes ; `Price` sort de l'en-tête. Risque : moyen — les tests
`store-locale.test.mjs`, `store-category-state.test.mjs` et `digital-categories.test.mjs`
lisent les fichiers et devront être mis à jour **en même temps** (voir §6).

### Incrément 3 — Grille : interaction client, rendu serveur

**Objectif** : la grille est déjà dans le HTML ; ne pas la re-rendre en JS.

Deux options, à trancher par la mesure :

**3a — `useSearchParams` + rendu serveur des cartes (recommandé)**
- Les filtres deviennent l'**URL** (déjà le cas) et les cartes sont filtrées **côté
  serveur** via `searchParams`, avec `router.replace(..., { scroll: false })`.
- La grille reste un Server Component ; seuls la barre de filtres et le rail sont
  clients.
- `history.pushState` actuel devient un `router.push` : le bouton retour continue de
  fonctionner puisque l'état vit dans l'URL.
- **Risque** : `/codes` est `force-dynamic` et lit déjà Neon ; chaque changement de
  filtre ajouterait un aller-retour réseau (~60–110 ms TTFB local, bien plus en
  production mobile). Il faut donc **garder le filtrage instantané côté client** pour
  l'expérience, et ne pas basculer en full-server. → écarter 3a seul.

**3b — Îlot client mince + pool de cartes (recommandé)**
- Extraire `ProductCard` en composant **serveur** (`src/components/store/product-card.tsx`)
  rendu dans la grille pour l'état initial.
- Client : uniquement `useCatalogFilters` + un composant de grille qui, au changement de
  filtre, affiche/masque les cartes déjà présentes dans le DOM (via `data-*` et un
  `useMemo` sur les identifiants), **sans recréer les nœuds**.
- Avantage : aucun aller-retour réseau, aucune régression de réactivité, et le HTML
  initial ne contient plus de rendu client pour les 9 fiches.
- **Risque** : si le catalogue dépasse quelques centaines de fiches visibles, il faut un
  plafond de rendu (« voir plus ») — déjà anticipé par `content-visibility: auto`.

**Décision recommandée** : 3b, précédée de l'incrément 2. La 3a est notée comme piste
alternative si le nombre de fiches venait à dépasser ~300 visibles.

### Incrément 4 — `EditorialVisual` et `Price` (finitions)

- Rendre l'image LCP **server-rendered** : `EditorialVisual` n'a besoin d'aucun état ;
  il devient serveur, l'image part dans le HTML initial et le `srcset` reste identique.
- `Price` : conserver le composant client pour la conversion, mais l'**envelopper** dans
  un composant serveur qui rend un texte de repli correct (prix en USD) — le visiteur
  sans JS voit un prix, jamais un vide.

**Gain attendu** : `editorial-visual` sort du graphe client ; le LCP image n'attend plus
l'hydratation.

## 5. Gains attendus (ordres de grandeur, à confirmer par mesure)

| Incrément | Effet mesurable attendu | Confiance |
|---|---|---|
| 1 | LCP candidat squelette supprimé ; `elementRenderDelay` −100 à −200 ms | haute (preuve du paint-timing) |
| 2 | −15 à −25 Ko gz de JS sur `/codes` | moyenne (à mesurer chunk par chunk) |
| 3b | −30 à −40 Ko gz supplémentaires ; grille non re-rendue | moyenne |
| 4 | LCP image découplé de l'hydratation | haute |

**Objectif réaliste** : Perf `/codes` de 76 → **85–88**, LCP de 4,8 s → **3,4–3,8 s**,
TBT de 275 ms → **≤ 150 ms**. La cible 90 n'est pas garantie : react-dom (72 Ko gz) et
le CSS (40 Ko gz) restent des coûts fixes.

## 6. Risques et parades

| Risque | Parade |
|---|---|
| Régression des filtres / historique / recherche | Tests Playwright dédiés AVANT refactor (scénario complet, §7) |
| Tests lisant les anciens fichiers par chemin | Les mettre à jour dans le même commit ; ne jamais supprimer une assertion sans équivalent |
| Contenu SEO déplacé mais tronqué | Diff du texte rendu FR et EN avant/après (comparaison octet par octet sur le `<main>`) |
| Hydratation cassée (nouveaux îlots) | Vérifier 0 erreur React sur `/codes` et `/codes?kind=…` |
| `force-dynamic` + cache | Ne pas changer la stratégie de cache ; le refactoring est présentationnel |
| Perte du rendu sans JS | Le HTML doit contenir les 9 fiches et la FAQ, vérifié par `curl` |
| Régression sur les autres pages | Lighthouse sur les 8 URL après chaque incrément, pas seulement `/codes` |

## 7. Plan de validation (pour chaque incrément)

1. `curl` : présence des 9 fiches + FAQ dans le HTML (rendu serveur effectif).
2. Playwright : filtrer par famille, par région, trier, rechercher, revenir en arrière,
   vérifier l'URL et le nombre de cartes affichées ; `?kind=` direct ; panne `degraded`.
3. `node --test scripts/*.test.mjs` (1 490 tests aujourd'hui) + tsc + lint + build.
4. Lighthouse `/codes` ×3 (médiane) **et** les 7 autres URL (non-régression).
5. `node scripts/audit-prod.mjs` (sécurité) + vérification CSP inchangée.
6. Comparaison chiffrée avant/après publiée dans le rapport de la PR.

## 7 bis. Résultats réellement mesurés (2026-12-08)

### Livré et vérifié : double-optimisation des visuels de carte

**Constat** : chaque carte dont le visuel est un fichier importé affiche ce même
fichier **deux fois** — le visuel net (`q=80`) et un fond flouté
(`blur-xl`, opacité 55 %) qui comble les bandes d'une jaquette hors format 2:3.
Le fond demandait un candidat de **384 px** (~18 Ko) pour un rendu illisible à ce
niveau de flou.

**Correctif** : `sizes="96px"` sur le fond décoratif (6 lignes commentées dans
`digital-catalog.tsx`). Aucun changement visuel, aucun changement de balisage
sémantique (`aria-hidden` conservé).

| Mesure | Avant | Après |
|---|---|---|
| Candidat du fond flouté | `w=384` (~18 Ko/carte) | `w=256` (3–9 Ko/carte) |
| Transfert images de cartes | référence | **−48 Ko** |
| TBT `/codes` | 275 ms | **190 ms** |
| Score Perf `/codes` | 76 | **78–79** (3 passes) |
| LCP `/codes` | 4,80 s | 4,8–5,1 s (**inchangé** : l'image LCP est la bannière, pas une carte) |

**Garde-fou** : nouveau test `scripts/game-covers.test.mjs` —
« le fond flouté d'une carte reste au plus petit candidat ». Vérifié par
mutation : remettre `sizes={sizes}` fait échouer le test (11 pass / 1 fail),
le code corrigé le fait repasser (12 pass).

### Pistes écartées par la mesure (pas par intuition)

| Piste | Mesure | Décision |
|---|---|---|
| Préconnexions / dns-prefetch | Aucune origine tierce contactée sur `/codes` (toutes les requêtes sont same-origin) | **inutile**, non ajouté |
| Optimiseur `/_next/image` abusable | `q=1` → 400, `q=100` → 400, hôte externe → 400 ; `w=3840` → 200 mais borné aux tailles déclarées | conforme, rien à corriger |
| TBT `/demos` (pic à 644 ms) | Re-mesuré 3× : 290 / 330 ms, Perf 75–76 — le pic était un outlier de la machine | pas de régression, rien à corriger |
| `loading.tsx` racine | Paint-timing : squelette à 204 ms, LCP réel 448–516 ms ; le squelette n'est **pas** le LCP final sur `/codes` | gain plus faible qu'annoncé en §4 ; l'incrément 1 reste utile mais secondaire |

## 8. Autre audit en cours — pistes hors `/codes`

| Piste | Observation | Risque |
|---|---|---|
| Budget JS par route | 20 chunks sur `/codes`, 27 requêtes JS | à surveiller via `bundle-analysis.yml` |
| `analytics` (2 × 1,7 Ko) | 2 scripts `script.js` chargés | faible |
| `0cz1d0mv5g_q7` (39 Ko gz) | polyfill `noModule`, non demandé par les navigateurs modernes | nul (dead weight) |
| Préconnexions | aucune `preconnect` ; `preload` image et police présents | à évaluer |
| CSS bloquant 40 Ko | 100 % utilisé, rien à couper sans toucher au design | à ne pas forcer |

## Annexe A — Reproduction

```bash
npm ci && npm run build
npx next start -p 3100 -H 0.0.0.0

# Lighthouse (3 passes)
cd .cache/lh
LD_LIBRARY_PATH=/tmp/libs URLS="/codes" BASE_URL=http://127.0.0.1:3100 \
  LABEL=codes_base node lighthouse-run.mjs

# Poids JS/HTML d'une route
LD_LIBRARY_PATH=/tmp/libs URLX=/codes node .cache/measure-bundle.mjs

# Paint timing / candidats LCP
LD_LIBRARY_PATH=/tmp/libs node .cache/paint-timing.mjs

# Profil CPU (sondage 200 µs, 2,5 s après load)
LD_LIBRARY_PATH=/tmp/libs node .cache/cpu-profile.mjs
```

Outils dans `.cache/` (ignoré par Git). Rien de tout ceci n'est nécessaire en CI.

---

## §8 — Incrément 1 livré : suppression de la frontière `loading.tsx` (2026-12-08)

### Hypothèse testée

Le squelette global `src/app/loading.tsx` (60vh) devenait le premier candidat
LCP de `/codes` (172–204 ms) avant d'être remplacé par le contenu réel. Deux
coûts étaient suspectés : (a) une peinture jetée, (b) le travail de
remplacement des nœuds.

### Quatre variantes mesurées, conditions identiques (mobile LH, serveur local)

| Variante | Perf | TBT | LCP |
| --- | --- | --- | --- |
| `codes_base` (squelette 60vh + blur fix) | 78–79 | 190 ms | 4,8–5,1 s |
| Squelette **local** à `/codes` (8 cartes) | 72–73 | 340–390 ms | 4,9–5,0 s |
| Squelette global **minimal** (barre 3px) | 71–77 | 210–410 ms | 4,9–5,2 s |
| Frontière Suspense locale sur la grille | 69–78 | 280–480 ms | 4,6–5,0 s |
| **Aucune frontière `loading.tsx`** | **84–85** | **80–140 ms** | **4,0–4,5 s** |

**Conclusion contre-intuitive mais nette : ce n'est pas la taille du squelette
qui coûte, c'est l'existence de la frontière elle-même.** Même une barre de
3 px, même un repli local de 1,5 px, coûtent 10 à 12 points : la frontière
force le serveur à envoyer la page en **deux phases** (coquille, puis flux),
ce qui ajoute un aller-retour et une peinture que React jette.

### Ce qui a été livré

- `src/app/loading.tsx` **supprimé** (et non remplacé par un autre).
- `src/components/nav-pending-indicator.tsx` : indicateur de navigation par
  lien via `useLinkStatus` (Next 16). Coût serveur nul, aucun streaming.
  Il pose `aria-busy="true"` sur le lien pendant l'attente et affiche un point
  discret. Comportement vérifié en réel : `aria-busy` + point visibles de
  1,2 s à 3,8 s, puis nettoyés ; aucun état bloqué.
- `scripts/error-boundaries.test.mjs` : le test d'accessibilité ne vérifie
  plus la présence d'un fichier mais le **comportement** (état annoncé et
  dérivé du routeur). Un second test empêche le retour silencieux de
  `loading.tsx` sans mesure.

### Résultats mesurés (8 pages, même protocole)

| Page | Avant (base) | Après | Δ |
| --- | --- | --- | --- |
| `/` | 82 | **88** | +6 |
| `/demos` | 75–76 | **87** | +11 |
| `/pricing` | 86 | **89** | +3 |
| `/contact` | 85 | **90** | +5 |
| `/services` | 83 | **86** | +3 |
| `/services/fix-optimize` | 87 | **89** | +2 |
| `/codes` | **79** | **84** | +5 |
| `/codes/steam-wallet` | 88 | 88 | 0 |

`/codes` : TBT **190 ms → 90 ms**, LCP **4,8–5,1 s → 4,2 s**. Aucune page ne
recule (les écarts ≤3 points sont dans le bruit LH). CLS ≤ 0,018 partout.

### Pourquoi l'UX ne régresse pas

- Rendu serveur : TTFB observé **54 ms**, HTML complet. Aucun écran d'attente
  n'existe donc à montrer — vérifié aussi avec un mandataire à +600 ms : le
  texte utile arrive sans écran vide.
- Navigation client : l'ancienne page reste affichée jusqu'au nouveau contenu
  (vérifié : `blankFlash: false`), et l'indicateur par lien prévient pendant
  l'attente.
- Accessibilité : l'attente reste annoncée (`aria-busy` sur le lien, texte
  alternatif), testée.

### Vérifications

`npx tsc --noEmit` propre · `npm run lint` 1 avertissement préexistant ·
`node --test scripts/*.test.mjs` **1 492 / 0** · smoke Playwright 9/9 ·
mesure fonctionnelle `/codes` (filtres famille/plateforme/prix, tri,
recherche 20→12, retour navigateur, réinitialisation, facettes, rail mobile).

### Point d'honnêteté sur les parcours commerciaux

En sandbox, `DATABASE_URL` est absente : le catalogue est servi en mode
dégradé et les produits affichent « بانتظار البيع » (waitlist), donc le bouton
« شراء » n'apparaît pas. **Vérifié à la base `b5bc160` : comportement
identique** (`buy: 0`, `waitlist: 1`). Ce n'est pas une régression de cet
incrément, et aucun fichier commercial n'est touché (`git diff` : uniquement
`loading.tsx`, `navbar.tsx`, le nouvel indicateur et le test).

---

## §9 — Incrément 2 livré : plus aucune carte préchargée (2026-12-08)

### Ce que la mesure a écarté (avant de coder)

L'incrément 2 prévoyait de sortir du JavaScript client les blocs statiques
(héros, FAQ, navigation catégories). Mesure préalable :

- Le JS client de `/codes` est de **903 KB bruts** dont `react-dom` 228 KB et
  le routeur 113 KB. Les modules de contenu statique pèsent **quelques Ko**
  (la FAQ n'est même pas dans un chunk client identifié par son nom).
- Après l'incrément 1, le TBT de `/codes` est à **90 ms, score 0,98/1** :
  il n'y a plus de temps de blocage à récupérer.

**Conclusion : déplacer le contenu statique côté serveur n'aurait produit
aucun gain mesurable pour un risque de régression visuelle réel.** Cette
partie de l'incrément 2 est donc **écartée par la mesure**, pas par paresse.
Le rendu serveur du héros et de la FAQ existe déjà (le HTML les contient) ;
seul leur composant est client à cause des hooks de locale/devise.

### Ce que la mesure a trouvé à la place

Deux photos de produits étaient **préchargées** (`rel=preload`, `w=256`) parce
que les deux premières cartes du DOM portaient `priority={index < 2}`. La
grille commence sous la ligne de flottaison ; ces images entraient en
concurrence avec l'image éditoriale, seule véritable image LCP.

### Changement

`AdminCoverImage` et la couverture de repli ne sont plus jamais prioritaires :
`loading="lazy"` + `fetchPriority="auto"` pour toutes les cartes. Le HTML de
`/codes` ne contient plus qu'**un seul** `preload` d'image : celle du LCP.

### Résultats mesurés

| Mesure | Avant inc. 2 | Après inc. 2 |
| --- | --- | --- |
| `/codes` (médiane de 3) | 84 | **86** (84/86/87) |
| LCP `/codes` | 4,2 s | **3,9 s** |
| Images dans le HTML | 3 preloads | **1** preload |
| CLS au défilement | — | **0** |
| Cartes chargées après scroll | 18/18 | **18/18** |

8 pages après l'incrément 2 : `/` 88 · `/demos` 87 · `/pricing` 85–88
(une mesure à 81 = outlier confirmé) · `/contact` 90 · `/services` 87 ·
`/services/fix-optimize` 93 · `/codes` 86 · `/codes/steam-wallet` 87.
Aucun recul par rapport à l'incrément 1.

### Garde-fou

Nouveau test dans `scripts/game-covers.test.mjs` : aucune carte ne doit
reporter `priority={index < n}`, `eager` par index ou `fetchPriority="high"`.
Suite : **1 493 / 0**.

---

## §10 — Pourquoi le score mobile plafonne (et pourquoi l'incrément 3 est écarté)

### Mesures croisées du LCP sur `/codes`, après incrément 2

| Méthode | FCP | LCP | Commentaire |
| --- | --- | --- | --- |
| Chrome réel, sans bridage | 320 ms | **320 ms** | image téléchargée en 28 ms |
| Chrome, bridage réseau réel (150 ms RTT, 1,6 Mb/s, CPU ×4) | 1 124 ms | **1 124 ms** | FCP = LCP, aucun trou |
| Lighthouse mobile, simulation | 1 376 ms | 3 590 ms | FCP et LCP simulés **différents** |
| Lighthouse observé (non simulé) | 338 ms | **338 ms** | |
| **Lighthouse desktop** | 0,5 s | **1,0 s** | **Perf 99/100**, TBT 0 ms |

### Interprétation

Le trou FCP → LCP de 2,2 s n'existe **que** dans le modèle de simulation
mobile. En bridage réel comme en desktop, le LCP **est** le FCP : l'image
éditoriale est déjà dans le premier rendu. Les 3,6–4,2 s de Lighthouse mobile
mesurent donc la façon dont la simulation ordonnance 329 KB de scripts derrière
un RTT de 150 ms sur un serveur local mono-processus — pas l'expérience du
visiteur.

Le seul chiffre réellement pénalisé est le TTFB simulé (461 ms) : il inclut le
rendu serveur du document (56–57 KB de HTML).

### Décision : incrément 3 écarté par la mesure

L'incrément 3 (îlot client mince + cartes rendues côté serveur) visait à
réduire le TBT et le coût d'hydratation. Après les incréments 1 et 2 :

- TBT `/codes` : **275 ms → 80–90 ms** (score 0,98/1) ;
- TBT desktop : **0 ms** ;
- Aucune tâche longue attribuable au contenu du catalogue n'est mesurée
  après le premier rendu utile.

Il ne reste **aucun temps de blocage à récupérer**. Réécrire la grille en
rendu serveur avec îlot client coûterait un risque fonctionnel élevé
(filtres, recherche, tri, retour navigateur) pour un gain nul. **Incrément 3
annulé seul**, conformément au protocole. L'incrément 4 (enveloppes serveur
`Price`/`EditorialVisual`) tombe pour la même raison : quelques Ko de modules,
aucun effet mesurable sur les métriques déjà au plafond.

### Piste restante identifiée, non implémentée (hors périmètre `/codes`)

Les polices sont déclarées en `font-display: swap` global, mais le preload
n'est émis que pour **une** famille par requête (l'arabe sur une page arabe)
alors que les deux familles sont chargées sur la page. Un preload conditionnel
de la seconde famille (locale mixte arabe/latin) supprimerait un aller-retour
de police sur toutes les pages. Non implémenté ici : cela touche le layout
global, donc hors du périmètre « refactoring `/codes` » et de la branche.

---

## §11 — Contrôle indépendant avant fusion (2026-12-08)

### 1. Accessibilité réelle de l'indicateur

| Vérification | Résultat |
| --- | --- |
| Nom accessible au repos | `الخدمات` (rôle `link`) |
| Pendant l'attente | **`الخدمات (جارٍ التحميل)`**, propriété AX `busy=1` |
| Après navigation | nom restauré à `الخدمات`, `busy` retiré |
| Point clignotant | `aria-hidden`, **jamais exposé** à l'arbre d'accessibilité |
| `prefers-reduced-motion` | `.animate-pulse` neutralisé globalement (globals.css:786) |

**Faiblesse trouvée et corrigée** : `aria-busy` seul est une propriété
technique — un lecteur d'écran ne l'énonce pas comme une information. Le nom
accessible porte désormais l'attente.

**Ce qui est déjà natif et n'a pas été réinventé** : Next annonce le
*changement* de page via `next-route-announcer` (`role=alert`,
`aria-live=assertive`, contenu dans un shadow DOM). Vérifié en réel : titre de
la page cible annoncé à **1 263 ms**. L'indicateur ne duplique pas cette
annonce, il couvre l'attente **avant** la réponse.

**Limite assumée** : un échec définitif de navigation n'est exposé par aucun
hook de `next/link`. L'état est nettoyé dès le retour : on n'annonce pas une
promesse qu'on ne peut pas tenir.

**Ce qui n'a pas pu être testé** : NVDA / VoiceOver / JAWS ne sont pas
installables en sandbox (pas de CDN). Le contrôle porte sur l'arbre
d'accessibilité exposé par Chromium via CDP, qui est exactement ce que ces
lecteurs consomment — mais une validation par un utilisateur réel reste
souhaitable avant une confiance totale.

### 2. Suppression de `loading.tsx` : serveur lent et pages dynamiques

| Scénario | Résultat |
| --- | --- |
| Origine à +3 s, documents `/codes`, `/codes/<slug>`, `/codes/commande` | FCP à 3 328 ms, **jamais d'écran blanc** |
| Navigation client avec page non préchargée (+2,5 s) | L'ancienne page **reste affichée** (aucun flash) |
| Point d'attente visible | **2 006 ms** si non préchargée, 92 ms si préchargée |
| `/admin` non authentifié | **307, corps vide (0 octet)** — aucun HTML admin peint |
| `/tg` | conserve son `loading.tsx` local (surface Telegram) |
| `force-dynamic` sur le panneau admin | aucun HTML statique en cache, redirection avant rendu |

### 3. Régressions fonctionnelles et commerciales

Même script de vérification lancé sur la base `7a2c412` **et** sur l'état
corrigé : **résultats identiques** (4 points « à vérifier », dus au mode
dégradé sans `DATABASE_URL` et à des sélecteurs de test). Aucune différence
introduite. Smoke Playwright 9/9, recherche 20→12 cartes, 1 493 tests, CLS 0.

### 4. Performance après correction

Aucune régression : `/` 88 · `/demos` 89 · `/pricing` 89 · `/contact` 92 ·
`/services` 90 · `/services/fix-optimize` 89 · **`/codes` 90** ·
`/codes/steam-wallet` 88. Accessibilité 100/100 sur les 8 pages.
