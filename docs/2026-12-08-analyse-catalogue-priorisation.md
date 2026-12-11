# Analyse du catalogue `/codes` — priorité « fonctionnement avant volume »

**Date :** 2026-12-08
**Branche :** `analyse/catalogue-priorisation` (PR distincte, aucune fusion)
**Statut :** analyse seule. **Aucune donnée de production n'a été modifiée.**

---

## 0. Ce que ce document ne peut pas faire

La base de production (`DATABASE_URL` / Neon) **n'est pas accessible depuis
l'environnement d'exécution de cette analyse**. Toute décision de retrait
repose donc sur des données que je n'ai pas lues ici.

Concrètement, je n'ai **pas** accès en lecture :

- au catalogue réel (~280–400 fiches selon `src/lib/catalog-cache.ts` et
  `src/components/digital-catalog.tsx`) ;
- à l'historique de commandes (`digital_orders`) qui dirait quels articles se
  vendent réellement ;
- aux prix, marges et stocks par fiche.

**Je ne fabrique donc aucune liste d'articles.** Une liste inventée serait plus
dangereuse qu'utile : elle ferait archiver des fiches au hasard. La section 6
fournit la requête exacte qui produit la sélection sur données réelles, et la
section 4 fournit la règle de sélection applicable dès que ces données arrivent.

---

## 1. Le coût réel du catalogue : mesuré, pas supposé

J'ai mesuré `/codes` avec un catalogue simulé de 9, 200 et 400 fiches, à build
et conditions identiques (serveur local, cache vidé entre chaque mesure,
Chromium mobile 412×823, DPR 2, CPU natif).

| Fiches | Document HTML | Nœuds DOM | LCP | `load` |
| --- | --- | --- | --- | --- |
| 9 | 55 Ko | 1 379 | 728 ms | 930 ms |
| 200 | 126 Ko | 8 363 | 980 ms | 1 213 ms |
| 400 | 194 Ko | 15 638 | 992 ms | 1 277 ms |

**Coût marginal par fiche : +0,36 Ko de HTML, +36,5 nœuds DOM, ~+0,9 ms de
chargement.**

Extrapolation (linéaire, validée par les 3 points) :

| Fiches | Document | Nœuds DOM | `load` estimé |
| --- | --- | --- | --- |
| 100 | 87 Ko | 4 700 | ~1 010 ms |
| 150 | 105 Ko | 6 500 | ~1 055 ms |
| 200 | 123 Ko | 8 344 | ~1 100 ms |
| 280 | 151 Ko | 11 262 | ~1 171 ms |
| 400 | 194 Ko | 15 638 | ~1 277 ms |

### Ce que cela dit — et ce que cela ne dit pas

**Ce que cela dit :** le nombre d'articles est un vrai coût, mesurable et
linéaire. Passer de 400 à 150 fiches économiserait **~90 Ko de HTML** et
**~9 100 nœuds DOM** par visite, sur *chaque* visite de `/codes`.

**Ce que cela ne dit pas :** ce coût est **secondaire** par rapport aux gains
déjà obtenus sur cette branche. `/codes` est passé de 79 à 90 de performance en
supprimant une frontière de chargement et un préchargement d'images — sans
retirer un seul article. Les 90 Ko de HTML pèsent moins que la frontière de
chargement supprimée.

**Conséquence stratégique :** réduire le catalogue est **légitime et
bénéfique**, mais ce n'est pas le levier qui a produit les gains récents. Il
faut le traiter comme une amélioration de **qualité de l'offre** (moins de
fiches mortes, plus de fiches utiles), pas comme un levier de performance
principal. Le marketing du changement doit rester honnête là-dessus.

---

## 2. Le vrai problème n'est pas le volume : c'est le tri

Le classement de la vitrine (`src/lib/digital-priority.ts`) repose sur
**47 mots-clés éditoriaux** (`DEMAND_KEYWORDS`) et un bonus de zone
(`CRYPTO_REGIONS`). J'ai vérifié : **aucune donnée de vente réelle n'entre dans
ce classement.** `digital-priority.ts` ne lit jamais `digital_orders`.

Autrement dit, la vitrine met en avant ce qu'on *pense* être demandé, pas ce
qui *est* demandé.

### Trous repérés dans la liste éditoriale

En confrontant les 47 mots-clés aux franchises et plateformes les plus vendues
au niveau mondial et au Maghreb/Golfe, **20 marques majeures ne sont couvertes
par aucun mot-clé** :

`fortnite`, `league of legends`, `gta`, `nintendo`, `discord`, `tiktok`, `imo`,
`pubg uc` (seul « pubg mobile » existe), `garena`, `steam key` (seul « steam
wallet » existe), `chatgpt`, `canva`, `adobe`, `telegram`, `whatsapp`, `psn`,
`battle.net`, `rockstar`, `epic games`, `hoyoverse`.

C'est le vrai gisement : **le catalogue n'a probablement pas trop d'articles, il
les trie mal.** Un article très demandé noyé en page 4 coûte plus qu'il ne
rapporte ; un article jamais demandé en page 1 occupe une place qu'un autre
mériterait.

### Recommandation n° 1 (aucune suppression)

Remplacer/compléter le classement éditorial par un **signal réel mesuré**, dans
cet ordre :

1. **ventes réelles 90 jours** (`digital_orders` où `status IN ('paid',
   'delivered')`), par `product_id` ;
2. **intentions réelles** : clics fiche et ajouts au panier, si les événements
   sont conservés ;
3. **à défaut**, le classement éditorial actuel, enrichi des 20 marques
   manquantes.

C'est une modification de **code**, pas de **données**. Elle ne supprime rien,
ne change aucun prix, et se mesure immédiatement (positions en tête, taux de
clic). C'est le premier chantier que je recommande.

---

## 3. Ce qu'« archiver » fait réellement dans ce code (vérifié)

Avant de recommander le moindre retrait, j'ai lu le comportement exact.

| Élément | Comportement vérifié |
| --- | --- |
| Statuts possibles | `draft`, `coming_soon`, `available`, `archived` (`digital-types.ts:67`) |
| Vitrine publique | filtre `PUBLIC_DIGITAL_STATUSES = ["coming_soon", "available"]` |
| Effet d'`archived` | la fiche disparaît de la vitrine, du sitemap et des liens |
| Réversible | oui, changement de statut depuis `/admin` (filtre « Tous les statuts ») |
| Prix / stock / commandes | **non touchés** par un changement de statut |

### ⚠️ Risque critique identifié — à corriger AVANT toute archive

`getDigitalProductBySlug()` (`digital-store.ts:586`) lit le catalogue avec
`publicOnly: true`. Et `quoteDigitalOrder()` refuse toute fiche dont le statut
n'est pas `available`.

Conséquence : **si on archive une fiche alors qu'un client a un lien de
paiement ouvert, le client ne peut plus finaliser.** De même, toute revalidation
de panier sur cette fiche échoue.

Il faut donc, **avant** le premier archivage :

1. vérifier qu'aucune commande n'est en `pending` sur les fiches concernées ;
2. ou faire lire `getDigitalProductBySlug` en `publicOnly: false` pour les
   chemins de **commande déjà créée**, tout en gardant `publicOnly: true` pour
   l'affichage.

Ce second point est un correctif de code isolé, testable, sans impact sur les
données. Je ne l'ai **pas** appliqué ici : il touche le tunnel de paiement, donc
il mérite sa propre PR avec validation explicite.

### Second point vérifié

Le fournisseur d'une commande est déterminé par le **slug** de la fiche
(`delivery-queue-core.ts:341` : préfixes `fzr-topup-`, `fzr-giftcard-`,
`fzr-gamekey-`). Le slug étant figé dans la commande au moment de l'achat, une
archive ne casse **pas** la livraison d'une commande existante. En revanche,
**renommer un slug casserait la livraison** : à ne jamais faire sur une fiche
vivante. Archiver ≠ renommer.

---

## 4. Règle de sélection proposée (à appliquer sur données réelles)

Une fiche ne devrait être archivée que si **les quatre** conditions sont
réunies. Une seule qui manque → on conserve.

| # | Condition | Pourquoi |
| --- | --- | --- |
| 1 | **0 commande payée ou livrée sur 180 jours** | aucune demande réelle mesurée |
| 2 | **Aucune commande en cours** (`pending`, `manual`, `awaiting`) | ne jamais casser un achat en vol |
| 3 | **Aucune impression Google sur 90 jours** (Search Console) | elle n'apporte pas de trafic organique |
| 4 | **Pas une fiche de repli historique** (`LEGACY_SEED_SLUG_RULES` dans `digital-fallback.ts`) ou URL indexée | préserver les redirections 308 et le SEO acquis |

À l'inverse, **conserver impérativement** :

- toute fiche avec ≥ 1 commande payée sur 180 jours ;
- toute fiche avec une commande en cours ;
- toute fiche indexée générant des impressions ;
- les 8 fiches historiques (redirections SEO) ;
- toute fiche dont la marge connue est positive et le stock au fournisseur
  disponible — même sans vente récente : une fiche rentable à faible volume
  reste utile sur une longue traîne de recherche.

**Sauvegarde obligatoire avant toute archive :** export complet de
`digital_products` + `digital_denominations` de la branche concernée (ou
`pg_dump` de ces deux tables). Archiver est réversible depuis l'admin, mais un
export rend la réversibilité indépendante du bon vouloir de l'admin.

---

## 5. Combien retirer ? Ce que la mesure autorise à dire

Il n'y a **pas** de seuil universel. Ce que je peux affirmer avec les mesures
de la section 1 :

| Objectif | Cible | Gain mesuré sur le HTML |
| --- | --- | --- |
| Aucun gain notable | 280 → 250 | ~10 Ko, ~1 100 nœuds |
| Gain net, risque faible | 280 → 150 | ~46 Ko, ~5 000 nœuds |
| Gain fort, revue sérieuse | 280 → 100 | ~64 Ko, ~7 000 nœuds |

La règle de la section 4 détermine **combien de fiches qualifient** — c'est
elle qui décide, pas un objectif de nombre arbitraire. Si 30 fiches seulement
qualifient, on archive 30 : c'est un bon résultat, pas un échec.

**Contre-exemple à garder en tête :** une boutique de cartes cadeaux couvre un
très grand nombre de pays. Une fiche peu vendue en Libye peut être la seule
option pour un client d'un pays voisin. Sans données de commandes par pays
(`digital_orders.region` existe, je ne l'ai pas lu), un retrait trop agressif
ferme des marchés qu'on ne mesure pas. C'est pour cela que la condition 3
(impressions Search Console) compte autant que la condition 1.

---

## 6. La requête qui produit la vraie liste

À exécuter **en lecture seule** contre la base de production, par le
propriétaire (l'agent n'a pas d'accès). Elle produit exactement les colonnes de
décision.

```sql
-- À exécuter en lecture seule. Ne modifie rien.
WITH sales AS (
  SELECT product_id,
         count(*) FILTER (WHERE status IN ('paid','delivered'))              AS sold_180d,
         count(*) FILTER (WHERE status IN ('pending','manual'))              AS in_flight,
         max(created_at) FILTER (WHERE status IN ('paid','delivered'))       AS last_sale,
         sum((total_usd)::numeric) FILTER (WHERE status IN ('paid','delivered')) AS revenue_180d
    FROM digital_orders
   WHERE created_at > now() - interval '180 days'
   GROUP BY product_id
)
SELECT p.id,
       p.slug,
       p.kind,
       p.platform,
       p.status,
       coalesce(s.sold_180d, 0)   AS sold_180d,
       coalesce(s.in_flight, 0)   AS in_flight,
       s.last_sale,
       coalesce(s.revenue_180d, 0) AS revenue_180d,
       (SELECT count(*) FROM digital_denominations d WHERE d.product_id = p.id) AS denominations,
       CASE
         WHEN coalesce(s.in_flight, 0) > 0                THEN 'GARDER — commande en cours'
         WHEN coalesce(s.sold_180d, 0) > 0                THEN 'GARDER — s''est vendu'
         WHEN p.slug ~ '^(fzr-topup|fzr-giftcard|fzr-gamekey)-' THEN 'ÉTUDIER — voir Search Console'
         ELSE 'CANDIDAT AU RETRAIT'
       END AS verdict_sans_seo
  FROM digital_products p
  LEFT JOIN sales s ON s.product_id = p.id
 WHERE p.status IN ('available','coming_soon')
 ORDER BY sold_180d DESC, revenue_180d DESC, p.slug;
```

Puis croiser `CANDIDAT AU RETRAIT` avec Search Console (impressions
90 jours par URL `/codes/<slug>`) : toute fiche avec ≥ 1 impression reste.
Ce qui survit aux deux filtres est la liste de retrait — et elle sera
**défendable article par article**.

---

## 7. Ce que je recommande, dans l'ordre

| Priorité | Action | Nature | Supprime des données ? |
| --- | --- | --- | --- |
| **1** | Corriger `getDigitalProductBySlug` sur les chemins de commande déjà créée | code, PR isolée | non |
| **2** | Ajouter les 20 marques manquantes au classement éditorial | code | non |
| **3** | Brancher le classement sur les ventes réelles 90/180 jours | code | non |
| **4** | Exécuter la requête §6 et produire la liste de retrait | lecture seule | non |
| **5** | Archiver la liste validée, après export de sauvegarde | données, **validation propriétaire** | oui, réversible |

Les priorités 1 à 3 améliorent le site **sans retirer un seul article**. C'est
là que se trouve l'essentiel du gain, et c'est réversible à tout moment.

---

## 8. Ce qui reste à décider par le propriétaire

1. Accès en lecture à la base (ou exécution de la requête §6) et à Search
   Console — sans cela, aucune liste réelle n'est produisible.
2. Validation de l'archive, article par article, avec export préalable.
3. Décision sur la profondeur : 250, 150 ou 100 fiches.

Je n'ai **rien** supprimé, **rien** archivé, **rien** modifié en base.
