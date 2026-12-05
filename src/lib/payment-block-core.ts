/**
 * Blocage permanent d'un client après 3 tentatives de paiement consécutives sans
 * aucun succès — logique PURE (aucune base, aucun réseau).
 *
 * Règle métier (demande explicite) :
 *  - chaque paiement qui se termine sans succès (facture expirée,
 *    transaction rejetée, crypto jamais envoyée…) incrémente un compteur
 *    « échecs consécutifs » par identité (e-mail, puis IP en repli) ;
 *  - un paiement réussi remet le compteur à zéro tant que l'identité n'est pas bloquée ;
 *  - une fois bloquée, seule une réactivation manuelle depuis l'admin peut lever le blocage ;
 *  - au seuil (3 échecs par défaut),
 *    l'identité est bloquée : toute nouvelle création de paiement est
 *    refusée avec un message invitant à contacter le support ou WhatsApp.
 *
 * Le blocage est DURABLE (table `payment_failure_blocks`) : la mémoire
 * d'une instance serverless ne survit pas entre deux requêtes, un compteur
 * en mémoire ne pourrait donc pas traverser les redéploiements ni compter
 * des tentatives espacées de plusieurs heures.
 *
 * Blocage permanent : aucune expiration automatique et aucun paiement réussi
 * ne lève un blocage déjà actif. L'administrateur peut le lever depuis /admin (voir
 *    `src/app/api/admin/payment-blocks/route.ts`).
 *
 * La séparation core/lib suit la convention du dépôt (cf. `paygate-core.ts`
 * vs `paygate.ts`) : tout ce qui est ici se teste sans `DATABASE_URL`
 * (voir `scripts/payment-block.test.mjs`).
 */

/** Seuil par défaut : 3 tentatives de paiement consécutives sans succès. */
export const PAYMENT_BLOCK_DEFAULT_THRESHOLD = 3;

/** Tous les blocages sont permanents : seule une action admin les lève. */
export const PAYMENT_BLOCK_DEFAULT_DURATION_HOURS = 0;

/** Bornes du seuil lisible depuis l'environnement. */
export const PAYMENT_BLOCK_THRESHOLD_MIN = 1;
export const PAYMENT_BLOCK_THRESHOLD_MAX = 20;

/** Bornes de la durée (heures). */
export const PAYMENT_BLOCK_DURATION_MAX_HOURS = 24 * 30;

/** Types d'identité suivis dans `payment_failure_blocks`. */
export type PaymentBlockIdentityType = "email" | "ip";

/** Cause d'un refus de checkout (message + panneau dédié au client). */
export type PaymentBlockReason =
  | "consecutive_failed_payments"
  | "too_many_pending_orders";

/** Une ligne du compteur, telle que renvoyée par la base. */
export interface PaymentBlockRow {
  identityType: string;
  identityKey: string;
  consecutiveFailures: number;
  totalFailures: number;
  totalSuccesses: number;
  blocked: boolean;
  blockedAt: Date | string | null;
  lastFailureAt: Date | string | null;
  lastSuccessAt: Date | string | null;
}

/** Vue fusionnée (e-mail + IP) exposée aux routes et au client. */
export interface PaymentBlockStatusView {
  /** Le client est-il actuellement bloqué (e-mail OU IP) ? */
  blocked: boolean;
  /** Échecs consécutifs comptés pour l'identité la plus proche du seuil. */
  attempts: number;
  /** Seuil configuré. */
  threshold: number;
  /** Tentatives restantes avant blocage (0 si déjà bloqué). */
  remaining: number;
  blockedAt: string | null;
  /** Expiration automatique du blocage (null = jusqu'à déblocage manuel). */
  expiresAt: string | null;
  lastFailureAt: string | null;
}

/** Charge utile renvoyée au navigateur avec la réponse 403 `payment_blocked`. */
export interface PaymentBlockPayload {
  attempts: number;
  threshold: number;
  /** Échecs consécutifs comptés avant la tentative refusée. */
  remaining: number;
  blockedAt: string | null;
  expiresAt: string | null;
  /** Message prêt à afficher (localisé côté serveur). */
  message: string;
  /** Lien page support (/contact) déjà localisé. */
  supportUrl: string;
  /** Lien WhatsApp avec message pré-rempli demandant le déblocage. */
  whatsappUrl: string;
  reason: PaymentBlockReason;
}

function toInt(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Seuil de blocage fixe : 3 échecs consécutifs. Les anciennes variables
 * d'environnement sont volontairement ignorées pour ne pas assouplir la règle.
 */
export function paymentBlockThreshold(
  env: Record<string, string | undefined> = process.env,
): number {
  void env;
  return PAYMENT_BLOCK_DEFAULT_THRESHOLD;
}

/**
 * Durée du blocage : toujours permanente. Les anciennes variables
 * PAYMENT_BLOCK_DURATION_HOURS sont volontairement ignorées.
 */
export function paymentBlockDurationHours(
  _env: Record<string, string | undefined> = process.env,
): number {
  return 0;
}

/**
 * Clé d'identité e-mail : minuscules, sans espaces. Retourne null pour une
 * valeur vide ou manifestement invalide (on ne veut pas bloquer « n'importe
 * quoi » tapé dans un champ libre).
 */
export function paymentBlockEmailKey(email: string | null | undefined): string | null {
  if (!email) return null;
  const clean = email.trim().toLowerCase();
  if (!clean || clean.length > 254) return null;
  // Test volontairement permissif : un e-mail exotique mais structurellement
  // valide (aber+tag@… doit rester traçable).
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) ? clean : null;
}

/** Instant d'expiration d'un blocage posé à `blockedAt` (null = permanent). */
export function paymentBlockExpiry(
  blockedAt: Date | string | null,
  durationHours: number,
): Date | null {
  if (!blockedAt || durationHours <= 0) return null;
  const base = blockedAt instanceof Date ? blockedAt : new Date(blockedAt);
  if (Number.isNaN(base.getTime())) return null;
  return new Date(base.getTime() + durationHours * 60 * 60 * 1000);
}

/** Un blocage dont la durée est dépassée doit être relâché. */
export function isPaymentBlockExpired(
  blockedAt: Date | string | null,
  durationHours: number,
  now: Date = new Date(),
): boolean {
  const expiry = paymentBlockExpiry(blockedAt, durationHours);
  if (!expiry) return false;
  return now.getTime() >= expiry.getTime();
}

/**
 * Décision après un échec de paiement supplémentaire.
 * `blocked` reste collé (jamais rétrogradé par un échec de plus), et
 * `justBlocked` signale le franchissement exact du seuil — utile pour
 * n'enregistrer `blocked_at` qu'une seule fois.
 */
export function decidePaymentBlockAfterFailure(input: {
  previousConsecutiveFailures: number;
  alreadyBlocked: boolean;
  threshold: number;
}): { blocked: boolean; justBlocked: boolean; consecutiveFailures: number } {
  const consecutiveFailures = Math.max(0, input.previousConsecutiveFailures) + 1;
  const blocked = input.alreadyBlocked || consecutiveFailures >= input.threshold;
  return {
    blocked,
    justBlocked: blocked && !input.alreadyBlocked,
    consecutiveFailures,
  };
}

/**
 * Fusionne les lignes e-mail + IP d'une même personne en une vue unique :
 * bloqué si l'UNE des identités l'est, compteur = celui le plus proche du
 * seuil (l'IP n'étant qu'un repli quand l'e-mail est absent, on ne punit
 * jamais plus vite que l'e-mail réel).
 */
export function mergePaymentBlockRows(
  rows: PaymentBlockRow[],
  threshold: number,
  durationHours: number,
  now: Date = new Date(),
): PaymentBlockStatusView {
  let blocked = false;
  let attempts = 0;
  let blockedAt: string | null = null;
  let lastFailureAt: string | null = null;

  for (const row of rows) {
    // Blocage expiré : la base sera nettoyée par `releaseExpiredPaymentBlocks`
    // ; ici on l'affiche simplement comme non bloqué.
    const active = row.blocked && !isPaymentBlockExpired(row.blockedAt, durationHours, now);
    if (active) {
      blocked = true;
      const rowTime = toTime(row.blockedAt);
      const currentTime = toTime(blockedAt);
      if (currentTime == null || (rowTime != null && rowTime < currentTime)) {
        blockedAt = isoOrNull(row.blockedAt);
      }
    }
    if (row.consecutiveFailures > attempts) {
      attempts = row.consecutiveFailures;
    }
    const failure = toTime(row.lastFailureAt);
    if (failure != null && (lastFailureAt == null || failure > toTime(lastFailureAt)!)) {
      lastFailureAt = isoOrNull(row.lastFailureAt);
    }
  }

  if (!blocked) blockedAt = null;
  return {
    blocked,
    attempts,
    threshold,
    remaining: blocked ? 0 : Math.max(0, threshold - attempts),
    blockedAt: blocked ? blockedAt : null,
    expiresAt: blocked
      ? isoOrNull(paymentBlockExpiry(blockedAt, durationHours))
      : null,
    lastFailureAt,
  };
}

function toTime(value: Date | string | null): number | null {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const time = toTime(value);
  return time == null ? null : new Date(time).toISOString();
}

/* --------------------------- Messages client ----------------------------- */

/** Message de blocage prêt à afficher (arabe et anglais, comme le site). */
export function paymentBlockMessage(
  locale: "ar" | "en",
  input: { attempts: number; threshold: number; expiresAt: string | null },
): string {
  if (locale === "ar") {
    return `تم حظر إنشاء مدفوعات جديدة نهائياً بعد ${input.attempts} محاولات دفع فاشلة متتالية. تواصل مع الدعم عبر واتساب لطلب إعادة التفعيل يدوياً.`;
  }
  return `New payments are permanently blocked after ${input.attempts} consecutive failed payment attempts. Contact support on WhatsApp to request manual reactivation.`;
}

/** Chemin de la page support, localisé comme le reste du site. */
export function paymentBlockSupportPath(locale: "ar" | "en"): string {
  return locale === "en" ? "/en/contact" : "/contact";
}

/**
 * Lien WhatsApp avec message pré-rempli demandant le déblocage — c'est le
 * canal explicitement demandé (« contacter le support ou par WhatsApp »).
 * Le numéro est celui de la configuration site (`siteConfig.whatsapp`,
 * sans « + »).
 */
export function paymentBlockWhatsAppUrl(
  whatsappNumber: string,
  locale: "ar" | "en",
): string | null {
  const digits = String(whatsappNumber || "").replace(/\D/g, "");
  if (!digits) return null;
  const text =
    locale === "ar"
      ? "مرحباً نخبة، تم حظر الدفع على حسابي بعد محاولات فاشلة. أرجو مراجعة الحظر وإعادة التفعيل يدوياً."
      : "Hello Nukhba, payments are blocked on my identity after failed attempts. Please review and manually reactivate it.";
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Construit la charge utile 403 complète pour le navigateur. */
export function paymentBlockPayload(
  view: PaymentBlockStatusView,
  options: { whatsapp: string; locale: "ar" | "en" },
): PaymentBlockPayload {
  const message = paymentBlockMessage(options.locale, {
    attempts: view.attempts,
    threshold: view.threshold,
    expiresAt: view.expiresAt,
  });
  const whatsappUrl = paymentBlockWhatsAppUrl(options.whatsapp, options.locale);
  return {
    attempts: view.attempts,
    threshold: view.threshold,
    remaining: view.remaining,
    blockedAt: view.blockedAt,
    expiresAt: view.expiresAt,
    message,
    supportUrl: paymentBlockSupportPath(options.locale),
    whatsappUrl: whatsappUrl ?? paymentBlockSupportPath(options.locale),
    reason: "consecutive_failed_payments",
  };
}

/**
 * Aperçu léger pour les pages de suivi : combien de tentatives restent
 * avant le blocage (jamais le détail des lignes).
 */
export function paymentAttemptsPreview(view: PaymentBlockStatusView): {
  failures: number;
  threshold: number;
  remaining: number;
  blocked: boolean;
} {
  return {
    failures: view.attempts,
    threshold: view.threshold,
    remaining: view.remaining,
    blocked: view.blocked,
  };
}

/* ────────── Plafond de commandes impayées simultanées ──────────────────── */

/** Défaut : 3 commandes impayées simultanées par identité (e-mail OU IP). */
export const PENDING_CHECKOUT_DEFAULT_LIMIT = 3;

/** Bornes du plafond lisible depuis l'environnement. */
export const PENDING_CHECKOUT_LIMIT_MIN = 1;
export const PENDING_CHECKOUT_LIMIT_MAX = 10;

/** Défaut : fenêtre glissante de 24 h pour compter les commandes impayées. */
export const PENDING_CHECKOUT_DEFAULT_WINDOW_HOURS = 24;

/** Bornes de la fenêtre (1 h à 7 jours). */
export const PENDING_CHECKOUT_WINDOW_MAX_HOURS = 24 * 7;

/**
 * Plafond de commandes impayées : `PENDING_CHECKOUT_LIMIT`, borné à [1, 10].
 * Cible directe du spam « commandes répétées sans payer » : au-delà du
 * plafond, toute nouvelle caisse est refusée tant que les commandes
 * impayées récentes ne sont pas réglées (ou expirées).
 */
export function pendingCheckoutLimit(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = toInt(env.PENDING_CHECKOUT_LIMIT);
  if (raw == null) return PENDING_CHECKOUT_DEFAULT_LIMIT;
  return Math.min(
    PENDING_CHECKOUT_LIMIT_MAX,
    Math.max(PENDING_CHECKOUT_LIMIT_MIN, raw),
  );
}

/**
 * Fenêtre de comptage des commandes impayées en heures :
 * `PENDING_CHECKOUT_WINDOW_HOURS`, bornée à [1 h, 7 jours]. Une commande
 * impayée plus ancienne que la fenêtre ne compte plus — un zombie
 * (facture jamais confirmée expirée sans IPN) ne bloque pas à vie.
 */
export function pendingCheckoutWindowHours(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = toInt(env.PENDING_CHECKOUT_WINDOW_HOURS);
  if (raw == null || raw < 1) return PENDING_CHECKOUT_DEFAULT_WINDOW_HOURS;
  return Math.min(PENDING_CHECKOUT_WINDOW_MAX_HOURS, raw);
}

/**
 * Décision du plafond : la nouvelle caisse est refusée dès que le nombre de
 * groupes de commandes impayées récentes atteint la limite.
 */
export function decidePendingCheckoutOverLimit(count: number, limit: number): boolean {
  return Math.max(0, count) >= Math.max(1, limit);
}

/** Message « trop de commandes impayées » prêt à afficher (ar + en). */
export function pendingCheckoutMessage(
  locale: "ar" | "en",
  input: { count: number; limit: number; windowHours: number },
): string {
  if (locale === "ar") {
    return `لديك ${input.count} طلبات في انتظار الدفع خلال آخر ${input.windowHours} ساعة. أكمل دفع أحد الطلبات المعلّقة أو انتظر سقوطها قبل إنشاء طلب جديد، أو راسل الدعم عبر واتساب.`;
  }
  return `You already have ${input.count} unpaid orders created within the last ${input.windowHours} hours. Complete one of your pending payments or let them expire before creating a new order — or contact support on WhatsApp.`;
}

/** Charge utile 403 du plafond de commandes impayées. */
export function pendingCheckoutPayload(
  input: { count: number; limit: number; windowHours: number },
  options: { whatsapp: string; locale: "ar" | "en" },
): PaymentBlockPayload {
  const whatsappUrl = paymentBlockWhatsAppUrl(options.whatsapp, options.locale);
  return {
    attempts: input.count,
    threshold: input.limit,
    remaining: 0,
    blockedAt: null,
    expiresAt: null,
    message: pendingCheckoutMessage(options.locale, input),
    supportUrl: paymentBlockSupportPath(options.locale),
    whatsappUrl: whatsappUrl ?? paymentBlockSupportPath(options.locale),
    reason: "too_many_pending_orders",
  };
}
