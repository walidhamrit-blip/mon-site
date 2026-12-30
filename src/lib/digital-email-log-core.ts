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
