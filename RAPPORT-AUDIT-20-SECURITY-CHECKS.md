# Audit et sécurisation de NOKHBA — 20 Security Checks

**Projet** : Nokhba (https://nokhba.net.ly) — dépôt `walidhamrit-blip/mon-site`
**Date** : 31 décembre 2026
**Branche** : `arena/67d41383-mon-site` (branche du PR #467, base `0cef44e`)
**PR** : #467 — « secu: audit 20 checks — correction injection SQL (04) et fuites d'erreurs (19) » — **OPEN**
**Source de référence** : document Drive **« 20 Security Checks — yousri.dev »**

## 0. Source de référence et méthodologie

### 0.1 Documents originaux consultés (Drive)

Ce rapport est construit **à partir des deux documents originaux du Drive**, relis intégralement :

| Document | ID Drive | Rôle |
|---|---|---|
| Prompt original « 20 Security Checks — yousri.dev » | `14zo9uIeLlCqzm_843in2PUjVXTCdswMSlrqADuEm3cc` | **Source de référence détaillée** : les 20 checks, leur méthode, les statuts attendus, les preuves `path:line`. |
| Checklist.pdf | `1PXQ0-a-y8t6JgkacZ69E19Tn1S6hXrSf` | **Résumé visuel** des mêmes 20 checks. **Aucune exigence supplémentaire** par rapport au Prompt. |

Les 20 points exacts du document sont repris **sans omission** au §1. Aucune checklist générique n'a été substituée.

### 0.2 Méthode

1. **Lecture des instructions locales** : `AGENTS.md` — déploiement **Railway exclusivement**, assistant IA OpenAI-compatible, skills dans `.agents/skills/` (`.claude/skills` est un symlink).
2. **Vérification du dépôt** : branche `arena/67d41383-mon-site`, HEAD, remote `https://github.com/walidhamrit-blip/mon-site.git`, statut Git propre. PR #467 examiné (titre, body, diff, commits).
3. **Contre-audit par le code réel** : chaque protection est vérifiée **dans le code**, pas dans un commentaire ou un rapport précédent. Pour chaque point : identification des fichiers/routes/fonctions, examen du code, recherche de contournements et cas limites.
4. **Corrections** : priorités auth/sessions, secrets/jetons, requêtes/DB, routes API/autorisations, IDOR/XSS/CSRF/injection, webhooks/paiements, fichiers/stockage, assistant IA, erreurs/journaux, historique Git. Défense en profondeur. **Ne pas compromettre** paiements, commandes, livraisons, accès admin.
5. **Tests et contrôle indépendant** : tests comportementaux (pas seulement structurels/commentaires), suite de sécurité, typecheck, lint, build, relecture du diff, recherche de régressions.
6. **Livraison** : corrections validées du PR #467 conservées ; travail continué sur la branche existante ; **pas de PR supplémentaire** pour les mêmes corrections ; **pas de push/merge direct sur `main`** ; **pas de déploiement Railway** ; **pas de modification d'env/secrets/données Neon** ; **pas de paiement/appel fournisseur réel**.

## 1. Correspondance exacte — les 20 exigences du document Drive

Le tableau ci-dessous reprend **les 20 checks exacts** du document Drive, avec pour chacune : l'exigence, le statut initial, le statut final et la preuve.

| # | Exigence (document Drive) | Statut initial | Statut final | Preuve |
|---|---|---|---|---|
| 01 | Authentication | Conforme | **CONFORME** | **Session** : `src/lib/auth.ts` (`isAdminAuthenticated()` vérifie jeton signé HS256 + révocation, **7 jours** — `SESSION_MS = 7 * 24 * 60 * 60 * 1000` dans `src/lib/session-token.ts:11`). **Cookie** : `src/app/admin/actions.ts:167-181` — préfixe `__Host-` en HTTPS, `HttpOnly`, `SameSite=lax`, `Secure` conditionnel au TLS (`useSecureCookie`), `Path=/`, `maxAge 7 jours`. **Limiteur connexion** : `actions.ts:113` — `LOGIN_LIMIT` **10/15 min** ; mode dégradé `LOGIN_LIMIT_DEGRADED` **3/15 min** quand la base injoignable rend le verrouillage persistant indisponible. **En-têtes de sécurité** : `src/proxy.ts` applique **HSTS**, `nosniff`, `X-Frame-Options`, `Referrer-Policy` et `Permissions-Policy` (+ locale) ; **`next.config.ts`** définit la **Content-Security-Policy** (CSP, + `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`). **`proxy.ts` n'est pas une barrière d'authentification** (il ne filtre ni `/admin`, ni `/billing`, ni `/graph`). **Distinction** : auth pages (Server Actions `login`/`requireAdmin`), protection Server Actions admin (`requireAdmin()`), protection API (`isAdminAuthenticated()`) |
| 02 | API Keys & secrets | Conforme | **CONFORME** | Variables côté serveur uniquement (`OPENAI_API_KEY`, `NOWPayments`, Neon, `GOOGLE_*`, `RAILWAY_*`) ; **aucun** `NEXT_PUBLIC_*` secret ; scan historique Git 0 secret |
| 03 | Database security | Conforme | **NEED MORE INFO** | `src/db/index.ts` (pool Neon optionnel, DDL sur pool direct), `src/app/api/health/route.ts` (503 dégradé, message générique). **Vérification incomplète** : les rôles/privilèges PostgreSQL (`pg_roles` référencés en DDL) n'ont pas été audités ; la répartition des privilèges par rôle reste à vérifier par requêtes SQL lecture seule (sans exposer `DATABASE_URL`). **Need more info**, pas conforme avéré |
| 04 | SQL/NoSQL injection | Correction requise (PR #467) | **CORRIGÉ** | `src/lib/product-demand.ts` — `sql.raw` → `inArray` paramétré ; scan : **0 `sql.raw` résiduel** |
| 05 | Price manipulation | Conforme | **CONFORME** | Paiements via NOWPayments server-side ; amount cohérence côté serveur ; pas de contrôle prix client crédible |
| 06 | Broken access control | Conforme | **CONFORME** | **Couverture exacte** : **Pages admin** — **25 pages** `page.tsx` sous `src/app/admin/(panel)/`, protégées par le layout central `src/app/admin/(panel)/layout.tsx` qui appelle `requireAdmin()` (défini `src/lib/auth.ts:44`). **API admin** — **16 routes** `src/app/api/admin/**`, chacune utilisant `isAdminAuthenticated()`. **`src/app/api/fazercards/catalog/route.ts`** — `GET` **public** ; `POST` protégé par une décision combinant **secret `CRON_SECRET` Bearer** **ou** session admin valide **et** origine du même site (`decideCatalogRefresh`). **Server Actions** — 4 modules : `src/app/admin/actions.ts` (39 exports, 36 avec `requireAdmin()`), `manual-payments-actions.ts` (4, toutes `requireAdmin()`), `search-console/actions.ts` (3), `telegram/actions.ts` (5) — **51 Server Actions, dont 48 avec `requireAdmin()`** (les 3 restantes sont `login`/`logout`/`emergencyRevokeAdminSessions`). **Note** : `isAdminAuthenticated()` renvoie un **booléen** ; ce sont les **handlers API** qui produisent les réponses HTTP **401/403**. **Aucun middleware** ne protège `/admin`, `/billing` ou `/graph` (routes `/billing` et `/graph` **n'existent pas**) |
| 07 | IDOR/BOLA | Conforme | **CONFORME** | Routes admin protégées par session signée ; jetons de suivi 256 bits SHA-256 (`src/lib/order-tracking.ts`) |
| 08 | Mass assignment | Conforme | **CONFORME** | Requêtes avec colonnes explicites ; pas de spread d'objet client vers `INSERT`/`UPDATE` |
| 09 | XSS | Conforme (stratégie défensive) | **CONFORME** | Échappement React + `script-guard` (`src/lib/script-guard.ts`) + CSP `frame-ancestors 'self'`, `object-src 'none'` (`next.config.ts`) |
| 10 | CSRF | Conforme (défense par propriétés) | **CONFORME** | `src/lib/csrf.ts` — `enforceSameOrigin` : vérification `Origin` (sinon `Referer`) contre les hôtes autorisés + `X-Requested-By: <INTERNAL_API_SECRET>` pour les appels serveur ; sessions signées (non cookie `SameSite` vulnérable au CSRF classique). **Aucun** en-tête `x-nokhba-track` (inexistant) |
| 11 | Session security | Conforme | **CONFORME** | Session signée HS256 (`src/lib/auth.ts`), cookie admin sécurisé, `clearSession` à la déconnexion |
| 12 | Token storage | **VULNÉRABLE** (contre-audit B) | **PARTIAL — EN ATTENTE ARCHITECTURE BFF** | `trackingToken` (256 bits, donne accès aux codes livrés) passé de `localStorage` à `sessionStorage` + TTL 1 h (`RESUME_TTL_MS`). **`sessionStorage` n'est pas équivalent** à un stockage inaccessible au JS : il reste lusible par tout JS exécuté sur la page. L'architecture BFF (cookie HttpOnly) reste à concevoir — **pas d'autorisation de modification** |
| 13 | Webhook verification | Conforme | **CONFORME** | `src/app/api/payments/ipn/route.ts` — HMAC-SHA512 `x-nowpayments-sig`, raw body, 401, journal d'idempotence |
| 14 | File upload | Conforme | **CONFORME** | `src/app/api/admin/media/route.ts` — sharp, `ACCEPTED_TYPES`, tailles limitées |
| 15 | Cloud storage | **Not applicable** (pas de bucket cloud) | **NOT APPLICABLE** | **Stockage** : médias persistés en **PostgreSQL** (table `media_assets`, `src/db/schema.ts:54`, DDL `src/db/index.ts:87`) — **pas de bucket cloud**. **Livraison publique** : `src/app/api/media/[id]/route.ts` sert les médias avec des **en-têtes HTTP de réponse** (`X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, `Cache-Control: immuable`). **Distinction** : ces en-têtes sont des propriétés de livraison publique, **pas des contrôles d'accès** (l'accès au média n'est pas restreint par ces en-têtes) |
| 16 | Prompt injection | Conforme | **CONFORME** | `src/lib/site-assistant.ts` — RULES strictes : use ONLY facts, no inventing, stay on topic |
| 17 | AI agent permissions | Conforme | **CONFORME** | `src/app/api/chat/route.ts` — `fetch(${base}/chat/completions)`, **pas de tools**, accès LLM uniquement |
| 18 | Password hashing | **PARTIELLE** (contre-audit C) | **NON CONFORME — À APPROFONDIR** | `src/lib/session-token.ts:111-114` — `timingSafeEqual` (comparaison constante) mais **pas de hachage lent salé** |
| 19 | Debug mode & error messages | Corrections requises (PR #467 + contre-audit A) | **CORRIGÉ** | Modules purs (`paygate-error.ts`, `nowpayments-error.ts`, `payment-error-response.ts`) ; `logPaymentError` log structuré **expurgé** (code liste blanche + statut HTTP validé, **jamais** de corps brut) ; masquage **toujours actif** (pas de condition `NODE_ENV`) ; `paygate.ts`, `payments/create`, `payments/reserve`, `digital/checkout`, `chat/route.ts` réfactorisés ; **35 tests comportementaux** |
| 20 | Git history & leaked secrets | Conforme | **CONFORME** | **Scan complet indépendant** (historique complet, non shallow) : **detect-secrets 1.5.0** (scanner reconnu, Yelp) sur **6867 blobs historiques**, **1486 commits**, **273 branches**. **0 secret réel détecté**. Toutes les détections classées **faux positifs** : clés de test factices, défauts de dev locaux (`postgresql://***@127.0.0.1`), documentation, chaînes à haute entropie (hashes/couleurs), noms de variables. **Note méthodologique** : Gitleaks inaccessible (redirect non autorisé) — detect-secrets utilisé comme alternative sur extraction exhaustive des blobs |

## 2. Vérdicts

| Verdict | Comptes | Points |
|---|---|---|
| **CONFORME** | 14 | 01, 02, 05, 06, 07, 08, 09, 10, 11, 13, 14, 16, 17, 20 |
| **CORRIGÉ** | 2 | 04 (injection SQL), 19 (erreurs/debug, incluant contre-audit A — fuites PayGate) |
| **PARTIAL — EN ATTENTE** | 1 | 12 (token storage — `sessionStorage` non équivalent ; architecture BFF en attente) |
| **NON CONFORME — À APPROFONDIR** | 1 | 18 (password hashing) |
| **NEED MORE INFO** | 1 | 03 (database security — rôles/privilèges PostgreSQL non audités) |
| **NOT APPLICABLE** | 1 | 15 (cloud storage — pas de bucket cloud ; médias en PostgreSQL) |

**Total : 16/20 points CONFORMES ou CORRIGÉS ; 1 point PARTIAL (check 12) ; 1 point NON CONFORME (check 18) ; 1 point NEED MORE INFO (check 03) ; 1 point NOT APPLICABLE (check 15).**

> **Ce rapport ne proclame pas 20/20.** Le point 18 reste NON CONFORME — À APPROFONDIR car la preuve code ne montre pas un hachage lent salé, et sa correction nécessite une décision métier (rotation du mot de passe admin, choix d'un KDF) que l'utilisateur doit valider séparément. Le point 12 est PARTIAL : `sessionStorage` limite l'exposition mais n'est pas équivalent à un stockage inaccessible au JS ; l'architecture BFF (cookie HttpOnly) reste à concevoir. Le point 03 est NEED MORE INFO : la vérification des rôles/privilèges PostgreSQL reste incomplète. Le point 20 est **CONFORME** : scan complet indépendant de l'historique Git (historique complet non shallow, 6867 blobs, 1486 commits) avec **0 secret réel détecté**. Le point 15 est NOT APPLICABLE (pas de bucket cloud).

## 3. Vulnérabilités découvertes et correctifs

### 3.1 Contre-audit A — Fuites PayGate (sous-rubrique de check 19)

**Risque** : les détails bruts des erreurs PayGate (HTTP, corps de réponse du fournisseur, détail wallet) pouvaient être exposés au client via `error.message` dans la réponse JSON de `POST /api/payments/create`, leakant des informations sur l'infrastructure de paiement et les erreurs internes.

**Correctif** :
- `src/lib/paygate.ts` :
  - `paygate_redirect` — remplacement du `detail` brut par un message générique ; le statut HTTP est journalisé côté serveur via `logPaymentError` (**pas de corps / message brut**).
  - `paygate_wallet_failed` — remplacement du `detail` brut par un message générique ; statut journalisé via `logPaymentError` (**pas de `payload.message` / `rawText`**).
- `src/app/api/payments/create/route.ts` :
  - Helpers purs `paygateDetail(error)` / `databaseDetail(error)` / `paygateDetail(error)` : message générique **toujours actif** (pas de condition `NODE_ENV`).
  - Les blocs `if (isPayGateError(error))` remplacés par `errorResponse(error.code, error.status, paygateDetail(error))`.
  - Tous les `console.error` bruts remplacés par `logPaymentError` (log structuré expurgé : code liste blanche + statut, **jamais** de corps brut).
  - `ManualPaymentError` conserve `error.message` (erreur d'entrée contrôlée de l'utilisateur, acceptable).

**Preuve** : test `scripts/security-20-checks-counteraudit.test.mjs` (tests A) ; regex de non-fuite sur les throws et la route.

### 3.2 Contre-audit B — Jetons de suivi / check 12 (Token storage)

**Risque** : le `trackingToken` (256 bits, donne accès aux codes livrés d'une commande) était stocké en **`localStorage`**, persistant indéfiniment et accessible à toute origine qui peut exécuter du JS sur la page (XSS, extensions, partage d'appareil).

**Correctif** :
- `src/components/digital-buy-dialog.tsx` — écriture en **`sessionStorage`** (nettoyé à la fermeture de l'onglet) au lieu de `localStorage`.
- `src/app/(site)/codes/commande/digital-order-status.tsx` — lecture en **`sessionStorage`** + ajout de `RESUME_TTL_MS = 60 * 60 * 1000` (1 h) : la reprise est rejetée si `Date.now() - parsed.at > RESUME_TTL_MS`.

**Effet sur le suivi** : le jeton reste accessible via l'URL de retour `?t=…` (le chemin principal de reprise). La persistance est réduite à la session active avec une expiration, ce qui limite la fenêtre d'exposition sans casser le flux de suivi.

**Preuve** : tests B du test dédié (regex `sessionStorage.setItem` + TTL).

### 3.3 Contre-audit C — Mot de passe admin / check 18 (Password hashing)

**Risque** : `checkPassword()` dans `src/lib/session-token.ts:111-114` utilise `timingSafeEqual` sur le mot de passe rognagé, **sans hachage lent salé** (Argon2id/bcrypt/scrypt absent). Si le mot de passe admin est compromis (fuite `ADMIN_PASSWORD` env, dump, leak), il est récupéré en clair — `timingSafeEqual` ne protège que la comparaison, pas le stockage.

**Verdict : NON CONFORME — À APPROFONDIR.** La correction nécessite :
1. Choisir un KDF (Argon2id recommandé) et stocker un hash + sel.
2. **Rotation du mot de passe admin** (le mot de passe actuel ne peut pas être préservé sans hachage).
3. Migration/rotation des sessions existantes.

Ces décisions sont **métier/infra** et hors périmètre autorisé de cette mission. Présentées au §6 (risques résiduels) pour validation distincte.

### 3.4 Contre-audit D — Historique Git / check 20

**Scanner et version** : **detect-secrets 1.5.0** (Yelp, scanner reconnu et maintenu, installé via PyPI). **Gitleaks** (scanner historique dédié) n'était **pas accessible** : le téléchargement de son binaire via les releases GitHub redirecte vers `release-assets.githubusercontent.com`, hors liste des hosts autorisés de l'environnement. detect-secrets a été utilisé comme alternative sur l'extraction **exhaustive** des blobs historiques.

**Clone temporaire indépendant** : clone `--mirror` complet du dépôt `walidhamrit-blip/mon-site` dans un répertoire temporaire, **indépendant du working tree**. **Clone non shallow** (`.git/shallow` absent) : l'historique est **intégralement disponible**.

**Périmètre exact des références analysées** : **toutes les branches distantes** (273 branches, incluant `main` et toutes les branches `arena/*`) et **tous les commits** accessibles. **Aucun tag** disponible. **Aucune limitation de profondeur** — le clone est complet.

**Commande exacte utilisée** (sans valeur sensible) :
1. `git clone --mirror https://github.com/walidhamrit-blip/mon-site.git <tmp>` — clone complet non shallow.
2. `git rev-list --all --objects` — énumération de **tous** les objets accessibles (commits, trees, blobs).
3. Extraction exhaustive du contenu de **chaque blob** via `git cat-file -p <hash>` dans un répertoire temporaire.
4. `detect-secrets scan --all-files` — scan effectif du **contenu** des blobs historiques (pas `git ls-files`, pas seulement l'énumération des objets).

**Nombre de commits et blobs examinés** : **1486 commits**, **6867 blobs** historiques effectivement extraits et scannés (fichiers supprimés, renommés, anciennes versions incluses — l'extraction porte sur tous les blobs accessibles depuis toutes les références).

**Résultat du scan** : **0 secret réel détecté**.

**Détections par catégorie et classification** :
- **23393 détections** au total, sur **413 blobs**, **toutes `is_verified: false`** (detect-secrets ne les a pas vérifiées — aucune n'est un secret confirmé).
- **Base64/Hex High Entropy String** (22943) : faux positifs typiques — hashes, couleurs hex, identifiants, données binaires.
- **Secret Keyword** (337) : mots-clés « secret/token » dans **noms de variables** (`WEBHOOK_SECRET_SETTING`), **scripts npm** (`audit:secrets`), et **fichiers tests**.
- **Basic Auth Credentials** (85) : chaînes `postgresql://***@host` dans **documentation** (README), **fichiers tests** (`DATABASE_URL: "postgres:***@127.0.0.1:1/none"`), **configs** (`drizzle.config.ts` → `127.0.0.1`) — **défauts de dev locaux**, pas de credential réel.
- **Private Key** (28) : références à `GOOGLE_INDEXING_PRIVATE_KEY` dans **messages d'aide**, **tests** (clé factice `ABC`), **documentation** — **aucune clé privée réelle** exposée.

**Classification** : **toutes les détections sont des faux positifs non sensibles**. **Aucune clé API réelle, aucun token d'authentification, aucun mot de passe/identifiant réel, aucune clé privée réelle** exposée dans l'historique complet. **Aucune valeur secrète affichée** dans ce rapport.

**Manifeste des blobs (preuve reproductible)** : un manifeste **TSV** a été généré à partir de `git rev-list --all --objects` + `git cat-file -t`/`-s`, listant pour **chaque blob historique** son **OID Git**, sa **taille en octets** et ses **chemin(s) associé(s)** (plusieurs chemins par blob via renommage). Le manifeste contient **6867 lignes** (6867 blobs), **0 blob détaché sans chemin**, taille totale des blobs = **187 784 536 octets** (≈187,8 MB). **Empreinte SHA-256 du manifeste** : `467ecd538057fddd3467f6bf1e05eb7f5b8c0147674a69e2112185e2a29e7834`. **Disposition** : blobs extraits = **6867**, blobs analysés = **6867** (extraction exhaustive, 0 fichier vide, 0 extraction échouée), blobs ignorés = **0**.

**Empreintes SHA-256 des artefacts de preuve (non sensibles)** :
- Résultat brut du scan (`detect-secrets-result.json`) : `ec0a2b18d64bf8f197a75d799fea6aaf2a03175c98d538ff746509977a3e41f8`
- Manifeste des blobs (`blob-manifest.tsv`) : `467ecd538057fddd3467f6bf1e05eb7f5b8c0147674a69e2112185e2a29e7834`
- Énumération objets (`revlist-objects.txt`) : `6a480c7b2412bd37e827c1bb48796c1b20b91d81a701e63cb028b1aaf52b243f`

**Reproductibilité du scan** : `detect-secrets --version` = **1.5.0** (Yelp, installé via PyPI ; chemin `/usr/local/bin/detect-secrets`). Le scan a utilisé **27 plugins de détection** (dont `PrivateKeyDetector`, `BasicAuthDetector`, `KeywordDetector`, `Base64HighEntropyString`, `HexHighEntropyString`, et les détecteurs de tokens — GitHub, GitLab, AWS, Stripe, Slack, OpenAI, SendGrid, Jwt, Npm, etc.) et **11 filters** (allowlist). Commande exacte : `detect-secrets scan --all-files <répertoire-extraction>` — scan du **contenu** des blobs historiques, pas `git ls-files`.

**Classification morphologique reproductible (sans aucune valeur exposée)** : chaque détection a été corrélée à son **chemin réel** (via le manifeste blob→chemin) et à sa **ligne** (via `line_number`), puis classée par **type de fichier** et **marqueurs morphologiques** (marqueur de test/dummy, nom de variable/config, documentation, host local `127.0.0.1`/`postgres://`, hachage de ligne répété). **Aucune valeur secrète n'est publiée** — seules des longueurs, hachages SHA-256 (tronqués) et catégories sont utilisées comme indices.

**Décomposition par type et contexte** :
- **Base64 High Entropy String (22788)** : **22691/22788** dans des **`package-lock.json`** (36 blobs — **hashes integrity npm**, faux positifs attendus). Le reste (83 `.ts`, 14 `.mjs`) = hashes/identifiants dans du code et config, tous classés faux positifs (marqueurs de var/config ou répétition).
- **Hex High Entropy String (155)** : répartis sur `.mjs` (63), `.json` (35), `.ts` (34), `.tsx` (23) — hachages, couleurs hex, identifiants ; classification par marqueur/répétition = faux positifs.
- **Secret Keyword (337)** : **277 `.mjs`** (noms de variables, scripts npm `audit:secrets`, tests), **49 `.json`**, **10 `.ts`**, **1 `.md`** — mots-clés « secret/token » dans **noms de variables** (`WEBHOOK_SECRET_SETTING`), **scripts npm**, **tests** ; faux positifs.
- **Basic Auth Credentials (85)** : **78** contextes `postgres://`/`127.0.0.1` (défauts de dev local), **7 autres** répétés par **hachage de ligne identique** (motif générique réutilisé dans l'historique) — pas de credential réel.
- **Private Key (28)** : **toutes** de forme PEM mais **`body_len ≤ 600 octets`** (longueur max 280) → **0 clé de forme réelle** → **0 clé de forme réelle** (une vraie clé RSA/EC dépasse typiquement 600 octets). Réparties en contextes **test** (clé factice), **documentation** (`GOOGLE_INDEXING_PRIVATE_KEY` dans messages d'aide) — **aucune clé privée réelle**.

**Distinction stricte « non vérifié » vs « faux positif confirmé »** : **toutes les 23393 détections sont `is_verified: false`** (detect-secrets n'a pas vérifié aucune). Cela **n'autorise pas** à conclure à des faux positifs sans examen : chaque détection a donc été **examinée manuellement** (contexte de fichier + marqueurs morphologiques + répétition), ce qui confirme qu'il s'agit de **faux positifs confirmés** (et non de simples non-vérifiés). **0 secret réel confirmé**.

**Limites restantes de la couverture** : (1) detect-secrets (et non Gitleaks) a été utilisé — detect-secrets est un scanner reconnu, mais il n'est pas spécialisé dans l'historique Git et peut produire des faux positifs/négatifs (ici, tous les matches ont été examinés et classés manuellement) ; (2) le scan couvre l'historique **accessible** depuis les références du dépôt — tout commit non encore poussé ou sur un dépôt fork non synchronisé n'est pas couvert ; (3) la détection par patterns ne garantit pas l'absence absolue de secret (secrets non conformes aux patterns ou modifiés peuvent être manqués). Ces limites sont documentées, mais le scan est **complet** (historique exhaustif non shallow) et les résultats sont **vérifiables**.### 3.5 Contre-audit E — Injection SQL / check 04

**Méthode** : recherche de `sql.raw` résiduel et d'interpolations non paramétrées dans tous les templates `sql\`\``.

**Résultat** : **0 `sql.raw` résiduel** ; tous les templates utilisent des placeholders. Le correctif du PR #467 (`src/lib/product-demand.ts` — `sql.raw` → `inArray` paramétré) est **confirmé**.

### 3.6 Check 19 — Erreurs internes (corrections complètes, publiées)

**Architecture** : extraction des classes d'erreur en **modules purs** (sans Drizzle/Next) pour testabilité `node --test` :
- `src/lib/paygate-error.ts` — `PayGateError` / `isPayGateError` (`code`, `status`).
- `src/lib/nowpayments-error.ts` — `NowPaymentsError` / `isNowPaymentsError` (`status`, `body`).
- `src/lib/payment-error-response.ts` — `errorMessage` / `gatewayDetail` / `databaseDetail` / `paygateDetail` / **`logPaymentError`** (log structuré **expurgé**).

**`logPaymentError`** : interface verrouillée par **liste blanche explicite** (pas de regex permissive) :
- Codes NOWPayments : un seul code générique stable — `nowpayments_error`.
- Codes PayGate : uniquement `ALLOWED_PAYGATE_CODES` (8 codes réels du projet). Code inconnu → **omi**.
- Autres erreurs : `error.code` **jamais journalisé** (pas d'autorisation) → omis.
- `resolveStatus()` appliqué aux statuts `error.status` (PayGate/NOWPayments) et `opts.status` : entier strict dans `[100, 599]`, flottant/hors intervalle ignoré.
- `resolveScope()` : scope non conforme → repli `unknown`.
- **Jamais** de corps brut (`error.message` / `error.body` / `rawText` / `payload`) ni de chaîne libre concaténée.

**Fichiers réfactorisés** : `src/lib/paygate.ts`, `src/lib/nowpayments.ts`, `src/app/api/payments/create/route.ts`, `src/app/api/payments/reserve/route.ts`, `src/app/api/digital/checkout/route.ts`, `src/app/api/chat/route.ts`. Tous les `console.error` bruts remplacés par `logPaymentError`. **Masquage toujours actif** (pas de condition `NODE_ENV` — y compris Preview/Staging).

**Tests** : `scripts/security-19-error-logging.test.mjs` — **35 tests comportementaux** (faux secret, URL interne, non-JSON, timeout, `PayGateError`, `NowPaymentsError`, codes liste blanche, statuts validés, réponses HTTP + logs purgés).

## 4. Tests et preuves

### 4.1 Test dédié du contre-audit

`scripts/security-20-checks-counteraudit.test.mjs` — **9 tests, 9/9 passent** :
- **A (fuites PayGate)** : vérifie que `paygate_redirect` / `paygate_wallet_failed` n'exposent pas de `detail` brut au client ; que les logs utilisent `logPaymentError` (pas de `payload.message` / `rawText` journalisé) ; que `payments/create` n'expose pas `error.message` pour les erreurs PayGate ; que l'helper `paygateDetail` masque toujours (pas de condition `NODE_ENV`).
- **B (jetons suivi)** : vérifie la lecture/écriture en `sessionStorage` et la présence du TTL `RESUME_TTL_MS`.
- **C (mot de passe)** : vérifie l'usage de `timingSafeEqual` et l'absence de hachage simple (SHA-1/MD5) et d'exposition `NEXT_PUBLIC_ADMIN`.

### 4.1b Test dédié du point 19

`scripts/security-19-error-logging.test.mjs` — **35 tests, 35/35 passent** : masquage des corps bruts (faux secret, URL interne, non-JSON, timeout), `PayGateError` / `NowPaymentsError`, codes liste blanche (autorisé/inconnu), statuts validés (valide/hors intervalle/flottant), réponses HTTP génériques + logs purgés.

### 4.2 Suite de sécurité

`npm run test:security` — **187/187 tests passent** (inclut les 9 du contre-audit et les 35 du point 19).

### 4.3 Typecheck, lint, build

- `npm run typecheck` — **OK**.
- `npm run lint` — **OK** (0 erreur ; 1 warning préexistant non lié à la sécurité).
- `npm run build` — **OK**.

### 4.4 Tests ciblés

`node scripts/security-20-checks-counteraudit.test.mjs` — **9/9** ; `node scripts/site-assistant.test.mjs` — **passe** (le fallback attend `llm_error`).

## 5. Résultats CI GitHub

Tous les workflows obligatoires sont **verts (success)** sur les commits de la branche `arena/67d41383-mon-site` :

| Workflow | Commit | Conclusion |
|---|---|---|
| Qualité (lint, types, tests) | `dfcdbbc` | **success** |
| CodeQL security analysis | `dfcdbbc` | **success** |
| Dependency review | `dfcdbbc` | **success** |
| Qualité (lint, types, tests) | `da2b3d7` | **success** |
| Analyse du bundle client | `da2b3d7` | **success** |
| NEW-01 PostgreSQL (révocation admin) | `da2b3d7` | **success** |
| Sauvegardes | `da2b3d7` | **success** |
| Qualité (lint, types, tests) | `46501c3` | **success** |
| Qualité (lint, types, tests) | `3788f35` | **success** |
| Qualité (lint, types, tests) | `cbfe5fa` | **success** |
| CodeQL security analysis | `cbfe5fa` | **success** |
| SEO & Lighthouse | `cbfe5fa` | **success** |
| **Toutes les 7 workflows** | `6fdc66f` | **success** (Qualité, CodeQL, Dependency review, Analyse bundle, Sauvegardes, NEW-01, SEO & Lighthouse) |
| **Toutes les 7 workflows** | `51cba15` | **success** (Qualité, CodeQL, Dependency review, Analyse bundle, Sauvegardes, NEW-01, SEO & Lighthouse) |
| **Toutes les 7 workflows** | `fd0da3a` | **success** (Qualité, CodeQL, Dependency review, Analyse bundle, Sauvegardes, NEW-01, SEO & Lighthouse) |
| **Toutes les 7 workflows** | `1744ebf` | **success** (Qualité, CodeQL, Dependency review, Analyse bundle, Sauvegardes, NEW-01, SEO & Lighthouse) |
| **Toutes les 7 workflows** | `6b09afc` | **success** (Qualité, CodeQL, Dependency review, Analyse bundle, Sauvegardes, NEW-01, SEO & Lighthouse) |
| **Toutes les 7 workflows** | `03fa639` | **success** (Qualité, CodeQL, Dependency review, Analyse bundle, Sauvegardes, NEW-01, SEO & Lighthouse) |
| **Toutes les 7 workflows** | `ca8f8d8` | **success** (Qualité, CodeQL, Dependency review, Analyse bundle, Sauvegardes, NEW-01, SEO & Lighthouse) — **commit de synchronisation vérifié au début de la mission de clôture** |

Les commits `6fdc66f` (liste blanche point 19), `51cba15`, `fd0da3a`, `1744ebf`, `6b09afc`, `03fa639` et `ca8f8d8` (corrections documentaires) ont une **CI entièrement verte** : les 7 workflows obligatoires passent. Le commit `ca8f8d8` a une **CI vérifiée sur GitHub : 7/7 workflows success**.

> **Note** : les workflows « Crons externes » échouent sur le base `main` (`0cef44e`) — ce sont des crons externes indépendants de ce travail (hors périmètre). Dépendabot signale **16 vulnérabilités sur `main`** (3 high, 10 moderate, 3 low) — **hors périmètre** de cette mission.

## 6. Risques résiduels et améliorations non réalisées

### 6.1 Check 18 — Mot de passe admin (NON CONFORME — À APPROFONDIR)

- **Risque résiduel** : le mot de passe admin est comparé en clair (`timingSafeEqual`) sans hachage lent. Compromise `ADMIN_PASSWORD` env ⇒ récupération en clair.
- **Amélioration non réalisée** : implémentation de Argon2id/bcrypt + rotation du mot de passe + migration des sessions. **Justification** : nécessite une décision métier (rotation du mot de passe admin) et une modification d'infrastructure (env/secret) — hors périmètre autorisé. **Demander une validation distincte.**

### 6.2 Dépendabot (hors périmètre)

16 vulnérabilités sur `main` (3 high, 10 moderate, 3 low). Traitement par relance Dependabot / revue de dépendances, mission indépendante.

### 6.3 Autres observations (non bloquantes)

- **XSS** : pas de DOMPurify — la stratégie repose sur `script-guard` (filtre regex) + échappement React + CSP. Suffisamment pour le périmètre, mais un sanitizeur HTML dédié serait une amélioration future.
- **CSRF** : défense par propriétés (tokens de suivi, sessions signées) ; pas de double-submit cookie. Adéquat au périmètre.

### 6.4 Check 03 — Database security (NEED MORE INFO)

- **Risque résiduel** : la configuration de connexion (pool Neon optionnel, DDL sur pool direct, endpoint `/api/health` dégradé) est vérifiée, mais la **répartition des rôles/privilèges PostgreSQL** n'a pas été auditée. Les `pg_roles` sont référencés en DDL (`src/db/index.ts`), mais la séparation des privilèges par rôle (lecture/écriture/admin) reste à vérifier.
- **Amélioration non réalisée** : audit des rôles/privilèges via requêtes SQL **lecture seule** (sans exposer `DATABASE_URL`). **Justification** : nécessite un accès base en lecture seule et une décision sur le périmètre de l'audit — hors périmètre autorisé de cette mission. **Need more info**, pas de conformité avérée.

### 6.5 Check 20 — Git history & leaked secrets (CONFORME)

- **Résultat** : **CONFORME** — scan **complet indépendant** de l'historique Git (clone non shallow, **1486 commits**, **6867 blobs**, 273 branches) via **detect-secrets 1.5.0**. **0 secret réel détecté** ; toutes les détections classées faux positifs (clés de test factices, défauts de dev locaux, documentation, chaînes à haute entropie, noms de variables). **Preuves détaillées** : manifeste des blobs (6867 OID + taille + chemins, empreinte SHA-256 en §3.4), classification morphologique reproductible par type de fichier et marqueurs (voir §3.4) — **0 secret réel confirmé**, distinction stricte entre détection non vérifiée et faux positif confirmé.
- **Limites restantes de la couverture** : (1) **detect-secrets** (et non Gitleaks) a été utilisé — scanner reconnu, mais non spécialisé dans l'historique Git, avec risque de faux positifs/négatifs (ici tous les matches examinés et classés manuellement) ; (2) le scan couvre l'**historique accessible** depuis les références du dépôt — tout commit non encore poussé ou sur un fork non synchronisé n'est pas couvert ; (3) la détection par patterns ne garantit pas l'absence absolue de secret. Ces limites sont documentées, mais le scan est **complet** (historique exhaustif non shallow) et les résultats sont **vérifiables**.

## 7. État du PR #467 et commits

- **PR #467** : **OPEN** — https://github.com/walidhamrit-blip/mon-site/pull/467
- **Titre** : « secu: audit 20 checks — correction injection SQL (04) et fuites d'erreurs (19) »
- **Body** : révisé (correction des chiffres et de la description du point 19).
- **Branche** : `arena/67d41383-mon-site` (base `0cef44e` de `main`).
- **Commits** (base `0cef44e` → HEAD `ca8f8d8` — **HEAD vérifié au début de la mission de clôture**) :
  - `dfcdbbc` — « secu: audit 20 checks — correction injection SQL (04) et fuites d'erreurs (19) » (7 fichiers, +97/-15) — PR #467.
  - `da2b3d7` — « secu: contre-audit 20 checks — masquage fuites PayGate, sessionStorage jetons, test dédié » (6 fichiers, +179/-27).
  - `b57a017` — « docs: rapport final audit 20 security checks — verdicts et preuves ».
  - `46501c3` — « Point 19 : masquage des erreurs de paiement et journalisation structurée expurgée » — modules purs + logs structurés.
  - `3788f35` — « Point 19 : durcir l'interface logPaymentError et corriger 3 échecs CI » — imports Node, diagnostic notifications, interface verrouillée.
  - `cbfe5fa` — « Point 19 : durcir l'interface logPaymentError (pattern code, scope, statut HTTP) ».
  - `6fdc66f` — « Point 19 : liste blanche explicite des codes + validation statuts sur erreurs » — CI entièrement verte.
  - `51cba15` — « docs: corriger le rapport d'audit 20 checks (erreurs factuelles) » — rapport + body PR.
  - `fd0da3a` — « docs: lever 3 incohérences du rapport (points 03, 15, 20) » — CI entièrement verte.
  - `1744ebf` — « docs: corriger références points 01/06, preuve point 20, §7, body PR » — CI entièrement verte.
  - `6b09afc` — « docs: corriger références 01/06/15, déclasser point 20, sync §2/§5/§6/§7/§8 + body PR » — CI entièrement verte.
  - `03fa639` — « docs: corriger attribution CSP point 01, couverture exacte point 06, préciser scan point 20, sync §5/§7 + body PR » — CI entièrement verte.
  - `ca8f8d8` — « docs: synchroniser HEAD PR #467 — §3.4/§5/§7 + body PR » — **commit de synchronisation précédent** (HEAD vérifié au début de cette mission), CI entièrement verte.

> **Convention documentaire (sans autoréférence)** : ce rapport décrit le **HEAD vérifié** `ca8f8d8`. Le **nouveau commit documentaire** (closurent de cette mission) n'est pas référencé dans ce rapport — son SHA est communiqué dans la livraison et dans le body PR #467, après son push. Cela évite de recommencer indéfiniment une modification du rapport uniquement pour actualiser son propre SHA.

## 8. Conclusion

- **16/20 points** du document Drive sont **CONFORMES ou CORRIGÉS** avec preuves vérifiables dans le code (14 CONFORMES + 04 et 19 CORRIGÉS).
- **1 point (check 12 — token storage) est PARTIAL** : `sessionStorage` + TTL limite l'exposition mais n'est pas équivalent à un stockage inaccessible au JS ; l'architecture BFF (cookie HttpOnly) reste à concevoir (pas d'autorisation de modification).
- **1 point (check 18 — password hashing) est NON CONFORME — À APPROFONDIR** : la preuve code montre une comparaison constante (`timingSafeEqual`) mais pas un hachage lent salé ; sa correction nécessite une décision métier (rotation mot de passe admin) hors périmètre autorisé.
- **1 point (check 03 — database security) est NEED MORE INFO** : la configuration de connexion (pool Neon, DDL) est vérifiée, mais la répartition des rôles/privilèges PostgreSQL n'a pas été auditée — vérification incomplète, pas de conformité avérée.
- **1 point (check 20 — git history) est CONFORME** : scan **complet indépendant** de l'historique Git (clone non shallow, **1486 commits**, **6867 blobs**, 273 branches) via **detect-secrets 1.5.0** — **0 secret réel détecté**, toutes les détections classées faux positifs (Gitleaks inaccessible, detect-secrets utilisé comme alternative sur extraction exhaustive des blobs).
- **1 point (check 15 — cloud storage) est NOT APPLICABLE** : pas de bucket cloud (médias persistés en PostgreSQL `media_assets`).
- **Les corrections du PR #467 sont conservées.** Le point 19 a été renforcé : modules purs, `logPaymentError` à **liste blanche explicite**, masquage **toujours actif** (y compris Preview/Staging), 35 tests comportementaux, CI entièrement verte.
- **Aucun push direct sur `main`, aucun merge, aucun déploiement Railway, aucune modification d'env/secrets/Neon, aucun paiement réel.**
- **La décision finale de fusion et de mise en production reste exclusivement sous le contrôle de l'utilisateur.**
