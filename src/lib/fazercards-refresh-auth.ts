// Garde du rafraîchissement manuel du catalogue FazerCards — logique PURE.
//
// `GET /api/fazercards/catalog?refresh=1` déclenche une synchronisation
// complète (un appel fournisseur par catégorie, écriture en base). Seul un
// appelant AUTORISÉ peut la déclencher : porteur de `CRON_SECRET` (en-tête
// `Authorization: Bearer`) ou administrateur authentifié.
//
// Invariant de sécurité (vérifié par les tests) :
//   force === refreshRequested && authorized
// L'autorisation est calculée par l'appelant SANS dépendre du paramètre
// `refresh` : la demande de l'utilisateur ne peut donc pas conditionner la
// vérification elle-même. Elle ne fait que choisir entre lecture et synchro,
// et une synchro exige toujours `authorized === true`.
//
// Lecture publique (sans `refresh=1`) : jamais de synchro (`noSync`).
//
// Module sans dépendance Next (testable par `node --test`).

export interface FazercardsCatalogReadPlan {
  /** `true` : la requête demande une resynchronisation forcée. */
  refreshRequested: boolean;
  /** `true` : répondre 401 (refresh demandé sans autorisation). */
  reject: boolean;
  /** Paramètre `force` à transmettre au catalogue : vrai SEULEMENT si autorisé. */
  force: boolean;
  /** Paramètre `noSync` : vrai dès que la synchro n'est pas autorisée. */
  noSync: boolean;
}

/**
 * Décide de la conduite à tenir pour une requête de catalogue.
 *
 * @param refreshRequested vrai si le paramètre `refresh` vaut `1`
 * @param authorized vrai si l'appelant possède `CRON_SECRET` valide ou une
 *   session administrateur valide. Doit être calculé par l'appelant
 *   indépendamment de `refreshRequested`.
 */
export function planFazercardsCatalogRead(
  refreshRequested: boolean,
  authorized: boolean,
): FazercardsCatalogReadPlan {
  const force = refreshRequested && authorized;
  return {
    refreshRequested,
    reject: refreshRequested && !authorized,
    force,
    noSync: !force,
  };
}

/** Valeur du paramètre `refresh` qui demande une synchro (stricte : `1`). */
export function isRefreshRequested(refreshParam: string | null): boolean {
  return refreshParam === "1";
}
