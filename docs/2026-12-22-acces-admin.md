# /admin/acces — voir les connexions et le trafic

Date : 2026-12-22. Branche `arena/e57376af-mon-site`.

## La question de départ

« Comment voir les sessions connectées à mon site ? »

Réponse honnête : **on ne peut pas lister des sessions admin en direct**, parce que la
session est un cookie signé sans état.

- `src/lib/session-token.ts` : jeton `v1.<expiration>.<HMAC-SHA256>`, durée **7 jours**
  (`SESSION_MS`), signé par `SESSION_SECRET` (repli `ADMIN_PASSWORD`).
- `src/lib/auth.ts` : `isAdminAuthenticated()` vérifie la signature **et** l'absence de
  révocation globale (`admin_security_state.sessions_revoked_at`).
- Rien n'est stocké par session : le serveur ne tient aucun registre des appareils.
- `logout` (`src/app/admin/actions.ts`) efface le cookie sans écrire de ligne : le
  journal ne peut donc pas afficher de déconnexion.
- Le site public n'expose **aucun compte client** : il n'y a pas de session visiteur.

## Ce que la page affiche

`/admin/acces` (menu *Vue d'ensemble*, à côté de *Contrôle & supervision*), en
**lecture seule** :

1. **Quatre compteurs sur 7 jours glissants** — connexions réussies, mots de passe
   refusés (dont blocages anti-force-brute), identités distinctes (couples IP +
   empreinte), état de la révocation globale.
2. **Journal des 50 derniers événements** de `admin_security_events` : date en **UTC**,
   libellé, IP, empreinte tronquée à 10 caractères, détail. Les types
   `supplier_balance_spent` et `payment_abuse_blocked` y figurent aussi — ils ne
   comptent pas comme des connexions.
3. **Trafic du site** : cette section ne prétend rien mesurer. Le site n'enregistre pas
   les pages vues en base ; les événements partent du navigateur vers Vercel Web
   Analytics. La page renvoie donc vers le tableau de bord Vercel et vers
   `/admin/search-console`, et rappelle les 7 événements de parcours réellement
   envoyés (`src/lib/analytics.ts`, liste blanche de propriétés `path`/`id`/`source`/`kind`).

## Ce que la page ne fait pas, volontairement

- Aucune écriture : pas de révocation par appareil (impossible sans identifiant de
  session en base), la révocation globale reste sur `/admin/login`.
- Aucune nouvelle donnée collectée, aucune migration : la table
  `admin_security_events` existait déjà pour le limiteur d'échecs et les alertes
  Telegram.
- Aucun chiffre de fréquentation estimé ou déduit : pas d'IP → pas de « visiteurs ».

## Trouvaille de sécurité : le layout ne suffisait pas

En vérifiant la page, une requête HTTP **sans cookie** sur `/admin/acces` a renvoyé
la charge RSC complète, journal compris. Cause : dans l'App Router, les enfants d'un
layout sont sérialisés **avant** que le `redirect()` du layout ne se propage — le
garde du layout ne protège donc pas les données, il ne fait que rediriger le
navigateur après coup.

Vérifié sur une page existante, `/admin/leads`, après avoir inséré une demande
témoin : **nom et e-mail lisibles sans authentification** (`TEMOIN-CONFIDENTIEL`,
`temoins@exemple.test`). Le défaut était donc préexistant et concernait tout le
panneau.

Correctif appliqué : **chaque page du panneau appelle `await requireAdmin()` en tête
de composant** (21 pages ; `login`, `acces` et les deux alias `codes` /
`creation-sites` — qui ne lisent rien — exclus). Un test échoue si une page du
panneau oublie ce garde.

| Vérification | Avant | Après |
|---|---|---|
| `/admin/leads` sans cookie | nom + e-mail présents | 0 fuite, `NEXT_REDIRECT` |
| `/admin`, `/admin/orders`, `/admin/soldes`, `/admin/controle`, `/admin/digital/orders`, `/admin/acces` sans cookie | données présentes | 0 fuite |
| mêmes pages avec cookie | OK | OK, 0 erreur JS |
| 24 routes du panneau avec cookie | — | 200, 0 erreur JS |

## Audit de verrouillage (2026-12-22)

### Périmètre contrôlé

| Élément | Nombre | Contrôle |
| --- | --- | --- |
| Pages du panneau (`src/app/admin/(panel)/**/page.tsx`) | **22** | `await requireAdmin();` en **première instruction** de l'export par défaut (AST, pas une recherche de texte) |
| Alias sans données (`codes`, `creation-sites`) | 2 | `redirect("/admin/media")` en première instruction, **aucun appel de données**, aucun import de `@/db` ou `@/lib/store` |
| Page publique `/admin/login` | 1 | ne lit **aucune** donnée ; `isAdminAuthenticated()` sert seulement à rediriger un admin déjà connecté |
| Layout du panneau | 1 | garde en première instruction |
| Layout racine `/admin` | 1 | aucune lecture de données |
| Server Actions (`src/app/admin/actions.ts`) | **39** | garde en première instruction, sauf 3 exceptions documentées (`login`, `logout`, `emergencyRevokeAdminSessions`) dont la protection propre est vérifiée (anti-force-brute, mot de passe avant émission de jeton ou révocation, cookies seuls pour `logout`) |
| Route handlers admin (`src/app/api/admin/**` + `leads/export`) | **17 fichiers / 21 handlers** | 20 authentifient **avant** toute lecture ; `PATCH /api/admin/g2g` est une méthode retirée (405, aucune donnée) |
| Lecture de données au niveau module (import) | toutes les pages et routes admin | aucune |

Le contrôle est structurel : il lit l'arbre syntaxique TypeScript et compare
les positions. Un appel déplacé après une lecture, supprimé, ou présent
seulement dans un commentaire est signalé. Des tests de mutation synthétiques
(`scripts/admin-access.test.mjs`) prouvent que le détecteur réagit.

### Vérification HTTP/RSC avec canari

Base PGlite locale jetable, cookie signé avec un secret **de test**, demande
témoin `CANARI-393-7f2a`. Détail et reproduction :
`docs/preuves/2026-12-22-acces/README.md`.

| Contrôle | Résultat |
| --- | --- |
| 167 requêtes (124 anonymes ou refusées, 43 authentifiées), dont 77 RSC | **0 canari** dans une réponse anonyme |
| Pages anonymes | 200 + `NEXT_REDIRECT`, ou 307 → `/admin/login` (export) |
| Routes API admin anonymes | 401 × 12, 403 × 6 |
| Cookie falsifié / session révoquée | redirection, export 307, 0 canari |
| Cookie de test valide | 25 pages 200 ; `/admin`, `/admin/leads`, export CSV servent le canari |
| Contre-preuve : garde retiré de `/admin/leads` | **5 fuites détectées** (HTML + 4 rejeux RSC), code de sortie 1 |

### Appel anonyme direct des Server Actions

Les 47 Server Actions du build (manifeste `server-reference-manifest.json`) ont
été appelées **sans cookie**, avec deux jeux d'arguments (`[]` et `[1]`), soit
94 appels : `docs/preuves/2026-12-22-acces/resultats-server-actions.json`.

| Contrôle | Résultat |
| --- | --- |
| Actions admin appelées anonymement | **90 appels → 200 avec `x-action-redirect: /admin/login`**, aucune exécution |
| Action `login` (publique, limitée) | 200 `{ ok: false, "Trop de tentatives…" }` — la limite anti-force-brute a répondu avant le mot de passe |
| Actions attendant un `FormData` | 500 `{"digest":"…"}` : aucun détail interne, aucune donnée |
| Données témoin après les 94 appels | **intactes** (`temoinIntact: true`), 0 fuite |

## Preuve

- `node --test scripts/admin-access.test.mjs` : 10 tests (compteurs, fenêtre
  glissante, empreintes, libellés, parité avec `analytics.ts`, lecture seule, durée
  réelle du jeton).
- Capture sur une base **locale de test** (PGlite, 10 lignes de démonstration) :
  `/home/user/shots/m8/acces-desktop.png` et `acces-mobile.png`. Les chiffres de la
  capture viennent de ces lignes de test, pas de la production.

## Suite possible (non faite)

- Une vraie gestion par appareil demanderait une colonne d'identifiant de session en
  base + une table de sessions : cela change le mécanisme d'authentification, donc à
  valider séparément.
- Le panneau admin hérite d'un `text-align: right` global (site RTL) alors qu'il est en
  `dir="ltr"` : une classe `text-left` sur `src/app/admin/(panel)/layout.tsx`
  corrigerait toutes les pages admin d'un coup. Non appliqué ici pour ne pas modifier
  l'alignement de tout le panneau sans accord.
