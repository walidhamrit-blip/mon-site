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
 * expurgée : seuls le code stable et le statut HTTP sont conservés.
 *
 * Interface verrouillée :
 *  - `opts.status` accepte UNIQUEMENT un entier HTTP valide (100-599). Une
 *    chaîne libre, un nombre hors intervalle ou un flottant n'est JAMAIS
 *    accepté ni concaténé dans le log.
 *  - Les codes d'erreur génériques (`error.code`) sont validés par une
 *    expression stricte (lettres, chiffres, `_`, `-`, `.`) et une longueur
 *    maximale avant journalisation : un code contenant une URL, un jeton,
 *    une chaîne PostgreSQL ou du texte arbitraire ne peut JAMAIS apparaître
 *    dans les logs.
 *  - Le `scope` est validé de la même manière (identifiant court) : un
 *    scope non conforme est remplacé par un scope générique sûr.
 *
 * Le corps brut de la réponse fournisseur (`error.message` / `error.body`)
 * n'est JAMAIS journalisé. Aucune URL interne, jeton, information personnelle
 * ou chaîne de connexion n'est exposé.
 */

/** Code d'erreur valide : lettres, chiffres, `_`, `-`, `.` ; longueur limitée. */
const CODE_PATTERN = /^[a-zA-Z0-9_.-]+$/;
const CODE_MAX_LENGTH = 64;

/** Scope de log valide : identifiant court, longueur limitée. */
const SCOPE_PATTERN = /^[a-zA-Z0-9_.-]+$/;
const SCOPE_MAX_LENGTH = 128;
/** Scope générique sûr utilisé quand le scope transmis n'est pas conforme. */
const SAFE_SCOPE_FALLBACK = "unknown";

/** Statut HTTP valide : entier entre 100 et 599. */
const MIN_HTTP_STATUS = 100;
const MAX_HTTP_STATUS = 599;

function isSafeCode(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= CODE_MAX_LENGTH &&
    CODE_PATTERN.test(value)
  );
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
    code = "nowpayments_error";
    status = error.status;
  } else if (isPayGateError(error)) {
    code = error.code;
    status = error.status;
  } else if (error instanceof Error) {
    // Code générique : validé strictement avant journalisation (pas de
    // chaîne libre, URL, jeton, chaîne PostgreSQL ni caractère arbitraire).
    const candidate = error as unknown as { code?: unknown };
    if (isSafeCode(candidate.code)) {
      code = candidate.code;
    }
  }

  // Statut optionnel : seul un entier HTTP valide (100-599) est accepté.
  if (opts && opts.status !== undefined) {
    status = resolveStatus(opts.status);
  }

  // Scope validé : non conforme → repli générique sûr (pas de chaîne libre).
  const safeScope = resolveScope(scope);

  const parts = [safeScope];
  if (code) parts.push(`code=${code}`);
  if (status !== null) parts.push(`status=${status}`);
  // Uniquement le code validé + statut entier : jamais error.message /
  // error.body / corps brut, jamais de chaîne libre.
  console.error(`[payment-error] ${parts.join(" · ")}`);
}
