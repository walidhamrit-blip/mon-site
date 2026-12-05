// Jeton de session administrateur — logique PURE.
//
// Extrait de `src/lib/auth.ts` : ce fichier n'importe RIEN de Next, il est
// donc exécutable par `node --test`. C'est la condition pour couvrir la
// fonction qui protège /admin : mêlée à `cookies()` / `redirect()`, elle
// était inimportable hors du runtime Next (`ERR_MODULE_NOT_FOUND:
// next/headers`), donc couverte par aucun test.
//
// `auth.ts` ré-exporte ces fonctions : aucun appelant ne change.

const SESSION_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours

/** Durée de vie d'une session admin (ms) — exportée pour la révocation. */
export const ADMIN_SESSION_MS = SESSION_MS;

/**
 * Secret de signature : `SESSION_SECRET` prime sur `ADMIN_PASSWORD`.
 *
 * Un secret HMAC dédié est nettement plus sûr que de réutiliser le mot de
 * passe admin. Si les deux manquent, la signature est impossible → toute
 * session devient invalide (comportement voulu).
 */
export function sessionSecret(): string | null {
  return process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || null;
}

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sign(payload: string): Promise<string> {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET ou ADMIN_PASSWORD manquant");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return b64url(new Uint8Array(sig));
}

/** Crée un jeton de session signé : `<version>.<expiration>.<HMAC-SHA256>`. */
export async function createSessionToken(): Promise<string> {
  const exp = String(Date.now() + SESSION_MS);
  const payload = `v1.${exp}`;
  return `${payload}.${await sign(payload)}`;
}

export async function verifySessionToken(token: string): Promise<boolean> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const [version, expStr, sig] = parts;
    if (version !== "v1") return false;
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || Date.now() > exp) return false;
    return timingSafeEqual(await sign(`v1.${expStr}`), sig);
  } catch {
    return false;
  }
}

/**
 * Instant d'ÉMISSION déduit du jeton : `issuedAt = exp - SESSION_MS`.
 * Le jeton `v1.<exp>.<sig>` ne transporte pas de date d'émission (format
 * conservé tel quel pour ne pas invalider les sessions existantes et ne pas
 * toucher à SESSION_SECRET) ; la révocation globale compare donc cet instant
 * déduit à `settings['admin:sessions_revoked_before_ms']`.
 */
export function sessionIssuedAt(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [version, expStr] = parts;
    if (version !== "v1") return null;
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp <= 0) return null;
    const issuedAt = exp - SESSION_MS;
    return issuedAt > 0 ? issuedAt : null;
  } catch {
    return null;
  }
}

/** Vérifie le mot de passe de connexion de façon constante en temps. */
export function checkPassword(input: string): "ok" | "invalid" | "unconfigured" {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return "unconfigured";
  return timingSafeEqual(password, input) ? "ok" : "invalid";
}
