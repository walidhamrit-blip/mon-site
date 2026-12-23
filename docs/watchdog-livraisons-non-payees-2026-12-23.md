# Watchdog — détection des livraisons sans paiement confirmé

**Date :** 23/12/2026 · **Branche :** `arena/a43ac152-mon-site` (base `6033a6c`)
**Autorisation :** propriétaire, avec conditions (vérification préalable, déduplication, tests, non-mutation, périmètre d'exécution).

## 1. Ce qui a été implémenté

Un watchdog qui scanne les commandes **livrées sans paiement confirmé** — le motif exact de l'incident du 05/12/2026 (code acheté chez FazerCards, argent jamais encaissé) — et alerte l'administrateur sur Telegram.

| Fichier | Rôle |
|---|---|
| `src/lib/delivery-watchdog-core.ts` (nouveau) | Logique pure : classification, déduplication, interrupteur `DELIVERY_WATCHDOG`, texte d'alerte. Sans dépendance, testable par `node --test`. |
| `src/lib/delivery-watchdog.ts` (nouveau) | Exécution : scan (lecture seule), envoi Telegram, état de déduplication, trace journal. |
| `src/db/schema.ts` + `src/db/index.ts` | Table `delivery_watchdog_alerts` (état de déduplication), créée par `ensureSchema` — aucune migration manuelle. |
| `src/app/api/cron/digital-orders/route.ts` | Appel du watchdog à la fin du cron existant, non bloquant (`catch` isolé), résultat exposé dans le champ `watchdog` de la réponse. |
| `scripts/delivery-watchdog.test.mjs` (nouveau) | 19 tests, rattachés à `npm run test:deliveries`. |
| `.env.example` | Documentation de `DELIVERY_WATCHDOG`. |

### Règles métier vérifiées dans le code (aucune invention)

- **Confirmation de paiement = `orders.status = 'paid'`**, et rien d'autre. Cette valeur est écrite par :
  - l'IPN NOWPayments (crypto) — signature HMAC-SHA512 vérifiée, idempotence, contrôle de montant ;
  - l'approbation admin d'un paiement manuel (`manual_payments.status = 'approved'`) ou d'une carte téléphonique (`phone_card_payments.status = 'approved'`) — transaction SQL, double vérification montant reçu + 4 derniers caractères.
- **La création d'une commande n'est jamais une confirmation** : `status` vaut `pending` jusqu'à l'un des deux chemins ci-dessus.
- **Cas légitimement exclus** : les livraisons **hors système** (`digital_orders.delivery_channel` non nul) — décision admin explicite, tracée avec canal + note (`markDigitalOrderDeliveredOffPlatform`). Ce sont les seules commandes qui peuvent être `delivered` sans `paid` par conception.
- **Garde-fous serveur vérifiés intacts** (le watchdog ne les remplace pas, il les surveille) :
  - `deliverPaidFazercardsOrder` : « Garde-fou absolu : jamais d'achat sans paiement confirmé » (`fazercards-orders.ts`) — contrôle `orders.status === 'paid'` **avant** tout achat fournisseur, même avec `adminOverride` ;
  - `markDigitalOrderDeliveredOffPlatform` : portes carte téléphonique / paiement manuel (`approved` requis) ;
  - coupe-circuit `FAZERCARDS_AUTO_DELIVERY` : toujours actif, non modifié.

### Détection

Requête unique (lecture seule) : `digital_orders.status = 'delivered'` ET `delivery_channel` vide ET (`orders.status` NULL OU ≠ `paid`), jointure `orders.ref = digital_orders.ref` (références uniques des deux côtés). Trois motifs distingués :

| Motif | Signification |
|---|---|
| `no_payment_record` | Aucune ligne `orders` pour la commande livrée |
| `payment_status_missing` | Ligne présente mais statut vide (défensif) |
| `payment_not_confirmed` | Statut ≠ `paid` (pending, failed, expired…) |

### Alertes Telegram

- Envoi via `notifyTelegramAdmin` (le canal déjà configuré : token + chat ID admin).
- **Déduplication** : table `delivery_watchdog_alerts`, une ligne par anomalie en cours.
  - Première détection → alerte, ligne créée.
  - Anomalie persistante → re-alerte après **6 h** (`WATCHDOG_ALERT_COOLDOWN_MS`).
  - Anomalie résolue → ligne supprimée ; une **réapparition** déclenche une alerte fraîche.
- **Échec d'envoi** : l'état n'est pas mis à jour → le passage suivant réessaie automatiquement (aucune alerte perdue, aucun doublon).
- **Trace** : ligne dans le journal admin existant (`admin_security_events`, type `delivery_watchdog_alert`, visible dans `/admin/acces`) + logs `[delivery][watchdog]`.
- **Aucune donnée sensible** : ni e-mail, ni jeton de suivi, ni code, ni nom de client — seulement référence, montant, moyen de paiement, anomalie.

### Exemple d'alerte (rendu réel du builder)

```
🚨 <b>Livraison sans paiement confirmé</b>
Référence : <code>DGC-AC146690D9BA48003D021A66</code>
Montant : 25.00 USD
Moyen de paiement : skrill
Anomalie : paiement non confirmé sur une commande livrée
Détecté le : 2026-12-23 14:32 UTC
Action : vérifier la commande dans /admin/digital/orders et l'historique fournisseur.
```

(Tags HTML rendus en gras/monospace par Telegram, `parse_mode: HTML`, valeurs échappées.)

## 2. Tests

`npm run test:deliveries` → **19/19 passent** (watchdog) + suites livraison existantes au vert. Couverture :

- paiement confirmé `paid` → aucune anomalie ;
- `pending` / `failed` / `expired` → anomalie `payment_not_confirmed` ;
- ligne `orders` absente → `no_payment_record` ; statut null → `payment_status_missing` ;
- faux positifs : commandes non livrées (tous statuts), livraison hors système tracée (même sans paiement) ;
- moyens de paiement manuels (skrill, neteller, phone_card, usdt_trc20) : même règle ;
- déduplication : première détection / silence < 6 h / répétition ≥ 6 h / état illisible ;
- interrupteur `DELIVERY_WATCHDOG` (défaut activé, coupé uniquement sur valeur explicite) ;
- contenu de l'alerte : champs présents, **aucune donnée sensible**, échappement HTML ;
- **preuve de sécurité structurelle** : lecture de la source du module d'exécution — aucune écriture sur `digitalOrders`/`orders`, aucun import de machinerie de livraison (`delivery-queue`, `fazercards-orders`, `digital-orders`, `digital-resume`, `phone-card-payments`, `manual-payments`) ; seules écritures autorisées : `delivery_watchdog_alerts` + `admin_security_events`.

## 3. Preuve du fonctionnement du cron

Le watchdog s'exécute dans `/api/cron/digital-orders`, déjà pingé **toutes les 5 minutes** (cron-job.org) → détection en moins de 5 minutes. Après fusion et déploiement, vérification en une commande (mode diagnostic, rien n'est envoyé ni écrit) :

```powershell
curl.exe -s -H "Authorization: Bearer <CRON_SECRET>" "https://nokhba.net.ly/api/cron/digital-orders?dry=1"
```

La réponse contient désormais un bloc :

```json
"watchdog": { "enabled": true, "dryRun": true, "scanned": 0, "anomalies": 0,
              "alertsSent": 0, "alertFailures": 0, "cleared": 0, "details": [] }
```

- `enabled: false` → `DELIVERY_WATCHDOG=0` est posé (voir §5) ;
- `anomalies > 0` en dry-run → des livraisons sans paiement existent : les `details` les listent (référence + motif) ;
- en mode réel (sans `?dry=1`), chaque anomalie nouvelle ou persistante (+6 h) déclenche l'alerte Telegram et une trace `/admin/acces`.

## 4. Limites connues

1. **Le watchdog détecte et alerte ; il ne bloque pas** — par conception. Le blocage est le fait des garde-fous serveur existants (vérifiés intacts, §1). Si tu veux un blocage automatique supplémentaire, c'est un autre changement (à autoriser séparément).
2. **Pas de plafond d'alertes par passage** : en cas d'incident massif (ex. plusieurs centaines de commandes livrées sans paiement), le watchdog enverrait autant de messages Telegram, séquentiellement (timeout 8 s chacun). Volume réaliste du site : quelques dizaines (l'incident du 05/12 concernait ~30 commandes). Non bloquant, mais à surveiller si un jour un incident systémique survient.
3. **Double passage simultané** : deux exécutions concurrentes du cron peuvent chacune envoyer une alerte pour la même anomalie (la contrainte de clé primaire garantit une seule ligne d'état, donc aucun doublon durable). Cas rare, sans impact sur l'intégrité.
4. **Dépendance au ping 5 min** : si le pingeur s'arrête, le watchdog s'arrête avec la file de livraison (même dépendance, pas de nouvelle).
5. **Telegram indisponible** : les envois échoués sont réessayés à chaque passage (jusqu'à succès) ; les motifs d'échec sont dans les logs Railway.
6. **Livraisons hors système exclues** par règle métier (décision admin tracée) : une livraison hors système sur un paiement non reçu n'est PAS alertée — c'est le geste humain assumé, pas une livraison automatique.
7. **Délai de répétition fixe (6 h)** : une anomalie persistante alerte toutes les 6 h, pas plus souvent.

## 5. Procédure de désactivation

Sans modification de code, en 1 variable :

1. Railway → Variables → `DELIVERY_WATCHDOG` = `0` → Save (redéploiement automatique).
2. Vérifier : la réponse du cron contient `"watchdog": { "enabled": false }` ; aucun scan, aucune alerte, aucune écriture.
3. Réactivation : supprimer la variable (ou `=1`).

Le watchdog n'affecte jamais la file de livraison, les paiements, les prix ni le coupe-circuit `FAZERCARDS_AUTO_DELIVERY`.

## 6. Périmètre d'exécution respecté

- Aucune donnée de production modifiée, aucun secret lu ou écrit, aucun paiement touché, aucun réglage de livraison automatique modifié.
- La seule écriture de schéma est `CREATE TABLE IF NOT EXISTS delivery_watchdog_alerts` (nouvelle table, additive, idempotente, via `ensureSchema`).
- Rien n'a été déployé : le travail est sur la branche `arena/a43ac152-mon-site`, en attente de revue.

## 7. Contrôle indépendant (exécuté le 23/12/2026)

Contrôle mené sur un **PostgreSQL réel** (moteur PGlite/WASM exposé en TCP, base jetable, **aucune donnée de production**) avec **Telegram intercepté au niveau HTTP** (aucun message réel envoyé). Le **vrai module `src/lib/delivery-watchdog.ts`** a été exécuté tel quel, via `tsx`, avec les alias du projet.

### 7.1 Scénarios fonctionnels — 24/24 PASS

| # | Scénario | Résultat |
|---|---|---|
| — | `ensureSchema` crée `delivery_watchdog_alerts` | PASS |
| S1 | Livrée + `orders.status = paid` → 0 anomalie | PASS |
| S2 | Livrée + `pending` → anomalie, alerte, état, trace `/admin/acces` | PASS |
| S2 | Contenu : ref + montant + motif, **aucune donnée sensible** | PASS |
| S3 | Re-passage immédiat → **aucune re-alerte**, compteur intact | PASS |
| S4 | Persistance +7 h → **re-alerte**, compteur = 2 | PASS |
| S5 | Livrée **sans ligne `orders`** → `no_payment_record` | PASS |
| S6 | Livraison hors système (`delivery_channel` renseigné) → exclue | PASS |
| S7 | Résolution (paiement confirmé) → état **supprimé** | PASS |
| S8 | Réapparition → **alerte fraîche**, compteur remis à 1 | PASS |
| S9 | Échec Telegram → **aucun état écrit**, reprise au passage suivant | PASS |
| S10 | `DELIVERY_WATCHDOG=0` → rien exécuté, rien écrit | PASS |
| S11 | `dryRun` → détecte, n'envoie pas, n'écrit pas | PASS |
| S12 | Table absente → exception **interceptable** par le `.catch` du cron | PASS |
| S13 | `orders.status` et `digital_orders.status` **inchangés** après passage | PASS |

### 7.2 Concurrence et charge

| Contrôle | Résultat |
|---|---|
| Deux passages simultanés sur la même anomalie | 1 alerte réelle, **1 seule ligne d'état**, compteur cohérent |
| Scan de 2 000 commandes (dont 181 non livrées) | `scanned = 1819` (exclusion correcte), **571 ms** |
| État sain de 500 livraisons payées | **115 ms**, 0 anomalie, **0 appel Telegram, 0 écriture** |
| `orders` après scan | Statuts intacts (aucune modification) |

### 7.3 Garde-fous serveur — indépendance vérifiée

Le watchdog ne touche à aucun de ces garde-fous, et ils restent actifs indépendamment de lui :

- **Achat fournisseur** (`src/lib/fazercards-orders.ts:1110`) : `if (payment[0]?.status !== "paid") return not_paid` — aucun achat FazerCards sans paiement confirmé.
- **Livraison hors plateforme** (`src/lib/digital-orders.ts`) : `phoneCardDeliveryGate` et `manualPaymentDeliveryGate` exigent un statut `approved` avant tout passage en `delivered`.
- **Coupe-circuit** `FAZERCARDS_AUTO_DELIVERY` : non modifié, non référencé par le watchdog.

### 7.4 Consommation Railway (estimation)

- 288 passages/jour (ping 5 min) × ~3 requêtes indexées (`digital_orders_status_idx`) ≈ **864 requêtes/jour**, < 1 Mo/jour, **0 écriture** en état sain.
- Temps DB : ~33 s/jour (~16 min/mois). **Imputable négligeable face au plafond de 10 USD/mois.**
- En cas d'anomalies : 1 insert + 1 insert de trace + 1 appel HTTP Telegram par anomalie et par passage (plafonné par la fenêtre de 6 h).

### 7.5 Chaîne de vérification complète

| Commande | Résultat |
|---|---|
| `npm ci` | OK |
| `npm run typecheck` | **0 erreur** |
| `npm run lint` | **0 erreur**, 1 avertissement pré-existant (`cta-form.tsx:98`, non touché) |
| `npm test` | **1661/1661 PASS** |
| `npm run build` | **succès** |
| `npm run test:deliveries` | **63/63 PASS** (dont 19 watchdog) |

### 7.6 Propreté du dépôt

Le contrôle a été réalisé avec des dépendances installées en `--no-save` (`pglite`, `pglite-socket`, `tsx`) **désinstallées ensuite**, et les harnais temporaires **supprimés**. `package-lock.json` est **inchangé** ; `git status` ne montre que les fichiers du watchdog et du correctif CSV.

## Verdict

**Prêt à fusionner.**

Le watchdog est complet, minimal, et désormais **prouvé sur moteur PostgreSQL réel** (24/24 scénarios, concurrence, charge) en plus de la logique pure (19/19) et de la sécurité structurelle. Il lit, alerte et trace — **il ne livre jamais et ne modifie aucune commande**, ce qui est vérifié à la fois par test structurel et par mesure directe sur base. Les garde-fous serveur qui empêchent la livraison sans paiement restent intacts et indépendants.

Deux limites non bloquantes sont documentées (§4.2 et §4.3) : pas de plafond d'alertes par passage en cas d'incident massif, et un éventuel doublon d'alerte sur double passage simultané. Aucune des deux n'affecte la détection, l'intégrité des données ou la sécurité.

**Aucun déploiement, aucune migration de production, aucune modification de secret ou de configuration n'a été effectué.** Le travail est sur la branche `arena/a43ac152-mon-site`, en attente de revue et de fusion manuelle.

> Note pour le revueur : l'arbre de travail contient aussi le correctif CSV de l'audit du 23/12 (`src/lib/csv-cell.ts` + export des leads), déjà validé séparément — hors périmètre du présent rapport.
