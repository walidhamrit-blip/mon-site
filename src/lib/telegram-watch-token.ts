// Jeton d'autorisation « recevoir le code sur Telegram » — logique PURE.
//
// Pourquoi ce module existe :
// `watchOrderFromTelegram` abonne un chat Telegram aux notifications de
// livraison d'une commande. Ces notifications contiennent les CODES du
// produit (numéro de carte, PIN). Avant ce module, l'abonnement n'exigeait
// que la référence de commande (`DGC-…`) — accessible à quiconque connaît
// l'URL de suivi ou l'e-mail du client. N'importe qui pouvait donc abonner
// SON chat à la commande d'un autre et recevoir les codes à sa place.
//
// Le lien `t.me/<bot>?start=order-<ref>-<jeton>` est désormais signé côté
// serveur (HMAC-SHA256) et vérifié par le bot avant tout abonnement. Le
// jeton ne permet QUE de s'abonner aux notifications : il ne donne ni les
// codes, ni l'accès à la page de suivi, ni aucun droit d'administration.

import { createHmac, timingSafeEqual } from "node:crypto";

/** Domaine de séparation : un jeton ne peut pas être réutilisé ailleurs. */
const DOMAIN = "telegram-watch:v1:";

/** 80 bits hexadécimaux — suffisant pour un jeton de capacité, compact. */
const TOKEN_HEX_LENGTH = 20;

/**
 * Secret de signature. `TELEGRAM_WATCH_SECRET` est recommandé ; à défaut on
 * réutilise le secret de session (domaine séparé par le préfixe ci-dessus).
 * Sans secret, aucun jeton n'est signé ni vérifié : l'abonnement n'est alors
 * possible que pour le chat ayant créé la commande (repli propriétaire),
 * jamais pour un tiers. L'échec reste fermé.
 */
export function telegramWatchSecret(): string | null {
  return (
    process.env.TELEGRAM_WATCH_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    null
  );
}

function normalizeRef(ref: string | null | undefined): string {
  return (ref ?? "").trim().toUpperCase();
}

function tokenHex(ref: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`${DOMAIN}${ref}`)
    .digest("hex")
    .slice(0, TOKEN_HEX_LENGTH);
}

/** Signe une référence de commande ; `null` si aucun secret n'est configuré. */
export function signTelegramWatchToken(ref: string | null | undefined): string | null {
  const secret = telegramWatchSecret();
  const clean = normalizeRef(ref);
  if (!secret || !clean) return null;
  return tokenHex(clean, secret);
}

/** Vérifie un jeton présenté par le bot (comparaison à temps constant). */
export function verifyTelegramWatchToken(
  ref: string | null | undefined,
  token: string | null | undefined,
): boolean {
  const secret = telegramWatchSecret();
  const clean = normalizeRef(ref);
  const given = (token ?? "").trim().toLowerCase();
  if (!secret || !clean || !new RegExp(`^[a-f0-9]{${TOKEN_HEX_LENGTH}}$`).test(given)) {
    return false;
  }
  const expected = tokenHex(clean, secret);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(given, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
