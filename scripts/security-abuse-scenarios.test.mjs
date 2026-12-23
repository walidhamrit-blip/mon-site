/**
 * Scénarios d'abus demandés dans la mission d'audit — exécutés sur des
 * fonctions PURES ou par inspection du code, sans base ni réseau.
 *
 * Chaque test porte un numéro de scénario (1 à 12) afin que le rapport
 * d'audit puisse y faire référence. Les scénarios qui exigent une base de
 * données (file de livraison, journal d'idempotence) sont couverts par les
 * assertions de code ci-dessous et par les tests existants de la file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

// Les noyaux utilitaires utilisent l'alias `@/` : on les compile comme les
// autres tests du dépôt (esbuild + alias), sans base ni réseau.
const root = fileURLToPath(new URL("..", import.meta.url));

function bundle(entry) {
  const built = buildSync({
    entryPoints: [`${root}/${entry}`],
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    alias: { "@": `${root}/src` },
    logLevel: "silent",
  });
  const code = built.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

const { quoteDigitalOrder } = await bundle("src/lib/digital-order-core.ts");
const { trackingAccess, verifyTrackingToken } = await bundle("src/lib/order-tracking.ts");
const { nextOrderStatus, validatePaidAmount, verifyIpnSignature } = await bundle(
  "src/lib/nowpayments.ts",
);
const { verifyG2gWebhookSignature } = await bundle("src/lib/g2g-core.ts");
const { checkRateLimit, clientIpKeyFromHeaders } = await bundle("src/lib/rate-limit.ts");
const {
  parsePayGateCallbackQuery,
  validatePayGateSettlement,
  verifyPayGateCallbackSignature,
} = await bundle("src/lib/paygate-core.ts");

const read = (path) => readFileSync(`${root}${path}`, "utf8");
const code = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const PRODUCT = {
  id: "p1",
  slug: "test-product",
  kind: "gift_card",
  status: "available",
  platform: "Test",
  titleAr: "منتج",
  titleEn: "Product",
  color: "#123456",
  denominations: [
    { id: "10", label: "10 $", faceValue: "10", priceUsd: "9.5", available: true, minQuantity: 1 },
  ],
};

/* 1 — prix modifié par le client ----------------------------------------- */

test("scénario 1 : le prix vient du catalogue, jamais de la requête", () => {
  const quote = quoteDigitalOrder(PRODUCT, "10", 2);
  assert.equal(quote.ok, true);
  assert.equal(quote.quote.totalUsd, 19);
  // La fonction ne prend AUCUN montant en entrée : un champ `price` envoyé
  // par le client n'a aucun chemin pour arriver jusqu'ici.
  assert.equal(quote.quote.unitPriceUsd, 9.5);
  assert.equal("price" in quote, false);
});

/* 2 — consultation de la commande d'un autre client --------------------- */

test("scénario 2 : sans le jeton de suivi, la commande est introuvable", () => {
  const hash = "a".repeat(64);
  assert.equal(trackingAccess(hash, null), "denied");
  assert.equal(trackingAccess(hash, "jeton-invalide"), "denied");
  assert.equal(trackingAccess(hash, "a".repeat(63)), "denied");
  assert.equal(verifyTrackingToken("x", hash), false);
  // Seul le porteur du jeton dont le SHA-256 est stocké obtient l'accès.
  assert.equal(trackingAccess("", null), "legacy"); // commandes antérieures
});

/* 3 — valider une commande sans paiement -------------------------------- */

test("scénario 3 : un statut fini ne suffit pas, le montant doit correspondre", () => {
  const order = { amountUsd: "50.00", currency: "usd" };
  assert.equal(nextOrderStatus("pending", "finished"), "paid");
  // Sous-paiement : refusé.
  assert.equal(validatePaidAmount(order, { price_amount: 1, price_currency: "usd" }).ok, false);
  // Devise différente : refusée.
  assert.equal(validatePaidAmount(order, { price_amount: 50, price_currency: "eur" }).ok, false);
  // Montant et devise exacts : acceptés.
  assert.equal(validatePaidAmount(order, { price_amount: 50, price_currency: "usd" }).ok, true);
});

/* 7 — référence modifiée ------------------------------------------------- */

test("scénario 7 : une référence modifiée ne donne aucun accès", () => {
  const hash = "b".repeat(64);
  // Le hash correspond au jeton légitime ; une autre référence n'a pas ce hash.
  assert.equal(trackingAccess(hash, "un-jeton-au-hasard"), "denied");
  // La page de suivi exige référence + jeton : changer la référence sans le
  // jeton de la nouvelle référence reste « introuvable » (404, jamais 403).
  assert.equal(trackingAccess(hash, null), "denied");
});

/* 8 — quantités et valeurs anormales ------------------------------------ */

test("scénario 8 : quantités et valeurs anormales refusées", () => {
  for (const quantity of [0, -1, 1.5, 11, 100, "abc", NaN]) {
    const quote = quoteDigitalOrder(PRODUCT, "10", quantity);
    assert.equal(quote.ok, false, `quantité ${String(quantity)} doit être refusée`);
    assert.equal(quote.error, "invalid_quantity");
  }
  // Dénomination inconnue ou indisponible : refusée.
  assert.equal(quoteDigitalOrder(PRODUCT, "999", 1).ok, false);
  assert.equal(
    quoteDigitalOrder(
      { ...PRODUCT, denominations: [{ ...PRODUCT.denominations[0], available: false }] },
      "10",
      1,
    ).ok,
    false,
  );
});

/* 9 — webhook falsifié --------------------------------------------------- */

test("scénario 9 : un webhook falsifié ne peut pas déclencher de livraison", () => {
  process.env.NOWPAYMENTS_IPN_SECRET = "ipn-secret-de-test";
  const body = JSON.stringify({ payment_id: "1", payment_status: "finished" });
  assert.equal(verifyIpnSignature(body, "signature-faussse"), false);
  assert.equal(verifyIpnSignature(body, null), false);
  assert.equal(verifyIpnSignature("", "peu-importe"), false);

  const g2g = verifyG2gWebhookSignature({
    secretToken: "g2g-secret",
    webhookUrl: "https://example.test/api/webhooks/g2g",
    userId: "user",
    apiKey: "key",
    timestamp: String(Date.now()),
    signature: "0".repeat(64),
  });
  assert.equal(g2g, false);

  const parsed = parsePayGateCallbackQuery("order=DGC-1&token=x&value_coin=10&coin=usdt");
  const paygate = verifyPayGateCallbackSignature({
    registeredCallbackUrl: "https://example.test/api/payments/paygate/callback",
    rawQuery: "order=DGC-1&token=x",
    signature: null,
    keyId: null,
  });
  assert.equal(paygate.valid, false);

  // Un callback PayGate sans txid ou avec une mauvaise adresse est rejeté.
  assert.equal(
    validatePayGateSettlement({
      callback: { ...parsed, txidIn: "" },
      expectedPolygonAddressIn: "0xabc",
      expectedMerchantWallet: "0xdef",
      minAcceptableUsd: 10,
    }).status,
    "rejected",
  );
  assert.equal(
    validatePayGateSettlement({
      callback: { ...parsed, addressIn: "0xautre" },
      expectedPolygonAddressIn: "0xabc",
      expectedMerchantWallet: "0xdef",
      minAcceptableUsd: 10,
    }).status,
    "rejected",
  );
});

/* 4, 5, 10 — rejeu, double livraison, concurrence ----------------------- */

test("scénarios 4, 5, 10 : idempotence et revendications atomiques dans le code", () => {
  const queue = code(read("/src/lib/delivery-queue.ts"));
  // Clé unique + ON CONFLICT DO NOTHING : un seul job par commande.
  assert.match(queue, /idempotencyKey: key/);
  assert.match(queue, /onConflictDoNothing\(\{ target: deliveryJobs\.idempotencyKey \}\)/);
  // Réclamation par UPDATE conditionnel : deux workers ne prennent pas le même job.
  assert.match(queue, /status: "processing"/);
  assert.match(queue, /claimToken: token/);

  const ipn = code(read("/src/app/api/payments/ipn/route.ts"));
  assert.match(ipn, /reserveWebhookEvent/);
  assert.match(ipn, /if \(!reservation\.fresh\)/);

  const paygate = code(read("/src/app/api/payments/paygate/callback/route.ts"));
  assert.match(paygate, /reserveWebhookEvent/);
  assert.match(paygate, /eq\(orders\.status, order\.status\)/);

  const g2g = code(read("/src/app/api/webhooks/g2g/route.ts"));
  assert.match(g2g, /onConflictDoNothing\(\{ target: webhookEvents\.eventKey \}\)/);
  assert.match(g2g, /if \(!fresh\)/);
});

/* 6 — route administrative ---------------------------------------------- */

test("scénario 6 : toutes les routes API administratives sont protégées", () => {
  const routes = [
    "/src/app/api/admin/ai/digital-seo/route.ts",
    "/src/app/api/admin/ai/seo/route.ts",
    "/src/app/api/admin/digital/recalc/route.ts",
    "/src/app/api/admin/digital/sync/route.ts",
    "/src/app/api/admin/fazercards/giftcards/route.ts",
    "/src/app/api/admin/g2g/deliveries/route.ts",
    "/src/app/api/admin/g2g/offer-inspection/route.ts",
    "/src/app/api/admin/g2g/offer-qty/route.ts",
    "/src/app/api/admin/g2g/route.ts",
    "/src/app/api/admin/g2g/webhook-test/route.ts",
    "/src/app/api/admin/media/route.ts",
    "/src/app/api/admin/payment-blocks/route.ts",
    "/src/app/api/admin/reloadly/products/route.ts",
    "/src/app/api/admin/seo-audit/route.ts",
    "/src/app/api/admin/subscriptions/sync/route.ts",
    "/src/app/api/admin/tracking-link/route.ts",
  ];
  for (const path of routes) {
    const source = code(read(path));
    assert.match(
      source,
      /requireAdmin\(|isAdminAuthenticated\(/,
      `${path} doit être protégé`,
    );
  }
});

/* 11 — en-tête d'hébergeur inventé par le client --------------------------- */

test("scénario 11 : un en-tête Vercel inventé ne remet pas la limite de débit à zéro", () => {
  // Le site tourne sur Railway : aucun proxy n'écrase `x-vercel-forwarded-for`,
  // sa valeur vient donc toujours du client.
  const limit = { prefix: "abus-en-tete", windowMs: 60_000, max: 3 };
  const attempts = Array.from({ length: 6 }, (_, i) =>
    checkRateLimit(
      limit,
      new Request("https://nokhba.net.ly/", {
        headers: {
          "x-forwarded-for": "198.51.100.7",
          "x-vercel-forwarded-for": `203.0.113.${i + 1}`,
        },
      }),
    ).allow,
  );
  assert.deepEqual(attempts, [true, true, true, false, false, false]);

  // Même garantie pour les blocages durables (connexion admin, paiements).
  assert.equal(
    clientIpKeyFromHeaders(
      new Headers({ "x-forwarded-for": "198.51.100.7", "x-vercel-forwarded-for": "203.0.113.9" }),
    ),
    "198.51.100.7",
  );
});

/* 12 — adresse IP falsifiée à travers le proxy public de Railway ------------ */

/**
 * Trajet réel : client → proxy public Railway → serveur Next (HTTP).
 *
 * Certain (doc Railway + réponses de leur équipe) : `X-Real-IP` est REMPLACÉ
 * par l'adresse de la connexion ; `CF-Connecting-IP` est transmis TEL QUEL.
 * Incertain : Railway dit remplacer aussi `X-Forwarded-For`, mais une mesure
 * publique du 27/11/2026 l'a vu passer inchangé. La limite doit donc tenir dans
 * les trois cas ci-dessous.
 */
const XFF_BEHAVIOURS = {
  "remplacé": (_sent, client) => client,
  "complété": (sent, client) => (sent ? `${sent}, ${client}` : client),
  "transmis tel quel": (sent, client) => sent ?? client,
};

const listen = (server) =>
  new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));

/** Serveur d'origine : complète `x-forwarded-for` comme Next, puis applique le vrai limiteur. */
function startOrigin(limit) {
  return createServer((req, res) => {
    req.headers["x-forwarded-for"] ??= req.socket.remoteAddress;
    const headers = new Headers(Object.entries(req.headers).map(([k, v]) => [k, String(v)]));
    const { allow } = checkRateLimit(limit, new Request("http://origin/", { headers }));
    res.writeHead(allow ? 200 : 429).end(String(clientIpKeyFromHeaders(headers)));
  });
}

/** Proxy Railway pour un client dont la connexion TCP vient de `clientIp`. */
function startRailwayEdge(originPort, clientIp, rewriteXff) {
  return createServer((req, res) => {
    const upstream = httpRequest(
      {
        host: "127.0.0.1",
        port: originPort,
        headers: {
          ...req.headers,
          "x-real-ip": clientIp,
          "x-forwarded-for": rewriteXff(req.headers["x-forwarded-for"], clientIp),
          "x-forwarded-proto": "https",
          "x-forwarded-host": req.headers.host,
        },
      },
      (answer) => answer.pipe(res.writeHead(answer.statusCode)),
    );
    upstream.end();
  });
}

const send = (port, headers) =>
  new Promise((resolve, reject) => {
    httpRequest({ host: "127.0.0.1", port, headers, agent: false }, async (res) => {
      let body = "";
      for await (const chunk of res) body += chunk;
      resolve({ status: res.statusCode, ip: body });
    }).on("error", reject).end();
  });

for (const [behaviour, rewriteXff] of Object.entries(XFF_BEHAVIOURS)) {
  test(`scénario 12 : IP falsifiée derrière Railway, X-Forwarded-For ${behaviour}`, async () => {
    const ATTACKER = "198.51.100.7";
    const VICTIM = "192.0.2.44";
    const origin = startOrigin({ prefix: `railway-${behaviour}`, windowMs: 60_000, max: 3 });
    const originPort = await listen(origin);
    const attackerEdge = startRailwayEdge(originPort, ATTACKER, rewriteXff);
    const victimEdge = startRailwayEdge(originPort, VICTIM, rewriteXff);
    try {
      const attackerPort = await listen(attackerEdge);
      const attempts = [];
      for (let i = 1; i <= 6; i++) {
        // Une identité différente à chaque requête, dont celle de la victime.
        const forged = i === 1 ? VICTIM : `203.0.113.${i}`;
        attempts.push(
          await send(attackerPort, {
            "x-forwarded-for": forged,
            "x-real-ip": forged,
            "cf-connecting-ip": forged,
            "true-client-ip": forged,
            "x-vercel-forwarded-for": forged,
            forwarded: `for=${forged}`,
          }),
        );
      }
      assert.deepEqual(attempts.map(({ status }) => status), [200, 200, 200, 429, 429, 429]);
      // Clé des blocages durables (connexion admin, paiements) : l'IP réelle.
      assert.deepEqual([...new Set(attempts.map(({ ip }) => ip))], [ATTACKER]);

      // L'attaquant n'a pas consommé le quota de la victime, ni celui des autres.
      const victimPort = await listen(victimEdge);
      const victim = [];
      for (let i = 0; i < 4; i++) victim.push((await send(victimPort, {})).status);
      assert.deepEqual(victim, [200, 200, 200, 429]);
    } finally {
      for (const server of [attackerEdge, victimEdge, origin]) server.close();
    }
  });
}

test("scénario 12 : X-Real-IP illisible ou double → jamais de repli sur une valeur du client", () => {
  for (const real of ["pas-une-ip", "", "203.0.113.1, 198.51.100.7"]) {
    const headers = new Headers({
      "x-real-ip": real,
      "x-forwarded-for": "203.0.113.9",
      "cf-connecting-ip": "203.0.113.10",
    });
    assert.equal(clientIpKeyFromHeaders(headers), null, JSON.stringify(real));
  }
  // Sans aucun proxy (développement) : adresse posée par Next, jamais Cloudflare.
  assert.equal(clientIpKeyFromHeaders(new Headers({ "x-forwarded-for": "127.0.0.1" })), "127.0.0.1");
  assert.equal(clientIpKeyFromHeaders(new Headers({ "cf-connecting-ip": "203.0.113.10" })), null);
});

test("scénario 12 : le proxy de secours (Caddy) écrase lui aussi X-Real-IP", () => {
  assert.match(read("/Caddyfile"), /reverse_proxy app:3000 \{\s*header_up X-Real-IP \{remote_host\}\s*\}/);
});
