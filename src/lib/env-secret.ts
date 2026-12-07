// Nettoyage d'une valeur secrète issue de `process.env` — module PUR,
// sans aucune dépendance Node, donc importable par le serveur comme par les
// noyaux partagés (`fazercards`, `g2g`, `reloadly`).
//
// Il vivait dans `nowpayments.ts`, qui importe `node:crypto` : tout module
// important `sanitizeSecret` tirait donc le client HTTP de paiement (et ses
// primitives HMAC) dans le graphe, y compris quand seule la normalisation
// d'un plafond de commande était utilisée.

/** Retire les guillemets/espaces parasites d'une variable d'environnement. */
export function sanitizeSecret(value: string | undefined | null): string {
  let cleaned = (value ?? "").trim();
  while (
    cleaned.length >= 2 &&
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.replace(/\s+/g, "");
}
