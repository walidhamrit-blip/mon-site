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
2. Dans le tableau de bord PayGate, obtenez votre **endpoint API dédié** (`api-….paygate.to`) — ou configurez votre **domaine API personnel** derrière un reverse proxy pour les appels directs — et configurez un **domaine Checkout personnel** (par exemple `checkout.votredomaine.com`) ou votre adresse Cloudflare complète se terminant par `.workers.dev`. Ne réutilisez jamais un ancien domaine partagé PayGate. Pour générer un Worker, renseignez aussi explicitement son **Checkout amont** ; il n’est jamais déduit de l’API.
3. Connectez-vous à **`/admin/settings`** → onglet **« Carte bancaire (PayGate.to) »** et renseignez obligatoirement **API Domain** et **Checkout Domain**. Les appels `/control/*` utilisent l’API ; `process-payment.php` et `pay.php` utilisent le Checkout. En mode **self**, l’URL publique reste `/pay/card/[ref]` ; le Worker ne la remplace pas.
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

Deux modes d’ouverture sont intégrés dans `/admin/settings` → **« Carte bancaire (PayGate.to) »**. La validité syntaxique d’un domaine ne prouve pas son déploiement.

### Niveau A — Passerelle intégrée sur votre propre domaine (`/pay/card/[ref]`)
- Le navigateur du client ouvre `https://votredomaine.com/pay/card/DGC-XXXX?k=…` (protégé par un jeton HMAC-SHA256 à séparation de domaine), jamais un ancien domaine PayGate partagé.
- Le client voit les processeurs actifs pour son montant (et peut en changer si sa banque refuse un processeur donné).
- Lorsqu’il clique sur **Payer**, la route serveur `/api/payments/paygate/go` appelle `process-payment.php` sur le **domaine Checkout**, en transmettant le pays réel `PGTO-IPCountry`, puis extrait l’URL HTTPS du processeur agréé (`widget.wert.io`, `buy.moonpay.com`, `guardarian.com`…). Les appels `/control/*` restent sur le domaine API.
- Si le Checkout Domain est une adresse `workers.dev` ou un domaine relié à un Worker, ce proxy reste nécessaire, mais **l’URL publique NOKHBA `/pay/card/[ref]` est conservée** en mode `self`.

### Niveau B — Cloudflare Worker en modes `self` et `custom_domain`
Le Worker peut servir de proxy dans les deux modes ; le choix du mode ne cache plus les instructions ou le bouton de génération.
1. Renseignez **API Domain** avec l’endpoint PayGate dédié attendu pour le Worker, **Checkout Domain** avec l’adresse publique complète (domaine personnalisé ou adresse `workers.dev` complète), puis **Checkout amont** avec l’origine qui servira réellement pour `process-payment.php` et `pay.php`. Si vous connectez aussi une API publique à ce Worker, renseignez-la dans le champ facultatif correspondant. L’endpoint dédié peut être choisi comme origine Checkout si c’est le montage PayGate prévu, mais ce choix est explicite et jamais déduit silencieusement.
2. Cliquez sur **« Copier le code Cloudflare Worker »**. La génération est refusée si un domaine est absent/invalide, si le Checkout amont est manquant, ou si une cible amont est égale à un domaine public du Worker (Checkout ou API publique déclarée).
3. Dans Cloudflare : **Workers & Pages → Create application → Hello World → Edit code → Coller → Deploy**, puis connectez l’adresse Checkout complète dans **Domains & Routes**. Pour `workers.dev`, copiez l’adresse complète se terminant par `.workers.dev`, jamais seulement `workers.dev`.
4. Le Worker généré route `/control/*` vers `apiTargetHost` (API dédiée) et les routes Checkout vers `checkoutTargetHost` (Checkout amont). Sur `pay.php`, `domain=` reprend l’adresse publique réellement ouverte ; il est supprimé sur `process-payment.php` et `/control/*`. Aucune cible ne doit pointer vers son propre domaine public, ce qui éviterait une boucle.
5. Aucun ancien domaine partagé PayGate ni domaine de production implicite n’est utilisé comme repli. Une page de repli NOKHBA n’est conservée que si elle est explicitement fournie comme origine HTTPS distincte.

Le bouton **« Vérifier le Checkout (lecture seule) »** effectue uniquement un `GET /control/provider-status/` via le Checkout, avec redirection manuelle et validation d’une réponse JSON. Il n’appelle ni `wallet.php`, ni `process-payment.php`, ni `payment-status.php`, et ne crée ni paiement ni session PayGate. Tant que cette preuve temporaire n’existe pas, l’administration affiche **« Domaine configuré — déploiement à vérifier »** ; **« Checkout vérifié »** n’apparaît que après ce contrôle technique réussi et pour une configuration identique.

