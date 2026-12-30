// Garde du rafraîchissement manuel du catalogue FazerCards — logique PURE.
//
// `GET /api/fazercards/catalog?refresh=1` déclenche une synchronisation
// complète (un appel fournisseur par catégorie, écriture en base). Avant ce
// module, la route l'exécutait sans aucun contrôle.
//
// Règles :
//  - lecture normale (sans `refresh=1`) : publique, jamais de synchro
//    déclenchée par l'appelant (`noSync`) ;
//  - `refresh=1` : autorisé uniquement pour un appelant automatisé porteur de
//    `CRON_SECRET` (en-tête `Authorization: Bearer`) ou pour une session
//    administrateur authentifiée. Sinon : 401, aucune synchro.
//
// Module sans dépendance Next (testable par `node --test`) : les appelants
// fournissent les deux verdicts d'authentification déjà calculés.

export interface FazercardsCatalogReadPlan {
  /** `true` : la requête demande une resynchronisation forcée. */
  refreshRequested: boolean;
  /** `true` : l'appelant a le droit de déclencher la synchro. */
  refreshAllowed: boolean;
  /** `true` : répondre 401 (refresh demandé sans autorisation). */
  reject: boolean;
  /** Paramètre `force` à transmettre au catalogue. */
  force: boolean;
  /** Paramètre `noSync` à transmettre : vrai dès que la synchro n'est pas autorisée. */
  noSync: boolean;
}

/**
 * Décide de la conduite à tenir pour une requête de catalogue.
 *
 * @param refreshParam valeur brute du paramètre `refresh` (ou null)
 * @param auth verdicts d'authentification, calculés par la route :
 *   - `cronSecret` : `hasCronSecret(req)` (Bearer CRON_SECRET valide) ;
 *   - `admin` : `isAdminAuthenticated()` (session administrateur valide).
 */
export function planFazercardsCatalogRead(
  refreshParam: string | null,
  auth: { cronSecret: boolean; admin: boolean },
): FazercardsCatalogReadPlan {
  const refreshRequested = refreshParam === "1";
  if (!refreshRequested) {
    return {
      refreshRequested: false,
      refreshAllowed: false,
      reject: false,
      force: false,
      noSync: true,
    };
  }
  const refreshAllowed = auth.cronSecret || auth.admin;
  return {
    refreshRequested: true,
    refreshAllowed,
    reject: !refreshAllowed,
    force: refreshAllowed,
    // Une synchro n'est jamais déclenchée sans autorisation explicite.
    noSync: !refreshAllowed,
  };
}
