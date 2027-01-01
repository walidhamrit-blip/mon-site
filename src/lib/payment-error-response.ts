// Masquage des erreurs de paiement et journalisation structurée expurgée.
// LOGIQUE PURE : n'importe RIEN de Drizzle, de Next ni de la base → testable
// par `node --test`.
//
// Règles de sécurité (audit 20 checks — point 19, mission corrective) :
//  - Aucun message brut de fournisseur (PayGate / NOWPayments) n'est exposé
//    au client, dans TOUS les environnements distants (production, Preview,
//    Staging) : le masquage est TOUJOURS actif, quelle que soit la valeur de
//    `NODE_ENV`. Le détail complet reste uniquement côté serveur.
//  - Les corps bruts des réponses fournisseur ne sont JAMAIS journalisés :
//    les logs structurés ne contiennent que le code stable et le statut HTTP.
//  - Aucune URL interne, jeton, information personnelle, chaîne de
//    connexion ou détail réseau n'est exposé.
//  - Les erreurs de validation utilisateur explicitement autorisées
//    (`ManualPaymentError`) conservent leur message (erreur d'entrée
//    contrôlée) : leur message est uniquement issu de la validation
//    d'entrée, jamais d'un fournisseur ou de la base.

import { isNowPaymentsError } from "./nowpayments-error.ts";
import { isPayGateError } from "./paygate-error.ts";

/** Origine d'une erreur de paiement. */
export type ErrorSource = "config" | "database" | "nowpayments" | "paygate" | "input";

/** Détail d'erreur renvoyé au client. */
export interface ErrorDetail {
  source: ErrorSource;
  /** Code HTTP renvoyé par le fournisseur (null si non applicable). */
  status: number | null;
  /** Message public contrôlé, sans aucun détail interne. */
  message: string;
}

/** Message d'erreur exploitable depuis une exception (usage serveur uniquement). */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Détail standard pour une erreur NOWPayments.
 *
 * Le message brut de la passerelle (`error.message` / `error.body`) n'est
 * JAMAIS renvoyé au client, dans aucun environnement distant. Le détail
 * complet reste côté serveur (log structuré expurgé).
 */
export function gatewayDetail(error: unknown): ErrorDetail {
  return {
    source: "nowpayments",
    status: isNowPaymentsError(error) ? error.status : null,
    message: "Paiement temporairement indisponible.",
  };
}

/**
 * Détail standard pour une erreur de base de données.
 *
 * Le message brut de la base (qui peut contenir des fragments de chaîne de
 * connexion ou des détails de schéma) n'est JAMAIS renvoyé au client.
 */
export function databaseDetail(error: unknown): ErrorDetail {
  return {
    source: "database",
    status: null,
    message: "Enregistrement impossible pour le moment.",
  };
}

/**
 * Détail standard pour une erreur PayGate.
 *
 * Le message brut du fournisseur n'est JAMAIS renvoyé au client, dans aucun
 * environnement distant.
 */
export function paygateDetail(error: unknown): ErrorDetail {
  return {
    source: "paygate",
    status: isPayGateError(error) ? error.status : null,
    message: "Le service de paiement est temporairement indisponible.",
  };
}

/**
 * Journalise une erreur de paiement côté serveur, de manière structurée et
 * expurgée : seuls le code (liste blanche) et le statut HTTP validé sont
 * conservés.
 *
 * Interface verrouillée par LISTE BLANCHE (pas de regex permissive) :
 *  - Codes NOWPayments : un seul code générique stable — `nowpayments_error`.
 *  - Codes PayGate : uniquement les codes effectivement autorisés et utilisés
 *    dans le projet (voir `ALLOWED_PAYGATE_CODES`). Un code PayGate
 *    inconnu ou non autorisé est OMIT (jamais journalisé).
 *  - Autres erreurs (`error instanceof Error`) : `error.code` n'est JAMAIS
 *    journalisé sans autorisation explicite — il est omis.
 *  - Tout code ressemblant à un secret (`sk-…`, `ghp_…`, …), une URL, une
 *    chaîne PostgreSQL ou un texte arbitraire ne peut JAMAIS apparaître
 *    dans les logs : il n'est dans aucune liste blanche, donc omis.
 *  - `opts.status` accepte UNIQUEMENT un entier HTTP valide (100-599).
 *  - `error.status` (PayGate / NOWPayments) est également validé via
 *    `resolveStatus()` : un statut hors intervalle ou non entier est omis.
 *  - Le `scope` est validé (identifiant court) : un scope non conforme est
 *    remplacé par un scope générique sûr.
 *
 * Le corps brut de la réponse fournisseur (`error.message` / `error.body`)
 * n'est JAMAIS journalisé. Aucune URL interne, jeton, information personnelle
 * ou chaîne de connexion n'est exposé.
 */

/**
 * Liste blanche explicite des codes PayGate autorisés — les seuls codes
 * effectivement créés et utilisés dans le projet. Aucun code extérieur à
 * cette liste (ni aucune chaîne libre) ne peut être journalisé.
 */
const ALLOWED_PAYGATE_CODES: ReadonlySet<string> = new Set([
  "below_paygate_minimum",
  "email_required",
  "invalid_amount",
  "paygate_disabled",
  "paygate_redirect",
  "paygate_secret_missing",
  "paygate_unreachable",
  "paygate_wallet_failed",
]);

/** Code générique stable pour une erreur NOWPayments. */
const NOWPAYMENTS_GENERIC_CODE = "nowpayments_error";

/** Scope de log valide : identifiant court, longueur limitée. */
const SCOPE_PATTERN = /^[a-zA-Z0-9_.-]+$/;
const SCOPE_MAX_LENGTH = 128;
/** Scope générique sûr utilisé quand le scope transmis n'est pas conforme. */
const SAFE_SCOPE_FALLBACK = "unknown";

/** Statut HTTP valide : entier entre 100 et 599. */
const MIN_HTTP_STATUS = 100;
const MAX_HTTP_STATUS = 599;

/**
 * Code PayGate validé : accepté SEULEMENT s'il figure dans la liste blanche
 * explicite. Toute autre valeur (inconnue, chaîne libre, secret, URL) est
 * rejetée → le code est omis.
 */
function resolvePayGateCode(value: unknown): string | null {
  return typeof value === "string" && ALLOWED_PAYGATE_CODES.has(value)
    ? value
    : null;
}

/** Scope validé : conforme → identique ; non conforme → repli générique sûr. */
function resolveScope(scope: unknown): string {
  if (
    typeof scope === "string" &&
    scope.length <= SCOPE_MAX_LENGTH &&
    SCOPE_PATTERN.test(scope)
  ) {
    return scope;
  }
  return SAFE_SCOPE_FALLBACK;
}

/** Statut HTTP validé : entier dans [100, 599], sinon null. */
function resolveStatus(value: unknown): number | null {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_HTTP_STATUS &&
    value <= MAX_HTTP_STATUS
  ) {
    return value;
  }
  return null;
}

export function logPaymentError(
  scope: string,
  error: unknown,
  opts?: { status?: number },
): void {
  let code: string | null = null;
  let status: number | null = null;
  if (isNowPaymentsError(error)) {
    // NOWPayments : un seul code générique stable ; statut validé.
    code = NOWPAYMENTS_GENERIC_CODE;
    status = resolveStatus(error.status);
  } else if (isPayGateError(error)) {
    // PayGate : code autorisé par liste blanche ; statut validé. Un code
    // inconnu ou non autorisé est omis (jamais journalisé).
    code = resolvePayGateCode(error.code);
    status = resolveStatus(error.status);
  }
  // Autres erreurs : `error.code` n'est JAMAIS journalisé sans autorisation
  // explicite → omis.

  // Statut optionnel : seul un entier HTTP valide (100-599) est accepté.
  if (opts && opts.status !== undefined) {
    status = resolveStatus(opts.status);
  }

  // Scope validé : non conforme → repli générique sûr (pas de chaîne libre).
  const safeScope = resolveScope(scope);

  const parts = [safeScope];
  if (code) parts.push(`code=${code}`);
  if (status !== null) parts.push(`status=${status}`);
  // Uniquement le code (liste blanche) + statut validé : jamais error.message
  // / error.body / corps brut, jamais de chaîne libre ni de secret.
  console.error(`[payment-error] ${parts.join(" · ")}`);
}
