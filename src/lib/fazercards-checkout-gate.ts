/**
 * Garde-fou de fraîcheur de la caisse FazerCards (Web et Telegram).
 *
 * Règle : une commande n'est créée qu'à partir d'une copie du catalogue de
 * moins de `maxAgeMs` (par défaut 24 h, `FAZERCARDS_CATALOG_MAX_STALE_MINUTES`).
 * Au-delà, la caisse refuse AVANT toute création de commande ou de paiement.
 *
 * - Ce seuil n'est PAS le TTL de cache (10 min) : le TTL ne déclenche qu'une
 *   relecture de la base, jamais un refus.
 * - Exactement `maxAgeMs` est accepté ; seulement au-delà, c'est un refus.
 * - Aucun appel fournisseur n'est fait pour contourner ce refus : seul le cron
 *   ou le POST administrateur peuvent rafraîchir la copie.
 * - Le catalogue PUBLIC (pages, API de lecture) continue d'afficher la copie
 *   périmée ; seul le paiement est bloqué.
 *
 * Module sans dépendance (ni base, ni fournisseur) pour rester testable.
 */

export type CheckoutGateRefusalCode = "catalog_stale" | "catalog_unavailable";

export interface CheckoutGateRefusal {
  code: CheckoutGateRefusalCode;
  status: 503;
  message: string;
}

export function checkoutCatalogGate(
  fetchedAt: string | number | null | undefined,
  maxAgeMs: number,
  now: number = Date.now(),
): CheckoutGateRefusal | null {
  const at =
    typeof fetchedAt === "number"
      ? fetchedAt
      : typeof fetchedAt === "string"
        ? Date.parse(fetchedAt)
        : Number.NaN;
  if (!Number.isFinite(at)) {
    return {
      code: "catalog_unavailable",
      status: 503,
      message: "Catalogue indisponible : date de la copie inconnue. Commande refusée.",
    };
  }
  if (now - at > maxAgeMs) {
    return {
      code: "catalog_stale",
      status: 503,
      message:
        "Catalogue trop ancien pour vendre : la copie des prix dépasse la limite de fraîcheur. Commande refusée.",
    };
  }
  return null;
}
