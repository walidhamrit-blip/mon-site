#!/usr/bin/env node
/**
 * Diagnostic d'envoi des e-mails.
 *
 * Incident réel : une commande livrée affichait « E-mail codes : envoyé »
 * alors que le client ne recevait rien — Resend accepte le message, puis
 * l'échec (domaine non vérifié, SPF/DKIM absents, spam) est invisible.
 * Ces tests verrouillent la sonde : fournisseur actif, expéditeur réel, et
 * refus explicite des adresses invalides (aucun appel réseau).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const srcRoot = join(root, "src");
const outDir = mkdtempSync(join(tmpdir(), "mail-"));

const aliasPlugin = {
  name: "alias-at-src",
  setup(builder) {
    builder.onResolve({ filter: /^@\// }, (args) => {
      const base = join(srcRoot, args.path.slice(2));
      const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")];
      const found = candidates.find(
        (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
      );
      return { path: found ?? base };
    });
  },
};

async function compile(entry, name) {
  const outfile = join(outDir, `${name}.mjs`);
  await build({
    entryPoints: [join(srcRoot, entry)],
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    plugins: [aliasPlugin],
    logLevel: "silent",
  });
  return import(pathToFileURL(outfile).href);
}

const mailer = await compile("lib/mailer.ts", "mailer");
const emailLogCore = await compile("lib/digital-email-log-core.ts", "digital-email-log-core");
const digitalEmailsModule = await compile("lib/digital-emails.ts", "digital-emails");

test.after(() => rmSync(outDir, { recursive: true, force: true }));

const MAIL_ENV = ["RESEND_API_KEY", "SMTP_HOST", "EMAIL_FROM", "EMAIL_DOMAIN", "SITE_URL"];

async function withEnv(patch, fn) {
  const previous = {};
  for (const key of MAIL_ENV) previous[key] = process.env[key];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("aucun fournisseur : la sonde le dit au lieu d'échouer en silence", async () => {
  await withEnv({ RESEND_API_KEY: undefined, SMTP_HOST: undefined, EMAIL_FROM: undefined }, () => {
    const diagnostics = mailer.mailDiagnostics();
    assert.equal(diagnostics.provider, "none");
    assert.equal(diagnostics.configured, false);
  });
});

test("Resend configuré : expéditeur par défaut sur le domaine du site", async () => {
  await withEnv(
    {
      RESEND_API_KEY: "re_test",
      SMTP_HOST: undefined,
      EMAIL_FROM: undefined,
      EMAIL_DOMAIN: "nokhba.net.ly",
    },
    () => {
      const diagnostics = mailer.mailDiagnostics();
      assert.equal(diagnostics.provider, "resend");
      assert.equal(diagnostics.configured, true);
      assert.match(diagnostics.from, /no-reply@nokhba\.net\.ly/);
      assert.equal(diagnostics.fromExplicit, false);
    },
  );
});

test("EMAIL_FROM explicite : c'est lui qui expédie, et la sonde le signale", async () => {
  await withEnv(
    { RESEND_API_KEY: "re_test", EMAIL_FROM: "Nokhba <codes@nokhba.net.ly>" },
    () => {
      const diagnostics = mailer.mailDiagnostics();
      assert.equal(diagnostics.from, "Nokhba <codes@nokhba.net.ly>");
      assert.equal(diagnostics.fromExplicit, true);
    },
  );
});

test("adresse invalide : refus immédiat, sans appel réseau", async () => {
  await withEnv({ RESEND_API_KEY: "re_test" }, async () => {
    for (const bad of ["", "   ", "pas-une-adresse", "a@b"]) {
      const result = await mailer.sendTestEmail(bad);
      assert.equal(result.ok, false, `« ${bad} » doit être refusé`);
      assert.match(result.error, /invalide|destination/);
      // Aucun appel fournisseur : jamais présenté comme un refus.
      assert.equal(result.providerRefused, false);
    }
  });
});

test("journal : seul un succès pose l'horodatage, avec l'identifiant fourni", () => {
  const sentAt = new Date("2026-11-07T12:00:05.000Z");
  const patch = emailLogCore.digitalEmailOutcomePatch(
    { ok: true, provider: "resend", id: "msg_simule" },
    sentAt,
  );
  assert.deepEqual(patch, {
    emailSentAt: sentAt,
    emailProviderId: "msg_simule",
    emailLastError: null,
  });
});

test("D2 : un échec efface tout horodatage antérieur, jamais relu comme envoyé", () => {
  // Séquence simulée, sans base ni réseau : un succès (même fantaisiste,
  // p. ex. un ancien e-mail « code en cours » journalisé par erreur) puis
  // l'échec de l'e-mail des codes. Le patch d'échec doit écraser l'état
  // succès — sinon delivery-check lirait « livré ».
  const success = emailLogCore.digitalEmailOutcomePatch(
    { ok: true, provider: "resend", id: "msg_avant" },
    new Date("2026-11-07T12:00:01.000Z"),
  );
  const failure = emailLogCore.digitalEmailOutcomePatch(
    { ok: false, provider: "resend", error: "HTTP 403 — domain not verified" },
    new Date("2026-11-07T12:05:00.000Z"),
  );
  assert.equal(failure.emailSentAt, null);
  assert.equal(failure.emailProviderId, null);
  assert.match(failure.emailLastError, /^resend : HTTP 403/);
  const finalState = { ...success, ...failure };
  assert.equal(finalState.emailSentAt, null);
  assert.ok(finalState.emailLastError.length <= 500);
});

test("D2 : l'e-mail « code en cours » FazerCards n'alimente jamais le journal des codes", () => {
  const source = readFileSync(join(srcRoot, "lib/fazercards-orders.ts"), "utf8");
  const start = source.indexOf("const email = await sendDigitalCodePendingEmail(");
  assert.ok(start >= 0, "appel pending introuvable");
  const end = source.indexOf('outcome: "awaiting_codes"', start);
  assert.ok(end > start, "fin du bloc pending introuvable");
  const pendingBlock = source.slice(start, end);
  assert.doesNotMatch(
    pendingBlock,
    /recordDigitalEmailOutcome/,
    "le pending ne doit jamais poser email_sent_at",
  );
  assert.match(pendingBlock, /if \(!email\.ok\)/, "échec du pending journalisé en log");
  // Le chemin des codes, lui, continue de passer par le journal.
  const codesStart = source.indexOf("const email = await sendDigitalCodesEmail(", start);
  assert.ok(codesStart > start, "appel codes introuvable");
  const codesBlock = source.slice(codesStart, codesStart + 500);
  assert.match(codesBlock, /recordDigitalEmailOutcome\(loaded\.id, email\)/);
});

test("D2 : le journal applicatif délègue au patch pur", () => {
  const journal = readFileSync(join(srcRoot, "lib/digital-email-log.ts"), "utf8");
  assert.match(journal, /digitalEmailOutcomePatch\(result\)/);
  assert.match(journal, /digital-email-log-core/);
});

test("D3 : le verdict e-mail se classe depuis le résultat fournisseur", () => {
  // Résultats simulés — aucun appel réseau.
  assert.equal(
    emailLogCore.deliveryEmailStatusFromResult({ ok: true, provider: "resend", id: "msg_1" }),
    "accepted",
  );
  assert.equal(
    emailLogCore.deliveryEmailStatusFromResult({ ok: false, provider: "resend", error: "HTTP 403" }),
    "refused",
  );
  assert.equal(emailLogCore.deliveryEmailStatusFromResult(null), "unknown");
  assert.equal(emailLogCore.deliveryEmailStatusFromResult(undefined), "unknown");
});

test("D3 : seuls les refus explicites valent « refused », toute ambiguïté reste « unknown »", () => {
  const status = (result) => emailLogCore.deliveryEmailStatusFromResult(result);

  // Refus explicites et vérifiables (HTTP 4xx, SMTP 5xx) — étiquette ou texte.
  assert.equal(status({ ok: false, provider: "resend", error: "HTTP 403", providerRefused: true }), "refused");
  assert.equal(status({ ok: false, provider: "resend", error: "HTTP 422 —The : id is invalid" }), "refused");
  assert.equal(status({ ok: false, provider: "smtp", error: "550 mailbox unavailable" }), "refused");
  assert.equal(status({ ok: false, provider: "smtp", error: "smtp : 554 Transaction failed" }), "refused");

  // Issues ambiguës — le message a pu être accepté : JAMAIS « refused ».
  // HTTP 5xx (panne fournisseur) : ambigu par défaut.
  assert.equal(status({ ok: false, provider: "resend", error: "HTTP 500", providerRefused: false }), "unknown");
  assert.equal(status({ ok: false, provider: "resend", error: "HTTP 503 — Service Unavailable" }), "unknown");
  // Timeout / transport Resend.
  assert.equal(
    status({ ok: false, provider: "resend", error: "The operation was aborted due to timeout", providerRefused: false }),
    "unknown",
  );
  assert.equal(status({ ok: false, provider: "resend", error: "fetch failed" }), "unknown");
  assert.equal(status({ ok: false, provider: "resend", error: "TypeError: fetch failed" }), "unknown");
  // Réseau / interruptions SMTP.
  assert.equal(status({ ok: false, provider: "smtp", error: "read ECONNRESET" }), "unknown");
  assert.equal(status({ ok: false, provider: "smtp", error: "getaddrinfo ENOTFOUND smtp.example.invalid" }), "unknown");
  // SMTP 4xx = différé temporaire, pas un refus final.
  assert.equal(status({ ok: false, provider: "smtp", error: "421 Service not available" }), "unknown");
  assert.equal(status({ ok: false, provider: "smtp", error: "451 Requested action aborted" }), "unknown");
  // Configuration absente : aucun fournisseur contacté, donc aucun refus.
  assert.equal(
    status({ ok: false, provider: "none", error: "aucun fournisseur d'e-mail configuré (RESEND_API_KEY ou SMTP_HOST)", providerRefused: false }),
    "unknown",
  );
  assert.equal(status({ ok: false, provider: "resend", error: "RESEND_API_KEY manquant" }), "unknown");
  assert.equal(status({ ok: false, provider: "smtp", error: "SMTP_HOST manquant" }), "unknown");
  // `ok:false` sans aucune preuve : inconnu, jamais un refus confirmé.
  assert.equal(status({ ok: false, provider: "resend" }), "unknown");
  assert.equal(status({ ok: false, provider: "resend", error: "" }), "unknown");
});

test("D3 : le verdict e-mail se relit depuis l'enregistrement, dernier échec prime", () => {
  const at = new Date("2026-11-07T12:00:05.000Z");
  const success = emailLogCore.digitalEmailOutcomePatch(
    { ok: true, provider: "resend", id: "msg_1" },
    at,
  );
  assert.equal(emailLogCore.deliveryEmailStatusFromRecord(success), "accepted");

  const failure = emailLogCore.digitalEmailOutcomePatch(
    { ok: false, provider: "resend", error: "HTTP 403 — domain not verified" },
    at,
  );
  assert.equal(emailLogCore.deliveryEmailStatusFromRecord(failure), "refused");

  // Ligne historique : horodatage présent ET motif d'échec → refus (D2+D3).
  assert.equal(
    emailLogCore.deliveryEmailStatusFromRecord({
      emailSentAt: at,
      emailLastError: "resend : HTTP 403",
    }),
    "refused",
  );
  // Motif ambigu enregistré : inconnu — jamais un refus confirmé, même
  // avec un horodatage antérieur (le dernier verdict fait foi mais ne
  // prouve un refus que s'il est explicite).
  for (const ambiguous of [
    "resend : HTTP 500",
    "resend : The operation was aborted due to timeout",
    "smtp : read ECONNRESET",
    "smtp : 421 Service not available",
    "none : aucun fournisseur d'e-mail configuré (RESEND_API_KEY ou SMTP_HOST)",
  ]) {
    assert.equal(
      emailLogCore.deliveryEmailStatusFromRecord({ emailSentAt: at, emailLastError: ambiguous }),
      "unknown",
      ambiguous,
    );
  }
  // Motif SMTP 5xx explicite enregistré : refus.
  assert.equal(
    emailLogCore.deliveryEmailStatusFromRecord({
      emailSentAt: at,
      emailLastError: "smtp : 550 mailbox unavailable",
    }),
    "refused",
  );
  assert.equal(
    emailLogCore.deliveryEmailStatusFromRecord({ emailSentAt: null, emailLastError: null }),
    "unknown",
  );
  assert.equal(emailLogCore.deliveryEmailStatusFromRecord(null), "unknown");
});

test("D3 : les formules admin distinguent les trois verdicts sans jamais affirmer la réception", () => {
  assert.match(emailLogCore.deliveryEmailStatusClause("accepted"), /accepté par le fournisseur/);
  const refused = emailLogCore.deliveryEmailStatusClause("refused", "HTTP 403");
  assert.match(refused, /refusé par le fournisseur/);
  assert.match(refused, /HTTP 403/);
  assert.match(emailLogCore.deliveryEmailStatusClause("unknown"), /inconnu \(non vérifiable\)/);
  assert.match(emailLogCore.deliveryEmailStatusClause(undefined), /non vérifiable/);
  for (const status of ["accepted", "refused", "unknown", undefined]) {
    assert.doesNotMatch(
      emailLogCore.deliveryEmailStatusClause(status, "HTTP 403"),
      /client a reçu|reçu par le client|envoyé au client/,
    );
  }
});

test("D3 : retryDigitalDeliveryAction n'annonce l'envoi que sur verdict du fournisseur", () => {
  const actions = readFileSync(join(srcRoot, "app/admin/actions.ts"), "utf8");
  const start = actions.indexOf("export async function retryDigitalDeliveryAction");
  const end = actions.indexOf("export async function resendDigitalEmailAction", start);
  assert.ok(start >= 0 && end > start);
  const block = actions.slice(start, end);
  assert.match(block, /result\.emailStatus/);
  assert.doesNotMatch(block, /e-mail envoyé au client/);
  assert.doesNotMatch(block, /le client a reçu/);
});

test("D3 : le mailer étiquette les refus explicites, jamais les ambiguïtés (Resend simulé)", async () => {
  // `fetch` de Resend est stubbé : aucun appel réseau réel.
  const originalFetch = globalThis.fetch;
  const withFetch = async (impl) => {
    globalThis.fetch = impl;
    try {
      return await mailer.sendTestEmail("destinataire@example.com");
    } finally {
      globalThis.fetch = originalFetch;
    }
  };
  try {
    await withEnv(
      { RESEND_API_KEY: "re_test_simule", EMAIL_FROM: "expediteur@exemple.com" },
      async () => {
        // Succès : acceptation confirmée, identifiable.
        const ok = await withFetch(async () => ({
          ok: true,
          status: 200,
          json: async () => ({ id: "msg_simule" }),
        }));
        assert.equal(ok.ok, true);
        assert.equal(ok.id, "msg_simule");
        assert.notEqual(ok.providerRefused, true);

        // HTTP 403 explicite → refus certain.
        const refused = await withFetch(async () => ({
          ok: false,
          status: 403,
          text: async () => "domain is not verified",
        }));
        assert.equal(refused.ok, false);
        assert.equal(refused.providerRefused, true);
        assert.match(refused.error, /HTTP 403/);

        // HTTP 500 : ambigu — le fournisseur a pu accepter.
        const ambiguous5xx = await withFetch(async () => ({
          ok: false,
          status: 500,
          text: async () => "Internal Server Error",
        }));
        assert.equal(ambiguous5xx.ok, false);
        assert.equal(ambiguous5xx.providerRefused, false);

        // Timeout : aucun verdict exploitable → inconnu, pas refusé.
        const timeout = await withFetch(async () => {
          throw new TypeError("fetch failed", {
            cause: new Error("The operation was aborted due to timeout"),
          });
        });
        assert.equal(timeout.ok, false);
        assert.equal(timeout.providerRefused, false);

        // Erreur réseau franche.
        const networkError = await withFetch(async () => {
          throw new TypeError("fetch failed");
        });
        assert.equal(networkError.ok, false);
        assert.equal(networkError.providerRefused, false);
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("D3 : erreur SMTP — refus explicite seulement sur réponse serveur 5xx", () => {
  const asError = (message, extra = {}) => Object.assign(new Error(message), extra);
  // Réponses permanentes 5xx explicites → refus certain.
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("550 mailbox unavailable", { responseCode: 550 })), true);
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("554 Transaction failed", { responseCode: 554 })), true);
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("550 5.1.1 User unknown", { response: "550 5.1.1 User unknown" })), true);
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("550 mailbox unavailable")), true);
  // Réponse temporaire 4xx / interruptions / transport → inconnu.
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("421 Service not available", { responseCode: 421 })), false);
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("451 Requested action aborted", { responseCode: 451 })), false);
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("read ECONNRESET", { code: "ECONNRESET" })), false);
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("Connection timeout", { code: "ETIMEDOUT" })), false);
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("getaddrinfo ENOTFOUND smtp.example.invalid")), false);
  assert.equal(mailer.smtpErrorIsExplicitRefusal(asError("fetch failed")), false);
});

test("D3 : fournisseur absent — échec de configuration, jamais un refus fournisseur", async () => {
  let fetchCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("ne doit pas être appelé sans fournisseur");
  };
  try {
    await withEnv({}, async () => {
      const result = await mailer.sendTestEmail("destinataire@example.com");
      assert.equal(result.ok, false);
      assert.equal(result.provider, "none");
      assert.equal(result.providerRefused, false);
      assert.equal(
        emailLogCore.deliveryEmailStatusFromResult(result),
        "unknown",
      );
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(fetchCalled, false, "aucun appel réseau sans fournisseur configuré");
});

test("D3 : les livraisons auto propagent le verdict e-mail dans leur résultat", () => {
  const fazercards = readFileSync(join(srcRoot, "lib/fazercards-orders.ts"), "utf8");
  // Codes FazerCards et recharge : capture du verdict puis retour dédié.
  assert.ok((fazercards.match(/deliveryEmailStatusFromResult\(email\)/g) ?? []).length >= 2);
  assert.match(fazercards, /emailStatus,\s*\n\s*\.\.\.\(emailError/);
  const digitalOrders = readFileSync(join(srcRoot, "lib/digital-orders.ts"), "utf8");
  assert.match(digitalOrders, /deliveryEmailStatusFromResult\(email\)/);
  assert.match(digitalOrders, /routed\.emailStatus/);
  // L'étiquette « refus explicite » suit le même chemin que `ok`/`error`.
  const digitalEmails = readFileSync(join(srcRoot, "lib/digital-emails.ts"), "utf8");
  assert.ok((digitalEmails.match(/providerRefused: result\.providerRefused/g) ?? []).length >= 2);
  const mailerSource = readFileSync(join(srcRoot, "lib/mailer.ts"), "utf8");
  assert.match(mailerSource, /providerRefused: response\.status >= 400/);
  assert.match(mailerSource, /smtpErrorIsExplicitRefusal\(error\)/);
});

test("D4 : adminNoticeFailureDetail expose le verdict réel, jamais un succès ni un faux refus", () => {
  const detail = (r) => emailLogCore.adminNoticeFailureDetail(r);
  // Rien à signaler quand l'envoi est accepté (ou sans résultat).
  assert.equal(detail(null), null);
  assert.equal(detail(undefined), null);
  assert.equal(detail({ ok: true, provider: "resend", id: "msg_1" }), null);
  // Refus explicite et vérifiable.
  assert.equal(
    detail({ ok: false, provider: "resend", error: "HTTP 403 — domain not verified", providerRefused: true }),
    "refused (resend) : HTTP 403 — domain not verified",
  );
  assert.match(
    detail({ ok: false, provider: "smtp", error: "550 mailbox unavailable" }),
    /^refused \(smtp\) : 550/,
  );
  // Ambiguïtés → unknown, JAMAIS refused (transport, 5xx, absence).
  assert.match(
    detail({ ok: false, provider: "resend", error: "HTTP 500", providerRefused: false }),
    /^unknown \(resend\) : HTTP 500$/,
  );
  assert.match(
    detail({ ok: false, provider: "resend", error: "fetch failed" }),
    /^unknown \(resend\) : fetch failed$/,
  );
  assert.match(
    detail({ ok: false, provider: "smtp", error: "read ECONNRESET" }),
    /^unknown \(smtp\) : read ECONNRESET$/,
  );
  assert.match(
    detail({ ok: false, provider: "none", error: "destinataire absent", providerRefused: false }),
    /^unknown \(none\) : destinataire absent$/,
  );
  assert.match(detail({ ok: false, provider: "resend" }), /^unknown \(resend\) : échec d'envoi$/);
  assert.match(detail({ ok: false }), /^unknown \(\?\) : échec d'envoi$/);
});

test("D4 : les alertes admin propagent l'étiquette fournisseur sans avaler l'échec (simulé)", async () => {
  // `fetch` Resend stubbé : aucun envoi réel, aucune base.
  const originalFetch = globalThis.fetch;
  const manualOrder = {
    ref: "NK-TEST-D4",
    productTitle: "Carte test",
    denominationLabel: "5 USD",
    quantity: 1,
    totalUsd: "5.00",
    recipientName: "Cliente Test",
    recipientEmail: "cliente@exemple.com",
    recipientPhone: "0912345678",
    region: "ly",
    fulfillment: "auto",
    reloadlyTransactionId: null,
    reloadlyStatus: null,
  };
  const sendManual = () =>
    digitalEmailsModule.sendDigitalManualNotice(
      manualOrder,
      "motif de test",
      "NOKHBA",
      "https://nokhba.net.ly",
      "agence@exemple.com",
    );
  const withFetch = async (impl, fn) => {
    globalThis.fetch = impl;
    try {
      return await fn();
    } finally {
      globalThis.fetch = originalFetch;
    }
  };
  const detailOf = (r) => emailLogCore.adminNoticeFailureDetail(r);
  try {
    await withEnv(
      { RESEND_API_KEY: "re_test_simule", EMAIL_FROM: "expediteur@exemple.com" },
      async () => {
        // Succès : accepté, rien à journaliser.
        const ok = await withFetch(
          async () => ({ ok: true, status: 200, json: async () => ({ id: "msg_simule" }) }),
          sendManual,
        );
        assert.equal(ok.ok, true);
        assert.notEqual(ok.providerRefused, true);
        assert.equal(detailOf(ok), null);

        // HTTP 403 explicite → refus certain, propagé tel quel.
        const refused = await withFetch(
          async () => ({ ok: false, status: 403, text: async () => "domain is not verified" }),
          sendManual,
        );
        assert.equal(refused.ok, false);
        assert.equal(refused.providerRefused, true);
        assert.match(detailOf(refused), /^refused \(resend\) : HTTP 403/);

        // Timeout : inconnu, jamais un refus confirmé.
        const timeout = await withFetch(async () => {
          throw new TypeError("fetch failed", {
            cause: new Error("The operation was aborted due to timeout"),
          });
        }, sendManual);
        assert.equal(timeout.ok, false);
        assert.equal(timeout.providerRefused, false);
        assert.match(detailOf(timeout), /^unknown \(resend\) : /);

        // HTTP 500 : ambigu par défaut.
        const serverError = await withFetch(
          async () => ({ ok: false, status: 500, text: async () => "Internal Server Error" }),
          sendManual,
        );
        assert.equal(serverError.providerRefused, false);
        assert.match(detailOf(serverError), /^unknown \(resend\) : HTTP 500/);

        // Les autres alertes propagent la même étiquette (crédit, paiement manuel).
        const creditRefused = await withFetch(
          async () => ({ ok: false, status: 403, text: async () => "forbidden" }),
          () =>
            digitalEmailsModule.sendCreditUseRequestNotice({
              orderRef: "NK-TEST-D4",
              amountLyd: "10",
              balanceLyd: "25",
              clientName: "Cliente Test",
              clientEmail: "cliente@exemple.com",
              clientPhone: "0912345678",
              productTitle: "Carte test",
              clientNote: null,
              siteName: "NOKHBA",
              siteUrl: "https://nokhba.net.ly",
              siteEmail: "agence@exemple.com",
            }),
        );
        assert.equal(creditRefused.ok, false);
        assert.equal(creditRefused.providerRefused, true);

        const paymentTimeout = await withFetch(async () => {
          throw new TypeError("fetch failed");
        }, () =>
          digitalEmailsModule.sendManualPaymentReviewNotice(
            { ref: "NK-TEST-D4", productTitle: "Carte test" },
            {
              method: "bank_transfer",
              targetAccount: "compte-test",
              targetBeneficiary: null,
              senderName: "Cliente Test",
              senderAccount: "0912345678",
              transactionRef: "TX-TEST",
              note: null,
              quote: { payAmount: 10, payCurrency: "USD", amountUsd: 5, payRate: 2, feePercent: 0 },
            },
            "NOKHBA",
            "https://nokhba.net.ly",
            "agence@exemple.com",
          ),
        );
        assert.equal(paymentTimeout.ok, false);
        assert.equal(paymentTimeout.providerRefused, false);
        assert.match(detailOf(paymentTimeout), /^unknown \(resend\) : /);

        // Exception inattendue (objet malformé) : elle remonte à l'appelant,
        // dont le catch journalise — jamais transformée en succès.
        await withFetch(
          async () => ({ ok: true, status: 200, json: async () => ({ id: "msg_simule" }) }),
          async () => {
            await assert.rejects(
              digitalEmailsModule.sendDigitalManualNotice(
                { ...manualOrder, region: undefined },
                "motif de test",
                "NOKHBA",
                "https://nokhba.net.ly",
                "agence@exemple.com",
              ),
              TypeError,
            );
          },
        );
      },
    );

    // Fournisseur absent : échec de configuration, aucun appel, jamais un refus.
    await withEnv(
      { RESEND_API_KEY: undefined, SMTP_HOST: undefined, EMAIL_FROM: "expediteur@exemple.com" },
      async () => {
        let fetchCalled = false;
        const none = await withFetch(
          async () => {
            fetchCalled = true;
            throw new Error("ne doit pas être appelé sans fournisseur");
          },
          sendManual,
        );
        assert.equal(none.ok, false);
        assert.equal(none.provider, "none");
        assert.equal(none.providerRefused, false);
        assert.match(detailOf(none), /^unknown \(none\) : /);
        assert.equal(fetchCalled, false);
      },
    );

    // Destinataire admin absent : échec explicite, pas un refus fournisseur.
    const previousLead = process.env.LEAD_NOTIFICATION_EMAIL;
    delete process.env.LEAD_NOTIFICATION_EMAIL;
    try {
      await withEnv({ EMAIL_FROM: undefined }, async () => {
        const absent = await digitalEmailsModule.sendDigitalManualNotice(
          manualOrder,
          "motif de test",
          "NOKHBA",
          "https://nokhba.net.ly",
          undefined,
        );
        assert.equal(absent.ok, false);
        assert.equal(absent.provider, "none");
        assert.equal(absent.error, "destinataire absent");
        assert.equal(absent.providerRefused, false);
        assert.match(detailOf(absent), /^unknown \(none\) : destinataire absent$/);
      });
    } finally {
      if (previousLead === undefined) delete process.env.LEAD_NOTIFICATION_EMAIL;
      else process.env.LEAD_NOTIFICATION_EMAIL = previousLead;
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("D4 : les appelants des alertes admin journalisent l'échec au lieu de l'avaler", () => {
  const read = (rel) => readFileSync(join(srcRoot, rel), "utf8");

  const digitalOrders = read("lib/digital-orders.ts");
  assert.match(digitalOrders, /const notice = await sendDigitalManualNotice\(/);
  assert.match(digitalOrders, /adminNoticeFailureDetail\(notice\)/);

  const fazercards = read("lib/fazercards-orders.ts");
  assert.match(fazercards, /const notice = await sendDigitalManualNotice\(/);
  assert.match(fazercards, /const notice = await sendPhoneCardReviewNotice\(/);
  assert.match(fazercards, /const notice = await sendManualPaymentReviewNotice\(/);
  assert.ok((fazercards.match(/adminNoticeFailureDetail\(notice\)/g) ?? []).length >= 3);
  // Les catch d'exception inattendue restent en place : journalisation,
  // flux métier jamais interrompu par l'alerte.
  assert.match(fazercards, /notification admin impossible/);
  assert.match(fazercards, /notification manuelle non envoyée/);

  const reserve = read("app/api/payments/reserve/route.ts");
  assert.match(reserve, /const notice = await sendManualPaymentReviewNotice\(/);
  assert.match(reserve, /adminNoticeFailureDetail\(notice\)/);
  assert.match(reserve, /notification admin impossible/);

  const subscriptions = read("app/api/subscriptions/create/route.ts");
  assert.match(subscriptions, /const notice = await sendManualPaymentReviewNotice\(/);
  assert.match(subscriptions, /adminNoticeFailureDetail\(notice\)/);

  const credit = read("app/api/digital/orders/[ref]/credit/route.ts");
  assert.match(credit, /adminNoticeFailureDetail\(notice\)/);

  const security = read("lib/admin-security.ts");
  assert.match(security, /const mailResult = await sendEmail\(/);
  assert.match(security, /adminNoticeFailureDetail\(mailResult\)/);

  // L'étiquette « refus explicite » suit les 4 wrappers d'alerte admin
  // en plus des 2 wrappers livraison de D3.
  const digitalEmailsSource = read("lib/digital-emails.ts");
  assert.ok(
    (digitalEmailsSource.match(/providerRefused: result\.providerRefused/g) ?? []).length >= 6,
  );
});

test("la commande mémorise l'identifiant du message et le motif d'échec", () => {
  const source = readFileSync(join(srcRoot, "lib/digital-orders.ts"), "utf8");
  // Le suivi vit dans un module partagé (Reloadly ET FazerCards l'utilisent).
  // Depuis D2, la traduction verdict → patch est dans le core pur importé
  // par le journal : les deux fichiers composent le même suivi.
  const journal =
    readFileSync(join(srcRoot, "lib/digital-email-log.ts"), "utf8") +
    readFileSync(join(srcRoot, "lib/digital-email-log-core.ts"), "utf8");
  assert.match(journal, /emailProviderId/);
  assert.match(journal, /emailLastError/);
  assert.match(source, /from "@\/lib\/digital-email-log"/);
  // Les trois chemins d'envoi (auto, manuel, renvoi) passent par le même suivi.
  const calls = source.match(/recordDigitalEmailOutcome\(/g) ?? [];
  assert.ok(calls.length >= 3, `suivi e-mail attendu sur 3 chemins, trouvé ${calls.length}`);
  const schema = readFileSync(join(srcRoot, "db/schema.ts"), "utf8");
  assert.match(schema, /email_provider_id/);
  assert.match(schema, /email_last_error/);
  const ddl = readFileSync(join(srcRoot, "db/index.ts"), "utf8");
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS email_provider_id/);
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS email_last_error/);
});
