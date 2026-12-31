# Preuve — viewports Desktop et Mobile des démos

Date : 2026-12-27

## Cause racine

`FullscreenLiveViewer` forçait le mode initial à `mobile` lorsque
`window.innerWidth < 768`. En Desktop, la iframe héritait ensuite de la largeur
du téléphone (`w-full`), au lieu d'avoir son propre viewport de bureau. Le mode
Mobile utilisait aussi `w-full` sur les petits écrans.

## Correctif

- Le mode initial suit `initialMode`, sans détection de la largeur de l'appareil.
- Desktop conserve un viewport d'au moins 1280×800 px ; Mobile conserve 390×844 px.
- Le conteneur de la visionneuse défile en interne sans déborder de la page Nokhba.
- La iframe garde la même clé et la même URL lors des changements de mode.
- Les URLs des projets et le contenu des sites présentés sont inchangés.

## Mesures Chromium sur le build de production

Les mesures ont été lues dans le contexte de la iframe (`innerWidth`,
`innerHeight` et `matchMedia`), pas seulement sur l'élément HTML.

| Contexte | Desktop iframe | Mobile iframe | Media query mobile |
| --- | --- | --- | --- |
| Smartphone 390×844 | 1280×800 | 390×844 | Desktop : non ; Mobile : oui |
| Smartphone 844×390 | 1280×800 | 390×844 | Desktop : non ; Mobile : oui |
| Ordinateur 1280×900 | 1280×800 | 390×844 | Desktop : non ; Mobile : oui |

Projets vérifiés : `myphone-tripoli`, `al-manhaj-company` et `la-dolce-maison`.
Les changements Desktop ↔ Mobile répétés ont laissé une seule requête iframe et
l'URL de la page principale inchangée. Le redimensionnement n'a pas changé la
sélection Desktop. Le swipe tactile horizontal du conteneur Desktop et les flèches
clavier ont également fait défiler la zone ; la largeur du document principal est
restée égale à celle du viewport.

**Limite de la preuve visuelle :** les hôtes des sites clients sont injoignables
depuis ce bac à sable. Les captures ci-dessous utilisent donc un fixture HTML
intercepté par Playwright, clairement identifié « fixture ». Les dimensions et les
media queries sont des mesures réelles du navigateur ; aucune capture des sites
externes n'est affirmée.

## Captures

### Smartphone — Desktop

![Desktop sur smartphone](assets/demo-viewport-phone-desktop.png)

### Smartphone — Mobile

![Mobile sur smartphone](assets/demo-viewport-phone-mobile.png)

### Ordinateur — Desktop

![Desktop sur ordinateur](assets/demo-viewport-computer-desktop.png)

### Ordinateur — Mobile

![Mobile sur ordinateur](assets/demo-viewport-computer-mobile.png)

## Contrôles automatisés

- `npm run test:demo-viewport` — 5 tests réussis.
- `npm test` — 1718 tests réussis.
- `npm run typecheck` — réussi.
- `npm run build` — réussi.
- `npm run lint -- --no-cache` — 0 erreur, un avertissement préexistant dans
  `src/components/sections/cta-form.tsx`.
