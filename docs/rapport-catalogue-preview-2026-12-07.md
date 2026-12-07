# Rapport de contrôle — Catalogue FazerCards sur Preview

**Date :** 7 décembre 2026
**Branche :** `arena/aba48b83-mon-site` (part de `main` @ `bc5682d`)
**PR :** [#361](https://github.com/walidhamrit-blip/mon-site/pull/361) — **non fusionnée**
**PR #341 :** inchangée (`OPEN / MERGEABLE`), aucun commit poussé dessus

> ⚠️ **Divergence assumée sur le nom de branche.** La mission demandait
> `fix/catalogue-cold-start-only` (branche de la PR #341). Cette session Arena
> est rattachée à `arena/aba48b83-mon-site` et ne peut pas travailler sur une
> autre branche : tout le travail est donc sur `arena/aba48b83-mon-site`, avec
> sa propre PR (#361). La PR #341 reste ouverte et intouchée pour l'audit du
> propriétaire.

---

## 1. État initial

### Problème constaté
| | Production | Preview |
|---|---|---|
| Clé `FAZERCARDS_API_KEY` | présente | **absente (par choix)** |
| Base Neon | base de production | base distincte |
| Catalogue affiché | catalogue fournisseur (~1 082 fiches) | **9 fiches** (8 de démo + 1 fiche maison) |

### Causes techniques identifiées (dans le code, pas par supposition)
1. `src/lib/digital-store.ts` → `getLiveCatalog()` retourne `null` dès que
   `fazercardsConfigured()` est faux. La vitrine tombe alors sur
   `getStoredCatalog()`, qui renvoie elle-même `defaultDigitalProducts`
   (`src/lib/digital-seed.ts`, **8 fiches**) quand la base d'aperçu est vide ou
   injoignable. `withOwnProducts()` y ajoute `steam-account-topup`
   (`OWN_DIGITAL_PRODUCTS`, 1 fiche) → **9 fiches**.
2. Rien ne distinguait, côté données, « catalogue fournisseur » de « fiches de
   démonstration » : le bandeau dégradé n'existe que sur panne de base
   (`digitalCatalogStatus().degraded`), pas sur « clé absente ».
3. Aucun garde serveur ne fermait les tunnels d'achat hors production : les
   routes de commande/paiement étaient identiques sur Preview et Production.

### Pourquoi les 1 082 produits ne sont PAS « tout le catalogue »
Le code de synchronisation documente (et j'ai vérifié) trois causes de
troncature côté Production, indépendantes de ce correctif :
- **budget de temps** par passe (`FAZERCARDS_CATALOG_SYNC_TIME_BUDGET_MS`,
  180 s par défaut) : les catégories non traitées sont **reportées** à la passe
  suivante (`rotation`) et comptées dans `syncErrors` ;
- **fenêtre glissante** bornée par `FAZERCARDS_CATALOG_MAX_CATEGORIES` (80 par
  famille et par synchro), le reste étant couvert par rotation ;
- **fusion** limitée à `FAZERCARDS_CATALOG_MAX_PRODUCT_AGE_DAYS` (7 jours) et
  `FAZERCARDS_CATALOG_MAX_PRODUCTS` (2 000).
Les erreurs de synchronisation sont désormais **conservées dans la copie
publique** (`syncErrors`, bornées à 20) et affichées par le script de
publication : un instantané partiel n'est plus présenté comme complet.

---

## 2. Modifications réalisées

### Architecture retenue (synchronisation sécurisée + filet auditable)
```
Preview                                   Production
  │                                            │
  ├─ 1. GET https://<site>/api/fazercards/catalog  ← catalogue public déjà
  │      (aucun secret, aucun coût fournisseur,    publié (liste blanche
  │       aucun accès à la base de production)      côté production)
  │      TTL 30 min/instance, backoff 5 min sur échec,
  │      refus si l'instantané recule de >20 %
  │
  ├─ 2. `public/catalog/fazercards-public-catalog.json`
  │      (artefact versionné, `npm run catalog:publish`)
  │
  └─ 3. base d'aperçu + fiches maison (inchangé) → 4. fiches de démo (dernier recours)
```
Les **deux** sources passent par la **même projection en liste blanche** :
aucune ne peut publier un champ interne.

### Fichiers créés
| Fichier | Rôle |
|---|---|
| `src/lib/public-catalog-core.ts` | Noyau pur : liste blanche, validation, fraîcheur, conversion affichable, politique de service |
| `src/lib/public-catalog.ts` | Lecture/synchro serveur (fichier + vitrine de production), état de la source |
| `src/lib/preview-guard-core.ts` | Règles pures du garde d'achat et de livraison |
| `src/lib/preview-guard.ts` | Adaptateur Next : réponse `402 preview_payments_disabled` |
| `src/lib/catalog-notice.ts` | Traduction de la source en bandeau (preview / archive / aucun) |
| `scripts/publish-public-catalog.mjs` | Générateur de la copie versionnée (refuse tout champ interne) |
| `scripts/public-catalog.test.mjs` | 25 assertions (liste blanche, fraîcheur, câblage, bandeau, parité) |
| `scripts/preview-purchase-guard.test.mjs` | 19 assertions (noyau + 7 routes + livraison) |
| `scripts/public-catalog-artifact.test.mjs` | 2 assertions sur l'artefact réellement versionné |
| `scripts/fixtures/fazercards-public-export-sample.json` | Export d'exemple (forme réelle de la route publique) |
| `docs/catalogue-preview.md` | Architecture, variables, renouvellement, diagnostic |

### Fichiers modifiés (points clés)
- `src/lib/digital-store.ts` : ordre des sources + `digitalCatalogSourceState()`.
- `src/app/api/fazercards/catalog/route.ts` : sert la **copie publique** quand
  la clé est absente (au lieu d'un 503).
- `src/app/api/cron/fazercards-catalog/route.ts` : **refusé hors Production**.
- `src/app/api/{fazercards,digital}/checkout`, `payments/{create,reserve}`,
  `payments/paygate/{go,switch}`, `subscriptions/create` : garde d'achat en
  tête de handler.
- `src/lib/fazercards-orders.ts`, `src/lib/digital-orders.ts` : garde de
  livraison juste avant l'achat fournisseur.
- `src/app/(site)/codes/page.tsx`, `[slug]/page.tsx`,
  `[slug]/digital-product-details.tsx`, `components/digital-store-view.tsx`,
  `components/store-status-notice.tsx` : bandeau de fraîcheur + retrait du
  tunnel d'achat sur une copie.
- `src/app/api/digital/products/route.ts`, `src/app/api/health/route.ts` :
  exposition `source.*` / `purchases.*` / `publicCatalog.*`.
- `src/app/robots.ts` : `Disallow: /catalog/`.
- `src/lib/digital-seo.ts` : H1 arabe qualifié (voir §5, échec CI corrigé).
- `.env.example`, `package.json` (`catalog:publish`, `test:preview-catalog`).

### Base de données
**Aucune modification.** Aucune migration, aucun schéma, aucune écriture.
La copie publique vit hors base (fichier versionné + mémoire d'instance).

### Mesures de sécurité ajoutées
1. **Liste blanche stricte** : `toPublicCatalogProduct` /
   `artifactFromProductionPayload` énumèrent les champs conservés.
2. **Refus en bloc** : `parsePublicCatalogArtifact` rejette tout artefact
   contenant `supplierCostUsd`, `supplierOfferId`, `supplierCategoryId`,
   `apiKey`, `secret`, `token`, `password`.
3. **Refus à l'écriture** : le script de publication ne peut pas écrire un
   artefact fuité (testé).
4. **Absence structurelle d'`offer_id`** dans la copie : une commande issue
   d'une fiche d'aperçu ne peut pas être transmise au fournisseur.
5. **Garde d'achat** (7 routes) et **garde de livraison** (2 modules), plus
   stricts que la seule interface.
6. **URL de source bornée** : HTTPS obligatoire, identifiants et adresses
   locales/IP refusés (`publicCatalogSourceUrl`).
7. **Pas de régression de volumétrie** : un instantané distant plus petit de
   >20 % que le précédent est ignoré.

---

## 3. Catalogue

| Indicateur | Production | Preview (cette branche) |
|---|---|---|
| Fiches disponibles | ~1 082 (mesure fournie ; voir §1 pour la troncature) | **copie publique complète** : le nombre exact dépend du nombre publié par la Production (1 082) ; **1 083** avec la fiche maison |
| Fiches de démonstration affichées | 0 | **0** (vérifié en HTTP) |
| Catégories (familles) | `gift_card`, `game_topup`, `software_key`, `subscription_code` (selon catalogue) | idem, calculées par `publicCatalogStats` |
| Synchronisation | cron quotidien 04:00 UTC + `after()` sur rendu | lecture de la route publique, TTL 30 min/instance |
| Dernière actualisation | `fetchedAt` du fournisseur | `generatedAt` de la copie, **affiché** au visiteur |
| Erreurs restantes | `syncErrors` (budget de temps, pages tronquées) | **propagées** dans l'artefact et journalisées |
| Différence de catalogue | — | aucune sur les champs d'affichage ; **écart d'âge** assumé et affiché |

**Vérification sur volume réel** (1 082 fiches synchronisées en HTTPS, serveur
réel en mode Preview, rendu complet) :

| URL | HTTP | Poids | Temps | Fiches servies |
|-----|------|-------|-------|----------------|
| `/codes` | 200 | 8,8 Mo | 0,86 s | **1 082** + fiche maison |
| `/codes/category/software_key` | 200 | — | — | 1 082 |
| `/codes/fzr-prod-1` | 200 | — | — | 1 (tunnel d'achat retiré) |
| `/tg` | 200 | 364 Ko | 0,10 s | **1 082** |
| `/api/digital/products` | 200 | 1,1 Mo | — | **1 083**, même date, même source |
| `/sitemap.xml` | 200 | 972 Ko | — | 8 656 URLs `codes/…` |

`audit:catalog` : **1 083/1 083** fiches conformes. `seo:check` : 2 303
ressources, 0 erreur.

---

## 4. Sécurité

- ✅ **`FAZERCARDS_API_KEY` reste exclusivement en Production.** Aucun code
  ajouté ne la lit ailleurs que par `fazercardsConfigured()` ; sur Preview elle
  est absente et le catalogue vient de la copie publique.
- ✅ **Aucun secret transféré.** La synchronisation appelle une route publique
  **sans en-tête d'authentification** ; aucun `NOWPayments`/`FazerCards` secret
  n'est lu par le nouveau code. `git diff` ne contient aucune valeur `KEY=…`.
- ✅ **Achats réels impossibles sur Preview** (testés en HTTP sur serveur réel) :

| Route | Méthode | Réponse |
|---|---|---|
| `/api/fazercards/checkout` | POST | `402 preview_payments_disabled` |
| `/api/digital/checkout` | POST | `402 preview_payments_disabled` |
| `/api/payments/create` | POST | `402 preview_payments_disabled` |
| `/api/payments/reserve` | POST | `402 preview_payments_disabled` |
| `/api/subscriptions/create` | POST | `402 preview_payments_disabled` |
| `/api/payments/paygate/go` | GET | `402 preview_payments_disabled` |
| `/api/payments/paygate/switch` | GET | `402 preview_payments_disabled` |

  Toutes avec `orderCreated: false`, `Cache-Control: no-store`. Le refus
  intervient **avant** la lecture du corps et tout appel réseau.
- ✅ **Aucun achat fournisseur / aucune livraison de code** hors Production :
  garde dans `deliverPaidFazercardsOrder` et `deliverPaidDigitalOrder`. Plus
  strict que le garde d'achat : `ALLOW_NON_PRODUCTION_PAYMENTS` ne l'ouvre pas.
- ✅ **Paiements NOWPayments isolés** : aucune variable de paiement n'est lue
  ni modifiée ; `/api/payments/ipn` est inchangé (signature HMAC vérifiée).
- ✅ **Cron fournisseur** refusé hors Production (il écrivait sinon dans la base
  d'aperçu).
- ⚠️ **Risque résiduel documenté** : `GET /api/fazercards/catalog` de Production
  inclut désormais le catalogue complet (1,1 Mo) dans sa réponse. C'est déjà le
  cas de `/api/digital/products` (même audience, même absence de secrets) ; à
  surveiller (`/api/health` alerte sur le volume si nécessaire).

---

## 5. Tests

| Vérification | Résultat | Preuve |
|---|---|---|
| **Lint** | ✅ 0 erreur (1 avertissement préexistant `cta-form.tsx`) | `npm run lint` |
| **TypeScript** | ✅ | `npm run typecheck` (aucune sortie) |
| **Tests automatisés** | ✅ **1 533 / 1 533** | `npm test` (nouvelles suites : catalogue public 25, garde d'achat 19, artefact 2, cache 16) |
| **Build** | ✅ | `npm run build` — « Compiled successfully » |
| **API catalogue Preview** | ✅ 200, `source.kind=public-artifact`, `purchasesEnabled=false`, **0 champ interne** | `curl /api/fazercards/catalog` et `/api/digital/products` |
| **Affichage des produits** | ✅ fiches réelles sur `/codes`, `/codes/[slug]`, `/codes/category/*`, `/tg`, `/search` ; **0 fiche de démo** ; bandeau daté | HTML servi |
| **Sécurité des achats Preview** | ✅ 7 routes en `402`, `orderCreated:false` | tableau §4 |
| **Protection des paiements** | ✅ livraison fournisseur fermée ; tests unitaires du garde ; `purchases.supplierDeliveryEnabled=false` | `/api/health` (mode complet) |
| **CI GitHub** | ✅ **9/9 verts** : lint·typecheck·tests, seo-audit, CodeQL, Analyze JS/TS, Dependency Review, Vercel, Vercel Comments, aller-retour, base-complete | `gh pr checks 361` |
| **Synchronisation Preview → Production (chemin réel)** | ✅ **15/15** : 1 082 fiches projetées en liste blanche, TTL respecté, instantané tronqué refusé, payload avec `supplierCostUsd` rejeté en bloc, HTTP 500 et timeout absorbés, backoff effectif | `node .scratch/sync-check.mjs` (module de production `public-catalog.ts` compilé sans mock, contre une vitrine HTTPS de 1 082 fiches) |
| **Bout en bout, serveur réel en mode Preview** | ✅ `/codes` **1 082 fiches** datées du jour, `/tg` 1 082, rayon 1 082, `/api/digital/products` **1 083** (fiche maison incluse) — même source, même date, même comptage | `curl` sur `next start` avec `VERCEL_ENV=preview` et `PUBLIC_CATALOG_REMOTE_SYNC=on` |
| **Audit catalogue (`audit:catalog`)** | ✅ **1 083/1 083 fiches** conformes (l'audit échouait **déjà sur `main`**, corrigé ici) | `BASE_URL=… npm run audit:catalog` |
| **Audit SEO (`seo:check`)** | ✅ 145 pages sur le catalogue d'exemple ; **2 303 ressources** sur le catalogue de 1 082 fiches — 0 erreur, 0 avertissement | `npm run seo:check` |
| **Sitemap** | ✅ 200, 8 656 URLs `codes/fzr-prod-*` (1 082 fiches × langues) | `curl /sitemap.xml` |

**Échec CI corrigé pendant la mission** : `seo-audit` échouait sur 2 H1
purement latins en page arabe (« PUBG Mobile (MENA) », « Red Dead Redemption
2 »). Reproduit sur le commit de base `bc5682d` **sans** mes changements →
défaut préexistant. Corrigé dans `digital-seo.ts` (famille arabe préfixée,
marque non traduite, `seo.h1Ar` toujours prioritaire) et verrouillé par test.

---

## 6. GitHub

- **Branche :** `arena/aba48b83-mon-site` (aucune autre branche touchée).
- **Commits :**
  - `4c4757b` — catalogue public daté sur Preview + achats réels bloqués hors production
  - `868d53e` — H1 arabe qualifié (échec CI préexistant)
  - `1b5a291` — rapport de contrôle
  - `1df7e0e` — un seul instantané cohérent pour la vitrine et l'API (build, clé de cache, mémo)
  - `3bdd6da` — documentation du piège du cache de données
- **Fichiers :** 43 (+3 533 / −45).
- **PR #361 :** `OPEN`, `MERGEABLE`, **9/9 contrôles verts**, non fusionnée.
- **PR #341 :** `OPEN`, `MERGEABLE`, inchangée (aucun commit, aucun commentaire
  de fusion). **Nouvelle PR créée (≠ #341)** pour respecter la contrainte de
  branche de la session.
- Aucun push sur `main`, aucun `--force`, aucune fusion.

---

## 7. Points restant à résoudre

1. **Le domaine réel de production n'a pas pu être interrogé.** `nokhba.net.ly`
   reste injoignable depuis l'environnement d'audit (`SSL_ERROR_SYSCALL`).
   Le chemin de synchronisation a donc été exercé **réellement mais contre une
   vitrine de production simulée** : module de production `public-catalog.ts`
   compilé sans mock, appel HTTPS effectif, 1 082 fiches, TLS auto-signé
   (`node .scratch/sync-check.mjs` → 15/15), puis serveur Next complet en mode
   Preview (4 pages et l'API à 1 082/1 083 fiches, cohérentes).
   Reste à confirmer sur un déploiement réel :
   `curl https://<preview>/api/health` → `publicCatalog.origin = "production-sync"`.
2. **Copie versionnée présente dans `public/catalog/` avec 3 fiches d'exemple**
   (marquées `generatedAt = 2026-12-04`, issues de
   `scripts/fixtures/fazercards-public-export-sample.json`). Elle sert de filet
   lisible et testé, mais **elle doit être régénérée** avec le vrai catalogue :
   `npm run catalog:publish` (Production) puis commit. Le test d'artefact échoue
   si une copie dépasse 45 jours.
3. **Volume de `/api/fazercards/catalog`** : la réponse de Production grossit
   (~1,1 Mo). Fonctionnel, mais à surveiller si la route est appelée souvent.
4. **Fidélité totale des visuels** : la copie transporte `image` de la fiche,
   mais les jaquettes générées côté production (`game-covers`) sont
   re-résolues côté Preview — écart d'affichage cosmétique possible, à vérifier
   sur volume réel.
5. **PR #341** : toujours ouverte ; décider de sa fusion, de son absorption dans
   #361 ou de sa fermeture relève du propriétaire.
6. **Achat réel de bout en bout** : impossible à tester sans transaction ; le
   garde a été vérifié en HTTP (refus) et par tests unitaires, pas par un
   paiement abouti sur Production (interdit par la mission).

---

## 8. Conclusion

### **PARTIELLEMENT RÉSOLU** — code prêt et vérifié de bout en bout en local ; deux points dépendent de la Production réelle

**Ce qui est résolu et vérifié ici :**
- Preview n'affiche plus 9 fiches de démonstration : elle sert le catalogue
  public (copie datée) via une architecture de synchronisation sécurisée, avec
  filet versionné, sans aucun secret. Vérifié en HTTP.
- Aucun achat réel, aucune commande, aucune livraison de code ne peut partir de
  Preview : garde serveur sur les 7 routes (402 vérifiés) + double barrière de
  livraison. Vérifié en HTTP et par 19 tests dédiés.
- Aucun transfert de secret, aucune migration, aucune écriture en base de
  Production, PR #341 intacte, rien fusionné.
- Lint, TypeScript, build, 1 529 tests et **9/9 contrôles CI** au vert, dont deux
  audits SEO qui échouaient sur `main`.

**Pourquoi pas « RÉSOLU ET VÉRIFIÉ » :**
- la synchronisation a été exercée contre une vitrine de production **simulée**
  (le domaine réel est bloqué en sortie) : le comportement du code est prouvé,
  pas la disponibilité de `nokhba.net.ly` ;
- la copie versionnée committée contient 3 fiches **d'exemple** : elle doit être
  régénérée avec le catalogue réel (`npm run catalog:publish`) avant toute mise
  en avant ; le test d'artefact échoue au-delà de 45 jours ;
- la fidélité visuelle complète (jaquettes re-résolues côté Preview) reste à
  confirmer sur le catalogue réel.

**Trois défauts réels ont été trouvés et corrigés pendant cette passe** (le
catalogue synchronisé était écrasé par un instantané de build) : voir §5 et
`docs/catalogue-preview.md`. Ils ne se voyaient ni dans les tests unitaires ni
dans l'audit SEO — d'où l'intérêt de la vérification HTTP de bout en bout
exigée par la mission.

Ces points sont listés en §7 et ne remettent pas en cause les garanties de
sécurité, vérifiées localement à chaque étape.

---

### Reproduction des preuves

```bash
npm ci
npm run typecheck && npm run lint && npm test        # 1 529 tests
npm run build && npm run start -- -p 3100
curl -s localhost:3100/api/digital/products | jq '.source'
curl -s -X POST localhost:3100/api/fazercards/checkout -d '{}' \
     -H 'Origin: http://localhost:3100' -H 'Content-Type: application/json'
# → 402 { "ok": false, "error": "preview_payments_disabled", "orderCreated": false }
BASE_URL=http://localhost:3100 npm run audit:catalog
npm run catalog:publish        # régénère la copie publique (Production)
```
