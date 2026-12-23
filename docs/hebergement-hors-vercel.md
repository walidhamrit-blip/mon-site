# Hébergement hors Vercel — sortir de la facturation serverless

> **État au 23/12/2026** : la bascule est faite. `nokhba.net.ly` est servi par
> **Railway** (déploiement automatique de `main`, `railway.toml`). Les §1 à §8
> restent comme historique de la migration. **Une dépendance Vercel subsiste :
> le cron de 5 minutes** — voir § Crons de production avant toute suppression
> côté Vercel.

## Crons de production

| Route | Fréquence (UTC) | Planificateur |
|---|---|---|
| `/api/cron/digital-orders` (file de livraison + watchdog) | toutes les 5 min | ⚠️ **Vercel** (`vercel.json`), selon le propriétaire le 23/12/2026 : User-Agent `vercel-cron/1.0` dans les Network Logs Railway |
| `/api/cron/fazercards-balance` | horaire | GitHub Actions (`cron-externe.yml`) + `vercel.json` |
| `/api/cron/fazercards-catalog` | 04:00 | GitHub Actions + `vercel.json` |
| `/api/cron/g2g-stock-price` | 06:00 | GitHub Actions + `vercel.json` |
| `/api/cron/subscriptions` | 08:00 | GitHub Actions + `vercel.json` |

Vercel appelle le domaine de production avec les crons et le `CRON_SECRET` figés
dans son **dernier déploiement réussi**. Conséquences :

- tant que Vercel est le planificateur, **ne pas supprimer le projet Vercel, ne
  pas cliquer sur « Disable Cron Jobs » et ne pas changer `CRON_SECRET`** ;
- le compte étant bloqué, ces appels peuvent s'arrêter à tout moment : la file de
  livraison et le watchdog s'arrêteraient avec eux ;
- les planifications GitHub ont eu jusqu'à 7 h de retard le 23/12/2026 : elles
  conviennent aux tâches quotidiennes, pas à la file de livraison.

**Un job cron-job.org existe-t-il déjà ?** Aucune preuve dans le dépôt (recherche
du 23/12/2026 : fichiers, workflows, PR et issues). La seule affirmation est une
phrase de `docs/watchdog-livraisons-non-payees-2026-12-23.md`, sans capture ni
journal, alors que la PR #380 du 18/12 le présentait encore comme une étape à
faire. Pour trancher : Railway → Network Logs, chemin `/api/cron/digital-orders`,
colonne User-Agent (`vercel-cron/1.0` ou `cron-job.org`), et la liste des jobs du
compte cron-job.org s'il existe.

Consommation Neon de ce cron : `docs/recuperation-secrets-vercel.md` § Cas
particulier (jusqu'à 186 CU-heures/mois calculées, 100 incluses, à mesurer).

### Remplacer le cron Vercel sans interruption

Le chevauchement est sans risque pour les commandes : chaque job est réclamé par
un `UPDATE` conditionnel et `idempotency_key` est unique. Au pire, une alerte
Telegram du watchdog part en double.

1. **Créer le remplaçant** sur cron-job.org (gratuit) : méthode `GET`, URL
   `https://nokhba.net.ly/api/cron/digital-orders`, toutes les 5 minutes, en-tête
   `Authorization` = `Bearer <CRON_SECRET>` (valeur des Variables Railway).
   Activer l'alerte d'échec. Le service coupe la connexion après 30 s : un passage
   plus long y apparaît en échec alors que Railway peut le terminer.
2. **Vérifier 1 h de chevauchement** : au moins 12 HTTP 200 dans l'historique
   cron-job.org **et** dans Railway → Network Logs (User-Agent contenant
   `cron-job.org`).
3. **Couper Vercel de façon réversible** : projet Vercel → Observability →
   Schedules → Cron Jobs → **Disable Cron Jobs**.
4. **Observer 24 h** : plus aucun `vercel-cron/1.0`, un appel `cron-job.org`
   toutes les 5 minutes, et `watchdog.enabled: true` dans la réponse de
   `/api/cron/digital-orders?dry=1`.
5. **Seulement ensuite** : retirer `vercel.json` du dépôt (avec les tests qui le
   lisent), puis supprimer le projet Vercel.

**Retour arrière** (étapes 3 et 4) : réactiver les crons dans le même écran.

Alternative interne à l'hébergeur : un service cron Railway (`*/5 * * * *`, le
minimum accepté). Il est facturé à l'usage : accord du propriétaire requis.

---

> **Contexte (18/12/2026)** : facture Vercel exagérée → passage au plan gratuit
> → service suspendu. Objectif : remettre `nokhba.net.ly` en ligne sur un
> hébergement **à prix fixe**, en priorité la partie **Services**
> (`/services`, `/creation-sites`, `/contact`, formulaires de devis), le même
> domaine étant conservé. La boutique codes/cartes cadeaux (`/codes`) — la
> plus complexe — est migrée en **phase 2** (§ 9).
>
> Tout ce qui est « code » est déjà prêt dans ce dépôt : serveur autonome
> Next.js (`Dockerfile`), reverse-proxy HTTPS (`docker-compose.yml` +
> `Caddyfile`), crons externes (`.github/workflows/cron-externe.yml`), et la
> détection « production » ne dépend plus de Vercel (voir § 5). Il reste les
> opérations compte/DNS ci-dessous, qui demandent vos accès.

---

## 1. Pourquoi Vercel facturait autant (dans ce dépôt)

Le site n'est presque jamais « statique » : il génère des exécutions
serverless facturées en continu.

| Poste | Dans ce dépôt |
|---|---|
| Cron toutes les 5 minutes | `/api/cron/digital-orders` (`vercel.json`) = **8 640 exécutions/mois**, rien que pour lui |
| Crons horaires/quotidiens | solde fournisseur, catalogue, stock G2G, abonnements |
| Pages rendues à chaque requête | boutique (`/codes/*`), admin, recherche, suivi de livraison… (`force-dynamic`) |
| Génération d'images à la volée | `/api/covers/*`, optimisation `next/image` |
| IA | assistant du site via Vercel AI Gateway |
| Crawlers sur les API | génération de visuels et de catalogue à chaque passage |

Sur un serveur classique, tout cela coûte la même chose quel que soit le
trafic : **un prix fixe mensuel, zéro surprise**.

## 2. Choisir l'hébergeur

| Option | Prix indicatif | Mise en route | Verdict |
|---|---|---|---|
| **Hetzner CX22 + Docker + Caddy** (ce dépôt) | ≈ 4,50 €/mois fixe | ~30 min, 6 commandes (§ 4) | ✅ **Recommandé** : facture impossible à faire exploser |
| Railway (service + domaine custom) | à partir de ~5 $/mois selon RAM/CPU réellement consommés | ~15 min, interface graphique | ✅ Le plus rapide si vous ne voulez pas toucher un serveur |
| Fly.io | à l'usage (machines éteignables) | proche de Railway | Possible, mais facturation à l'usage = réapprendre à surveiller |
| Coolify sur Hetzner | VPS + 0 € (logiciel libre) | interface type Vercel sur votre VPS | ✅ Si vous voulez du « clic » sur votre propre serveur |
| Netlify | serverless | — | ❌ Même modèle de facturation à l'exécution qu'on fuit |
| Cloudflare Workers (OpenNext) | très bon marché | adaptation à écrire | ⏳ Phase ultérieure éventuelle, pas l'urgence |

> Le choix ne change rien au code : le site est un processus Node standard
> (`node server.js` en mode autonome). Même image Docker partout.

## 3. Avant la bascule — 4 vérifications urgentes (30 min)

1. **Variables d'environnement : récupérer ce qui peut l'être, régénérer le
   reste.** Les variables *Secret/Sensitive* de Vercel sont write-only
   (illisibles même pour le support) : pour elles, l'ancienne valeur est
   inutile — on crée de **nouveaux secrets chez chaque fournisseur**
   (Neon, NOWPayments, Resend, FazerCards, BotFather…) et on les pose sur le
   nouvel hébergeur. Matrice complète, ordre d'exécution et cas spécial du
   secret qui chiffre les codes en base : **`docs/recuperation-secrets-vercel.md`**.
   Pour les variables *Config* et les copies locales (`.env.local`,
   `vercel env pull` en local), copiez Production dans votre gestionnaire de
   mots de passe.
   ⚠️ Jamais ces valeurs dans Git, un chat ou une issue : fichiers `.env.*`
   déjà ignorés par Git (voir `.gitignore`). Sur le serveur, `npm run doctor`
   valide la configuration sans afficher aucune valeur.
2. **Noter les enregistrements DNS actuels** du domaine chez le registrar
   (ou Cloudflare si les DNS y sont délégués) : capture complète, en
   particulier les `MX`/`TXT` (e-mails Resend SPF/DKIM, vérifications).
   On ne remplacera que les lignes web (§ 6).
3. **Vérifier la base** : elle est externe (Neon via `DATABASE_URL`) et
   **survit à la suspension Vercel**. Si le projet Neon a été repassé en
   forfait Free (Launch → Free), les données sont toujours là — seuls les
   quotas baissent (100 CU-heures/mois, restauration instantanée de 6 h) :
   vérifiez les compteurs en SQL, plafonnez le calcul à 0,25 CU et lancez un
   `npm run backup:db` dès la reconnexion. Procédure détaillée :
   `docs/recuperation-secrets-vercel.md` §2 « Cas particulier : le projet
   Neon est repassé en forfait Free ». Le site, lui, retombe proprement sur
   les contenus par défaut tant que la base est muette.
4. **Contester la facture** auprès du support Vercel (lien facturation explicable
   par le cron 5 min et les fonctions dynamiques, plan déjà downgradé) et
   demander l'export complet du projet. Utile même si on ne revient pas.

## 4. Déploiement Hetzner + Docker + Caddy (recommandé)

Prérequis : un serveur CX22 (datacenter Falkenstein ou Nuremberg — latence
acceptable depuis la Libye), votre clé SSH, et le fichier `.env.production`
préparé (§ 7).

```bash
# 1) Sur le serveur (utilisateur standard, connexion par clé SSH uniquement)
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER && newgrp docker

# 2) Code + configuration
git clone https://github.com/walidhamrit-blip/mon-site.git
cd mon-site
cp .env.example .env.production   # puis remplir les vraies valeurs (§ 7)

# 3) Pare-feu minimal
sudo ufw allow 22 && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw --force enable

# 4) Lancer (build complet, quelques minutes la première fois)
docker compose up -d --build

# 5) Vérifier avant de toucher au DNS
docker compose ps                 # app « healthy », caddy up
docker compose logs -f app        # doit afficher Ready / Local: http://0.0.0.0:3000
curl -H "Host: nokhba.net.ly" http://127.0.0.1/services -o /dev/null -w "%{http_code}\n"   # 200 attendu
```

Puis basculez le DNS (§ 6) : Caddy obtient le certificat HTTPS automatiquement
dès que `nokhba.net.ly` pointe sur le serveur.

**Mise à jour ultérieure** :

```bash
git pull && docker compose up -d --build
```

## 5. Ce que le code sait déjà faire (rien à coder)

- **Mode autonome** : `STANDALONE_OUTPUT=1` (pose par le `Dockerfile`) produit
  un serveur Node unique (`.next/standalone/server.js`) — c'est exactement ce
  que `docker compose` exécute. Sans cette variable, Vercel/CI buildent comme
  avant : aucun changement de comportement là-bas.
- **« Production » indépendante de Vercel** : sur Vercel `VERCEL_ENV` fait
  toujours foi (les Preview gardent leurs en-têtes souples) ; ailleurs,
  `NODE_ENV=production` déclenche les mêmes protections — en-têtes
  anti-clickjacking (`next.config.ts`, `src/proxy.ts`), secret cron refusé
  dans les URL (`src/lib/server-secret.ts`), IndexNow et Search Console en
  production (`src/lib/indexnow.ts`, `src/lib/google-indexing.ts`).
  Verrouillé par `scripts/hosting-production.test.mjs`.
- **Analytics/Speed Insights Vercel** : montés uniquement si `VERCEL_ENV`
  est défini (donc sur Vercel). Hors Vercel, plus aucun appel `/_vercel/…`
  en 404 (`src/app/(site)/layout.tsx`).
- **Crons** : les routes `/api/cron/*` acceptent déjà
  `Authorization: Bearer $CRON_SECRET` — le workflow
  `.github/workflows/cron-externe.yml` les appelle à l'identique
  (abonnements 08:00 UTC, catalogue 04:00, G2G 06:00, solde horaire).

## 6. DNS — même domaine, bascule en douceur

Chez le registrar (ou Cloudflare si les nameservers y sont) :

| Enregistrement | Avant (Vercel) | Après (Hetzner) |
|---|---|---|
| `A` `@` | `76.76.21.21` (ou cible Vercel) | **IP du serveur** |
| `CNAME` `www` | `cname.vercel-dns.com` | **A `@`** (ou CNAME vers `@`) |
| `MX`, `TXT` (SPF/DKIM/DMARC, vérification Google…) | inchangés | **inchangés — ne pas toucher** |

- 24 h avant : passer le TTL des lignes web à **300** pour une bascule rapide.
- Sur Railway/Coolify : l'hébergeur donne une cible CNAME par domaine ajouté —
  même principe, remplacez uniquement les lignes web.
- **Inchangés car même domaine** : URL d'IPN NOWPayments
  (`https://nokhba.net.ly/api/payments/ipn`), webhook Telegram, domaine
  d'envoi Resend, propriété Search Console, clé IndexNow. Aucune démarche
  chez ces services.

## 7. Variables d'environnement de production

Copiez-les depuis Vercel (§ 3.1) dans `.env.production` (serveur) ou dans les
« Variables » de Railway/Coolify. Le détail variable par variable reste
`docs/production-vercel.md` §2 (valable tel quel, remplacez « Vercel » par
« l'environnement de l'hébergeur »). Indispensables au démarrage de la partie
Services :

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | PostgreSQL Neon/Supabase (inchangée) |
| `ADMIN_PASSWORD`, `SESSION_SECRET` | `/admin` |
| `CRON_SECRET` | crons externes + diagnostic `/api/health` |
| `SITE_URL=https://nokhba.net.ly` | URLs de retour/IPN déterministes |
| `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET` | paiements des services |
| `RESEND_API_KEY` (ou SMTP…), `EMAIL_FROM`, `EMAIL_REPLY_TO` | e-mails transactionnels |

Les variables `NEXT_PUBLIC_*` sont figées **au build** : sur Docker, passez-les
en `--build-arg` si vous les posez (voir l'en-tête du `Dockerfile`) ; sur
Railway, elles sont visibles pendant le build. La configuration de
déploiement Railway est versionnée dans `railway.toml` à la racine du dépôt
(build `Dockerfile`, healthcheck racine, redémarrage automatique, 1 replica) ;
les variables se posent dans le panneau « Variables » du service.

## 8. Vérifications après bascule (10 min)

```bash
curl -sI https://nokhba.net.ly/services | head -5        # 200 + HTTPS valide
curl -s https://nokhba.net.ly/api/health                  # {"ok":true,"mode":"public",…}
```

Puis dans un navigateur : accueil, `/services` et une fiche service,
`/contact` (envoyer un lead de test et vérifier sa présence dans
`/admin`), `/admin/login`. Activer les crons : GitHub → Settings → Secrets →
`CRON_SECRET`, et lancer une fois `.github/workflows/cron-externe.yml`
manuellement (bouton *Run workflow*) pour valider chaque route.

**Retour arrière** (aujourd'hui) : Railway → Deployments → déploiement sain →
*Rollback*. Revenir aux DNS Vercel n'est plus une option : le compte est bloqué.

## 9. Phase 2 — boutique / cartes cadeaux (`/codes`)

La vitrine lit la copie du catalogue déjà en base : elle s'affiche dès la
phase 1 si `DATABASE_URL` pointe sur la vraie base. Pour rouvrir les ventes
en toute sécurité, dans l'ordre :

1. Poser `FAZERCARDS_API_KEY` (+ relire `docs/production-vercel.md` § FazerCards).
2. Planifier `/api/cron/digital-orders` **toutes les 5 min** : procédure au
   § Crons de production.
3. Vérifier le cron horaire de solde (`fazercards-balance`) et la synchro
   catalogue quotidienne déjà planifiés.
4. Tester une commande complète de faible montant (création → paiement
   sandbox/test → livraison → e-mail), puis seulement rouvrir publiquement.
5. Relire les alertes fournisseurs de `/admin` avant le premier vrai trafic.

## 10. Sécurité & exploitation courante

- SSH par clé uniquement ; `ufw` limité à 22/80/443 (§ 4) ; `fail2ban` en option.
- `.env.production` ne quitte jamais le serveur (ignoré par Git).
- Mises à jour : `git pull && docker compose up -d --build` (§ 4) ;
  sauvegardes de la base inchangées (Neon/Supabase + workflows du dépôt).
- Surveillance : `GET /api/health` (réponse publique `ok` = base joignable)
  est pingable par UptimeRobot gratuitement.
