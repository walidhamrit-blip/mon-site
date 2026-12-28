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

/** Horodatage d'émission déduit de l'expiration, sans changer le format v1. */
export function sessionTokenIssuedAt(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp)) return null;
  return exp - SESSION_MS;
}

/** Horodatage d'expiration porté par le jeton (`null` si le format est invalide). */
export function sessionTokenExpiresAt(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const exp = Number(parts[1]);
  return Number.isFinite(exp) ? exp : null;
}

/**
 * Empreinte SHA-256 hexadécimale d'un jeton de session.
 *
 * La révocation individuelle à la déconnexion stocke cette empreinte — jamais
 * le jeton lui-même — dans la table `settings` existante (clé primaire),
 * avec l'expiration du jeton comme borne de nettoyage.
 */
export async function sessionTokenFingerprint(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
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
 * Vérifie le mot de passe de connexion de façon constante en temps.
 *
 * Les deux côtés sont rognés (`trim`) : une variable posée dans Railway
 * avec un espace ou un saut de ligne final (copier-coller fréquent) ne
 * doit pas rendre le mot de passe impossible à saisir, et un collage
 * avec espaces parasites ne doit pas échouer à tort. Cohérent avec
 * `scripts/check-setup.mjs` et `telegram-watch-token.ts` qui rognent déjà.
 */
export function checkPassword(input: string): "ok" | "invalid" | "unconfigured" {
  const password = process.env.ADMIN_PASSWORD?.trim();
  if (!password) return "unconfigured";
  return timingSafeEqual(password, input.trim()) ? "ok" : "invalid";
}
