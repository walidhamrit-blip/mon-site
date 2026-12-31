# Preuves — verrouillage des accès admin (2026-12-22)

Vérifications HTTP/RSC de la protection du panneau d'administration.
**Aucune donnée réelle** : la base est une instance PGlite locale jetable, la
demande témoin est un canari, et le cookie de session est signé avec un secret
local de test (`secret-canari-393`), jamais avec un secret de production.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `verification-http-rsc.mjs` | Harnais : requêtes anonymes (HTML + RSC), avec cookie de test, avec cookies refusés ; échoue (code 1) au moindre canari dans une réponse anonyme. |
| `fixture-canari.sql` | Insertion de la demande témoin (`CANARI-393-7f2a`, `canari-393@exemple.test`, `+21890000393`, `Note canari 393`) et de deux lignes du journal admin. |
| `rsc-capture.json` | 52 requêtes RSC réellement émises par un navigateur (navigation client Next.js), réjouées ensuite sans cookie. |
| `resultats-http-rsc.json` | Résultat final : 167 requêtes, **0 fuite**. |
| `resultats-http-rsc-session-revoquee.json` | Même contrôle après révocation globale en base : **0 fuite**. |
| `resultats-http-rsc-mutation.json` | Contre-preuve : garde retiré de `/admin/leads`, le harnais détecte **5 fuites** et sort en erreur. |
| `verification-server-actions.mjs` | Appelle **sans cookie** les 47 Server Actions du build (manifeste `server-reference-manifest.json`), avec `[]` et `[1]`. |
| `resultats-server-actions.json` | 94 appels : 90 redirections vers `/admin/login`, 2 refus de la limite de connexion, 2 erreurs sans détail ; témoin intact. |

## Reproduction

```bash
# 1. Base de test jetable (hors dépôt) sur 5433, puis serveur de production local
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/postgres" \
DATABASE_POOLED_URL="postgresql://postgres:postgres@127.0.0.1:5433/postgres" \
SESSION_SECRET="secret-canari-393" npx next start -p 3200 -H 127.0.0.1

# 2. Jeton de session de test (même format que la production : v1.<exp>.<HMAC>)
node -e 'const c=require("node:crypto");const exp=String(Date.now()+6048e5);const p=`v1.${exp}`;console.log(`nukhba_admin_session=${p}.${c.createHmac("sha256","secret-canari-393").update(p).digest("base64url")}`)'

# 3. Schéma (via une première requête authentifiée) puis canari
curl -s -o /dev/null -H "Cookie: nukhba_admin_session=…" http://127.0.0.1:3200/admin/acces
psql "postgresql://postgres:postgres@127.0.0.1:5433/postgres" -f docs/preuves/2026-12-22-acces/fixture-canari.sql

# 4. Contrôle (HTML anonyme, RSC anonyme, cookie de test, cookies refusés)
ADMIN_COOKIE="nukhba_admin_session=…" \
NEGATIVE_COOKIES="signature-invalide=nukhba_admin_session=v1.9999999999999.signaturefalsifiee" \
BASE_URL=http://127.0.0.1:3200 \
node docs/preuves/2026-12-22-acces/verification-http-rsc.mjs
```

Passes complémentaires :

- **session révoquée** : `update admin_security_state set sessions_revoked_at = now() where id = 1;`
  puis `SKIP_POSITIVE=1 NEGATIVE_COOKIES="session-revoquee=<cookie valide>"` ;
- **contre-preuve** : retirer `await requireAdmin();` de
  `src/app/admin/(panel)/leads/page.tsx`, reconstruire, relancer le harnais :
  il doit signaler 5 fuites et sortir en code 1.

## Résultats

### État corrigé (commit de référence `4fdc302` + ce lot)

| Contrôle | Résultat |
| --- | --- |
| Requêtes au total | **167** (124 anonymes/refusées, 43 authentifiées) |
| Requêtes RSC | 77 (25 directes + 52 rejeux de navigation réelle) |
| Canari dans une réponse anonyme | **aucun** (`fuitesAnonymes: []`) |
| Statuts anonymes des pages | 200 + marqueur `NEXT_REDIRECT` (24 pages), **307 → `/admin/login`** pour `/admin/leads/export` |
| Statuts anonymes des routes API admin | **401 × 12**, **403 × 6**, aucun corps exploitable |
| Cookie à signature falsifiée | pages : marqueur de redirection, export : 307, **0 canari** |
| Session révoquée en base | pages : marqueur de redirection, export : 307, **0 canari** |
| Cookie de test valide | 25 pages **200**, `/admin`, `/admin/leads` et l'export CSV servent bien le canari |

### Contre-preuve par mutation (garde retiré d'une page)

| Contrôle | Résultat |
| --- | --- |
| Fuites détectées | **5** : `/admin/leads` en HTML **et** dans 4 rejeux de navigation RSC réelle (`?_rsc=…`, `?status=new&_rsc=…`) |
| Canaris exposés | `CANARI-393-7f2a`, `canari-393@exemple.test`, `+21890000393`, `Note canari 393` |
| Code de sortie du harnais | **1** (échec attendu) |

Cette contre-preuve est le point essentiel : elle montre que le harnais ne se
contente pas de constater un succès, il **sait** voir la fuite — y compris
dans la charge Flight d'une navigation client.

### Server Actions

```bash
ADMIN_COOKIE="nukhba_admin_session=…" BASE_URL=http://127.0.0.1:3200 \
  node docs/preuves/2026-12-22-acces/verification-server-actions.mjs
```

| Contrôle | Résultat |
| --- | --- |
| Actions éprouvées sans cookie | **47 actions, 94 appels** (arguments `[]` puis `[1]`) |
| Actions admin | 90 appels → **200 + `x-action-redirect: /admin/login`**, aucune exécution |
| `login` (publique) | 200 `{ ok:false, "Trop de tentatives…" }` : limite anti-force-brute avant mot de passe |
| Actions attendant un `FormData` | 500 `{"digest":…}` : aucun détail interne |
| Demande témoin après les appels | **intacte**, 0 canari renvoyé |
