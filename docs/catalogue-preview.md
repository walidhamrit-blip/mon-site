# Catalogue public sur Preview — architecture et exploitation

## Le problème

`FAZERCARDS_API_KEY` n'existe **qu'en Production** (règle : aucun secret
fournisseur sur Preview). Or la vitrine publique lit le catalogue fournisseur
quand cette clé est présente. Sur Preview, `fazercardsConfigured()` est donc
faux et `/codes` retombait sur les **8 fiches de démonstration** de
`digital-seed.ts` (+ 1 fiche maison = 9 fiches), présentées comme le
catalogue — alors que la Production sert ~1 082 produits.

## L'architecture retenue

Trois sources, dans cet ordre (voir `src/lib/digital-store.ts`) :

| # | Source | Quand | Coût | Secrets |
|---|--------|-------|------|---------|
| 1 | Catalogue **live** fournisseur | `FAZERCARDS_API_KEY` présente (Production) | 1 appel HTTP / catégorie (cache + cron) | clé — Production uniquement |
| 2 | **Synchronisation de la vitrine publique de production** | Preview, `VERCEL_ENV=preview` | 1 GET sur `https://<site>/api/fazercards/catalog` toutes les 30 min / instance | **aucun** |
| 3 | **Copie publique versionnée** `public/catalog/fazercards-public-catalog.json` | Production injoignable ou sync désactivée | lecture disque | **aucun** |
| 4 | Fiches de démonstration (dernier recours) | aucune copie | lecture disque | — |

La synchronisation #2 lit la route que la **production publie déjà** : elle ne
sert que des champs publics (voir son en-tête). Aucun coût fournisseur, aucune
clé, aucun accès à la base de production.

### Ce que la copie ne contient JAMAIS

`supplierCostUsd`, `supplierOfferId`, `supplierCategoryId`, clés, jetons,
URL d'API fournisseur, identifiants de commande.

Deux verrous :
1. **Projection en liste blanche** (`toPublicCatalogProduct` /
   `artifactFromProductionPayload`) : on énumère les champs conservés, on ne
   recopie jamais un objet entier ;
2. **Refus en bloc** (`parsePublicCatalogArtifact`) : un artefact contenant un
   champ interdit n'est pas servi du tout.

L'absence d'`offer_id` est **structurelle** : sans elle, aucune commande ne
peut être transmise au fournisseur. C'est une protection d'achat en plus du
garde serveur.

### Fraîcheur — on ne présente jamais une copie comme à jour

La copie est datée (`generatedAt`). Les seuils sont réglables :

| Variable | Défaut | Effet |
|----------|--------|-------|
| `PUBLIC_CATALOG_SYNC_TTL_SECONDS` | `1800` | durée de vie de l'instantané distant par instance |
| `PUBLIC_CATALOG_SYNC_TIMEOUT_MS` | `7000` | délai de la synchronisation |
| `PUBLIC_CATALOG_SOURCE_URL` | `https://nokhba.net.ly/api/fazercards/catalog` | origine interrogée (HTTPS obligatoire, identifiants refusés) |
| `PUBLIC_CATALOG_REMOTE_SYNC` | auto (`1` sur `VERCEL_ENV=preview`) | `0` désactive la synchronisation |
| `PUBLIC_CATALOG_MAX_AGE_DAYS` | `14` | au-delà : la copie est signalée « ancienne » |
| `PUBLIC_CATALOG_STALE_AGE_DAYS` | `45` | au-delà : bandeau « archive », plus annoncée comme à jour |

L'interface affiche la date réelle (`PreviewCatalogNotice`) et
`/api/digital/products` expose `source.{kind, generatedAt, ageDays, aging,
stale, purchasesEnabled}`.

La fraîcheur est lue **dans l'instantané servi** (`SharedCatalogSnapshot.source`)
et non relue après coup : la relire séparément faisait annoncer « copie du
04 décembre » sur une page rendue depuis la synchronisation du jour.

### Piège du cache de données — à ne pas réintroduire

Trois défauts reproduits le 07/12/2026 expliquaient qu'une Preview pourtant
synchronisée serve **4 fiches** pendant que `/api/fazercards/catalog` en
annonçait 1 082 :

| Défaut | Correctif | Test |
|--------|-----------|------|
| `unstable_cache` mémorisait le repli du **build** sous le tag `digital-catalog` | la lecture de build ne publie pas dans le cache partagé | `catalog-cache.test.mjs` |
| la clé de cache ne distinguait pas deux instantanés de qualités différentes | clé = `[…, origin:generatedAt:compte]` | idem |
| `GET /api/digital/products` était **pré-rendu** par Next (réponse figée) | `export const dynamic = "force-dynamic"` | idem |
| le mémo d'instance servait un instantané périmé 2 min sur la copie publique | mémo réservé au catalogue **live** | `store-degraded.test.mjs` |

Corollaire pour le diagnostic : après un changement du noyau du catalogue,
**supprimer `.next/cache`** avant de reconstruire. Un cache hérité réintroduit
les anciens instantanés et fait conclure à tort à une régression.

## Achats : fermés côté serveur sur Preview

`src/lib/preview-guard.ts` (adaptateur) + `preview-guard-core.ts` (règles).

Toute route capable de créer une commande, d'encaisser ou d'acheter appelle
`previewPaymentsBlocked(req)` **avant** la lecture du corps :

- `/api/fazercards/checkout`
- `/api/digital/checkout`
- `/api/payments/create`
- `/api/payments/reserve`
- `/api/payments/paygate/go`
- `/api/payments/paygate/switch`
- `/api/subscriptions/create`

Réponse : `402` + `{ ok: false, error: "preview_payments_disabled", orderCreated: false }`.

Deuxième barrière, plus stricte (`deliveryBlockedHere()`), dans
`deliverPaidFazercardsOrder` et `deliverPaidDigitalOrder` : **aucun achat
fournisseur ni livraison de code** hors production, même si un paiement était
simulé (webhook rejoué, commande marquée `paid`). L'échappatoire de test de
caisse (`ALLOW_NON_PRODUCTION_PAYMENTS`) ne l'ouvre **pas**.

Les fiches servies depuis la copie publique sont en `coming_soon`
(`isSellable()` faux) : la caisse est impossible, même sans le garde.

## Renouveler la copie versionnée

```bash
npm run catalog:publish            # depuis la vitrine de production
npm run catalog:publish -- --from=export.json   # depuis un export
npm run catalog:publish -- --dry-run            # vérifie sans écrire
```

Le script refuse d'écrire un artefact contenant un champ interne et affiche
fiches / montants / plateformes / familles / erreurs de synchronisation.
Relire le diff avant de committer.

## Diagnostic

`/api/health` (mode complet) expose :

```json
"purchases": { "environment": "preview", "enabled": false,
               "blockedCode": "preview_payments_disabled",
               "supplierDeliveryEnabled": false },
"publicCatalog": { "source": "public-artifact", "origin": "production-sync",
                   "generatedAt": "…", "ageDays": 2, "aging": false,
                   "stale": false, "previewCopy": true }
```
