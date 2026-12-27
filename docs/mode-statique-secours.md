# Mode statique de secours (sans Neon)

## Objet

Quand Neon (PostgreSQL) est indisponible ou son quota gratuit épuisé, la
boutique publique Nokhba peut basculer temporairement en **mode statique de
secours**, piloté par une seule variable explicite :

```
NOKHBA_EMERGENCY_STATIC_MODE=1
```

Dans ce mode :

- `/codes`, les fiches `/codes/<slug>`, les rayons
  `/codes/category/<kind>`, la recherche `/search` et l'API publique du
  catalogue affichent un **snapshot local versionné**
  (`src/lib/emergency-catalog.json`) — **aucune requête Neon**, aucun appel
  fournisseur ;
- les URLs publiques, les filtres, la recherche et le SEO restent ceux du
  mode normal ;
- la caisse automatique est masquée sur les fiches et remplacée par un
  **panneau de commande manuelle WhatsApp** : choix du montant, quantité
  validée, prix unitaires et total calculés dans le navigateur, message
  `wa.me` au numéro officiel déjà configuré (`siteConfig.whatsapp` dans
  `src/lib/config.ts`) ;
- le message dit explicitement qu'il s'agit d'une demande manuelle **non
  enregistrée et non confirmée automatiquement** : le propriétaire confirme
  la disponibilité, le moyen de paiement manuel et la livraison du code.

Hors mode secours — variable absente ou différente de `1`/`true` — le site
suit exactement son chemin habituel. Aucune migration, aucune restauration,
aucune perte de données au retour.

## Ce qui est préservé (mode normal intact)

- `getSiteData` (lecture des réglages) n'est jamais court-circuité :
  l'administration continue de lire/écrire la base comme avant.
- Le chemin `publicOnly: false` du catalogue (administration, écritures
  `upsertDigitalProduct`/`deleteDigitalProduct`, corbeille) est inchangé :
  le court-circuit statique ne vit que dans la lecture publique
  (`readDigitalCatalog`, `publicOnly: true`) de `src/lib/digital-store.ts`
  et dans le cache public partagé (`src/lib/catalog-cache.ts`).
- Les caches partagés sont **séparés par mode** : leur clé inclut
  `emergencyCacheModeKey()` (`normal` / `emergency-static`). Une bascule ne
  sert jamais le cache d'un mode pour l'autre ; tags et TTL sont inchangés.
  Le mode est figé au démarrage/déploiement, comme la variable elle-même.
- Une fiche n'est commandable en mode secours que si elle est `available`
  **et** que le montant est marqué disponible au snapshot. Une fiche
  `coming_soon` (même à montants marqués disponibles dans la copie) ne
  propose qu'une demande de renseignement, sans prix commandable.
- Commandes, paiements, webhooks, livraison automatique, tâches cron,
  authentification et comptes : aucun fichier touché.
- Le sitemap lit désormais la configuration par le cache partagé (même
  contenu, fraîcheur ≤ 5 min comme les autres pages publiques) ; ses URLs
  produits viennent du snapshot en mode secours.
- Toutes les pages publiques (`src/app/(site)/**`, API produits) lisent les
  réglages via ce même cache partagé (`getSiteDataCachedShared`), court-
  circuité en mode secours : en mode normal, leur fraîcheur devient celle
  du cache (≤ 5 min, invalidée par tag à chaque écriture admin) au lieu
  d'une lecture base par requête — même comportement que le layout, la
  page d'accueil et la boutique, déjà sur ce cache. `getSiteData` et le
  wrapper par requête de `store.ts` restent disponibles, inchangés, pour
  les lecteurs non publics (administration, actions, webhooks).

## Activer le mode secours (pour le propriétaire)

À faire **pendant que le mode normal fonctionne encore** (snapshot frais) :

1. Régénérez le snapshot depuis l'API publique du site (données déjà
   nettoyées : ni coûts fournisseur, ni identifiants internes) :

   ```bash
   npm run catalog:export-static
   # ou, vers un autre déploiement :
   BASE_URL=https://nokhba.net.ly npm run catalog:export-static
   ```

   Le script refuse d'écraser le snapshot existant si la source est vide
   ou injoignable. Relisez le diff de `src/lib/emergency-catalog.json`,
   puis committez-le (sur la branche déployée).
2. Sur Railway (unique plateforme de déploiement), ajoutez la variable
   au service : panneau du service → **Variables** →
   `NOKHBA_EMERGENCY_STATIC_MODE=1`.
3. Railway redéploie automatiquement après un changement de variable
   (sinon : **Deployments → Redeploy**). Vérifiez `/codes` : le bandeau
   « Emergency mode » s'affiche, une fiche propose le panneau WhatsApp
   manuel. (Le mode est figé au démarrage : la variable prise en compte
   est celle du processus démarré, d'où le redéploiement.)

> Le snapshot versionné a été régénéré depuis l'API publique de production
> (`source: "public-api"`, 1238 fiches recoupées avec la vitrine publique
> le 2026-12-24). **Garde-fou** : en production, l'activation est refusée
> (échec explicite) si le snapshot n'a pas cette origine — un snapshot
> `seed-defaults` ne peut jamais être servi comme le catalogue réel.
> Régénérez régulièrement avec l'étape 1 pour garder un catalogue frais.

## Revenir au mode normal

1. Retirez la variable `NOKHBA_EMERGENCY_STATIC_MODE` (ou mettez-la à `0`)
   dans le panneau **Variables** du service Railway.
2. Laissez Railway redéployer (ou **Redeploy**). Tout le reste de la
   configuration Railway est inchangé (`DATABASE_URL` y reste en place :
   le mode secours ne la supprime pas, il cesse simplement de l'appeler
   sur les lectures publiques).

C'est tout : la boutique relit Neon et le fournisseur comme avant. Aucune
migration, aucune reconstruction, aucune donnée à restaurer — les commandes
WhatsApp reçues pendant le mode secours vivent dans WhatsApp (elles n'ont
jamais été présentées comme enregistrées) ; le propriétaire les traite
manuellement, puis le mode normal reprend la main.

## Exploitation Railway (plateforme unique)

Configuration vérifiée le 2026-12-24 contre le dépôt (`railway.toml`,
`Dockerfile` à la racine) :

- **Build** : Railway utilise le `Dockerfile` du dépôt
  (`[build] builder = "DOCKERFILE"` dans `railway.toml`). L'étape builder
  copie tout le dépôt (`COPY . .` — donc `src/lib/emergency-catalog.json`)
  puis lance `STANDALONE_OUTPUT=1 npm run build` : le snapshot est
  **embarqué dans le build** (fichiers serveur du rendu standalone) et
  aucune régénération n'a lieu au déploiement. Régénérer le snapshot =
  l'étape 1 ci-dessus (commit + déploiement de `main` par Railway).
- **Démarrage** : l'image finale exécute `node server.js` (sortie
  standalone) ; Railway fournit `PORT` (le `Dockerfile` pose
  `HOSTNAME=0.0.0.0`). Aucune commande de démarrage à configurer dans le
  panneau : ne pas la remplacer par `npm start` dans l'image.
- **Variables** : toutes dans le panneau **Variables** du service
  (jamais dans `railway.toml` ni dans le dépôt). Le changement de
  `NOKHBA_EMERGENCY_STATIC_MODE` déclenche un redéploiement : c'est ce
  nouveau processus qui lit le mode. `DATABASE_URL` reste définie en
  permanence — en mode secours les lectures publiques ne l'appellent pas,
  le reste (admin, cron, webhooks) garde son comportement.
- **Healthcheck Railway** : `healthcheckPath = "/"` (300 s) — la racine
  répond 200 en mode secours comme en normal (les deux modes rendent
  l'accueil sans base en secours). Le `HEALTHCHECK` interne du
  `Dockerfile` sonde `/api/health` (503 quand la base ne répond pas) :
  sur Railway c'est le healthcheck du `railway.toml` qui fait foi ; en
  Docker local, `/api/health` en échec marque le conteneur
  « unhealthy » sans empêcher le service de répondre.
- **Réplicas** : `numReplicas = 1` — le snapshot est servi depuis la
  mémoire du processus ; rien à partager.
- **Garde-fou production** : hors Vercel, `VERCEL_ENV` est absent, donc
  la détection « production » bascule sur `NODE_ENV=production` (posé par
  le `Dockerfile`) — le refus d'un snapshot non `public-api` s'applique
  tel quel sur Railway.
- **Inchangé par cette PR** : aucun réglage Railway/Neon/DNS n'est
  modifié par le code ; l'activation est uniquement la pose de la
  variable ci-dessus par le propriétaire.

## Sécurité du snapshot

Le nettoyage (`src/lib/emergency-static-core.ts`) applique une **liste
blanche** : seuls noms, descriptions, prix, images, régions, caractéristiques
et notes de livraison survivent. Coûts fournisseur, marges, identifiants
fournisseur/Reloadly et `supplier` sont supprimés à la régénération.
Seuls les statuts publics (`available`, `coming_soon`) entrent dans le
snapshot ; la livraison y est forcée à `manual`. Aucun secret, aucun
identifiant privé n'est ajouté au dépôt (le numéro WhatsApp est celui,
déjà public, de `src/lib/config.ts`).

## Réglages publics en mode secours : ce qui change, ce qui est vérifié

En mode secours, les pages publiques partagent les **valeurs par défaut
codées en dur** (`getDefaultSiteData()`) au lieu des réglages personnalisés
éventuellement enregistrés en base via `/admin → Réglages` et les écrans de
contenu. Inventaire établi le 2026-12-24 à partir du code et de l'observation
publique du site — **sans accès Neon** (aucune vérification en base n'est
prétendue) :

**Vérifié identique sur le site public** (page `/contact` et vitrine
publiques, confrontées aux défauts codés) :

- Numéro WhatsApp : `wa.me/218913442640` — identique au défaut codé
  (`siteConfig.whatsapp`). C'est le numéro utilisé par le panneau de
  commande manuelle.
- Téléphone : `+218 91 344 2640` ; e-mail : `contact@nokhba.net.ly` ;
  adresse et horaires affichés (ar) ; domaine canonique
  `nokhba.net.ly` ; langue principale arabe.

**Non vérifié — remplacé par les défauts codés en mode secours** (valeurs
réelles en base inconnues sans accès Neon ; comparaison à faire par le
propriétaire dans `/admin` si ces réglages ont été personnalisés) :

- `currency` (taux et devises activées), `appearance` (thème/mode),
  `market`, `theme`, `social`, `stats`, `reservation`, `flexiblePayment`,
  `pricingAlignment`, `trust`, `legal`, `standaloneServices` ;
- `manualPayments` : le ruban des moyens de paiement manuels s'appuie sur
  ces réglages — en mode secours, défaut = aucun moyen activé (ruban vide).
  Le parcours secours ne dépend pas de ce ruban (paiement manuel confirmé
  dans WhatsApp) ; `paygate` et `fazercards.*` (dont
  `phoneCardPaymentsEnabled`) sont transactionnels et hors parcours secours ;
- Contenu éditorial (`demos`, `faqs`, `testimonials`, `hero`, `ribbon`,
  `whyUs`, `process`, `headings`, `layout`, `appsPage`, `productsPage`,
  `visuals`) : défauts codés en mode secours. Impact boutique quasi nul
  (témoignages du JSON-LD du layout, pied de page) ; pages éditoriales
  éventuellement différentes si un contenu a été personnalisé en base.

Si un réglage ci-dessus a été personnalisé et doit rester exact pendant le
mode secours, la correction durable est de l'aligner dans les défauts
codés (`src/lib/config.ts` / `src/lib/content.ts`) — pas de réglage à
recopier à la main au moment de l'incident.

## Cache du catalogue réel en mode secours

Le snapshot réel (≈3,7 Mo) dépasse la limite de 2 Mo du Data Cache de
Next.js : en mode secours, `getPublicCatalogCached` sert donc le snapshot
**directement** (cache module du chargeur), sans écriture d'entrée
`unstable_cache` ni journal d'échec. Le cache du mode normal
(`getPublicCatalogCachedNormal`, tag `catalog`, TTL 300 s) est inchangé et
reste le seul chemin en mode normal.

## Limites connues

- **Fraîcheur** : le catalogue secours vaut ce que valait le snapshot à sa
  régénération (date affichée sur la boutique). Prix/disponibilité sont
  confirmés manuellement par le propriétaire dans chaque conversation.
- **Disponibilité inconnue** : aucun montant n'est présenté comme un stock
  live ; si aucun montant n'est commandable au snapshot, le panneau ne
  propose qu'une demande de vérification de disponibilité.
- **WhatsApp indisponible ou numéro configuré inexploitable** : le panneau
  affiche le récapitulatif à copier et le numéro officiel à composer,
  au lieu d'un lien cassé ou d'une fausse confirmation.
- **Pages hors boutique** (blog, pages éditoriales, pages légales…) :
  elles lisent les réglages par le cache partagé court-circuité en mode
  secours (valeurs par défaut codées, aucune requête Neon). Pages
  transactionnelles publiques (suivi de commande, livraison, paiement) :
  leur consultation de données reste liée à la base et suit son
  comportement actuel en cas de panne — la boutique et ses fiches, elles,
  restent servies par le snapshot.
- **Administration** : inchangée, elle nécessite toujours Neon ; en mode
  secours elle suit son comportement actuel en cas de base indisponible.
- **Panne de base en mode normal (état dégradé)** : si Neon est
  configuré mais ne répond plus, `/codes` masque la grille (repli de
  démonstration jamais présenté comme le catalogue) et affiche l'avis de
  maintenance + commande manuelle WhatsApp. Dans cet état comme en mode
  secours, aucun texte ne promet le parcours automatique : étapes
  manuelles, chip « livraison instantanée » et FAQ automatique (visible
  et JSON-LD) sont masqués. Symptôme observé en production Railway le
  2026-12-24 — cause : mode secours non activé + lectures Neon en échec
  (voir le rapport de la PR corrective).
- `/api/health` reste un diagnostic du mode normal (il sonde la base) :
  en mode secours il peut signaler Neon en échec — c'est la réalité,
  pas une panne de la boutique statique.

## Tests

```bash
npm run test:emergency-static   # noyau pur + câblage + snapshot
npm run test:digital            # non-régression du mode normal (catalogue/achat)
node --test scripts/store-degraded.test.mjs scripts/catalog-cache.test.mjs
npm run typecheck && npm run lint
```

Vérification manuelle sans base : builder avec
`NOKHBA_EMERGENCY_STATIC_MODE=1`, démarrer (`npm run start`), puis ouvrir
`/codes`, une fiche `/codes/<slug>`, un rayon `/codes/category/<kind>` et
`/search?q=…` — aucun journal `[digital] lecture du catalogue impossible`
ni `[store] lecture des réglages impossible` ne doit apparaître sur ces
routes (les seuls journaux tolérés sont les sondes externes hors base,
ex. la note Trustpilot).

Variante image Railway (celle déployée) : `STANDALONE_OUTPUT=1 npm run
build` puis, depuis `.next/standalone` (avec `public/` et `.next/static`
copiés comme dans le `Dockerfile`), `PORT=<port> HOSTNAME=0.0.0.0
NOKHBA_EMERGENCY_STATIC_MODE=1 node server.js` sans `DATABASE_URL`.
