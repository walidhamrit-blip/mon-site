/**
 * Règle de sécurité : aucun achat inférieur à un montant minimum en USD.
 *
 * Lu depuis la variable `MIN_PURCHASE_USD` (Railway). Garde-fous :
 *  - variable absente, vide, non numérique ou ≤ 0 : le défaut sûr (5 USD)
 *    s'applique. Une variable perdue ne rouvre donc pas les petits achats ;
 *  - ce minimum s'ajoute aux autres minimums (1,50 USDT, minimum FazerCards,
 *    minimum carte) : le plus élevé gagne toujours.
 *
 * Module pur (aucune base, aucun appel réseau) : testable sans serveur.
 */
export const PURCHASE_MINIMUM_ENV = "MIN_PURCHASE_USD";
export const DEFAULT_PURCHASE_MINIMUM_USD = 5;

export function purchaseMinimumUsd(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[PURCHASE_MINIMUM_ENV]?.trim();
  if (!raw) return DEFAULT_PURCHASE_MINIMUM_USD;
  const value = Number(raw.replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_PURCHASE_MINIMUM_USD;
  return value;
}

/** Vrai si le montant est sous le minimum (tolérance d'arrondi de 1e-6). */
export function belowPurchaseMinimum(totalUsd: number, minUsd: number = purchaseMinimumUsd()): boolean {
  if (!Number.isFinite(totalUsd)) return true;
  return totalUsd + 1e-6 < minUsd;
}

export function purchaseMinimumMessage(minUsd: number = purchaseMinimumUsd()): string {
  return `Montant minimum d'achat : ${minUsd.toFixed(2)} $. Augmentez votre commande pour continuer.`;
}
