// Erreur de la passerelle PayGate — LOGIQUE PURE.
//
// Extrait de `src/lib/paygate.ts` : cette classe n'importe RIEN de Drizzle,
// de Next ni de la base. Elle est donc exécutable par `node --test`, ce qui
// permet de tester le masquage des détails de fournisseur sans déclencher
// de connexion réelle.
//
// `paygate.ts` ré-exporte `PayGateError` / `isPayGateError` : aucun
// appelant existant ne change.

/** Erreur de la passerelle PayGate : porte un code stable et un statut HTTP. */
export class PayGateError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "PayGateError";
    this.code = code;
    this.status = status;
  }
}

export function isPayGateError(error: unknown): error is PayGateError {
  return error instanceof PayGateError;
}
