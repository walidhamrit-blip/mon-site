# CNSL404 — analyse visuelle de la référence (§2) et plan de reconstruction

> **Version remplacée le 22/12/2026.** La page `/services` actuelle est décrite dans
> [2026-12-22-services-experience.md](2026-12-22-services-experience.md). Le code décrit ici
> reste dans l'historique Git (commit `9f624e8`).

**Date :** 2026-12-21
**Référence :** https://www.cnsl404.com/ — capture pleine page fournie par le
propriétaire : `docs/assets/cnsl404-reference-fullpage.png` (1240 × 5482 px,
desktop). Le fichier `image-1.png` reçu en parallèle s'est révélé être une
capture de la page Nokhba `/creation-sites` (thème sombre/or) : il n'est pas
utilisé comme référence CNSL404.
**Limites de la capture reçue :** desktop uniquement (pas de mobile 390, pas
d'états de survol, pas de vidéo de scroll, pas de valeurs DevTools). Le
responsive Nokhba sera donc construit par adaptation des principes observés
(marges proportionnelles, grilles qui se rabattent, header mobile en plein
écran) et soumis à la validation visuelle du propriétaire.

## Proportions mesurées sur la capture (largeur 1240 px)

| Élément | Mesure observée | Règle déduite |
|---|---|---|
| Marges latérales | ~48 px (3,9 %) | `padding-inline: clamp(20px, 3.9vw, 56px)` |
| Header | transparent, ~56 px de haut ; marque à gauche (~15 px gras) ; capsule centrale blanche arrondie (ombre douce) avec 5 liens ~13 px ; bouton noir plein arrondi à droite | header fixe transparent, capsule centrée, CTA noir |
| Bande halftone | texte géant en points (dégradé de tailles de points, bords qui se dissolvent), ~195 px de haut (15,7 % de la largeur) | texte « NOKHBA » en `background-clip: text` sur grille de points + masque de fondu latéral |
| H1 hero | 3 lignes, ~66 px à 1240 px (≈5,3 vw), graisse moyenne (~500), interlignage ~1,0, chasse resserrée ; italiques sur « move, respond, » (sans, même famille) | `clamp(2.6rem, 5.4vw, 5.4rem)`, graisse 560, `em` en italique |
| Paragraphe hero | colonne droite ~19 % de large, bas-alignée sur le titre, ~14 px | grille 7/3, `align-items: end` |
| Bande pixel | skyline de rectangles noirs de hauteurs variées + particules carrées, sur fond blanc | SVG généré (rectangles déterministes), hauteur ~7 vw |
| Bande noire wordmark | fond noir quasi pur, texte géant (~150 px) en noir légèrement plus clair, effet embossé (lumière en haut, ombre en bas), ~92 % de large | « NOKHBA » embossé, aucun asset tiers |
| Vide blanc | ~685 px pleins de blanc cassé entre la bande noire et la section suivante | respiration extrême assumée (`~38vh`) |
| Bande noire fine | ~110 px, bord inférieur pixel qui se dissout dans le blanc | variante inversée du SVG pixel |
| « Why work with me » | eyebrow ~11 px capitales espacées ; titre gauche ~40 px/4 lignes (≈3,2 vw) ; 3 items à droite (icône ~18 px, titre ~20 px, texte ~14,5 px) ; 2 boîtes stats gris très clair (~265×300) sous le titre, chiffre ~40 px en haut, légende en bas | grille 12 colonnes asymétrique 6 / 5 décalée |
| Boutons centraux | pill noire pleine + pill blanche bordée, centrés après un grand vide | rangée centrée |
| Selected work | 3 panneaux pleine largeur bord à bord, séparés par des filets verticaux, fond noir | galerie Nokhba : captures réelles de démos, zoom lent au survol |
| Services | fond noir ; rangée 3 colonnes séparées par filets verticaux : sélecteur radio (« Choose a service », point plein = sélection), énoncé + checklist, checklist en capitales mono espacées à droite | sélecteur radio des 6 services Nokhba + panneau (description, inclus, prix vivant, délai, CTA) |
| CTA contact | pill blanche géante centrée (~28 px) avec cercle noir fléché ↗ à l'intérieur, après un grand vide noir | « Say hello » → pill devis Nokhba + cercle flèche |
| Footer | fond noir, filet supérieur ; 3 groupes : `STATUS` (point vert + texte), `EMAIL` (adresse + mini-bouton COPY bordé), `ELSEWHERE` (liens + ↗) | footer local `/services` : statut « Open services », e-mail réel + copie, réseaux réels |
| Clôture | dégradé vertical noir → blanc cassé (~250 px), puis « Back to top ↑ » souligné, petit, aligné à droite sur fond clair | dégradé + retour en haut |

Hauteur totale de la page de référence : 5482 px pour 1240 px de large
(4,42 × la largeur) — une page très aérée, lente, presque silencieuse.

## Mapping vers Nokhba (contenus réels uniquement)

| Référence | Reconstruction Nokhba |
|---|---|
| Header (marque + capsule + « Email me ») | `ReferenceHeader` réservé à `/services` : marque NOKHBA → accueil, capsule d'ancres de la page (About/Work/Services/Process/FAQ), bascules langue/thème préservées, CTA devis noir → `/contact`, menu mobile plein écran |
| Hero halftone + H1 italique + paragraphe droit | halftone « NOKHBA », H1 Nokhba existant (mots accentués en italique EN / soulignés AR), texte dictionnaire existant à droite, réponse courte `#services-answer` conservée (JSON-LD speakable) |
| Bande pixel + wordmark embossé | SVG pixel original + « NOKHBA » embossé |
| Why work with me (3 items + stats) | « Pourquoi nous » : les 3 arguments réels existants + 2 boîtes (6 services, prix d'entrée calculé) |
| Selected work (panneaux sombres) | captures locales réelles des démos publiées, légendes + liens `/demos/[slug]` |
| Services (radio + checklist mono) | les **6 services réels**, prix/délais dynamiques, prestations incluses, CTA fiche/devis ; comparaison existante en version sombre éditoriale |
| Experience (chronologie) | processus 01-03 en lignes numérotées (rendu « chronologie ») |
| Say hello + footer + dégradé | contact sombre (pill géante devis, WhatsApp, e-mail/téléphone réels), footer local 3 colonnes (statut, e-mail + COPY, réseaux réels), dégradé + retour en haut |

## Décisions techniques

- Nouveau frontend autonome dans `src/components/services-experience/`
  (`ReferenceHeader`, `ServicesExperience`, décor pixel) construit **à côté**
  de l'ancienne vue, puis raccordé à `/services` après QA. L'ancienne vue
  (`services-hub-view.tsx`) reste dans le dépôt, récupérable.
- Styles isolés : `src/app/services-experience.css`, importé uniquement par la
  page `/services`. Le header/footer/ribbon globaux sont masqués **sur cette
  route seule** via `body:has(.svc2-root)` — les autres pages sont inchangées
  (vérifié par la suite de tests complète).
- Polices : celles du site (Cairo/IBM Plex Arabic/Tajawal), aucune nouvelle
  police ni dépendance. Italique EN synthétique sur la même famille (comme la
  référence), pas de serif de substitution.
- Animations : entrées CSS du hero, `Reveal` existant au scroll, transitions
  sobres (transform/opacity), `prefers-reduced-motion` coupe tout.
- Aucun prix codé en dur : prix vivants via `<Price>` et livraison via
  `resolveServiceLanding`, comme dans l'ancienne vue.

## Réalisation (2026-12-21)

Nouveau frontend autonome construit à côté de l'ancienne vue, puis raccordé
à `/services` après QA :

- `src/components/services-experience/reference-header.tsx` — header fixe
  réservé à `/services` (marque, capsule d'ancres, CTA devis, langue/thème
  via les providers existants, menu mobile plein écran).
- `src/components/services-experience/pixel-edge.tsx` — skyline pixel SVG
  originale (valeurs arrondies pour une hydratation identique SSR/client).
- `src/components/services-experience/services-experience.tsx` — composition
  complète : hero halftone « NOKHBA », pixel, bandeau embossé, vide blanc,
  bande pixel fine, Why asymétrique + stats dynamiques, selected work
  (3 captures réelles de démos), services en sélecteur radio (6 services,
  prix/délais dynamiques, comparaison sombre), processus chronologique,
  FAQ, contact sombre à pill géante, footer local (statut, e-mail + COPY,
  réseaux réels), dégradé et retour en haut.
- `src/app/services-experience.css` — système visuel propre scopé `.svc2-*`.
  Sur cette route seule, header/footer/ribbon/chatbot/back-to-top globaux
  sont masqués (`body:has(.svc2-root)`) ; vérifié sans effet sur `/`,
  `/codes` et `/services/[service]` (header global `display:block`).
- `src/app/(site)/services/page.tsx` — raccordement vers la nouvelle
  expérience (mêmes props serveur, mêmes JSON-LD/métadonnées).
- L'ancienne vue `services-hub-view.tsx` reste dans le dépôt (non utilisée),
  récupérable ; la v1 sauvegardée est `9ecc33b`.

### Validation mesurée (navigateur réel, dev local)

- Largeurs AR 1440/1280/1024/768/390/360 et EN 1440/1024/390 : aucun
  débordement horizontal, 6 radios, `#services-answer` présent, ordre DOM
  `about>work>services>process>faq>contact`, header global masqué,
  header autonome visible. Le seul `img` « cassé » est l'avatar du chatbot
  global volontairement masqué (invisible, jamais chargé).
- Clic 4e service (AR+EN) : panneau « تصميم وهوية » / « Branding & Design »,
  prix et délai dynamiques. Menu mobile 390 ouvert, bascule thème sombre
  fonctionnelle. Console : 2 erreurs préexistantes du sandbox uniquement,
  hydratation propre (contrôle `/` également propre).
- Suite complète : 1569/1569. Typecheck, ESLint (fichiers modifiés), build,
  `git diff --check` : OK.

### Captures jointes à la PR (docs/assets/)

- `cnsl404-reference-fullpage.png` — capture de référence fournie par le propriétaire
- `comparison-cnsl404-vs-nokhba.jpg` — côte à côte pleine page (référence | Nokhba)
- `nokhba-services-1440-fullpage.jpg` — reconstruction AR 1440 pleine page
- `nokhba-services-en-1440-hero.jpg` — hero EN 1440
- `nokhba-services-mobile-390.jpg` — hero AR mobile 390

### Écarts restants assumés

- Pas de capture mobile/états/vidéo ni de valeurs DevTools de la référence :
  le responsive est inféré des principes mesurés (marges proportionnelles,
  grilles rabattues, menu plein écran) et reste soumis à validation visuelle
  du propriétaire contre le site réel sur mobile.
- Polices du site conservées (Cairo/IBM Plex Arabic) au lieu d'une grotesque
  externe ; italique EN synthétique sur la même famille, comme la référence.
- Halftone recréé en grille de points CSS + fondu (points uniformes contre
  points de taille variable dans l'original) ; skyline pixel en SVG original.
- Les panneaux « selected work » de la capture de référence apparaissent
  noirs (rendu WebGL/images absent en capture pleine page) : Nokhba y
  affiche ses vraies captures de démos, légendes en barre noire.
- Header fixe : fond translucide ajouté dès le défilement pour rester
  lisible sur les sections noires (comportement non observable sur capture
  statique).
