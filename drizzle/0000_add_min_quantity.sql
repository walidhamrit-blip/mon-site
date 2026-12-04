-- Migration : ajout de la colonne min_quantity sur digital_denominations.
--
-- Objectif : garantir que chaque commande atteigne au moins 1,50 USDT en
-- imposant une quantité minimale d'achat pour les montants dont le prix
-- unitaire est < 1,50 USDT (règle : min = plafond(1,50 / prix unitaire)).
--
-- Sur Vercel, les tables sont créées automatiquement par ensureSchema()
-- (src/db/index.ts) qui ajoute déjà la colonne. Ce script sert au rendu
-- local / Neon hors-Vercel et au backfill des lignes existantes.

-- 1) Ajout de la colonne (idempotent).
ALTER TABLE digital_denominations
  ADD COLUMN IF NOT EXISTS min_quantity integer NOT NULL DEFAULT 1;

-- 2) Backfill : on ne touche qu'aux montants dont le prix unitaire est < 1,50
--    USDT et dont la quantité minimale calculée est > 1. Les autres gardent
--    leur valeur (1 par défaut = pas de minimum). Valeur NON plafonnée : si
--    elle dépasse la quantité max par commande, le montant ne peut pas être
--    commandé seul (aucune commande < 1,50 USDT). Aucun prix ni nom modifié.
UPDATE digital_denominations
SET min_quantity = GREATEST(1, CEIL(1.50 / NULLIF(price_usd::numeric, 0)))
WHERE
  price_usd::numeric > 0
  AND CEIL(1.50 / NULLIF(price_usd::numeric, 0)) > 1;
