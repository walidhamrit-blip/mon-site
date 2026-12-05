#!/usr/bin/env node
/**
 * Garde-fous de sécurité posés après l'arnaque aux paiements déclarés
 * (novembre) : anti-rejeu des preuves, validation stricte par rail USDT,
 * vérification on-chain automatique, plafond de risque de la boutique de
 * codes, isolation des canaux, blocage anti-abus accéléré et sécurité
 * /admin (gate persistant + révocation de sessions).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  canonicalManualPaymentRef,
  canonicalTxFingerprint,
  checkManualPaymentRefTail,
  manualPaymentCoversQuote,
  manualPaymentEvidenceRules,
  manualPaymentRail,
  manualPaymentSelfTransfer,
  manualPaymentTxFingerprint,
  resolveManualPaymentGate,
  validateManualPaymentInput,
} from "../src/lib/manual-payment-core.ts";
import {
  decideOnchainTransfer,
  manualOnchainExplorerUrl,
  onchainAmountCovers,
  onchainRawUnitsToAmount,
  ONCHAIN_MAX_AGE_HOURS,
} from "../src/lib/manual-onchain-core.ts";

process.env.SESSION_SECRET ??= "test-secret-manual-payment-security";
const { createSessionToken, sessionIssuedAt } = await import(
  "../src/lib/session-token.ts"
);

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");

/** Retire commentaires et espaces pour tester du code, pas des commentaires. */
const code = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");

test("l'empreinte anti-rejeu normalise les variantes d'une même référence", () => {
  // Arnaque : IZI-881122 / IZI 881122 / izi881122 déclarés comme preuves
  // « différentes ». La clé canonique les fait toutes tomber sur une ligne.
  assert.equal(canonicalManualPaymentRef("IZI-881122"), "IZI881122");
  assert.equal(canonicalManualPaymentRef("izi 881122"), "IZI881122");
  assert.equal(canonicalManualPaymentRef("  NET\t12345 "), "NET12345");
  assert.equal(
    manualPaymentTxFingerprint("izi_zitouna", "IZI-881122"),
    "izi_zitouna:IZI881122",
  );
  // Rail partagé : un TxHash USDT ne peut pas être re-déclaré sur une autre
  // chaîne (BEP20 → TRC20 → …) — toutes les méthodes usdt_* collent à
  // « onchain ».
  for (const method of ["usdt_bep20", "usdt_trc20", "usdt_ton", "usdt_polygon", "usdt_sol"]) {
    assert.equal(manualPaymentRail(method), "onchain");
    assert.equal(
      manualPaymentTxFingerprint(method, "0x" + "ab".repeat(32)),
      "onchain:0X" + "AB".repeat(32),
    );
  }
  assert.equal(manualPaymentRail("skrill"), "skrill");
  assert.equal(manualPaymentTxFingerprint("skrill", "   "), null);
});

test("les doublons historiques gardent une empreinte lisible mais canoniquement identique", () => {
  assert.equal(
    canonicalTxFingerprint("skrill:SKR998877#legacy-dup-42"),
    "skrill:SKR998877",
  );
  assert.equal(canonicalTxFingerprint("skrill:SKR998877"), "skrill:SKR998877");
  assert.equal(canonicalTxFingerprint(null), null);
});

test("les références fabriquées (caractères répétés, pseudo-séquences) sont refusées", () => {
  const base = { senderName: "Client Test", senderAccount: "client@example.com" };
  for (const ref of ["AAAAAAA", "111111111", "abc", "123", "1234567890", "azertyuiop"]) {
    const result = validateManualPaymentInput({ ...base, method: "skrill", transactionRef: ref });
    assert.equal(result.ok, false, `référence acceptée à tort : ${ref}`);
  }
  // Les vraies références restent valides (contrat des tests existants).
  for (const ref of ["IZI-881122", "SKR-998877", "NET\t12345"]) {
    const result = validateManualPaymentInput({ ...base, method: "skrill", transactionRef: ref });
    assert.equal(result.ok, true, `référence légitime refusée : ${ref}`);
  }
});

test("chaque méthode USDT exige une preuve au format exact de sa chaîne", () => {
  const bep20 = manualPaymentEvidenceRules("usdt_bep20");
  assert.ok(bep20);
  assert.ok(bep20.hashRe.test("0x" + "ab".repeat(32)));
  assert.ok(!bep20.hashRe.test("TR"+ "ab".repeat(31))); // hash TRON ≠ BEP20
  assert.ok(!bep20.hashRe.test("0x" + "ab".repeat(31))); // trop court
  assert.ok(bep20.senderRe.test("0x" + "cd".repeat(20)));
  assert.ok(!bep20.senderRe.test("T" + "cd".repeat(33)));

  const trc20 = manualPaymentEvidenceRules("usdt_trc20");
  assert.ok(trc20);
  assert.ok(trc20.hashRe.test("ab".repeat(32))); // 64 hex sans 0x
  assert.ok(!trc20.hashRe.test("0x" + "ab".repeat(32)));
  assert.ok(trc20.senderRe.test("T" + "cd".repeat(16) + "c")); // T + 33 base58
  assert.ok(!trc20.senderRe.test("T" + "cd".repeat(32))); // trop long
  assert.ok(!trc20.senderRe.test("0x" + "cd".repeat(20)));

  const sol = manualPaymentEvidenceRules("usdt_sol");
  assert.ok(sol);
  assert.ok(sol.hashRe.test("3pQb".repeat(22))); // 88 base58
  assert.ok(!sol.hashRe.test("0lO1".repeat(22))); // caractères hors base58
  assert.ok(sol.senderRe.test("4nd".repeat(11))); // 33 base58

  const ton = manualPaymentEvidenceRules("usdt_ton");
  assert.ok(ton);
  assert.ok(ton.hashRe.test("a".repeat(64)));
  assert.ok(!ton.hashRe.test("a".repeat(30)));

  assert.equal(manualPaymentEvidenceRules("skrill"), null);
});

test("une preuve USDT dont l'expéditeur est le compte à créditer est refusée", () => {
  const account = "0x" + "ab".repeat(20);
  assert.equal(manualPaymentSelfTransfer(account, " 0X" + "AB".repeat(20) + " "), true);
  assert.equal(manualPaymentSelfTransfer("client@example.com", "agence@example.com"), false);
  assert.equal(manualPaymentSelfTransfer("client@example.com", ""), false);
});

test("un montant reçu inférieur au devis n'accepte jamais la commande", () => {
  assert.equal(manualPaymentCoversQuote("100", "100"), true);
  assert.equal(manualPaymentCoversQuote(100.01, 100), true);
  assert.equal(manualPaymentCoversQuote(99.99, 100), false);
  assert.equal(manualPaymentCoversQuote("abc", "100"), false);
  assert.equal(manualPaymentCoversQuote(0, "100"), false);
  assert.equal(manualPaymentCoversQuote(-5, "100"), false);
});

test("les 4 derniers caractères confirment que la bonne ligne du relevé est vérifiée", () => {
  const ref = "skr-998877";
  assert.equal(checkManualPaymentRefTail("8877", ref), null);
  assert.equal(checkManualPaymentRefTail(" 88-77 ", "SKR 998877"), null);
  assert.ok(checkManualPaymentRefTail("9999", ref));
  assert.ok(checkManualPaymentRefTail("88", ref));
  assert.ok(checkManualPaymentRefTail("", ref));
  assert.ok(checkManualPaymentRefTail("12", ref));
});

test("le canal paygate est reconnu comme non-manuel (callback vérifiée)", () => {
  const gate = resolveManualPaymentGate({
    orderExists: true,
    paymentMethod: "paygate",
    recordExists: false,
    recordMethod: null,
    reviewStatus: null,
  });
  assert.equal(gate.isManual, false);
  // Une preuve manuelle déclarée reste détectée même si la colonne orders a
  // été écrasée : recordExists prime.
  const declared = resolveManualPaymentGate({
    orderExists: true,
    paymentMethod: "paygate",
    recordExists: true,
    recordMethod: "skrill",
    reviewStatus: "pending",
  });
  assert.equal(declared.isManual, true);
  assert.equal(declared.status, "pending");
});

test("les montants bruts on-chain sont convertis avec les décimales du contrat", () => {
  // BSC : 18 décimales.
  assert.equal(onchainRawUnitsToAmount("1000000000000000000", 18), "1");
  // Polygon / TRON : 6 décimales.
  assert.equal(onchainRawUnitsToAmount("2500000", 6), "2.5");
  assert.equal(onchainRawUnitsToAmount("2500123", 6), "2.500123");
  assert.equal(onchainRawUnitsToAmount("pas-un-nombre", 6), "0");
  assert.equal(onchainAmountCovers("2.5", "2.5"), true);
  assert.equal(onchainAmountCovers("2.499999", "2.5"), false);
  assert.equal(onchainAmountCovers("10", "2.5"), true);
});

function receipt(overrides = {}) {
  return {
    confirmed: true,
    contractAddress: "0x55d398326f99059ff775485246999027b3197955",
    from: "0x" + "aa".repeat(20),
    to: "0x" + "bb".repeat(20),
    rawAmount: "2500000000000000000",
    blockTimestampMs: Date.now(),
    ...overrides,
  };
}

test("la décision on-chain refuse toute preuve contredite par la chaîne", () => {
  const input = {
    method: "usdt_bep20",
    targetAccount: "0x" + "bb".repeat(20),
    senderAccount: "0x" + "aa".repeat(20),
    expectedPayAmount: "2.50",
  };
  assert.equal(decideOnchainTransfer({ ...input, receipt: receipt() })?.verdict, "match");
  // Mauvais destinataire (arnaque classique : paiement vers un autre wallet).
  assert.equal(
    decideOnchainTransfer({ ...input, receipt: receipt({ to: "0x" + "cc".repeat(20) }) })
      ?.verdict,
    "recipient_mismatch",
  );
  // Mauvais expéditeur (transaction publique réutilisée).
  assert.equal(
    decideOnchainTransfer({ ...input, receipt: receipt({ from: "0x" + "dd".repeat(20) }) })
      ?.verdict,
    "sender_mismatch",
  );
  // Montant insuffisant.
  assert.equal(
    decideOnchainTransfer({
      ...input,
      receipt: receipt({ rawAmount: "100000000000000000" }),
    })?.verdict,
    "amount_mismatch",
  );
  // Faux contrat (token arnaque déployé par le client).
  assert.equal(
    decideOnchainTransfer({
      ...input,
      receipt: receipt({ contractAddress: "0x" + "ee".repeat(20) }),
    })?.verdict,
    "no_usdt_transfer",
  );
  // Transaction trop ancienne.
  const stale = decideOnchainTransfer({
    ...input,
    receipt: receipt({ blockTimestampMs: Date.now() - (ONCHAIN_MAX_AGE_HOURS + 24) * 3600_000 }),
    declaredAt: Date.now(),
  });
  assert.equal(stale?.verdict, "stale_transaction");
  // Reçu absent / non confirmé : jamais un blocage automatique (fail-open).
  assert.equal(decideOnchainTransfer({ ...input, receipt: null })?.verdict, "not_found");
  // La casse EVM (checksum) est ignorée.
  assert.equal(
    decideOnchainTransfer({
      ...input,
      receipt: receipt({ to: "0x" + "BB".repeat(20) }),
    })?.verdict,
    "match",
  );
});

test("chaque méthode on-chain fournit un lien explorateur en un clic", () => {
  const hash = "0x" + "ab".repeat(32);
  assert.match(manualOnchainExplorerUrl("usdt_bep20", hash), /^https:\/\/bscscan\.com\/tx\//);
  assert.match(manualOnchainExplorerUrl("usdt_polygon", hash), /^https:\/\/polygonscan\.com\/tx\//);
  assert.match(
    manualOnchainExplorerUrl("usdt_trc20", "ab".repeat(32)),
    /^https:\/\/tronscan\.org\/#\/transaction\//,
  );
  assert.match(manualOnchainExplorerUrl("usdt_ton", "x".repeat(64)), /^https:\/\/tonviewer\.com\//);
  assert.match(manualOnchainExplorerUrl("usdt_sol", "y".repeat(88)), /^https:\/\/solscan\.io\/tx\//);
  assert.equal(manualOnchainExplorerUrl("skrill", hash), null);
});

test("la révocation de sessions déduit l'instant d'émission du jeton v1", async () => {
  const token = await createSessionToken();
  assert.match(token, /^v1\.\d+\.[A-Za-z0-9_-]{43}$/);
  const issuedAt = sessionIssuedAt(token);
  assert.ok(issuedAt != null);
  const skew = Math.abs(Date.now() - issuedAt);
  assert.ok(skew < 60_000, `instant d'émission incohérent (${skew} ms d'écart)`);
  assert.equal(sessionIssuedAt("garbage"), null);
  assert.equal(sessionIssuedAt("v2.123.abc"), null);
});

test("le DDL migre sans casser les doublons de l'arnaque (backfill AVANT l'index unique)", () => {
  const ddl = read("src/db/index.ts");
  const backfillAt = ddl.indexOf("WITH ranked AS");
  const indexAt = ddl.indexOf("manual_payments_tx_fingerprint_idx");
  assert.ok(backfillAt > 0, "backfill des empreintes historiques absent");
  assert.ok(indexAt > backfillAt, "l'index unique doit être créé APRÈS le backfill");
  assert.match(ddl, /#legacy-dup-/, "suffixe des doublons historiques absent");
  assert.match(ddl, /WHERE tx_fingerprint IS NOT NULL/, "index partiel attendu");
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS tx_fingerprint text/);
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS verified_amount text/);
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS reviewed_by_ip text/);
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS onchain_check jsonb/);
  // La colonne de revue des cartes téléphoniques aussi.
  assert.match(ddl, /reviewed_by_ip text/);
  // Le backfill ne réécrit jamais une empreinte déjà posée.
  assert.match(ddl, /AND m\.tx_fingerprint IS NULL/);
  // Journal d'audit /admin.
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS admin_security_events/);
});

test("la revue admin exige montant reçu, 4 caractères et unicité de la preuve", () => {
  const review = code(read("src/lib/manual-payments.ts"));
  assert.match(review, /manualPaymentCoversQuote\(received/, "montant reçu non contrôlé");
  assert.match(review, /checkManualPaymentRefTail\(/, "4 derniers caractères non contrôlés");
  assert.match(review, /verifiedAmount/, "montant vérifié non enregistré");
  assert.match(review, /reviewedByIp/, "IP de revue non enregistrée");
  assert.match(review, /legacy-dup/, "unicité canonique de la preuve non vérifiée");
  assert.match(review, /DECLARED_PAYMENT_FAILURE_WEIGHT/, "poids accéléré non branché");
  assert.match(review, /verifyManualPaymentOnchain/, "vérification on-chain non branchée");
  assert.match(review, /manual_payment_onchain_mismatch/, "blocage on-chain absent");
  assert.match(review, /manual_payments_tx_fingerprint_idx/, "index anti-rejeu non reconnu");
});

test("les cartes téléphoniques comptent aussi dans le blocage anti-abus", () => {
  const phoneCard = code(read("src/lib/phone-card-payments.ts"));
  assert.match(phoneCard, /recordPaymentFailure/, "échecs de cartes non comptés");
  assert.match(phoneCard, /DECLARED_PAYMENT_FAILURE_WEIGHT/, "poids accéléré non branché");
  assert.match(phoneCard, /recordPaymentSuccess/, "remise à zéro absente");
});

test("le plafond de risque de 25 $ protège la boutique de codes des deux côtés", () => {
  const core = read("src/lib/manual-payment-core.ts");
  assert.match(core, /export const MANUAL_PAYMENT_DIGITAL_MAX_ORDER_USD = 25/);
  const orders = code(read("src/lib/fazercards-orders.ts"));
  assert.match(orders, /MANUAL_PAYMENT_DIGITAL_MAX_ORDER_USD/, "garde serveur absent");
  assert.match(orders, /manual_payment_amount_limit/);
  const dialog = code(read("src/components/digital-buy-dialog.tsx"));
  assert.match(dialog, /manualOverLimit/, "garde client absent");
  assert.match(dialog, /MANUAL_PAYMENT_DIGITAL_MAX_ORDER_USD/);
});

test("les canaux déclarés sont isolés des bascules PayGate et des factures crypto", () => {
  const gate = code(read("src/app/api/payments/paygate/switch/route.ts"));
  assert.match(gate, /isManualPaymentChannel/);
  assert.match(gate, /manual_locked/);
  assert.match(gate, /phoneCardPayments/);
  const create = code(read("src/app/api/payments/create/route.ts"));
  assert.match(create, /payment_channel_locked/, "bascule hors déclaration non bloquée");
  assert.match(
    create,
    /manual_payment_unavailable_for_digital/,
    "rattachement manuel aux commandes digitales non bloqué",
  );
  const core = code(read("src/lib/manual-payment-core.ts"));
  assert.match(core, /channel === "paygate"/, "paygate absent des canaux non-manuels");
});

test("le plafond de commandes impayées compte aussi les déclarations refusées", () => {
  const block = code(read("src/lib/payment-block.ts"));
  assert.match(block, /manual_payment_rejected/);
  assert.match(block, /phone_card_rejected/);
  assert.match(block, /weight/, "poids d'échec non supporté");
  const options = code(read("src/app/api/manual-payments/options/route.ts"));
  assert.match(options, /readPaymentBlockStatus/, "IP bloquées non filtrées");
  assert.match(options, /paymentBlocked/, "signal de blocage absent");
});

test("la connexion admin est limitée en base et journalisée", () => {
  const security = code(read("src/lib/admin-security.ts"));
  assert.match(security, /admin:sessions_revoked_before_ms/);
  assert.match(security, /ADMIN_LOGIN_MAX_FAILURES/);
  assert.match(security, /adminSecurityEvents/);
  const actions = code(read("src/app/admin/actions.ts"));
  assert.match(actions, /adminLoginDbGate/, "gate persistant absent de la connexion");
  assert.match(actions, /recordAdminSecurityEvent/, "journal d'audit absent");
  assert.match(actions, /notifyTelegramAdmin/, "alerte Telegram absente");
  assert.match(actions, /revokeAllAdminSessionsAction/, "révocation 1 clic absente");
  const auth = code(read("src/lib/auth.ts"));
  assert.match(auth, /readAdminSessionsRevokedBefore/, "révocation non vérifiée à la lecture");
  assert.match(auth, /sessionIssuedAt/, "instant d'émission non déduit");
});

test("le tableau admin affiche le canal réel et verrouille les commandes non confirmées", () => {
  const page = code(read("src/app/admin/(panel)/digital/orders/page.tsx"));
  assert.match(page, /resolveChannel/, "canal réel non résolu");
  assert.match(page, /manualPayments/, "preuves déclarées non chargées");
  assert.match(page, /ordersTable\.paymentMethod/, "colonne payment_method non lue");
  const table = code(read("src/app/admin/(panel)/digital/orders/digital-orders-table.tsx"));
  assert.match(table, /manualPaymentStatus === "approved"/, "verrou de revue absent");
  assert.match(table, /paymentChannelBadge/, "badge de canal absent");
  assert.match(table, /rowAllowsManualDelivery\(row\)/, "relance non verrouillée");
});

test("la revue manuelle admin impose les deux confirmations avant tout bouton d'acceptation", () => {
  const table = code(read("src/app/admin/(panel)/paiements-manuels/manual-payments-table.tsx"));
  assert.match(table, /receivedAmount: received\[row\.ref\]/);
  assert.match(table, /confirmRefTail: tails\[row\.ref\]/);
  assert.match(table, /Montant réellement reçu/);
  assert.match(table, /4 derniers caractères/);
  assert.match(table, /manualOnchainExplorerUrl/, "lien explorateur absent");
  assert.match(table, /duplicateTxCount/, "alerte rejeu absente");
});
