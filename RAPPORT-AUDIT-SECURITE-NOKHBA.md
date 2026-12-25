> **Note de portée (25/12/2026)** — l'hébergement et le déploiement de
> `nokhba.net.ly` sont passés chez **Railway** (`railway.toml`, image Docker du dépôt).
> Les mentions « Vercel » de ce rapport décrivent l'état constaté à la date de l'audit :
> les *constats de code* (secret dans l'URL, débit par instance, `hasServerSecret`…)
> restent valables, les *procédures d'écran* (Environment Variables, Deployments,
> Instant Rollback, previews, Speed Insights) se lisent désormais chez Railway et les
> crons se lisent dans `config/crons.json`. Les recommandations du type « Vercel Preview
> obligatoire avant fusion » sont caduques : l'aperçu de branche se fait sur l'instance
> de prévisualisation Railway ou en local.

# RAPPORT D'AUDIT DE SÉCURITÉ — NOKHBA.NET.LY

**Date de l'audit :** 9 décembre 2026
**Dépôt :** `walidhamrit-blip/mon-site`
**Branche de travail :** `arena/befee22a-mon-site`
**Pull Request :** https://github.com/walidhamrit-blip/mon-site/pull/375
**Auditeur :** agent Arena, à la demande du propriétaire
**Périmètre :** application Next.js complète (routes API, bibliothèques de paiement, file de livraison, webhooks, administration, Telegram, CI/CD, dépendances).

> Aucun achat fournisseur, aucun paiement réel, aucune livraison de code, aucun test destructif et aucun accès aux données de production n'ont été effectués. Aucune valeur de secret ne figure dans ce rapport.

---

## Partie 1 — État initial

### 1.1 Architecture examinée

| Composant | Technologie | Rôle |
|---|---|---|
| Front-office / back-office | Next.js 16.4.2, React 19.2.6, TypeScript 5.9 | Site public, boutique `/codes`, panneau `/admin`, Mini App Telegram `/tg` |
| Hébergement | Vercel (fonctions serverless, cron) | Exécution, HTTPS, déploiement automatique |
| Base de données | Neon PostgreSQL + Drizzle 0.45.2 | Commandes, clients, catalogue, file de livraison, journal des webhooks |
| Paiements | NOWPayments (IPN), PayGate.to (carte), paiements manuels | Encaissement crypto et carte |
| Fournisseurs | FazerCards, G2G, Reloadly (ancien) | Achat et livraison des codes |
| Messagerie | Zoho (SMTP), Telegram Bot API | Confirmations, codes, alertes internes |
| Surveillance | Sentry, `/api/health`, alertes Telegram | Erreurs et état du service |
| CI/CD | GitHub Actions, Dependabot, CodeQL, Dependency Review | Contrôles avant fusion |

### 1.2 Zones sensibles examinées

| Zone | Emplacements principaux |
|---|---|
| Connexion et sessions admin | `src/lib/auth.ts`, `src/lib/session-token.ts`, `src/lib/admin-security.ts`, `src/app/admin/login/*` |
| Pages et actions admin | `src/app/admin/**`, `src/app/api/admin/**` |
| Création de commandes | `src/app/api/payments/create/route.ts`, `src/app/api/payments/reserve/route.ts`, `src/app/api/digital/checkout/route.ts`, `src/app/api/fazercards/checkout/route.ts` |
| Webhooks de paiement | `src/app/api/payments/ipn/route.ts`, `src/app/api/payments/paygate/callback/route.ts` |
| Webhooks fournisseurs | `src/app/api/webhooks/g2g/route.ts`, `src/lib/g2g-purchase.ts` |
| File de livraison | `src/lib/delivery-queue.ts`, `src/lib/delivery-queue-core.ts`, `src/lib/fazercards-orders.ts` |
| Codes livrés | `src/lib/digital-codes.ts` (chiffrement), `src/lib/telegram-delivery.ts`, `src/lib/digital-orders.ts` |
| Suivi public | `src/app/api/payments/order/[ref]/route.ts`, `src/app/api/digital/orders/[ref]/route.ts`, `src/app/api/fazercards/orders/[ref]/route.ts` |
| Tâches automatiques | `src/app/api/cron/**`, `vercel.json` |
| Bot et Mini App | `src/app/api/telegram/webhook/route.ts`, `src/lib/telegram*.ts`, `src/app/tg/*` |
| Routes publiques diverses | `/api/chat`, `/api/lead`, `/api/health`, `/api/media`, `/api/covers`, `/api/public/demos` |
| En-têtes de sécurité | `next.config.ts`, `src/proxy.ts` |
| CI/CD | `.github/workflows/*`, `.github/dependabot.yml`, `.github/SECURITY-AUTOMATION.md` |

### 1.3 Protections déjà présentes (vérifiées dans le code)

**Administration**
- Mot de passe admin vérifié à temps constant (`checkPassword`).
- Jeton de session signé HMAC-SHA256, expiration 7 jours (`createSessionToken`, `verifySessionToken`).
- Cookie `HttpOnly`, `SameSite=Lax`, `Secure`, préfixe `__Host-` en production.
- Limiteur de connexion : 10 tentatives / 15 min par IP + empreinte navigateur, **et** blocage persistant en base après 5 échecs en 15 minutes (`isAdminLoginBlocked`).
- Révocation globale des sessions possible depuis la page de connexion (`revokeAllAdminSessions`).
- Toutes les pages `/admin/*` passent par `requireAdmin()` ; toutes les actions serveur d'administration commencent par `requireAdmin()`.
- Les 16 routes `/api/admin/*` vérifient `requireAdmin()` ou `isAdminAuthenticated()`.
- En cas de base indisponible, l'authentification échoue fermé (personne n'est laissé entrer).

**Commandes et paiement**
- Les prix sont recalculés côté serveur depuis le catalogue ou la configuration (`quoteDigitalOrder`, `resolvePlanPriceBreakdown`) : le client ne transmet que des identifiants.
- Quantités bornées (1 à 10), dénominations vérifiées, stock et prix fournisseur revérifiés avant l'encaissement.
- Suivi de commande protégé par référence **et** jeton de suivi (SHA-256 stocké, jeton en clair jamais conservé).
- Mauvais jeton = réponse « introuvable » identique à une référence inexistante (aucune fuite d'existence).
- Transitions de statut protégées contre les courses : `UPDATE … WHERE status = ancien_statut`, un seul gagnant.
- Montant et devise validés avant `paid` (`validatePaidAmount`) ; sous-paiement refusé.
- Journal d'idempotence `webhook_events.event_key` UNIQUE + `ON CONFLICT DO NOTHING`.
- Paiements manuels et cartes téléphoniques : aucune livraison automatique sans validation humaine.

**Webhooks et fournisseurs**
- NOWPayments : HMAC-SHA512 vérifié sur le corps brut **avant** lecture du JSON ; corps vide refusé.
- PayGate : jeton HMAC par commande **et** signature RSA-SHA256 officielle ; validation de l'adresse de dépôt, de la pièce, du montant et du portefeuille marchand.
- G2G : HMAC-SHA256 + fenêtre d'horodatage de 5 minutes ; événements dédupliqués. Le webhook contient un chemin d'achat pilote **conditionnel** (inerte par défaut) : conditions d'activation et protections détaillées en §1.5.
- FazerCards : clé d'idempotence = référence de commande ; second contrôle du prix et de l'identifiant joueur avant achat ; coupe-circuit `FAZERCARDS_AUTO_DELIVERY`.

**Livraison et codes**
- File persistante : `delivery_jobs.idempotency_key` UNIQUE, réclamation par `UPDATE` conditionnel, bail expiré réclamable.
- Aucun achat fournisseur sans `orders.status = paid` (revérifié juste avant l'achat).
- Codes chiffrés AES-256-GCM avec clé dédiée `DIGITAL_CODES_SECRET` ; clé de session seulement en repli de lecture.
- Codes renvoyés uniquement sur une commande `delivered`, au porteur du jeton de suivi, avec `Cache-Control: no-store`.

**API et infrastructure**
- Contrôle d'origine (CSRF) sur toutes les routes `POST` publiques ; les webhooks valident une signature.
- Schémas Zod stricts (longueurs, énumérations, types).
- SQL : Drizzle avec paramètres liés ; aucune concaténation de saisie utilisateur dans le SQL brut.
- `dangerouslySetInnerHTML` limité à du CSS serveur et au JSON-LD (avec échappement de `<`).
- En-têtes : HSTS, CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options` en production, `Cross-Origin-Opener-Policy`.
- Aucun CORS ouvert : les routes publiques ne renvoient pas d'en-têtes `Access-Control-Allow-Origin` permissifs.
- Dépendances de production : aucune vulnérabilité high/critical (script `audit-prod.mjs`).

### 1.4 Limites identifiées dès l'audit

| Limite | Conséquence | Statut |
|---|---|---|
| Limites de débit en mémoire par instance Vercel | La limite est par instance, pas globale | Documenté, solution partagée proposée (§5.3) |
| Anciennes commandes sans jeton de suivi | Consultables avec la seule référence | Risque accepté, références aléatoires 96 bits |
| Bot Telegram : statut lisible avec la seule référence | Aucun code, mais titre et montant visibles | Documenté (§4.6) |
| CSP avec `'unsafe-inline'` pour les scripts | Réduit la protection XSS | Contrainte Next.js, documenté |
| Historique Git superficiel (1 commit) | Impossible d'auditer les anciens secrets | Documenté, aucun secret versionné |
| Vulnérabilités de dépendances de développement | Hors code de production | Dependabot actif, documenté |
| Pas de balayage de secrets dans la CI | Une clé privée pourrait être commitée | **Corrigé** (§3.4) |
| Chemin d'achat pilote G2G conditionnel | Un achat fournisseur peut partir si le pilote est armé | Documenté, inerte par défaut (§1.5) |

### 1.5 Achat pilote G2G : chemin conditionnel déjà présent

Le webhook `POST /api/webhooks/g2g` ne se contente pas d'enregistrer l'événement : il contient déjà un chemin d'achat fournisseur (brique 1 de la phase 2), limité à un **pilote unique**. Ce chemin est **inerte par défaut** et ne peut dépenser que si toutes les conditions suivantes sont réunies.

**Conditions d'activation (toutes obligatoires)**

| # | Condition | Origine |
|---|---|---|
| 1 | Signature G2G valide : HMAC-SHA256 sur l'URL de callback, le `user_id` et le timestamp, fenêtre de 5 minutes. | `verifyG2gWebhookSignature` |
| 2 | Configuration complète : `G2G_WEBHOOK_SECRET_TOKEN`, `G2G_WEBHOOK_URL`, `G2G_USER_ID` (et clés API pour relire l'offre). | `g2gConfig()` |
| 3 | Événement `order.api_delivery` réel : les événements synthétiques `TESTD…` / `TEST-ORDER-…` sont exclus. | `isSyntheticDelivery` |
| 4 | Réservation idempotente réussie dans `webhook_events` ; un rejeu répond `duplicate` et n'achète pas. | `reserveWebhookEvent` |
| 5 | Correspondance d'offre **activée** dans `g2g_offer_mappings`. | `mapping.enabled` |
| 6 | Coupe-circuit global armé : `G2G_AUTO_DELIVERY` vaut exactement `"1"`. | `g2gAutoDeliveryEnabled` |
| 7 | Périmètre pilote strict : `G2G_PILOT_OFFER_ID` = `G1795521210943KM`, événement sur cette même offre, quantité exactement `1`, offre non retirée. | `pilotScopeValid` |
| 8 | Offre G2G lisible, prix > 0, `code_label` présent, type de livraison ≠ top-up, commission `G2G_FEE_PERCENT` explicite, coût fournisseur connu, marge nette ≥ seuil et coût ≤ plafond. | `planG2gFulfilment` |
| 9 | Échéance G2G valide et à plus de 15 secondes ; **persistée en base avant tout achat** (si la colonne manque, l'UPDATE échoue et aucun achat ne part). | `deadlineValid` |
| 10 | Solde FazerCards suffisant et lisible ; sinon arrêt pour intervention manuelle. | `purchaseG2gDelivery` |
| 11 | Prise de possession atomique : `UPDATE … WHERE status = 'planned' AND attempts = 0 AND supplier_idempotency_key IS NULL …` ; un seul traitement peut acheter. | `purchaseG2gDelivery` |

**Protections existantes**

- **Fail-closed** : toute erreur de lecture (offre, SKU, solde, échéance, base) arrête le traitement sans achat.
- **Journal avant dépense** : la ligne `g2g_deliveries` passe en `purchasing` avec la clé d'idempotence et le payload exact avant l'appel FazerCards ; un crash laisse une trace exploitable.
- **Idempotence fournisseur** : la clé `g2g-fzr-<uuid>` est envoyée à FazerCards ; un rejeu ne peut pas acheter deux fois.
- **Livraison verrouillée** : après achat, la file `delivery-queue` réclame la ligne atomiquement, vérifie le statut G2G avant envoi, lit un code unique côté FazerCards et n'émet jamais un second POST.
- **Alertes** : achat effectué, échec, solde insuffisant et livraison manuelle requise sont signalés à l'administrateur Telegram.
- **Coupe-circuit sans redéploiement** : `G2G_AUTO_DELIVERY` peut être remis à `0` pour bloquer tout achat.
- **Aucun achat hors pilote** : autre offre, quantité > 1, offre retirée, événement synthétique, correspondance désactivée ou coupe-circuit baissé → aucun achat.

**Ce qui reste à valider par le propriétaire** : le pilote ne doit être armé qu'après vérification de la migration `expires_at`, de la correspondance `G1795521210943KM`, du solde FazerCards et d'un test en aperçu. Tant que ce n'est pas fait, garder `G2G_AUTO_DELIVERY` absent ou à `0` et `api_qty = 0` sur les offres G2G.

---

## Partie 2 — Vulnérabilités

### NOKHBA-SEC-001 — Vol de codes par abonnement Telegram

| Champ | Détail |
|---|---|
| **Niveau** | **Critique** |
| **Fichier** | `src/lib/telegram-delivery.ts` (fonction `watchOrderFromTelegram`), `src/lib/telegram-core.ts` (`orderStartPayload`, `telegramOrderUrl`), `src/app/api/telegram/webhook/route.ts` (commande `/start`, `/prevenir`) |
| **Description** | L'abonnement aux notifications Telegram d'une commande n'exigeait que la référence `DGC-…`. Cette référence apparaît dans l'URL de suivi (`?ref=DGC-…`) et dans les e-mails. Le bot envoyait ensuite les codes (numéro de carte, PIN, lien d'utilisation) dans le chat abonné. |
| **Scénario réaliste** | Un client partage un lien de suivi, ou une référence fuite dans un groupe. Une tierce personne ouvre le bot, tape `/prevenir DGC-…` : le chat de l'attaquant est abonné. À la livraison, il reçoit les codes du client. Aucune compétence technique nécessaire. |
| **Conséquence** | Vol de cartes cadeaux et de codes de jeu, perte financière directe, atteinte à la confiance des clients. |
| **Preuve / test** | Test `scripts/security-abuse-scenarios.test.mjs` (scénario 2 : accès refusé sans jeton) ; `scripts/security-audit-2026-12.test.mjs` (l'abonnement exige `verifyTelegramWatchToken` ou le chat propriétaire, et l'insertion porte `verified: true`). |

### NOKHBA-SEC-002 — Jaquettes de produits falsifiables et remplissage de la base

| Champ | Détail |
|---|---|
| **Niveau** | **Moyen** |
| **Fichier** | `src/app/api/covers/[slug]/route.ts` |
| **Description** | La route acceptait `title`, `platform` et `color` depuis la query string et enregistrait l'image en cache sous la clé du seul slug. N'importe quel visiteur pouvait donc écraser la jaquette d'un produit réel avec un texte arbitraire, et créer une infinité de lignes `media_assets` avec des slugs inventés. |
| **Scénario réaliste** | Un visiteur demande `/api/covers/produit-reel?title=Promo%20fausse`. L'image est mise en cache pour tous les visiteurs : le catalogue affiche un faux titre sur une vraie fiche. Un robot peut en plus remplir la base. |
| **Conséquence** | Fausse information affichée aux clients, coût et saturation de la base, atteinte à l'image du site. |
| **Preuve / test** | Test `scripts/security-audit-2026-12.test.mjs` : le titre vient de `product?.titleEn`, le cache n'est écrit qu'après `if (!product) return serveCover`, et la génération est limitée par `checkRateLimit(COVER_LIMIT)`. |

### NOKHBA-SEC-003 — Comparaison non constante du secret cron

| Champ | Détail |
|---|---|
| **Niveau** | **Faible** |
| **Fichier** | `src/app/api/cron/*/route.ts` (6 routes), `src/lib/server-secret.ts` |
| **Description** | Les routes cron comparaient `CRON_SECRET` avec `!==`. Une comparaison de chaînes classique peut, en théorie, laisser deviner des indices via le temps de réponse. |
| **Scénario réaliste** | Un attaquant mesurant les temps de réponse tente de deviner le secret. Peu praticable à distance, mais contraire aux bonnes pratiques. |
| **Conséquence** | Théorique : exécution non autorisée de tâches cron (synchronisation catalogue, file de livraison). |
| **Preuve / test** | `scripts/security-audit-2026-12.test.mjs` : les 6 routes utilisent `hasCronSecret(req)` et aucune comparaison `get("authorization") !==` ne subsiste. |

### NOKHBA-SEC-004 — Secret de diagnostic accepté dans l'URL en production

| Champ | Détail |
|---|---|
| **Niveau** | **Faible** |
| **Fichier** | `src/lib/server-secret.ts` (`hasServerSecret`), utilisé par `/api/health` |
| **Description** | Le secret `CRON_SECRET` pouvait être transmis en `?key=` pour ouvrir le diagnostic complet dans un navigateur. En production, une telle URL est journalisée par les proxys, les navigateurs et les outils de monitoring. |
| **Scénario réel** | Un lien de diagnostic partagé ou conservé dans l'historique expose le secret cron. |
| **Conséquence** | Exécution potentielle des tâches cron par un tiers. |
| **Preuve / test** | `scripts/security-audit-2026-12.test.mjs` : en production (`VERCEL_ENV=production`), `?key=` est refusé ; l'en-tête `Authorization: Bearer` reste accepté ; hors production, le paramètre reste utilisable. |

### NOKHBA-SEC-005 — Absence de balayage de secrets dans la CI

| Champ | Détail |
|---|---|
| **Niveau** | **Moyen (processus)** |
| **Fichier** | `.github/workflows/ci.yml`, nouveau `scripts/secret-scan.mjs` |
| **Description** | Aucun contrôle n'empêchait de committer une clé privée, un jeton cloud ou un fichier `.env`. GitHub propose un balayage natif, mais il n'était pas vérifié ici et ne couvre pas tous les formats. |
| **Scénario réaliste** | Une clé Google Indexing ou NOWPayments collée dans un fichier de test ou de documentation, puis poussée sur GitHub. |
| **Conséquence** | Compromission immédiate du compte fournisseur ou du site. |
| **Preuve / test** | Nouveau script `scripts/secret-scan.mjs` branché dans la CI **avant** `npm ci`. Résultat local : 1057 fichiers analysés, 0 secret bloquant, 10 avertissements (valeurs de test ou exemples). |

### NOKHBA-SEC-006 — Vulnérabilité critique dans une dépendance de développement

| Champ | Détail |
|---|---|
| **Niveau** | **Faible (hors production)** |
| **Fichier** | `package-lock.json` (`cross-spawn`, transitivement via des outils de développement) |
| **Description** | `npm audit` signale une vulnérabilité critique dans `cross-spawn`, utilisée par des outils de build/lint, pas par le code exécuté en production. |
| **Conséquence** | Aucune en production ; risque limité au poste ou à la CI de développement. |
| **Décision** | Ne pas remplacer la dépendance à l'aveugle (mission : ne pas casser l'existant). Dependabot est configuré pour la mettre à jour. Le script `audit-prod.mjs` confirme qu'aucune vulnérabilité high/critical n'atteint la production. |

---

## Partie 3 — Corrections

### 3.1 NOKHBA-SEC-001 — Abonnement Telegram signé

**Fichiers modifiés**
- `src/lib/telegram-watch-token.ts` (**nouveau**) : signature et vérification HMAC-SHA256 d'un jeton de capacité, domaine séparé, comparaison à temps constant.
- `src/lib/telegram-core.ts` : `orderStartPayload(ref, watchToken)` inclut le jeton ; `telegramWatchTokenFromStartPayload` l'extrait ; `telegramOrderUrl` / `telegramOrderUrlFromEnv` acceptent le jeton.
- `src/lib/telegram-delivery.ts` : `watchOrderFromTelegram(chatId, ref, language, watchToken)` refuse sans jeton valide, sauf si le chat est celui qui a créé la commande (`digital_orders.telegram_chat_id`). L'abonnement est marqué `verified: true`.
- `src/app/api/telegram/webhook/route.ts` : transmet le jeton du payload `/start` ; `/prevenir` manuel n'autorise que le chat propriétaire ; nouveau message `watchUnauthorized`.
- `src/lib/digital-orders.ts`, `src/lib/fazercards-orders.ts` : les liens Telegram générés sont signés.
- `src/db/schema.ts`, `src/db/index.ts` : colonne `telegram_order_watches.verified` (défaut `false`), ajoutée automatiquement par `ensureSchema()`.
- `src/lib/telegram-delivery.ts` : la notification de livraison n'envoie un code qu'aux abonnements `verified = true`.

**Justification technique** : la référence n'est pas un secret ; le jeton HMAC est lié à la référence et signé par un secret serveur. Il n'autorise que l'abonnement, jamais la lecture directe des codes. La colonne `verified` garantit que les abonnements créés avant la correction ne recevront plus de code, tout en permettant au client légitime de réactiver le canal depuis sa page de suivi.

**Tests** : `scripts/telegram-watch-token.test.mjs` (5 tests), `scripts/security-audit-2026-12.test.mjs` (8 tests), `scripts/security-abuse-scenarios.test.mjs` (scénario 2).

#### Configuration des liens Telegram

- Le jeton est un HMAC-SHA256 (20 caractères hexadécimaux) calculé sur la référence de commande, avec un domaine de séparation `telegram-watch:v1:`.
- Secret de signature, par ordre de priorité : `TELEGRAM_WATCH_SECRET` (recommandé, valeur aléatoire longue), puis `SESSION_SECRET`, puis `ADMIN_PASSWORD` (repli de dernière instance, déconseillé car moins entropique).
- Pour générer les liens, `TELEGRAM_BOT_USERNAME` doit être renseigné ; pour que le bot fonctionne, `TELEGRAM_BOT_TOKEN` doit être valide. La variable `TELEGRAM_WATCH_SECRET` est documentée dans `.env.example`.
- **Si aucun secret n'est disponible** : aucun jeton n'est signé ni vérifié. Un lien peut encore être produit avec la seule référence, mais le bot refuse alors tout abonnement qui ne vient pas du chat ayant créé la commande (`telegram_chat_id`). Les clients ayant commandé hors Telegram ne peuvent donc pas activer les notifications ; aucun code n'est jamais envoyé à un abonnement non prouvé. En production, définir `TELEGRAM_WATCH_SECRET` (ou vérifier que `SESSION_SECRET` est présent) est indispensable pour que le bouton Telegram fonctionne pour tous les clients.
- **Réactivation d'un ancien abonnement** : la page de suivi génère un lien signé ; le bot vérifie le jeton, puis l'upsert `telegram_order_watches` repasse la ligne à `verified = true`. Un abonnement antérieur non vérifié ne reçoit aucun code tant que cette réactivation n'a pas eu lieu. Sans secret de signature, seul le chat ayant créé la commande peut réactiver (repli propriétaire).

### 3.2 NOKHBA-SEC-002 — Jaquettes

**Fichier modifié** : `src/app/api/covers/[slug]/route.ts`.

**Correction**
- Le titre, la plateforme et la couleur viennent de la fiche du catalogue (`getDigitalProductBySlug`), jamais de l'URL.
- Une fiche inconnue reçoit une image mais **rien n'est écrit en base**.
- Le chemin coûteux (génération) est limité en débit ; les images déjà en cache restent servies sans limite.
- Les paramètres d'URL ne servent plus qu'au repli visuel d'une fiche inconnue, jamais à écraser un cache existant.

**Tests** : `scripts/security-audit-2026-12.test.mjs` (contrôle des valeurs et de l'ordre refus/insertion).

### 3.3 NOKHBA-SEC-003 et 004 — Secret cron et diagnostic

**Fichiers modifiés** : `src/lib/server-secret.ts` et les 6 routes `src/app/api/cron/*/route.ts`.

**Correction**
- Nouveau `hasCronSecret(req)` : comparaison à temps constant, en-tête `Authorization: Bearer` uniquement, échec fermé si `CRON_SECRET` est absent.
- `hasServerSecret` n'accepte plus `?key=` en production (`VERCEL_ENV=production`) ; l'en-tête reste accepté partout, et le paramètre reste disponible en développement/aperçu.

**Tests** : `scripts/security-audit-2026-12.test.mjs` (6 routes + refus de `?key=` en production).

### 3.4 NOKHBA-SEC-005 — Balayage de secrets

**Fichiers ajoutés/modifiés** : `scripts/secret-scan.mjs` (nouveau), `package.json` (`audit:secrets`), `.github/workflows/ci.yml` (étape avant `npm ci`).

**Règles** : clés privées (avec matériel de clé), jetons AWS/GitHub/Slack/Stripe/Google/GitLab/HuggingFace, fichiers `.env` suivis. Avertissements non bloquants pour les affectations génériques (tests, documentation). Aucune valeur n'est affichée.

**Correction lors de la revue de la PR** : la détection des clés privées est désormais **multiligne**. Un fichier PEM réel place l'en-tête sur une ligne et le matériel base64 sur les suivantes : l'ancienne recherche ligne par ligne ratait ce format. Le scanner analyse maintenant le fichier entier, signale la ligne de l'en-tête et n'affiche jamais le matériel. `scripts/secret-scan.test.mjs` (3 tests) prouve la détection d'une clé RSA et d'une clé chiffrée multilignes, l'absence de blocage sur un en-tête seul et l'absence de divulgation du matériel.

### 3.5 NOKHBA-SEC-006 — Dépendance de développement

Aucun remplacement forcé. `audit-prod.mjs` reste le juge de paix pour la production ; Dependabot et Dependency Review gèrent les mises à jour. La vulnérabilité est documentée comme hors production.

---

## Partie 4 — Résultats

### 4.1 Commandes exécutées

| Commande | Résultat |
|---|---|
| `npm ci` | ✅ Réussi (505 paquets) |
| `npm run lint` | ✅ Réussi — 0 erreur, **1 avertissement préexistant** (`react-hooks/incompatible-library` dans `cta-form.tsx`, sans lien avec l'audit) |
| `npm run typecheck` | ✅ Réussi — aucune erreur |
| `npm test` | ✅ **1559 tests, 1559 réussis, 0 échec** |
| `npm run test:security` | ✅ **24 tests, 24 réussis** |
| `npm run build` | ✅ Réussi — compilation Next.js OK |
| `node scripts/audit-prod.mjs` | ✅ Aucune vulnérabilité high/critical en production |
| `npm run audit:secrets` | ✅ 1061 fichiers analysés, 0 secret bloquant, 11 avertissements (tests/examples) |

Le scanner de secrets est lui-même couvert par `scripts/secret-scan.test.mjs` : détection multiligne prouvée, faux positif d'en-tête seul exclu, matériel jamais affiché.

### 4.2 Tests non exécutés ou partiellement exécutés

| Test | Motif |
|---|---|
| Tests d'intégration avec une vraie base Neon | Aucune base de test fournie ; les tests unitaires et les assertions de code couvrent la logique. |
| Appels réels à NOWPayments, PayGate, FazerCards, G2G | Interdits par la mission (aucun achat, aucun paiement réel). |
| Test de charge des limites de débit | Nécessiterait plusieurs instances Vercel ; documenté comme limite. |
| Analyse de l'historique Git complet | Clone superficiel (1 commit) ; aucun secret versionné dans l'état actuel. |
| Scan de vulnérabilités du runtime Next.js 16.4.2 | `npm audit` ne remonte rien de high/critical en production ; veille Dependabot active. |

### 4.3 Régressions

Aucune régression fonctionnelle détectée : la suite complète (1553 tests) et le build passent. Les seuls comportements volontairement modifiés sont :
- l'abonnement Telegram non prouvé est refusé (fonctionnalité de sécurité) ;
- le bouton Telegram doit être re-cliqué par les clients ayant un abonnement antérieur (voir §5.5) ;
- le diagnostic `/api/health?key=…` n'est plus utilisable en production (utiliser l'en-tête ou une session admin).

**Périmètre inchangé** : les vérifications de prix, de montant, de statut de commande, les moyens de paiement, le catalogue et les automatismes fournisseurs n'ont pas été modifiés par cette PR. Les seuls changements dans `digital-orders.ts` et `fazercards-orders.ts` sont l'ajout du jeton signé aux liens Telegram ; les routes cron ne changent que leur contrôle d'autorisation. Le chemin d'achat pilote G2G existant est documenté (§1.5) et n'a pas été modifié.

### 4.4 Risques résiduels

1. **Limites de débit par instance** : sur Vercel, la mémoire n'est pas partagée. La protection est réelle contre les abus courants, mais pas contre une attaque distribuée. Solution proposée §5.3.
2. **Anciennes commandes sans jeton** : consultables avec la seule référence. Références aléatoires (96 bits), risque faible. Recommandation : les faire migrer ou expirer si nécessaire.
3. **Statut lisible par le bot** : `/commande DGC-…` affiche titre, montant et statut sans jeton. Aucun code ni e-mail. À durcir si le statut lui-même doit être secret.
4. **CSP `unsafe-inline`** : réduit la protection XSS. Une migration par nonces touche toute l'application ; à planifier séparément.
5. **SSRF du webhook sortant** : `WEBHOOK_URL` est une variable d'exploitation, pas une saisie utilisateur. La validation bloque les adresses privées littérales, mais ne résout pas le DNS rebinding. Risque limité aux personnes ayant accès aux variables d'environnement.
6. **Dépendances de développement** : une vulnérabilité critique (`cross-spawn`) reste présente hors production. Dependabot est actif.
7. **Telegram comme canal de livraison** : si le bot est compromis ou mal configuré, le canal est exposé. Les codes restent chiffrés en base et l'e-mail reste le canal principal.
8. **Pas de test d'intrusion externe** : cet audit est une revue de code et des tests automatisés, pas un pentest.
9. **Achat pilote G2G armé par erreur** : le chemin d'achat existe et peut dépenser si `G2G_AUTO_DELIVERY=1` et `G2G_PILOT_OFFER_ID` désignent le pilote. Il est inerte par défaut et protégé par les gardes de §1.5 ; l'armement reste une décision explicite du propriétaire.

---

## Partie 5 — Protection continue

### 5.1 Mesures déjà opérationnelles

| Mesure | Où | Fréquence |
|---|---|---|
| Lint + typecheck + 1553 tests | `.github/workflows/ci.yml` | Chaque push et PR |
| Audit des dépendances de production | `scripts/audit-prod.mjs` dans la CI | Chaque push et PR |
| Dependency Review (échoue sur high/critical) | `.github/workflows/dependency-review.yml` | Chaque PR |
| CodeQL JavaScript/TypeScript | `.github/workflows/codeql.yml` | Push, PR, hebdomadaire |
| Dependabot npm + GitHub Actions | `.github/dependabot.yml` | Hebdomadaire / mensuel |
| **Détection de secrets** | `scripts/secret-scan.mjs` dans la CI | Chaque push et PR (nouveau) |
| Politique de sécurité supervisée | `.github/SECURITY-AUTOMATION.md` | Permanent |
| Alertes Telegram (dépense fournisseur, blocage anti-abus, échec de livraison) | `src/lib/admin-security.ts`, `src/lib/delivery-queue.ts` | Événementiel |
| Sentry + tunnel `/monitoring` | `src/instrumentation*.ts` | Permanent |
| Sonde publique `/api/health` | `src/app/api/health/route.ts` | Permanent |
| Journal des événements de sécurité admin | `admin_security_events` | Événementiel |
| Sauvegardes | `.github/workflows/sauvegardes.yml`, scripts `backup:*` | Planifié |

### 5.2 Mesures recommandées (sans nouveau service payant)

1. **Protection de branche sur `main`** : exiger une PR, des reviews approbatrices et les contrôles CI obligatoires. C'est le levier le plus efficace et gratuit.
2. **GitHub secret scanning + push protection** : activer dans les paramètres du dépôt (gratuit pour les dépôts publics ; pour un dépôt privé, dépend de l'offre GitHub). Complète le script local.
3. **Vercel Preview obligatoire avant fusion** : vérifier la PR sur un aperçu, jamais directement en production.
4. **Rotation des secrets** : `SESSION_SECRET`, `TELEGRAM_WATCH_SECRET`, `NOWPAYMENTS_IPN_SECRET`, `FAZERCARDS_API_KEY`, `G2G_*`, `TELEGRAM_BOT_TOKEN`, `CRON_SECRET`, `DIGITAL_CODES_SECRET`. Documenter la date de la prochaine rotation.
5. **Revue trimestrielle des accès** : comptes Vercel, Neon, GitHub, FazerCards, G2G, NOWPayments, PayGate. Supprimer les accès inutilisés.
6. **Vérification des sauvegardes** : restaurer une sauvegarde dans un environnement de test au moins une fois par trimestre.
7. **Test de réaction à incident** : simuler une clé compromise et une livraison bloquée, mesurer le temps de containment.
8. **Migrations de la colonne `verified`** : `ensureSchema()` l'ajoute automatiquement au démarrage ; vérifier dans Neon après déploiement que la colonne existe.
9. **Suppression des anciens abonnements Telegram non vérifiés** : après quelques semaines, faire le ménage des lignes `verified = false` (aucune notification ne part déjà plus).
10. **Documenter la procédure de révocation d'urgence** : `revokeAllAdminSessions` + rotation `SESSION_SECRET` + coupure `FAZERCARDS_AUTO_DELIVERY` / `G2G_AUTO_DELIVERY`.

### 5.3 Limites de débit partagées : proposition

**Constat** : `src/lib/rate-limit.ts` stocke les compteurs en mémoire. Sur Vercel, chaque instance a sa propre mémoire : la limite est donc par instance. C'est suffisant pour bloquer un seul utilisateur, pas une attaque distribuée.

**Proposal progressive, sans service payant obligatoire**
1. **Court terme (aucun changement)** : conserver le limiteur mémoire. Il protège déjà contre les usages abusifs simples et ne dépend d'aucun service externe.
2. **Moyen terme si abus constaté** : introduire une interface `RateLimitStore` avec deux implémentations :
   - `MemoryRateLimitStore` (actuelle, repli) ;
   - `PostgresRateLimitStore` : table `rate_limits` avec `UPDATE … RETURNING` ou `INSERT … ON CONFLICT`. La base Neon est déjà présente, sans coût supplémentaire. Attention au volume : réserver aux routes sensibles (login, checkout, webhooks) et purge périodique.
3. **Alternative** : Upstash Redis (offre gratuite limitée) si le trafic justifie un store dédié. À n'ajouter que si les métriques montrent une saturation.

**Recommandation** : ne pas ajouter de dépendance maintenant. Mesurer d'abord le nombre de 429 et les pics par instance via les logs, puis décider.

### 5.4 Surveillance et limites

**Ce qui est surveillé**
- Erreurs applicatives : Sentry.
- État de la base et des passerelles : `/api/health`.
- Dépenses fournisseur et blocages anti-abus : alertes Telegram + journal admin.
- Échecs et dead letters de livraison : file persistante + Telegram.
- Vulnérabilités : Dependabot, Dependency Review, CodeQL, `audit-prod`.

**Ce qui n'est pas surveillé ou l'est partiellement**
- Les attaques distribuées (limite mémoire par instance).
- Les tentatives d'énumération de références (réponses 404 identiques, mais pas de compteur dédié).
- Le comportement anormal côté client (Sentry est un échantillon, pas une journalisation complète).
- Les accès à la base Neon directement (dépend des journaux Neon, non examinés ici).
- Les webhooks fournisseurs perdus avant d'atteindre l'application.

**Limites à assumer**
- Un audit statique ne prouve pas l'absence de vulnérabilité.
- Les tests automatisés ne remplacent pas un test d'intrusion.
- La sécurité dépend aussi des secrets Vercel, des accès GitHub et de la configuration Neon, qui n'ont pas été audités (aucun accès fourni).
- Un nouveau déploiement peut introduire une régression : la CI et la revue humaine restent obligatoires.

### 5.5 Procédure de réaction à incident (à conserver)

1. **Détecter** : alerte Telegram, Sentry, plainte client, comportement anormal.
2. **Contenir** :
   - révoquer les sessions admin (`/admin/login` → accès d'urgence) ;
   - couper `FAZERCARDS_AUTO_DELIVERY` et `G2G_AUTO_DELIVERY` ;
   - suspendre les paiements si nécessaire ;
   - changer les secrets compromis (Vercel → Environment Variables).
3. **Investiguer** : logs Vercel, Sentry, `admin_security_events`, `webhook_events`, `delivery_jobs`, commandes concernées.
4. **Limiter l'impact** : identifier les commandes livrées ou payées concernées, contacter les clients si des codes ont fuité.
5. **Corriger** : PR dédiée + tests + revue humaine, jamais de correctif direct en production.
6. **Communiquer** : informer le propriétaire, puis les clients si des données ont fuité.
7. **Tirer les leçons** : post-mortem, test de régression, mise à jour de ce rapport.

---

## Partie 6 — Validation

| Élément | État |
|---|---|
| **Branche** | `arena/befee22a-mon-site` |
| **Pull Request** | https://github.com/walidhamrit-blip/mon-site/pull/375 |
| **Dernier commit de code** | `47c3be8` (fusion de `main` `c16d472` + corrections de la revue). |
| **Mise à jour depuis `main`** | `main` `c16d472` fusionné dans la branche par `c8ab10c` ; les quatre commits de sécurité d'origine sont conservés. |
| **Contrôles CI** | **Tous verts** sur `47c3be8` : lint + typecheck + 1559 tests, audit des dépendances de production, détection de secrets, CodeQL, Dependency Review, analyse de bundle, SEO/Lighthouse. |
| **Déploiement Preview** | **Ready** — https://mon-site-git-arena-befee22a-mon-site-walid-website.vercel.app (déployé automatiquement par Vercel pour la PR). |
| **Fusion dans `main`** | **Aucune fusion effectuée.** |
| **Déploiement de production** | **Aucun déploiement de production déclenché.** |
| **Secrets de production** | **Aucune modification.** |
| **Données de production** | **Aucune lecture ni écriture.** |

### 6.1 Diff final de la PR

| Fichier | Nature du changement | Impact fonctionnel |
|---|---|---|
| `src/lib/telegram-watch-token.ts` | **Nouveau** : signature HMAC-SHA256 des liens Telegram | Aucun prix, aucune commande, aucun paiement |
| `src/lib/telegram-core.ts`, `src/lib/telegram-delivery.ts`, `src/app/api/telegram/webhook/route.ts` | Vérification du jeton, repli chat propriétaire, colonne `verified` | Aucun code envoyé à un abonnement non prouvé |
| `src/lib/digital-orders.ts`, `src/lib/fazercards-orders.ts` | Ajout du jeton signé aux liens Telegram | Aucune modification de prix, de montant, de statut ni de livraison |
| `src/db/schema.ts`, `src/db/index.ts` | Colonne `telegram_order_watches.verified` (défaut `false`) | Migration automatique additive |
| `src/app/api/covers/[slug]/route.ts` | Valeurs issues du catalogue, pas de cache pour un slug inconnu, débit limité | Aucun changement du catalogue ni des prix |
| `src/app/api/cron/*`, `src/lib/server-secret.ts` | Contrôle cron à temps constant, `?key=` refusé en production | Aucun changement des traitements planifiés |
| `src/app/api/webhooks/g2g/route.ts` | Commentaires corrigés pour décrire le chemin d'achat pilote conditionnel | **Aucun changement de comportement** |
| `scripts/secret-scan.mjs` | Détection PEM multiligne | Aucun impact applicatif |
| `scripts/secret-scan.test.mjs` | **Nouveau** : preuve de détection sans divulgation | Aucun impact applicatif |
| `scripts/security-audit-2026-12.test.mjs`, `scripts/telegram-watch-token.test.mjs` | Tests de réactivation et de configuration sans secret | Aucun impact applicatif |
| `package.json`, `.github/workflows/ci.yml` | Test de sécurité et balayage des secrets en CI | Aucun impact applicatif |
| `RAPPORT-AUDIT-SECURITE-NOKHBA.md` | Rapport complet | Document |

---

## Annexe — Ce que le propriétaire doit vérifier avant d'autoriser la fusion

1. **Ouvrir la PR** et vérifier que les contrôles CI sont verts.
2. **Vérifier l'aperçu Vercel** de la PR : page d'accueil, `/codes`, page de suivi, `/admin/login`.
3. **Confirmer le secret de signature Telegram en production** : `TELEGRAM_WATCH_SECRET` (recommandé) ou `SESSION_SECRET` à défaut. Il signe les liens Telegram ; `SESSION_SECRET` signe aussi les sessions admin. Sans aucun secret, seuls les chats ayant créé la commande peuvent activer les notifications (voir §3.1).
4. **Savoir qu'un clic sera nécessaire** : les clients ayant activé les notifications Telegram avant cette correction devront re-cliquer « Recevoir aussi le code sur Telegram » depuis leur page de suivi. Les nouveaux abonnements fonctionnent sans action.
5. **Ne pas fusionner sans avoir lu** les points 1 à 3 ci-dessus. La décision finale appartient exclusivement au propriétaire.

---

*Rapport établi le 9 décembre 2026. Aucune valeur de secret, donnée client ou information de paiement n'y figure.*
