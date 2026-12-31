// Double authentification de l'admin (TOTP, RFC 6238) — logique pure, testable
// par `node --test`. Compatible Google Authenticator, Microsoft Authenticator,
// Aegis… : SHA-1, 6 chiffres, période de 30 secondes.
//
// Activation : variable `ADMIN_TOTP_SECRET` (base32). Absente → désactivée.
// Présente mais illisible → la connexion est refusée (jamais contournée).

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD_MS = 30_000;

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >>> bits) & 31];
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Retourne `null` si la clé est invalide ou trop courte (< 80 bits). */
export function base32Decode(input: string): Buffer | null {
  const clean = input.replace(/[\s-]/g, "").replace(/=+$/, "").toUpperCase();
  if (clean.length < 16) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) return null;
    value = ((value << 5) | index) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

/** Code HOTP à 6 chiffres (RFC 4226). */
export function hotp(key: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", key).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1_000_000).padStart(6, "0");
}

export function totpStatus(): "disabled" | "enabled" | "misconfigured" {
  const secret = process.env.ADMIN_TOTP_SECRET?.trim();
  if (!secret) return "disabled";
  return base32Decode(secret) ? "enabled" : "misconfigured";
}

// Un code accepté ne resservira pas. En mémoire : suffisant pour une seule
// instance (cf. `numReplicas = 1` dans railway.toml).
let lastUsedStep = 0;

/**
 * Vérifie puis consomme un code. Tolère ±30 s de décalage d'horloge.
 * `false` si la 2FA n'est pas correctement configurée.
 */
export function consumeTotp(code: string, now = Date.now()): boolean {
  const key = base32Decode(process.env.ADMIN_TOTP_SECRET?.trim() ?? "");
  const input = code.replace(/\s/g, "");
  if (!key || !/^\d{6}$/.test(input)) return false;
  const current = Math.floor(now / PERIOD_MS);
  for (const step of [current - 1, current, current + 1]) {
    if (step > lastUsedStep && timingSafeEqual(Buffer.from(hotp(key, step)), Buffer.from(input))) {
      lastUsedStep = step;
      return true;
    }
  }
  return false;
}

/** Nouvelle clé aléatoire (160 bits) et son lien d'enrôlement. */
export function createTotpEnrolment(): { secret: string; uri: string } {
  const secret = base32Encode(randomBytes(20));
  return { secret, uri: `otpauth://totp/Nokhba%20Admin?secret=${secret}&issuer=Nokhba` };
}
