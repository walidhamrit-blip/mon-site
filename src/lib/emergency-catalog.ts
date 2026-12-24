/**
 * Chargeur du catalogue statique de secours (snapshot versionné).
 *
 * Le JSON est importé statiquement : il est donc inclus au bundle du
 * serveur de façon fiable sur Vercel (aucune lecture de fichier système
 * au runtime), et sa régénération passe par
 * `npm run catalog:export-static` (voir docs/mode-statique-secours.md).
 *
 * Module SERVEUR uniquement : ne pas importer depuis un composant client.
 * Les composants client reçoivent les fiches déjà nettoyées par props.
 */
import type { DigitalProduct } from "@/lib/digital-types";
import {
  evaluateEmergencySnapshotActivation,
  sanitizeEmergencyCatalog,
  type EmergencyCatalogSnapshot,
} from "@/lib/emergency-static-core";
import snapshotJson from "./emergency-catalog.json";

export {
  isEmergencyStaticMode,
  EMERGENCY_STATIC_MODE_ENV,
  emergencyCacheModeKey,
  evaluateEmergencySnapshotActivation,
  isEmergencyProductionEnv,
} from "@/lib/emergency-static-core";
export type { EmergencyCatalogSnapshot } from "@/lib/emergency-static-core";

let cachedSnapshot: EmergencyCatalogSnapshot | null = null;

/** Snapshot nettoyé (liste blanche stricte), mis en cache module. */
export function getEmergencyCatalogSnapshot(): EmergencyCatalogSnapshot {
  if (!cachedSnapshot) {
    cachedSnapshot = sanitizeEmergencyCatalog(snapshotJson);
  }
  return cachedSnapshot;
}

/**
 * Fiches publiques du snapshot — jamais de brouillon/archivée, jamais de champ interne.
 *
 * Garde-fou production appliqué ici (point de passage unique des deux
 * chemins secours : cache public direct et lecture `digital-store`) :
 * en production, un snapshot qui n'est pas `source: "public-api"` lève une
 * erreur explicite plutôt que de servir un faux catalogue.
 */
export function getEmergencyStaticCatalog(): DigitalProduct[] {
  const snapshot = getEmergencyCatalogSnapshot();
  const activation = evaluateEmergencySnapshotActivation(snapshot);
  if (!activation.ok) {
    throw new Error(
      `[emergency-static] activation refusée en production (source du snapshot : "${snapshot.source}"). Régénérez le catalogue réel avec \`npm run catalog:export-static\` (BASE_URL=<URL publique du site>) avant d'activer NOKHBA_EMERGENCY_STATIC_MODE.`,
    );
  }
  return snapshot.products;
}

/** Date de régénération du snapshot affichée au visiteur (transparence de fraîcheur). */
export function getEmergencyCatalogGeneratedAt(): string | null {
  return getEmergencyCatalogSnapshot().generatedAt;
}
