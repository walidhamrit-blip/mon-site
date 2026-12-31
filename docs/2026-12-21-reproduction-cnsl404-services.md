# Mission Arena — Reproduction haute fidélité CNSL404 pour la page Services

> **Version remplacée le 22/12/2026.** La page `/services` actuelle est décrite dans
> [2026-12-22-services-experience.md](2026-12-22-services-experience.md). Le code décrit ici
> reste dans l'historique Git (commit `9ecc33b`).

**Date :** 2026-12-21
**Dépôt :** `walidhamrit-blip/mon-site` (Nukhba, https://nokhba.net.ly)
**Route modifiée :** `/services`
**Branche de travail :** `arena/45c478e8-mon-site` (branche de session existante, réutilisée —
aucune branche créée/supprimée, aucun push sur `main`, PR ouverte **sans fusion**)
**SHA initial :** `5e1b61d` (contenu déjà présent dans `main` via la PR #389 fusionnée)
**SHA final :** le commit de cette PR sur la même branche (voir le lien de PR).

## 1. Audit initial (phase 1, avant toute modification)

- Dépôt identifié : Next.js 16 / React 19 / Tailwind 4, un seul projet dans le workspace.
- `AGENTS.md` lu intégralement (hiérarchie : règles du dépôt + skills Vercel ; flux
  branche → PR → revue du propriétaire, jamais de fusion directe par l'agent).
- Branche vérifiée : `arena/45c478e8-mon-site`, arbre propre avant intervention.
- Route Services : `src/app/(site)/services/page.tsx` (serveur, métadonnées + JSON-LD)
  rend `src/components/services-hub-view.tsx` (client, langue AR/EN via `useI18n`).
- Contenus à conserver impérativement : les 6 services réels de la configuration vivante
  (`config.standaloneServices`, prix lus en direct), leurs liens `/services/[id]`, le
  bandeau comparaisons, la réponse courte `#services-answer` (référencée par le JSON-LD
  `speakable`), les étapes 01-03, la FAQ (même source que le schéma JSON-LD), le maillage
  interne, les CTA devis/tarifs, le dictionnaire bilingue `servicesHubLabels`.
- Captures « avant » réalisées (1440 px et 390 px) : la page commençait par le bandeau
  comparaisons, puis un hero centré classique et une grille de cartes génériques.

## 2. Vérification des Skills demandées

Skills nommées dans la mission (`project-bootstrap`, `professional-ui-design`,
`ecommerce-engineering`, `quality-assurance` de l'« ECOMMERCE-AGENT-PLAYBOOK ») :
**absentes du workspace** — aucune trace dans le dépôt ni dans `/home/user` (recherche
exhaustive par noms de dossiers et par contenu). Les seuls Skills présents sont les
8 skills Vercel de `.agents/skills/` (cf. `skills-lock.json` et `AGENTS.md` du dépôt).

Skills réellement chargées et appliquées pour cette mission :

| Skill du dépôt | Chargée | Couverture pour cette mission |
|---|---|---|
| `web-design-guidelines` (+ `references/command.md` intégral) | oui | Règles d'interface : accessibilité, focus visible, motion (`prefers-reduced-motion`, transform/opacity uniquement, jamais `transition: all`), typographie (`tabular-nums`, `text-wrap`), dark mode, i18n, anti-patterns |
| `vercel-react-best-practices` | oui (index des 70 règles) | Perf : imports directs, bundle, minimiser la sérialisation RSC → client (galerie préparée côté serveur, props réduites à slug/titres/src) |
| `vercel-composition-patterns` | oui (index) | Architecture : pas de props booléennes proliférantes, état local simple du sélecteur |
| `writing-guidelines` | référencée | Relecture des micro-textes nouveaux (AR/EN) |

**Verdict de couverture : insuffisante** pour la méthodologie de reproduction visuelle
à partir d'un site de référence. Aucune ne couvre l'inspection d'un site tiers,
l'extraction de son langage visuel, le mapping section par section, ni la comparaison
par captures.

### Proposition : Skill complémentaire `reference-driven-ui-replication` (non créée)

Conformément à la mission (« ne pas créer de nouvelles Skills automatiquement »),
cette Skill est **proposée ici comme spécification**, sans créer de fichier ni modifier
les 8 skills existantes. Décision d'installation réservée au propriétaire.

- **Objet :** reproduire le langage visuel et les interactions d'un site de référence
  (`reference_url`) sur une page existante, avec des contenus/contraintes réels.
- **Déclencheurs :** « reproduire l'esprit de X », « refonte fidèle à… », remise d'une URL
  de référence avec objectif de qualité visuelle prioritaire.
- **Workflow :**
  1. *Reference website inspection* — charger la référence (structure texte, sections,
     états), documenter ce qui est observable et ce qui ne l'est pas (réseau, auth).
  2. *Visual design extraction* — palette, typographie (familles/graisses/italiques),
     espacements, alignements, composition des écrans, en tokens réutilisables.
  3. *Component and section mapping* — table de correspondance référence → sections/
     composants du projet, avec la source de données réelle de chaque bloc.
  4. *Interaction and animation analysis* — entrées de titres, révélations au scroll,
     survols, sélections ; contraintes perf/durée/interruptibilité.
  5. *Responsive reference analysis* — règles d'adaptation par breakpoint (pas de
     simple réduction), navigation mobile, cibles tactiles.
  6. *Screenshot-based comparison* — captures avant/après à largeurs imposées,
     desktop + mobile, dans chaque langue/thème pertinents.
  7. *Visual regression detection* — débordement horizontal, images cassées, erreurs
     console, éléments masqués ; comparaison avant/après des erreurs.
  8. *Iterative visual correction* — corriger par itérations courtes documentées
     (chaque défaut vu sur capture a sa correction tracée).
- **Garde-fous :** jamais de ressources/code/identité du site de référence (réalisation
  originale inspirée) ; jamais de contenu fictif (statistiques, avis, références) ;
  ne pas créer de header/footer concurrents avec l'architecture globale ;
  `prefers-reduced-motion`, fallback statique, aucun effet bloquant ; honnêteté sur
  les écarts non vérifiables (rapport « écarts » obligatoire).
- **Sorties :** page refondue, captures avant/après, rapport d'audit + mapping +
  écarts, tests/build verts, PR sans fusion.

Cette méthode a été appliquée manuellement pour la présente mission.

## 3. Analyse de la référence (https://www.cnsl404.com/)

Récupérée par extraction de texte (structure complète de la page) le 2026-12-21.
**Limite honnête :** le sandbox ne peut pas joindre `cnsl404.com` en direct
(réseau sortant limité aux hôtes autorisés ; `curl` = échec, l'extraction texte ne
fournit pas les captures). L'analyse visuelle repose donc sur la structure extraite
**et** sur la direction artistique détaillée du cahier des charges (palette blanc
cassé/noir, typographie monumentale avec italiques, hero bas-gauche + description
bas-droite, capsule de navigation centrale, sections asymétriques). Aucune capture
de la référence n'a pu être produite ici : la fidélité est revendiquée sur le
langage visuel et la composition, pas au pixel.

Structure observée de la page de référence :

1. Header : identité à gauche, bouton contact à droite.
2. Hero : H1 « I turn designs into websites that *move, respond,* and load fast. »,
   sous-titre court (« Creative Web Developer since 2021… »).
3. About : grandes lignes éditoriales avec le nom accentué.
4. Off screen : paragraphes + liens galerie/awards (photos personnelles).
5. Experience : liste numérotée années/rôles.
6. Projets : vignettes + liens « See all projects » / « Hire me ».
7. Deux blocs d'offres : phrase-titre + 3 puces cochées chacune, CTA « Say hello ».
8. Footer sobre : statut, email, réseaux en liens texte.

## 4. Mapping appliqué (référence → page /services)

| Référence | Nouvelle page Services | Source réelle des contenus |
|---|---|---|
| Header capsule + contact | Header **global existant conservé** (pas de second header) | `src/components/header` + navigation `site-hierarchy` |
| Hero bas-gauche / bas-droite, grand vide | Hero 88svh : H1 monumental en bas au départ, description + CTA en bas à l'autre extrémité, eyebrow + retour accueil en haut | Textes du dictionnaire (`heroTitle`, `heroText`, `badge`, `ctaQuote`, `ctaPricing`) + réponse courte conservée (`#services-answer`, prix calculés) |
| About | Déclaration éditoriale grand format + paragraphe latéral | Faits réels déjà publiés (studio à Tripoli, travail à distance, prix fixe écrit) |
| Off screen (photos) | Galerie asymétrique de **captures réelles de démos publiées** (4 projets, liens fiches démo) | Manifeste `public/previews` via `getDemoPreview` (préparé côté serveur) |
| Experience (chronologie) | Lignes numérotées des **3 étapes réelles** du parcours service | `step1/2/3` du dictionnaire (inchangées) |
| Why work with me | Grand titre + 2 indicateurs réels calculés (6 services, prix d'entrée) + 3 arguments | `bulletPrice/Delivery/Revisions` + sous-textes existants ; aucun chiffre inventé |
| Offres à puces + sélection | **Sélecteur interactif** : liste éditoriale des 6 services (survol pointeur fin / clic / clavier) + panneau (description, prestations incluses, prix vivant, délai de la fiche service, CTA détail + devis) | `config.standaloneServices` vivante, `resolveServiceLanding`, `<Price>` |
| (bandeau comparaisons existant) | Conservé, déplacé juste avant la sélection | Composant `ComparisonStrip` inchangé |
| Get in touch | Grand titre + CTA devis/WhatsApp + email/téléphone réels | `config.email`, `config.phone`, `config.social.whatsapp` (passés en props) |
| Footer sobre (statut/réseaux) | Bandeau de conclusion dans la page : wordmark géant, réseaux réels en liens texte, retour en haut ; **footer global conservé** ensuite | `config.social` (Instagram/Facebook/TikTok/WhatsApp) |

Animations (sobres, CSS + `Reveal` existant) : entrées du hero (opacité/translation,
délais en cascade), révélations au scroll des sections (`whileInView` une fois),
zoom lent des vignettes galerie au survol, panneau de service qui se recompose à
chaque sélection, translation du titre actif dans la liste. Aucun WebGL/Canvas
(aucun apport démontré ici ; la direction de référence est typographique).
Tout est coupé sous `prefers-reduced-motion`.

Écarts assumés avec la référence :

- Header global du site conservé tel quel (mission : pas de header concurrent) —
  la capsule centrale n'est donc pas reproduite.
- Arabe : pas d'italique dans la script — les mots accentués sont soulignés
  (hero/about) puis simplement en graisse renforcée sur les grands titres
  (le souligné traversait les jambages descendants, corrigé après capture).
- Mode sombre du site respecté : la page adapte ses variables au thème sombre
  au lieu d'imposer le fond clair.
- Footer global conservé après le bandeau de conclusion de la page.

## 5. Fichiers modifiés

| Fichier | Changement |
|---|---|
| `src/components/services-hub-view.tsx` | Réécriture de la vue : hero éditorial, about, galerie, étapes en lignes, pourquoi, sélecteur interactif de services, FAQ éditoriale, contact, conclusion. Mêmes props + galerie/coordonnées préparées côté serveur ; mêmes textes du dictionnaire, prix vivants, `#services-answer` |
| `src/app/(site)/services/page.tsx` | Passe `content.demos` → `galleryItems` (captures locales uniquement) et les coordonnées/réseaux de la configuration à la vue. Métadonnées et JSON-LD inchangés |
| `src/app/universes.css` | Nouveau bloc « 11. Services éditorial » scopé `.svc-*` : variables clair/sombre, hero 88svh, accents, lignes hairline, sélecteur, galerie asymétrique, responsive 360→1440, bloc `prefers-reduced-motion`. Correctifs post-captures : tiret doré global retiré du H1, souligné arabe retiré des grands titres |
| `docs/2026-12-21-reproduction-cnsl404-services.md` | Le présent rapport (audit, Skills, analyse, mapping, validation) |

Aucune dépendance ajoutée, aucune route changée, aucun texte du dictionnaire modifié,
aucun asset de tiers importé (police d'accent : serif système Georgia, zéro requête).

## 6. Validation exécutée

- **Suite complète** `DATABASE_URL="" npm test` : **1569/1569 tests passent** (0 échec).
- `npm run typecheck` : OK. ESLint des fichiers modifiés : OK. `npm run build` : OK.
  `git diff --check` : OK.
- **Captures avant/après** en Chromium headless : avant (1440/390) ; après à
  **1440, 1280, 768, 390, 360 px** en arabe, **1440/390 px en anglais**, **390 px en
  mode sombre**, hero/à propos/étapes/pourquoi/galerie/sélecteur/contact/conclusion.
- Mesures à chaque largeur : **aucun débordement horizontal**
  (`scrollWidth == innerWidth`), **0 image cassée**, 6 options de services présentes,
  `#services-answer` présent, H1 identique au texte dictionnaire.
- Interactions testées : clic sur la 4e prestation → le panneau affiche bien le
  service choisi (AR et EN) ; survol réservé aux pointeurs fins ; boutons natifs
  (clavier OK, `aria-pressed`, `aria-live` sur le panneau, focus visible renforcé).
- `prefers-reduced-motion` émulé : animations coupées (`animation: none`), opacité 1,
  aucun débordement.
- Console : mêmes 2 erreurs avant et après (ressource 404 et réglages base
  injoignables dans le dev sandbox — environnementales, préexistantes, aucune nouvelle).
- Non-régression autres pages : suite complète verte (couvre accueil, navigation,
  SEO, prix des services, bilingue) ; styles nouveaux scopés `.svc-*`.

## 7. Limites et points restants

- **Pas de capture de la référence** possible depuis le sandbox (réseau) : la
  comparaison est structurelle + cahier des charges, pas pixel contre pixel.
  Revue visuelle par le propriétaire recommandée sur l'aperçu de PR.
- Le test CI complet a déjà montré des échecs intermittents sans rapport
  (cf. PR #389) : en cas de rouge isolé sur un job « tests », relancer le job
  avant de conclure à une régression.
- Aucun déploiement, aucune migration, aucune modification backend/base : la page
  reste en PR pour revue, comme demandé.

## 8. Addendum — reprise après interruption (nouveau cahier NOKHBA)

État récupéré en lecture seule avant reprise : dépôt `walidhamrit-blip/mon-site`,
branche `arena/45c478e8-mon-site`, HEAD `6a1c284`, arbre propre (rien de staged/
unstaged), PR #391 ouverte et `MERGEABLE` (CI du commit vert). Aucune suppression,
aucun reset, aucun écrasement : le travail existant a été réutilisé.

Alignements avec le nouveau cahier (§7/§04/§10) :

- **Ordre des sections réordonné** (déplacement pur de blocs JSX, aucun contenu
  supprimé) : Hero → Introduction/positionnement (About + « Pourquoi ») →
  galerie de démos réelles → **03 Services** (sélecteur) → **04 Comparaison** →
  **05 Processus** (étapes 01-03) → 06 FAQ → 07 Contact → 08 conclusion locale
  (footer global inchangé). L'ordre DOM est vérifié par la QA
  (`hero>intro>services>processus>faq>contact`).
- **Comparaison éditorialisée (§04)** : le composant partagé `ComparisonStrip`
  n'est pas modifié ; un wrapper `.svc-compare-wrap` + CSS scopé transforment la
  bande en lignes hairline monochromes (pastilles ✓/✗ texte conservées, liens
  `/compare` et `/compare/[id]` inchangés).
- **QA finale élargie (§10)** : largeurs **1440 / 1280 / 1024 / 768 / 390 / 360**
  en arabe, 1440 / 1024 / 390 en anglais — partout `overflow=false`,
  `broken=0`, 6 options, `#services-answer` présent, clic sur la 4e prestation
  → panneau « تصميم وهوية » / « Branding & Design » avec prix et délai
  dynamiques. Erreurs console : les 2 préexistantes du dev sandbox uniquement.
- **Prix (§8) — écart documenté, aucune valeur réécrite** : les prix affichés
  viennent de la source vivante (`config.standaloneServices` repli →
  49/19/29/39/59/90 USD, valeur enregistrée en base prioritaire via l'admin).
  La liste « de contrôle » du cahier (15/23/30/35/65) correspond à d'anciens
  montants : un test du dépôt (`service-price-consistency`) interdit justement
  de figer « $15 » dans les contenus publics. Changer un prix reste une décision
  commerciale via l'admin/configuration, pas un codage en dur dans la page.
  Les délais affichés (`services.ts`) correspondent en revanche exactement au
  cahier : 48–72 h (refonte, section), 2–4 j (présentations), 3–5 j (branding,
  landing), 24–48 h (fix).
- **Limite relevée hors périmètre** : à ~1024 px, le header global (partagé,
  non modifié) tronque légèrement logo/dernier lien ; préexistant, à traiter
  dans le composant header si le propriétaire le souhaite — pas dans cette mission.
- Référence CNSL404 : structure re-vérifiée par extraction texte le 2026-12-21
  (même contenu) ; captures directes toujours impossibles depuis le sandbox
  (réseau sortant limité) — comparaison structurelle + cahier, pas pixel contre pixel.
