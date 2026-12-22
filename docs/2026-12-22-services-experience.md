# Page `/services` — refonte du 22/12/2026

Direction artistique reprise du prototype « Claude Sonnet 5.5 High » (dossier Drive
`sonnet 5.5 frontend`), portée sur les données, les liens, les deux langues et le thème du
site. Elle remplace la version décrite dans
[2026-12-21-cnsl404-reference-analysis.md](2026-12-21-cnsl404-reference-analysis.md).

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
| `…/interactions.tsx` | Bandeau, FAQ, demande de devis, copie de l'adresse |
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
| Autres pages comparées à `main` | 62 captures identiques au pixel, textes identiques |
| Fuites | aucune boucle hors écran ; mémoire et écouteurs stables sur 20 allers-retours |

Lighthouse local, médiane de trois passes :

| Page | Performance | Accessibilité | Bonnes pratiques | SEO | LCP | CLS |
| --- | --- | --- | --- | --- | --- | --- |
| Arabe, mobile | 96 | 100 | 100 | 100 | 1,5 s | 0,005 |
| Anglais, mobile | 95 | 100 | 100 | 100 | 1,5 s | 0,001 |
| Arabe, bureau | 100 | 100 | 100 | 100 | 0,4 s | 0,007 |
| `main`, arabe mobile | 80 | 100 | 100 | 100 | 4,5 s | 0 |

## Limites connues

- Contrôlé dans Chromium uniquement. Safari et Firefox n'étaient pas disponibles dans
  l'environnement de travail.
- Sans JavaScript, le site affiche son écran d'attente (`(site)/loading.tsx`), comme avant.
- Le sélecteur de langue des **autres** pages change l'adresse sans changer la langue affichée
  avant un rechargement. Constaté sur `main` ; non corrigé ici, car il touche toutes les pages.
  Cause probable et correctif : ajouter `router.refresh()` après `router.replace()` dans
  `src/components/locale-switcher.tsx`, comme le fait l'en-tête de `/services`.
