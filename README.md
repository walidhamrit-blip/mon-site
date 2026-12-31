# نخبة Nokhba — Agence Web Premium

Site vitrine haut de gamme construit avec Next.js 16 + Tailwind + Framer Motion.
**Langue principale : l’arabe** (`dir="rtl"`, servi dès le HTML initial) —
l’anglais dispose de vraies URL indexables (`?lang=en`) annoncées en
`hreflang`, avec un sélecteur de langue dans la barre supérieure. La langue
par défaut des URL propres se règle dans `/admin → Réglages`.
**Portée mondiale** : Tripoli / Libye est le *marché par défaut*, pas une
constante — ville, pays, fuseau, devise et libellés se règlent dans
`/admin → Réglages → Marché & Devises`, sans toucher au code.

## Installation
```bash
npm install
npm run dev # http://localhost:3000
```

## Configuration unique
Editez `src/lib/config.ts`:
- `siteConfig.pricing.plans` : prix du modèle, frais de personnalisation, noms, options
- `theme.accent` : couleur d'accent (#C6A664 doré par défaut)
- `whatsapp` : numéro sans "+"
- `social` : liens Instagram/Facebook
- `email`, `phone`, `address`
- `siteConfig.market` : **marché de référence** (ville, pays, fuseau horaire,
  locale, devise locale, indicatif, coordonnées GPS, rayon de service local) —
  c'est la source unique de la géographie du site (SEO, données structurées,
  horodatage des abonnements, lien Google Maps, libellés). Modifiable depuis
  `/admin → Réglages → Marché & Devises`.
- `siteConfig.currency` : **devises d'affichage** — devise de facturation
  (`base`, toujours USD en pratique), taux de conversion (`rates`, 1 USD = X)
  et devises proposées dans le sélecteur (`enabled`).

> Les prix sont **stockés en USD** (c'est la devise encaissée par NOWPayments).
> L'affichage est converti dans la devise choisie par le visiteur — le taux
> est une donnée pilotable, pas une formule cachée dans le code.

## Portée mondiale (marché & devises)
- **Marché** (`src/lib/market.ts`) — profils prêts à l'emploi : Tripoli
  (défaut), Dubaï, Riyad, Le Caire, Casablanca, Tunis, « Worldwide ».
  Changer de marché met à jour les métadonnées, le JSON-LD
  (`address`, `geo`, `areaServed`, `serviceArea`, `inLanguage`, `slogan`), les
  titres de pages (via les jetons `{city}`, `{country}`, `{cityEn}`,
  `{countryEn}`), le fuseau des échéances d'abonnement, le lien Maps et les
  libellés de la barre de navigation et du pied de page.
- **Positionnement international** (`market.globalReach`) — à garder actif :
  zone desservie « Worldwide », formulation internationale, devise de
  facturation en dollars.
- **Devises** (`src/lib/currency.ts`) — USD, EUR, SAR, AED, EGP, LYD.
  Sélecteur en barre supérieure (et dans le menu mobile), mémorisé sur
  l'appareil (`nukhba-currency`). Un taux absent, nul ou négatif retombe
  sur 1 : le site n'affiche jamais un prix converti faux.
- Les montants sont affichés par le composant unique `<Price usd={…} />`
  (`src/components/price.tsx`), utilisable depuis un composant serveur comme
  client. Le checkout affiche explicitement le montant **facturé en USD**.

## Domaine & portabilité
- **Source de vérité** : `src/lib/site-identity.ts` — `DEFAULT_SITE_DOMAIN` et
  `DEFAULT_SITE_ORIGIN`. C'est le seul endroit du code où le domaine est écrit ;
  `npm run test:seo` échoue s'il est re-fossilisé ailleurs.
- **Modification depuis l'admin** : `/admin` → Réglages → « Domaine affiché » et
  « URL canonique ». Ils alimentent le sitemap, les métadonnées, les canoniques,
  le JSON-LD, les URL de crédit du badge (`/badge`) et le domaine d'envoi.
- **Précédence de résolution** : configuration admin modifiée → variables
  d'environnement (`SITE_URL`, `NEXT_PUBLIC_SITE_URL`) → valeur par défaut.
- **Code de vérification Search Console** : `googleSiteVerification()` n'émet le
  code intégré que si le domaine est encore celui du code. Sur un autre domaine,
  il faut renseigner `GOOGLE_SITE_VERIFICATION` (le méta-tag est volontairement
  omis plutôt que d'émettre un code invalide).
- **Migration de domaine** : [`docs/migration-domaine.md`](docs/migration-domaine.md)
  — runbook complet (DNS, 301, Search Console, NOWPayments, badge des sites
  clients, rollback). Pendant une transition, `npm run badge:audit -- --accept=<ancien-domaine>`
  évite de signaler les pieds de page clients qui pointent encore vers l'ancien lien.

## Catalogue digital — codes logiciels & cartes cadeaux
Socle prêt pour une boutique de codes (Steam, PlayStation, Xbox, Roblox,
Google Play, Amazon, Spotify…) :
- **Domaine** `src/lib/digital-types.ts` — natures (`software_key`,
  `gift_card`, `game_topup`, `subscription_code`), statuts, **régions**
  (`global`, `US`, `EU`, `SA`…), montants.
- **Base** — tables `digital_products` et `digital_denominations`, créées
  automatiquement au premier accès (comme le reste du schéma).
- **Vitrine** — `/codes` (catalogue filtrable) et `/codes/[slug]` (fiche).
  Organisation « boutique » : barre de filtres collante, rail de facettes
  (à gauche en anglais, à droite en arabe) et grille de 4 cartes par ligne,
  chaque carte portant la **jaquette du jeu** (`src/lib/game-covers.ts`).
  Guide : **`docs/vitrine-codes.md`**.
- **API publique** — `GET /api/digital/products` et
  `GET /api/digital/products/[slug]` (lecture seule, prices en USD).
- **Admin** — `/admin/digital` : édition des fiches et des montants.
- **Vente à la commande (Reloadly)** — une fiche `Disponible` est vendable :
  le client choisit un montant, paie en crypto, et le code est **acheté chez
  Reloadly après confirmation du paiement** puis livré par e-mail. Aucun stock
  n'est acheté d'avance, aucun achat n'a lieu avant l'encaissement.
  - `POST /api/digital/checkout` → commande + facture NOWPayments ;
  - IPN → achat Reloadly + codes chiffrés + e-mail client ;
  - suivi client `/codes/commande` (référence + jeton) ;
  - admin `/admin/digital/orders` : solde marchand, relances, saisie manuelle
    des codes, renvoi de l'e-mail ;
  - **cartes téléphoniques Libyana / Al Madar** : fenêtre de paiement dédiée,
    code chiffré et unique, revue admin obligatoire puis livraison manuelle ;
    voir **`docs/paiement-cartes-telephoniques.md`** ;
  - **chiffrement des codes** : clé dédiée `DIGITAL_CODES_SECRET` (distincte de
    `SESSION_SECRET`, sinon renouveler la session rend les codes illisibles) et
    rotation sans coupure `npm run codes:rotate` ; procédure complète :
    **`docs/chiffrement-codes.md`** ;
  - identifiants serveur `RELOADLY_CLIENT_ID` / `RELOADLY_CLIENT_SECRET`
    (sandbox par défaut), plafond `RELOADLY_MAX_ORDER_USD`.
  Guide complet : **`docs/reloadly.md`**. Les fiches `Bientôt disponible`
  restent en liste d'attente WhatsApp.

## Langue : l’arabe est la langue principale
- `siteConfig.appearance.defaultLocale = "ar"` (`src/lib/config.ts`) : le HTML
  est rendu en arabe, `<html lang="ar" dir="rtl">`, dès la première requête.
- `src/lib/locale.ts` — module partagé serveur/client : langues disponibles
  (`ar`, `en`), URL localisées (`?lang=en`), clé de mémorisation `nukhba-locale-choice`, et
  `localeBootScript()` qui applique le choix du visiteur **avant le premier
  rendu** (aucun flash de sens de lecture).
- `src/components/locale-switcher.tsx` — sélecteur de langue (barre
  supérieure + menu mobile). L’arabe y est marqué « langue principale ».
- L’anglais reste intégralement servi (traductions `src/lib/i18n.tsx`) sur
  `?lang=en`, rendu côté serveur avec `<html lang="en" dir="ltr">`. Le
  sélecteur navigue vers la vraie URL ; la langue de l'URL prime sur la
  mémorisation locale. Changer la langue par défaut depuis `/admin` déplace
  la langue servie sur les chemins propres (l'autre langue porte `?lang=…`).
- Le manifest PWA (`src/app/manifest.ts`) reprend la langue principale
  (`lang` / `dir`) : une application installée s’ouvre en RTL.

## Thèmes du site (6 thèmes classés, clair + sombre)
`src/lib/themes.ts` contient le catalogue. Le sélecteur propose **6 thèmes**,
choisis parmi les palettes les plus appréciées du métier (agences, studios,
e-commerce premium) et classés par fréquence de demande (`rank`) :

| Rang | Thème | ID | Secteurs où il est le plus demandé |
|---|---|---|---|
| 1 ★ | نخبة الذهبي — Nokhba Gold | `nukhba` | agences, marques de luxe, hôtellerie haut de gamme |
| 2 | أزرق ملكي — Royal Blue | `royal` | finance, SaaS, corporate |
| 3 | فحمي مينيمال — Graphite | `graphite` | studios, portfolios, design |
| 4 | زمردي أخضر — Emerald | `emerald` | santé, durabilité, e-commerce |
| 5 | بنفسجي نبيل — Violet | `violet` | tech, IA, marques créatives |
| 6 | تركوازي بحري — Ocean Teal | `teal` | produits numériques, voyage, cliniques |

Chaque thème définit **sa palette claire ET sa palette sombre** : le mode
clair/sombre reste un réglage totalement indépendant (un bouton dédié ☀/☾ dans
la barre supérieure), donc chaque thème se voit dans les deux modes.

- Les palettes sont converties en CSS (`html[data-theme="x"]` / `html.dark[data-theme="x"]`) et injectées dans le `<head>` par `src/app/layout.tsx` (`themeCss()`).
- Un script inline (`themeBootScript()`) applique thème + mode **avant le premier rendu** : aucun clignotement de couleurs.
- Sélection : bouton palette dans la barre supérieure (dès `lg`, replié dans le menu mobile), et sélecteur complet `ThemeGallery` dans la section « ثيمات جاهزة » de la page d’accueil.
- Le choix est mémorisé dans `localStorage` (`nukhba-palette-choice` et `nukhba-mode-choice`) ; seuls les clics du visiteur y sont écrits, jamais le défaut admin.
- Les anciens thèmes `burgundy` et `copper` quittent le sélecteur : leurs identifiants restent mappés vers le thème signature (`RETIRED_THEMES`), donc un choix mémorisé avant la mise à jour reste valide.
- `src/app/globals.css` conserve `:root` / `.dark` comme repli (thème par défaut) si le JavaScript est désactivé.

## Contenu modifiable
`src/lib/content.ts` : démos, secteurs, pourquoi nous, étapes, témoignages, FAQ
`src/lib/i18n.tsx` : traductions AR (langue principale) / EN

## Images
Remplacez les URLs Unsplash par vos images dans `content.ts` et sections. Placez mockups dans `public/images/` et référencez `/images/...`.

## Déploiement
- **Railway** (production réelle de `nokhba.net.ly`) : chaque push fusionné sur
  `main` déclenche un build Docker (`railway.toml`, image autonome
  `node server.js`) puis un déploiement automatique. Le domaine est attaché au
  service Railway — il se règle aussi depuis `/admin` → Réglages
  (« Domaine affiché », « URL canonique ») ; runbook :
  [`docs/migration-domaine.md`](docs/migration-domaine.md) et
  [`docs/hebergement-production.md`](docs/hebergement-production.md).
- **VPS / Docker** : `docker compose up -d --build` (Nginx/Caddy + `Caddyfile`)
  ou `npm run build` + `npm start` derrière Nginx + PM2.
- **Vercel n'est plus utilisé** : ni hébergement, ni déploiement, ni cron, ni
  mesure. Aucun workflow GitHub ne le mentionne ; `config/crons.json` est le
  plan des tâches automatiques.

## Mise en service — sortir du mode « dégradé »

Sans base de données ni clé NOWPayments, le site reste **consultable** mais
l'administration affiche « Base de données inaccessible » et la réservation à
1 $ répond `gateway_not_configured`. C'est le comportement attendu : rien
n'est cassé, les fonctionnalités attendent simplement leur configuration.

Un diagnostic automatique vérifie les quatre briques ci-dessous :

```bash
npm run doctor
```

Il lit `.env.local` puis `.env` (les variables déjà exportées dans le shell
restent prioritaires), ne révèle jamais un secret et se termine par un code
de sortie non nul s'il reste un point bloquant.

### Étape 1 — Base PostgreSQL (obligatoire)

1. Créez une base : **Neon** (offre gratuite, cas de la production),
   **Supabase** ou un PostgreSQL auto-hébergé.
2. Copiez la chaîne de connexion (`postgresql://user:pass@host/db?sslmode=require`).
3. Renseignez-la :
   - en local : `cp .env.example .env.local` puis `DATABASE_URL=…` ;
   - sur Railway : panneau **Variables** du service (production).
4. C'est tout : les tables `leads`, `settings` et `orders` (avec `kind` et
   `demo_slug`) sont créées **automatiquement** au premier chargement —
   aucun `drizzle-kit push` nécessaire.

Une fois connectée, l'édition admin (catégories, prix, réservation) est
persistée et `/admin/orders` affiche les commandes et réservations.

### Étape 2 — Accès admin

```bash
ADMIN_PASSWORD=votre-mot-de-passe-long   # obligatoire, /admin/login reste fermé sans lui
SESSION_SECRET=$(openssl rand -hex 32)   # recommandé (sinon signé avec ADMIN_PASSWORD)
```

### Étape 3 — Acompte de 1 $ via NOWPayments

1. Créez un compte sur **nowpayments.io**, confirmez l'e-mail.
2. **Settings → API keys** : générez une clé → `NOWPAYMENTS_API_KEY`.
3. **Settings → Crypto accounts** : ajoutez au moins une adresse de réception
   (BTC, USDT-TRC20…), sinon aucun paiement ne peut être crédité.
4. **Settings → IPN** : ajoutez
   `https://votre-domaine/api/payments/ipn` et copiez le secret →
   `NOWPAYMENTS_IPN_SECRET`.
5. `SITE_URL=https://votre-domaine` — sert aux retours succès/annulation et à
   l'IPN.
6. Pour tester sans argent réel : compte **sandbox** (`account-sandbox.nowpayments.io`)
   + `NOWPAYMENTS_SANDBOX=true`. Les deux environnements sont séparés : une
   clé sandbox avec `NOWPAYMENTS_SANDBOX` vide donne `403 · INVALID_API_KEY`.

### Étape 4 — Vérifier, puis déployer

```bash
npm run doctor                 # tout doit être ✓ (les ! sont facultatifs)
# Diagnostic complet : `ok:true` + `nowpayments.apiKeyValid:true`.
# Sans CRON_SECRET, la route ne renvoie qu'une sonde minimale (ok + base).
curl -s -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/health
```

Sur Railway, une variable modifiée **redémarre le service** (les variables
`NEXT_PUBLIC_*`, elles, sont figées au build : relancez un déploiement).

Test de bout en bout de la réservation : ouvrez une fiche de démo →
« Réservez votre place — 1 $ » → renseignez un e-mail → la facture NOWPayments
doit s'ouvrir → après paiement, l'IPN passe la commande `RSV-…` en
`confirmed` et elle apparaît dans **Admin → Paiements & réservations**
(filtre « Réservations prioritaires »).

### Étape 5 — E-mails (facultatif)

Sans `RESEND_API_KEY` ni `SMTP_HOST`, les demandes et réservations restent
enregistrées en base mais aucune confirmation n'est envoyée. Voir la section
« Variables d'environnement (e-mails) ».

## Formulaire
La demande est enregistrée en base (table `leads`, visible dans `/admin`), transmise au webhook optionnel, et déclenche **deux e-mails** :

- **notification à l'agence** — tous les champs de la demande, un lien WhatsApp pré-rempli et l'accès direct à la demande dans l'administration (répondre à l'e-mail écrit au client) ;
- **accusé de réception client** — en arabe ou en anglais selon la langue du formulaire, avec le récapitulatif de la demande et les prochaines étapes.

Aucun fournisseur d'e-mail n'est obligatoire : sans configuration, le formulaire fonctionne exactement comme avant (la demande reste enregistrée et consultable dans `/admin`), et l'absence d'e-mail est signalée dans les journaux du serveur.

### Variables d'environnement (e-mails)
| Variable | Effet |
| --- | --- |
| `RESEND_API_KEY` | Envoi via l'API Resend (appel REST, aucune dépendance supplémentaire) |
| `EMAIL_FROM` | Expéditeur — par défaut `Nokhba <no-reply@<domaine canonique>>` (domaine à vérifier chez Resend) |
| `EMAIL_DOMAIN` | Domaine de l'expéditeur — vide = domaine canonique du site |
| `SMTP_HOST` | Serveur SMTP — utilisé à la place de Resend si défini |
| `SMTP_PORT` | Port SMTP — `587` par défaut |
| `SMTP_USER` / `SMTP_PASS` | Authentification SMTP |
| `SMTP_SECURE` | `true` pour une connexion SSL directe (port 465) |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `false` pour accepter un certificat auto-signé |
| `LEAD_NOTIFICATION_EMAIL` | Adresse qui reçoit les notifications — par défaut l'e-mail du site |

- Webhook: POST vers `https://formspree.io` ou Make/Zapier via `WEBHOOK_URL`
- UTM conservé via `window.location.search`

## Paiements crypto (NOWPayments)

Le site intègre NOWPayments : bouton « ادفع بالعملات الرقمية / Pay with crypto »
sur les cartes tarifaires, prix affichés en د.ل **et en USD**, paiement sur la
page hébergée NOWPayments, confirmation automatique par IPN (webhook) et suivi
dans `/admin/orders`.

### Paiement en totalité ou en tranches

Le dialogue de paiement propose trois modes, reflétés dans le prix affiché :

| Mode | Facturation |
| --- | --- |
| **Paiement total** | 100 % du prix USD en une fois |
| **2 tranches** | 50 % / 50 % (arrondi au centime, la dernière tranche absorbe le reste) |
| **3 tranches** | 33,3 % / 33,3 % / 33,4 % |

- La **première tranche est facturée immédiatement** ; les suivantes sont
  créées à l'avance en base (une commande par tranche, référence
  `NKH-XXXX-T2`, `NKH-XXXX-T3`) et restent à régler depuis la page de suivi
  `/pay/success?ref=NKH-XXXX`.
- Chaque tranche est un paiement NOWPayments distinct : l'IPN confirme chaque
  versement indépendamment, et l'e-mail « paiement confirmé » précise la
  tranche concernée.
- Le montant est toujours recalculé côté serveur à partir de `priceUsd` :
  le navigateur ne peut pas modifier le prix ni la répartition.
- L'admin `/admin/orders` affiche le badge « Tranche 2/3 » et le groupe de
  paiement associé.

### 1) Côté NOWPayments (une fois, dans votre tableau de bord)

1. Confirmez votre e-mail d'inscription.
2. **Settings → API keys** : créez une clé API (gardez-la secrète).
3. **Settings → Payouts / Crypto accounts** : ajoutez les adresses de
   réception (BTC, USDT-TRC20, ETH…) — sans wallet, aucun paiement ne peut
   être crédité.
4. **Settings → IPN** : ajoutez l'URL d'IPN du site (`https://<domaine>/api/payments/ipn`)
   (l'URL est aussi envoyée à chaque paiement, ce double la fiabilité).
5. Si votre compte est en mode test, activez le sandbox (voir `NOWPAYMENTS_SANDBOX`).

### 2) Côté site (variables d'environnement)

| Variable | Effet |
| --- | --- |
| `NOWPAYMENTS_API_KEY` | **Requise** — clé API du marchand |
| `NOWPAYMENTS_IPN_SECRET` | Secret IPN — par défaut = clé API |
| `NOWPAYMENTS_EMAIL` / `NOWPAYMENTS_PASSWORD` | Optionnel — permet d'interroger le statut en direct (sinon : IPN seul) |
| `NOWPAYMENTS_SANDBOX` | `true` pour tester sur api-sandbox.nowpayments.io — environnements séparés et non interchangeables : clé sandbox ⇔ `true`, clé de production ⇔ vide/`false` (sinon `403 · INVALID_API_KEY`) |
| `NOWPAYMENTS_CURRENCY` | Devise de facturation — `usd` par défaut (devise unique du site, payée 1:1 en USDT) |
| `SITE_URL` | URL publique pour les retours succès/annulation et l'IPN (variable serveur, non exposée au navigateur) |

### Notes

- Le site crée une **facture NOWPayments** (API `/invoice`) : c'est elle qui
  fournit la page de paiement hébergée (`invoice_url`) avec les retours
  `success_url` / `cancel_url`, et le client y choisit sa cryptomonnaie.
  Le `payment_id` est enregistré sur la commande dès le premier IPN, qui
  retrouve la commande par son `order_id` (référence `NKH-…`).
- Si le dialogue affiche « échec de création du paiement » à la validation :
  ouvrez `/api/health` **avec le secret** (`?key=$CRON_SECRET`) — sans lui la
  route ne renvoie que la sonde minimale. `nowpayments.apiKeyValid` teste la clé en réel
  (`GET /currencies`, sans créer de facture). `apiKeyValid:false` +
  `apiKeyError` donne le refus exact : vérifiez que la clé vient de
  Settings → API keys (et non du secret IPN) et qu'elle correspond à
  l'environnement visé (production ⇔ `NOWPAYMENTS_SANDBOX` vide/`false`,
  sandbox ⇔ `true`). `reachable:true` seul ne prouve rien : `GET /status`
  est public et ne contrôle pas la clé.
- Le tarif est ventilé en deux éléments : `priceUsd` = prix du modèle,
  `customizationUsd` = frais additionnels de personnalisation. Les cartes
  `/pricing` et `/demos` affichent les deux lignes et l'addition exacte
  (USD uniquement, payé 1:1 en USDT). Dans Admin → Configuration → Tarifs,
  renseignez le frais pour chaque formule ; champ vide = « devis requis » et
  le paiement final en ligne reste désactivé tant que le visiteur n'a pas
  approuvé un montant écrit. Aucun supplément n'est caché au checkout.
- Pour un site précis, `priceUsd` dans Admin → Contenu → Démos reste une
  surcharge/variation du prix du modèle (la personnalisation additionnelle
  vient ensuite du tarif de sa formule). L'API recalcule modèle + personnalisation
  côté serveur et crée la facture sur ce total approuvé.
- **Seul l'IPN (ou le statut `finished`/`confirmed`) confirme un paiement** —
  la redirection `success_url` n'est qu'une indication visuelle.
- La clé API ne quitte jamais le serveur : création du paiement, IPN et
  consultation du statut sont tous des appels serveur-à-serveur.
- Commandes visibles dans `/admin/orders` (nav « Paiements & réservations »)
  avec filtres par statut/type et détails (adresse, montant crypto, IPN brut).

### Blocage automatique après paiements échoués

Un client qui enchaîne **5 tentatives de paiement consécutives sans aucun
succès** (facture expirée, transaction rejetée, crypto jamais envoyée) est
bloqué au checkout : toute nouvelle création de paiement (crypto, carte,
manuel, codes digitaux) est refusée avec un message invitant à **contacter le
support ou WhatsApp** (message pré-rempli vers `siteConfig.whatsapp`).

- Compteur **durable en base** (`payment_failure_blocks`), par e-mail
  normalisé et par IP (capturée à la création de la commande,
  `orders.checkout_ip` — même une rotation d'e-mails est rattrapée par
  l'IP). Le compteur repart à zéro après un succès tant que l'identité n'est
  pas déjà bloquée.
- **3 échecs consécutifs = blocage permanent** ; aucune expiration automatique.
  Un paiement réussi après coup ne lève pas le blocage.
- L'admin peut aussi bloquer immédiatement un e-mail ou une IP en cas de
  suspicion de fraude, avec un motif conservé dans l'historique.
- Réactivation exclusivement par l'admin : `/admin/blocages-paiement`
  (nav « Paiements bloqués »).
- Les pages de suivi affichent l'avertissement « X tentatives restantes »
  avant que le blocage ne s'applique.
- **Plafond de commandes impayées simultanées** : au-delà de
  `PENDING_CHECKOUT_LIMIT` (défaut 3) groupes de commandes `pending` créés
  dans les `PENDING_CHECKOUT_WINDOW_HOURS` (défaut 24 h) par le même
  e-mail ou la même IP, la caisse refuse avec « complétez un paiement en
  attente ». C'est le garde-fou direct contre le spam « commandes répétées
  sans payer » : il ne dépend pas de l'expiration des factures et se libère
  automatiquement dès qu'une commande impayée est réglée — aucun
  déblocage manuel requis. Un checkout en 3 tranches compte pour UNE
  commande (groupes, pas lignes).
- Un **virement manuel refusé** (preuve fausse, montant non reçu) compte
  comme un échec ; un virement accepté remet le compteur à zéro.

## Classification des sites & réservation prioritaire (1 $)

Chaque site du portfolio est rattaché à une **catégorie** issue des formules
tarifaires (`vitrine` = catégorie 1, `vitrine-plus` = 2, `boutique` = 3…) et
affiche son **prix** sur les cartes de la galerie, la fiche du site et la
visionneuse plein écran.

- **Ordre des formules = numéro de catégorie** : réorganisez les formules dans
  Admin → Configuration → Tarifs pour changer la numérotation. Les noms et les
  prix USD de chaque catégorie s'y modifient aussi.
- **Par site** : Admin → Contenu → onglet « Démos » → bloc
  « Classification & prix du site ». On y choisit la formule, le numéro de
  catégorie et, si besoin, un **prix USD propre au projet** (vide = prix de la
  catégorie). Le récapitulatif (ex. `Catégorie 3 · Boutique · $880`) est
  affiché en direct.
- Les champs sont stockés avec la démo (`planId`, `categoryTier`, `priceUsd`)
  et restent compatibles avec les anciennes sauvegardes : la classification
  par défaut du code est reprise si elle manque.

### Réservation à 1 $ (acompte prioritaire)

Une offre « Réservez votre place » apparaît sur chaque site (galerie, fiche,
visionneuse plein écran) et permet de payer un **acompte de 1 $** via
NOWPayments pour prendre une place en avance dans le planning.

- Montant et activation : Admin → Configuration →
  **Réservation prioritaire** (1 $ par défaut, payé 1 USDT).
- Le dialogue affiche la catégorie, le prix du projet et l'acompte, puis crée
  une commande `kind = reservation` (référence `RSV-…`) et une facture
  NOWPayments de 1 $.
- Confirmation par le même webhook IPN ; l'e-mail envoyé à l'agence précise
  qu'il s'agit d'une réservation et indique le site concerné (`demo_slug`).
- Admin → **Paiements crypto** : badge « Réservation », filtre
  « Réservations prioritaires », référence du site dans le détail.
- Si la passerelle n'est pas configurée, le dialogue propose un repli
  WhatsApp pré-rempli pour ne pas perdre la demande.
- Colonnes ajoutées automatiquement à la table `orders` : `kind`
  (`plan` | `reservation`) et `demo_slug`.

## SEO et référencement IA

**Référence actuelle — 1er novembre 2026 :**
- [Audit complet SEO / GEO, constats publics et limites des mesures](docs/audit-seo-geo-2026-11-01.md)
- [Configuration du sitemap dans Google Search Console, pas à pas](docs/guide-gsc-sitemap-2026-11-01.md)

Le sitemap existe déjà à `/sitemap.xml`. Un score interne ou des tests verts ne
prouvent ni l’indexation, ni le classement, ni l’éligibilité aux résultats
enrichis, ni des citations IA. Un schéma JSON-LD valide est un pré-requis
technique, pas une garantie d’affichage. Les anciens rapports ci-dessous
restent des historiques d’implémentation.

- Métadonnées complètes par page (title, description, canonical, Open Graph
  ar_LY + alternate en_US, Twitter Card) générées via `src/lib/seo.ts`
- Données structurées JSON-LD servies dans le HTML initial : Organization,
  WebSite, ProfessionalService (SEO local, horaires, sans avis auto-attribués), FAQPage
  (7 Q/R), OfferCatalog (prix USD), BreadcrumbList, CollectionPage,
  CreativeWork pour chaque réalisation
- Aperçus des réalisations servis depuis `public/previews` (WebP desktop et
  mobile capturés par Playwright), déclarés dans le sitemap d'images et le
  JSON-LD ; API publique `GET /api/public/demos` pour les outils de capture
- `robots.ts` : accès public ouvert, `/api`, `/admin`, `/pay` fermés,
  crawlers IA explicitement autorisés (GPTBot, ClaudeBot, PerplexityBot,
  Google-Extended, CCBot…) ; `sitemap.ts` avec images des réalisations
- **Blog / guides** `/blog` et `/blog/[slug]` : 5 guides bilingues AR/EN
  (coût d'un site en Libye, choix d'une agence, lancement d'un e-commerce,
  visibilité ChatGPT/Google AI, site de clinique). Chaque article : réponse
  directe `#article-answer` (`speakable`), faits chiffrés, sections ancrées
  avec sommaire sticky, FAQ `FAQPage`, tableau tarifaire lu en direct depuis
  l'admin, schéma `BlogPosting` (dates + `wordCount`), carte OG dédiée et
  maillage vers services, secteurs et réalisations
- **Badge de crédit client** `/badge` : page officielle avec extraits
  copiables (HTML, React/Next.js) et visuels SVG auto-hébergés
  (`public/badge/nukhba-badge{,-light}.svg`). Crédit volontaire, sans imposer
  de lien dofollow ni d’ancre optimisée ; qualifier les liens commerciaux
  selon leur contexte. Le paramètre `utm_source=client_footer` permet le suivi.
  `npm run badge:audit` observe les liens (dofollow / nofollow / manquant /
  hors ligne) et alimente `public/badge/clients.json` ; workflow hebdomadaire.
  Les extraits existants restent à revoir selon les recommandations de
  [l’audit actualisé](docs/audit-seo-geo-2026-11-01.md#10-autorité-liens-et-confiance).
  Procédure technique historique : `docs/badge-netlinking.md`.
- `/llms.txt` et `/llms-full.txt` **dynamiques** (`src/lib/llms-txt.ts`) :
  résumé et base de connaissances bilingue régénérés par requête depuis la
  base admin, avec `ETag` pour la revalidation des crawlers IA
- **Pages services** `/services` et `/services/[service]` : une URL indexable
  par service à la carte (6 par défaut), avec réponse directe « answer-first »,
  FAQ bilingue, schéma `Service` + `Offer`, image Open Graph générée et
  maillage interne vers les secteurs et réalisations
- **Pages comparatives** `/compare` et `/compare/[slug]` : l'« annonce » du
  site, programmée. Un hub + une page par alternative comparée (Google Ads,
  Facebook Ads, Wix, freelancer, abonnement SEO), chacune avec l'affiche en
  deux colonnes (rouge ✗ / vert ✓), un tableau comparatif ligne par ligne, la
  réponse directe `#compare-answer`, un bloc « متى تختار أي خيار » honnête,
  les schémas `Service` + `Offer` / `ItemList` / `FAQPage`, une carte Open
  Graph 1200×630 générée à la volée au format de l'affiche, et les entrées
  sitemap + `llms.txt`. **Tout est dérivé d'un seul fichier** :
  `src/lib/comparisons.ts` — y ajouter une comparaison publie une page
  entière sans rien câbler. Garde-fous : `scripts/comparison-pages.test.mjs`
  (inclus dans `npm run test:seo`) et `scripts/seo-check.mjs`.
  L'affichage est bilingue et suit la langue du site (bouton AR/EN de la
  barre supérieure) ; un bandeau « comparaisons » ouvre aussi la page
  `/services` (Open services) — elle-même devenue bilingue, comme le
  reste des sections dynamiques du site.
  Procédure : [`docs/comparisons.md`](docs/comparisons.md).
- `manifest.ts` (PWA), `not-found.tsx` (404 noindex), pages de paiement noindex
- Chaque page publique a deux URL réelles : le chemin propre pour la langue
  par défaut (arabe par défaut) et `?lang=en` pour l'anglais. Canoniques
  auto-référentes, `hreflang` AR/EN/x-default réciproques et sitemap doublé.
  Les anciens `/ar` et `/en` restent redirigés ; les pages privées (admin,
  paiement, suivi) sont bilingues mais `noindex` et hors cluster hreflang.
- Vérification Google : fichier `public/googleaf….html` actif, ou meta-tag via
  la variable `GOOGLE_SITE_VERIFICATION`
- Détail complet de l'audit : `docs/seo-audit.md` et
  [`docs/audit-seo-2026-10-28.md`](docs/audit-seo-2026-10-28.md)
- **Après un déploiement SEO** : plan d'action pas à pas (Search Console,
  Bing/IndexNow, Google Business Profile, boîte `contact@`, backlinks,
  routine de mesure) dans [`docs/apres-deploiement.md`](docs/apres-deploiement.md)
- Respect de `prefers-reduced-motion` via Framer Motion

### Automatisation SEO

- **Garde-fou local/CI** : `npm run seo:check` (`scripts/seo-check.mjs`) parcourt
  toutes les URLs du sitemap et vérifie title, description, canonical, h1 unique,
  JSON-LD parseable, absence de noindex accidentel et images sans `alt`. Code 1
  si erreur bloquante.
- **GitHub Actions** (`.github/workflows/seo.yml`) : à chaque PR/push, build →
  serveur → `seo:check` → Lighthouse (seuil SEO ≥ 90, bonnes pratiques ≥ 90,
  config `lighthouserc.json`).
- **OG images dynamiques** : `src/app/(site)/demos/[slug]/opengraph-image.tsx`
  génère une image de partage 1200×630 brandée par réalisation avec `next/og`
  (police Cairo TTF vendue dans `src/lib/fonts`, helper `src/lib/og-image.tsx`).
  Même principe pour chaque page service (`/services/[service]`) et chaque
  secteur (`/sectors/[sector]`, avec le nombre de réalisations du secteur).
  Les pages comparatives (`/compare/[slug]`) produisent la même chose sous
  forme d'affiche : deux colonnes rouge ✗ / vert ✓ générées depuis les
  données (`buildComparisonOgImage`).
- **IndexNow** : chaque sauvegarde admin (`src/app/admin/actions.ts`) notifie
  Bing/Yandex via `src/lib/indexnow.ts` (ping uniquement en production, tolérant
  aux pannes). Clé publique dans `public/<clé>.txt`, surcharge possible via
  `INDEXNOW_KEY`.
- **Google Search Console** : `src/lib/google-indexing.ts` soumet le sitemap à
  l'API officielle `sitemaps.submit` (le ping historique `google.com/ping` a été
  supprimé par Google). JWT RS256 signé avec `node:crypto`, sans dépendance.
  Activation : `GOOGLE_INDEXING_CLIENT_EMAIL` + `GOOGLE_INDEXING_PRIVATE_KEY`
  (+ éventuellement `GOOGLE_INDEXING_SITE_URL`, `sc-domain:` supporté). Sans
  configuration, l'appel est ignoré proprement — aucune sauvegarde admin
  n'échoue. `npm run doctor` affiche l'état de la configuration.
- **Pages services** : `/services` (hub) et `/services/{restyle, add-section,
  slides, branding, landing, fix-optimize}` — chaque page porte un `h1`, un
  résumé `speakable` (`#service-answer`), une FAQ `FAQPage`, un schéma `Service`
  + `Offer` synchronisé avec les tarifs admin, et une carte OG 1200×630.
- **Blog** : le contenu éditorial vit dans `src/lib/blog-articles.ts`
  (modèle dans `src/lib/blog.ts`) — ajouter un article suffit à le publier :
  page, sitemap, `/llms.txt`, `/llms-full.txt`, IndexNow, image OG et tests
  se mettent à jour automatiquement.
- **Captures d'aperçu** : `npm run previews:capture`
  (`scripts/capture-previews.mjs`) vérifie que chaque démo répond en HTTP 200,
  capture son rendu réel en ordinateur (1440×900 → 960×600) et téléphone
  (390×693), convertit en WebP q78 et met à jour
  `public/previews/manifest.json` — source unique du carrousel, du sitemap
  d'images et du JSON-LD `CreativeWork` (`image`, `screenshot`,
  `thumbnailUrl`), avec `?v=<empreinte>` pour invalider le cache sans renommer
  les fichiers. Une démo hors ligne conserve sa dernière capture (entrée
  `down`) au lieu de casser la page. Exécution hebdomadaire via
  `.github/workflows/demo-previews.yml` (lundi 07:00 UTC, et à chaque
  changement du pipeline ou des démos sur `main`), pull request
  automatique si des visuels changent, issue `demo-preview` si un site client
  ne répond plus. `--dry-run`, `--force`, `--only=`, `--base=`, `--prune`,
  `--concurrency=`, `--max-age-days=` (codes de sortie 0/1/3/4 documentés dans
  `docs/preview-performance.md`).
- **GEO Tracker** : `npm run seo:geo` (`scripts/geo-citations.mjs`) interroge
  ChatGPT Search et Perplexity sur 10 requêtes commerciales AR/EN et mesure le
  taux de citation de la marque. Exécution hebdomadaire via
  `.github/workflows/geo-tracker.yml` (lundi 08:00 UTC), rapport JSON en
  artefact, e-mail optionnel via Resend. Sans clé API, rapport `skipped` sans
  échec du workflow.
- **Badge client** : `npm run badge:audit` (`scripts/badge-audit.mjs`) lit les
  démos (`--base=$SITE_URL` en CI), cherche le lien de crédit dans
  le HTML de chaque site client (racine, puis `/ar` et `/en`), distingue
  dofollow / nofollow / manquant / hors ligne, et n'écrit
  `public/badge/clients.json` que lorsqu'un statut change. Exécution
  hebdomadaire via `.github/workflows/badge-audit.yml` (lundi 07:30 UTC, et à
  chaque changement de l'audit ou des démos sur `main`) : pull request
  `chore(badge)` quand un statut change, et issue `badge-client` ouverte puis
  fermée automatiquement selon l'état du parc. Aucune clé requise.
- Les fiches démos « live » exposent un h1 + une description `sr-only` dans le
  HTML initial (`standalone` de `FullscreenLiveViewer`) car le portail plein
  écran ne se monte qu'après hydratation.
- **Champs SEO éditables par projet** : dans /admin → Contenu → Démos, chaque
  réalisation propose `metaTitle` (≤ 60) et `metaDescription` (≤ 160) avec
  compteurs en direct. Un champ vide retombe automatiquement sur le titre et la
  description du projet (validation Zod, typage `Demo`, fallback dans
  `generateMetadata`).

## Avis clients & mentions légales

Deux pages publiques et deux blocs de réglages, pensés pour les plateformes
d'avis (Trustpilot, Scamadviser, Google) sans jamais publier de note non
sourcée : voir [`docs/avis-clients-trustpilot-scamadviser-2026-11-05.md`](docs/avis-clients-trustpilot-scamadviser-2026-11-05.md).

- **`/admin → Réglages → Avis & Mentions légales`** — les URL de profils
  (`trust.trustpilotUrl`, `trust.trustpilotReviewUrl` pour le formulaire
  d'avis direct, `trust.googleReviewUrl`, `trust.scamadviserUrl`),
  l'interrupteur `trust.reviewInvites`, et l'identité légale (`legal.*`).
  Le profil Trustpilot revendiqué est prérempli dans `src/lib/config.ts` ;
  tout le reste est **vide ou désactivé par défaut** : aucun e-mail ne demande
  d'avis et aucune information légale n'est inventée.
- **Validation** (`src/lib/trust.ts`) — seules les URL `https` sur les
  domaines réels des plateformes sont acceptées (`fr.trustpilot.com`,
  `g.page`, `www.scamadviser.com`…). Une faute de frappe ne peut donc pas
  envoyer un client chez un tiers.
- **Demande d'avis après livraison** (`src/lib/review-emails.ts`) — bloc
  bilingue AR/EN ajouté à l'e-mail des codes (`sendDigitalCodesEmail`) et au
  reçu de recette d'un site (`buildDeliveryAcceptedEmail`), conditionné à
  `reviewInvites` **et** à la présence d'un profil Trustpilot ou Google.
  Rédaction conforme : demande adressée à **tous** les clients livrés, sans
  consigne de note, sans contrepartie, avec l'adresse de support dans le même
  bloc.
- **`/avis`** — où lire et laisser un avis (profils réellement configurés),
  politique d'avis en cinq engagements, rappel de la procédure, témoignages
  publiés tels que reçus. Aucune moyenne, aucun compteur : la note affichée
  doit venir de la plateforme.
- **`/mentions-legales`** — identité de l'éditeur, registre de commerce,
  responsable de publication, hébergeur. Une information non renseignée est
  **omise**, jamais inventée (voir `legalRows()`).
- Les deux pages sont liées depuis le pied de page, `LegalLinks` et le
  sitemap ; `npm run test:seo` vérifie qu'aucun des nouveaux modules ne
  déclare `aggregateRating` / `ratingValue` / `reviewCount`.
- **Widget Trustpilot** : `TrustpilotBadge` (serveur) lit la note publique de la
  fiche (JSON-LD, cache 1 h, 4 s de délai max) et n'affiche le TrustBox qu'à
  partir du nombre d'avis configuré (`trust.widgetMinReviews`, 1 par défaut :
  jamais de « 0,0/5 » public). Présent sur l'accueil, `/codes` et `/avis`.
  Le profil Trustpilot et la fiche Scamadviser sont déclarés en `sameAs` du
  JSON-LD (cohérence d'entité entre plateformes).
- **Vérification de domaine Trustpilot** : renseigner `TRUSTPILOT_VERIFICATION`
  (Railway → Variables) et la balise
  `trustpilot-one-time-domain-verification-id` est émise sur toutes les pages
  (`trustpilotVerificationMeta()`), sans toucher au code. Utile quand l'e-mail
  du compte Business n'est pas sur le domaine — le runbook complet, avec les
  valeurs exactes à saisir et la description de profil prête à copier, est au
  §9 du document ci-dessus.

## A personnaliser avant mise en ligne
1. Prix réels dans config.ts
2. Numéro WhatsApp réel
3. Adresse/email/horaires
4. Images réelles (remplacer Unsplash)
5. Logos clients (bande de confiance)
6. Domaine officiel : `/admin` → Réglages (« Domaine affiché », « URL canonique ») ou `src/lib/site-identity.ts` (`DEFAULT_SITE_DOMAIN` / `DEFAULT_SITE_ORIGIN`) — c'est la source de vérité du domaine, utilisée par les métadonnées SEO, le sitemap, le badge et l'envoi d'e-mails.
7. GA/Plausible ID
8. Favicon/OG image dans public/
9. Textes légaux si besoin
10. Fournisseur d'e-mail (`RESEND_API_KEY` ou `SMTP_HOST`) pour les demandes de devis

## Performance
- next/image lazy, SSG, CSS variables, pas de gros JS
- Lighthouse 90+ visé — testez avec `npm run build && npx serve out`
- **Mesure** : aucun script de mesure hébergé par une plateforme de déploiement
  n'est monté dans `src/app/(site)/layout.tsx` (les paquets `@vercel/analytics`
  et `@vercel/speed-insights` ont été retirés du projet). Les Core Web Vitals
  réels se suivent côté observabilité Railway / Lighthouse CI
  (`lighthouserc.json`, `npm run lighthouse`) ; les événements de funnel
  restent émis par `trackEvent()` (`src/lib/analytics.ts`), prêts pour une
  mesure auto-hébergée si elle est branchée un jour.

## RTL parfait
- dir dynamique, icônes directionnelles, animations inversées via `dir` context

## Bot Telegram (alertes, suivi de commande, marketing)
- **Activation** : `TELEGRAM_BOT_TOKEN` (BotFather) + `TELEGRAM_ADMIN_CHAT_ID`
  (chat/groupe qui reçoit les alertes) → redéployer → `/admin/telegram` →
  **Installer le webhook**. Aucune autre configuration : le webhook est
  déclaré chez Telegram, le secret est généré et stocké en base.
- **Commandes (clients)** : `/start`, `/codes`, `/commande DGC-…`, `/offres`,
  `/stop`, `/langue` — bot trilingue **ar / fr / en**, statut de commande sans
  jamais divulguer de code livré, messages transférés à l'équipe.
- **Alertes (équipe)** : nouvelle demande de devis et paiement confirmé
  (projets web, abonnements, commandes digitales) arrivent sur Telegram avec
  un bouton vers `/admin/orders` ou `/admin/leads`. Envoi « au mieux » :
  jamais bloquant pour le site.
- **Marketing** : campagnes depuis `/admin/telegram` vers les seuls abonnés
  **opt-in** (double confirmation avant envoi), lien UTM automatique, journal
  des envois, blocages détectés et exclus.
- **Diagnostic** : `npm run telegram:check` (bot, chat id détecté, webhook)
  et `GET /api/telegram/webhook`. Le pied de page affiche « Telegram ↗ » dès
  que `TELEGRAM_BOT_USERNAME` est défini (variable serveur, jamais
  `NEXT_PUBLIC_`). Guide complet :
  [`docs/telegram-bot.md`](docs/telegram-bot.md). Tests : `npm run test:telegram`.

## Panneau d'administration
- **URL** : `/admin` (connexion) — interface en français, accès protégé par session signée (7 jours)
- **Variable obligatoire** : `ADMIN_PASSWORD` (panneau Variables du service Railway). Optionnel : `SESSION_SECRET` (sinon la session est signée avec ADMIN_PASSWORD)
- **Double authentification** (facultative) : ouvrez `/admin/securite`, scannez le QR code, puis ajoutez la clé affichée dans la variable `ADMIN_TOTP_SECRET`. Téléphone perdu : supprimez cette variable chez l'hébergeur pour revenir au mot de passe seul.
- **Modules** :
  - **Tableau de bord** — statistiques (total, nouveaux, en cours, traités), activité 14 jours, dernières demandes
  - **Demandes** — les formulaires du site sont enregistrés en base (table `leads`, créée automatiquement) : filtres, recherche, statuts, notes internes, contact WhatsApp/email, export CSV
  - **Livraisons & recette** — remise des clés d'un projet web : on crée un dossier (client, projet, montant, liens remis, éléments livrés, garantie), l'admin copie ou envoie le lien privé `/livraison/<ref>?t=<jeton>`, et le client valide la recette en ligne (horodaté + reçu par e-mail). Table `site_deliveries` créée automatiquement. Démarche complète : [`docs/livraison-site-apres-paiement-2026-11-04.md`](docs/livraison-site-apres-paiement-2026-11-04.md)
  - **Configuration** — apparence (thème, mode, langue), coordonnées, réseaux sociaux, chiffres, tarifs/catégories, **paiement flexible**, **services à la carte** et réservation prioritaire éditables, visibles immédiatement sur le site
  - **Marché & Devises** — profil de marché (ville, pays, fuseau, locale, devise locale, indicatif, GPS, rayon de service), positionnement international, et taux de conversion des devises d'affichage
  - **Codes & Cartes cadeaux** — catalogue digital : fiches (nature, plateforme, titres AR/EN, régions, statut) et montants (libellé, région, prix USD, disponibilité)
  - **Contenu & sections** — toutes les sections du site public : **accueil (Hero)**, **bandeau de services**, **Pourquoi nous**, **démos**, **processus**, **témoignages**, **FAQ**, ainsi que les **titres/sous-titres de chaque section**. Listes à réordonner, ajouter ou supprimer, avec bouton « Réinitialiser » par section
- Les réglages sont stockés dans la table `settings` ; par défaut le site utilise les valeurs de `src/lib/config.ts` et `src/lib/content.ts`
- Après chaque enregistrement, le site public est régénéré automatiquement (revalidation Next.js)
- **Optionnel** : `WEBHOOK_URL` — si définie, chaque demande du formulaire est aussi envoyée vers ce webhook (Formspree, Make, Zapier…)
- **Optionnel** : `RESEND_API_KEY` ou `SMTP_HOST` — si un fournisseur d'e-mail est défini, chaque nouvelle demande déclenche une notification à l'agence et un accusé de réception au client
