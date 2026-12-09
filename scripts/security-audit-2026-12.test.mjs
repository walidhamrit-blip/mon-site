import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, "utf8");
const code = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/* ------------------- Abonnement Telegram aux codes ----------------------- */

test("l'abonnement Telegram exige un jeton signé ou le chat propriétaire", () => {
  const source = code(read("/src/lib/telegram-delivery.ts"));
  assert.match(source, /verifyTelegramWatchToken\(/);
  assert.match(source, /"unauthorized"/);
  // Seuls les abonnements autorisés reçoivent un code : les lignes créées
  // avant le contrôle de preuve restent silencieuses.
  assert.match(source, /verified: true/);
  assert.match(source, /eq\(telegramOrderWatches\.verified, true\)/);
  // Le refus doit précéder l'insertion dans telegram_order_watches.
  const refusal = source.indexOf('"unauthorized"');
  const insert = source.indexOf(".insert(telegramOrderWatches)");
  assert.ok(refusal > 0 && refusal < insert, "le refus doit précéder l'insertion");
  // Le chat propriétaire (commande créée depuis la boutique Telegram) reste
  // autorisé sans jeton : c'est le même compte.
  assert.match(source, /telegramChatId/);
});

test("le webhook transmet le jeton du payload /start et refuse la saisie manuelle nue", () => {
  const source = code(read("/src/app/api/telegram/webhook/route.ts"));
  assert.match(source, /telegramWatchTokenFromStartPayload\(args\)/);
  assert.match(source, /watchFromMessage\(chatId, args, language, ctx, null\)/);
  assert.match(source, /copy\.watchUnauthorized/);
});

test("les liens Telegram générés par le serveur sont signés", () => {
  for (const path of ["/src/lib/digital-orders.ts", "/src/lib/fazercards-orders.ts"]) {
    const source = code(read(path));
    const calls = source.match(/telegramOrderUrlFromEnv\([^)]*\)/g) ?? [];
    assert.ok(calls.length > 0, `${path} doit générer des liens Telegram`);
    for (const call of calls) {
      assert.match(call, /signTelegramWatchToken\(/, `lien non signé : ${call}`);
    }
  }
});

/* ----------------------- Jaquettes générées ----------------------------- */

test("les jaquettes ne peuvent pas être empoisonnées par la query string", () => {
  const source = code(read("/src/app/api/covers/[slug]/route.ts"));
  // Les paramètres affichés viennent de la fiche du catalogue.
  assert.match(source, /getDigitalProductBySlug\(slug\)/);
  assert.match(source, /product\?\.titleEn/);
  // Aucune écriture en cache pour une fiche inconnue.
  assert.match(source, /if \(!product\) return serveCover/);
  // Le cache n'est écrit qu'après ce contrôle.
  assert.ok(
    source.indexOf("if (!product) return serveCover") < source.indexOf(".insert(mediaAssets)"),
    "le refus de cache doit précéder l'insertion",
  );
  assert.match(source, /checkRateLimit\(COVER_LIMIT/);
});

/* --------------------------- Routes cron -------------------------------- */

test("toutes les routes cron comparent le secret à temps constant", () => {
  const routes = [
    "/src/app/api/cron/digital-orders/route.ts",
    "/src/app/api/cron/fazercards-balance/route.ts",
    "/src/app/api/cron/fazercards-catalog/route.ts",
    "/src/app/api/cron/g2g-delivery/route.ts",
    "/src/app/api/cron/g2g-stock-price/route.ts",
    "/src/app/api/cron/subscriptions/route.ts",
  ];
  for (const path of routes) {
    const source = code(read(path));
    assert.match(source, /hasCronSecret\(req\)/, `${path} doit utiliser hasCronSecret`);
    assert.doesNotMatch(
      source,
      /get\("authorization"\)\s*!==/,
      `${path} doit éviter une comparaison non constante`,
    );
  }
});

test("le secret cron n'est jamais accepté dans l'URL", () => {
  const source = code(read("/src/lib/server-secret.ts"));
  const cron = source.slice(source.indexOf("export function hasCronSecret"));
  assert.doesNotMatch(cron, /searchParams/);
});
