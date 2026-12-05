# Incident — paiement non-carte non reçu + commande FazerCards livrée

**Date :** 05/12/2026
**Branche :** `arena/e3a7b15c-mon-site`
**Contexte :** boutique digitale Nukhba (`/codes`), livraison à la commande via
FazerCards, paiements non-carte (carte téléphonique Libyana/Al Madar, paiement
manuel crypto : Binance Pay, OKX, Bybit, RedotPay, USDT direct, Skrill, Neteller,
Airtm, D17, Volet, WebMoney, Kashy, IZI Zitouna).

> **Symptôme signalé :** un paiement *non-carte* n'a pas été encaissé/reçu, mais
> la commande FazerCards correspondante a été **livrée** (code acheté chez le
> fournisseur et envoyé au client). Risque de perte sèche si le client n'a jamais
> payé, ou de livraison calée sur un statut « payé » erroné.

---

## 1. Décision de contrôle retenue

Couper la **livraison automatique FazerCards** (coupe-circuit de type
`G2G_AUTO_DELIVERY`) : aucun code FazerCards n'est acheté/livré automatiquement
tant qu'un humain ne confirme pas le paiement. Traitement **manuel uniquement**
pendant l'incident.

La livraison Reloadly (archives) et les recharges de jeu ne sont pas concernées.

---

## 2. Le coupe-circuit (`FAZERCARDS_AUTO_DELIVERY`)

Implémenté dans `src/lib/fazercards-auto-delivery.ts`
(fonction pure `fazercardsAutoDeliveryEnabled`), branché dans
`deliverPaidFazercardsOrder` (`src/lib/fazercards-orders.ts`) et remonté dans
`/api/health` (`fazercards.autoDeliveryEnabled` + avertissement).

| Valeur de `FAZERCARDS_AUTO_DELIVERY` | Comportement |
|---|---|
| *(vide)* / `1` / `on` / `true` | **Activée** (défaut, ne casse rien) |
| `0` / `off` / `false` / `no` | **COUPÉE** : aucun achat fournisseur automatique |

**Ce qui reste possible quand il est coupé :**
- un administrateur qui relance une livraison à la main (Admin → Codes →
  « Relancer ») — l'achat se fait alors sur décision humaine explicite ;
- la validation d'une carte téléphonique ou d'un paiement manuel déjà vérifiée
  par un administrateur.

**Ce qui est bloqué (c'est le but) :** la file de livraison (cron
`/api/cron/digital-orders`, `force:true`), la reprise historique
(`resumeStaleDigitalOrders`), l'IPN et le suivi client — ils ne déclenchent
aucun achat FazerCards tant que le mode n'est pas réarmé.

---

## 3. Armer le coupe-circuit en production (Vercel)

1. Console Vercel → projet `mon-site` → **Settings → Environment Variables**.
2. Ajouter / éditer `FAZERCARDS_AUTO_DELIVERY` = `0` (environnement **Production**,
   et Preview si besoin).
3. **Redéployer** (un Redeploy suffit ; la variable est lue à l'exécution).
4. Vérifier : `GET /api/health` (mode complet) →
   `"fazercards": { "autoDeliveryEnabled": false }` et un avertissement
   « Livraison automatique FazerCards COUPÉE ». Le tableau de bord
   `/admin/controle` affiche cet avertissement dans « Points d'attention ».

Pour **réactiver** : remettre la variable à vide/`1` et redéployer.

> ⚠️ L'environnement Agent Arena n'a pas la base de production ni les
> identifiants Vercel : l'armement ci-dessus se fait côté Vercel (ou via
> l'appli Vercel connectée, sur confirmation). Le code du coupe-circuit, lui,
> est prêt et testé dans cette branche.

---

## 4. Le contrôle (« fait un contrôle »)

### 4.1 Audit automatique des livraisons

```bash
npm run delivery:check -- --audit --days=30     # bilan de toutes les commandes
npm run delivery:check -- DGC-XXXXXXXXXXXX       # une commande précise
```

Le script lit `DATABASE_URL` (env → `.env.local` → `.env`), n'affiche ni code ni
e-mail complet, et ne modifie rien (SELECT seuls). Voir
[`docs/verifier-livraison-code-2026-11-07.md`](./verifier-livraison-code-2026-11-07.md)
(passage Niveau 2/3).

### 4.2 Requêtes ciblées (éditeur SQL Neon — lecture seule)

```sql
-- A. Payées mais NON livrées depuis > 30 min (à traiter aujourd'hui)
select ref, status, product_title, total_usd, created_at, attempts, last_error
  from digital_orders
 where status in ('paid','manual')
   and created_at < now() - interval '30 minutes'
 order by created_at;

-- B. Livrées mais paiement de la commande NON confirmé (incohérence =
--    livraison sans encaissement : c'est le cas d'incident à repérer)
select o.ref, o.status, o.delivered_at, p.status as payment_status,
       o.product_title, o.total_usd, o.kind
  from digital_orders o
  left join orders p on p.digital_order_id = o.id
 where o.status = 'delivered'
   and (p.status is null or p.status <> 'paid');

-- C. Paiements non-carte en attente de vérification (cartes tél. / manuels)
select ref, status, created_at from phone_card_payments
 where status <> 'approved' order by created_at;

-- D. Commandes FazerCards livrées sur les 30 derniers jours (relecture post-incident)
select ref, product_title, total_usd, delivered_at, delivery_channel
  from digital_orders
 where supplier = 'fazercards' and status = 'delivered'
   and delivered_at > now() - interval '30 days'
 order by delivered_at desc;
```

### 4.3 Vérification fournisseur (FazerCards)

- `reloadly_status` / `reloadly_transaction_id` → la commande existe-t-elle chez
  le fournisseur ? Un code en base sans transaction fournisseur est suspect.
- Consulter `reseller.fazercards.com` → Orders pour confirmer si le code a réellement
  été **débité du solde marchand** et à quel `ord-…` (corrélation avec la `ref` DGC).
- Si une commande est « livrée » côté boutique mais que le paiement non-carte
  n'est pas arrivé : le code est une perte sèche → ouvrir un dossier de
  recouvrement (voir [`docs/email-fazercards-remboursement.md`](./email-fazercards-remboursement.md)
  pour le modèle de demande de remboursement fournisseur, et suivre le client).

---

## 5. Checklist de clôture d'incident

- [ ] `FAZERCARDS_AUTO_DELIVERY=0` posé en production + redéploiement.
- [ ] `/api/health` confirme `fazercards.autoDeliveryEnabled === false`.
- [ ] Audit §4.1 lancé ; commandes bloquées listées.
- [ ] Requête §4.2-B exécutée : aucune commande « livrée sans paiement confirmé »
      ne doit rester non investiguée.
- [ ] Pour chaque commande concernée : décision (remboursement fournisseur,
      recharge de remplacement, ou avoir) consignée dans le motif admin.
- [ ] Une fois le paiement non-carte rétabli/vérifié : réarmer
      `FAZERCARDS_AUTO_DELIVERY` (vide/`1`) et redéployer.

---

## 6. Fichiers concernés (cette branche)

| Fichier | Rôle |
|---|---|
| `src/lib/fazercards-auto-delivery.ts` | Prédicat pur du coupe-circuit (testable isolément) |
| `src/lib/fazercards.ts` | Ré-export `fazercardsAutoDeliveryEnabled` |
| `src/lib/fazercards-orders.ts` | Garde-fou dans `deliverPaidFazercardsOrder` (après confirmation de paiement) |
| `src/lib/digital-orders.ts` | Propagation du drapeau `adminOverride` |
| `src/app/api/health/route.ts` | Expose `fazercards.autoDeliveryEnabled` + avertissement |
| `.env.example` | Documentation de `FAZERCARDS_AUTO_DELIVERY` |
| `scripts/fazercards-auto-delivery.test.mjs` | Tests du prédicat |

Vérifié : `tsc --noEmit` ✅ · `eslint` ✅ · `node --test scripts/fazercards-auto-delivery.test.mjs` ✅ (3/3).
