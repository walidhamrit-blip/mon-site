# Réduction de la consommation Neon — 2 décembre 2026

## Périmètre et niveau de preuve

Les changements réduisent des lectures inutiles observées dans le code. Ils
ne prouvent pas que ces lectures expliquent à elles seules le trafic facturé.
Aucune métrique de production avant/après n'a été collectée dans cette session.
Aucun réglage Neon, projet, sauvegarde ou cron de production n'a été modifié.
Ces changements doivent être déployés avant de produire des économies.

## Correctifs

1. `getSiteData()` sélectionne uniquement `key` et `value`, pour les clés
   déclarées dans `SETTINGS_KEYS` et le marqueur de migration du processus.
   Le filtrage se fait **dans SQL**, avant transfert vers le serveur.
   Le catalogue FazerCards (`fazercards:catalog`), les journaux et les futures
   clés opérationnelles restent hors de cette lecture. Toute nouvelle donnée
   consommée par `buildSiteData()` doit être ajoutée à cette liste.
2. Le layout racine et ses métadonnées utilisent `getSiteDataCachedShared()`,
   comme le layout public. Le cache React précédemment utilisé au niveau
   racine ne dédupliquait que dans une requête : il ne protégeait donc pas
   Neon entre visites. Le cache de données partagé a un TTL existant de
   300 secondes et le tag `site-data` ; les écritures admin l'invalident déjà.
   Les en-têtes/langues et la résolution de locale restent hors du cache.
   Le raccourci Telegram, sans lecture des réglages d'agence, est conservé.
3. Le worker G2G ne présélectionne que les IDs des candidats. Les corps
   complets ne sont renvoyés que par la réclamation conditionnelle
   `UPDATE ... RETURNING`, comme auparavant. Les baux, critères d'éligibilité,
   tentatives, achats, contrôles de paiement et fréquences ne changent pas.

Le TTL déclenche une revalidation ; ce n'est **pas** une garantie de fraîcheur
stricte à 300 secondes. Next peut servir une entrée périmée pendant son
rafraîchissement. Une invalidation ratée, une panne de base, une écriture SQL
hors application ou un autre environnement/déploiement restent des risques.

Les lectures directes `getSiteData()` et les lectures opérationnelles de
l'état des paiements restent fraîches. Aucun cache supplémentaire ne porte
sur les commandes, les codes ou les vérifications fournisseur à la caisse.

## Vérification locale

```sh
node --test scripts/neon-cost.test.mjs scripts/catalog-cache.test.mjs \
  scripts/g2g-delivery.test.mjs scripts/phone-card-availability.test.mjs \
  scripts/process-migration.test.mjs scripts/website-offer.test.mjs
npm run typecheck
npm run lint
```

Le nouveau test exécute le vrai store avec le générateur SQL Drizzle et un
pilote sans réseau. Une copie de référence du store au commit
`576ed2e1d3daf61afcfde37164e8ff8ac39d613b`, conservée dans
`scripts/fixtures/neon-store-before.ts.txt` et protégée par empreinte SHA-256,
permet une comparaison différentielle sur 31 jeux (toutes les clés, aucune,
chaque clé absente, chaque clé seule, valeurs JSON null). Les 14 clés sont
également comparées à celles de l'ancien store.

Un test supplémentaire exécute les vraies API Next `unstable_cache`,
`updateTag`, `revalidateTag`, `revalidatePath` et `IncrementalCache` avec deux
contextes indépendants partageant un backend de test. Il vérifie le hit entre
contextes, l'upsert admin, la relecture immédiate, plusieurs requêtes
ultérieures, le repli Route Handler et la suppression avec retour aux défauts.
Le backend et la base sont simulés : ce n'est pas un test distribué Vercel.

Une empreinte du module G2G exécutable d'origine vérifie que seule la projection
du SELECT diffère. Le tri existant n'est pas total en cas de dates ex aequo ;
aucune garantie nouvelle d'ordre stable ou d'exécution exactement une fois
n'est introduite. Aucun achat fournisseur réel n'est lancé.

Le test Il vérifie la projection SQL, la liste des clés,
les réglages personnalisés, l'état frais du paiement manuel et le repli en
cas de panne. Des tests de câblage verrouillent le cache racine et la
présélection G2G.

## Mesure après déploiement

1. Noter l'heure du déploiement. Dans Neon, relever par projet et par compute
   le transfert quotidien, les CU-heures et les périodes d'activité sur une
   fenêtre comparable avant/après (au moins 48–72 h, idéalement 7 jours).
   Comparer aussi le trafic visiteurs/commandes pour éviter une fausse baisse.
2. Exécuter **une seule fois**, si nécessaire, le diagnostic
   `docs/sql/neon-transfer-diagnostic.sql`. Il agrège la taille textuelle des
   valeurs côté base ; il ne télécharge pas le catalogue ni les secrets.
   Comparer `site_settings` au total (ligne sans catégorie) pour estimer les
   octets évités **par ancienne lecture des réglages**, pas par visite.
3. Vérifier dans l'admin : modifier un texte ou le thème, puis vérifier son
   apparition sur le site et dans les métadonnées sans attendre le TTL.
   Vérifier aussi les rendus arabe/anglais et la boutique Telegram.
4. Sur environnement de test, vérifier le parcours paiement/livraison et les
   reprises. Ne pas lancer un achat fournisseur réel juste pour ce diagnostic.
5. Si le transfert reste élevé, examiner les gros résultats SQL et les
   lectures du catalogue sur instances froides. Vérifier dans les logs les
   éventuels refus/erreurs de cache Next ; ne pas supposer un taux de succès.

Le calcul peut rester proche de son niveau antérieur : un cron chaque minute
peut empêcher la mise en veille même avec une requête minuscule. Ces correctifs
ne promettent donc pas une réduction proportionnelle des CU-heures.

## Deuxième phase : réglages Neon et calcul

À effectuer avec accès à la console et après mesure :

- contrôler la taille minimale/maximale réelle et le délai de mise en veille ;
- identifier les projets/computes inactifs, y compris les environnements de
  prévisualisation ; aucune suppression sans identification et accord ;
- vérifier le volume de DDL exécuté par `ensureSchema()` aux démarrages froids.
  Son déplacement vers une migration de déploiement nécessite une procédure
  et un garde-fou de version de schéma ; ne pas simplement le désactiver ;
- configurer les alertes de consommation disponibles. Un plafond dur qui
  suspend la base peut aussi fermer la boutique ; ne pas l'activer sans
  décision explicite ;
- si les CU-heures restent trop élevées, étudier une planification de livraison
  à la demande ou une fréquence différente, en documentant les délais,
  la reprise après panne et l'idempotence. Ne pas couper les crons existants
  avant d'avoir une alternative fiable.

## Retour arrière

Restaurer les trois fichiers applicatifs modifiés et redéployer. Aucune
migration de données ni de schéma n'est nécessaire dans un sens ou l'autre.
