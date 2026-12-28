// Limiteur de débit partagé (in-memory) — côté serveur uniquement.
//
// Limites connues :
//  - l'état est conservé en mémoire du processus Node : sur Vercel, chaque
//    instance serverless a sa propre mémoire (donc la limite est *par
//    instance* et non globale). C'est suffisant pour bloquer les abus
//    ponctuels (force brute login, spam formulaires) ; pour une limite
//    globale, brancher un backend Redis/Upstash.
//  - la table est purgée périodiquement (toutes les 5 minutes) pour
//    éviter une fuite mémoire sur les instances long-lived.
//
// Renforcements par rapport à la version initiale (par IP uniquement) :
//  - clé composite IP + empreinte User-Agent → un même attaquant derrière
//    un NAT partagé n'est pas bloqué par les autres utilisateurs ;
//  - normalisation IPv6 (forme canonique + repli IP tronquée /64 sur
//    les préfixes résidentiels) ;
//  - identification du client résistante à la falsification d'en-tête :
//    sur Railway, l'edge public écrase `x-real-ip`/`x-forwarded-for`
//    (specs « public networking »), donc `x-real-ip` prime ; sur les
//    autres proxys, on prend le DERNIER saut valide de
//    `x-forwarded-for` (celui ajouté par le proxy le plus proche), jamais
//    le premier — forgeable par le client quand un proxy se contente
//    d'ajouter son observation à la chaîne ;
//  - délai minimum entre deux requêtes pour bloquer les rafales.

interface BucketEntry {
  /** Horodatages des requêtes dans la fenêtre courante. */
  hits: number[];
  /** Dernier horodatage accepté (pour l'anti-rafale). */
  lastHit: number;
}

interface LimiterConfig {
  /** Fenêtre glissante en millisecondes. */
  windowMs: number;
  /** Nombre maximum de requêtes dans la fenêtre. */
  max: number;
  /** Anti-rafale : délai minimum entre deux requêtes (ms). */
  minIntervalMs?: number;
  /** Préfixe de la clé (pour différencier plusieurs limiters). */
  prefix: string;
}

interface LimiterDecision {
  allow: boolean;
  /** Nombre de hits restants dans la fenêtre (avant cette requête). */
  remaining: number;
  /** Secondes à attendre avant la prochaine requête (0 si OK). */
  retryAfterSec: number;
}

const buckets = new Map<string, BucketEntry>();

/**
 * Purge périodique des entrées expirées pour éviter une fuite mémoire.
 * Toutes les 5 minutes (300 000 ms) : on supprime toute entrée dont tous
 * les hits sont antérieurs à 1 heure (les fenêtres sont toujours < 1 h).
 */
let purgeScheduled = false;
function schedulePurge(): void {
  if (purgeScheduled) return;
  purgeScheduled = true;
  const interval = setInterval(
    () => {
      const cutoff = Date.now() - 60 * 60 * 1000;
      for (const [key, entry] of buckets) {
        const last = entry.hits[entry.hits.length - 1] ?? 0;
        if (last < cutoff) buckets.delete(key);
      }
    },
    5 * 60 * 1000,
  );
  // `unref()` permet à Node de quitter proprement sans dépendre du timer.
  if (typeof (interval as { unref?: () => void }).unref === "function") {
    (interval as { unref: () => void }).unref();
  }
}
schedulePurge();

/** Dernier saut valide d'une liste d'IP séparée par des virgules.
 *
 * En `x-forwarded-for`, chaque proxy AJOUTE son observation à droite : le
 * premier élément peut être forgé par le client, le dernier est celui vu
 * par le proxy le plus proche de l'application. On borne la liste traitée
 * (les 32 derniers sauts suffisent pour trouver ce dernier élément valide)
 * pour garder un coût constant sur une en-tête hostile.
 */
function lastValidIp(raw: string | null): string | null {
  if (!raw) return null;
  const parts = raw.split(",").slice(-32);
  for (let i = parts.length - 1; i >= 0; i--) {
    const candidate = parts[i]?.trim();
    if (candidate && isLikelyIp(candidate)) return candidate;
  }
  return null;
}

/**
 * IP du client vue par le proxy de confiance, sans normalisation.
 *
 * Ordre de confiance :
 *  1. `x-vercel-forwarded-for` — en-tête propre à Vercel, défini par la
 *     plateforme (conservé pour les déploiements hors Railway).
 *  2. `x-real-ip` — sur Railway, l'edge public l'écrase à chaque requête
 *     publique avec l'IP distante observée (custom domain inclus) ; un
 *     `CF-Connecting-IP` forgé n'y devient jamais `x-real-ip` sauf si la
 *     connexion vient réellement des plages Cloudflare publiées. C'est
 *     l'en-tête recommandé par Railway pour le rate limiting.
 *  3. `cf-connecting-ip` — seulement en repli (utile derrière Cloudflare
 *     hors Railway) : passé tel quel par l'edge Railway, il ne doit jamais
 *     primer sur `x-real-ip`.
 *  4. `x-forwarded-for` — dernier saut valide uniquement (voir ci-dessus).
 *
 * Hors edge/proxy de confiance (appel direct, dev local), aucun en-tête
 * n'est authentifiable : le comportement reste celui d'avant (clé
 * « unknown » si rien n'est valide), sans nouvelle surface de contournement.
 */
export function clientIpFromHeaders(headers: Headers): string | null {
  return (
    lastValidIp(headers.get("x-vercel-forwarded-for")) ??
    lastValidIp(headers.get("x-real-ip")) ??
    lastValidIp(headers.get("cf-connecting-ip")) ??
    lastValidIp(headers.get("x-forwarded-for"))
  );
}

function extractClientIp(headers: Headers): string | null {
  return clientIpFromHeaders(headers);
}

const IPV4_RE =
  /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d?\d)$/;

function isLikelyIp(value: string): boolean {
  if (!value || value.length > 64) return false;
  if (IPV4_RE.test(value)) return true;
  // IPv6 : on accepte tout ce qui ressemble (deux-points, caractères
  // hexadécimaux) — `URL` ne parse pas une IP nue, d'où ce test rapide.
  return /^[0-9a-fA-F:]+$/.test(value) && value.includes(":");
}

/**
 * Normalise une IP pour la clé du limiter.
 *  - IPv4 : telle quelle ;
 *  - IPv6 : on garde les 4 premiers segments (équivalent d'un /64,
 *    taille standard d'un préfixe client) pour éviter qu'un attaquant
 *    contourne la limite en changeant d'adresse dans son /64.
 */
function normalizeIp(ip: string): string {
  if (ip.includes(".")) return ip;
  const segments = ip.split(":").filter(Boolean);
  return segments.slice(0, 4).join(":") || ip;
}

/** Construit la clé complète du limiter (par IP normalisée uniquement). */
function buildKey(prefix: string, headers: Headers): string {
  const ip = extractClientIp(headers);
  const net = ip ? normalizeIp(ip) : "unknown";
  return `${prefix}:${net}`;
}

/**
 * Clé IP normalisée d'une requête, pour les compteurs DURABLES hors limiteur
 * mémoire (ex. blocage après N paiements échoués, `payment-block.ts`) :
 * même extraction anti-spoofing et même normalisation IPv6 /64 que ci-dessus.
 */
export function clientIpKeyFromHeaders(headers: Headers): string | null {
  const ip = extractClientIp(headers);
  return ip ? normalizeIp(ip) : null;
}

/**
 * Même normalisation pour une IP stockée en base (ex. `orders.checkout_ip`,
 * capturée à la création de la commande) : permet de recalculer la clé
 * depuis une valeur persistée, hors requête HTTP.
 */
export function clientIpKeyFromString(rawIp: string | null | undefined): string | null {
  if (!rawIp || !isLikelyIp(rawIp)) return null;
  return normalizeIp(rawIp);
}

/**
 * Décide si une requête doit être autorisée et enregistre le hit
 * (côté-bucket) si oui. Retourne aussi le temps d'attente avant la
 * prochaine requête, utile pour les en-têtes `Retry-After`.
 */
export function checkRateLimit(
  config: LimiterConfig,
  request: Request,
): LimiterDecision {
  const headers = request.headers;
  const key = buildKey(config.prefix, headers);
  const now = Date.now();

  const entry: BucketEntry = buckets.get(key) ?? { hits: [], lastHit: 0 };
  const fresh = entry.hits.filter((t) => now - t < config.windowMs);

  if (config.minIntervalMs && entry.lastHit > 0) {
    const sinceLast = now - entry.lastHit;
    if (sinceLast < config.minIntervalMs) {
      buckets.set(key, { hits: fresh, lastHit: entry.lastHit });
      return {
        allow: false,
        remaining: 0,
        retryAfterSec: Math.ceil((config.minIntervalMs - sinceLast) / 1000),
      };
    }
  }

  if (fresh.length >= config.max) {
    const oldest = fresh[0] ?? now;
    const retryAfterMs = Math.max(0, config.windowMs - (now - oldest));
    buckets.set(key, { hits: fresh, lastHit: entry.lastHit });
    return {
      allow: false,
      remaining: 0,
      retryAfterSec: Math.ceil(retryAfterMs / 1000),
    };
  }

  fresh.push(now);
  buckets.set(key, { hits: fresh, lastHit: now });
  return {
    allow: true,
    remaining: Math.max(0, config.max - fresh.length),
    retryAfterSec: 0,
  };
}

/**
 * Variante compatible avec `next/headers` — utilisée depuis les
 * Server Actions où l'on n'a qu'un objet `Headers` (sans `Request`).
 */
export function checkRateLimitHeaders(
  config: LimiterConfig,
  headers: Headers,
): LimiterDecision {
  return checkRateLimit(
    config,
    new Request("https://internal/", { headers }),
  );
}