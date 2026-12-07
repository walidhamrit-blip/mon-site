/**
 * Copie publique du catalogue — LECTURE + SYNCHRONISATION (côté serveur).
 *
 * Deux sources, dans cet ordre :
 *
 *  1. **Synchronisation sécurisée depuis la vitrine de production**
 *     (`GET https://<site>/api/fazercards/catalog`) — la production publie
 *     déjà ce catalogue, sans aucun champ interne (ni coût, ni `offer_id`).
 *     Preview le lit sans clé fournisseur, sans coût d'API et sans accès à la
 *     base de production. Le résultat est gardé en mémoire par instance et
 *     rafraîchi au plus toutes les `PUBLIC_CATALOG_SYNC_TTL_SECONDS`.
 *
 *  2. **Artefact versionné** `public/catalog/fazercards-public-catalog.json`,
 *     produit par `npm run catalog:publish` et relu en lecture seule. C'est le
 *     filet : si la production est injoignable (ou la synchronisation
 *     désactivée), Preview affiche une copie datée et AUDITABLE dans la PR
 *     plutôt que les 8 fiches de démonstration.
 *
 * ── Ce que cette couche ne fait JAMAIS ──
 *   • envoyer un secret (aucun en-tête d'authentification) ;
 *   • appeler une API fournisseur (uniquement la vitrine publique du site) ;
 *   • écrire en base ;
 *   • publier un champ interne : les deux sources repassent par la même
 *     projection en liste blanche (`public-catalog-core.ts`).
 *
 * ── Fraîcheur ──
 * La copie est datée. L'interface et `/api/health` reçoivent sa source, sa
 * date et son état (`aging` / `stale`) : une copie ancienne n'est jamais
 * présentée comme le catalogue du jour.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PUBLIC_CATALOG_FILE,
  artifactFromProductionPayload,
  parsePublicCatalogArtifact,
  publicArtifactToDigital,
  publicCatalogAge,
  publicCatalogCount,
  publicCatalogRejectionReason,
  shouldSyncFromProduction,
  type PublicCatalogArtifact,
} from "@/lib/public-catalog-core";
import type { DigitalProduct } from "@/lib/digital-types";
import { resolveSiteOrigin } from "@/lib/site-identity";

/** Cache mémoire de l'artefact versionné (relu une fois par instance). */
let fileArtifactCache: PublicCatalogArtifact | null | undefined;

/** Dernier instantané obtenu depuis la production (mémoire d'instance). */
let remoteArtifact: PublicCatalogArtifact | null = null;
let lastRemoteSuccess = 0;
let lastRemoteAttempt = 0;
let remoteInflight: Promise<PublicCatalogArtifact | null> | null = null;

/**
 * Origine par défaut de la vitrine de production.
 *
 * Le domaine vit dans `site-identity.ts` (source de vérité, vérifiée par
 * `site-identity.test.mjs`) : on ne le réécrit pas ici.
 */
function defaultProductionOrigin(): string {
  return resolveSiteOrigin();
}

function envValue(name: string): string {
  const env: Record<string, string | undefined> =
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {};
  return String(env[name] ?? "").trim();
}

/** Durée de vie d'un instantané distant (mémoire d'instance), en secondes. */
export function publicCatalogSyncTtlMs(): number {
  const raw = Number(envValue("PUBLIC_CATALOG_SYNC_TTL_SECONDS"));
  const seconds = Number.isFinite(raw) && raw >= 30 ? raw : 1800;
  return Math.round(seconds * 1000);
}

/** Délai d'attente d'une synchronisation distante. */
function publicCatalogSyncTimeoutMs(): number {
  const raw = Number(envValue("PUBLIC_CATALOG_SYNC_TIMEOUT_MS"));
  return Number.isFinite(raw) && raw >= 1000 ? Math.min(15_000, Math.round(raw)) : 7000;
}

/** Durée de mise en quarantaine après un échec (évite de marteler la production). */
function publicCatalogFailureBackoffMs(): number {
  return 5 * 60_000;
}

/**
 * URL de la vitrine publique de production à interroger.
 * `PUBLIC_CATALOG_SOURCE_URL` permet de viser une autre origine (staging,
 * domaine de secours). Refusée si elle n'est pas HTTPS ou si elle porte des
 * identifiants : on ne veut ni secret dans une URL, ni appel en clair.
 */
export function publicCatalogSourceUrl(): string | null {
  const configured = envValue("PUBLIC_CATALOG_SOURCE_URL");
  const candidate = configured || `${defaultProductionOrigin()}/api/fazercards/catalog`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (["localhost", "127.0.0.1", "0.0.0.0", "::1"].includes(parsed.hostname)) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(parsed.hostname)) return null;
  return parsed.toString();
}

/** La synchronisation distante est-elle autorisée sur CET environnement ? */
export function remotePublicCatalogEnabled(): boolean {
  const mode = envValue("PUBLIC_CATALOG_REMOTE_SYNC").toLowerCase();
  if (["0", "off", "false", "no"].includes(mode)) return false;
  const vercelEnv = envValue("VERCEL_ENV").toLowerCase();
  const explicit = ["1", "on", "true", "yes"].includes(mode);
  return explicit || vercelEnv === "preview";
}

function candidatePaths(): string[] {
  // `process.cwd()` est la racine du projet pour `next dev`, `next start`,
  // `next build` ET `node --test` (scripts lancés depuis la racine).
  const root = process.cwd();
  return [
    join(root, "public", "catalog", PUBLIC_CATALOG_FILE),
    // Build « standalone » / monorepo : le fichier peut être copié à côté.
    join(root, "catalog", PUBLIC_CATALOG_FILE),
  ];
}

/**
 * Artefact versionné, ou `null` (absent, illisible, invalide, ou contenant un
 * champ interne). Jamais d'exception : la vitrine dégrade proprement.
 */
export function readPublicCatalogFileArtifact(): PublicCatalogArtifact | null {
  if (fileArtifactCache !== undefined) return fileArtifactCache;
  for (const path of candidatePaths()) {
    try {
      const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
      const parsed = parsePublicCatalogArtifact(raw);
      if (parsed) {
        fileArtifactCache = parsed;
        return parsed;
      }
      console.warn(
        `[catalogue-public] artefact ignoré (forme invalide ou champ interne) : ${path}`,
      );
    } catch (error) {
      // Fichier absent = cas NORMAL en production (le catalogue y est live).
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") {
        console.warn(
          "[catalogue-public] lecture impossible :",
          error instanceof Error ? error.message : error,
        );
      }
    }
  }
  fileArtifactCache = null;
  return null;
}

/** Sélectionne l'instantané distant s'il est plus récent que le fichier. */
function effectiveArtifact(): PublicCatalogArtifact | null {
  const file = readPublicCatalogFileArtifact();
  if (!remoteArtifact) return file;
  if (!file) return remoteArtifact;
  return Date.parse(remoteArtifact.generatedAt) >= Date.parse(file.generatedAt)
    ? remoteArtifact
    : file;
}

/** Instantané déjà en mémoire (aucun appel réseau). */
export function readPublicCatalogArtifact(): PublicCatalogArtifact | null {
  return effectiveArtifact();
}

/**
 * Instantané frais : tente la synchronisation distante si elle est due et
 * autorisée, puis retombe sur l'artefact versionné. Ne lève jamais.
 */
export async function getEffectivePublicCatalog(): Promise<PublicCatalogArtifact | null> {
  const current = effectiveArtifact();
  const now = Date.now();
  const fresh = current && now - lastRemoteSuccess < publicCatalogSyncTtlMs() && remoteArtifact;

  if (
    !fresh &&
    remotePublicCatalogEnabled() &&
    shouldSyncFromProduction({
      supplierConfigured: Boolean(envValue("FAZERCARDS_API_KEY")),
      vercelEnv: envValue("VERCEL_ENV"),
      disabled: !publicCatalogSourceUrl(),
    }) &&
    now - lastRemoteAttempt > publicCatalogFailureBackoffMs()
  ) {
    await syncPublicCatalogFromProduction();
  }
  return effectiveArtifact();
}

/**
 * Synchronise depuis la vitrine de production (vol unique : les requêtes
 * concurrentes partagent la même promesse). Aucun secret transmis.
 */
export function syncPublicCatalogFromProduction(): Promise<PublicCatalogArtifact | null> {
  if (remoteInflight) return remoteInflight;
  lastRemoteAttempt = Date.now();
  const url = publicCatalogSourceUrl();
  if (!url) return Promise.resolve(null);

  remoteInflight = (async () => {
    try {
      const response = await fetch(url, {
        method: "GET",
        // Aucun en-tête d'authentification : la route est publique.
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(publicCatalogSyncTimeoutMs()),
      });
      if (!response.ok) {
        console.warn(`[catalogue-public] vitrine de production : HTTP ${response.status}`);
        return null;
      }
      const payload = (await response.json()) as unknown;
      const artifact = artifactFromProductionPayload(payload);
      if (!artifact) {
        console.warn(
          "[catalogue-public] réponse de production inexploitable — copie versionnée conservée",
        );
        return null;
      }
      // Garde-fou de vraisemblance : une réponse tronquée (budget de temps de
      // la synchro, proxy, restauration en cours côté production) ne doit pas
      // remplacer un instantané plus complet. La référence est le plus complet
      // des artefacts connus — fichier versionné inclus — pour que la
      // protection vaille aussi au démarrage à froid.
      const reference = Math.max(
        publicCatalogCount(remoteArtifact),
        publicCatalogCount(readPublicCatalogFileArtifact()),
      );
      if (publicCatalogRejectionReason(artifact.products.length, reference)) {
        console.warn(
          `[catalogue-public] instantané distant invraisemblable (${artifact.products.length} fiches pour ${reference} connues) — instantané précédent conservé`,
        );
        return remoteArtifact ?? readPublicCatalogFileArtifact();
      }
      remoteArtifact = artifact;
      lastRemoteSuccess = Date.now();
      console.info(
        `[catalogue-public] ${artifact.products.length} fiches synchronisées depuis la vitrine de production (${artifact.generatedAt})`,
      );
      return artifact;
    } catch (error) {
      console.warn(
        "[catalogue-public] synchronisation de production impossible :",
        error instanceof Error ? error.message : error,
      );
      return null;
    } finally {
      remoteInflight = null;
    }
  })();

  return remoteInflight;
}

/** Date de génération de la copie + fraîcheur (jamais `null` si copie absente). */
export function publicCatalogFreshness(now = Date.now()) {
  return publicCatalogAge(effectiveArtifact(), now);
}

/** Catalogue public prêt pour la vitrine (aucun identifiant fournisseur). */
export function getPublicSnapshotCatalog(): {
  products: DigitalProduct[];
  artifact: PublicCatalogArtifact;
} | null {
  const artifact = effectiveArtifact();
  if (!artifact) return null;
  return { products: publicArtifactToDigital(artifact), artifact };
}

/** Variante asynchrone : tente d'abord une synchronisation (Preview). */
export async function getFreshPublicSnapshotCatalog(): Promise<{
  products: DigitalProduct[];
  artifact: PublicCatalogArtifact;
} | null> {
  const artifact = await getEffectivePublicCatalog();
  if (!artifact) return null;
  return { products: publicArtifactToDigital(artifact), artifact };
}

/**
 * État de la source du catalogue PUBLIC, pour l'affichage honnête et
 * `/api/health`. Aucun secret, aucun identifiant fournisseur.
 *
 * L'interface a besoin de trois informations distinctes :
 *   - d'où vient le catalogue (`origin`) ;
 *   - quand il a été produit (`generatedAt`) ;
 *   - s'il est plus assez récent pour être présenté comme à jour (`aging`) ou
 *     franchement périmé (`stale`). On ne présente jamais une copie ancienne
 *     comme le catalogue du jour.
 */
export function publicCatalogSourceState(now = Date.now()): {
  origin: "production-sync" | "file" | "none";
  generatedAt: string | null;
  ageDays: number | null;
  aging: boolean;
  stale: boolean;
} {
  const artifact = effectiveArtifact();
  const age = publicCatalogAge(artifact, now);
  const origin: "production-sync" | "file" | "none" = !artifact
    ? "none"
    : remoteArtifact && artifact === remoteArtifact
      ? "production-sync"
      : "file";
  return {
    origin,
    generatedAt: age.generatedAt,
    ageDays: Number.isFinite(age.days) ? age.days : null,
    aging: artifact ? age.aging : true,
    stale: artifact ? age.stale : true,
  };
}

/**
 * Vide les caches mémoire (tests, outillage). Le fichier n'étant pas modifié à
 * chaud en production, cette fonction existe pour les tests et les scripts.
 */
export function invalidatePublicCatalogCache(): void {
  fileArtifactCache = undefined;
  remoteArtifact = null;
  lastRemoteAttempt = 0;
  lastRemoteSuccess = 0;
  remoteInflight = null;
}
