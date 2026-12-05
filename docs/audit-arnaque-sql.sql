-- ============================================================================
-- AUDIT ARNAQUE — PAIEMENTS DÉCLARÉS (à exécuter dans la console SQL Neon)
-- ============================================================================
-- Contexte : la base de production du site est hébergée sur Neon
-- (console.neon.tech), PAS sur Supabase. Ce fichier contient toutes les
-- requêtes pour extraire les preuves de l'arnaque au faux virement déclaré.
--
-- MODE D'EMPLOI :
--   1. Ouvre console.neon.tech → ton projet → « SQL Editor ».
--   2. Exécute les requêtes SECTION PAR SECTION (elles sont indépendantes).
--   3. Copie-colle les résultats ici dans la conversation : je les analyse
--      et je te sors la liste des commandes frauduleuses + les montants.
--
-- Aucune écriture : tout est en lecture seule. Aucune donnée n'est modifiée.
-- ============================================================================


-- ============================================================================
-- SECTION 0 — VUE D'ENSEMBLE (l'ampleur des dégâts)
-- ============================================================================

-- 0.a Tous les paiements déclarés par statut
SELECT status,
       count(*)                AS declarations,
       sum(amount_usd::numeric) AS total_commande_usd,
       min(created_at)         AS premiere,
       max(created_at)         AS derniere
FROM manual_payments
GROUP BY status
ORDER BY status;

-- 0.b Les cartes RÉELLEMENT LIVRÉES après un paiement déclaré
--     (c'est la perte directe : code acheté chez FazerCards avec ton solde)
SELECT mp.order_ref,
       mp.method,
       mp.status               AS paiement,
       mp.pay_amount || ' ' || mp.pay_currency AS montant_attendu,
       mp.amount_usd           AS total_commande_usd,
       mp.transaction_ref      AS reference_declaree,
       mp.sender_account       AS expediteur_declare,
       mp.review_note          AS note_revue,
       mp.reviewed_at,
       d.status               AS commande_digitale,
       d.delivered_at,
       d.total_usd,
       d.recipient_email
FROM manual_payments mp
JOIN digital_orders d ON d.ref = mp.order_ref
WHERE d.status = 'delivered'
ORDER BY d.delivered_at DESC NULLS LAST;

-- 0.c Total livré via paiements déclarés (le chiffre du préjudice)
SELECT count(*)                          AS commandes_livrees,
       coalesce(sum(d.total_usd::numeric), 0) AS total_livre_usd
FROM manual_payments mp
JOIN digital_orders d ON d.ref = mp.order_ref
WHERE d.status = 'delivered';


-- ============================================================================
-- SECTION 1 — REJEUX : MÊME RÉFÉRENCE DE TRANSACTION UTILISÉE PLUSIEURS FOIS
-- (la normalisation MAJ + sans espaces/tirets rattrape IZI-881122 /
--  IZI 881122 / izi881122 déclarés comme « preuves différentes »)
-- ============================================================================

SELECT regexp_replace(upper(transaction_ref), '[[:space:]-]+', '', 'g') AS reference_canonique,
       count(*)                                                        AS declarations,
       array_agg(mp.order_ref ORDER BY mp.created_at)                        AS commandes,
       array_agg(mp.status ORDER BY mp.created_at)                           AS statuts,
       array_agg(mp.method ORDER BY mp.created_at)                    AS moyens,
       array_agg(coalesce(d.recipient_email, o.email) ORDER BY mp.created_at) AS clients
FROM manual_payments mp
LEFT JOIN digital_orders d ON d.ref = mp.order_ref
LEFT JOIN orders o ON o.ref = mp.order_ref
GROUP BY 1
HAVING count(*) > 1
ORDER BY count(*) DESC;


-- ============================================================================
-- SECTION 2 — COMPTES EXPÉDITEURS QUI REVIENNENT (même « client » multi-comptes)
-- ============================================================================

SELECT lower(btrim(sender_account)) AS expediteur,
       count(*)                     AS declarations,
       array_agg(mp.order_ref ORDER BY mp.created_at) AS commandes,
       array_agg(mp.status ORDER BY mp.created_at)    AS statuts,
       array_agg(distinct coalesce(d.recipient_email, o.email)) AS emails_utilises
FROM manual_payments mp
LEFT JOIN digital_orders d ON d.ref = mp.order_ref
LEFT JOIN orders o ON o.ref = mp.order_ref
GROUP BY 1
HAVING count(*) > 1
ORDER BY count(*) DESC
LIMIT 50;


-- ============================================================================
-- SECTION 3 — AUTO-TRANSFERTS : l'expéditeur déclaré EST le compte à créditer
-- (personne ne s'envoie de l'argent à soi-même : signature de déclaration vide)
-- ============================================================================

SELECT mp.order_ref,
       mp.method,
       mp.sender_account,
       mp.target_account,
       mp.status,
       mp.transaction_ref
FROM manual_payments mp
WHERE lower(btrim(mp.sender_account)) = lower(btrim(mp.target_account))
   OR lower(regexp_replace(mp.sender_account, '\s', '', 'g'))
    = lower(regexp_replace(mp.target_account, '\s', '', 'g'))
ORDER BY mp.created_at DESC;


-- ============================================================================
-- SECTION 4 — RÉFÉRENCES MANIFESTEMENT FABRIQUÉES
-- (un seul caractère répété, blocs collés, pseudo-séquences clavier)
-- ============================================================================

SELECT mp.order_ref,
       mp.method,
       mp.transaction_ref,
       mp.sender_account,
       mp.status,
       mp.created_at
FROM manual_payments mp
WHERE regexp_replace(upper(mp.transaction_ref), '[[:space:]-]+', '', 'g')
      ~ '^(.)\1+$'                                   -- AAAAAA / 1111111
   OR regexp_replace(upper(mp.transaction_ref), '[[:space:]-]+', '', 'g')
      ~ '(.)\1{5,}'                                  -- contient AAAAAA+
   OR lower(regexp_replace(mp.transaction_ref, '[[:space:]-]+', '', 'g'))
      IN ('1234567890','0123456789','9876543210','qwertyuiop','azertyuiop',
          'abcdefghijklmnopqrstuvwxyz','test','testing','1234','000000')
ORDER BY mp.created_at DESC;


-- ============================================================================
-- SECTION 5 — APPROBATIONS ÉCLAIR (acceptées en moins de 10 minutes)
-- (aucun humain n'a pu confronter un relevé bancaire aussi vite)
-- ============================================================================

SELECT mp.order_ref,
       mp.method,
       mp.status,
       mp.created_at          AS declaration,
       mp.reviewed_at         AS decision,
       EXTRACT(EPOCH FROM (mp.reviewed_at - mp.created_at))/60 AS minutes,
       mp.pay_amount || ' ' || mp.pay_currency AS montant_attendu,
       d.status              AS commande_digitale,
       d.delivered_at
FROM manual_payments mp
LEFT JOIN digital_orders d ON d.ref = mp.order_ref
WHERE mp.reviewed_at IS NOT NULL
  AND mp.reviewed_at - mp.created_at < interval '10 minutes'
ORDER BY mp.reviewed_at DESC;


-- ============================================================================
-- SECTION 6 — MÉTHODES USDT DIRECTES : HASH INVÉRIFIABLES SUR LA CHAÎNE
-- (formats BEP20/Polygon = 0x + 64 hex ; TRON = 64 hex ; tout le reste
--  était une « preuve » impossible à vérifier → quasi certaine fraude)
-- ============================================================================

SELECT mp.order_ref,
       mp.method,
       mp.transaction_ref,
       mp.sender_account,
       mp.status,
       CASE
         WHEN mp.method IN ('usdt_bep20','usdt_polygon')
              AND mp.transaction_ref ~ '^0x[0-9a-fA-F]{64}$'  THEN 'format_ok'
         WHEN mp.method = 'usdt_trc20'
              AND mp.transaction_ref ~ '^[0-9a-fA-F]{64}$'    THEN 'format_ok'
         ELSE 'FORMAT_INVALIDE OU INVÉRIFIABLE'
       END AS diagnostic
FROM manual_payments mp
WHERE mp.method LIKE 'usdt_%'
ORDER BY mp.created_at DESC;


-- ============================================================================
-- SECTION 7 — IDENTITÉS RÉPÉTÉES (e-mails & IP de checkout qui reviennent)
-- (repère les multi-comptes derrière un seul fraudeur, même après refus)
-- ============================================================================

-- 7.a Par e-mail client
SELECT lower(btrim(o.email)) AS email,
       count(*)              AS commandes,
       count(*) FILTER (WHERE o.ipn_status = 'manual_payment_rejected') AS refusees,
       count(*) FILTER (WHERE o.ipn_status = 'manual_payment_approved') AS acceptees,
       array_agg(o.ref ORDER BY o.created_at) AS commandes_refs,
       max(o.created_at) AS derniere
FROM orders o
WHERE o.ipn_status LIKE 'manual_payment_%'
GROUP BY 1
HAVING count(*) > 1
ORDER BY count(*) DESC
LIMIT 50;

-- 7.b Par IP de checkout (même derrière des e-mails différents)
SELECT o.checkout_ip AS ip,
       count(*)      AS commandes,
       count(distinct lower(btrim(o.email))) AS emails_distincts,
       count(*) FILTER (WHERE o.ipn_status = 'manual_payment_rejected') AS refusees,
       count(*) FILTER (WHERE o.ipn_status = 'manual_payment_approved') AS acceptees,
       array_agg(distinct lower(btrim(o.email))) FILTER (WHERE o.email IS NOT NULL) AS emails
FROM orders o
WHERE o.ipn_status LIKE 'manual_payment_%' AND o.checkout_ip IS NOT NULL
GROUP BY 1
HAVING count(*) > 1
ORDER BY count(*) DESC
LIMIT 50;


-- ============================================================================
-- SECTION 8 — CARTES TÉLÉPHONIQUES : le même schéma d'abus éventuel
-- (une même adresse qui déclare plusieurs cartes, refusées ou acceptées)
-- ============================================================================

SELECT lower(btrim(o.email)) AS email,
       count(*)              AS cartes,
       array_agg(pcp.status ORDER BY pcp.created_at) AS statuts,
       array_agg(pcp.card_value_lyd ORDER BY pcp.created_at) AS valeurs_lyd,
       max(pcp.created_at)   AS derniere
FROM phone_card_payments pcp
JOIN orders o ON o.ref = pcp.order_ref
GROUP BY 1
HAVING count(*) > 1
ORDER BY count(*) DESC
LIMIT 50;


-- ============================================================================
-- SECTION 9 — REÇUS DÉJÀ ACCEPTÉS AVEC NOTE SUSPECTE (contrôle croisé)
-- ============================================================================

SELECT mp.order_ref,
       mp.method,
       mp.status,
       mp.pay_amount || ' ' || mp.pay_currency AS montant_attendu,
       mp.transaction_ref,
       mp.review_note,
       d.status  AS commande_digitale,
       d.delivered_at
FROM manual_payments mp
LEFT JOIN digital_orders d ON d.ref = mp.order_ref
WHERE mp.status = 'approved'
  AND (
        mp.transaction_ref IS NULL
     OR length(regexp_replace(mp.transaction_ref, '[[:space:]-]+', '', 'g')) < 5
     OR d.status = 'delivered'   -- tout accepté-livré mérite une relecture
  )
ORDER BY d.delivered_at DESC NULLS LAST;


-- ============================================================================
-- SECTION 10 — REQUÊTE TOUT-EN-UN : SCORE DE SUSPICION PAR DÉCLARATION
-- (à lancer en premier si vous ne devez exécuter qu'UNE seule requête)
-- Score : preuve réutilisée (+2 par réutilisation), auto-transfert (+1),
-- approbation éclair (+1), référence fabriquée (+1), USDT invérifiable (+1),
-- commande livrée (+2). Score >= 3 = quasi-certitude de fraude.
-- ============================================================================

WITH refs AS (
  SELECT regexp_replace(upper(transaction_ref), '[[:space:]-]+', '', 'g') AS canonical,
         count(*) AS n
  FROM manual_payments
  GROUP BY 1
),
senders AS (
  SELECT lower(btrim(sender_account)) AS sender_key, count(*) AS n
  FROM manual_payments
  GROUP BY 1
)
SELECT mp.order_ref,
       mp.method,
       mp.status                                              AS paiement,
       mp.pay_amount || ' ' || mp.pay_currency                AS attendu,
       mp.transaction_ref                                     AS reference,
       mp.sender_account                                      AS expediteur,
       coalesce(d.status, 'hors boutique')                   AS commande,
       d.total_usd,
       coalesce(r.n, 1)                                       AS fois_reference,
       coalesce(s.n, 1)                                       AS fois_expediteur,
       CASE WHEN lower(regexp_replace(mp.sender_account, '\s', '', 'g'))
              = lower(regexp_replace(mp.target_account, '\s', '', 'g'))
            THEN 1 ELSE 0 END                                 AS auto_transfert,
       CASE WHEN mp.reviewed_at IS NOT NULL
             AND mp.reviewed_at - mp.created_at < interval '10 minutes'
            THEN 1 ELSE 0 END                                 AS approbation_eclair,
       CASE WHEN regexp_replace(upper(mp.transaction_ref), '[[:space:]-]+', '', 'g') ~ '(.)\1{5,}'
            THEN 1 ELSE 0 END                                 AS reference_fabriquee,
       CASE WHEN mp.method LIKE 'usdt_%' AND NOT (
              (mp.method IN ('usdt_bep20', 'usdt_polygon')
                AND mp.transaction_ref ~ '^0x[0-9a-fA-F]{64}$')
           OR (mp.method = 'usdt_trc20'
                AND mp.transaction_ref ~ '^[0-9a-fA-F]{64}$')
           OR mp.method IN ('usdt_ton', 'usdt_sol'))
            THEN 1 ELSE 0 END                                 AS usdt_inverifiable,
       CASE WHEN d.status = 'delivered' THEN 1 ELSE 0 END    AS livree,
       (GREATEST(coalesce(r.n, 1) - 1, 0) * 2
          + GREATEST(coalesce(s.n, 1) - 1, 0)
          + CASE WHEN lower(regexp_replace(mp.sender_account, '\s', '', 'g'))
                   = lower(regexp_replace(mp.target_account, '\s', '', 'g'))
                 THEN 1 ELSE 0 END
          + CASE WHEN mp.reviewed_at IS NOT NULL
                  AND mp.reviewed_at - mp.created_at < interval '10 minutes'
                 THEN 1 ELSE 0 END
          + CASE WHEN regexp_replace(upper(mp.transaction_ref), '[[:space:]-]+', '', 'g') ~ '(.)\1{5,}'
                 THEN 1 ELSE 0 END
          + CASE WHEN mp.method LIKE 'usdt_%' AND NOT (
                   (mp.method IN ('usdt_bep20', 'usdt_polygon')
                     AND mp.transaction_ref ~ '^0x[0-9a-fA-F]{64}$')
                OR (mp.method = 'usdt_trc20'
                     AND mp.transaction_ref ~ '^[0-9a-fA-F]{64}$')
                OR mp.method IN ('usdt_ton', 'usdt_sol'))
                 THEN 1 ELSE 0 END
          + CASE WHEN d.status = 'delivered' THEN 2 ELSE 0 END
       )                                                      AS score_suspicion
FROM manual_payments mp
LEFT JOIN refs r
  ON r.canonical = regexp_replace(upper(mp.transaction_ref), '[[:space:]-]+', '', 'g')
LEFT JOIN senders s
  ON s.sender_key = lower(btrim(mp.sender_account))
LEFT JOIN digital_orders d ON d.ref = mp.order_ref
ORDER BY score_suspicion DESC, mp.created_at DESC;

