> **⚠️ DOCUMENT ARCHIVÉ — Vercel n'héberge plus ce site.**
>
> Nokhba est hébergé et déployé par **Railway** (`railway.toml`, déploiement
> automatique depuis `main`). Ce document est conservé pour l'historique et
> l'explication des choix, **pas comme procédure opératoire** : toute étape
> « dans le tableau de bord Vercel » est sans effet sur la production.
> La procédure à jour est `docs/hebergement-production.md` (hébergement,
> variables, domaine, crons) et les variables se posent dans le panneau
> « Variables » du service Railway.
>
> Les crons sont désormais décrits par `config/crons.json`.

# Variables « sensibles » illisibles sur Vercel — régénérer plutôt que récupérer

> **Situation** : le service Vercel est suspendu, et les variables marquées
> *Secret/Sensitive* sont **write-only** : écrites une fois, elles ne peuvent
> être ni affichées dans le tableau de bord ni récupérées par
> `vercel env pull` (qui laisse un placeholder). Le support Vercel ne peut pas
> les déchiffrer non plus — ce n'est pas un problème d'accès, c'est le
> modèle de sécurité de Vercel.
>
> **Bonne nouvelle** : pour presque toutes les variables, l'ancienne valeur
> n'a aucune importance. On en crée une **nouvelle chez le fournisseur**
> (NOWPayments, Neon, Resend…), on la pose sur le nouvel hébergeur, et le site
> repart. Le site étant déjà éteint, il n'y a rien à casser pendant la
> rotation : on change tout, puis on bascule le DNS.
>
> ⚠️ **Jamais un secret dans Git, un chat ou une issue.** Remplissez
> `.env.production` directement sur le serveur (ou dans les « Variables » de
> l'hébergeur). Si vous avez besoin d'aide, collez uniquement la sortie de
> `npm run doctor` : elle n'affiche que des statuts (présent/absent, codes
> HTTP, hôte de la base), jamais les valeurs.
>
> Contexte hébergement : `docs/hebergement-production.md`.

---

## 1. D'abord, 5 minutes de tentatives de récupération (pour les non-Secret)

Certaines variables sont de type *Config* (lisibles) ou ont une copie locale :

1. **Votre machine de développement** : un ancien `.env.local` (fichier
   ignoré par Git) contient souvent les valeurs poussées à l'époque,
   y compris d'anciennes variables devenues Secret depuis.
2. **En local, avec votre compte** :
   `npx vercel login` puis
   `npx vercel env pull .env.production.local --environment=production`.
   Le fichier se remplit pour les variables *Config* ; les *Secret* y
   apparaissent en placeholder — à remplacer (section 2). Comparez au
   minimum les **noms** avec `.env.example`.
3. **Gestionnaire de mots de passe** / notes d'équipe / ancien export.
4. **Un Owner de l'équipe Vercel** : un membre sans droits ne peut pas
   révéler les variables *Config* non plus ; un Owner le peut.

Ces tentatives servent surtout à **une seule variable vraiment épinglée**
(§3 : `DIGITAL_CODES_SECRET` et son compagnon `SESSION_SECRET` historique).
Tout le reste se régénère (§2).

## 2. Matrice de régénération (l'ancienne valeur Vercel n'est pas nécessaire)

| Variable(s) | Régénération chez le fournisseur | Remarque |
|---|---|---|
| `DATABASE_URL` (+ `DATABASE_POOLED_URL`) | **console.neon.tech** → projet de production → *Connection string* ; si le mot de passe est masqué : réinitialiser le mot de passe du rôle dans Neon, puis copier la nouvelle chaîne | La base Neon est indépendante de Vercel : les réglages du site (table `settings`), les demandes et les commandes y vivent toujours. **À récupérer en premier** : une fois branchée, `/admin` retrouve l'essentiel de la configuration du site, stockée en base et pas en variables. |
| `ADMIN_PASSWORD` | À choisir (long, aléatoire) — le mot de passe admin est lu **uniquement** depuis l'environnement (`src/lib/session-token.ts`), rien en base | Changez-le librement. |
| `CRON_SECRET` | `openssl rand -hex 32` | Poser la **même** valeur dans le secret GitHub `CRON_SECRET` (workflow `cron-externe.yml`) et, en phase 2, dans le pingeur externe de `/api/cron/digital-orders`. |
| `SESSION_SECRET` | `openssl rand -hex 32` | Invalide les sessions en cours (normal). ⚠️ Voir §3 avant de le changer si des codes reposent sur ce secret. |
| `NOWPAYMENTS_API_KEY` | **nowpayments.io** (compte production, pas sandbox) → *Settings → API keys* → créer une clé ; révoquer l'ancienne après bascule réussie | `npm run doctor` sonde réellement la clé (`GET /currencies`). |
| `NOWPAYMENTS_IPN_SECRET` | nowpayments.io → *Settings → IPN* → régénérer/copier le secret | L'URL IPN reste `https://nokhba.net.ly/api/payments/ipn` (même domaine). La valeur doit correspondre exactement côté site : testez avec un paiement réel de 1 $. |
| `RESEND_API_KEY` (ou `SMTP_*`) | **resend.com → API Keys → Create** ; le domaine `nokhba.net.ly` reste déjà vérifié (DNS inchangé) | Pour SMTP : réinitialiser le mot de passe chez le fournisseur mail. |
| `FAZERCARDS_API_KEY` | **reseller.fazercards.com → Profile → API key** : recopier la clé (`fc_…`) ou la régénérer selon le hub | Phase 2 boutique. `doctor` sonde `/balance` sans rien débiter. |
| `FAZERCARDS_WEBHOOK_SECRET` | **Ne pas créer** (état actuel documenté : sans webhook de statut déclaré dans le hub, elle n'a aucun effet) | Rien à récupérer. |
| `TELEGRAM_BOT_TOKEN` | **@BotFather → /revoke** → nouveau token | Révoquer tue immédiatement l'ancien token — le site est déjà éteint, aucun impact. Puis réinstaller le webhook depuis `/admin/telegram` après bascule. |
| `TELEGRAM_WEBHOOK_SECRET` | Libre à régénérer (`openssl rand -hex 32`) — **ou vide** : à défaut, le secret généré par le bouton d'installation est stocké en base (`settings`) et survit donc à la récupération de `DATABASE_URL` | Ne posez la variable que si vous voulez forcer votre valeur. |
| `OPENAI_API_KEY`, `CHAT_API_KEY`, `GEMINI_API_KEY`, `SENTRY_AUTH_TOKEN`… (`AI_GATEWAY_API_KEY`, `AI_GATEWAY_BASE_URL`, `AI_CHAT_MODEL` : **obsolètes**, la passerelle IA de la plateforme a été retirée du projet — aucune action requise si elle subsiste, elle n'est plus lue) | Consoles des fournisseurs (OpenAI, Vercel AI Gateway, Sentry…) → nouvelles clés | L'assistant IA est optionnel : ces variables peuvent rester vides en phase 1 « Services », le site fonctionne sans. |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | **sentry.io** → projet → *Client Keys* : le DSN y est affiché (identifiant public, pas un secret) | Recopier tel quel. |
| `GOOGLE_INDEXING_CLIENT_EMAIL` / `GOOGLE_INDEXING_PRIVATE_KEY` | **Google Cloud Console** → compte de service Search Console → *Créer une clé* (JSON) → coller l'e-mail et la clé PEM | Peut rester vide en phase 1 (ping Search Console différé). |
| `G2G_API_KEY`, `G2G_SECRET_KEY`, `G2G_USER_ID`, `G2G_WEBHOOK_SECRET_TOKEN` | Console vendeur G2G | Phase 2 (offres G2G) ; aligner le token webhook des deux côtés. |
| `PAYGATE_CALLBACK_SECRET` et réglages PayGate | Dashboard PayGate | Vérifiez le wallet de retrait affiché avant le premier vrai paiement. |
| `GOOGLE_SITE_VERIFICATION`, `TRUSTPILOT_VERIFICATION`, `INDEXNOW_KEY` | Rien à faire : `INDEXNOW_KEY` est déjà publique dans `public/` du dépôt ; le fichier `public/googleaf08e19c9e7d8550.html` est versionné ; les jetons méta se retrouvent dans leurs consoles | Ce ne sont pas les secrets bloquants. |

### Cas particulier : le projet Neon est repassé en forfait Free (Launch → Free)

Le downgrade **ne supprime pas les données** : même projet, même branche,
mêmes tables. Ce qui change, ce sont les quotas (docs Neon, plans/Free) :

- **100 CU-heures/mois** de calcul, **1 Go** de stockage par projet,
  **5 Go** de transfert sortant/mois ;
- le calcul se **suspend après 5 minutes d'inactivité** (fixe en Free) et se
  réveille à la première requête — un compute « suspendu » dans la console
  est normal, ce n'est pas une perte ;
- si le quota est épuisé, le calcul est suspendu **jusqu'à la période
  suivante** (les requêtes échouent, les données restent) ;
- l'historique de restauration instantanée passe à **6 heures** : ne comptez
  plus dessus comme sauvegarde.

C'est exactement l'incident du 29/10/2026 (`docs/incident-neon-quota-2026-10-29.md`) :
quota gratuit épuisé → base muette → site en mode dégradé. Pour vivre en
Free avec ce site :

1. **Vérifier que les données sont là** — console Neon → projet → *SQL
   Editor* (branche `main`) :

   ```sql
   select pg_size_pretty(pg_database_size(current_database())) as taille;
   select count(*) as leads from leads;
   select count(*) as commandes from orders;
   select count(*) as codes from digital_orders;
   select count(*) as reglages from settings;
   ```

   Des compteurs > 0 = données intactes. (Si la taille dépasse 1 Go, les
   écritures seront refusées en Free : voir la console *Billing/Usage*.)
2. **Plafonner la taille de calcul à 0,25 CU** (console → projet →
   *Settings → Compute*, autoscaling min/max ou taille fixe) : à 0,25 CU,
   les 100 CU-heures durent ~400 heures — c'est le réglage qui avait tenu
   pendant l'incident d'octobre. Sans plafond, le calcul peut monter
   jusqu'à 2 CU et brûler le quota près de 8× plus vite.
3. **Ne pas réactiver le cron `digital-orders` toutes les 5 minutes en
   Free** : il réveillerait le calcul en permanence (0,25 CU × 744 h ≈
   186 CU-heures/mois > 100). Il reste donc désactivé en phase 1 (voir
   `docs/hebergement-production.md` §9 pour la phase 2, à réévaluer avec le
   trafic réel — ou repasser temporairement en Launch, sans minimum mensuel,
   le temps d'une synchro).
4. **Sauvegarder tout de suite après reconnexion** :
   `DATABASE_URL='…' npm run backup:db` (dump local, ignoré par Git — voir
   `docs/runbook-sauvegardes.md`). Avec un historique de restauration de
   6 h seulement, ce dump devient votre filet de sécurité.
5. **Mot de passe masqué dans la console ?** Réinitialisez celui du rôle
   (section *Roles* du projet), puis copiez la nouvelle chaîne de connexion
   — directe pour `DATABASE_URL`, et sa variante `-pooler.` pour
   `DATABASE_POOLED_URL` si vous l'utilisez.

## 3. Le seul cas « épinglé » : le secret qui chiffre les codes en base

`DIGITAL_CODES_SECRET` (et, historiquement, `SESSION_SECRET`) chiffre en base
les **codes livrés** et les **jetons des liens de livraison**
(`docs/chiffrement-codes.md`). Si l'ancienne valeur est perdue **et** qu'aucune
ancienne clé n'est déclarée en `DIGITAL_CODES_SECRET_PREVIOUS`, ces données
deviennent illisibles. Conséquences bornées (le site est éteint, plus aucune
vente en cours) :

- codes **déjà livrés par e-mail** : les clients les ont, rien à faire ;
- commandes **payées non livrées** : re-livraison manuelle en phase 2 depuis
  l'historique du fournisseur (référence de commande) ;
- anciens liens `/livraison/…` : cassés, les nouvelles livraisons repartent
  sur le nouveau secret ;
- codes de recharge téléphone **en attente de vérification manuelle** :
  illisibles → recontacter les clients concernés en phase 2.

### Branche A — les anciennes valeurs sont retrouvées (recommandé)

Si les tentatives du §1 retrouvent `DIGITAL_CODES_SECRET` et/ou l'ancien
`SESSION_SECRET` :

1. Posez **d'abord les anciennes valeurs** sur le nouvel hébergeur
   (`DIGITAL_CODES_SECRET=<ancienne>`, `SESSION_SECRET=<ancienne>`).
   N'en changez aucun des deux à ce stade.
2. Démarrez le site, vérifiez `/api/health` (champ `codes`) et lancez la
   rotation propre : nouvelle valeur dans `DIGITAL_CODES_SECRET`, ancienne
   dans `DIGITAL_CODES_SECRET_PREVIOUS`, puis
   `npm run codes:rotate` / `--apply` jusqu'à « 0 ligne à migrer »
   (procédure complète : `docs/chiffrement-codes.md`).
3. Seulement ensuite : nouveau `SESSION_SECRET`, puis
   `DIGITAL_CODES_DROP_LEGACY_FALLBACK=true`.

### Branche B — irrécupérables : nouveau secret assumé

1. Générez un nouveau `DIGITAL_CODES_SECRET` (`openssl rand -hex 32`) et un
   nouveau `SESSION_SECRET` sans rapport avec lui.
2. Acceptez explicitement le sort des chiffrés anciens (liste ci-dessus) :
   en phase 2, traitez les commandes en vol à la main via `/admin` et
   l'historique fournisseur avant de rouvrir la boutique.
3. **Impact phase 1 « Services » : nul.** Les pages services, formulaires de
   devis et l'abonnement ne dépendent pas de ce secret (seuls d'anciens liens
   de suivi de livraison sont concernés).

Dans les deux branches, `npm run doctor` signale l'état du trousseau
(« Repli sur SESSION_SECRET », « Repli de session encore actif », etc.) —
sa sortie est copiable ici sans danger.

### État constaté en base (le 18/12/2026, avant bascule)

Comptages effectués sur la base de production (aucune donnée personnelle) :

- `digital_orders` : 213 `pending` (abandons de paiement, sans enjeu),
  27 `delivered`, 1 `failed`, **5 `paid` + 1 `manual`** ;
- commandes payées en attente **avec** code déjà acheté et chiffré :
  **0** ; **sans** code encore acheté : **6** ;
- `phone_card_payments` : 20 lignes, toutes avec code chiffré —
  16 `approved`, 1 `rejected`, **3 `pending`** ;
- `settings` contient notamment `site_config` et
  `telegram_webhook_secret` (reviennent avec le dump, rien à récupérer).

**Verdict : branche B retenue si l'ancien secret reste introuvable.** Les
6 commandes payées n'ont aucun code acheté : la file de livraison achètera
les codes en phase 2 et les chiffrera avec le nouveau secret. Seuls les
3 paiements par carte téléphonique `pending` demanderont à recontacter les
clients (ils détiennent physiquement le code). Sans impact phase 1
« Services ».

## 4. Ordre d'exécution recommandé (le site est éteint : rien à casser)

1. **Base** : récupérer/réinitialiser la chaîne Neon (§2, ligne 1). C'est la
   pièce maîtresse — tout le reste se branche dessus.
2. **Tentatives §1** ciblées sur `DIGITAL_CODES_SECRET` + ancien
   `SESSION_SECRET` → choisir la branche A ou B (§3).
3. **Générer les secrets libres** : `CRON_SECRET`, `SESSION_SECRET` (branche B
   ou après rotation), nouveau `ADMIN_PASSWORD` choisi.
4. **Régénérer les clés fournisseurs** : NOWPayments (clé + secret IPN),
   Resend, FazerCards, token Telegram (BotFather).
5. **Remplir `.env.production` sur le serveur** (ou les Variables de
   l'hébergeur). Vérifier la liste avec `.env.example` (§ « Hébergement hors
   Vercel »).
6. **Valider sans rien dévoiler** : `npm run doctor` sur le serveur
   (lit `.env.production`) — connexion base réelle, clé NOWPayments sondée,
   solde FazerCards sondé, état du trousseau de codes.
7. **Démarrer et tester** : `/services`, un lead de test (présent dans
   `/admin` + e-mail reçu), `/admin/login`, et un paiement réel de 1 $
   (seul vrai test de l'alignement du secret IPN).
8. **Révoquer les anciennes clés** chez les fournisseurs, une fois la bascule
   DNS vérifiée.
