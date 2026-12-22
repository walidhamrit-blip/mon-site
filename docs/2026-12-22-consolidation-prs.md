# Consolidation des PR ouvertes — état mesuré au 22/12/2026

> **Rectification après lecture du code (PR #396).** L'ordre proposé au § 4 est
> remplacé par le contenu de #396 :
>
> - **#374 ne doit pas être fusionnée** : elle modifie `kind`, qui choisit l'API
>   d'achat fournisseur ; des commandes payées ne pourraient plus être livrées.
> - **#361 ne doit pas être fusionnée** : sa garde exige `VERCEL_ENV=production`,
>   absent sur Railway ; elle bloquerait paiements et livraisons.
> - **#337 est déjà dans `main`** (aucune ligne manquante).
> - **#346 à #357 sont déjà reprises dans `main`** pour l'essentiel, par #360.
> - Les PR dites « hors-histoire » ont bien un ancêtre commun avec `main` : le
>   constat venait d'un clone superficiel.

Base de référence : branche de **#393** (`arena/e57376af-mon-site`), HEAD
`05c7ae78` (audit de verrouillage admin validé), synchronisée avec `main`
`03cb3357` (fusion de **#394**, double authentification TOTP).

Toutes les valeurs ci-dessous sont **mesurées** (`git rev-list`,
`git merge-tree --write-tree`, `git cherry`, clone jetable pour les fusions),
jamais estimées. Aucune PR n'a été fusionnée ni fermée pour produire ce
rapport.

## 1. Base consolidée préparée

| Étape | Résultat |
| --- | --- |
| `main` → #393 (fusion de `03cb3357`, TOTP #394) | **0 conflit**, 10 fichiers, +257/−3 |
| TOTP conservé | `src/lib/totp.ts`, `/admin/securite`, `scripts/admin-totp.test.mjs` présents |
| Garde d'accès admin conservé | `securite/page.tsx` et `acces/page.tsx` gardés ; les 23 pages du panneau vérifiées par `scripts/admin-access.test.mjs` |
| Tests après fusion | **1614 / 1614** |
| `tsc` / `lint` / `next build` | 0 erreur / 0 erreur (1 avertissement préexistant) / exit 0 |
| Simulation #395 sur cette base (clone jetable) | **0 conflit**, **1617 / 1617** tests, `tsc` 0 ; les preuves éditoriales de #395 sont conservées |

## 2. Les 35 PR ouvertes, classées

| PR | Hors `main` | Fichiers | Conflits vs base | Famille |
| --- | --- | --- | --- | --- |
| #393 | 11 | 81 | 0 | Refonte UX/UI — **base** |
| #395 | 19 | 98 | 0 | Éditorial, empilée sur #393 |
| #374 | 2 | 23 | 0 | Catalogue — visuels |
| #363 | 7 | 7 | 0 | /codes — performance |
| #365 | 1 | 1 | 0 | Documentation catalogue |
| #344 | 1 | 2 | 0 | Dépendances (groupe dev) |
| #362 | 1 | 2 | 0 | Dépendances (groupe prod) |
| #223 | 1 | 2 | 0 | Dépendances (eslint) |
| #341 | 8 | 7 | **1** (`package.json`) | Catalogue — correctif minimal |
| #337 | 4 | 8 | **5** | Sécurité paiements (anti-rejeu) |
| #361 | 6 | 43 | **5** | Catalogue — instance froide |
| #340 | 4 | 36 | **18** | Catalogue — correctif + kit d'audit |
| #313 | 1 | 6 | **4** | Catalogue — cartes (recouvert par #374) |
| #346 | 36 | 19 | 7 | Perf — accueil serveur (tête de chaîne) |
| #347–#355 | 35→76 | 20→41 | 10→20 | Perf — 9 PR empilées (même travail) |
| #356 | 81 | 42 | 20 | Perf — **sommet** de la chaîne |
| #357 | 64 | 38 | 10 | Perf — agrégat concurrent |
| #358 | 36 | 37 | 13 | Perf — agrégat concurrent |
| #118 | — | 16 | hors-histoire | FazerCards / NOWPayments |
| #270 | — | 4 | hors-histoire | Information paiement carte |
| #214–#218 | — | 2–7 | hors-histoire | Dependabot (GitHub Actions) |
| #221, #222 | — | 2 | hors-histoire | Dependabot (npm) |

## 3. Redondances établies

- **#347 → #356** : onze PR pour un seul travail. Le sommet **#356 contient déjà**
  #346, #349, #350, #351, #352, #353, #354 et #355 (ancêtres vérifiés) ; #347 et
  #348 ont été réécrites et ne sont plus des ancêtres.
- **#357** et **#358** sont deux agrégats **concurrents** du même travail de
  performance ; ni l'un ni l'autre ne contient #356.
- **#340** et **#341** corrigent le même défaut catalogue sur les **mêmes 7
  fichiers** ; #341 est la variante courte (8 commits), #340 ajoute 29 fichiers
  (sécurité, kit d'audit) pour 18 conflits.
- **#313** ne porte qu'un commit, sur 2 fichiers déjà touchés par **#374**
  (plus récent, fusion propre) : contenu recouvert.
- Les PR **hors-histoire** (#118, #270, #214–#218, #221, #222) n'ont **aucun
  ancêtre commun** avec `main` (`git merge-base` vide, racines différentes) :
  elles ne peuvent pas être fusionnées telles quelles, seulement rejouées en
  patch.

## 4. Ordre de consolidation proposé

1. **#393** — revue indépendante puis fusion (elle porte la refonte, la page
   `/admin/acces`, le garde d'accès par page et la preuve HTTP/RSC).
2. **#395** — un `merge` de la branche #393 puis fusion immédiate : 0 conflit
   mesuré, modifications éditoriales conservées.
3. **#374, #363, #365** — fusion propre sur la base, mais 67 à 79 commits de
   retard : rebase avant fusion.
4. **#341** (1 conflit `package.json`) puis **#361** ; **#340** à découper
   (18 conflits, périmètre trop large pour une seule PR).
5. **#337** — sujet indépendant (anti-rejeu des preuves de paiement) : rebaser.
6. **Performance** — garder **un seul** agrégat (#358, « base main propre »),
   le rejouer sur l'accueil refondu : les PR #346–#357 deviennent redondantes.
   Aucune ne se fusionne en l'état car elles modifient l'ancienne page d'accueil,
   réécrite par #393.
7. **Dépendances** — `@dependabot rebase` pour les PR hors-histoire, puis #344,
   #362, #223 (fusion propre).
8. **#118, #270** — réappliquer en patchs sur `main` (histoires séparées).

## 5. Actions non exécutées

Aucune fusion de PR, aucune fermeture, aucun push sur une autre branche, aucune
modification de #395, de `main`, de Railway, de Vercel, de DNS, de secrets ou de
la base de production. Chaque étape ci-dessus attend une autorisation explicite.

## 6. Reproduction

```bash
git fetch origin --prune
git fetch origin 'refs/pull/*/head:refs/remotes/pr/*'
git merge-base --is-ancestor refs/remotes/pr/$N refs/remotes/pr/356   # contenance
git merge-tree --write-tree origin/main refs/remotes/pr/$N           # conflits
git cherry origin/main refs/remotes/pr/$N                            # patches déjà en main
```
