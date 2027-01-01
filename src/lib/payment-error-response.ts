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
 *  - `opts.status` accepte UNIQUEMENT un nombre entier (statut HTTP). Une
 *    chaîne libre n'est JAMAIS acceptée ni concaténée dans le log.
 *  - Les codes d'erreur génériques (`error.code`) sont validés par une
 *    expression stricte (`^[a-z][a-z0-9_]*$`) et une longueur maximale
 *    avant journalisation : un code contenant une URL, un jeton ou une
 *    chaîne arbitraire ne peut JAMAIS apparaître dans les logs.
 *
 * Le corps brut de la réponse fournisseur (`error.message` / `error.body`)
 * n'est JAMAIS journalisé. Aucune URL interne, jeton, information personnelle
 * ou chaîne de connexion n'est exposé.
 */

/** Code d'erreur valide : minuscule, chiffres, tirets bas, longueur limitée. */
const CODE_PATTERN = /^[a-z][a-z0-9_]*$/;
const CODE_MAX_LENGTH = 64;

function isSafeCode(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= CODE_MAX_LENGTH &&
    CODE_PATTERN.test(value)
  );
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
    // chaîne libre, URL, jeton ni caractère arbitraire).
    const candidate = error as unknown as { code?: unknown };
    if (isSafeCode(candidate.code)) {
      code = candidate.code;
    }
  }

  // Statut optionnel : seul un entier est accepté (pas de chaîne libre).
  if (opts && typeof opts.status === "number" && Number.isInteger(opts.status)) {
    status = opts.status;
  }

  const parts = [scope];
  if (code) parts.push(`code=${code}`);
  if (status !== null) parts.push(`status=${status}`);
  // Uniquement le code validé + statut entier : jamais error.message /
  // error.body / corps brut, jamais de chaîne libre.
  console.error(`[payment-error] ${parts.join(" · ")}`);
}
