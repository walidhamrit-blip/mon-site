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
    apiDomain: "api-nokhba.paygate.to",
    checkoutDomain: "pay.nokhba.net.ly",
  });
  assert.equal(active.enabled, true);
  assert.equal(active.usdcPolygonWallet, SAMPLE_MERCHANT_WALLET);
  assert.equal(core.payGateReady(active), true);

  const pub = core.publicPayGateOption(active);
  assert.deepEqual(pub, {
    enabled: true,
    minOrderUsd: 15,
    feePercent: 5,
  });
  assert.equal("usdcPolygonWallet" in pub, false);

  // Sans domaines dédiés ou avec les anciens domaines partagés, payGateReady est faux
  const missingDomains = core.normalizePayGateConfig({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
  });
  assert.equal(missingDomains.apiDomain, "");
  assert.equal(missingDomains.checkoutDomain, "");
  assert.equal(core.payGateReady(missingDomains), false);
  assert.equal(core.publicPayGateOption(missingDomains), null);

  const legacyDomains = core.normalizePayGateConfig({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    apiDomain: "api.paygate.to",
    checkoutDomain: "checkout.paygate.sbs",
  });
  assert.equal(core.payGateReady(legacyDomains), false);
  assert.equal(core.publicPayGateOption(legacyDomains), null);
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
    checkoutDomain: "pay.nokhba.net.ly",
    provider: "wert",
  });
  assert.ok(singleProviderUrl.startsWith("https://pay.nokhba.net.ly/process-payment.php?"));
  assert.ok(singleProviderUrl.includes("provider=wert"));

  // Sans checkoutDomain ou avec checkout.paygate.sbs / api.paygate.to -> refus strict
  assert.throws(() =>
    core.buildPayGateCheckoutUrl({
      addressIn: preEncodedAddress,
      amountUsd: 15,
      customerEmail: "buyer@example.com",
      provider: "wert",
    }),
  );
  assert.throws(() =>
    core.buildPayGateCheckoutUrl({
      addressIn: preEncodedAddress,
      amountUsd: 15,
      customerEmail: "buyer@example.com",
      checkoutDomain: "checkout.paygate.sbs",
      provider: "wert",
    }),
  );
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

  const missingDomainsOnEnable = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    minOrderUsd: 15,
    feePercent: 5,
    minReceivedRatio: 0.8,
  });
  assert.equal(missingDomainsOnEnable.success, false);

  const legacyDomainsOnEnable = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    apiDomain: "api.paygate.to",
    checkoutDomain: "checkout.paygate.sbs",
  });
  assert.equal(legacyDomainsOnEnable.success, false);

  const valid = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    minOrderUsd: 15,
    feePercent: 5,
    minReceivedRatio: 0.8,
    apiDomain: "api-nokhba.paygate.to",
    checkoutDomain: "pay.nokhba.net.ly",
  });
  assert.equal(valid.success, true);

  // custom_domain refuse les domaines partagés *.paygate.* (qui déclenchent les antivirus)
  const badCustomDomain = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    cloakMode: "custom_domain",
    apiDomain: "api-nokhba.paygate.to",
    checkoutDomain: "checkout.paygate.to",
  });
  assert.equal(badCustomDomain.success, false);

  const goodCustomDomain = validation.payGateConfigSchema.safeParse({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    cloakMode: "custom_domain",
    apiDomain: "api-nokhba.paygate.to",
    checkoutDomain: "pay.nokhba.net.ly",
  });
  assert.equal(goodCustomDomain.success, true);
});

test("Anti-blocage antivirus : séparation de domaine des jetons, URL first-party sans paygate.*, et extraction de redirection", () => {
  assert.equal(core.isPayGateSharedDomain("checkout.paygate.to"), true);
  assert.equal(core.isPayGateSharedDomain("https://checkout.paygate.sbs/pay.php"), true);
  assert.equal(core.isPayGateSharedDomain("pay.nokhba.net.ly"), false);
  assert.equal(core.isPayGateSharedDomain("widget.wert.io"), false);

  // Si custom_domain est choisi mais sans vrai sous-domaine, repli automatique sur "self"
  assert.equal(
    core.resolveEffectiveCloakMode({
      cloakMode: "custom_domain",
      checkoutDomain: "checkout.paygate.sbs",
    }),
    "self",
  );
  assert.equal(
    core.resolveEffectiveCloakMode({
      cloakMode: "custom_domain",
      checkoutDomain: "pay.nokhba.net.ly",
    }),
    "custom_domain",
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
    }),
    {
      kind: "paygate_hop",
      url: "https://checkout.paygate.to/step2.php?id=123",
    },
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
    customCheckoutDomain: "pay.nokhba.net.ly",
    fallbackUrl: "https://nokhba.net.ly",
  });
  assert.match(workerCode, /"pay\.nokhba\.net\.ly"/);
  assert.match(workerCode, /PGTO-IPCountry/);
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

test("Domaines API & Checkout PayGate : validation stricte et routage séparé (/control/* vs process-payment.php)", () => {
  // 1. Aucun domaine partagé par défaut
  assert.equal(core.DEFAULT_PAYGATE_API_DOMAIN, "");
  assert.equal(core.DEFAULT_PAYGATE_CHECKOUT_DOMAIN, "");
  assert.equal(core.DEFAULT_PAYGATE_CONFIG.apiDomain, "");
  assert.equal(core.DEFAULT_PAYGATE_CONFIG.checkoutDomain, "");

  // 2. Validation API Domain : refuse api.paygate.to / checkout.paygate.sbs / vide ; accepte endpoint dédié ou domaine perso
  assert.equal(core.isValidPayGateApiDomain(""), false);
  assert.equal(core.isValidPayGateApiDomain("api.paygate.to"), false);
  assert.equal(core.isValidPayGateApiDomain("api.paygate.sbs"), false);
  assert.equal(core.isValidPayGateApiDomain("checkout.paygate.sbs"), false);
  assert.equal(core.isValidPayGateApiDomain("api-nokhba123.paygate.to"), true);
  assert.equal(core.isValidPayGateApiDomain("api.nokhba.net.ly"), true);

  // 3. Validation Checkout Domain : refuse tout *.paygate.* (y compris checkout.paygate.sbs) et vide
  assert.equal(core.isValidPayGateCheckoutDomain(""), false);
  assert.equal(core.isValidPayGateCheckoutDomain("checkout.paygate.sbs"), false);
  assert.equal(core.isValidPayGateCheckoutDomain("checkout.paygate.to"), false);
  assert.equal(core.isValidPayGateCheckoutDomain("api-nokhba123.paygate.to"), false);
  assert.equal(core.isValidPayGateCheckoutDomain("pay.nokhba.net.ly"), true);

  // 4. Routage /control/* -> exclusivement via apiDomain
  const walletUrl = core.buildPayGateWalletUrl({
    apiDomain: "api-nokhba123.paygate.to",
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    callbackUrl: "https://nokhba.net.ly/api/payments/paygate/callback?order=DGC-1&token=abc",
  });
  assert.ok(walletUrl.startsWith("https://api-nokhba123.paygate.to/control/wallet.php?"));
  assert.ok(walletUrl.includes(`address=${encodeURIComponent(SAMPLE_MERCHANT_WALLET)}`));

  const providerStatusUrl = core.buildPayGateProviderStatusUrl("api-nokhba123.paygate.to");
  assert.equal(providerStatusUrl, "https://api-nokhba123.paygate.to/control/provider-status/");

  const paymentStatusUrl = core.buildPayGatePaymentStatusUrl("api-nokhba123.paygate.to", "tok%2B123");
  assert.equal(
    paymentStatusUrl,
    "https://api-nokhba123.paygate.to/control/payment-status.php?ipn_token=tok%2B123",
  );

  // Refus des anciens domaines sur /control/*
  assert.throws(() =>
    core.buildPayGateWalletUrl({
      apiDomain: "api.paygate.to",
      usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
      callbackUrl: "https://nokhba.net.ly/api/payments/paygate/callback",
    }),
  );
  assert.throws(() => core.buildPayGateProviderStatusUrl("api.paygate.to"));
  assert.throws(() => core.buildPayGatePaymentStatusUrl("api.paygate.to", "tok"));

  // 5. Routage process-payment.php -> exclusivement via checkoutDomain (jamais apiDomain)
  const paygateLibSrc = fs.readFileSync(
    path.resolve(repoRoot, "src/lib/paygate.ts"),
    "utf8",
  );
  assert.match(paygateLibSrc, /checkoutHost:\s*config\.checkoutDomain/);
  assert.doesNotMatch(paygateLibSrc, /upstreamHost:\s*config\.apiDomain/);
  assert.doesNotMatch(paygateLibSrc, /DEFAULT_PAYGATE_API_DOMAIN/);
});

test("Modes self & custom_domain, workers.dev, et tolérance Zod/chargement sur anciennes configs désactivées", () => {
  // 1. Cloudflare workers.dev est accepté comme checkoutDomain dans les deux modes
  assert.equal(core.isValidPayGateCheckoutDomain("mon-paygate.moncompte.workers.dev"), true);

  for (const mode of ["self", "custom_domain"]) {
    const ok = validation.payGateConfigSchema.safeParse({
      enabled: true,
      usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
      cloakMode: mode,
      apiDomain: "api-nokhba123.paygate.to",
      checkoutDomain: "mon-paygate.moncompte.workers.dev",
    });
    assert.equal(ok.success, true, `mode ${mode} avec workers.dev doit passer`);

    const missingCheckout = validation.payGateConfigSchema.safeParse({
      enabled: true,
      usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
      cloakMode: mode,
      apiDomain: "api-nokhba123.paygate.to",
      checkoutDomain: "",
    });
    assert.equal(missingCheckout.success, false, `mode ${mode} sans checkoutDomain doit échouer`);
  }

  // 2. Quand PayGate est désactivé (enabled: false), on peut sauvegarder/corriger/vider
  //    d'anciennes valeurs obsolètes sans bloquer la sauvegarde admin
  const disabledWithLegacy = validation.payGateConfigSchema.safeParse({
    enabled: false,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    cloakMode: "self",
    apiDomain: "api.paygate.to",
    checkoutDomain: "checkout.paygate.sbs",
  });
  assert.equal(disabledWithLegacy.success, true);

  const disabledCleared = validation.payGateConfigSchema.safeParse({
    enabled: false,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    cloakMode: "self",
    apiDomain: "",
    checkoutDomain: "",
  });
  assert.equal(disabledCleared.success, true);

  // 3. Chargement d'une ancienne config DB : normalizePayGateConfig charge proprement,
  //    mais payGateReady et publicPayGateOption bloquent toute session tant que les domaines sont obsolètes
  const loadedLegacy = core.normalizePayGateConfig({
    enabled: true,
    usdcPolygonWallet: SAMPLE_MERCHANT_WALLET,
    apiDomain: "api.paygate.to",
    checkoutDomain: "checkout.paygate.sbs",
  });
  assert.equal(loadedLegacy.apiDomain, "api.paygate.to");
  assert.equal(loadedLegacy.checkoutDomain, "checkout.paygate.sbs");
  assert.equal(core.payGateReady(loadedLegacy), false);
  assert.equal(core.publicPayGateOption(loadedLegacy), null);

  // 4. Formulaire admin : checkoutDomain visible dans les deux modes (hors condition custom_domain)
  //    et sans mention contradictoire "sans configuration DNS" pour le mode self
  const settingsSrc = fs.readFileSync(
    path.resolve(repoRoot, "src/app/admin/(panel)/settings/settings-form.tsx"),
    "utf8",
  );
  assert.match(settingsSrc, /\*\.workers\.dev/);
  assert.doesNotMatch(settingsSrc, /Zéro config DNS/);
  assert.doesNotMatch(settingsSrc, /Actif immédiatement sans configuration DNS/);
  const checkoutInputIdx = settingsSrc.indexOf("Domaine Checkout dédié");
  const customDomainBranchIdx = settingsSrc.indexOf('form.paygate?.cloakMode === "custom_domain" ? (');
  assert.ok(checkoutInputIdx > 0 && customDomainBranchIdx > checkoutInputIdx);
});
