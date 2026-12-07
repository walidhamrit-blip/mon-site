/**
 * Garde serveur des ACHATS RÉELS — module PUR (aucun import Next, aucune
 * base, aucun secret).
 *
 * ── Le problème ──
 * Les déploiements Preview ne doivent JAMAIS :
 *   • encoder de l'argent réel (NOWPayments / carte bancaire / carte
 *     téléphonique) ;
 *   • transmettre une commande au fournisseur (FazerCards) ;
 *   • livrer un code.
 * Masquer les boutons de l'interface ne suffit pas : une requête HTTP
 * directe sur `/api/fazercards/checkout`, `/api/digital/checkout`,
 * `/api/payments/create`, `/api/payments/reserve`,
 * `/api/subscriptions/create` ou `/api/payments/paygate/*` contournerait
 * toute protection d'affichage.
 *
 * ── La règle ──
 * Une seule fonction (`enforceProductionPayments`) appliquée en tête de
 * CHAQUE route qui peut créer une commande, encaisser, ou acheter chez le
 * fournisseur. Elle est volontairement conservatrice :
 *   - elle bloque si l'environnement n'est pas PRODUCTION ;
 *   - un environnement inconnu (Vercel absent, `NODE_ENV` de test, staging
 *     maison) est traité comme NON-production → bloqué ;
 *   - un échappatoire explicite existe (`ALLOW_NON_PRODUCTION_PAYMENTS=1`)
 *     pour les tests manuels de caisse sur un déploiement Preview dédié —
 *     jamais activé par défaut, jamais sur le domaine de production.
 *
 * ── Pourquoi une route peut vouloir un mode « simulation » ──
 * `enforceProductionPayments` renvoie une décision structurée
 * (`{ blocked, reason, status, code, message }`) et non un booléen : la route
 * répond un JSON stable et testable (`402 preview_payments_disabled`), et le
 * même verdict est exposé dans `/api/health`.
 */

/** Variable d'échappatoire, à ne JAMAIS définir sur un déploiement public. */
export const PAYMENTS_OVERRIDE_ENV = "ALLOW_NON_PRODUCTION_PAYMENTS";

/** Statut HTTP d'un achat refusé pour cause d'environnement. */
export const PREVIEW_PAYMENT_BLOCKED_STATUS = 402;

/** Code machine stable (testé, affiché au client, journalisé). */
export const PREVIEW_PAYMENT_BLOCKED_CODE = "preview_payments_disabled";

/** Sous-ensemble de l'environnement utile au verdict. */
export interface PurchaseEnvironment {
  /** `VERCEL_ENV` : "production" | "preview" | "development". */
  vercelEnv?: string | null;
  /** `NODE_ENV` : "production" | "development" | "test". */
  nodeEnv?: string | null;
  /** Échappatoire explicite (`ALLOW_NON_PRODUCTION_PAYMENTS`). */
  allowOverride?: string | null;
}

/** Lit l'environnement courant (défensif : `process` peut être absent). */
export function purchaseEnvironment(): PurchaseEnvironment {
  const env: Record<string, string | undefined> =
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {};
  return {
    vercelEnv: env.VERCEL_ENV ?? null,
    nodeEnv: env.NODE_ENV ?? null,
    allowOverride: env[PAYMENTS_OVERRIDE_ENV] ?? null,
  };
}

/**
 * Vrai si l'environnement autorise les achats réels.
 *
 * ⚠️ Règle stricte : seul `VERCEL_ENV=production` est autorisé. Hors Vercel
 * (dev local, CI, sandbox d'audit), les paiements sont donc refusés — c'est
 * exactement ce qu'on veut d'un environnement d'audit : aucune transaction
 * réelle ne peut y être déclenchée par inadvertance.
 */
export function productionPaymentsEnabled(env: PurchaseEnvironment = purchaseEnvironment()): boolean {
  const override = String(env.allowOverride ?? "").trim().toLowerCase();
  if (["1", "true", "on", "yes"].includes(override)) return true;
  return String(env.vercelEnv ?? "").trim().toLowerCase() === "production";
}

export type PurchaseGuardDecision =
  | { blocked: false; environment: "production" | "override" }
  | {
      blocked: true;
      environment: "preview" | "development" | "unknown";
      status: number;
      code: string;
      message: string;
    };

/**
 * Verdict d'achat pour l'environnement courant.
 *
 * `action` n'est utilisé que pour le message (diagnostic lisible) ; le verdict
 * est identique pour toutes les actions — on ne veut pas d'un chemin de
 * commande oublié parce qu'il portait une autre étiquette.
 */
export function purchaseGuardDecision(
  env: PurchaseEnvironment = purchaseEnvironment(),
  action = "payment",
): PurchaseGuardDecision {
  const override = String(env.allowOverride ?? "").trim().toLowerCase();
  if (["1", "true", "on", "yes"].includes(override)) {
    return { blocked: false, environment: "override" };
  }
  const vercelEnv = String(env.vercelEnv ?? "").trim().toLowerCase();
  if (vercelEnv === "production") {
    return { blocked: false, environment: "production" };
  }
  const environment =
    vercelEnv === "preview"
      ? ("preview" as const)
      : vercelEnv === "development" || String(env.nodeEnv ?? "").toLowerCase() === "development"
        ? ("development" as const)
        : ("unknown" as const);
  return {
    blocked: true,
    environment,
    status: PREVIEW_PAYMENT_BLOCKED_STATUS,
    code: PREVIEW_PAYMENT_BLOCKED_CODE,
    message:
      action === "checkout"
        ? "Achats désactivés sur cet environnement (aperçu). Aucune commande n'a été créée et aucun paiement n'a été demandé."
        : "Paiements désactivés sur cet environnement (aperçu). Aucune transaction n'a été déclenchée.",
  };
}

/**
 * Verdict de LIVRAISON automatique : un achat fournisseur / une livraison de
 * code ne doit jamais partir d'un environnement non-production, même si un
 * paiement y était simulé (webhook rejoué, commande de test marquée « paid »).
 *
 * Plus strict que le garde d'achat : l'échappatoire
 * `ALLOW_NON_PRODUCTION_PAYMENTS` ne l'ouvre PAS. Un test de caisse peut
 * créer une commande simulée sur Preview, il ne doit pas pouvoir acheter un
 * code réel chez le fournisseur.
 */
export function supplierDeliveryAllowed(
  env: PurchaseEnvironment = purchaseEnvironment(),
): boolean {
  return String(env.vercelEnv ?? "").trim().toLowerCase() === "production";
}

/** Message journalisé quand une livraison est refusée (aucun secret). */
export const SUPPLIER_DELIVERY_BLOCKED_MESSAGE =
  "Environnement non-production : achat fournisseur et livraison de code désactivés.";

/**
 * Garde de LIVRAISON, version runtime : `true` = livraison interdite ici.
 * Aucun import Next : ce module est appelé depuis des modules serveur
 * (`fazercards-orders.ts`, `digital-orders.ts`) qui doivent rester
 * importables par les scripts et les tests.
 */
export function deliveryBlockedHere(env: PurchaseEnvironment = purchaseEnvironment()): boolean {
  return !supplierDeliveryAllowed(env);
}

/** Libellé court de l'environnement, pour `/api/health` (sans secret). */
export function purchaseEnvironmentLabel(env: PurchaseEnvironment = purchaseEnvironment()): string {
  const vercelEnv = String(env.vercelEnv ?? "").trim().toLowerCase();
  if (vercelEnv) return vercelEnv;
  if (String(env.nodeEnv ?? "").trim() === "production") return "self-hosted";
  return String(env.nodeEnv ?? "").trim() || "unknown";
}
