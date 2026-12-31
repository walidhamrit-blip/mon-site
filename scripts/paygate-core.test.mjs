import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { generateKeyPairSync, sign as rsaSign } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function bundleTs(entryPath) {
  const built = buildSync({
    entryPoints: [path.resolve(repoRoot, entryPath)],
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    alias: { "@": path.resolve(repoRoot, "src") },
  });
  const code = built.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

const core = await bundleTs("src/lib/paygate-core.ts");
const validation = await bundleTs("src/lib/validation.ts");

const SAMPLE_MERCHANT_WALLET = "0x742d35Cc6634C0532925a3b844Bc454e4438f44e";
const SAMPLE_DEPOSIT_WALLET = "0x111122223333444455556666777788889999aAaA";
const SAMPLE_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
// Fixtures de test uniquement : aucun de ces endpoints n'est une configuration de production.
const SAMPLE_API_DOMAIN = "api-shop-0123456789abcdef01234567.paygate.to";
const SAMPLE_CHECKOUT_DOMAIN = "pay.nokhba.net.ly";
const SAMPLE_WORKERS_DOMAIN = "paygate-api.your-subdomain.workers.dev";

test("Validation du portefeuille EVM : accepte un wallet personnel 0x et rejette les contrats USDC/USDT", () => {
  assert.equal(core.isValidPayGateWallet(SAMPLE_MERCHANT_WALLET), true);
  assert.equal(core.isValidPayGateWallet("  " + SAMPLE_MERCHANT_WALLET + "  "), true);

  // Contrats officiels USDC / USDT sur Polygon & Ethereum -> doivent être refusés !
  assert.equal(
    core.isValidPayGateWallet("0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359"),
    false,
  );
  assert.equal(
    core.isValidPayGateWallet("0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174"),
    false,
  );
  assert.equal(
    core.isValidPayGateWallet("0x0000000000000000000000000000000000000000"),
    false,
  );

  // Formats invalides (Tron T..., trop court, non-hex)
  assert.equal(core.isValidPayGateWallet("TXYZ123456789012345678901234567890"), false);
  assert.equal(core.isValidPayGateWallet("0x1234"), false);
  assert.equal(core.isValidPayGateWallet(""), false);
});

test("normalizePayGateConfig & publicPayGateOption : fermé sans wallet valide et n'expose jamais le wallet 0x côté public", () => {
  const closed = core.normalizePayGateConfig({ enabled: true, usdcPolygonWallet: "" });
  assert.equal(closed.enabled, false);
  assert.equal(core.publicPayGateOption(closed), null);

  const contractAttempt = core.normalizePayGateConfig({
    enabled: true,
    usdcPolygonWallet: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
  });
  assert.equal(contractAttempt.enabled, false);
  assert.equal(contractAttempt.usdcPolygonWallet, "");

  const active = core.normalizePayGateConfig({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    minOrderUsd: 15,
    feePercent: 5,
    minReceivedRatio: 0.82,
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    cloakMode: "self",
  });
  assert.equal(active.enabled, true);
  assert.equal(active.usdcPolygonWallet, SAMPLE_MERCHANT_WALLET);
  assert.equal(active.apiDomain, SAMPLE_API_DOMAIN);
  assert.equal(active.checkoutDomain, SAMPLE_CHECKOUT_DOMAIN);

  const missingDomains = core.normalizePayGateConfig({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
  });
  assert.equal(missingDomains.enabled, false);
  assert.equal(missingDomains.apiDomain, "");
  assert.equal(missingDomains.checkoutDomain, "");
  assert.equal(core.payGateReady(missingDomains), false);
  assert.equal(core.publicPayGateOption(missingDomains), null);

  const pub = core.publicPayGateOption(active);
  assert.deepEqual(pub, {
    enabled: true,
    minOrderUsd: 15,
    feePercent: 5,
  });
  assert.equal("usdcPolygonWallet" in pub, false);
});

test("calculatePayGateCardQuote : calcule majoration carte et seuil minimal stablecoin", () => {
  const quote = core.calculatePayGateCardQuote(20, {
    feePercent: 5,
    minReceivedRatio: 0.8,
  });
  assert.deepEqual(quote, {
    baseUsd: 20,
    feePercent: 5,
    feeUsd: 1,
    billedUsd: 21,
    minAcceptableUsd: 16,
  });
});

test("buildPayGateCheckoutUrl & payGateKeepEncoded : ne double-encode jamais address_in et injecte domain= sur sous-domaine personnalisé", () => {
  const preEncodedAddress = "enc_addr%2Bslash%2Ftest%3D%3D";
  const url = core.buildPayGateCheckoutUrl({
    addressIn: preEncodedAddress,
    amountUsd: 21.5,
    customerEmail: "client+test@example.com",
    currency: "USD",
    checkoutDomain: "pay.nokhba.net.ly",
    accentColor: "#C6A664",
  });

  assert.ok(url.startsWith("https://pay.nokhba.net.ly/pay.php?"));
  assert.ok(url.includes("domain=pay.nokhba.net.ly"), "doit passer domain= pour le white-label");
  assert.ok(url.includes(`address=${preEncodedAddress}`), "address_in ne doit pas être ré-encodé en %25");
  assert.ok(!url.includes("%252B"));
  assert.ok(url.includes("amount=21.5"));
  assert.ok(url.includes("email=client%2Btest%40example.com"));
  assert.ok(url.includes("currency=USD"));
  assert.ok(url.includes("theme=%23C6A664"));

  const singleProviderUrl = core.buildPayGateCheckoutUrl({
    addressIn: preEncodedAddress,
    amountUsd: 15,
    customerEmail: "buyer@example.com",
    checkoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    provider: "wert",
  });
  assert.ok(singleProviderUrl.startsWith(`https://${SAMPLE_CHECKOUT_DOMAIN}/process-payment.php?`));
  assert.ok(singleProviderUrl.includes("provider=wert"));
  assert.ok(singleProviderUrl.includes("address=enc_addr%2Bslash%2Ftest%3D%3D"));
  assert.ok(singleProviderUrl.includes("amount=15"));
  assert.ok(singleProviderUrl.includes("email=buyer%40example.com"));
  assert.ok(singleProviderUrl.includes("currency=USD"));
  assert.ok(!singleProviderUrl.includes("domain="), "process-payment.php suit le contrat du SDK");

  const workersUrl = core.buildPayGateCheckoutUrl({
    addressIn: "encrypted-address",
    amountUsd: 15,
    customerEmail: "buyer@example.com",
    checkoutDomain: SAMPLE_WORKERS_DOMAIN,
  });
  assert.ok(workersUrl.startsWith(`https://${SAMPLE_WORKERS_DOMAIN}/pay.php?`));
  assert.ok(workersUrl.includes(`domain=${SAMPLE_WORKERS_DOMAIN}`));

  for (const invalidDomain of ["", "checkout.paygate.sbs", "api.paygate.to", "workers.dev"]) {
    assert.throws(() => core.buildPayGateCheckoutUrl({
      addressIn: "encrypted-address",
      amountUsd: 15,
      customerEmail: "buyer@example.com",
      checkoutDomain: invalidDomain,
    }), /Checkout/);
  }
});

test("Validation des domaines : endpoint dédié ou API personnel, Checkout personnel ou workers.dev", () => {
  assert.equal(core.isValidPayGateApiDomain(SAMPLE_API_DOMAIN), true);
  assert.equal(core.isValidPayGateApiDomain("api.nokhba.net.ly"), true);
  assert.equal(core.normalizePayGateApiDomain(`HTTPS://${SAMPLE_API_DOMAIN.toUpperCase()}/`), SAMPLE_API_DOMAIN);
  assert.equal(core.isValidPayGateCheckoutDomain("checkout.nokhba.net.ly"), true);
  assert.equal(core.isValidPayGateCheckoutDomain(SAMPLE_WORKERS_DOMAIN), true);
  assert.equal(core.isValidPayGateCheckoutDomain("workers.dev"), false);

  for (const invalid of [
    "api.paygate.to",
    "api.paygate.sbs",
    "api-foo.paygate.to",
    "checkout.paygate.to",
    "https://api.nokhba.net.ly/control/wallet.php",
    "http://api.nokhba.net.ly",
    "api.nokhba.net.ly:8443",
    "evil.example@paygate.to",
    "localhost",
  ]) {
    assert.equal(core.isValidPayGateApiDomain(invalid), false, invalid);
  }
  for (const invalid of ["", "checkout.paygate.sbs", "api.paygate.to", "workers.dev", "pay.nokhba.net.ly/path"]) {
    assert.equal(core.isValidPayGateCheckoutDomain(invalid), false, invalid);
  }

  const oldConfig = core.normalizePayGateConfig({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    apiDomain: "api.paygate.to",
    checkoutDomain: "checkout.paygate.sbs",
  });
  assert.equal(oldConfig.enabled, false);
  assert.equal(oldConfig.apiDomain, "");
  assert.equal(oldConfig.checkoutDomain, "");
  assert.equal(core.payGateReady({ ...oldConfig, enabled: true }), false);
});

test("Endpoints API PayGate : wallet, provider-status et payment-status restent sur l'API dédiée", () => {
  const callbackUrl = "https://nokhba.net.ly/api/payments/paygate/callback?order=DGC-01&token=tok";
  const walletUrl = new URL(core.buildPayGateWalletUrl({
    apiDomain: `https://${SAMPLE_API_DOMAIN}/`,
    wallet: SAMPLE_MERCHANT_WALLET,
    callbackUrl,
  }));
  assert.equal(walletUrl.hostname, SAMPLE_API_DOMAIN);
  assert.equal(walletUrl.pathname, "/control/wallet.php");
  assert.equal(walletUrl.searchParams.get("address"), SAMPLE_MERCHANT_WALLET);
  assert.equal(walletUrl.searchParams.get("callback"), callbackUrl);

  const providerUrl = new URL(core.buildPayGateProviderStatusUrl(SAMPLE_API_DOMAIN));
  assert.equal(providerUrl.hostname, SAMPLE_API_DOMAIN);
  assert.equal(providerUrl.pathname, "/control/provider-status/");
  assert.equal(providerUrl.search, "");

  const statusUrl = new URL(core.buildPayGatePaymentStatusUrl(SAMPLE_API_DOMAIN, "ipn%2Btoken"));
  assert.equal(statusUrl.hostname, SAMPLE_API_DOMAIN);
  assert.equal(statusUrl.pathname, "/control/payment-status.php");
  assert.equal(statusUrl.searchParams.get("ipn_token"), "ipn+token");

  for (const oldDomain of ["api.paygate.to", "api.paygate.sbs", "checkout.paygate.to"]) {
    assert.throws(() => core.buildPayGateProviderStatusUrl(oldDomain), /API/);
    assert.throws(() => core.buildPayGateWalletUrl({
      apiDomain: oldDomain,
      wallet: SAMPLE_MERCHANT_WALLET,
      callbackUrl,
    }), /API/);
    assert.throws(() => core.buildPayGatePaymentStatusUrl(oldDomain, "token"), /API/);
  }
  assert.throws(() => core.buildPayGateProviderStatusUrl(""), /API/);
});

test("signPayGateOrderToken & verifyPayGateOrderToken : HMAC constant-time insensible à la casse de ref", () => {
  const token = core.signPayGateOrderToken("dgc-abc123", SAMPLE_SECRET);
  assert.equal(core.verifyPayGateOrderToken("DGC-ABC123", token, SAMPLE_SECRET), true);
  assert.equal(core.verifyPayGateOrderToken("DGC-OTHER", token, SAMPLE_SECRET), false);
  assert.equal(core.verifyPayGateOrderToken("DGC-ABC123", token.slice(0, -1) + "0", SAMPLE_SECRET), false);
});

test("verifyPayGateCallbackSignature : valide une signature RSA-SHA256 authentique et bloque toute altération", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const callbackUrl = core.buildPayGateCallbackUrl(
    "https://nokhba.net.ly",
    "DGC-TEST99",
    SAMPLE_SECRET,
  );
  const baseQuery = core.extractRawQuery(callbackUrl);
  const fullRawQuery =
    `${baseQuery}&value_coin=20.00&coin=polygon_usdc&txid_in=0xabc123&txid_out=0xdef456` +
    `&address_in=${SAMPLE_DEPOSIT_WALLET}&value_forwarded_coin=19.80`;

  const signedPayload = `https://nokhba.net.ly/api/payments/paygate/callback?${fullRawQuery}`;
  const signature = rsaSign("sha256", Buffer.from(signedPayload, "utf8"), privateKey).toString(
    "base64",
  );

  const ok = core.verifyPayGateCallbackSignature({
    registeredCallbackUrl: callbackUrl,
    rawQuery: fullRawQuery,
    signature,
    keyId: "test-v1",
    customKeys: { "test-v1": publicKey },
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.reason, "");

  // Altération d'un centime sur value_coin -> rejet immédiat !
  const tampered = core.verifyPayGateCallbackSignature({
    registeredCallbackUrl: callbackUrl,
    rawQuery: fullRawQuery.replace("value_coin=20.00", "value_coin=200.00"),
    signature,
    keyId: "test-v1",
    customKeys: { "test-v1": publicKey },
  });
  assert.equal(tampered.valid, false);
  assert.equal(tampered.reason, "signature_mismatch");

  // Clé publique officielle v1 bien chargeable par OpenSSL/Node
  const withOfficialKey = core.verifyPayGateCallbackSignature({
    registeredCallbackUrl: callbackUrl,
    rawQuery: fullRawQuery,
    signature,
    keyId: "v1",
  });
  assert.equal(withOfficialKey.valid, false);
  assert.equal(withOfficialKey.reason, "signature_mismatch");
});

test("parsePayGateCallbackQuery & validatePayGateSettlement : anti-spoofing, pending, sous-paiement et payout marchand", () => {
  // Même si un attaquant injectait value_coin=9999 en début de query, la dernière
  // valeur ajoutée par PayGate.to écrase la précédente.
  const spoofedQuery =
    `order=dgc-01&token=tok&value_coin=9999&value_coin=19.85&coin=polygon_usdc` +
    `&txid_in=0x123&txid_out=0x456&address_in=${SAMPLE_DEPOSIT_WALLET}` +
    `&value_forwarded_coin=19.65&address_out=${encodeURIComponent(
      JSON.stringify({ [SAMPLE_MERCHANT_WALLET]: 0.99 }),
    )}`;

  const parsed = core.parsePayGateCallbackQuery(spoofedQuery);
  assert.equal(parsed.valueCoin, "19.85");

  const paidDecision = core.validatePayGateSettlement({
    callback: parsed,
    expectedPolygonAddressIn: SAMPLE_DEPOSIT_WALLET,
    expectedMerchantWallet: SAMPLE_MERCHANT_WALLET,
    minAcceptableUsd: 16,
  });
  assert.equal(paidDecision.status, "paid");
  assert.equal(paidDecision.receivedUsd, 19.85);
  assert.equal(paidDecision.merchantPayoutCoin, "19.4535");

  // Transaction encore pending -> ne rien livrer
  const pendingParsed = core.parsePayGateCallbackQuery(`${spoofedQuery}&pending=1`);
  const pendingDecision = core.validatePayGateSettlement({
    callback: pendingParsed,
    expectedPolygonAddressIn: SAMPLE_DEPOSIT_WALLET,
    expectedMerchantWallet: SAMPLE_MERCHANT_WALLET,
    minAcceptableUsd: 16,
  });
  assert.equal(pendingDecision.status, "pending");

  // Sous-paiement -> underpaid
  const underpaidParsed = core.parsePayGateCallbackQuery(
    spoofedQuery.replace("value_coin=19.85", "value_coin=10.50"),
  );
  const underpaidDecision = core.validatePayGateSettlement({
    callback: underpaidParsed,
    expectedPolygonAddressIn: SAMPLE_DEPOSIT_WALLET,
    expectedMerchantWallet: SAMPLE_MERCHANT_WALLET,
    minAcceptableUsd: 16,
  });
  assert.equal(underpaidDecision.status, "underpaid");

  // Mauvaise adresse de dépôt -> rejected
  const wrongAddressDecision = core.validatePayGateSettlement({
    callback: parsed,
    expectedPolygonAddressIn: "0x9999999999999999999999999999999999999999",
    expectedMerchantWallet: SAMPLE_MERCHANT_WALLET,
    minAcceptableUsd: 16,
  });
  assert.equal(wrongAddressDecision.status, "rejected");
});

test("Compatibilité Zod : payGateConfigSchema rejette l'activation sans wallet ou avec contrat USDC, et possède un .default()", () => {
  const defaulted = validation.payGateConfigSchema.parse(undefined);
  assert.equal(defaulted.enabled, false);
  assert.equal(defaulted.minOrderUsd, 15);

  const missingWallet = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: "",
  });
  assert.equal(missingWallet.success, false);

  const usdcContract = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
  });
  assert.equal(usdcContract.success, false);

  const valid = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    minOrderUsd: 15,
    feePercent: 5,
    minReceivedRatio: 0.8,
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: SAMPLE_CHECKOUT_DOMAIN,
  });
  assert.equal(valid.success, true);

  const missingDomains = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
  });
  assert.equal(missingDomains.success, false);

  for (const oldDomain of ["api.paygate.to", "api.paygate.sbs"]) {
    const oldApi = validation.payGateConfigSchema.safeParse({
      enabled: true,
      usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
      apiDomain: oldDomain,
      checkoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    });
    assert.equal(oldApi.success, false);
  }
  for (const oldCheckout of ["checkout.paygate.to", "checkout.paygate.sbs"]) {
    const oldCheckoutResult = validation.payGateConfigSchema.safeParse({
      enabled: true,
      usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
      apiDomain: SAMPLE_API_DOMAIN,
      checkoutDomain: oldCheckout,
    });
    assert.equal(oldCheckoutResult.success, false);
  }

  const workersCheckout = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: SAMPLE_WORKERS_DOMAIN,
  });
  assert.equal(workersCheckout.success, true);

  // custom_domain refuse les domaines partagés *.paygate.* (qui déclenchent les antivirus)
  const badCustomDomain = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    cloakMode: "custom_domain",
    checkoutDomain: "checkout.paygate.to",
  });
  assert.equal(badCustomDomain.success, false);

  const goodCustomDomain = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    cloakMode: "custom_domain",
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: "pay.nokhba.net.ly",
  });
  assert.equal(goodCustomDomain.success, true);
});

test("Anti-blocage antivirus : séparation de domaine des jetons, URL first-party sans paygate.*, et extraction de redirection", () => {
  assert.equal(core.isPayGateSharedDomain("checkout.paygate.to"), true);
  assert.equal(core.isPayGateSharedDomain("https://checkout.paygate.sbs/pay.php"), true);
  assert.equal(core.isPayGateSharedDomain("pay.nokhba.net.ly"), false);
  assert.equal(core.isPayGateSharedDomain("widget.wert.io"), false);

  // Un ancien Checkout ne déclenche aucun repli silencieux : le mode est unavailable.
  assert.equal(
    core.resolveEffectiveCloakMode({
      cloakMode: "custom_domain",
      checkoutDomain: "checkout.paygate.sbs",
    }),
    null,
  );
  assert.equal(
    core.resolveEffectiveCloakMode({
      cloakMode: "custom_domain",
      checkoutDomain: "pay.nokhba.net.ly",
    }),
    "custom_domain",
  );
  assert.equal(
    core.resolveEffectiveCloakMode({
      cloakMode: "self",
      checkoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    }),
    "self",
  );

  // Séparation stricte des jetons : un jeton d'interface /pay/card ne valide JAMAIS le webhook !
  const uiToken = core.signPayGateCheckoutToken("DGC-SAFE01", SAMPLE_SECRET);
  assert.equal(core.verifyPayGateCheckoutToken("dgc-safe01", uiToken, SAMPLE_SECRET), true);
  assert.equal(core.verifyPayGateOrderToken("DGC-SAFE01", uiToken, SAMPLE_SECRET), false);

  const firstPartyUrl = core.buildFirstPartyPayGateUrl({
    baseOrigin: "https://nokhba.net.ly/",
    orderRef: "DGC-SAFE01",
    checkoutToken: uiToken,
    locale: "ar",
  });
  assert.equal(
    firstPartyUrl,
    `https://nokhba.net.ly/pay/card/DGC-SAFE01?k=${uiToken}&lang=ar`,
  );
  assert.doesNotMatch(firstPartyUrl, /paygate/i);

  // Extraction d'URL processeur externe vs saut interne paygate vs schémas dangereux
  assert.deepEqual(
    core.extractProcessorRedirectUrl({
      status: 302,
      locationHeader: "https://widget.wert.io/default/widget/?commodity=USDC",
    }),
    {
      kind: "external_processor",
      url: "https://widget.wert.io/default/widget/?commodity=USDC",
    },
  );
  assert.deepEqual(
    core.extractProcessorRedirectUrl({
      status: 302,
      locationHeader: "https://checkout.paygate.to/step2.php?id=123",
      currentUrl: `https://${SAMPLE_CHECKOUT_DOMAIN}/process-payment.php`,
    }),
    { kind: "none" },
  );
  assert.deepEqual(
    core.extractProcessorRedirectUrl({
      status: 302,
      locationHeader: `https://${SAMPLE_CHECKOUT_DOMAIN}/pay.php?domain=evil.example`,
      currentUrl: `https://${SAMPLE_CHECKOUT_DOMAIN}/process-payment.php`,
    }),
    {
      kind: "paygate_hop",
      url: `https://${SAMPLE_CHECKOUT_DOMAIN}/pay.php?domain=${SAMPLE_CHECKOUT_DOMAIN}`,
    },
  );
  assert.deepEqual(
    core.extractProcessorRedirectUrl({
      status: 302,
      locationHeader: "https://api.nokhba.net.ly/control/payment-status.php?ipn_token=x",
      currentUrl: `https://${SAMPLE_CHECKOUT_DOMAIN}/process-payment.php`,
      apiDomain: "api.nokhba.net.ly",
    }),
    { kind: "none" },
  );
  assert.deepEqual(
    core.extractProcessorRedirectUrl({
      status: 302,
      locationHeader: "https://api.nokhba.net.ly/pay.php?domain=api.nokhba.net.ly",
      currentUrl: `https://${SAMPLE_CHECKOUT_DOMAIN}/process-payment.php`,
      apiDomain: "api.nokhba.net.ly",
    }),
    { kind: "none" },
  );
  assert.deepEqual(
    core.extractProcessorRedirectUrl({
      status: 200,
      htmlBody: `<script>window.location.replace("https://buy.moonpay.com/?apiKey=pk_live&currencyCode=usdc_polygon");</script>`,
    }),
    {
      kind: "external_processor",
      url: "https://buy.moonpay.com/?apiKey=pk_live&currencyCode=usdc_polygon",
    },
  );
  assert.deepEqual(
    core.extractProcessorRedirectUrl({
      status: 200,
      htmlBody: `<meta http-equiv="refresh" content="0;url=javascript:alert(1)">`,
    }),
    { kind: "none" },
  );

  // Générateur Cloudflare Worker : contient le sous-domaine personnalisé et PGTO-IPCountry
  const workerCode = core.generatePayGateCloudflareWorker({
    customCheckoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    upstreamApiDomain: SAMPLE_API_DOMAIN,
    fallbackUrl: "https://nokhba.net.ly",
  });
  assert.match(workerCode, /Domaine personnalisé client : pay\.nokhba\.net\.ly/);
  assert.match(workerCode, /publicDomain/);
  assert.match(workerCode, /PGTO-IPCountry/);
  assert.match(workerCode, new RegExp(SAMPLE_API_DOMAIN.replaceAll(".", "\\.")));
  assert.throws(() => core.generatePayGateCloudflareWorker({
    customCheckoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    fallbackUrl: "https://nokhba.net.ly",
  }), /API/);
});

test("UX Caisse : le clic sur Carte bancaire ne modifie jamais la quantité en silence et demande confirmation sous le minimum (15 $)", () => {
  const dialogSrc = fs.readFileSync(
    path.resolve(repoRoot, "src/components/digital-buy-dialog.tsx"),
    "utf8",
  );
  // Le clic sur l'onglet paygate ne doit PAS appeler setQuantity automatiquement
  assert.match(
    dialogSrc,
    /setPaymentMethod\("paygate"\);\s*setError\(""\);/,
  );
  // Un encart de confirmation explicite informe le client du seuil (ex. 15 $) avant de modifier la quantité
  assert.match(dialogSrc, /Confirmation required — Card payment can only be processed from \$/);
  assert.match(dialogSrc, /تأكيد مطلوب — الدفع بالبطاقة البنكية لا يُنفّذ إلا ابتداءً من/);
  assert.match(dialogSrc, /setQuantity\(minCardQuantity\)/);
});

test("Filtrage intelligent des processeurs & affichage épuré sur /pay/card/[ref]", () => {
  // "auto", "multi" et "hosted" désignent tous le routage multi-fournisseurs automatique
  assert.equal(core.normalizePayGateProvider("auto"), "");
  assert.equal(core.normalizePayGateProvider("hosted"), "");
  assert.equal(core.normalizePayGateProvider("wert"), "wert");

  const noisyUpstream = [
    { id: "banxa", provider_name: "Banxa", status: "active", minimum_currency: "USD", minimum_amount: 20 },
    { id: "topper", provider_name: "Topper", status: "active", minimum_currency: "USD", minimum_amount: 10 },
    { id: "robinhood", provider_name: "Robinhood (USA)", status: "active", minimum_currency: "USD", minimum_amount: 5 },
    { id: "cashapp", provider_name: "Cash App (USA)", status: "active", minimum_currency: "USD", minimum_amount: 5 },
    { id: "paypal", provider_name: "PayPal (USA)", status: "active", minimum_currency: "USD", minimum_amount: 10 },
    { id: "venmo", provider_name: "Venmo (USA)", status: "active", minimum_currency: "USD", minimum_amount: 10 },
    { id: "applepay", provider_name: "Apple Pay", status: "active", minimum_currency: "USD", minimum_amount: 10 },
    { id: "googlepay", provider_name: "Google Pay", status: "active", minimum_currency: "USD", minimum_amount: 10 },
    { id: "coinbase", provider_name: "Coinbase Pay", status: "active", minimum_currency: "USD", minimum_amount: 10 },
    { id: "binance", provider_name: "Binance Connect", status: "active", minimum_currency: "USD", minimum_amount: 15 },
    { id: "blockchain", provider_name: "Blockchain.com", status: "active", minimum_currency: "USD", minimum_amount: 15 },
    { id: "stripe", provider_name: "Stripe (US/EU)", status: "active", minimum_currency: "USD", minimum_amount: 5 },
    { id: "wert", provider_name: "Wert", status: "active", minimum_currency: "USD", minimum_amount: 5 },
  ];

  // Pour un acheteur hors USA (ex. LY / FR / défaut), aucun rail USA ni wallet exchange/doublon ne doit apparaître
  const intl = core.normalizePayGateProviders(noisyUpstream, 22.97, { buyerCountry: "LY" });
  const intlIds = intl.map((p) => p.id);
  assert.deepEqual(intlIds, ["wert", "topper", "banxa", "stripe"]);

  // Mention petits caractères nettoyée des suffixes régionaux "(US/EU)"
  const summary = core.formatPayGateProcessorSummary(intl, 4);
  assert.equal(summary, "Wert · Topper · Banxa · Stripe");

  // La page client affiche Carte bancaire / Apple Pay / Google Pay en premier plan,
  // route en "auto" par défaut et garde les passerelles alternatives repliées
  const clientSrc = fs.readFileSync(
    path.resolve(repoRoot, "src/app/(site)/pay/card/[ref]/card-checkout-client.tsx"),
    "utf8",
  );
  assert.match(clientSrc, /Bank Card · Apple Pay · Google Pay/);
  assert.match(clientSrc, /بطاقة بنكية · Apple Pay · Google Pay/);
  assert.match(clientSrc, /return "auto";/);
  assert.match(clientSrc, /formatPayGateProcessorSummary/);
  assert.match(clientSrc, /showFallbackGateways/);
});

test("Worker PayGate généré : domaine public sur pay.php et masquage des anciens hôtes", async () => {
  const code = core.generatePayGateCloudflareWorker({
    customCheckoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    upstreamApiDomain: SAMPLE_API_DOMAIN,
    fallbackUrl: "https://nokhba.net.ly",
  });
  const worker = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  assert.equal(typeof worker.default.fetch, "function");

  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url);
    if (url.pathname.endsWith("/pay.php")) {
      return new Response(null, {
        status: 302,
        headers: { Location: "https://checkout.paygate.to/step2.php?id=123" },
      });
    }
    return new Response(null, {
      status: 302,
      headers: { Location: "https://widget.wert.io/default/widget/" },
    });
  };

  try {
    const response = await worker.default.fetch(new Request(
      `https://${SAMPLE_CHECKOUT_DOMAIN}/pay.php?address=encrypted&domain=evil.example`,
    ));
    assert.equal(calls[0].hostname, SAMPLE_API_DOMAIN);
    assert.equal(calls[0].searchParams.get("domain"), SAMPLE_CHECKOUT_DOMAIN);
    assert.equal(
      response.headers.get("location"),
      `https://${SAMPLE_CHECKOUT_DOMAIN}/step2.php?id=123`,
    );
    assert.doesNotMatch(response.headers.get("location"), /paygate/);

    await worker.default.fetch(new Request(
      `https://${SAMPLE_CHECKOUT_DOMAIN}/process-payment.php?address=encrypted&provider=wert&domain=evil.example`,
    ));
    assert.equal(calls[1].pathname, "/process-payment.php");
    assert.equal(calls[1].searchParams.has("domain"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
