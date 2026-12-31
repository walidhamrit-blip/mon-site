# Audit de sécurité — 20 points de contrôle (dossier « 20 Security Checks — yousri.dev»)

Date : 2026-12-31 · Branche : `arena/67d41383-mon-site` · Base : `0cef44e`

Source : dossier Google Drive « 20 Security Checks — yousri.dev »
(`20 Security Checks — Checklist.pdf` + `20 Security Checks — Prompt`).

## Synthèse

Le site Nokhba est **déjà très bien consolidé** : la majorité des 20 points sont
cochés ✅ (authentification, secrets, base, injection, prix, contrôle d'accès,
IDOR, assignment massif, XSS, CSRF, sessions, webhooks, uploads, stockage,
injection de prompt, permissions IA, hachage, git).

L'audit a conduit à **4 correctifs ciblés** sur les points 04 (injection SQL)
et 19 (fuites d'erreurs vers les clients) :

1. `src/lib/product-demand.ts` — `sql.raw()` remplacé par `inArray()` paramétré.
2. `src/app/api/chat/route.ts` — détail brut d'erreur LLM retiré de la réponse client.
3. `src/app/api/digital/checkout/route.ts` + `src/app/api/payments/create/route.ts`
   + `src/lib/paygate.ts` — messages bruts de passerelle / base / réseau remplacés
   par des messages génériques en production.

## Tableau des 20 points

| # | Point | Statut | Risque | Preuves (path:line) | Correctif / Action |
|---|-------|--------|--------|---------------------|--------------------|
| 01 | Authentication | ✅ | — | `src/lib/session-token.ts:52-100` (jetons HMAC-SHA256, exp 7j), `src/app/admin/actions.ts:113-172` (limite + verrouillage persistant, TOTP, cookie `__Host-`) | Aucun — solide |
| 02 | API keys & secrets | ✅ | — | Aucun `NEXT_PUBLIC` sensible (`src/lib/*`) ; `scripts/secret-scan.mjs` = 0 bloquant, 17 avertissements tous tests/docs ; `.env` non suivi | Aucun |
| 03 | Database security | ✅ | — | `src/db/index.ts` (`DATABASE_URL` requis), `src/app/api/health/route.ts` (diagnostics bloqués + chaînes de connexion effacées) | Aucun |
| 04 | SQL / NoSQL injection | ✅→corrigé | Critical→éliminé | `src/lib/product-demand.ts:38` (ancien `sql.raw` ARRAY) | **Corrigé** : `inArray(digitalOrders.status, [...])` paramétré — aucune interpolation |
| 05 | Price manipulation | ✅ | — | `src/app/api/payments/create/route.ts:277` et `:750` (montant recalculé côté serveur), `src/app/api/fazercards/checkout/route.ts` (devis recalculé) | Aucun |
| 06 | Broken access control | ✅ | — | Toutes les routes `/api/admin/*` appellent `isAdminAuthenticated()` ; routes `/api/cron/*` appellent `hasCronSecret()` | Aucun |
| 07 | IDOR / BOLA | ✅ | — | `src/lib/order-tracking.ts` (jetons 256-bit, empreinte SHA-256, comparaison constante, 404 si refusé) ; routes `orders/[ref]` | Aucun |
| 08 | Mass assignment | ✅ | — | `src/app/admin/actions.ts` + `src/lib/validation.ts` — champs explicites, aucun assignation en bloc du corps | Aucun |
| 09 | XSS | ✅ | — | `dangerouslySetInnerHTML` limité au CSS thème + JSON-LD (`<` échappé, `src/components/json-ld.tsx:10`) ; filtre `src/lib/script-guard.ts` sur toutes les entrées publiques | Aucun |
| 10 | CSRF | ✅ | — | `src/lib/csrf.ts` `enforceSameOrigin` sur tous les POST sensibles (lead, checkout, payments, subscriptions, chat, admin, deliveries) ; seuls les webhooks externes (vérifiés par signature) en sont exempts | Aucun |
| 11 | Session security | ✅ | — | Cookie `__Host-` HttpOnly/Secure/SameSite=Lax (`src/app/admin/actions.ts:160-172`) ; révocation globale + par session (`src/lib/admin-security.ts:184-238`) | Aucun |
| 12 | Token storage | ✅ | — | Aucun jeton d'auth en `localStorage` (cookie HttpOnly) ; `localStorage` = préférences non sensibles + jeton de suivi de commande | Aucun |
| 13 | Webhook verification | ✅ | — | `src/app/api/payments/ipn/route.ts` (HMAC-SHA512 avant parse + idempotence), `paygate/callback` (RSA-SHA256), `src/lib/webhook-validate.ts` (anti-SSRF sortant) | Aucun |
| 14 | File upload | ✅ | — | `src/app/api/admin/media/route.ts` — admin + same-origin + MIME/taille + re-encode Sharp WebP, stocké en base | Aucun |
| 15 | Cloud storage | ✅ | — | Aucun bucket public exposé ; images servies via `/api/media/[id]` avec `X-Content-Type-Options` et cache immuable | Aucun |
| 16 | Prompt injection | ✅ | — | `src/lib/site-assistant.ts:1115-1135` (prompt système ancré, règles explicites, aucun outil) ; `/api/chat` filtre + historique borné | Aucun |
| 17 | AI agent permissions | ✅ | — | L'assistant n'exécute aucun outil ni écriture ; repli local déterministe sans accès base/réseau | Aucun |
| 18 | Password hashing | ✅ | — | Mot de passe admin comparé à temps constant (`src/lib/session-token.ts:111-114`) ; pas de mot de passe stocké en clair dans le code | Aucun |
| 19 | Debug mode & error messages | ✅→corrigé | Medium→éliminé | `src/app/api/chat/route.ts:363` (détail LLM exposé), `digital/checkout/route.ts:147` (détail NOWPayments), `payments/create/route.ts:208-232` (détail passerelle/base), `src/lib/paygate.ts:247` (détail réseau) | **Corrigé** : messages bruts remplacés par messages génériques en production, détails journalisés côté serveur |
| 20 | Git history & leaked secrets | ✅ | — | Historique = 1 merge ; aucun `.env` suivi ; `audit:secrets` 0 bloquant | Aucun |

## Plan de correctifs (priorisés)

| Priorité | Action | Effort | Statut |
|----------|--------|--------|--------|
| 1 | **04** — Remplacer `sql.raw` par `inArray` paramétré (`product-demand.ts`) | Faible | ✅ Fait |
| 2 | **19** — Retirer les détails d'erreur internes de `/api/chat` | Faible | ✅ Fait |
| 3 | **19** — Remplacer les détails NOWPayments / base / réseau par des messages génériques en production (`digital/checkout`, `payments/create`, `paygate.ts`) | Faible | ✅ Fait |

## Vérifications exécutées

- `npm run test:security` → **143/143** pass
- `npm run typecheck` → OK
- `npm run build` → OK
- Tests ciblés (`site-assistant`, `paygate-core`, `payments-core`, `payment-overpayment`, `digital-resume`, `client-credit-requests`, `telegram-shop`) → **116/116** pass
- `npm run audit:secrets` → 0 bloquant

## Verdict de lancement

✅ **Lancement recommandé.** Les 20 points de contrôle sont couverts : 18 étaient
déjà conformes, 2 (04 et 19) ont été corrigés par cette intervention. Aucune
vulnérabilité critique ou haute restante. Les correctifs sont non régressifs
(tests + typecheck + build au vert) et ne touchent ni à la base de données, ni
aux env/Railway, ni aux prix/paiements.
