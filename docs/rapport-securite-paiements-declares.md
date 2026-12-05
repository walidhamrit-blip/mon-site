# Rapport de sécurité — Paiements déclarés, livraisons FazerCards & espace /admin

**Branche :** `arena/59adc816-mon-site` (base `main` @ `0112d7c`) · **Date :** 5 décembre 2026
**Objet :** corrections de toutes les failles exploitées lors de l'arnaque aux faux virements déclarés (22 novembre), avant fusion.
**Vérifications :** `tsc --noEmit` ✅ · `eslint` 0 erreur ✅ · `node --test` **1492/1492** ✅ · `next build` ✅

---

## 1. Rappel : comment l'arnaque s'est produite

Les paiements « déclarés » (virement Skrill / Neteller / Airtm / D17 / WebMoney / Kashy / IZI Zitouna, Pay ID Binance/OKX/Bybit/RedotPay, USDT direct BEP20/TRC20/TON/Polygon/Solana et carte téléphonique) reposent sur une **preuve déclarée par le client** : compte expéditeur + identifiant de transaction. L'arnaque a combiné six faiblesses :

1. **Aucun contrôle d'unicité de la preuve** — le même identifiant de transaction (`IZI-881122`, `IZI 881122`, `izi881122`…) pouvait être déclaré sur plusieurs commandes ; rien ne rapprochait les doublons dans l'interface admin.
2. **Aucune vérification de la réalité du transfert** — un TxHash inventé pour l'USDT direct était enregistré sans jamais être confronté à la blockchain.
3. **Livraison automatique après simple clic** — l'acceptation admin (sans vérification de montant réel ni de la bonne ligne du relevé) déclenchait l'achat FazerCards et la livraison du code.
4. **Étiquetage faux des canaux** — toutes les commandes de `/admin/digital/orders` sans carte téléphonique étaient affichées « nowpayments », y compris les faux virements déclarés : la relance/livraison restait donc possible sur des commandes impayées.
5. **Contournement de plafond par les routes de paiement** — une commande digitale (DGC-…) acceptait une preuve déclarée rattachée après coup via `/api/payments/create`, et une commande en vérification pouvait être basculée vers PayGate (une callback confirmait alors « payée » une commande jamais validée).
6. **Défenses anti-abus trop lentes et non persistantes** — un refus admin pesait 1 comme un échec technique (le client revenait toutes les heures), le plafond de commandes impayées se « libérait » à chaque refus, et la limite de connexions `/admin` vivait en mémoire (perdue à chaque redéploiement serverless).

---

## 2. Vue d'ensemble des corrections

| # | Faille | Correction | Fichiers |
|---|--------|-----------|----------|
| 1 | Rejeu des preuves / doublons invisibles | Empreinte anti-rejeu `tx_fingerprint` + index unique partiel + backfill idempotent + alertes admin | `db/schema.ts`, `db/index.ts`, `manual-payment-core.ts`, `manual-payments.ts`, `manual-payments-table.tsx` |
| 2 | TxHash inventé accepté sans contrôle | Validation stricte par rail + **vérification on-chain automatique** (contrats officiels USDT) + liens explorateurs | `manual-payment-core.ts`, `manual-onchain-core.ts` *(nouveau)*, `manual-onchain-verify.ts` *(nouveau)*, `manual-payments.ts` |
| 3 | Livraison sur montant non constaté | Plafond 25 $ boutique de codes + acceptation contractuelle (montant reçu ≥ devis, 4 derniers caractères, preuve unique) | `fazercards-orders.ts`, `digital-buy-dialog.tsx`, `manual-payments.ts`, `manual-payments-actions.ts`, `manual-payments-table.tsx` |
| 4 | Canaux faux dans /admin/digital/orders | Canal réel (`orders.payment_method`) + statut de revue + verrous de relance/livraison par canal | `digital/orders/page.tsx`, `digital-orders-table.tsx` |
| 5 | Bascules PayGate & factures crypto sur commandes déclarées | `resolveManualPaymentGate` reconnaît `paygate` ; `/api/payments/paygate/switch` et `/api/payments/create` verrouillent les canaux déclarés ; preuves manuelles interdites sur les commandes DGC | `manual-payment-core.ts`, `paygate/switch/route.ts`, `payments/create/route.ts` |
| 6 | Blocage anti-abus trop lent | Refus de déclaration pesé ×3 (2 refus → blocage e-mail + IP), plafond impayés comptant les refus, IP bloquées masquées des options | `payment-block-core.ts`, `payment-block.ts`, `manual-payments.ts`, `phone-card-payments.ts`, `manual-payments/options/route.ts` |
| 7 | /admin : rate-limit mémoire, pas d'audit, sessions irrévocables | Gate persistant PostgreSQL (`admin_security_events`), journal d'audit complet, révocation 1 clic des sessions, alertes Telegram | `admin-security.ts` *(nouveau)*, `session-token.ts`, `auth.ts`, `admin/actions.ts`, `login/page.tsx`, `login/revoke-sessions-button.tsx` *(nouveau)* |

---

## 3. Détail des corrections

### Fix 1 — Anti-rejeu des preuves (`tx_fingerprint`) & remontée des doublons

**Empreinte canonique** (`manualPaymentTxFingerprint`) : `<rail>:<référence normalisée>` où la référence est mise en majuscules sans espaces ni tirets (la même normalisation que le backfill SQL), et où **toutes les méthodes `usdt_*` partagent le rail `onchain`** — un même TxHash ne peut donc pas être re-déclaré sur une autre chaîne (BEP20 → TRC20 → …).

**Migration sûre en production** (`ensureSchema()`, idempotent, rejouable) :
1. colonnes ajoutées par `ALTER TABLE … ADD COLUMN IF NOT EXISTS` (`tx_fingerprint`, `verified_amount`, `reviewed_by_ip`, `onchain_check` sur `manual_payments` ; `reviewed_by_ip` sur `phone_card_payments`) ;
2. **backfill AVANT l'index unique** : `row_number() OVER (PARTITION BY method, référence normalisée)` — la 1ʳᵉ ligne de chaque groupe reçoit l'empreinte canonique, les **doublons de l'arnaque déjà en base gardent une ligne lisible** avec le suffixe `#legacy-dup-<id>` ; les lignes déjà pourvues d'une empreinte ne sont **jamais réécrites** (`WHERE tx_fingerprint IS NULL`) ;
3. `CREATE UNIQUE INDEX IF NOT EXISTS manual_payments_tx_fingerprint_idx … WHERE tx_fingerprint IS NOT NULL` — PostgreSQL impose désormais lui-même l'anti-rejeu, sans jamais échouer sur les données historiques.

**Effets applicatifs** : `isManualPaymentDuplicateError` reconnaît le nouvel index (le client reçoit « Cette référence de paiement est déjà rattachée à une commande »), et la file admin affiche **`duplicateTxCount`** (autres déclarations de la même référence, suffixe legacy ignoré) et **`duplicateSenderCount`** (autres déclarations du même compte expéditeur) avec un panneau rouge « Doublon suspecté ».

### Fix 2 — Validation stricte par rail + vérification on-chain automatique

**Validation à la déclaration** (`validateManualPaymentInput`) :
- références manifestement fabriquées refusées (un seul caractère répété `AAAAAA`/`111111`, blocs collés, pseudo-séquences clavier) ;
- formats **exacts par chaîne** : BEP20/Polygon = TxHash `0x…` 64 hex + portefeuille `0x…` 40 hex ; TRC20 = 64 hex + portefeuille `T…` base58 ; TON = 43–68 caractères ; Solana = signature base58 80–92 + portefeuille 32–44 ;
- l'expéditeur déclaré ne peut pas être le compte à créditer lui-même (`manualPaymentSelfTransfer`) — signature typique des fausses déclarations.

**Vérification on-chain à l'enregistrement** (`manual-onchain-verify.ts`, RPC publics sans clé API, timeout 7 s) :
- **BSC & Polygon** : `eth_getTransactionReceipt` + `eth_getBlockByNumber` — le log `Transfer` doit venir du **contrat USDT officiel** (`0x55d3…7955`, 18 décimales / `0xc213…8e8f`, 6 décimales), destinataire = compte à créditer, expéditeur = compte déclaré, montant ≥ devis, transaction réussie et fraîche (≤ 72 h) ;
- **TRON** : Trongrid (`gettransactionbyid` + events) — contrat officiel `TR7NHqje…Lj6t` (6 décimales), mêmes contrôles, adresses comparées indifféremment en base58 ou hex (base58check décodée et vérifiée) ;
- **TON & Solana** : contrôle automatique non disponible → statut `skipped` + **lien explorateur en un clic** (Tonviewer / Solscan) dans l'admin ;
- **politique de panne sans faux positif** : RPC injoignable, transaction pas encore minée ou introuvable → `unverified` (fail-open, la revue humaine reste obligatoire) ; en revanche toute preuve **contredite** par la chaîne (contrat différent = token arnaque, mauvais destinataire, mauvais expéditeur, montant insuffisant, transaction `reverted`, transaction trop ancienne) → **déclaration refusée immédiatement** (`manual_payment_onchain_mismatch`, HTTP 422) avant même la création de la commande ;
- le verdict complet (statut, montant on-chain, attendu, explorateur, explication FR) est stocké dans `manual_payments.onchain_check` (jsonb) et affiché à l'admin.

### Fix 3 — Plafond de risque 25 $ & acceptation contractuelle

**Plafond boutique de codes** : `MANUAL_PAYMENT_DIGITAL_MAX_ORDER_USD = 25`. Appliqué **côté serveur** dans le tunnel FazerCards (`manual_payment_amount_limit`, avant toute création de commande) **et côté client** (`manualOverLimit` masque le tunnel et désactive le bouton, messages FR/AR) — sans toucher à `calculateManualPaymentQuote`, dont les autres tunnels (sites web, abonnements) dépendent.

**Acceptation contractuelle** (`reviewManualPayment`) — une approbation refuse désormais (avant toute écriture) si :
1. le **montant réellement reçu** n'est pas saisi, invalide, ou **inférieur au devis accepté** (`manualPaymentCoversQuote`) ;
2. les **4 derniers caractères** de la référence déclarée ne correspondent pas (`checkManualPaymentRefTail`) — preuve que la bonne ligne du relevé a été confrontée ;
3. **une autre commande partage la même empreinte canonique** (y compris les doublons historiques `#legacy-dup`) — rejeu bloqué même si l'index unique n'existait pas au moment de la déclaration.

Le montant constaté (`verified_amount`) et l'IP de l'administrateur (`reviewed_by_ip`) sont enregistrés : l'audit de chaque confirmation humaine est durable. L'interface admin impose ces deux saisies avant tout bouton d'acceptation (et garde une confirmation finale avant la livraison qui débite le solde FazerCards).

### Fix 4 — Canaux réels & verrous dans `/admin/digital/orders`

- La page lit désormais `orders.payment_method` et les preuves déclarées : `paymentMethod` vaut **`nowpayments` | `paygate` | `phone_card` | `manual`** (fini l'étiquette « nowpayments » par défaut), avec `manualPaymentMethod` / `manualPaymentStatus` et un **badge de canal** (couleur selon la revue : à vérifier / accepté / refusé).
- **Verrou par canal** (`rowAllowsManualDelivery`) : carte téléphonique → carte **acceptée** ; virement déclaré → paiement **accepté** par la revue ; passerelles → commande **payée** (statut digital payé/manuelle **ou** `orders.status = paid` pour réparer une commande payée dont la livraison a échoué). La **relance** (« Relancer la livraison », qui débite le solde fournisseur) est soumise au même verrou — une commande impayée ne peut plus déclencher d'achat.

### Fix 5 — Isolation des canaux (PayGate, crypto, DGC)

- `resolveManualPaymentGate` reconnaît **`paygate`** comme canal non-manuel (callback RSA-SHA256 vérifiée) : les commandes carte ne restent plus coincées dans la logique de revue humaine.
- **`GET /api/payments/paygate/switch`** : toute commande dont le canal est `phone_card`/`manual`/moyen manuel **ou** qui possède une preuve déclarée en base est refusée (`&payerr=manual_locked`) — plus aucune callback carte ne peut confirmer une commande en vérification humaine.
- **`POST /api/payments/create` (`payExistingOrder`)** : (a) tout changement de moyen (facture crypto ou session carte) est refusé (`payment_channel_locked`, 409) sur une commande déjà déclarée ; (b) l'attachement d'une preuve manuelle à une commande **digitale (DGC-…)** est refusé (`manual_payment_unavailable_for_digital`, 409) — le tunnel dédié, qui applique le plafond de 25 $ et les garde-fous de livraison, est le seul chemin.

### Fix 6 — Blocage anti-abus accéléré sur les paiements déclarés

- **Poids ×3** (`DECLARED_PAYMENT_FAILURE_WEIGHT = 3`) : un refus de virement déclaré ou de carte téléphonique ajoute 3 au compteur d'échecs (au seuil de 5, **deux refus suffisent à bloquer l'e-mail ET l'IP**), au lieu de 1 pour un échec technique de passerelle. Branché sur `reviewManualPayment` **et désormais sur `reviewPhoneCardPayment`** (qui n'enregistrait rien), avec remise à zéro sur acceptation.
- **Plafond de commandes impayées** (`pendingCheckoutGroupCount`) : les commandes dont la déclaration a été **refusée** (`manual_payment_rejected`, `phone_card_rejected`) comptent aussi dans la fenêtre glissante — chaque refus admin ne « libère » plus la place d'une commande impayée.
- **`GET /api/manual-payments/options`** : une identité bloquée (`payment_failure_blocks`) reçoit des listes vides + `paymentBlocked: true` — le tunnel déclaratif disparaît au profit de la crypto automatique, sans erreur visible.

### Fix 7 — Sécurité de l'espace `/admin`

- **Gate de connexion persistant** (`adminLoginDbGate`) : les échecs de connexion sont comptés **en base** (`admin_security_events`) sur 15 min par IP — la limite traverse les instances serverless et les redéploiements (fail-open si la base est indisponible, comme le reste). Journalisation de chaque échec / succès / débranchement (IP + empreinte de User-Agent, jamais la valeur brute ni le mot de passe).
- **Alertes Telegram best-effort** (`TELEGRAM_ADMIN_CHAT_ID`) : dès 5 échecs de connexion en 15 min, à chaque débranchement, à chaque révocation de sessions, et **à chaque acceptation avec livraison automatique** (virement déclaré ou carte téléphonique) — tout geste qui dépense le solde fournisseur reste visible en temps réel.
- **Révocation 1 clic** : bouton « Révoquer toutes les sessions (urgence) » sur la page de connexion (accessible sans session valide, cas du cookie volé ; borné par le même gate persistant et notifié). Le jeton `v1.<exp>.<sig>` et `SESSION_SECRET` sont **conservés tels quels** (le secret sert aussi au chiffrement des codes cadeaux stockés) : la révocation compare l'instant d'émission **déduit** (`sessionIssuedAt = exp − SESSION_MS`) au réglage `admin:sessions_revoked_before_ms`. Tout jeton émis avant l'instant de révocation est invalide ; une nouvelle connexion reste valable ; fail-open si la base est injoignable.

---

## 4. Base de données & migration en production

| Table | Nouveautés |
|-------|-----------|
| `manual_payments` | `tx_fingerprint` (index unique partiel), `verified_amount`, `reviewed_by_ip`, `onchain_check` (jsonb) |
| `phone_card_payments` | `reviewed_by_ip` |
| `admin_security_events` *(nouvelle)* | `kind`, `ip`, `user_agent_hash`, `detail` + index `(kind, created_at DESC)` |

Points critiques maîtrisés :
- le test d'égalité schéma ↔ DDL (`phone-card-payments.test.mjs`) valide que **chaque colonne Drizzle existe dans le DDL auto-migré** — il passe ;
- le backfill des empreintes **tourne avant** la création de l'index unique : les ~doublons de l'arnaque déjà en base ne font **jamais** échouer la migration et restent consultables (suffixe `#legacy-dup-<id>`, jamais acceptables à la revue) ;
- la migration est **idempotente** (`IF NOT EXISTS` partout, backfill limité aux lignes sans empreinte, jamais de réécriture).

---

## 5. Vérifications exécutées

| Vérification | Commande | Résultat |
|---|---|---|
| Types | `npm run typecheck` | ✅ 0 erreur |
| Lint | `npm run lint` | ✅ 0 erreur (1 avertissement préexistant, `cta-form.tsx`, hors sujet) |
| Tests | `npm test` | ✅ **1492 / 1492** (dont **21 nouveaux** tests de sécurité) |
| Build production | `npm run build` | ✅ réussi |

**Nouvelle suite `scripts/manual-payment-security.test.mjs`** (21 tests) couvre : normalisation d'empreintes et rail `onchain` partagé, doublons historiques, références fabriquées, formats de preuve par chaîne (BEP20/TRC20/TON/Solana), auto-transfert, montant reçu ≥ devis, 4 derniers caractères, canal `paygate` non-manuel, conversion des décimales on-chain (18/6), matrice complète des verdicts (contrat, destinataire, expéditeur, montant, fraîcheur, fail-open), liens explorateurs, instant d'émission de session, ordre backfill-avant-index dans le DDL, présence des garde-fous serveur/client et des verrous admin.

**Contrats existants préservés** : `calculateManualPaymentQuote(100, "skrill", …)`, devis valides `IZI-881122` / `SKR-998877` / `NET\t12345`, format de jeton `v1.<exp>.<sig>` (43 caractères de signature), `SESSION_SECRET` non tourné, message `Indiquez le motif du refus`, statut `manual` jamais `paid` sur les commandes digitales, et plafond `fazercards.maxOrderUsd` inchangé.

---

## 6. Comportements délibérément conservés

- **Fail-open sur pannes d'infrastructure** : RPC on-chain injoignable, agrégats anti-rejeu illisibles, base de journal hors service → aucune fausse sanction d'un client honnête ; la revue humaine reste la source de vérité.
- **Le blocage reste réversible** : durée 24 h (réglable), déblocage manuel depuis `/admin` inchangé.
- **L'e-mail du client, les tunnel d'abonnement et de création de sites** ne sont pas touchés par le plafond de 25 $ (qui ne concerne que la boutique de codes).

## 7. Limites connues & recommandations

1. **TON & Solana** ne sont pas vérifiables automatiquement via des RPC publics simples : la preuve reste déclarative (formats validés + revue humaine + lien explorateur en un clic). Une intégration Toncenter/Helius pourrait combler ce point plus tard.
2. **Les RPC publics** (bsc-dataseed, polygon-rpc, Trongrid) sont sans SLA : en cas de panne, la déclaration USDT retombe en `unverified` (enregistrée, revue humaine) — jamais bloquée.
3. **Le bot Telegram** crée des commandes crypto : la bascule carte reste ouverte pour elles (cas d'usage légitime), seule la bascule **depuis** un canal déclaratif est verrouillée.
4. **Recommandation opérationnelle immédiate après déploiement** : (a) cliquer « Révoquer toutes les sessions » depuis `/admin/login` ; (b) dans la file `/admin/paiements-manuels`, refuser toute déclaration portant l'avertissement « Doublon suspecté » ou `#legacy-dup-` ; (c) vérifier que `TELEGRAM_ADMIN_CHAT_ID` est bien configuré pour recevoir les alertes ; (d) surveiller `admin_security_events` les premiers jours.
5. Les empreintes anti-rejeu sont par (méthode, référence) : si un jour un compte à créditer est **roté** (ex. changement de compte Skrill), une référence légitime déjà déclarée sur l'ancien compte ne pourra pas être re-déclarée — comportement voulu (anti-rejeu strict), à gérer par le support.

---

## 8. Bilan

Les six chaînes d'exploitation de l'arnaque sont fermées au niveau où elles ont été percées : **la preuve ne peut plus mentir impunément** (formats + on-chain), **ne peut plus servir deux fois** (anti-rejeu en base), **ne peut plus débloquer une livraison** sans montant constaté et référence confrontée, **ne peut plus être étiquetée autrement** qu'elle n'est, **ne peut plus contourner les plafonds par les routes alternatives**, et **ne peut plus revenir toutes les heures** après un refus. L'espace `/admin` gagne enfin une limite de connexion durable, un journal d'audit et un moyen d'urgence (révocation des sessions).

**Prêt à fusionner après votre revue.** Aucune fusion n'a été effectuée : la branche `arena/59adc816-mon-site` contient un commit unique atomique avec tous les correctifs, le nouveau fichier de tests et ce rapport.
