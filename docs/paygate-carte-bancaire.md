# Passerelle Carte Bancaire → USDC Polygon (PayGate.to)

## 1. Principe et architecture

Cette passerelle permet aux clients d’acheter des codes (`/codes`) ou de régler les formules/services de l’agence par **Visa, Mastercard, Apple Pay, Google Pay ou virement SEPA** depuis n’importe quel navigateur standard, tandis que l’agence encaisse **instantanément et sans garde intermédiaire (non-custodial)** en **USDC sur le réseau Polygon** directement sur son portefeuille personnel (`0x…`).

- **Application Node.js déployée sur Railway** : aucun démon Tor, aucun nœud Lightning à maintenir.
- **Zéro KYB / zéro société requise côté marchand** : aucune inscription ni clé API, seul un portefeuille EVM personnel (`0x…`) sur Polygon est requis.
- **Livraison automatique de bout en bout** : dès la confirmation cryptographique du paiement, la commande passe à `paid`, l’alerte Telegram et l’e-mail de confirmation partent, et la file de livraison (`delivery_jobs`) achète et livre automatiquement le code FazerCards.

---

## 2. Activation (configuration Railway ou administration)

1. Ouvrez votre portefeuille personnel non-custodial (**MetaMask**, **Rabby**, **Trust Wallet** ou **Ledger**) sur le réseau **Polygon (POL / MATIC)** et copiez votre adresse de réception (`0x…`, 42 caractères).
   - ⚠️ **Ne copiez jamais l’adresse du contrat officiel du jeton USDC** (`0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359`) : le système la bloque automatiquement par sécurité, car y envoyer des fonds les brûlerait.
2. Dans le tableau de bord PayGate, obtenez votre **endpoint API dédié** (`api-….paygate.to`) — ou configurez votre **domaine API personnel** derrière un reverse proxy — et configurez un **domaine Checkout personnel** (par exemple `checkout.votredomaine.com`) ou votre adresse Cloudflare complète se terminant par `.workers.dev`. Ne réutilisez jamais un ancien domaine partagé PayGate.
3. Connectez-vous à **`/admin/settings`** → onglet **« Carte bancaire (PayGate.to) »** et renseignez obligatoirement **API Domain** et **Checkout Domain**. Les appels `/control/*` utilisent l’API ; `process-payment.php` et `pay.php` utilisent le Checkout.
4. Collez votre adresse `0x…`, ajustez au besoin :
   - **Minimum de commande par carte** : `15 $` recommandé (les processeurs mondiaux exigent généralement entre 10 $ et 15 $) ;
   - **Majoration frais carte (%)** : `5 %` par défaut pour absorber la commission processeur/conversion ;
   - **Seuil minimal stablecoin reçu** : `0.80` (80 % du prix catalogue de base) ;
   - **Mode fournisseur** : laissez *Automatique multi-fournisseurs* (`pay.php`) pour afficher automatiquement les meilleurs processeurs selon le pays de l’acheteur.
5. Cochez **« Activer le paiement par carte »** puis cliquez sur **Enregistrer**. Sans les deux domaines valides, l’activation et toute nouvelle session sont refusées.

*(Alternative par variables d’environnement Railway : `PAYGATE_USDC_POLYGON_WALLET`, `PAYGATE_ENABLED=true`, `PAYGATE_API_DOMAIN` et `PAYGATE_CHECKOUT_DOMAIN`.)*

---

## 3. Sécurité cryptographique du webhook (`/api/payments/paygate/callback`)

Aucune livraison ni validation de commande n’est jamais déclenchée sans la validation cumulative des 6 garde-fous suivants :

1. **Jeton HMAC-SHA256 par commande (`token`)** : signé avec `PAYGATE_CALLBACK_SECRET` (ou une clé dérivée par séparation de domaine de `SESSION_SECRET` / `DIGITAL_CODES_SECRET`), comparé en temps constant (`timingSafeEqual`).
2. **Signature asymétrique RSA-SHA256 officielle (`X-PayGate-Signature` / `X-PayGate-Key-Id: v1`)** : vérifiée avec la clé publique officielle de PayGate.to sur l’URL exacte `${callbackBase}?${rawQuery}`.
3. **Priorité à la dernière valeur de paramètre** : empêche toute injection de faux paramètres (`value_coin`, `coin`, `pending`) en amont dans la query string.
4. **Refus des transactions `pending`** : tant que la transaction blockchain n’est pas confirmée (`pending=1`), le serveur accuse réception (`200 ok`) sans marquer la commande payée ni livrer de code.
5. **Contrôle de destination et de montant (`validatePayGateSettlement`)** :
   - `address_in` doit correspondre exactement à l’adresse temporaire Polygon allouée pour cette commande ;
   - `address_out` doit reverser ≥ 90 % au portefeuille marchand configuré ;
   - le jeton reçu doit être un stablecoin USD (`USDC` / `USDT`) et `value_coin >= minAcceptableUsd`.
6. **Idempotence stricte (`webhook_events` + `UPDATE … WHERE status = …`)** : un double appel réseau de PayGate.to ou une course avec la réconciliation de secours (`payment-status.php`) ne peut jamais produire ni double e-mail ni double achat fournisseur.

---

## 4. Protection contre les blocages Antivirus / Filtres FAI (Domaine personnalisé & Mode natif)

Les anciens domaines publics partagés PayGate ne sont **pas** des valeurs de configuration valides et ne sont jamais utilisés comme repli. Ils peuvent être bloqués par des antivirus ou des filtres DNS ; surtout, la documentation PayGate actuelle refuse leur utilisation. Un endpoint API dédié **ou** un domaine API personnel, et un Checkout personnel (ou une adresse `.workers.dev` complète), sont donc obligatoires.

Deux modes d’ouverture sont intégrés dans `/admin/settings` → **« Carte bancaire (PayGate.to) »** :

### Niveau A — Passerelle intégrée sur votre propre domaine (`/pay/card/[ref]`)
- Le navigateur du client ouvre `https://votredomaine.com/pay/card/DGC-XXXX?k=…` (protégé par un jeton HMAC-SHA256 à séparation de domaine), jamais un ancien domaine PayGate partagé.
- Le client voit les processeurs actifs pour son montant (et peut en changer si sa banque refuse un processeur donné).
- Lorsqu’il clique sur **Payer**, la route serveur `/api/payments/paygate/go` appelle `process-payment.php` sur le **domaine Checkout**, en transmettant le pays réel `PGTO-IPCountry`, puis extrait l’URL HTTPS du processeur agréé (`widget.wert.io`, `buy.moonpay.com`, `guardarian.com`…). Les appels `/control/*` restent sur le domaine API.

### Niveau B — Sous-domaine personnalisé Cloudflare Worker (`pay.votredomaine.com`) — **White-Label complet**
Si votre domaine utilise le DNS gratuit de Cloudflare et que vous souhaitez en plus héberger en marque blanche les widgets embarqués (Stripe, Robinhood, multi-coin) directement sous `https://pay.votredomaine.com` :
1. Dans `/admin/settings` → **Carte bancaire (PayGate.to)**, passez *Mode d’ouverture* sur **« Sous-domaine personnalisé Cloudflare »**, puis renseignez le domaine personnel dans **Checkout Domain** et votre endpoint API dédié ou votre domaine API personnel dans **API Domain**.
2. Cliquez sur **« Copier le code Cloudflare Worker »** : la copie est refusée si l’un des deux domaines est absent ou invalide. Pour un site sans nom de domaine, utilisez l’adresse Cloudflare complète en `.workers.dev` comme Checkout.
3. Dans Cloudflare (gratuit, 100 000 requêtes/jour) : **Workers & Pages → Create application → Hello World → Edit code → Coller → Deploy**, puis connectez le domaine Checkout au Worker. Le Worker sert de reverse proxy ; l’URL visible par le client reste sur le Checkout personnel.
   - Si vous utilisez un domaine API personnel derrière un reverse proxy distinct, ce domaine peut être la cible du Worker.
   - Si vous connectez **aussi** API Domain au même Worker, la cible doit être votre endpoint PayGate dédié, jamais votre propre API Domain : sinon le Worker se renverrait des requêtes en boucle. Dans ce cas, adaptez `targetHost` dans le code copié avec l’endpoint dédié.

