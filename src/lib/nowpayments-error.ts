// Erreur de la passerelle NOWPayments — LOGIQUE PURE.
//
// Extrait de `src/lib/nowpayments.ts` : cette classe n'importe RIEN de Drizzle,
// de Next ni de la base. Elle est donc exécutable par `node --test`, ce qui
// permet de tester le masquage des détails de fournisseur sans déclencher
// de connexion réelle.
//
// `nowpayments.ts` ré-exporte `NowPaymentsError` / `isNowPaymentsError` :
// aucun appelant existant ne change.

/**
 * Erreur NOWPayments enrichie : porte le code HTTP et le corps brut
 * renvoyé par la passerelle.
 *
 * Le `body` (corps brut) et le `message` (qui peut contenir un fragment du
 * corps) ne doivent JAMAIS être journalisés tels quels ni exposés au client.
 * Seuls `status` et un code stable sont utilisables en surface.
 */
export class NowPaymentsError extends Error {
  /** Code HTTP renvoyé par NOWPayments (null = erreur réseau/timeout). */
  readonly status: number | null;
  /** Corps brut de la réponse NOWPayments (le message d'erreur réel). */
  readonly body: string;

  constructor(message: string, status: number | null, body = "") {
    super(message);
    this.name = "NowPaymentsError";
    this.status = status;
    this.body = body;
  }
}

export function isNowPaymentsError(error: unknown): error is NowPaymentsError {
  return error instanceof NowPaymentsError;
}
