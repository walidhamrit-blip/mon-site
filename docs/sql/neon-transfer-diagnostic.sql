-- Diagnostic ponctuel, en lecture seule, à exécuter dans Neon SQL Editor.
-- Ne retourne aucun contenu, code, secret ou donnée client.
-- Les octets JSON sont une approximation de la charge de résultat SQL,
-- PAS une mesure du trafic historique ni de la taille disque compressée.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';

WITH site_keys(key) AS (
  VALUES ('site_config'), ('phone_card_payments_enabled'),
    ('content_demos'), ('content_faqs'), ('content_testimonials'),
    ('content_hero'), ('content_ribbon'), ('content_why_us'),
    ('content_process'), ('content_headings'), ('content_layout'),
    ('content_apps_page'), ('content_products_page'), ('content_visuals'),
    ('content_process_step06_migrated')
), sizes AS (
  SELECT
    CASE
      WHEN key IN (SELECT key FROM site_keys) THEN 'site_settings'
      WHEN key = 'fazercards:catalog' THEN 'supplier_catalog'
      ELSE 'other_settings'
    END AS category,
    COALESCE(octet_length(value::text), 0)::bigint AS json_bytes
  FROM settings
)
SELECT category, count(*) AS setting_rows, sum(json_bytes) AS json_bytes,
  round(sum(json_bytes) / 1024.0 / 1024.0, 3) AS json_mib
FROM sizes
GROUP BY GROUPING SETS ((category), ())
ORDER BY category NULLS LAST;
-- La ligne category=NULL représente l'ancienne lecture de toute la table.
-- site_settings représente les valeurs chargées après filtrage.
COMMIT;
