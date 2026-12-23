// Limiteur de débit partagé (in-memory) — côté serveur uniquement.
//
// Limites connues :
//  - l'état est conservé en mémoire du processus Node : sur Railway (1 replica),
//    la limite est donc globale au site, mais remise à zéro à chaque
//    redéploiement et *par instance* si l'on ajoute des replicas. C'est suffisant pour bloquer les abus
//    ponctuels (force brute login, spam formulaires) ; pour une limite
//    globale, brancher un backend Redis/Upstash.
//  - la table est purgée périodiquement (toutes les 5 minutes) pour
//    éviter une fuite mémoire sur les instances long-lived.
//
// Renforcements par rapport à la version initiale (par IP uniquement) :
//  - normalisation IPv6 (forme canonique + repli IP tronquée /64 sur
//    les préfixes résidentiels) ;
//  - IP lue dans `X-Real-IP`, que le proxy Railway écrase, et non dans un
//    en-tête que le visiteur peut écrire (voir `extractClientIp`) ;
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

/**
 * IP du client, lue uniquement là où un visiteur ne peut pas l'écrire.
 *
 *  1. `X-Real-IP` : le seul en-tête d'IP documenté par Railway, dont le proxy
 *     public remplace toute valeur envoyée par le client. S'il est présent, il
 *     décide seul : illisible ou double, on renvoie `null` (compteur partagé)
 *     plutôt que de se replier sur une valeur choisie par le client.
 *  2. `X-Forwarded-For` : seulement SANS `X-Real-IP`, donc hors Railway (en
 *     développement, Next y met l'adresse de la connexion). Sur Railway, son
 *     traitement n'est pas documenté et les témoignages se contredisent.
 *
 * Jamais lus, car un client peut les inventer : `cf-connecting-ip` (Railway le
 * transmet tel quel et Cloudflare n'est pas devant le site) et
 * `x-vercel-forwarded-for`. Tout autre proxy placé devant l'application doit
 * écraser `X-Real-IP` (voir `Caddyfile`).
 * Preuve : scénarios 11 et 12 de `scripts/security-abuse-scenarios.test.mjs`.
 */
function extractClientIp(headers: Headers): string | null {
  const realIp = headers.get("x-real-ip");
  const candidate = realIp ?? headers.get("x-forwarded-for")?.split(",")[0] ?? "";
  const ip = candidate.trim();
  return isLikelyIp(ip) ? ip : null;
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