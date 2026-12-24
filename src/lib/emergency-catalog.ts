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

/** Fiches publiques du snapshot — jamais de brouillon/archivée, jamais de champ interne. */
export function getEmergencyStaticCatalog(): DigitalProduct[] {
  return getEmergencyCatalogSnapshot().products;
}

/** Date de régénération du snapshot affichée au visiteur (transparence de fraîcheur). */
export function getEmergencyCatalogGeneratedAt(): string | null {
  return getEmergencyCatalogSnapshot().generatedAt;
}
