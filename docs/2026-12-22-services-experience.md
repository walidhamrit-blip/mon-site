# Page `/services` — refonte du 22/12/2026

Direction artistique reprise du prototype « Claude Sonnet 5.5 High » (dossier Drive
`sonnet 5.5 frontend`), portée sur les données, les liens, les deux langues et le thème du
site. Elle remplace la version décrite dans
[2026-12-21-cnsl404-reference-analysis.md](2026-12-21-cnsl404-reference-analysis.md).

> **Mise à jour du même jour.** Le composant sert aussi l'accueil, et les textes répétés ont
> été retirés des deux pages (bandeau défilant supprimé, sélecteur de devis sans prix et
> réservé à `/services`). État actuel et captures avant/après :
> [preuves/2026-12-22-passe-editoriale](preuves/2026-12-22-passe-editoriale/README.md).
> Les captures ci-dessous montrent la première version.

## Captures de la version livrée

| État | Ouverture | Page entière |
| --- | --- | --- |
| Arabe, bureau (1440) | [ouverture](assets/services-2026-12-22/ar-bureau-ouverture.webp) | [page](assets/services-2026-12-22/ar-bureau-page.webp) |
| Anglais, bureau (1440) | [ouverture](assets/services-2026-12-22/en-bureau-ouverture.webp) | [page](assets/services-2026-12-22/en-bureau-page.webp) |
| Arabe, mobile (390) | [ouverture](assets/services-2026-12-22/ar-mobile-ouverture.webp) | [page](assets/services-2026-12-22/ar-mobile-page.webp) |
| Anglais, mobile (390) | [ouverture](assets/services-2026-12-22/en-mobile-ouverture.webp) | [page](assets/services-2026-12-22/en-mobile-page.webp) |
| Thème sombre, bureau (arabe) | [ouverture](assets/services-2026-12-22/sombre-bureau-ouverture.webp) | [page](assets/services-2026-12-22/sombre-bureau-page.webp) |
| Thème sombre, mobile (anglais) | [ouverture](assets/services-2026-12-22/sombre-mobile-ouverture.webp) | [page](assets/services-2026-12-22/sombre-mobile-page.webp) |

Référence en haut, version livrée en bas :
[anglais bureau](assets/services-2026-12-22/comparaison-en-bureau.webp),
[arabe bureau](assets/services-2026-12-22/comparaison-ar-bureau.webp),
[arabe mobile](assets/services-2026-12-22/comparaison-ar-mobile.webp).

Dans les captures de page entière, les mots de la présentation sont affichés allumés ; à
l'écran, ils s'allument au défilement.

## Ce qui vient de la référence

**Repris.** Papier, encre et jaune signal ; feuilles arrondies qui se recouvrent ; grands titres
avec un mot en italique sur un trait de surligneur ; nom de la marque en trame de points qui
réagit au pointeur ; en-tête en pastille, compact après défilement ; mots qui s'allument au
défilement ; index des services avec une scène colorée et une illustration animée par service ;
réalisations en grille décalée ; étapes en chiffres géants ; vague de points ; rideau de
changement de langue ; menu qui s'ouvre en cercle ; nom géant en dégradé.

**Corrigé ou amélioré.**

| Référence | Version livrée |
| --- | --- |
| Prix, délais, nombre de services et coordonnées écrits en dur | Lus dans la configuration (`/admin`), prix dans la devise choisie |
| Pas de thème sombre | Thème sombre dessiné, l'alternance claire et foncée devient encre et anthracite |
| Pas de comparaison | Section dessinée dans le même langage, reliée à `/compare` |
| Surligneur coupé entre deux mots en arabe, débordant sur la ligne suivante en anglais | Trait continu sous toute l'expression |
| Étiquettes posées sur les logos des captures | Étiquettes sous le texte de la carte |
| Seul le service ouvert est dans la page | Les six fiches, leurs prix et leurs liens sont dans le HTML initial |
| La hauteur de page change à chaque service survolé | Hauteur constante |
| Menu mobile sans maintien du focus, boutons de langue d'environ 25 px | Focus retenu, Échap, cibles de 44 px |
| Contenu masqué tant que le script n'a pas tourné | Contenu visible par défaut |
| Trame redessinée à chaque image tant qu'elle est visible, couleur relue seulement au redimensionnement | 30 dessins par seconde au repos, couleur suivie au changement de thème |

**Écarté.** Le défilement adouci par `lenis` (dépendance de plus, le navigateur le fait déjà) ;
la mention « prototype » du pied de page ; les liens vers les sites de démonstration externes,
remplacés par les pages `/demos/…` du site ; le titre « Six digital services, priced before we
begin », remplacé par le titre existant de la page, composé de la même façon.

## Organisation

| Fichier | Rôle |
| --- | --- |
| `src/app/(site)/services/page.tsx` | Données, métadonnées, JSON-LD, préchargement des polices |
| `src/components/services-experience/services-experience.tsx` | Composition, rendue sur le serveur |
| `…/header.tsx` | En-tête, menu, rideau de langue |
| `…/service-picker.tsx`, `service-visual.tsx`, `before-after.tsx` | Index, scènes et illustrations |
| `…/interactions.tsx` | FAQ, demande de devis, copie de l'adresse |
| `…/halftone.tsx`, `motion.tsx` | Trames et apparitions |
| `…/price.tsx`, `ui.tsx`, `footer.tsx` | Prix et devise, briques communes, pied de page |
| `src/lib/services-experience.ts` | Textes AR/EN et calculs (délais, accords, sélection des démos) |
| `src/app/services-experience.css` | Styles, tous limités à `.svx` |
| `src/components/site-chrome.tsx` | Retire l'en-tête et le pied de page communs sur cette seule page |

**Modifier un texte** : `src/lib/services-experience.ts` (ou `services-hub-labels.ts` pour les
textes déjà présents avant la refonte). **Modifier un prix, un service ou un contact** :
`/admin` → Réglages, rien à changer dans le code. Un service ajouté reçoit une teinte et une
illustration neutre.

**Nom de la marque** : la page affiche `config.name` et `config.nameAr`. Le nom par défaut du
dépôt est « Nukhba » ; la référence écrivait « NOKHBA ». Changer le nom dans `/admin` le change
partout.

## Vérifications

Constatées le 22/12/2026 sur un build de production local, sans base de données (valeurs de
repli de la configuration), avec Chromium 158.

| Contrôle | Résultat |
| --- | --- |
| ESLint, TypeScript | 0 erreur ; 1 avertissement déjà présent sur `main` (`cta-form.tsx`) |
| Tests automatisés | 1582 réussis sur 1582, dont 13 nouveaux |
| Build de production, `git diff --check` | réussis |
| `npm run seo:check`, `npm run audit:catalog` | 0 erreur, 0 avertissement |
| Interactions dans le navigateur | 47 réussies sur 47 |
| Largeurs de 320 à 2560 px, deux langues, deux thèmes | 44 sur 44 sans débordement |
| axe-core (WCAG 2.2 AA et bonnes pratiques) | 0 règle en défaut dans 5 configurations |
| Autres pages comparées à `main` | 38 routes, 0,091 % de pixels différents au maximum, textes identiques hors marque |
| Fuites | aucune boucle hors écran ; mémoire et écouteurs stables sur 20 allers-retours |

Lighthouse local, relevés du 22 décembre au soir sur la branche `49d8371` (trois passes
pour l'arabe mobile, une pour les deux autres) :

| Page | Performance | Accessibilité | Bonnes pratiques | SEO | LCP | CLS |
| --- | --- | --- | --- | --- | --- | --- |
| Arabe, mobile | 93 (93, 93, 92) | 100 | 100 | 100 | 1,5 s | 0,005 |
| Anglais, mobile | 98 | 100 | 100 | 100 | 1,5 s | 0,001 |
| Arabe, bureau | 98 | 100 | 100 | 100 | 1,1 s | 0,007 |

## Limites connues

- Contrôlé dans Chromium uniquement. Safari et Firefox n'étaient pas disponibles dans
  l'environnement de travail.
- Sans JavaScript, les autres pages du site affichent encore leur écran d'attente
  (`(site)/loading.tsx`). Sur `/services`, le contenu complet s'affiche désormais (voir
  « Sans JavaScript » ci-dessous) ; la correction reste limitée à cette page.
- Le sélecteur de langue des **autres** pages change l'adresse sans changer la langue affichée
  avant un rechargement. Constaté sur `main` ; non corrigé ici, car il touche toutes les pages.
  Cause probable et correctif : ajouter `router.refresh()` après `router.replace()` dans
  `src/components/locale-switcher.tsx`, comme le fait l'en-tête de `/services`.

## Seconde passe — correctifs et contrôle complet (22 décembre, soir)

Cinq défauts restaient ouverts après la livraison. Ils sont corrigés, mesurés, et
verrouillés par des tests. Rien d'autre n'a été touché : cinq fichiers, aucun composant
remplacé, aucune couleur validée changée.

### A. Le bouton « copier » débordait de 8 px

**Cause.** La zone cliquable était portée par un `::after` en `inset: -11px -8px`, donc
huit pixels à droite de la boîte visible : le bouton sortait de sa colonne dans le bloc
contact, et la zone tactile (32 × 23 px) restait sous le minimum de 44 px.

**Correctif.** La zone vit maintenant dans la boîte elle-même : `min-width: 44px`,
`min-height: 44px`, rembourrage ouvert du côté du texte et compensé par des marges
négatives (`margin-block: -10px; margin-inline-start: -8px; padding-block: 10px;
padding-inline-start: 8px`). Le `::after` a disparu.

**Mesures après reconstruction** (Chromium) : 44 × 44 px en arabe et en anglais,
`scrollWidth === clientWidth`, aucun pixel hors de la colonne, aucun débordement d'écran
. Le balayage 320 → 2560 px ne voit plus de
troncature.

### B. Les bulles du site recouvraient les puces sur mobile

**Cause.** `.whatsapp-float`, `.site-chatbot` et `.back-to-top` sont fixes, en bas à
droite. Sur une page faite de blocs pleine largeur, ils passaient par-dessus les puces du
formulaire et les phrases du héros : jusqu'à 1 929 px² de texte recouvert par le seul
bouton « retour en haut ».

**Correctif.** Deux règles, chacune à sa place :

- `src/app/globals.css` masque ces trois bulles **sous 900 px, et seulement sur cette
  page** (`@media (max-width: 899px) { html:has(.svx) … }`). Les widgets appartiennent au
  site : c'est la feuille du site qui les masque, pas celle de la page — un test du dépôt
  interdit d'ailleurs à `services-experience.css` de toucher aux éléments du site, et il a
  attrapé la première version de ce correctif.
- le pied de page gagne un lien texte « عودة إلى الأعلى / Back to top » (`.svx-top-link`,
  cible `#main-content`, 44 px de haut). Il fonctionne sans JavaScript et remplace le
  bouton flottant.

**Mesures.** Recouvrement de texte : 0 position sur 360, 375, 390, 414 et 430 px, dans les
deux langues (contre une soixantaine de positions avant). Pied de page en bas de page, sans
bulle, avec le lien de retour en haut : [arabe](assets/services-2026-12-22/passe2-mobile-bas-ar.webp),
[anglais](assets/services-2026-12-22/passe2-mobile-bas-en.webp). Bascule exacte : à 899 px les
bulles sont masquées et le lien est visible ; à 900 px les bulles reviennent et le lien
disparaît. Le bureau ne change pas. Le lien ramène bien en haut de page (défilement mesuré
6 000 → 0 px).

### C. Sans JavaScript, la page ne montrait que l'écran d'attente

**Cause.** React installe le contenu streamé depuis un segment masqué
(`div[hidden][id^="S:"]`). Sans script, ce segment restait en `display: none` — à cause du
`[hidden] { display: none !important }` de Tailwind, dans `@layer base` — et le visiteur ne
voyait que le squelette `role="status"` de `(site)/loading.tsx`.

**Correctif.** Un bloc `@layer base { @media (scripting: none) { … } }` dans la feuille de
la page : le segment s'affiche, l'écran d'attente et les toiles décoratives que dessinerait
le JavaScript (wordmark en points, vague du contact) disparaissent. Tous les sélecteurs sont
préfixés par `html:has(.svx)` : la règle ne peut pas s'appliquer ailleurs, et elle ne
s'applique que lorsque les scripts sont réellement coupés.

**Mesures.** Sans JavaScript : arabe 390 px → 17 574 px de page, titre principal visible,
écran d'attente masqué ([capture arabe 390 px](assets/services-2026-12-22/passe2-sans-js-ar-390.webp)) ;
anglais 1440 px → 13 534 px, textes, prix et liens présents. Avec JavaScript, rien ne change :
47 interactions sur 47.

### D. Les deux puces pâles de la capture `quote.png`

**Analyse.** La capture est prise juste après le clic : les deux puces cochées apparaissent
délavées. Ce n'est pas un défaut de couleur mais une transition : le fond et la couleur de
la puce passaient en 0,4 s, donc la capture saisissait l'état intermédiaire.

**Décision.** La puce cochée est bien `#FFB800` sur `#0d0d0b` (11,22:1). Seule la
transition a été resserrée à `border-color 0.25s` pour que l'état sélectionné soit immédiat,
sans changer les couleurs. La capture d'origine n'a pas été retouchée.

### Audit des sept thèmes

Les palettes réellement proposées sont `cyber-violet`, `electric-blue`, `neon-lime`,
`plasma-rose`, `solar-orange`, `arctic-cyan` et `royal-gold`
(`src/lib/themes.ts`), chacune avec ses couleurs de jour et de nuit. Elles ne diffèrent que
par l'accent (`--accent`, `--ring`, `--chart-1`, `--accent-hover`) ; les surfaces, le texte
et les bordures sont communs.

Quatorze combinaisons (sept palettes × clair/sombre) ont été mesurées sur `/services` :
`data-theme` appliqué, accent conforme aux valeurs du module, aucune erreur de console,
aucune violation de contraste, aucun débordement, retour en haut lisible dans les deux
modes .

**Décision documentée.** `/services` porte sa propre identité — papier `#f3f0e8`, encre
`#0d0d0b`, signal ambre `#ffb800` — et sa propre variante sombre (`html.dark .svx`). Elle ne
se repeint donc pas avec `--accent` : l'écart entre deux palettes n'est que de 442 px
(0,03 %) en clair et 486 px (0,04 %) en sombre, ce qui est mesuré et voulu. Repeindre la page
avec l'accent du site aurait changé des couleurs validées et la hiérarchie de la page ; le
contraste et la lisibilité, eux, sont vérifiés dans les quatorze combinaisons.

### Revue du diff

Le diff complet a été relu, y compris les fichiers de fond : `services-experience.tsx`,
`header.tsx`, `footer.tsx`, `halftone.tsx`, `service-visual.tsx`, `service-picker.tsx`,
`ui.tsx`, `price.tsx`, `before-after.tsx`, `interactions.tsx`, `motion.tsx`,
`src/lib/services-experience.ts`, `src/app/(site)/services/page.tsx`, `layout.tsx`,
`site-chrome.tsx`, `i18n.tsx`, `themes.ts`, `theme-provider.tsx`, `next.config.ts`,
`src/proxy.ts`, `package.json` et les scripts de contrôle.

Points vérifiés sans anomalie : structure des sections (`aria-labelledby` partout, éléments
décoratifs `aria-hidden`), clés de listes stables, aucun `dangerouslySetInnerHTML`, aucun
`console.log` ni `@ts-ignore` dans les fichiers ajoutés, liens internes et ancres existants
(`#studio`, `#services`, `#work`, `#why`, `#compare`, `#process`, `#faq`, `#contact`,
`#main-content`, `#top`), un seul `<header>`, un seul `<footer>`, un seul `<h1>`, métadonnées
et JSON-LD de la page inchangés, protections d'indexation et en-têtes de sécurité intacts
(`frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN` ; le contournement ne vit que dans
`tools/preview.mjs`), données et prix toujours lus depuis la base et la configuration.

Deux anomalies trouvées et corrigées pendant cette passe : le sélecteur du lien de retour en
haut perdait contre `.svx-footer-end :is(li, a, p)` (spécificité), et les règles sans
JavaScript utilisaient des sélecteurs globaux — désormais limités par `html:has(.svx)`.

Un avertissement de `links.mjs` (« langue perdue ? » sur le lien de langue) a été vérifié
comme un faux positif de son heuristique de texte : le clic mène bien à `/services?lang=en`,
`<html lang="en">`, titre anglais.

### Contrôles finaux

| Contrôle | Résultat |
| --- | --- |
| `npm test` | 1 584 tests, 0 échec |
| `npm run lint` / `tsc --noEmit` | 0 erreur (1 avertissement antérieur, hors page) |
| `next build` | succès |
| Interactions (clics, menus, formulaires, onglets) | 47 sur 47 |
| Largeurs 320 → 2560 px | 44 sur 44, aucun débordement |
| Recouvrement de texte, 360 → 430 px, deux langues | 0 sur 10 |
| axe-core, 5 configurations | 0 règle en défaut |
| Liens internes, deux langues | 45 sur 45 |
| Thèmes × clair/sombre | 14 sur 14 |
| Sans JavaScript | contenu complet, deux langues |

### Ajouts de tests

`scripts/services-experience.test.mjs` gagne deux cas : les bulles du site sont masquées par
`globals.css` sous 900 px sans jamais l'être depuis la feuille de la page, et le bloc
`@media (scripting: none)` reste présent, limité à la page.
