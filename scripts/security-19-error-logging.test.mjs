// Mission corrective — Point 19 (Debug mode & error messages) : tests
// COMPORTEMENTAUX du masquage des erreurs de paiement et de la journalisation
// structurée expurgée.
//
// Exécution : npm run test:security
//
// Aucun paiement réel, aucun appel fournisseur réel, aucune base réelle :
// on importe les modules PUR (`paygate-error`, `nowpayments-error`,
// `payment-error-response`) et on simule les réponses / erreurs des
// fournisseurs.
//
// Vérifications :
//  1. `gatewayDetail` / `databaseDetail` / `paygateDetail` n'exposent JAMAIS
//     le message brut du fournisseur, même lorsque `NODE_ENV` n'est pas
//     "production" (Preview / Staging) — le masquage est TOUJOURS actif.
//  2. `logPaymentError` ne journalise JAMAIS le corps brut (message / body) :
//     seuls le code stable et le statut HTTP sont conservés.
//  3. Réponses fournisseur simulées (faux secret, URL interne, non-JSON,
//     timeout, PayGateError) → la réponse de masquage reste générique.
//  4. `ManualPaymentError` conserve un message de validation contrôlé
//     (erreur d'entrée autorisée), sans aucun détail fournisseur/base.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { PayGateError, isPayGateError } = await import(
  "../src/lib/paygate-error.ts"
);
const { NowPaymentsError, isNowPaymentsError } = await import(
  "../src/lib/nowpayments-error.ts"
);
const {
  gatewayDetail,
  databaseDetail,
  paygateDetail,
  logPaymentError,
} = await import("../src/lib/payment-error-response.ts");

// Capture des logs serveur pour vérifier qu'aucun corps brut n'est journalisé.
function captureConsoleError() {
  const original = console.error;
  const entries = [];
  console.error = (...args) => {
    entries.push(args.map((a) => String(a)).join(" "));
  };
  return {
    entries,
    restore: () => {
      console.error = original;
    },
  };
}

// ── 1. Masquage TOUJOURS actif (pas de condition NODE_ENV) ────────────────

test("gatewayDetail : message brut NOWPayments jamais exposé, même hors production", () => {
  // Simule un corps brut NOWPayments contenant un faux secret + URL interne.
  const rawBody =
    "secret=sk-fake-super-secret-value-1234567890&url=http://10.0.0.5:5432/admin";
  const err = new NowPaymentsError(
    `NOWPayments create invoice 500 — ${rawBody.slice(0, 300)}`,
    500,
    rawBody,
  );
  const detail = gatewayDetail(err);
  assert.equal(detail.source, "nowpayments");
  assert.equal(detail.status, 500);
  assert.equal(detail.message, "Paiement temporairement indisponible.");
  // Aucun fragment du corps brut n'apparaît dans le message exposé.
  assert.ok(!detail.message.includes("sk-fake-super-secret-value-1234567890"));
  assert.ok(!detail.message.includes("10.0.0.5"));
  assert.ok(!detail.message.includes("5432"));
  assert.ok(!detail.message.includes(rawBody.slice(0, 50)));
});

test("gatewayDetail : erreur réseau (status null) → message générique, pas de détail", () => {
  const err = new NowPaymentsError(
    "NOWPayments injoignable — ECONNREFUSED at 10.0.0.9:443",
    null,
    "ECONNREFUSED",
  );
  const detail = gatewayDetail(err);
  assert.equal(detail.status, null);
  assert.equal(detail.message, "Paiement temporairement indisponible.");
  assert.ok(!detail.message.includes("ECONNREFUSED"));
  assert.ok(!detail.message.includes("10.0.0.9"));
});

test("databaseDetail : message brut de base jamais exposé", () => {
  const err = new Error(
    'relation "orders" does not exist — password=hunter2@db.example',
  );
  const detail = databaseDetail(err);
  assert.equal(detail.source, "database");
  assert.equal(detail.status, null);
  assert.equal(detail.message, "Enregistrement impossible pour le moment.");
  assert.ok(!detail.message.includes("hunter2"));
  assert.ok(!detail.message.includes("orders"));
  assert.ok(!detail.message.includes("db.example"));
});

test("paygateDetail : message brut PayGate jamais exposé", () => {
  const err = new PayGateError(
    "paygate_wallet_failed",
    502,
    "wallet.php refusé : HTTP 500 · internal-error-0xDEADBEEF",
  );
  const detail = paygateDetail(err);
  assert.equal(detail.source, "paygate");
  assert.equal(detail.status, 502);
  assert.equal(detail.message, "Le service de paiement est temporairement indisponible.");
  assert.ok(!detail.message.includes("0xDEADBEEF"));
  assert.ok(!detail.message.includes("wallet.php"));
});

test("paygateDetail : erreur non-PayGate → statut null, message générique", () => {
  const detail = paygateDetail(new Error("any raw detail"));
  assert.equal(detail.source, "paygate");
  assert.equal(detail.status, null);
  assert.equal(detail.message, "Le service de paiement est temporairement indisponible.");
});

test("isPayGateError / isNowPaymentsError : types guards corrects", () => {
  assert.equal(isPayGateError(new PayGateError("c", 500, "m")), true);
  assert.equal(isPayGateError(new Error("x")), false);
  assert.equal(isNowPaymentsError(new NowPaymentsError("m", 500, "b")), true);
  assert.equal(isNowPaymentsError(new Error("x")), false);
});

// ── 2. Journalisation structurée expurgée ─────────────────────────────────

test("logPaymentError : ne journalise JAMAIS le corps brut (message / body)", () => {
  const rawBody = "SECRET=sk-abcdef1234567890&token=ghp_1234567890abcdef";
  const err = new NowPaymentsError(
    `NOWPayments refusé — ${rawBody.slice(0, 300)}`,
    502,
    rawBody,
  );
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.nowpayments", err);
    const logged = cap.entries.join("\n");
    // Le code stable + statut sont présents (diagnostic utile).
    assert.ok(logged.includes("nowpayments_error"));
    assert.ok(logged.includes("status=502"));
    // Le corps brut / message brut n'est JAMAIS journalisé.
    assert.ok(!logged.includes("sk-abcdef1234567890"));
    assert.ok(!logged.includes("ghp_1234567890abcdef"));
    assert.ok(!logged.includes(rawBody.slice(0, 40)));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : erreur PayGate → code stable journalisé, pas le message", () => {
  const err = new PayGateError(
    "paygate_wallet_failed",
    502,
    "wallet.php refusé : HTTP 500 · raw-provider-detail",
  );
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.paygate", err);
    const logged = cap.entries.join("\n");
    assert.ok(logged.includes("paygate_wallet_failed"));
    assert.ok(logged.includes("status=502"));
    assert.ok(!logged.includes("raw-provider-detail"));
    assert.ok(!logged.includes("wallet.php refusé"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : erreur serveur générique → pas de message brut", () => {
  const err = new Error("connection string postgres://user:pass@host:5432/db");
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.db", err);
    const logged = cap.entries.join("\n");
    // Pas de message brut, pas de chaîne de connexion.
    assert.ok(!logged.includes("postgres://"));
    assert.ok(!logged.includes("user:pass"));
    assert.ok(!logged.includes("connection string"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : statut HTTP entier journalisé pour une redirection inattendue", () => {
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.redirect", null, { status: 302 });
    const logged = cap.entries.join("\n");
    assert.ok(logged.includes("status=302"));
    // Aucun corps / message brut.
    assert.ok(!logged.includes("302 ·"));
  } finally {
    cap.restore();
  }
});

// ── 3. Réponses fournisseur simulées → réponse de masquage générique ───────

test("réponse NOWPayments non-JSON : masquage générique, pas de parse-erreur exposé", () => {
  // Un fournisseur qui renvoie du HTML / texte non-JSON.
  const nonJson = "<html><body>gateway error 500</body></html>";
  const err = new NowPaymentsError(
    `NOWPayments create invoice 500 — ${nonJson.slice(0, 300)}`,
    500,
    nonJson,
  );
  const detail = gatewayDetail(err);
  assert.equal(detail.message, "Paiement temporairement indisponible.");
  assert.ok(!detail.message.includes("<html>"));
  assert.ok(!detail.message.includes("gateway error"));
});

test("timeout / erreur réseau : statut null, message générique", () => {
  const err = new NowPaymentsError("NOWPayments injoignable — timeout", null, "timeout");
  const detail = gatewayDetail(err);
  assert.equal(detail.status, null);
  assert.equal(detail.message, "Paiement temporairement indisponible.");
  assert.ok(!detail.message.includes("timeout"));
});

test("PayGateError sur création / relance : code stable + message générique", () => {
  const cases = [
    new PayGateError("paygate_unreachable", 502, "fetch failed at 10.0.0.1"),
    new PayGateError("paygate_redirect", 502, "unexpected 302 to http://internal"),
    new PayGateError("paygate_wallet_failed", 502, "wallet.php 500 raw body"),
    new PayGateError("paygate_disabled", 503, "disabled"),
  ];
  for (const err of cases) {
    const detail = paygateDetail(err);
    assert.equal(detail.source, "paygate");
    assert.equal(detail.status, err.status);
    assert.equal(detail.message, "Le service de paiement est temporairement indisponible.");
    for (const leak of ["10.0.0.1", "internal", "raw body", "wallet.php", "fetch failed"]) {
      assert.ok(!detail.message.includes(leak), `leak "${leak}" dans ${err.code}`);
    }
  }
});

// ── 4. ManualPaymentError : validation contrôlée conservée ─────────────────

test("ManualPaymentError : messages de validation contrôlés, pas de detail fournisseur/base", () => {
  // Le module `manual-payments` importe Drizzle (non importable hors runtime
  // Next). On verifie le SOURCE de la validation pure, source unique des
  // messages de `ManualPaymentError` : tous sont des messages d'entree
  // controles, jamais un corps fournisseur/base.
  const src = readFileSync(
    new URL("../src/lib/manual-payment-core.ts", import.meta.url),
    "utf8",
  );
  // La validation ne doit JAMAIS contenir de detail fournisseur/base.
  assert.ok(!src.includes("postgres://"));
  assert.ok(!src.includes("sk-"));
  assert.ok(!src.includes("DATABASE_URL"));
  // Les messages sont des validations d'entree (mots-cles d'entree utilisateur).
  assert.ok(src.includes("Choisissez un moyen de paiement manuel valide"));
  assert.ok(src.includes("Indiquez le nom du titulaire"));
  assert.ok(src.includes("Indiquez l"));
  assert.ok(src.includes("identifiant de la transaction"));
});

// ── 5. Durcissement de l'interface logPaymentError ───────────────────────

test("logPaymentError : code générique contenant une URL n'est JAMAIS journalisé", () => {
  // Un code d'erreur libre pourrait contenir une URL interne / un détail.
  const err = new Error("raw provider detail");
  err.code = "http://10.0.0.5:5432/admin";
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.url", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("http://"));
    assert.ok(!logged.includes("10.0.0.5"));
    assert.ok(!logged.includes("5432"));
    assert.ok(!logged.includes("http://10.0.0.5"));
    // Le code invalide n'apparaît pas : seul le scope est journalisé.
    assert.ok(logged.includes("scope.url"));
    assert.ok(!logged.includes("code="));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : code générique contenant un jeton (trop long) n'est JAMAIS journalisé", () => {
  // Un jeton reel est long : > 64, il est rejeté par la longueur.
  const err = new Error("raw provider detail");
  err.code = "sk-" + "abc123secret-token-value".repeat(4); // > 64
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.token", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("sk-"));
    assert.ok(!logged.includes("secret-token"));
    assert.ok(!logged.includes("code="));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : code générique contenant des caractères arbitraires n'est JAMAIS journalisé", () => {
  const err = new Error("raw provider detail");
  err.code = "code avec espaces && $pecial!";
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.arb", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("code avec"));
    assert.ok(!logged.includes("$pecial"));
    assert.ok(!logged.includes("code="));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : code générique trop long (> 64) n'est JAMAIS journalisé", () => {
  const err = new Error("raw provider detail");
  err.code = "a".repeat(100);
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.long", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("code="));
  } finally {
    cap.restore();
  }
});

// ── 5b. Liste blanche : secrets courts, codes PayGate, statuts sur erreurs ─

test("logPaymentError : secret court sk-abc123secret-token-value (error.code) n'apparait JAMAIS", () => {
  const err = new Error("raw provider detail");
  err.code = "sk-abc123secret-token-value";
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.sk1", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("sk-abc123"));
    assert.ok(!logged.includes("secret-token"));
    assert.ok(!logged.includes("code="));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : secret court sk-live-abcdef1234567890 (error.code) n'apparait JAMAIS", () => {
  const err = new Error("raw provider detail");
  err.code = "sk-live-abcdef1234567890";
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.sk2", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("sk-live-"));
    assert.ok(!logged.includes("abcdef1234567890"));
    assert.ok(!logged.includes("code="));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : jeton ghp_1234567890abcdef (error.code) n'apparait JAMAIS", () => {
  const err = new Error("raw provider detail");
  err.code = "ghp_1234567890abcdef";
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.ghp", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("ghp_"));
    assert.ok(!logged.includes("1234567890abcdef"));
    assert.ok(!logged.includes("code="));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : code PayGate autorisé (paygate_wallet_failed) est journalisé", () => {
  const err = new PayGateError("paygate_wallet_failed", 502, "raw provider body");
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.pg_ok", err);
    const logged = cap.entries.join("\n");
    assert.ok(logged.includes("code=paygate_wallet_failed"));
    assert.ok(logged.includes("status=502"));
    // Pas de corps brut.
    assert.ok(!logged.includes("raw provider body"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : code PayGate inconnu (non dans la liste blanche) est OMI", () => {
  const err = new PayGateError("paygate_unknown_leak_999", 502, "raw provider body");
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.pg_unknown", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("paygate_unknown_leak_999"));
    assert.ok(!logged.includes("code="));
    // Statut valide reste (indépendant du code).
    assert.ok(logged.includes("status=502"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : statut valide sur instance PayGateError est journalisé", () => {
  const err = new PayGateError("paygate_redirect", 302, "raw");
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.pg_status", err);
    const logged = cap.entries.join("\n");
    assert.ok(logged.includes("status=302"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : statut hors intervalle sur instance PayGateError est ignoré", () => {
  const err = new PayGateError("paygate_redirect", 999, "raw");
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.pg_bad", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("status=999"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : statut flottant sur instance PayGateError est ignoré", () => {
  const err = new PayGateError("paygate_redirect", 302.5, "raw");
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.pg_float", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("status="));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : statut valide sur instance NowPaymentsError est journalisé", () => {
  const err = new NowPaymentsError("raw", 502, "raw body");
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.np_status", err);
    const logged = cap.entries.join("\n");
    assert.ok(logged.includes("code=nowpayments_error"));
    assert.ok(logged.includes("status=502"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : statut hors intervalle sur NowPaymentsError est ignoré", () => {
  const err = new NowPaymentsError("raw", 600, "raw body");
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.np_bad", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("status=600"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : opts.status accepte un entier, ignore une chaine", () => {
  // Statut entier : journalisé.
  const cap1 = captureConsoleError();
  try {
    logPaymentError("scope.int", null, { status: 302 });
    assert.ok(cap1.entries.join("\n").includes("status=302"));
  } finally {
    cap1.restore();
  }
  // Chaîne : ignoree (pas concatenee, pas de fuite).
  const cap2 = captureConsoleError();
  try {
    // @ts-expect-error — chaine non acceptee par l'interface verrouillee
    logPaymentError("scope.str", null, { status: "302 internal-url" });
    const logged = cap2.entries.join("\n");
    assert.ok(!logged.includes("302 internal-url"));
    assert.ok(!logged.includes("internal-url"));
    assert.ok(!logged.includes("status="));
  } finally {
    cap2.restore();
  }
});

// ── 6. Tests supplémentaires : PostgreSQL, faux secret, scope, statut ───────

test("logPaymentError : code contenant une chaîne PostgreSQL n'est JAMAIS journalisé", () => {
  const err = new Error("raw provider detail");
  err.code = "postgres://user:pass@host:5432/db";
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.pg", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("postgres://"));
    assert.ok(!logged.includes("user:pass"));
    assert.ok(!logged.includes("host:5432"));
    assert.ok(!logged.includes("code="));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : code contenant un faux secret (long) n'est JAMAIS journalisé", () => {
  const err = new Error("raw provider detail");
  err.code = "sk-live-" + "abcdef1234567890".repeat(5); // > 64
  const cap = captureConsoleError();
  try {
    logPaymentError("scope.secret", err);
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("sk-live-"));
    assert.ok(!logged.includes("abcdef1234567890"));
    assert.ok(!logged.includes("code="));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : scope non conforme est remplacé par un repli sûr", () => {
  // Scope contenant une URL / chaîne libre : remplacé par "unknown".
  const cap = captureConsoleError();
  try {
    logPaymentError("http://10.0.0.5/admin", new Error("x"));
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("http://"));
    assert.ok(!logged.includes("10.0.0.5"));
    assert.ok(logged.includes("unknown"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : scope valide est conservé", () => {
  const cap = captureConsoleError();
  try {
    logPaymentError("payments.flex_manual_create_failed", new Error("x"));
    const logged = cap.entries.join("\n");
    assert.ok(logged.includes("payments.flex_manual_create_failed"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : statut hors intervalle HTTP est ignoré", () => {
  const cap = captureConsoleError();
  try {
    // 99 (hors intervalle) et 600 (hors intervalle) : ignorés.
    logPaymentError("scope.bad1", null, { status: 99 });
    logPaymentError("scope.bad2", null, { status: 600 });
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("status=99"));
    assert.ok(!logged.includes("status=600"));
  } finally {
    cap.restore();
  }
});

test("logPaymentError : statut flottant non entier est ignoré", () => {
  const cap = captureConsoleError();
  try {
    // @ts-expect-error — flottant non accepte
    logPaymentError("scope.float", null, { status: 302.5 });
    const logged = cap.entries.join("\n");
    assert.ok(!logged.includes("status="));
  } finally {
    cap.restore();
  }
});
