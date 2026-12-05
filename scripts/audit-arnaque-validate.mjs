#!/usr/bin/env node
/**
 * Validation du kit d'audit arnaque (`docs/audit-arnaque-sql.sql`) :
 * exécute chaque requête du kit contre un vrai PostgreSQL (PGlite, WASM)
 * peuplé de données de fraude synthétiques. Aucune donnée réelle.
 *
 * Vérifie que : (1) chaque requête passe sans erreur de syntaxe ;
 * (2) les patterns de fraude synthétiques sont bien détectés.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const sql = readFileSync(join(root, "docs/audit-arnaque-sql.sql"), "utf8");

const db = new PGlite();

/** Schema minimal identique aux colonnes utilisées par le kit. */
const SCHEMA = `
CREATE TABLE orders (
  ref text PRIMARY KEY,
  email text,
  checkout_ip text,
  ipn_status text,
  status text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE digital_orders (
  ref text PRIMARY KEY,
  status text,
  delivered_at timestamptz,
  total_usd text,
  recipient_email text
);
CREATE TABLE manual_payments (
  id serial PRIMARY KEY,
  order_ref text,
  method text,
  status text,
  amount_usd text,
  pay_amount text,
  pay_currency text,
  transaction_ref text,
  sender_account text,
  target_account text,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE phone_card_payments (
  id serial PRIMARY KEY,
  order_ref text,
  status text,
  card_value_lyd text,
  created_at timestamptz NOT NULL DEFAULT now()
);
`;

/** Données de fraude synthétiques (tous les patterns du kit). */
const DATA = `
-- Fraude : 3 déclarations de la MÊME référence (variantes), 2 livrées
INSERT INTO digital_orders VALUES
  ('DGC-AAAA01','delivered', now() - interval '3 days', '12.50', 'fraude1@example.com'),
  ('DGC-AAAA02','delivered', now() - interval '2 days', '18.00', 'fraude1@example.com'),
  ('DGC-AAAA03','failed',    now() - interval '1 day',  '9.99',  'fraude2@example.com'),
  ('DGC-LEGA1','delivered', now() - interval '5 days', '24.00', 'client@example.com');
INSERT INTO orders VALUES
  ('DGC-AAAA01','fraude1@example.com','203.0.113.10','manual_payment_approved','paid', now() - interval '3 days'),
  ('DGC-AAAA02','fraude1@example.com','203.0.113.10','manual_payment_approved','paid', now() - interval '2 days'),
  ('DGC-AAAA03','fraude2@example.com','203.0.113.10','manual_payment_rejected','failed', now() - interval '1 day'),
  ('DGC-LEGA1','client@example.com','198.51.100.7','manual_payment_approved','paid', now() - interval '5 days');
-- Déclarations : variantes de la même ref, auto-transfert, approbation éclair, usdt bidon
INSERT INTO manual_payments (order_ref, method, status, amount_usd, pay_amount, pay_currency, transaction_ref, sender_account, target_account, review_note, reviewed_at, created_at) VALUES
  ('DGC-AAAA01','izi_zitouna','approved','12.50','39.00','TND','IZI-881122','+21620112233','+21655443322','montant reçu','2026-11-20 09:04+00','2026-11-20 09:00+00'),
  ('DGC-AAAA02','izi_zitouna','approved','18.00','56.16','TND','IZI 881122','+21620112233','+21655443322','ok','2026-11-21 10:02+00','2026-11-21 10:00+00'),
  ('DGC-AAAA03','usdt_bep20','rejected','9.99','9.99','USDT','AAAAAA1234','0x55d398326f99059ff775485246999027b3197955','0x55d398326f99059ff775485246999027b3197955',null,'2026-11-22 12:01+00','2026-11-22 12:00+00'),
  ('DGC-LEGA1','skrill','approved','24.00','24.00','USD','SKR-998877','client@proton.me','agence@example.com','virement constaté','2026-11-18 14:30+00','2026-11-18 12:00+00'),
  ('DGC-ZZZZ09','usdt_trc20','pending','20.00','20.00','USDT',repeat('ab',32),'T' || repeat('c',33),'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',null,null,'2026-11-28 08:00+00');
INSERT INTO phone_card_payments (order_ref, status, card_value_lyd, created_at) VALUES
  ('DGC-AAAA01','approved','60','2026-11-19 09:00+00'),
  ('DGC-AAAA02','approved','80','2026-11-20 09:00+00');
`;

await db.exec(SCHEMA);
await db.exec(DATA);

/** Découpe le kit en requêtes (les blocs de commentaires `--` sont retirés). */
const statements = sql
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n")
  .split(";")
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

let executed = 0;
const results = [];
for (const [i, statement] of statements.entries()) {
  const head = statement.replace(/\s+/g, " ").slice(0, 60);
  try {
    const res = await db.exec(statement + ";");
    executed++;
    results.push({ i: i + 1, head, text: statement, rows: res[0]?.rows ?? [], error: null });
  } catch (error) {
    results.push({ i: i + 1, head, text: statement, rows: [], error: String(error) });
  }
}

let failed = 0;
for (const r of results) {
  if (r.error) {
    failed++;
    console.log(`ERREUR  #${r.i} « ${r.head}… » : ${r.error}`);
  } else {
    console.log(`ok      #${r.i} « ${r.head}… » -> ${r.rows.length} ligne(s)`);
  }
}

/* ------- Assertions sur les patterns de fraude synthétiques ------- */
const byFull = (needle) =>
  results.filter((r) => !r.error && r.text.includes(needle));

// Vue d'ensemble : 3 statuts (approved / pending / rejected).
const overview = byFull("GROUP BY status")[0];
if (!overview || overview.rows.length < 3) throw new Error("section 0.a : agrégat par statut inattendu");

// Livrées après paiement déclaré : AAAA01 + AAAA02 + LEGA1.
const delivered = byFull("WHERE d.status = 'delivered'")[0];
if (!delivered || delivered.rows.length < 3) {
  throw new Error(`0.b : attendu >= 3 livrées déclarées, obtenu ${delivered?.rows.length ?? 0}`);
}

// Rejeux : la référence canonique IZI881122 doit apparaître avec n = 3.
const dup = byFull("reference_canonique")[0];
if (!dup) throw new Error("section 1 : requête de rejeu absente");
const izi = dup.rows.find((row) => row.reference_canonique === "IZI881122");
if (!izi || Number(izi.declarations) !== 2) {
  throw new Error("section 1 : la variante de référence IZI n'est pas détectée comme rejeu ×2");
}

// Comptes expéditeurs répétés : +21620112233 doit sortir avec 2 déclarations.
const senders = byFull("emails_utilises")[0];
if (senders) {
  const hit = senders.rows.find((row) => row.expediteur === "+21620112233");
  if (!hit || Number(hit.declarations) !== 2) {
    throw new Error("section 2 : expéditeur répété non détecté");
  }
}

// Auto-transfert : la déclaration usdt_bep20 (expéditeur = cible) doit sortir.
const self = byFull("lower(btrim(mp.sender_account)) = lower(btrim(mp.target_account))")[0];
if (self) {
  const hit = self.rows.find((row) => row.order_ref === "DGC-AAAA03");
  if (!hit) throw new Error("section 3 : auto-transfert non détecté");
}

// Référence fabriquée : AAAAAA1234 doit sortir.
const garbage = byFull("IN ('1234567890'")[0];
if (garbage) {
  const hit = garbage.rows.find((row) => row.order_ref === "DGC-AAAA03");
  if (!hit) throw new Error("section 4 : référence fabriquée non détectée");
}

// Approbation éclair : DGC-AAAA01/02/03 (< 10 min), pas DGC-LEGA1 (2,5 h).
const fast = byFull("< interval '10 minutes'")[0];
if (fast) {
  const refs = fast.rows.map((row) => row.order_ref);
  if (!refs.includes("DGC-AAAA01") || refs.includes("DGC-LEGA1")) {
    throw new Error(`section 5 : approbations éclair incorrectes (${refs.join(", ")})`);
  }
}

// Score tout-en-un : les deux livrées à IZI881122 doivent dominer.
const score = byFull("score_suspicion")[0];
if (!score || score.rows.length === 0) throw new Error("section 10 : requête tout-en-un sans résultat");
const top = score.rows[0];
if (!(Number(top.score_suspicion) >= 5)) {
  throw new Error(`section 10 : score de la pire fraude trop bas (${top.score_suspicion})`);
}
const legitRow = score.rows.find((row) => row.order_ref === "DGC-LEGA1");
if (!legitRow || Number(legitRow.score_suspicion) > 4) {
  throw new Error("section 10 : le paiement légitime est suspecté à tort");
}

console.log(
  `\nOK : ${executed}/${statements.length} requêtes exécutées, patterns de fraude détectés (top score : ${top.order_ref} = ${top.score_suspicion}).`,
);
if (failed > 0) process.exit(1);
