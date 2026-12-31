# Incident — quota de transfert réseau Neon épuisé (24 → 27/12/2026)

## Symptômes

- `/api/health` en **503** (mode public : `select 1` échoue) à chaque contrôle,
  alors que l'accueil et la boutique répondent **200**.
- Pages publiques servies par le **mode statique de secours**
  (`NOKHBA_EMERGENCY_STATIC_MODE=1`) : snapshot local du 24/12, commande
  manuelle WhatsApp.
- Toute route qui lit réellement la base (panneau admin, commandes, paiements)
  affiche `global-error.tsx` : « NOKHBA · خطأ غير متوقع ».
- Console Neon : bannière **« Limit reached — Monthly network transfer
  allowance used (5 GB). Resets in 4 days. »** puis, après inactivité,
  **« Branch archived »** (archivage automatique le 25/12 à 21:51).
- Toute nouvelle tentative de connexion renvoie « The compute isn't available
  yet. It may be transitioning or not ready. »

## Cause

Le plan **Free** de Neon accorde **5 GB de transfert réseau public par projet
et par mois**, partagé entre Postgres, Object Storage et Functions. Quand ce
quota est épuisé, **Neon suspend le compute** et les connexions échouent
(SQLSTATE 53000, HTTP 402 côté API Neon) **jusqu'au prochain cycle de
facturation ou jusqu'à un passage au plan Launch**. Réessayer ne sert donc à
rien : ce n'est pas une transition, c'est une suspension.

Consommateur principal dans ce dépôt : le **catalogue public complet**
(1238 fiches, ≈ 3,8 Mo) renvoyé par Neon à chaque rafraîchissement de
`getPublicCatalogCachedNormal` (`unstable_cache`, tag `digital-catalog`).
Avec `DIGITAL_CATALOG_REVALIDATE_SECONDS = 60`, jusqu'à ~45 relectures par
jour, soit ~170 Mo/jour : 5 GB atteints avant la fin du mois.

## Rétablissement (côté propriétaire, panneau Neon)

1. **Billing → Change plan → Launch.** Aucun minimum mensuel ; les factures
   sous 0,50 $ ne sont pas prélevées. Le compute reprend **immédiatement**.
2. Vérifier `/api/health` → `{"ok":true}`. Le workflow « Surveillance
   disponibilité » ferme alors automatiquement son alerte (issue #403).
3. **Retirer `NOKHBA_EMERGENCY_STATIC_MODE`** dans Railway puis redéployer :
   la boutique repasse au catalogue réel (commandes enregistrées, caisse
   automatique).
4. Optionnel : redescendre en **Free** une fois l'accès rétabli (export
   `pg_dump` fait avant, car il compte aussi dans le transfert). Le retour au
   plan Free **remet à zéro** les quotas mensuels du projet.
5. Sans upgrade : attendre le prochain cycle de facturation (la bannière donne
   la date). La boutique reste en mode secours d'ici là.

## Prévention appliquée dans ce dépôt

- `DIGITAL_CATALOG_REVALIDATE_SECONDS` : **60 s → 300 s** (transfert divisé
  par ~5). La fraîcheur réelle reste assurée par `revalidateTag` à chaque
  écriture admin / synchronisation fournisseur, et le prix facturé est relu en
  base au moment de la commande (`checkSupplierUnitPrice`).
- Garde-fou de test mis à jour (`scripts/catalog-cache.test.mjs`) : la borne
  reste explicite, elle est passée de 1 à 5 minutes.
- **Fenêtre publique du catalogue : 600 fiches** (`publicCatalogMax`,
  réglable par `CATALOG_PUBLIC_MAX`). Le catalogue fournisseur était persisté
  d'un bloc dans une seule ligne `settings` ; désormais l'écriture ne garde
  que les fiches **les plus demandées** (`digital_orders` payées sur 180
  jours, puis ordre fournisseur en départage), et l'ordre d'affichage est
  inchangé. Le bloc relu par le rendu passe de ~3,8 Mo à ~1,8 Mo : ~2× de
  transfert en moins, sans compter le TTL. Voir `src/lib/catalog-window-core.ts`
  (logique pure, testée par `scripts/catalog-window.test.mjs`).

- **Fiches épinglées** (`CATALOG_PINNED_IDS` dans les Variables Railway) :
  une liste d'identifiants `fzr-…` séparés par des virgules, toujours retenus
  dans la fenêtre même sans aucune commande (promo, produit d'appel,
  référence stratégique). Ils **occupent une place** dans les 600 : le bloc
  relu ne grossit donc pas. Un identifiant introuvable est signalé dans les
  journaux au moment de la synchro, sans bloquer quoi que ce soit.
  La variable **n'existe pas par défaut** : absente = aucun épinglé. On
  l'ajoute dans Railway → Variables (service web), puis redéploiement.
  Les deux formes d'identifiant sont acceptées : celle de l'URL
  (`/codes/fzr-topup-free-fire-bd` → tirets) et celle du fournisseur
  (`fzr-topup-free_fire_bd` → soulignés).

### Effet combiné

| Réglage | Avant | Après |
|---|---|---|
| TTL du cache catalogue | 60 s | 300 s |
| Taille du bloc relu | ~3,8 Mo (1238 fiches) | ~1,8 Mo (600 fiches) |
| Transfert mensuel estimé | ~5 GB (plafond atteint) | < 0,5 GB |

Les fiches hors fenêtre ne sont pas perdues : la synchronisation fournisseur
continue de tourner, et une fiche qui remonte en demande entre dans la fenêtre
au passage suivant. La livraison des commandes déjà payées ne dépend pas de
cette copie (elle utilise l'instantané de la commande).

## À surveiller ensuite

- Neon → **Observability → Network transfer** : repérer un pic anormal
  (script lancé en boucle, sync fournisseur trop fréquente, crawl).
- Le transfert inclut **les réponses** : une route publique très appelée qui
  lit la base peut suffire à épuiser 5 GB.
- En cas de doute, `NOKHBA_EMERGENCY_STATIC_MODE=1` garde la vitrine en ligne
  sans aucune requête Neon — c'est le filet prévu pour ce cas.
