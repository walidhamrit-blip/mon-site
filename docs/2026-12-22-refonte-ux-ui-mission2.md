# Refonte UX/UI — mission 2 (2026-12-22)

Suite du dossier de livraison examiné : la partie « thèmes » était acquise, le
reste (accueil, onglets, boutique, dédoublonnage) ne l'était pas. Ce document
décrit **ce qui a été fait, comment c'est vérifié, et ce qui reste**.

> **Passe éditoriale suivante.** Les répétitions entre sections ont été retirées ensuite :
> tableau, captures avant/après et contrôles dans
> [preuves/2026-12-22-passe-editoriale](preuves/2026-12-22-passe-editoriale/README.md).
> Les captures de l'accueil et de `/services` du dossier `2026-12-22-refonte` montrent
> l'état antérieur.

## 1. Une seule expérience, deux variantes

| Fichier | Rôle |
| --- | --- |
| `src/lib/services-experience-page.ts` (nouveau) | `loadStudioExperience(locale)` : configuration, prestations, démos publiées, comparaisons résolues, contact, moyens de paiement manuels, année. |
| `src/components/services-experience/services-experience.tsx` | `variant="home"` \| `"services"`. Composant serveur ; aucun contenu dupliqué entre les deux pages. |

Répartition des sections (plus de recouvrement `/` ↔ `/services` au niveau des
composants et des données) :

- **Accueil** (`variant="home"`) : `studio`, `offers` (onglets), `work`, `why`,
  `compare`, `process`, `shop`, `contact`.
- **/services** (`variant="services"`) : `services` (les six prestations avec
  leurs prix vivants), `faq`, `contact`.

L'en-tête et le pied internes de l'expérience ne sont rendus que sur
`/services`, qui est la seule page dont la coque publique est masquée
(`src/components/site-chrome.tsx`). L'accueil utilise la navigation publique :
« Boutique digitale » y apparaît au même niveau que le Studio, sur ordinateur
comme sur mobile.

## 2. Onglets d'offres

`src/components/services-experience/service-tabs.tsx` — client, sans requête
réseau (tous les panneaux sont rendus côté serveur, seul `hidden` change).

- Quatre familles : Sites et applications, Services rapides (les six
  prestations, avec leur prix lu dans la configuration), Maintenance et
  abonnements, Solutions par secteur (sous-ensemble de `sectors.ts`).
- Accessibilité : `role="tablist"` / `tab` / `tabpanel`, `aria-selected`,
  `aria-controls`, `aria-labelledby`, une seule tabulation utile
  (`tabIndex={selected ? 0 : -1}`), flèches inversées en RTL, `Home` / `End`,
  anneau de focus visible.
- Aucun témoignage, chiffre ou référence inventé : les textes sans donnée
  publiée restent qualitatifs.

## 3. Boutique digitale

`src/components/services-experience/shop-block.tsx` : bloc de présentation sur
l'accueil, deux accès directs (`/codes`, `/codes/category/gift_card`), **aucune
donnée commerciale** (ni produit, ni prix, ni stock). Le catalogue, les
catégories, la recherche, les filtres, le panier, le parcours de commande et le
suivi restent inchangés.

## 3 bis. Balayage lumineux du nom de marque

Le grand mot « NOKHBA » est une trame de points dessinée sur `<canvas>`. Une
bande de lumière la traverse maintenant en continu, **à l'intérieur des
lettres** : le chemin des points sert de découpe (`ctx.clip(shape)`), la bande
est un dégradé de la teinte de la palette, et le reste de la trame ne bouge pas.

- Rythme : passage de 4,8 s toutes les 7 s, avec un temps de repos (fonction
  pure `sweepAt`, testée).
- Sens de lecture respecté : la lumière remonte le mot de droite à gauche en
  arabe.
- Couleur : `--svx-signal` de la palette courante, jamais une valeur écrite en
  dur. Sur la palette signature, le passage est doré ; en N&B il se lit comme un
  reflet (la lumière retire de la matière au lieu de l'ajouter, puisque les
  points sont déjà blancs sur fond noir).
- `prefers-reduced-motion: reduce` : aucun balayage, la trame reste une image
  fixe. Vérifié en navigateur (trame identique après 900 ms).
- **Six styles de balayage** sont implémentés et se comparent sur l'aperçu avec
  `?lueur=<style>` : `tide` (livré par défaut), `linear`, `ease`, `comet`,
  `diagonal`, `pingpong`.
- **Onde (`tide`)** : la lumière monte du bas vers le haut en traversant toute la
  largeur, la crête se penche puis se redresse, et l'intensité suit une arche
  (elle apparaît et s'efface). Un balayage radial avait été essayé d'abord : sur
  une trame aussi large et plate il ne laissait voir que deux taches aux
  extrémités, il a donc été abandonné.
- Coût : 59 i/s mesurées pendant le passage, 30 i/s au repos, boucle coupée
  hors écran (`IntersectionObserver`) et libérée au démontage.

## 4. Thèmes appliqués à toute la coque

Deux causes, deux corrections :

1. `src/app/universes.css` réécrivait `--background` / `--accent` du Studio
   (identité papier/encre) : la palette du visiteur n'atteignait jamais la
   coque. L'identité est désormais limitée à la palette signature
   (`cyber-violet`, ou absence de choix) et un bloc « 3 bis » branche toutes
   les autres palettes sur les variables `--theme-*`.
2. `universeUsesVisitorPalette()` ne renvoyait vrai que pour la boutique : la
   palette est maintenant disponible partout (accueil, Studio, prestations,
   boutique). Le thème par défaut reste `cyber-violet`.

Contrastes corrigés au passage (mesurés, pas déclarés) :

- carte de prestation active : le texte suit la teinte réellement peinte
  (`--svx-tint-fg`) au lieu de la couleur du document ;
- palette N&B : les teintes de service sont neutralisées jusque dans le style
  en ligne des cartes ;
- bouton « copier » : plus d'accent en couleur de texte (illisible sur les
  palettes rose / or).

## 5. Contenus balisés alignés sur le visible

- Le second bouton du héros pointe vers une section qui existe : `#studio` sur
  l'accueil, `#services` sur `/services` (`opening.exploreHref`), verrouillé par
  un test.
- L'accueil n'affiche aucune FAQ : plus aucun `FAQPage` déclaratif n'y est
  publié. La FAQ visible de `/services` garde son balisage, issu de la même
  source (`servicesHubFaqs`).

## 5 bis. Vérifications exécutées

| Contrôle | Résultat |
| --- | --- |
| `DATABASE_URL="" npm test` | **1605 / 1605** (après la passe éditoriale) |
| `npx tsc --noEmit` | 0 erreur |
| `npm run lint` | 0 erreur, 1 avertissement préexistant (`src/components/sections/cta-form.tsx`) |
| `next build` | OK |
| axe (contraste, noms de boutons/liens, ARIA, ids) : 8 palettes × 2 modes × 4 pages × 3 largeurs × 2 langues | **384 combinaisons = 384 exécutions, 0 violation** |
| `sweep` 320 → 2560 px, clair et sombre | aucun débordement |
| `links` (ar / en) | 29 liens internes par langue, aucun 404 (seul faux positif connu : `?lang=en`) |
| Clavier sur les onglets | flèches, `Home`, `End`, RTL vérifiés au clavier réel |

## 6. Commandes et couverture de la matrice

```bash
# tests, types, lint, build
DATABASE_URL="" npm test
npx tsc --noEmit
npm run lint
npx next build

# débordements, liens, contrastes (serveur de prévisualisation sur :3100)
node docs/preuves/2026-12-22-passe-editoriale/controle-pages.mjs
node docs/preuves/2026-12-22-refonte/matrice-axe.mjs   # matrice complète
```

La matrice complète fait **8 palettes × 2 modes × 4 pages × 3 largeurs ×
2 langues = 384 combinaisons**, et **384 exécutions axe** ont été lancées, une
par combinaison (`docs/preuves/2026-12-22-refonte/matrice-axe-resultat.json`) :

| Page | Route | Exécutions | Échecs |
| --- | --- | --- | --- |
| Accueil | `/` | 96 | 0 |
| Prestations | `/services` | 96 | 0 |
| Offres Studio | `/creation-sites` | 96 | 0 |
| Boutique | `/codes` | 96 | 0 |
| **Total** | | **384** | **0** |

Chaque page est parcourue sur les 8 palettes (`cyber-violet`, `electric-blue`,
`neon-lime`, `plasma-rose`, `solar-orange`, `arctic-cyan`, `royal-gold`,
`black-white`), en clair et en sombre, à 390 / 768 / 1440 px, en arabe et en
anglais. Règles axe activées : `color-contrast`, `button-name`, `link-name`,
`aria-valid-attr-value`, `duplicate-id`.

Ce que cet audit **ne** couvre pas : la revue œil par œil des 384 rendus. Les
captures de `docs/preuves/2026-12-22-refonte/` couvrent l'accueil, les onglets,
le bloc boutique, le menu mobile, `/services` et `/codes` en N&B (clair et
sombre) et quelques palettes.

## 7. Points non terminés / non vérifiés

- `src/components/sections/*` (ancienne accueil) n'est plus monté par `/` :
  les fichiers restent en place, à supprimer dans une passe dédiée une fois
  les derniers consommateurs vérifiés.
- La prévisualisation de ce travail est **locale** (proxy sandbox), pas un
  déploiement Railway ; l'échec Vercel « Account is blocked » est antérieur à
  cette mission et sans rapport avec le code.
