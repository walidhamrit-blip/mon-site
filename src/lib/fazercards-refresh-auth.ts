// Garde du rafraîchissement manuel du catalogue FazerCards — logique PURE.
//
// La synchronisation FazerCards (un appel fournisseur par catégorie, écriture
// en base) n'est déclenchable QUE par `POST /api/fazercards/catalog`, jamais
// par GET. Deux preuves sont acceptées, indépendantes :
//
//  1. `CRON_SECRET` en en-tête `Authorization: Bearer` (automatisation). Un
//     en-tête personnalisé n'est jamais envoyé automatiquement par un
//     navigateur : pas de risque CSRF.
//  2. une session administrateur valide ET une origine vérifiée
//     (`Origin`/`Referer` du même site, `enforceSameOrigin`). La session seule
//     ne suffit pas : c'est le cookie que le navigateur envoie automatiquement,
//     donc la protection CSRF repose sur la vérification d'origine.
//
// Une origine EXPLICITEMENT étrangère (Origin/Referer d'un autre site) est
// refusée en 403 quelle que soit la preuve présentée : aucun appelant légitime
// (cron serveur à serveur) n'en envoie, et un navigateur en envoie une en
// cross-site. Une session valide sans preuve d'origine reçoit 403, le reste 401.
//
// Module sans dépendance Next (testable par `node --test`) : les appelants
// fournissent les verdicts déjà calculés.

export interface CatalogRefreshEvidence {
  /** `CRON_SECRET` valide présenté en Bearer. */
  cronSecret: boolean;
  /** Session administrateur valide (cookie). */
  adminSession: boolean;
  /** Origine/Referer de même site (vérification CSRF). */
  sameOrigin: boolean;
  /** Origine/Referer explicitement étrangère au site : refus prioritaire. */
  foreignOrigin: boolean;
}

export type CatalogRefreshDecision =
  | { allowed: true; via: "cron-secret" | "admin-session" }
  | { allowed: false; status: 401 | 403; error: "unauthorized" | "csrf_rejected" };

/**
 * Décide si une demande de synchronisation manuelle est autorisée.
 *
 * Invariant (vérifié par les tests) : `allowed` ⇔ NOT `foreignOrigin` ET
 * (`cronSecret` OU (`adminSession` ET `sameOrigin`)). Aucune autre combinaison
 * n'ouvre la synchro.
 */
export function decideCatalogRefresh(evidence: CatalogRefreshEvidence): CatalogRefreshDecision {
  if (evidence.foreignOrigin) return { allowed: false, status: 403, error: "csrf_rejected" };
  if (evidence.cronSecret) return { allowed: true, via: "cron-secret" };
  if (evidence.adminSession && evidence.sameOrigin) {
    return { allowed: true, via: "admin-session" };
  }
  if (evidence.adminSession) {
    return { allowed: false, status: 403, error: "csrf_rejected" };
  }
  return { allowed: false, status: 401, error: "unauthorized" };
}
