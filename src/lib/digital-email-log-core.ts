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
  /**
   * Étiquette posée par le mailer à la source : `true` = refus explicite
   * et vérifiable du fournisseur (HTTP 4xx, SMTP 5xx) ; `false` =
   * issue ambiguë (HTTP 5xx, transport, configuration absente).
   * Absent = résultat historique/simulé sans étiquette, repli sur le
   * texte d'erreur (voir `errorTextIsExplicitRefusal`).
   */
  providerRefused?: boolean;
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
 * - `"accepted"` : acceptation confirmée par le fournisseur (verdict
 *   `ok`, ou `emailSentAt` sans erreur enregistrée) ;
 * - `"refused"` : **refus explicite et vérifiable** du fournisseur
 *   (HTTP 4xx, SMTP 5xx) — jamais une simple déduction depuis `ok:false` ;
 * - `"unknown"` : résultat ambigu ou absent — HTTP 5xx, timeout, erreur
 *   réseau/connexion interrompue, fournisseur/clé absents, tentative
 *   non faite ou non journalisée. Ne doit être présenté ni comme un
 *   refus confirmé, ni comme un envoi réussi.
 */
export type DigitalDeliveryEmailStatus = "accepted" | "refused" | "unknown";

/**
 * Le texte d'erreur prouve-t-il un refus explicite ? Repli pour les
 * résultats sans étiquette `providerRefused` (historiques, simulés) et
 * pour les motifs enregistrés (`"resend : HTTP 403 — …"`).
 *
 * - HTTP 4xx : refus déterministe de l'API → explicite ;
 * - HTTP 5xx : panne/ambiguïté fournisseur → jamais un refus certain ;
 * - SMTP 5xx en tête du texte (après préfixe fournisseur éventuel) :
 *   refus permanent explicite ; SMTP 4xx : différé temporaire, donc
 *   inconnu ;
 * - tout le reste (timeout, `fetch failed`, `ECONNRESET`, DNS,
 *   configuration absente…) ne prouve rien → inconnu.
 */
function errorTextIsExplicitRefusal(error: string | undefined): boolean {
  const text = (error ?? "").trim();
  if (!text) return false;
  const http = /HTTP\s+(\d{3})\b/.exec(text);
  if (http) {
    const status = Number(http[1]);
    return status >= 400 && status < 500;
  }
  const afterPrefix = text.includes(" : ")
    ? text.slice(text.indexOf(" : ") + 3).trim()
    : text;
  return /^5\d\d\b/.test(afterPrefix);
}

/** Verdict à partir du résultat direct du fournisseur. */
export function deliveryEmailStatusFromResult(
  result: DigitalEmailResult | null | undefined,
): DigitalDeliveryEmailStatus {
  if (!result) return "unknown";
  if (result.ok) return "accepted";
  // L'étiquette posée par le mailer à la source prime : `false` couvre
  // les issues ambiguës (transport, 5xx, configuration) qu'un simple
  // `ok:false` présentait à tort comme des refus confirmés.
  if (result.providerRefused === true) return "refused";
  if (result.providerRefused === false) return "unknown";
  return errorTextIsExplicitRefusal(result.error) ? "refused" : "unknown";
}

/**
 * Détail d'échec d'une alerte e-mail administrateur, pour journalisation
 * par les appelants (D4) : verdict D3 + fournisseur + motif. `null`
 * quand l'envoi est accepté ou sans résultat (rien à signaler). Un
 * échec ambigu (transport, HTTP 5xx, fournisseur absent) reste libellé
 * `unknown` — jamais présenté comme un refus confirmé du fournisseur.
 */
export function adminNoticeFailureDetail(
  result: DigitalEmailResult | null | undefined,
): string | null {
  if (!result || result.ok) return null;
  const verdict = deliveryEmailStatusFromResult(result);
  const provider = result.provider?.trim() || "?";
  const error = result.error?.trim() || "échec d'envoi";
  return `${verdict} (${provider}) : ${error}`;
}

/**
 * Verdict à partir de l'état enregistré sur la commande. Un motif
 * d'échec prime sur tout horodatage antérieur (même sémantique que
 * `digitalEmailOutcomePatch` : le dernier verdict fait foi) — mais seul
 * un motif **explicitement** probant (HTTP 4xx / SMTP 5xx dans le texte
 * stocké) vaut refus ; un échec ambigu enregistré reste inconnu.
 */
export function deliveryEmailStatusFromRecord(
  record: { emailSentAt?: unknown; emailLastError?: unknown } | null | undefined,
): DigitalDeliveryEmailStatus {
  if (!record) return "unknown";
  if (typeof record.emailLastError === "string" && record.emailLastError.trim()) {
    return errorTextIsExplicitRefusal(record.emailLastError) ? "refused" : "unknown";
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
