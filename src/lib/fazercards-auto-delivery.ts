/**
 * Coupe-circuit de la livraison automatique FazerCards (`FAZERCARDS_AUTO_DELIVERY`).
 *
 * Module VOLONTAIREMENT sans aucune dépendance (pas de `process.env`, pas de
 * `@/`, pas de réseau) pour rester directement testable par `node --test`
 * (comme `g2g-fulfilment-core.ts`).
 *
 * Comportement par défaut : **activée** (livraison automatique historique).
 * Laisser la variable non définie ne change donc rien en production.
 *
 * Pour **couper le mode** — interdire tout achat fournisseur automatique chez
 * FazerCards jusqu'à ce qu'un humain confirme le paiement (livraison manuelle
 * uniquement) — positionner `FAZERCARDS_AUTO_DELIVERY=0` (ou `off` / `false`).
 *
 * Le coupe-circuit ne s'arme QUE sur une valeur explicite de désactivation :
 * on ne casse pas la production existante par accident. Une décision humaine
 * explicite (administrateur qui relance la livraison, ou validation d'une
 * carte téléphonique / d'un paiement manuel déjà vérifiée) le contourne — la
 * file de livraison (cron) et l'IPN, eux, restent bloqués.
 *
 * ⚠️ Fail-closed par construction : si le présent indicateur est `false`,
 * `deliverPaidFazercardsOrder` bascule la commande en revue manuelle sans
 * jamais déclencher d'achat fournisseur.
 */

/** Valeurs (insensibles à la casse) qui désarment le coupe-circuit. */
const DISABLED_VALUES = new Set(["0", "off", "false", "no"]);

/**
 * Lit l'état du coupe-circuit de livraison automatique FazerCards.
 *
 * @returns `true` si la livraison automatique est autorisée (défaut),
 *          `false` si elle est explicitement coupée.
 */
export function fazercardsAutoDeliveryEnabled(
  raw: string | undefined | null,
): boolean {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "") return true; // défaut : automatique activée
  return !DISABLED_VALUES.has(value);
}
