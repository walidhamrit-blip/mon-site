// Logique pure du journal e-mail de livraison digitale — sans base de
// données, directement testable (`scripts/mail-diagnostics.test.mjs`).
//
// Contrat (D2) : le patch produit ici est le **dernier verdict** de
// l'e-mail de livraison effective (codes, recharge livrée, confirmation
// hors système). Il ne doit jamais recevoir l'e-mail « code en cours »
// (`sendDigitalCodePendingEmail`), qui ne contient aucun code : son
// acceptation ne prouve pas que les codes ont été envoyés.
//
//   • succès → `emailSentAt` horodaté, erreur effacée ;
//   • échec  → `emailSentAt`/`emailProviderId` effacés et motif conservé.
//     Un échec écrase donc tout horodatage antérieur : il ne peut jamais
//     être relu comme une livraison e-mail réussie, même si un envoi
//     précédent (ou un ancien e-mail « code en cours » journalisé par
//     erreur) avait posé une date.

export interface DigitalEmailResult {
  ok: boolean;
  provider?: string;
  id?: string;
  error?: string;
}

export interface DigitalEmailOutcomePatch {
  emailSentAt: Date | null;
  emailProviderId: string | null;
  emailLastError: string | null;
}

/**
 * Verdict réel de l'e-mail de livraison, tel que les messages admin
 * doivent le présenter (D3) :
 *
 * - `"accepted"` : le fournisseur a accepté le message (preuve : verdict
 *   `ok` du fournisseur, ou `emailSentAt` sans erreur enregistrée) ;
 * - `"refused"` : le fournisseur a refusé l'envoi (verdict `ok:false`,
 *   ou dernier motif d'échec enregistré) ;
 * - `"unknown"` : aucun verdict vérifiable (tentative non faite ou non
 *   journalisée). Ne doit jamais être présenté comme un envoi réussi.
 */
export type DigitalDeliveryEmailStatus = "accepted" | "refused" | "unknown";

/** Verdict à partir du résultat direct du fournisseur. */
export function deliveryEmailStatusFromResult(
  result: DigitalEmailResult | null | undefined,
): DigitalDeliveryEmailStatus {
  if (!result) return "unknown";
  return result.ok ? "accepted" : "refused";
}

/**
 * Verdict à partir de l'état enregistré sur la commande. Un motif
 * d'échec prime sur tout horodatage antérieur (même sémantique que
 * `digitalEmailOutcomePatch` : le dernier verdict fait foi).
 */
export function deliveryEmailStatusFromRecord(
  record: { emailSentAt?: unknown; emailLastError?: unknown } | null | undefined,
): DigitalDeliveryEmailStatus {
  if (!record) return "unknown";
  if (typeof record.emailLastError === "string" && record.emailLastError.trim()) {
    return "refused";
  }
  const sentAt = record.emailSentAt;
  if (sentAt instanceof Date || (typeof sentAt === "string" && sentAt.trim())) {
    return "accepted";
  }
  return "unknown";
}

/**
 * Formule admin pour un verdict e-mail. Ne dit jamais « le client a
 * reçu » : `"accepted"` signifie seulement accepté par le fournisseur.
 */
export function deliveryEmailStatusClause(
  status: DigitalDeliveryEmailStatus | undefined,
  error?: string,
): string {
  switch (status) {
    case "accepted":
      return "e-mail accepté par le fournisseur";
    case "refused":
      return `e-mail refusé par le fournisseur${error?.trim() ? ` (${error.trim()})` : ""}`;
    default:
      return "résultat de l'envoi de l'e-mail inconnu (non vérifiable)";
  }
}

/**
 * Traduit le verdict du fournisseur en patch de la ligne commande.
 * `sentAt` est injectable pour les tests (aucune horloge réelle requise).
 */
export function digitalEmailOutcomePatch(
  result: DigitalEmailResult,
  sentAt: Date = new Date(),
): DigitalEmailOutcomePatch {
  if (result.ok) {
    return {
      emailSentAt: sentAt,
      emailProviderId: result.id ?? null,
      emailLastError: null,
    };
  }
  return {
    emailSentAt: null,
    emailProviderId: null,
    emailLastError: `${result.provider ?? "mail"} : ${result.error ?? "échec inconnu"}`.slice(
      0,
      500,
    ),
  };
}
