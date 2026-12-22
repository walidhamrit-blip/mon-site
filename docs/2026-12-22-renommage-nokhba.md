# Renommage de la marque : Nukhba → Nokhba

Date : 2026-12-22. Demande : « changer le nom de nukhba vers nokhba ». L'arabe ne bouge pas
(`نخبة`, qui est déjà l'orthographe arabe du nom), et le domaine `nokhba.net.ly` non plus.

## Ce qui change

- Le nom par défaut du site : `src/lib/config.ts` (`name: "Nokhba"`).
- Tout le texte affiché, dans le code et les tests : titres de pages, métadonnées, données structurées,
  en-tête et pied de page, écrans d'erreur, `/badge`, llms.txt, e-mails, écran de chargement,
  messages du bot et de l'assistant, `README.md`, `.env.example`, workflow du badge.
- Le wordmark en points de `/services` lit `contact.brand` : il écrit donc **NOKHBA** tout seul,
  et le pied de page de la page aussi.
- Les deux images du badge (`public/badge/nukhba-badge*.svg`) : le texte visible devient
  « Nokhba, Tripoli ». Les noms de fichiers ne changent pas — ce sont des URL publiques.

Détail : « Nukhba » et « Nokhba » ont la même longueur, donc aucune mise en page ne bouge.
En arabe à 1440 px, `/services` mesure 13 808 px de haut comme avant le renommage ; 0 débordement
et 0 erreur console en arabe et en anglais, en clair et en sombre, à 1440 et 390 px.

## Ce qui reste volontairement en `nukhba` (identifiants, pas du texte)

| Élément | Pourquoi |
| --- | --- |
| `nukhba-mode-choice`, `nukhba-palette-choice`, `nukhba-theme`… | clés de `localStorage` : les renommer effacerait le thème et la langue choisis par les visiteurs |
| `nukhba_admin_session`, `x-nukhba-locale` | nom du cookie d'administration, en-tête interne |
| `Nukhba-PayGate/1.0`, `Nukhba-LinkCheck`, `Nukhba-SEO-Autopilot`, `NukhbaPreviewBot` | `User-Agent` envoyés aux serveurs tiers |
| `nukhba:paygate-callback-hmac:v1` | clé de signature : la changer invaliderait les signatures existantes |
| `nukhba-badge.svg`, `nukhba-badge-light.svg` | URL publiques déjà installées chez des clients |
| `instagram.com/nukhba.ly`, `facebook.com/nukhba.ly`, `tiktok.com/@nukhba.ly` | comptes réels existants |
| `NukhbaBadge`, `NukhbaSiteBot` | noms de composants et de classes |
| `nukhba` (palette, forfait du README) | ancêtres d'identifiants conservés pour compatibilité |
| `demos-src/` | projets de démonstration déployés séparément ; leur badge garde l'ancien nom |
| `docs/*.md` datés | comptes rendus d'audit antérieurs au renommage, laissés tels quels |

Les expressions régulières qui reconnaissent la marque dans un titre (`src/lib/seo.ts`,
`src/lib/ai/digital-seo-generator.ts`, `src/lib/seo-autopilot.ts`, `scripts/gsc-auto-optimize.mjs`,
`scripts/seo-check.mjs`) acceptent désormais **les deux graphies** : les anciens titres et les pages
encore en cache restent reconnus, et la marque n'est pas ajoutée deux fois.
`src/lib/site-assistant.ts` reconnaît aussi `nokhba` comme mot-clé.

## Limite à connaître : le nom peut venir de la base

`SiteConfigData` (`src/lib/site-types.ts`) contient `name` et `nameAr`, et
`src/lib/store.ts` fusionne `...siteConfig` avec les réglages enregistrés. Si la base de production
contient déjà un nom enregistré, **c'est lui qui s'affiche** et le nouveau défaut ne suffit pas :
il faut le mettre à jour dans `/admin` → Réglages → « Nom de la marque (latin) » = `Nokhba`.
Ce n'est pas fait ici : le dépôt interdit d'écrire dans la base, et la demande ne le prévoyait pas.
Les autres textes du catalogue (noms de produits, descriptions des réalisations) suivent la même
règle : s'ils sont enregistrés en base, ils se modifient depuis `/admin`, pas dans le code.

## Vérifications

- `npm test` : 1582 / 1582. ESLint : 0 erreur, 1 avertissement antérieur. `tsc --noEmit` : 0 erreur.
  `next build` : succès.
- CodeQL : le premier jet du renommage a fait apparaître une alerte haute sur
  `/\s*\|\s*(?:nokhba|nukhba|نخبة).*$/i` (`src/lib/ai/digital-seo-generator.ts`), qui peut ralentir
  sur un titre fourni par l'utilisateur. Remplacée par une recherche de chaîne (`stripBrandTail`),
  même résultat vérifié sur 10 cas. CI du commit final : tout vert, CodeQL compris.
- Pages servies après reconstruction : `/`, `/services`, `/pricing`, `/codes`, `/badge`, `/compare`,
  `/avis`, `/conditions` — plus aucune occurrence de « Nukhba » dans le HTML, sauf la puce de code
  `export function NukhbaBadge()` montrée volontairement dans la page `/badge` (c'est le nom réel du
  composant que les clients copient).
- Titres : « Fast Digital Services at Fixed Prices — Tripoli | Nokhba », « Nokhba — Websites, Apps &
  Creation Services » ; en arabe, « نخبة » inchangé.
