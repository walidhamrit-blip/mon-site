# CNSL404 — tentative de capture navigateur (§2) : blocage documenté, captures demandées

**Date :** 2026-12-21
**Mission :** reconstruction complète du frontend `/services` de Nokhba à partir de CNSL404 (PR #391)
**Verdict de cette étape : BLOQUÉ — en attente des captures de référence fournies par le propriétaire**

## 1. Protection du travail existant (vérifié avant tout)

- Dépôt : `walidhamrit-blip/mon-site` (`/home/user/mon-site`)
- Branche : `arena/45c478e8-mon-site`
- HEAD réel : `9ecc33bd585459abd3914c013e94a7eb3ddc32fa` — identique au SHA de sauvegarde fourni
- `git status` : propre (rien de staged, rien d'unstaged)
- `origin/main` : `f4dadad` (merge PR #389) — aucun changement récent de `main` depuis la sauvegarde
- PR #391 : `OPEN`, `MERGEABLE`, head `9ecc33b`, base `main` — conservée, aucune seconde PR créée
- Aucun reset, aucun force-push, aucune suppression. La v1 reste récupérable à `9ecc33b`.
- Dans cette étape, **aucun code frontend n'est modifié** : seul ce document est ajouté
  (commit documentation uniquement, par-dessus `9ecc33b`).

## 2. Tentatives de capture réelle de CNSL404 (2026-12-21, depuis le sandbox Arena)

| # | Méthode | Résultat exact |
|---|---|---|
| 1 | `curl -I https://www.cnsl404.com/` | `curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL in connection to www.cnsl404.com:443` |
| 2 | `curl -I http://www.cnsl404.com/` | `curl: (52) Empty reply from server` |
| 3 | DNS | Résout (`64.29.17.1`, `216.198.79.1`, CNAME Vercel DNS) — le problème n'est pas le DNS |
| 4 | Navigateur réel Playwright/Chromium (`page.goto https://www.cnsl404.com/`, viewport 1440) | `net::ERR_CONNECTION_CLOSED` ; `requestfailed` sur l'URL racine ; **aucune capture, aucun style calculé récupérable** |
| 5 | Même tentative vers `https://nokhba.net.ly/services` | `net::ERR_CONNECTION_CLOSED` (idem) |
| 6 | Contrôle positif loopback | `http://127.0.0.1:3000/services` → HTTP 200 (le serveur local et le navigateur fonctionnent) |
| 7 | Extraction texte `fetch_page https://www.cnsl404.com/` (service Arena, hors sandbox) | Succès **texte uniquement** : structure complète de la page, URLs d'images `_astro/…`, métadonnée `og.jpg`. Ne donne ni rendu, ni captures par section, ni styles calculés, ni animations/états |

**Cause racine :** le sandbox Arena restreint les sorties réseau à une liste d'hôtes
autorisés (github.com, codeload.github.com, api.github.com, registry.npmjs.org,
pypi.org, files.pythonhosted.org). Toute connexion directe vers `cnsl404.com` ou
`nokhba.net.ly` est donc fermée par le proxy de sortie (`ERR_CONNECTION_CLOSED` /
`SSL_ERROR_SYSCALL`), alors que le réseau local (`127.0.0.1`) fonctionne.

**Conformément au cahier §2** (« Si CNSL404 demeure inaccessible depuis
l'environnement, ne pas inventer une reproduction et ne pas recommencer une
approximation ») : la reconstruction autonome (§3–§15) **n'est pas lancée**.
Construire l'architecture `ServicesExperience` sans captures réelles reviendrait à
inventer les proportions, la typographie et les animations — exactement ce qui est
interdit. L'extraction texte déjà obtenue confirme la structure (Hero à italiques,
About, Off screen, Experience numérotée, selected work, 2 offres, contact, footer)
mais ne suffit pas, comme le cahier l'exige, à une reproduction fidèle.

## 3. Captures de référence demandées au propriétaire

À joindre en pièces jointes à la conversation (PNG de préférence ; un zip est
accepté). Nommage conseillé ci-dessous. Chrome : captures « viewport » (outil
Capture d'écran) ou page complète (F12 → ⋮ → « Capture full size screenshot »).

### Desktop 1440 × 900 (viewport, une capture par zone)

1. `cnsl404-1440-01-header-hero.png` — header complet + hero entier
2. `cnsl404-1440-02-about.png`
3. `cnsl404-1440-03-offscreen.png`
4. `cnsl404-1440-04-experience.png`
5. `cnsl404-1440-05-selectedwork.png`
6. `cnsl404-1440-06-services.png` — les blocs d'offres
7. `cnsl404-1440-07-contact.png`
8. `cnsl404-1440-08-footer.png`
9. `cnsl404-1440-fullpage.png` — page complète si possible (vue d'ensemble des proportions)

### Autres largeurs

10. Desktop 1280 : hero + offres (`cnsl404-1280-hero.png`, `cnsl404-1280-services.png`)
11. Tablette 1024 et 768 : header + hero (`cnsl404-1024-hero.png`, `cnsl404-768-hero.png`)
12. Mobile 390 × 844 : header fermé + hero, **menu mobile ouvert**, une section
    (about ou services), contact/footer
    (`cnsl404-390-hero.png`, `cnsl404-390-menu.png`, `cnsl404-390-services.png`, `cnsl404-390-footer.png`)
13. Mobile 360 si disponible : hero

### États et mouvement

14. Survol d'un lien de navigation du header (état surligné, si différent)
15. Survol d'une vignette « Selected work » (zoom/effet éventuel)
16. Vidéo d'écran du défilement complet en desktop (≈ 15–30 s, mp4) montrant les
    entrées de titres, révélations au scroll et transitions de sections

### Valeurs mesurées (DevTools → Computed, copie de texte ou captures acceptées)

Pour chacun des éléments suivants : `font-family`, `font-size`, `font-weight`,
`line-height`, `letter-spacing`, `color` (et `background-color` pour les boutons) :

- `body`
- le H1 du hero (et, si possible, le `<em>`/italique à l'intérieur)
- un titre de section (h2, ex. « About » / « Experience »)
- un lien de navigation du header
- le bouton « Email me » / contact du header
- un CTA de section (« Say hello »)

Plus, si visible dans DevTools : `padding` vertical d'une section, `max-width` du
conteneur, hauteur du header. Ces mesures sont des **observations** (pas de code
source propriétaire demandé ni repris).

## 4. Suite dès réception des captures

1. Création du document d'analyse §2 dans la PR (captures + mesures + animations
   observées + mapping section par section), avec les captures jointes en
   artefact de PR — pas uniquement `/tmp`.
2. Construction du frontend autonome à côté de l'ancienne interface
   (`ServicesExperience` : ReferenceHeader réservé à `/services`, Hero, About,
   VisualShowcase, Experience, SelectedWork, ServicesPresentation, Comparison,
   Process, FAQ, Contact, ReferenceFooter local), contenus Nokhba dynamiques
   exclusivement (aucun prix figé), AR RTL + EN LTR.
3. Bascule du raccordement de `/services` seulement après comparaison côte à côte
   aux mêmes dimensions (1440/1280/1024/768/390/360, AR/EN, clair/sombre) et
   cycles de correction visuelle documentés.
4. Validation complète (tests, build, CI) et PR #391 mise à jour — toujours
   ouverte, non fusionnée, aucun déploiement.

**État actuel : BLOQUÉ en attente des captures ci-dessus.**
