import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { generateKeyPairSync, sign as rsaSign } from "node:crypto";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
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
const safeFetchModule = await bundleTs("src/lib/paygate-safe-fetch.ts");

const SAMPLE_MERCHANT_WALLET = "0x742d35Cc6634C0532925a3b844Bc454e4438f44e";
const SAMPLE_DEPOSIT_WALLET = "0x111122223333444455556666777788889999aAaA";
const SAMPLE_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
// Fixtures de test uniquement : aucun de ces endpoints n'est une configuration de production.
const SAMPLE_API_DOMAIN = "api-shop-0123456789abcdef01234567.paygate.to";
const SAMPLE_CHECKOUT_DOMAIN = "pay.nokhba.net.ly";
const SAMPLE_WORKERS_DOMAIN = "paygate-api.your-subdomain.workers.dev";
const SAMPLE_UPSTREAM_CHECKOUT_DOMAIN = "checkout-upstream.example.com";
const SAMPLE_FALLBACK_ORIGIN = "https://site.example.com";
const SAMPLE_PUBLIC_IPV4 = "93.184.216.34";
const SAMPLE_PUBLIC_IPV6 = "2001:4860:4860::8888";

function responseWithUrl(response, url) {
  Object.defineProperty(response, "url", { value: url, enumerable: true });
  return response;
}

function assertVerificationUrl(value, expectedHostname) {
  const url = new URL(String(value));
  assert.equal(url.protocol, "https:");
  assert.equal(url.hostname, expectedHostname);
  assert.equal(url.port, "");
  assert.equal(url.pathname, "/control/provider-status/");
  assert.equal(url.search, "");
  assert.equal(url.hash, "");
  assert.equal(url.username, "");
  assert.equal(url.password, "");
  assert.equal(url.href, `https://${expectedHostname}/control/provider-status/`);
  return url;
}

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
  assert.equal(core.normalizePayGateCheckoutDomain(`https://${SAMPLE_WORKERS_DOMAIN}/`), SAMPLE_WORKERS_DOMAIN);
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
    upstreamCheckoutDomain: SAMPLE_UPSTREAM_CHECKOUT_DOMAIN,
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
    upstreamCheckoutDomain: SAMPLE_UPSTREAM_CHECKOUT_DOMAIN,
    fallbackUrl: "https://nokhba.net.ly",
  });
  const worker = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  assert.equal(typeof worker.default.fetch, "function");

  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url);
    if (
      (url.pathname.endsWith("/pay.php") || url.pathname.endsWith("/step2.php")) &&
      url.searchParams.get("case") === "relative"
    ) {
      return new Response(null, {
        status: 302,
        headers: { Location: "/step2.php?case=relative&id=789" },
      });
    }
    if (url.pathname.endsWith("/pay.php") && url.searchParams.get("case") === "trailing") {
      return new Response(null, {
        status: 302,
        headers: { Location: "https://checkout.paygate.to./step2.php?id=456" },
      });
    }
    if (url.pathname.endsWith("/pay.php") || url.pathname.endsWith("/step2.php")) {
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
    assert.equal(calls[0].hostname, SAMPLE_UPSTREAM_CHECKOUT_DOMAIN);
    assert.equal(calls[0].searchParams.get("domain"), SAMPLE_CHECKOUT_DOMAIN);
    const redirected = new URL(response.headers.get("location"));
    assert.equal(redirected.origin, `https://${SAMPLE_CHECKOUT_DOMAIN}`);
    assert.equal(redirected.pathname, "/step2.php");
    assert.equal(redirected.searchParams.get("id"), "123");
    assert.equal(redirected.searchParams.get("__pg_proxy_hop"), "1");
    assert.doesNotMatch(redirected.hostname, /paygate/);

    await worker.default.fetch(new Request(
      `https://${SAMPLE_CHECKOUT_DOMAIN}/process-payment.php?address=encrypted&provider=wert&domain=evil.example`,
    ));
    assert.equal(calls[1].hostname, SAMPLE_UPSTREAM_CHECKOUT_DOMAIN);
    assert.equal(calls[1].pathname, "/process-payment.php");
    assert.equal(calls[1].searchParams.has("domain"), false);

    // La deuxième redirection PayGate ne doit pas reboucler sur le Worker.
    const repeated = await worker.default.fetch(new Request(response.headers.get("location")));
    assert.equal(new URL(repeated.headers.get("location")).origin, "https://nokhba.net.ly");
    assert.doesNotMatch(repeated.headers.get("location"), /paygate/);

    const trailing = await worker.default.fetch(new Request(
      `https://${SAMPLE_CHECKOUT_DOMAIN}/pay.php?case=trailing`,
    ));
    const trailingLocation = new URL(trailing.headers.get("location"));
    assert.equal(trailingLocation.hostname, SAMPLE_CHECKOUT_DOMAIN);
    assert.equal(trailingLocation.searchParams.get("id"), "456");
    assert.doesNotMatch(trailingLocation.hostname, /paygate/);

    const relative = await worker.default.fetch(new Request(
      `https://${SAMPLE_CHECKOUT_DOMAIN}/pay.php?case=relative`,
    ));
    const relativeLocation = new URL(relative.headers.get("location"));
    assert.equal(relativeLocation.origin, `https://${SAMPLE_CHECKOUT_DOMAIN}`);
    assert.equal(relativeLocation.searchParams.get("__pg_proxy_hop"), "1");
    const repeatedRelative = await worker.default.fetch(new Request(relativeLocation));
    assert.equal(new URL(repeatedRelative.headers.get("location")).origin, "https://nokhba.net.ly");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("États administrateur : configuration, déploiement à vérifier et preuve temporaire", () => {
  const now = Date.parse("2026-12-31T12:00:00.000Z");
  const base = { apiDomain: SAMPLE_API_DOMAIN, checkoutDomain: SAMPLE_CHECKOUT_DOMAIN, now };
  assert.deepEqual(core.getPayGateCheckoutDisplayState({ ...base, apiDomain: "" }), {
    state: "missing",
    label: "Domaine à configurer",
  });
  assert.deepEqual(core.getPayGateCheckoutDisplayState({ ...base, checkoutDomain: "checkout.paygate.to" }), {
    state: "missing",
    label: "Domaine à configurer",
  });
  assert.deepEqual(core.getPayGateCheckoutDisplayState(base), {
    state: "configured",
    label: "Domaine configuré — déploiement à vérifier",
  });

  const proof = {
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    endpoint: "/control/provider-status/",
    checkedAt: "2026-12-31T11:59:00.000Z",
  };
  assert.deepEqual(core.getPayGateCheckoutDisplayState({ ...base, verification: proof }), {
    state: "verified",
    label: "Checkout vérifié",
  });
  assert.equal(core.getPayGateCheckoutDisplayState({
    ...base,
    verification: { ...proof, checkoutDomain: SAMPLE_WORKERS_DOMAIN },
  }).state, "configured");
  assert.equal(core.getPayGateCheckoutDisplayState({
    ...base,
    verification: { ...proof, checkedAt: "2026-12-31T10:00:00.000Z" },
  }).state, "configured");
  assert.equal(core.getPayGateCheckoutDisplayState({
    ...base,
    verification: { ...proof, endpoint: "/control/payment-status.php" },
  }).state, "configured");
});

test("Matrice self/custom_domain × domaine personnalisé/workers.dev : API et Checkout restent séparés", () => {
  for (const cloakMode of ["self", "custom_domain"]) {
    for (const checkoutDomain of [SAMPLE_CHECKOUT_DOMAIN, SAMPLE_WORKERS_DOMAIN]) {
      assert.equal(core.resolveEffectiveCloakMode({ cloakMode, checkoutDomain }), cloakMode);
      const processUrl = new URL(core.buildPayGateCheckoutUrl({
        addressIn: "encrypted-address",
        amountUsd: 20,
        customerEmail: "buyer@example.com",
        checkoutDomain,
        provider: "wert",
      }));
      assert.equal(processUrl.hostname, checkoutDomain);
      assert.equal(processUrl.pathname, "/process-payment.php");
      assert.equal(processUrl.searchParams.has("domain"), false);

      const apiUrl = new URL(core.buildPayGateProviderStatusUrl(SAMPLE_API_DOMAIN));
      assert.equal(apiUrl.hostname, SAMPLE_API_DOMAIN);
      assert.equal(apiUrl.pathname, "/control/provider-status/");

      if (cloakMode === "self") {
        const publicUrl = core.buildFirstPartyPayGateUrl({
          baseOrigin: "https://nokhba.example.com",
          orderRef: "DGC-MATRIX",
          checkoutToken: "matrix-token",
        });
        assert.ok(publicUrl.startsWith("https://nokhba.example.com/pay/card/DGC-MATRIX?"));
      } else {
        const hostedUrl = new URL(core.buildPayGateCheckoutUrl({
          addressIn: "encrypted-address",
          amountUsd: 20,
          customerEmail: "buyer@example.com",
          checkoutDomain,
        }));
        assert.equal(hostedUrl.hostname, checkoutDomain);
        assert.equal(hostedUrl.pathname, "/pay.php");
        assert.equal(hostedUrl.searchParams.get("domain"), checkoutDomain);
      }
    }
  }
});

test("Génération du Worker dans les quatre combinaisons self/custom_domain et workers.dev/domaine personnalisé", () => {
  for (const cloakMode of ["self", "custom_domain"]) {
    for (const checkoutDomain of [SAMPLE_CHECKOUT_DOMAIN, SAMPLE_WORKERS_DOMAIN]) {
      const code = core.generatePayGateCloudflareWorker({
        customCheckoutDomain: checkoutDomain,
        cloakMode,
        upstreamApiDomain: SAMPLE_API_DOMAIN,
        upstreamCheckoutDomain: SAMPLE_UPSTREAM_CHECKOUT_DOMAIN,
        fallbackUrl: SAMPLE_FALLBACK_ORIGIN,
      });
      assert.ok(code.includes(`// Mode d'ouverture : ${cloakMode}`));
      assert.ok(code.includes(`const apiTargetHost = "${SAMPLE_API_DOMAIN}"`));
      assert.ok(code.includes(`const checkoutTargetHost = "${SAMPLE_UPSTREAM_CHECKOUT_DOMAIN}"`));
      assert.ok(code.includes(`const customCheckoutDomain = "${checkoutDomain}"`));
      assert.ok(code.includes(`const fallbackOrigin = "${SAMPLE_FALLBACK_ORIGIN}"`));
      if (cloakMode === "self") assert.ok(code.includes("/pay/card/[ref]"));
    }
  }
  const workersUpstream = core.generatePayGateCloudflareWorker({
    customCheckoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    upstreamApiDomain: SAMPLE_API_DOMAIN,
    upstreamCheckoutDomain: `https://${SAMPLE_WORKERS_DOMAIN}/`,
    fallbackUrl: SAMPLE_FALLBACK_ORIGIN,
  });
  assert.ok(workersUpstream.includes(`const checkoutTargetHost = "${SAMPLE_WORKERS_DOMAIN}"`));
});

test("Worker simulé : /control/* vers API, process-payment.php/pay.php vers Checkout, sans boucle", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url);
    if (url.pathname === "/control/provider-status/") {
      return new Response(JSON.stringify({ providers: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.pathname === "/process-payment.php") {
      return new Response(null, {
        status: 302,
        headers: { Location: "https://widget.wert.io/default/widget/" },
      });
    }
    return new Response("ok", { status: 200 });
  };

  try {
    for (const publicDomain of [SAMPLE_CHECKOUT_DOMAIN, SAMPLE_WORKERS_DOMAIN]) {
      const code = core.generatePayGateCloudflareWorker({
        customCheckoutDomain: publicDomain,
        cloakMode: "self",
        upstreamApiDomain: SAMPLE_API_DOMAIN,
        upstreamCheckoutDomain: SAMPLE_UPSTREAM_CHECKOUT_DOMAIN,
        fallbackUrl: SAMPLE_FALLBACK_ORIGIN,
      });
      const worker = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
      const first = calls.length;

      const control = await worker.default.fetch(new Request(
        `https://${publicDomain}/control/provider-status/?domain=evil.example`,
      ));
      assert.equal(control.status, 200);
      assert.equal(calls[first].hostname, SAMPLE_API_DOMAIN);
      assert.equal(calls[first].pathname, "/control/provider-status/");
      assert.equal(calls[first].searchParams.has("domain"), false);

      await worker.default.fetch(new Request(
        `https://${publicDomain}/process-payment.php?address=encrypted&domain=evil.example`,
      ));
      assert.equal(calls[first + 1].hostname, SAMPLE_UPSTREAM_CHECKOUT_DOMAIN);
      assert.equal(calls[first + 1].pathname, "/process-payment.php");
      assert.equal(calls[first + 1].searchParams.has("domain"), false);

      await worker.default.fetch(new Request(
        `https://${publicDomain}/pay.php?address=encrypted&domain=evil.example`,
      ));
      assert.equal(calls[first + 2].hostname, SAMPLE_UPSTREAM_CHECKOUT_DOMAIN);
      assert.equal(calls[first + 2].pathname, "/pay.php");
      assert.equal(calls[first + 2].searchParams.get("domain"), publicDomain);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Worker : refuse les boucles, les anciens domaines et tout repli implicite", async () => {
  const base = {
    customCheckoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    upstreamApiDomain: SAMPLE_API_DOMAIN,
    upstreamCheckoutDomain: SAMPLE_UPSTREAM_CHECKOUT_DOMAIN,
    fallbackUrl: SAMPLE_FALLBACK_ORIGIN,
  };
  assert.throws(() => core.generatePayGateCloudflareWorker({
    ...base,
    upstreamCheckoutDomain: "",
  }), /Checkout amont requis/);
  assert.throws(() => core.generatePayGateCloudflareWorker({
    ...base,
    upstreamCheckoutDomain: SAMPLE_CHECKOUT_DOMAIN,
  }), /Boucle/);
  assert.throws(() => core.generatePayGateCloudflareWorker({
    ...base,
    publicApiDomain: SAMPLE_API_DOMAIN,
  }), /Boucle/);
  assert.throws(() => core.generatePayGateCloudflareWorker({
    ...base,
    publicApiDomain: SAMPLE_UPSTREAM_CHECKOUT_DOMAIN,
  }), /Boucle/);
  assert.throws(() => core.generatePayGateCloudflareWorker({
    ...base,
    upstreamApiDomain: "api.paygate.to",
  }), /API/);
  assert.throws(() => core.generatePayGateCloudflareWorker({
    ...base,
    upstreamCheckoutDomain: "checkout.paygate.to",
  }), /Checkout/);
  assert.throws(() => core.generatePayGateCloudflareWorker({
    ...base,
    fallbackUrl: "https://checkout.paygate.to",
  }), /repli/);

  const withoutFallback = core.generatePayGateCloudflareWorker({
    ...base,
    fallbackUrl: "",
  });
  const worker = await import(`data:text/javascript;base64,${Buffer.from(withoutFallback).toString("base64")}`);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("réseau indisponible");
  };
  try {
    const response = await worker.default.fetch(new Request(
      `https://${SAMPLE_CHECKOUT_DOMAIN}/pay.php`,
    ));
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("location"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Vérification technique : GET provider-status seulement, preuve liée et refus des réponses ambiguës", async () => {
  const now = new Date("2026-12-31T12:00:00.000Z");
  let request;
  const proof = await core.verifyPayGateCheckoutDeployment({
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: SAMPLE_WORKERS_DOMAIN,
    now: () => now,
    fetchImpl: async (input, init) => {
      request = { url: String(input), init };
      return responseWithUrl(
        new Response(JSON.stringify({ providers: [] }), { status: 200 }),
        `https://${SAMPLE_WORKERS_DOMAIN}/control/provider-status/`,
      );
    },
  });
  assertVerificationUrl(request.url, SAMPLE_WORKERS_DOMAIN);
  assert.equal(request.init.method, "GET");
  assert.equal(request.init.redirect, "manual");
  assert.equal(proof.endpoint, "/control/provider-status/");
  assert.equal(core.getPayGateCheckoutDisplayState({
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: SAMPLE_WORKERS_DOMAIN,
    verification: proof,
    now: now.getTime(),
  }).label, "Checkout vérifié");

  await assert.rejects(core.verifyPayGateCheckoutDeployment({
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: SAMPLE_WORKERS_DOMAIN,
    fetchImpl: async () => new Response(null, {
      status: 302,
      headers: { Location: "https://checkout.paygate.to/" },
    }),
  }), /HTTP 302/);
  await assert.rejects(core.verifyPayGateCheckoutDeployment({
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: SAMPLE_WORKERS_DOMAIN,
    fetchImpl: async () => responseWithUrl(
      new Response("not json", { status: 200 }),
      `https://${SAMPLE_WORKERS_DOMAIN}/control/provider-status/`,
    ),
  }), /lisible/);
  await assert.rejects(core.verifyPayGateCheckoutDeployment({
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: "checkout.paygate.to",
    fetchImpl: async () => new Response(JSON.stringify({ providers: [] }), { status: 200 }),
  }), /valides/);
});

test("Validation d’URL PayGate : analyse exacte, faux domaines et URL malformées", () => {
  const expected = SAMPLE_CHECKOUT_DOMAIN;
  const valid = core.parsePayGateCheckoutVerificationUrl(
    `https://${expected}/control/provider-status/`,
    expected,
  );
  assert.equal(valid?.hostname, expected);
  assert.equal(valid?.port, "");
  assert.equal(valid?.pathname, "/control/provider-status/");
  assert.equal(
    core.parsePayGateCheckoutVerificationUrl(
      `https://${expected}:443/control/provider-status/`,
      expected,
    )?.href,
    `https://${expected}/control/provider-status/`,
  );

  const invalid = [
    `http://${expected}/control/provider-status/`,
    `https://${expected}:444/control/provider-status/`,
    `https://${expected}/control/provider-status`,
    `https://${expected}/control/provider-status//`,
    `https://${expected}/control/provider-status/?x=1`,
    `https://${expected}/control/provider-status/#fragment`,
    `https://user@${expected}/control/provider-status/`,
    `https://${expected}.evil.example/control/provider-status/`,
    `https://${expected}@evil.example/control/provider-status/`,
    `https://evil.example/control/provider-status/?next=https://${expected}/control/provider-status/`,
    `https://evil.example/${expected}/control/provider-status/`,
    `https://${expected}./control/provider-status/`,
    "not a url",
    "https://",
  ];
  for (const candidate of invalid) {
    assert.equal(core.parsePayGateCheckoutVerificationUrl(candidate, expected), null, candidate);
  }
});

test("SSRF : refuse les IP littérales, les hôtes internes et les plages reservées", async () => {
  const { createPayGateSafeFetch, isPublicPayGateAddress } = safeFetchModule;
  for (const address of [
    "0.0.0.0",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.0.2.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "240.0.0.1",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:8.8.8.8",
    "2001::1",
    "2001:1::4",
    "2001:2::1",
    "2001:10::1",
    "2001:20::1",
    "2001:30::1",
    "2001:db8::1",
    "2002::1",
    "100:0:0:1::1",
    "4000::1",
    "5f00::1",
    "6000::1",
    "8000::1",
    "c000::1",
    "e000::1",
  ]) {
    assert.equal(isPublicPayGateAddress(address), false, address);
  }
  for (const address of [
    SAMPLE_PUBLIC_IPV4,
    SAMPLE_PUBLIC_IPV6,
    "8.8.8.8",
    "1.1.1.1",
    "2001:1::1",
    "2001:1::2",
    "2001:1::3",
    "2001:3::1",
    "2001:4:112::1",
    "2620:4f:8000::1",
    "2606:4700::1111",
    "3fff:1000::1",
  ]) {
    assert.equal(isPublicPayGateAddress(address), true, address);
  }

  let lookupCalls = 0;
  let requestCalls = 0;
  const safeFetch = createPayGateSafeFetch({
    lookup: async () => {
      lookupCalls += 1;
      return [{ address: SAMPLE_PUBLIC_IPV4, family: 4 }];
    },
    request: () => {
      requestCalls += 1;
      throw new Error("aucune requête ne doit être émise");
    },
  });
  const invalid = [
    "https://127.0.0.1/control/provider-status/",
    "https://2130706433/control/provider-status/",
    "https://0x7f000001/control/provider-status/",
    "https://0177.0.0.1/control/provider-status/",
    "https://[::1]/control/provider-status/",
    "https://[::ffff:127.0.0.1]/control/provider-status/",
    "https://169.254.169.254/control/provider-status/",
    "https://localhost/control/provider-status/",
    "https://foo.localhost/control/provider-status/",
    "https://foo.internal/control/provider-status/",
    "https://foo.test/control/provider-status/",
    `http://${SAMPLE_CHECKOUT_DOMAIN}/control/provider-status/`,
    `https://${SAMPLE_CHECKOUT_DOMAIN}:444/control/provider-status/`,
  ];
  for (const candidate of invalid) {
    await assert.rejects(safeFetch(candidate, { method: "GET", redirect: "manual" }), candidate);
  }
  assert.equal(lookupCalls, 0);
  assert.equal(requestCalls, 0);
});

test("SSRF : DNS épinglé, domaine personnalisé et workers.dev restent pris en charge", async () => {
  const { createPayGateSafeFetch } = safeFetchModule;
  const lookupCounts = new Map();
  const requests = [];
  const safeFetch = createPayGateSafeFetch({
    lookup: async (hostname) => {
      const count = (lookupCounts.get(hostname) ?? 0) + 1;
      lookupCounts.set(hostname, count);
      if (count > 1) return [{ address: "127.0.0.1", family: 4 }];
      return [
        { address: SAMPLE_PUBLIC_IPV4, family: 4 },
        { address: SAMPLE_PUBLIC_IPV6, family: 6 },
      ];
    },
    request: (options, callback) => {
      requests.push(options);
      const req = new EventEmitter();
      req.end = () => {
        const incoming = Readable.from([JSON.stringify({ providers: [] })]);
        incoming.statusCode = 200;
        incoming.headers = { "content-type": "application/json" };
        queueMicrotask(() => callback(incoming));
      };
      return req;
    },
  });

  for (const hostname of [SAMPLE_CHECKOUT_DOMAIN, SAMPLE_WORKERS_DOMAIN]) {
    const proof = await core.verifyPayGateCheckoutDeployment({
      apiDomain: SAMPLE_API_DOMAIN,
      checkoutDomain: hostname,
      fetchImpl: safeFetch,
      now: () => new Date("2026-12-31T12:00:00.000Z"),
    });
    assert.equal(proof.checkoutDomain, hostname);
    assert.equal(proof.endpoint, "/control/provider-status/");
  }
  assert.equal(requests.length, 2);
  for (const [index, options] of requests.entries()) {
    const hostname = index === 0 ? SAMPLE_CHECKOUT_DOMAIN : SAMPLE_WORKERS_DOMAIN;
    assert.equal(options.protocol, "https:");
    assert.equal(options.hostname, SAMPLE_PUBLIC_IPV4);
    assert.equal(options.servername, hostname);
    assert.equal(options.port, 443);
    assert.equal(options.path, "/control/provider-status/");
    assert.equal(options.headers.Host, hostname);
    assert.equal(options.agent, false);
    assert.equal(typeof options.lookup, "function");
    const pinnedAddress = await new Promise((resolve, reject) => {
      options.lookup(options.hostname, { family: 4, all: false }, (error, address) => {
        if (error) reject(error);
        else resolve(address);
      });
    });
    assert.equal(pinnedAddress, SAMPLE_PUBLIC_IPV4);
    assert.equal(lookupCounts.get(hostname), 1);
  }
});

test("SSRF : refuse toute réponse DNS privé ou mixte et ne suit pas les redirections", async () => {
  const { createPayGateSafeFetch } = safeFetchModule;
  const privateAnswers = [
    [{ address: "127.0.0.1", family: 4 }],
    [{ address: "169.254.169.254", family: 4 }],
    [{ address: SAMPLE_PUBLIC_IPV4, family: 4 }, { address: "10.0.0.1", family: 4 }],
    [{ address: "::1", family: 6 }],
    [{ address: "fc00::1", family: 6 }],
    [{ address: "::ffff:127.0.0.1", family: 6 }],
  ];
  for (const records of privateAnswers) {
    let requestCalls = 0;
    const safeFetch = createPayGateSafeFetch({
      lookup: async () => records,
      request: () => {
        requestCalls += 1;
        throw new Error("aucune requête ne doit être émise");
      },
    });
    await assert.rejects(safeFetch(
      `https://${SAMPLE_CHECKOUT_DOMAIN}/control/provider-status/`,
      { method: "GET", redirect: "manual" },
    ));
    assert.equal(requestCalls, 0);
  }

  let redirectRequests = 0;
  let redirectLookups = 0;
  const redirectFetch = createPayGateSafeFetch({
    lookup: async () => {
      redirectLookups += 1;
      return [{ address: SAMPLE_PUBLIC_IPV4, family: 4 }];
    },
    request: (options, callback) => {
      redirectRequests += 1;
      const req = new EventEmitter();
      req.end = () => {
        const incoming = Readable.from([]);
        incoming.statusCode = 302;
        incoming.headers = { location: "http://169.254.169.254/latest/meta-data/" };
        queueMicrotask(() => callback(incoming));
      };
      return req;
    },
  });
  await assert.rejects(core.verifyPayGateCheckoutDeployment({
    apiDomain: SAMPLE_API_DOMAIN,
    checkoutDomain: SAMPLE_CHECKOUT_DOMAIN,
    fetchImpl: redirectFetch,
  }), /HTTP 302/);
  assert.equal(redirectRequests, 1);
  assert.equal(redirectLookups, 1);
});

test("Administration : Worker accessible dans les deux modes et aucun libellé de Checkout actif", () => {
  const source = fs.readFileSync(
    path.resolve(repoRoot, "src/app/admin/(panel)/settings/settings-form.tsx"),
    "utf8",
  );
  assert.doesNotMatch(source, /Checkout actif/);
  assert.doesNotMatch(source, /cloakMode === "custom_domain" \? \(/);
  assert.match(source, /modes self et custom_domain/);
  assert.match(source, /getPayGateCheckoutDisplayState/);
  assert.match(source, /verifyPayGateCheckoutAction/);
  assert.match(source, /upstreamCheckoutDomain/);
  assert.match(source, /publicApiDomain/);
  assert.ok(source.includes("/pay/card/[ref]"));
});
