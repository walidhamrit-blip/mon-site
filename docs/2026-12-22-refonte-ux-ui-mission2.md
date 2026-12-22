# Refonte UX/UI — mission 2 (2026-12-22)

Suite du dossier de livraison examiné : la partie « thèmes » était acquise, le
reste (accueil, onglets, boutique, dédoublonnage) ne l'était pas. Ce document
décrit **ce qui a été fait, comment c'est vérifié, et ce qui reste**.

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

## 5. Vérifications exécutées

| Contrôle | Résultat |
| --- | --- |
| `DATABASE_URL="" npm test` | **1586 / 1586** |
| `npx tsc --noEmit` | 0 erreur |
| `npm run lint` | 0 erreur, 1 avertissement préexistant (`src/components/sections/cta-form.tsx`) |
| `next build` | OK |
| axe `color-contrast` sur `/` (N&B clair/sombre, cyber-violet, royal-gold sombre, electric-blue sombre, 390 px) | 0 violation |
| axe `color-contrast` sur `/services` (N&B clair/sombre, royal-gold sombre, electric-blue sombre, plasma-rose clair) | 0 violation |
| axe `color-contrast` sur `/codes` (N&B clair/sombre) | 0 violation |
| `sweep` 320 → 2560 px, clair et sombre | aucun débordement |
| `links` (ar / en) | 29 liens internes par langue, aucun 404 (seul faux positif connu : `?lang=en`) |
| Clavier sur les onglets | flèches, `Home`, `End`, RTL vérifiés au clavier réel |

## 6. Points non terminés / non vérifiés

- **Matrice complète 8 palettes × 2 modes × 4 pages × AR/EN × 3 largeurs** :
  non exécutée intégralement. Les captures et les audits couvrent 6 palettes
  (dont N&B et la signature) sur l'accueil et les prestations, 3 sur la
  boutique. Les combinaisons restantes ne sont pas déclarées conformes.
- `src/components/sections/*` (ancienne accueil) n'est plus monté par `/` :
  les fichiers restent en place, à supprimer dans une passe dédiée une fois
  les derniers consommateurs vérifiés.
- La prévisualisation de ce travail est **locale** (proxy sandbox), pas un
  déploiement Railway ; l'échec Vercel « Account is blocked » est antérieur à
  cette mission et sans rapport avec le code.
