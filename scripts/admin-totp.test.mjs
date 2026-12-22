// Double authentification admin. Exécution : npm run test:security
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { base32Encode, base32Decode, hotp, totpStatus, consumeTotp, createTotpEnrolment } =
  await import("../src/lib/totp.ts");

// Clé de test publique de la RFC 6238.
const KEY = Buffer.from("12345678901234567890");
const SECRET = base32Encode(KEY);

test("codes conformes aux vecteurs RFC 6238 (SHA-1, 6 chiffres)", () => {
  for (const [seconds, code] of [[59, "287082"], [1111111109, "081804"], [2000000000, "279037"]]) {
    assert.equal(hotp(KEY, Math.floor(seconds / 30)), code);
  }
  assert.deepEqual(base32Decode(SECRET), KEY);
});

test("sans variable la 2FA est désactivée ; clé invalide = refus", () => {
  delete process.env.ADMIN_TOTP_SECRET;
  assert.equal(totpStatus(), "disabled");
  assert.equal(consumeTotp("287082", 59_000), false);
  for (const bad of ["court", "0000000000000000"]) {
    process.env.ADMIN_TOTP_SECRET = bad;
    assert.equal(totpStatus(), "misconfigured");
    assert.equal(consumeTotp("123456"), false);
  }
});

test("un code est accepté une seule fois, avec ±30 s de tolérance", () => {
  process.env.ADMIN_TOTP_SECRET = SECRET;
  assert.equal(totpStatus(), "enabled");
  const now = 2_000_000_000_000;
  const step = Math.floor(now / 30_000);
  assert.equal(consumeTotp(hotp(KEY, step - 2), now), false);
  assert.equal(consumeTotp(hotp(KEY, step + 2), now), false);
  assert.equal(consumeTotp("abcdef", now), false);
  assert.equal(consumeTotp(hotp(KEY, step - 1), now), true);
  assert.equal(consumeTotp(hotp(KEY, step - 1), now), false);
  assert.equal(consumeTotp(hotp(KEY, step), now), true);
});

test("la clé proposée est utilisable et la connexion exige le code avant la session", () => {
  const { secret, uri } = createTotpEnrolment();
  assert.equal(base32Decode(secret).length, 20);
  assert.ok(uri.startsWith("otpauth://totp/") && uri.includes(`secret=${secret}`));
  const actions = readFileSync("src/app/admin/actions.ts", "utf8");
  const login = actions.slice(actions.indexOf("export async function login("), actions.indexOf("createSessionToken()"));
  assert.match(login, /consumeTotp\(/);
});
