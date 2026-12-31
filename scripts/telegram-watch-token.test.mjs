import { test } from "node:test";
import assert from "node:assert/strict";
import {
  orderRefFromStartPayload,
  orderStartPayload,
  telegramOrderUrl,
  telegramWatchTokenFromStartPayload,
} from "../src/lib/telegram-core.ts";
import {
  signTelegramWatchToken,
  telegramWatchSecret,
  verifyTelegramWatchToken,
} from "../src/lib/telegram-watch-token.ts";

const REF = "DGC-0123456789ABCDEF01234567";
const SECRET = "secret-de-test-jeton-telegram";

test("sans secret configuré, aucun jeton n'est signé et rien n'est vérifié", () => {
  const saved = {
    watch: process.env.TELEGRAM_WATCH_SECRET,
    session: process.env.SESSION_SECRET,
    admin: process.env.ADMIN_PASSWORD,
  };
  delete process.env.TELEGRAM_WATCH_SECRET;
  delete process.env.SESSION_SECRET;
  delete process.env.ADMIN_PASSWORD;
  try {
    assert.equal(telegramWatchSecret(), null);
    assert.equal(signTelegramWatchToken(REF), null);
    assert.equal(verifyTelegramWatchToken(REF, "a".repeat(20)), false);
  } finally {
    if (saved.watch !== undefined) process.env.TELEGRAM_WATCH_SECRET = saved.watch;
    if (saved.session !== undefined) process.env.SESSION_SECRET = saved.session;
    if (saved.admin !== undefined) process.env.ADMIN_PASSWORD = saved.admin;
  }
});

test("le jeton est un HMAC hexadécimal court et vérifié à temps constant", () => {
  process.env.TELEGRAM_WATCH_SECRET = SECRET;
  const token = signTelegramWatchToken(REF);
  assert.ok(token, "un jeton doit être produit");
  assert.match(token, /^[a-f0-9]{20}$/);
  // La casse de la référence ne doit pas changer le jeton.
  assert.equal(signTelegramWatchToken(REF.toLowerCase()), token);
  assert.equal(verifyTelegramWatchToken(REF, token), true);
  assert.equal(verifyTelegramWatchToken(REF.toLowerCase(), token.toUpperCase()), true);
  // Un jeton forgé, tronqué ou une autre référence sont refusés.
  assert.equal(verifyTelegramWatchToken(REF, "0".repeat(20)), false);
  assert.equal(verifyTelegramWatchToken(REF, token.slice(0, 19)), false);
  assert.equal(verifyTelegramWatchToken(REF, `${token}00`), false);
  assert.equal(
    verifyTelegramWatchToken("DGC-FFFFFFFFFFFFFFFFFFFFFFFFFF", token),
    false,
  );
  assert.equal(verifyTelegramWatchToken(REF, null), false);
});

test("le payload /start transporte référence ET jeton, sans casser la référence", () => {
  const token = "a1b2c3d4e5f60718293a";
  const payload = orderStartPayload(REF, token);
  assert.ok(payload.length <= 64, `payload trop long : ${payload.length}`);
  assert.ok(payload.endsWith(`-${token}`));
  assert.equal(orderRefFromStartPayload(payload), REF);
  assert.equal(telegramWatchTokenFromStartPayload(payload), token);
  // Saisie manuelle sans jeton : l'extraction renvoie null (abonnement refusé).
  const manual = orderStartPayload(REF);
  assert.equal(telegramWatchTokenFromStartPayload(manual), null);
  assert.equal(orderRefFromStartPayload(manual), REF);
  // Un jeton malformé est ignoré.
  assert.equal(telegramWatchTokenFromStartPayload(`${manual}-xyz`), null);
});

test("un jeton invalide n'est jamais inséré dans le lien", () => {
  const payload = orderStartPayload(REF, "PAS-UN-JETON");
  assert.equal(payload, orderStartPayload(REF));
  assert.equal(telegramWatchTokenFromStartPayload(payload), null);
});

test("sans secret, le lien ne porte aucun jeton : seul le chat propriétaire peut s'abonner", () => {
  const saved = {
    watch: process.env.TELEGRAM_WATCH_SECRET,
    session: process.env.SESSION_SECRET,
    admin: process.env.ADMIN_PASSWORD,
  };
  delete process.env.TELEGRAM_WATCH_SECRET;
  delete process.env.SESSION_SECRET;
  delete process.env.ADMIN_PASSWORD;
  try {
    assert.equal(signTelegramWatchToken(REF), null);
    // Le lien peut encore être produit (référence seule), mais il ne transporte
    // aucune preuve : le bot ne devra l'accepter que pour le chat propriétaire.
    const url = telegramOrderUrl("NokhbaBot", REF, signTelegramWatchToken(REF));
    assert.ok(url.length > 0);
    const start = new URL(url).searchParams.get("start");
    assert.equal(orderRefFromStartPayload(start), REF);
    assert.equal(telegramWatchTokenFromStartPayload(start), null);
  } finally {
    if (saved.watch !== undefined) process.env.TELEGRAM_WATCH_SECRET = saved.watch;
    if (saved.session !== undefined) process.env.SESSION_SECRET = saved.session;
    if (saved.admin !== undefined) process.env.ADMIN_PASSWORD = saved.admin;
  }
});
