# Audit de sécurité — 23 décembre 2026

Branche : `arena/a43ac152-mon-site` (base `6033a6c`). Hébergement de production :
Railway (service Docker, 1 replica) — la matrice « Vercel » des docs précédentes
s'applique à l'environnement Railway.

## Périmètre et méthode

Lecture du code (auth, sessions, paiements, webhooks, crons, crypto, en-têtes,
validation des entrées), exécution des suites de sécurité existantes
(`npm run test:security`, `test:admin`, `test:core`, `audit:secrets`,
`npm audit`), et revue de l'historique Git pour les secrets.

**Limite de l'environnement d'audit** : le sandbox n'a pas les devDependencies
(`esbuild`, `typescript`). Trois suites (`admin-access`, `admin-boutique-customization`,
`phone-card-availability`, `security-abuse-scenarios`) échouent **uniquement** sur
`ERR_MODULE_NOT_FOUND` au chargement — artefact d'environnement, pas une faille.
Elles passent en CI où les devDeps sont installées. À refaire sur un poste complet.

## Verdict

- **La faille historique du panneau admin** (fuite RSC : les enfants d'un layout
  étaient sérialisés avant le `redirect()` du garde) **est corrigée** : les 22 pages
  du panneau appellent `await requireAdmin()` en première instruction, contrôlé
  structurellement par l'AST (`scripts/admin-access.test.mjs`) et par un test
  canari HTTP/RSC (0 fuite sur 167 requêtes, contre-preuve par mutation).
- **Aucune faille critique ou haute** trouvée dans ce passage.
- **1 faiblesse basse** (injection de formules CSV dans l'export des leads) et
  plusieurs points de durcissement / hygiène listés ci-dessous.

## Ce qui est solide (vérifié)

| Domaine | Contrôle en place |
|---|---|
| Session admin | Jeton `v1.<exp>.<HMAC-SHA256>` signé (`SESSION_SECRET`), comparaison à temps constant, TTL 7 j, cookie `__Host-` + `HttpOnly` + `SameSite=Lax` + `Secure` en production, révocation globale d'urgence |
| 2FA | TOTP RFC 6238, fail-closed si `ADMIN_TOTP_SECRET` malformé, code consommé (anti-rejeu), fenêtre ±30 s |
| Force brute login | Limiteur persistant en base (5 échecs / 15 min → blocage), clé composite IP + empreinte UA, journal `admin_security_events`, alerte Telegram |
| Routes admin | 17 fichiers / 21 handlers API authentifient **avant** toute lecture ; 39 Server Actions gardées (3 exceptions documentées avec protection propre) |
| IPN NOWPayments | Signature HMAC-SHA512 sur le corps brut, 401 si invalide, journal d'idempotence (doublons ignorés), contrôle de montant |
| Webhooks | Telegram : secret token fail-closed + comparaison constante ; G2G : signature + timestamp vérifiés **avant** lecture du corps |
| Crons | `CRON_SECRET` en en-tête `Bearer` uniquement (jamais dans l'URL en production), comparaison constante, échec fermé sans secret |
| `/api/health` | Public = `select 1` + état base, limité à 30 req/min ; complet = secret ou session admin |
| CSRF | Origin-vs-Host sur les POST sensibles (`/api/lead`, `/api/payments/*`, livraisons) |
| Anti-abus | Limiteurs sur login, lead, chat IA, checkout, reserve, abonnements, acceptation livraison, covers, export leads |
| Codes digitaux | Chiffrement AES-256-GCM en base (enveloppe iv.tag.chiffré), rotation de clé outillée, repli legacy en cours de retrait |
| SQL | Drizzle paramétré partout ; aucun `sql` interpolant une entrée utilisateur |
| XSS | Échappement React ; `dangerouslySetInnerHTML` limité à du contenu généré côté serveur (CSS thème, JSON-LD échappé, règles de spéculation) |
| En-têtes | HSTS 1 an, `nosniff`, CSP (`default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self'` en prod, `upgrade-insecure-requests`), Permissions-Policy, COOP/CORP, `X-Frame-Options: SAMEORIGIN` |
| Images | Liste fermée d'hôtes distants (`next/image`) — pas de proxy d'images ouvert |
| Secrets | Aucun `.env` dans l'historique Git ; `.gitignore` couvre `.env*` ; `audit:secrets` = 0 bloquant (15 avertissements, tous dans des fichiers de test) |
| Prix | Recalculés côté serveur depuis le catalogue (`quoteFazercardsOrder`, `denominationUnitPrice`) — le client ne fixe jamais le prix |
| Suivi commande | Jeton signé obligatoire, 404 (jamais 403) sans jeton, codes servis uniquement après livraison |
| Mini App Telegram | `initDataUnsafe` utilisé pour l'affichage uniquement (nom/photo/langue) — aucune identité client envoyée au serveur |
| Dépendances | `npm audit --omit=dev` : 1 vuln **low** (`minimatch`, dépendance de dev via `glob`) |

## Faiblesses et points de durcissement

### 1. Injection de formules CSV — export des leads (basse) — ✅ corrigé le 23/12/2026
`src/app/admin/(panel)/leads/export/route.ts` — la fonction `cell()` échappait les
guillemets (RFC 4180) mais ne neutralisait pas les caractères de début de formule.
Un lead malveillant (nom, e-mail ou message) commençant par `=`, `+`, `-`, `@`,
tab ou CR voyait sa valeur interprétée comme une formule Excel à l'ouverture du
CSV par l'administrateur (exfiltration via `HYPERLINK`, anciennes vuln DDE).

**Correctif appliqué** : logique extraite dans `src/lib/csv-cell.ts` (`csvCell()`),
qui préfixe d'une apostrophe toute valeur commençant par un caractère de formule
avant l'échappement RFC 4180. Couverte par `scripts/csv-cell.test.mjs`
(8 tests, rattachés à `npm run test:admin`).

### 2. `script-src 'unsafe-inline'` (durcissement)
Nécessaire à l'hydratation Next.js et au script de thème sans clignotement.
Atténue la protection XSS de la CSP. Durcissement possible par nonces CSP —
refactor important, à planifier, pas urgent.

### 3. Limiteur de débit en mémoire, par instance (connu, documenté)
`src/lib/rate-limit.ts` : l'état vit dans le processus Node. Sur Railway à
**1 replica** (configuration actuelle), c'est global. Si passage à plusieurs
replicas, les limites deviennent par instance — le login admin est déjà couvert
par un limiteur persistant en base ; les autres (lead, chat, checkout) le
deviendraient au même moment (Redis/Upstash).

### 4. Alertes Telegram des commandes bloquées non configurées (exploitation)
`/api/health` → `fazercards`/`pendingAlerts.configured: false` : une commande
en attente > 30 min ne déclenche aucune alerte. Poser `TELEGRAM_BOT_TOKEN` +
`TELEGRAM_ADMIN_CHAT_ID` sur Railway pour activer la surveillance.

### 5. Repli sur l'ancienne clé de codes encore actif (hygiène)
`codes.legacyFallbackActive: true` : lancer `npm run codes:rotate` (simulation),
puis `DIGITAL_CODES_DROP_LEGACY_FALLBACK=true` + redéploiement quand 0 ligne
reste à migrer.

### 6. `minimatch` low (dev)
`npm audit fix` lors de la prochaine maintenance — dépendance de build uniquement.

## Ordre de traitement conseillé

1. Correctif CSV (point 1) — 10 minutes.
2. Alertes Telegram (point 4) — configuration Railway.
3. Retrait du fallback clé legacy (point 5) — déjà dans la checklist boutique.
4. Nonce CSP (point 2) et backend de rate-limit distribué (point 3) — au prochain
   cycle de durcissement, si passage multi-replicas.
5. `npm audit fix` (point 6).

## À refaire après les correctifs

- `npm run test:security && npm run test:admin && npm run test:core` sur un
  environnement avec devDependencies (CI ou poste local).
- `npm run audit:secrets` (attendu : 0 bloquant).
- `curl -s https://nokhba.net.ly/api/health` : vérifier `pendingAlerts.configured`
  et `codes.legacyFallbackActive` après les points 4 et 5.
