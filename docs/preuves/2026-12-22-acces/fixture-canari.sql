-- Données de test uniquement — jamais exécuté en production.
--
-- Insère une demande « canari » dont le nom, l'e-mail, le téléphone et les
-- notes contiennent des jetons uniques. Toute réponse anonyme qui contient
-- l'un de ces jetons est une fuite : c'est exactement le défaut constaté sur
-- /admin/leads avant le correctif.
--
-- Prérequis : le schéma doit exister (une première requête authentifiée sur
-- /admin/acces le crée via `ensureSchema`).
--
--   psql "$DATABASE_URL_DE_TEST" -f docs/preuves/2026-12-22-acces/fixture-canari.sql

insert into leads (name, business, phone, email, sector, need, budget, deadline, message, notes, status)
values (
  'CANARI-393-7f2a',
  'Société canari',
  '+21890000393',
  'canari-393@exemple.test',
  'commerce',
  'Site vitrine de test',
  '1500',
  'janvier',
  'Ligne de contrôle anonyme',
  'Note canari 393',
  'new'
);

-- Journal d'accès admin : deux lignes pour que /admin/acces ait du contenu.
insert into admin_security_events (created_at, event_type, ip, fingerprint, details)
values
  (now() - interval '12 minutes', 'login_success', '10.10.0.1', 'canari0000aaa', 'Connexion admin réussie'),
  (now() - interval '1 hour', 'login_failed', '10.10.0.2', 'canari0000bbb', 'Mot de passe invalide');

insert into admin_security_state (id, sessions_revoked_at) values (1, null)
on conflict (id) do nothing;
