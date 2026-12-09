# Audit de sécurité — Nokhba (nokhba.net.ly)

**Date :** 9 décembre 2026
**Périmètre :** dépôt `walidhamrit-blip/mon-site`, branche `arena/befee22a-mon-site`
**Méthode :** revue manuelle du code (routes API, bibliothèques de paiement, file de livraison, webhooks, administration), exécution des tests de sécurité, audit des dépendances. Aucun appel fournisseur, aucun achat, aucune livraison et aucune donnée de production n'ont été déclenchés.

---

## 1. Résumé pour le propriétaire

Le site était déjà bien protégé sur les points classiques (mot de passe admin, signatures de paiement, prix calculés côté serveur, fichiers de codes chiffrés). L'audit a néanmoins trouvé **une faille critique** et deux faiblesses réelles, **toutes corrigées dans cette branche** :

| # | Gravité | Problème | Conséquence avant correction | Statut |
|---|---|---|---|---|
| 1 | **Critique** | N'importe qui connaissant un numéro de commande pouvait s'abonner aux notifications Telegram de cette commande et **recevoir les codes du client**. | Vol de cartes cadeaux / codes de jeu. | ✅ Corrigé |
| 2 | Moyenne | La jaquette d'un produit pouvait être **écrasée avec un texte arbitraire** par n'importe quel visiteur (et le cache de la base rempli à volonté). | Fausse information affichée à tous les clients, coût base de données. | ✅ Corrigé |
| 3 | Faible | Le secret des tâches automatiques (cron) était comparé avec une méthode qui peut laisser fuiter des indices de timing. | Risque théorique de découverte du secret. | ✅ Corrigé |

Aucune valeur de secret, mot de passe ou clé n'apparaît dans ce rapport.

---

## 2. Ce qui a été vérifié et jugé solide

### Authentification et administration
- Connexion admin protégée par mot de passe, limite de tentatives (par IP + empreinte navigateur) **et** blocage persistant en base après 5 échecs en 15 minutes.
- Cookie de session : `HttpOnly`, `Secure`, préfixe `__Host-` en production, expiration 7 jours.
- Le jeton de session est signé (HMAC-SHA256) ; une révocation globale est possible depuis la page de connexion.
- Toutes les pages `/admin/*` passent par `requireAdmin()`.
- Toutes les actions serveur d'administration (plus de 60) commencent par `requireAdmin()`.
- Toutes les routes `/api/admin/*` sont protégées (16/16 vérifiées).
- En cas de base indisponible, l'authentification **échoue fermé** (personne n'est laissé entrer).

### Commandes et paiement
- Les prix sont **toujours recalculés côté serveur** à partir du catalogue ou de la configuration : le client ne peut pas envoyer un prix, une devise ou une remise.
- Quantités bornées (1 à 10), stocks et prix fournisseur revérifiés avant l'encaissement.
- L'accès à une commande exige la référence **et** le jeton de suivi (SHA-256 stocké, jamais le jeton en clair). Une mauvaise référence et un mauvais jeton donnent la même réponse « introuvable » (aucune fuite d'existence).
- Transitions de statut protégées contre les courses : `UPDATE ... WHERE status = ancien_statut`, un seul gagnant.
- Idempotence des webhooks : `webhook_events.event_key` UNIQUE, `ON CONFLICT DO NOTHING`. Un webhook rejoué ne paie ni ne livre deux fois.
- Montant et devise validés avant de marquer une commande « payée » (tolérance 0,1 %, sous-paiement refusé).
- Les commandes « flexibles » ont un montant borné par la configuration serveur.

### Fournisseurs et livraison
- Achat FazerCards protégé par une clé d'idempotence = référence de commande : un double traitement ne peut pas acheter deux fois.
- La file de livraison réserve ses tâches par `UPDATE` conditionnel : deux workers ne traitent pas le même job.
- Aucun achat fournisseur sans paiement confirmé (`orders.status = paid` vérifié juste avant l'achat).
- Coupe-circuit `FAZERCARDS_AUTO_DELIVERY` : aucune livraison automatique sans verification humaine quand il est désactivé.
- Les codes sont chiffrés en AES-256-GCM avec une clé dédiée (`DIGITAL_CODES_SECRET`), jamais en clair.
- Webhooks G2G : signature HMAC + fenêtre de temps, déduplication, aucun achat automatique en phase 1.

### API et infrastructure
- Toutes les routes `POST` publiques vérifient l'origine (CSRF) ou une signature cryptographique.
- Requêtes SQL : Drizzle avec paramètres liés ; aucune concaténation de saisie utilisateur dans le SQL brut.
- `dangerouslySetInnerHTML` réservé à du CSS serveur et au JSON-LD (avec échappement de `<`).
- En-têtes de sécurité : HSTS, CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, anti-clickjacking.
- CORS : aucune route n'active d'accès cross-origin arbitraire ; les webhooks valident une signature.
- CI/CD : lint + typecheck + 1544 tests, CodeQL, Dependabot, revue de dépendances.
- Dépendances de **production** : 1 seule vulnérabilité connue, de gravité faible (`minimatch`, hors chemin d'exécution sensible).

---

## 3. Vulnérabilité critique corrigée — vol de codes par le bot Telegram

### Ce qui se passait
La page de suivi propose un bouton « Recevoir aussi le code sur Telegram ». Ce bouton ouvrait le lien :

```
t.me/<bot>?start=order-<référence de commande>
```

Le bot abonnait alors le chat Telegram à la commande. Quand la commande était livrée, il envoyait **les codes** (numéro de carte, PIN, lien d'utilisation) dans ce chat.

Le problème : **la référence de commande n'est pas un secret**. Elle apparaît dans l'URL de suivi (`?ref=DGC-…`), dans les e-mails, et peut être partagée par erreur. Une personne mal intentionnée pouvait donc :

1. ouvrir le bot avec la référence d'un autre client ;
2. taper `/prevenir DGC-…` ;
3. recevoir les codes de ce client au moment de la livraison.

C'est exactement le scénario « utilisateur ordinaire » à éviter : aucune compétence technique, juste une référence connue.

### Ce qui a été corrigé
- Le lien Telegram est désormais **signé côté serveur** (HMAC-SHA256, 80 bits) : `order-<référence>-<jeton>`.
- Le bot **vérifie la signature** avant tout abonnement (`telegram-watch-token.ts`).
- Sans jeton valide, l'abonnement n'est accepté que si le chat Telegram est **celui qui a créé la commande** depuis la boutique Telegram.
- La saisie manuelle `/prevenir DGC-…` sans jeton est refusée avec un message expliquant comment faire depuis la page de suivi.
- Aucun jeton ne permet de lire les codes directement : il n'autorise que l'abonnement aux notifications.
- La table `telegram_order_watches` porte désormais une colonne `verified` : **seuls les abonnements autorisés reçoivent un code**. Les abonnements créés avant la correction restent en base mais ne sont plus notifiés ; le client légitime peut recliquer le bouton de la page de suivi pour réactiver le canal.

**Fichiers modifiés :** `src/lib/telegram-watch-token.ts` (nouveau), `src/lib/telegram-core.ts`, `src/lib/telegram-delivery.ts`, `src/app/api/telegram/webhook/route.ts`, `src/lib/digital-orders.ts`, `src/lib/fazercards-orders.ts`, `src/db/schema.ts`, `src/db/index.ts`.

---

## 4. Vulnérabilité moyenne corrigée — jaquettes falsifiables

### Ce qui se passait
La route `/api/covers/[slug]` génère une jaquette quand un produit n'a pas d'image. Elle acceptait trois paramètres libres dans l'URL (`title`, `platform`, `color`) et enregistrait l'image en cache **sous la clé du seul slug**.

Conséquences :
- n'importe qui pouvait demander `/api/covers/mon-produit?title=Texte arbitraire` et **écraser définitivement** la jaquette affichée à tous les visiteurs ;
- un robot pouvait créer une infinité de lignes dans `media_assets` avec des slugs inventés.

### Ce qui a été corrigé
- Le titre, la plateforme et la couleur sont désormais **relus depuis la fiche du catalogue**, jamais depuis l'URL.
- Une fiche inconnue reçoit une image mais **rien n'est écrit en base**.
- La route est limitée en débit.
- Les images légitimes restent mises en cache et servies avec un cache long.

**Fichier modifié :** `src/app/api/covers/[slug]/route.ts`.

---

## 5. Faiblesse corrigée — secret des tâches cron

Six routes cron (`/api/cron/*`) protégeaient leur accès par une comparaison `!==` du secret. Cette comparaison peut, en théorie, laisser deviner des indices sur la longueur ou le contenu du secret via le temps de réponse.

- Création d'un helper unique `hasCronSecret()` avec comparaison à temps constant.
- Le secret n'est accepté que dans l'en-tête `Authorization: Bearer` (jamais dans l'URL, où il serait journalisé).
- Les six routes utilisent désormais ce helper.

**Fichiers modifiés :** `src/lib/server-secret.ts` et les six routes `/api/cron/*`.

---

## 6. Scénarios d'abus demandés — résultats

| # | Scénario testé | Résultat |
|---|---|---|
| 1 | Client modifie le prix dans la requête | **Bloqué** — prix recalculé côté serveur, champ ignoré. |
| 2 | Client consulte la commande d'un autre | **Bloqué** — jeton de suivi requis, réponse « introuvable ». |
| 3 | Valider une commande sans paiement | **Bloqué** — statut `paid` conditionné à un webhook signé et au montant exact. |
| 4 | Rejouer plusieurs fois une notification de paiement | **Bloqué** — clé d'idempotence unique, un seul traitement. |
| 5 | Déclencher plusieurs livraisons pour une commande | **Bloqué** — `delivery_jobs.idempotency_key` unique + verrou atomique + idempotence fournisseur. |
| 6 | Accéder à une route administrative | **Bloqué** — redirection ou 401/403, aucune exception trouvée. |
| 7 | Modifier une référence de commande | **Inoffensif** — la référence seule ne suffit plus (jeton requis) ; le Telegram fixé ici bouche le dernier chemin. |
| 8 | Envoyer des quantités/valeurs anormales | **Bloqué** — schémas Zod stricts (quantité 1–10, montants bornés). |
| 9 | Webhook falsifié déclenche une livraison | **Bloqué** — HMAC NOWPayments, RSA PayGate, HMAC G2G, secret Telegram. |
| 10 | Requêtes simultanées sur la même commande | **Bloqué** — mises à jour conditionnelles et claims atomiques. |

---

## 7. Risques résiduels (à connaître, non bloquants)

1. **Limites de débit en mémoire** : sur Vercel, chaque instance a sa propre mémoire. La limite est donc « par instance », pas globale. C'est suffisant contre les abus courants ; en cas d'attaque déterminée, ajouter Upstash/Redis.
2. **Anciennes commandes sans jeton de suivi** : les commandes créées avant l'ajout du jeton restent consultables avec la seule référence. Elles sont peu nombreuses et leurs références sont aléatoires (96 bits). Recommandation : les traiter manuellement ou les migrer si nécessaire.
3. **Statut de commande via le bot (`/commande DGC-…`)** : le bot peut afficher le statut, le titre du produit et le montant à partir de la seule référence. Aucun code, aucun e-mail, aucune donnée personnelle n'est exposé. À durcir si vous voulez un secret absolu sur le statut.
4. **Jetons de session admin sans identifiant individuel** : la révocation est globale (toutes les sessions). C'est volontaire et simple ; une révocation par session nécessiterait un stockage en base.
5. **CSP avec `unsafe-inline` pour les scripts** : contrainte habituelle de Next.js. Une migration vers des nonces réduirait encore le risque XSS, mais touche toute l'application.
6. **Historique Git** : le dépôt de travail est un clone superficiel (un seul commit). L'historique complet n'a pas pu être analysé ; les secrets actuels ne sont pas versionnés et `.env.example` ne contient que des valeurs vides ou des exemples.
7. **Dépendances de développement** : `npm audit` signale une vulnérabilité critique (`cross-spawn`) dans des outils de développement (lint, drizzle-kit). Elle n'est pas dans le code exécuté en production. Dependabot est configuré pour les mettre à jour.
8. **G2G phase 1** : aucun achat automatique n'est câblé ; toutes les offres G2G doivent rester à `api_qty = 0` tant que la phase 2 n'est pas déployée.

---

## 8. Vérifications effectuées après correction

- `npx tsc --noEmit` : **aucune erreur**.
- `npm test` : **1544 tests, 0 échec** (dont 10 nouveaux tests de sécurité).
- Nouveau script : `npm run test:security`.
- `npm audit --omit=dev` : 1 vulnérabilité faible, hors chemin d'exécution sensible.

---

## 9. Ce que le propriétaire doit faire ensuite

1. **Vérifier que `SESSION_SECRET` est bien défini sur Vercel** (Variables d'environnement → Production). C'est lui qui signe les liens Telegram et les sessions admin. S'il change, les anciens liens de suivi Telegram ne fonctionneront plus (il suffira de rouvrir la page de suivi).
2. **Ne jamais partager une référence de commande** : même si le risque est maintenant bloqué, la référence reste un identifiant à ne pas diffuser.
3. **Garder `FAZERCARDS_AUTO_DELIVERY` et `G2G_AUTO_DELIVERY` désactivés** tant que la livraison automatique n'a pas été validée sur de vraies commandes.
4. **Surveiller les alertes Telegram** : achat fournisseur, blocage anti-abus, échec de livraison.
5. **Faire tourner `npm run test:security` dans la CI** (le script est déjà branché sur `npm test`).
6. Si le site subit un pic d'abus, passer les limites de débit sur un store partagé (Upstash) plutôt que la mémoire des instances.
