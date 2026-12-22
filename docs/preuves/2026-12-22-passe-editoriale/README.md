# Preuves — passe éditoriale de `/` et `/services` (2026-12-22)

Règle appliquée : **une information, un emplacement principal**. Avant = `7f3be12`,
après = version livrée, toutes deux construites en production locale sans base de données.

| Page | Arabe | Anglais |
| --- | --- | --- |
| Accueil, 1440 px | [avant / après](accueil-ar-bureau.webp) | [avant / après](accueil-en-bureau.webp) |
| Accueil, 390 px | [avant / après](accueil-ar-mobile.webp) | [avant / après](accueil-en-mobile.webp) |
| `/services`, 1440 px | [avant / après](services-ar-bureau.webp) | [avant / après](services-en-bureau.webp) |
| `/services`, 390 px | [avant / après](services-ar-mobile.webp) | [avant / après](services-en-mobile.webp) |

Huit thèmes, clair puis sombre : [accueil](themes-accueil.webp) (ouverture, onglets,
boutique) et [`/services`](themes-services.webp) (ouverture, fiche). Les langues alternent
d'une colonne à l'autre.

Les captures longues sont assemblées écran par écran ; les éléments fixes (en-tête, bulles)
n'y figurent que sur le premier écran.

## Longueur

| Page | Mots AR | Mots EN | Hauteur AR 1440 / 390 | Hauteur EN 1440 / 390 |
| --- | --- | --- | --- | --- |
| `/` | 1056 → 705 | 1217 → 826 | 12231 → 10813 / 16202 → 13528 px | 12546 → 10877 / 16786 → 13956 px |
| `/services` | 703 → 612 | 792 → 695 | 7016 → 6871 / 8428 → 8168 px | 6949 → 6783 / 8756 → 8468 px |

Mots : texte affiché dans la page à 1440 px, onglet et question ouverts par défaut.

Occurrences dans ce texte, avant → après (anglais) :

| Expression | `/` | `/services` |
| --- | --- | --- |
| Nom ou reprise de « Restyle an Old Website » | 6 → 0 | 6 → 4 |
| « New section », « landing page », « Fix & Optimize » (chacune) | 6 → 0 | 4 → 2 |
| « 24 hours » | 3 → 0 | 2 → 1 |
| « Free to start » | 5 → 0 | 0 → 0 |
| Prix écrit ou fixé par écrit | 7 → 0 | 3 → 1 |
| USDT | 11 → 2 | 21 → 13 |

Sur l'accueil, les noms des prestations apparaissent à l'ouverture de l'onglet « Quick
services ». Sur `/services`, il reste la liste des fiches, le sélecteur de devis et la fiche
ouverte ; « USDT » accompagne chaque prix.

## Répétitions supprimées, contenus conservés

| Information | Avant | Emplacement conservé |
| --- | --- | --- |
| Liste des six prestations | hero, réponse courte, présentation du Studio, bandeau défilant, sélecteur de devis, onglets | Accueil : onglet « Services rapides ». `/services` : fiches ; le sélecteur sert à composer la demande |
| Prix des prestations | réponse courte, onglets, sélecteur de devis, fiches | Onglet « Services rapides » et fiches, lus dans la configuration |
| Prix d'appel, délai le plus court, nombre de services | hero, chiffres et arguments, sur les deux pages | Chiffres en tête de `/services` |
| Prix écrit avant de commencer | six endroits | Étape 2 de la méthode (accueil), introduction des fiches (`/services`) |
| Travail à distance | arguments, réponse courte, FAQ | Pilier 3 (accueil), réponse courte et FAQ (`/services`) |
| Réponse en deux heures | arguments, contact, étapes, FAQ | Un argument (accueil), FAQ (`/services`) |
| USD et USDT | arguments, réponse courte, contact, introduction, FAQ | Un argument (accueil), introduction des fiches et FAQ (`/services`) |
| « Fix & Optimize » | onglets 2 et 3 | Onglet 2 ; l'onglet 3 présente l'abonnement |
| Exemples de sites | onglet 1 et section Réalisations | Section Réalisations |
| « Free to start » sur les cinq comparaisons | cinq lignes identiques | Cinq critères distincts, repris de `/compare` |
| Phrase générique sur les six cartes rapides et les cartes secteurs | texte identique partout | Description propre à chaque service ; titre seul pour les secteurs |

Conservés sans changement : quatre onglets, routes, bloc et liens de la boutique, étapes,
offre de site complet, FAQ, coordonnées.

## Défauts corrigés au passage

- Titres arabes des onglets et de la boutique affichés à 16 px (la règle RTL ignorait leur
  taille) : tailles arabes définies et couvertes par un test.
- Boutons de la boutique collés au texte.
- « managed in the admin panel » retiré du texte public de la boutique.
- « Nos produits numériques » affiché dans le pied de page anglais : « Our digital products ».

## Contrôles

Relevés sur le code livré, synchronisé avec la PR #393 jusqu’à `05c7ae7`. Ce dernier commit ne
touche que des tests et de la documentation : le site construit est identique.

| Contrôle | Résultat |
| --- | --- |
| `DATABASE_URL="" npm test` | 1617 / 1617 |
| `npx tsc --noEmit`, `npx next build` | 0 erreur, réussi |
| `npm run lint` | 0 erreur, 1 avertissement antérieur (`cta-form.tsx`) |
| `npm run seo:check` | 155 pages, 0 erreur, 0 avertissement |
| `npm run audit:catalog` | 9 fiches conformes sur 9 |
| `../2026-12-22-refonte/matrice-axe.mjs` | 384 exécutions, 0 violation |
| `controle-pages.mjs` : largeurs | 96 mises en page de 320 à 2560 px, aucun débordement |
| `controle-pages.mjs` : liens | 117 liens internes vers 86 pages, ancres comprises, aucun cassé |
| `controle-pages.mjs` : console | 0 erreur ; 1 avertissement antérieur par page d'accueil (police Cairo préchargée, inutilisée) |
| `controle-pages.mjs` : onglets, thème, FAQ | flèches, `Home`, `End` en AR et EN ; thème conservé ; FAQ visible = JSON-LD |
| `controle-theme-boutique.mjs` | `cyber-violet` par défaut ; Noir & Blanc choisi par le menu et conservé sur 5 pages ; boutique en AR et EN : liens, catégorie, commande et fiche en 200, 0 erreur JS |

Limites : Chromium uniquement, sans base de données (valeurs par défaut de la configuration).
