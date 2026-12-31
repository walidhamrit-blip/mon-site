/**
 * Règle de sécurité : aucun achat inférieur à 5 USD.
 *
 * Variable : `MIN_PURCHASE_USD` (Railway). Elle peut RELEVER le minimum, jamais
 * l'abaisser :
 *  - absente, vide, non numérique, non finie ou ≤ 0 → 5 USD ;
 *  - valeur < 5 (ex. 1, 4, 4.99) → 5 USD ;
 *  - valeur = 5 → 5 USD ;
 *  - valeur > 5 (ex. 7.5) → 7.5 USD.
 *
 * Tolérance d'arrondi (`belowPurchaseMinimum`) : un total est refusé s'il est
 * strictement inférieur au minimum, à 1e-6 USD près. Cette tolérance ne couvre
 * que le bruit de virgule flottante : les montants étant arrondis au cent, un
 * total réel de 4,99 $ est refusé, et 4,9999995 $ (bruit d'arrondi) est accepté
 * comme 5 $. Un total non fini (NaN, ±Infini) est toujours refusé.
 *
 * Ce minimum s'ajoute aux autres minimums (1,50 USDT, minimum FazerCards,
 * minimum carte) : le plus élevé s'applique. Module pur, sans base ni réseau.
 */
export const PURCHASE_MINIMUM_ENV = "MIN_PURCHASE_USD";
export const DEFAULT_PURCHASE_MINIMUM_USD = 5;
/** Plancher incompressible : aucune configuration ne descend sous cette valeur. */
export const PURCHASE_MINIMUM_FLOOR_USD = 5;
/** Tolérance de virgule flottante (en USD), voir l'en-tête. */
export const PURCHASE_MINIMUM_ROUNDING_TOLERANCE_USD = 1e-6;

export function purchaseMinimumUsd(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[PURCHASE_MINIMUM_ENV]?.trim();
  if (!raw) return DEFAULT_PURCHASE_MINIMUM_USD;
  const value = Number(raw.replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_PURCHASE_MINIMUM_USD;
  return Math.max(PURCHASE_MINIMUM_FLOOR_USD, value);
}

/** Vrai si le total est sous le minimum (tolérance d'arrondi, voir l'en-tête). */
export function belowPurchaseMinimum(totalUsd: number, minUsd: number = purchaseMinimumUsd()): boolean {
  if (!Number.isFinite(totalUsd)) return true;
  return totalUsd + PURCHASE_MINIMUM_ROUNDING_TOLERANCE_USD < minUsd;
}

export function purchaseMinimumMessage(minUsd: number = purchaseMinimumUsd()): string {
  return `Montant minimum d'achat : ${minUsd.toFixed(2)} $. Augmentez votre commande pour continuer.`;
}
