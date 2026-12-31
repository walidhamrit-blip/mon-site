/**
 * Rattrapage d'une instance froide sans copie du catalogue fournisseur
 * (module PUR : utilisé par `fazercards-catalog.ts` et par les tests
 * `node --test`).
 *
 * Constat de production du 05/12/2026 : `/codes` rendait les 11 fiches de
 * démonstration pendant que `/api/digital/products`, exécutée par une
 * instance déjà hydratée (copie en mémoire), renvoyait 1087 produits.
 * Une instance neuve lit la copie persistée en base ; si cette lecture
 * échoue (ligne absente, base momentanément muette), `getFazercardsCatalog`
 * levait immédiatement et la vitrine affichait son repli historique — puis
 * le mettait en cache partagé comme un catalogue sain.
 *
 * Le dernier recours est donc une resynchronisation COURTE et bornée, qui
 * permet à l'instance de s'auto-hydrater au lieu de servir un catalogue
 * vide. Elle reste throttlée (une tentative au plus toutes les demi-périodes
 * de cache, comme le rafraîchissement d'arrière-plan) et dédoublonnée par
 * `catalogInflight` côté appelant.
 */

/** Budget par défaut du rattrapage : court, une page reste rapide. */
export const COLD_START_RESYNC_BUDGET_MS = 8000;

/**
 * Budget effectif du rattrapage : par défaut borné à 8 s ; un budget
 * explicite plus petit est respecté (test, cron), un plus grand est borné
 * — le rattrapage ne doit jamais approcher `maxDuration` du rendu.
 */
export function coldStartResyncBudget(timeBudgetMs?: number): number {
  if (timeBudgetMs === undefined) return COLD_START_RESYNC_BUDGET_MS;
  return Math.max(1000, Math.min(timeBudgetMs, COLD_START_RESYNC_BUDGET_MS));
}

/**
 * Faut-il tenter le rattrapage maintenant ? Même throttle que le
 * rafraîchissement d'arrière-plan : au plus une tentative toutes les
 * demi-périodes de cache, et jamais si une synchro est déjà en vol.
 */
export function shouldAttemptColdStartResync(options: {
  inflight: boolean;
  lastRefreshAttempt: number;
  now: number;
  ttlMs: number;
}): boolean {
  if (options.inflight) return false;
  return options.now - options.lastRefreshAttempt >= options.ttlMs / 2;
}
