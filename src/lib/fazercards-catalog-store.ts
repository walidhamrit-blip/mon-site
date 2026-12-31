// Persistance du catalogue FazerCards — côté serveur uniquement.
//
// Pourquoi une base et pas seulement un cache mémoire : une
// synchronisation complète coûte UN appel HTTP par catégorie (~123 pour le
// catalogue actuel). Dans une fonction serverless, cela dépasse le temps
// d'exécution autorisé : la page expirait et retombait silencieusement sur
// le catalogue historique (ou renvoyait une erreur 500).
//
// Le catalogue synchronisé est donc stocké dans la table `settings`
// (clé/valeur JSON, déjà présente — aucune migration). Le rendu des pages
// lit cette copie en une requête : rapide, stable, et partagée par toutes
// les instances. Le rafraîchissement est fait par un cron
// (`/api/cron/fazercards-catalog`) et, à défaut, à la demande.

import { eq } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { settings } from "@/db/schema";
import {
  matchesPinnedId,
  publicCatalogMax,
  publicCatalogPinnedIds,
  windowCatalogByDemand,
} from "@/lib/catalog-window-core";
import { readProductDemandCounts } from "@/lib/product-demand";
import type { FazercardsRotation, FazercardsSyncResult } from "@/lib/fazercards-catalog";

/** Clé de la ligne `settings` qui porte le catalogue. */
export const FAZERCARDS_CATALOG_SETTING_KEY = "fazercards:catalog";

/** Catalogue persisté : le résultat de synchro + son horodatage. */
export interface StoredFazercardsCatalog {
  result: FazercardsSyncResult;
  /** Date de la synchronisation qui a produit ce catalogue. */
  fetchedAt: number;
  /** Position de rotation à reprendre (fenêtre glissante de synchro). */
  rotation: FazercardsRotation;
}

/** Rotation relue depuis la base (donnée non fiable) : zéros par défaut. */
function parseRotation(value: unknown): FazercardsRotation {
  const raw = (value ?? {}) as Record<string, unknown>;
  const toIndex = (input: unknown): number => {
    const parsed = Number(input);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  };
  return {
    topups: toIndex(raw.topups),
    giftcards: toIndex(raw.giftcards),
    gamekeys: toIndex(raw.gamekeys),
  };
}

/** Valide la forme minimale relue depuis la base (donnée non fiable). */
function parseStored(value: unknown): StoredFazercardsCatalog | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as {
    products?: unknown;
    errors?: unknown;
    fetchedAt?: unknown;
    rotation?: unknown;
  };
  if (!Array.isArray(raw.products) || raw.products.length === 0) return null;
  const fetchedAt = Number(raw.fetchedAt);
  if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return null;
  return {
    result: {
      products: raw.products as FazercardsSyncResult["products"],
      total: raw.products.length,
      errors: Array.isArray(raw.errors) ? (raw.errors as string[]) : [],
      rotation: parseRotation(raw.rotation),
    },
    fetchedAt,
    rotation: parseRotation(raw.rotation),
  };
}

/**
 * Lit le catalogue persisté. Renvoie `null` (jamais d'exception) si la base
 * est indisponible ou si la valeur est absente/illisible : l'appelant
 * décide alors de synchroniser ou de retomber sur le catalogue historique.
 */
export async function readStoredFazercardsCatalog(
  options: { readOnly?: boolean } = {},
): Promise<StoredFazercardsCatalog | null> {
  try {
    // Lecture publique (`readOnly`) : AUCUN DDL. Si le schéma manque, la
    // requête échoue et l'appelant retombe sur un état dégradé.
    if (!options.readOnly) await ensureSchema();
    const rows = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, FAZERCARDS_CATALOG_SETTING_KEY))
      .limit(1);
    return parseStored(rows[0]?.value);
  } catch (error) {
    console.warn(
      "[fazercards][catalogue] lecture en base impossible :",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** Diagnostic de la copie persistée : distingue « absente » et « base muette ». */
export interface StoredFazercardsCatalogStatus {
  /** `ok` copie lisible ; `missing` aucune copie exploitable ; `error` base injoignable. */
  status: "ok" | "missing" | "error";
  /** Nombre de fiches dans la copie (0 hors `ok`). */
  products: number;
  /** Horodatage de la synchronisation (epoch ms) quand la copie est lisible. */
  fetchedAt: number | null;
  /** Message d'erreur tronqué quand `status: "error"`. */
  message: string | null;
}

/**
 * État de la copie partagée, sans secrets — utilisé par `/api/health`.
 *
 * Le constat du 05/12/2026 (vitrine rendant les fiches de démonstration
 * pendant que l'API servait le vrai catalogue) était indiagnostiquable de
 * l'extérieur : `readStoredFazercardsCatalog` renvoie `null` aussi bien pour
 * « base injoignable » que pour « aucune copie », et le warn serveur restait
 * invisible. Ici les trois cas sont distingués.
 */
export async function readStoredFazercardsCatalogStatus(
  options: { readOnly?: boolean } = {},
): Promise<StoredFazercardsCatalogStatus> {
  try {
    if (!options.readOnly) await ensureSchema();
    const rows = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, FAZERCARDS_CATALOG_SETTING_KEY))
      .limit(1);
    const stored = parseStored(rows[0]?.value);
    if (!stored) {
      return { status: "missing", products: 0, fetchedAt: null, message: null };
    }
    return {
      status: "ok",
      products: stored.result.products.length,
      fetchedAt: stored.fetchedAt,
      message: null,
    };
  } catch (error) {
    return {
      status: "error",
      products: 0,
      fetchedAt: null,
      message: (error instanceof Error ? error.message : String(error)).slice(0, 200),
    };
  }
}

/**
 * Enregistre le catalogue (upsert sur la clé). Une synchro vide est ignorée.
 *
 * ── Fenêtre publique et transfert Neon ──
 * La valeur est un JSON unique relu en entier à chaque rafraîchissement du
 * cache de rendu. On n'y stocke donc que la **fenêtre publique** : les
 * `CATALOG_PUBLIC_MAX` fiches les plus demandées (400 par défaut, voir
 * `catalog-window-core.ts`). C'est ce qui fait baisser le transfert réseau
 * facturé par Neon, dont le dépassement suspend le compute.
 *
 * La synchro continue de récupérer tout ce que le fournisseur expose ; c'est
 * l'écriture qui filtre. Les fiches hors fenêtre restent vendables dès
 * qu'elles remontent en demande, et la livraison des commandes déjà payées ne
 * dépend pas de cette copie (elle utilise l'instantané de la commande).
 */
export async function writeStoredFazercardsCatalog(
  result: FazercardsSyncResult,
  fetchedAt = Date.now(),
  rotation?: FazercardsRotation,
): Promise<boolean> {
  if (result.products.length === 0) return false;
  try {
    await ensureSchema();
    const demand = await readProductDemandCounts();
    const pinnedIds = publicCatalogPinnedIds();
    const products = windowCatalogByDemand(
      result.products,
      demand,
      publicCatalogMax(),
      pinnedIds,
    );
    if (products.length < result.products.length) {
      const pinnedSet = new Set(pinnedIds);
      const pinnedPresent = products.filter((product) =>
        matchesPinnedId(product, pinnedSet),
      ).length;
      const pinnedMissing = pinnedIds.length - pinnedPresent;
      console.info(
        `[fazercards][catalogue] fenêtre publique : ${products.length}/${result.products.length} fiches retenues (les plus demandées${pinnedIds.length > 0 ? `, ${pinnedPresent} épinglée(s)` : ""})`,
      );
      if (pinnedMissing > 0) {
        console.warn(
          `[fazercards][catalogue] CATALOG_PINNED_IDS : ${pinnedMissing} identifiant(s) introuvable(s) dans le catalogue fournisseur`,
        );
      }
    }
    const payload = {
      products,
      errors: result.errors.slice(0, 20),
      fetchedAt,
      rotation: rotation ?? result.rotation ?? { topups: 0, giftcards: 0, gamekeys: 0 },
      /** Taille du catalogue fournisseur avant fenêtre — diagnostic admin. */
      supplierTotal: result.products.length,
    };
    await db
      .insert(settings)
      .values({ key: FAZERCARDS_CATALOG_SETTING_KEY, value: payload, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: payload, updatedAt: new Date() },
      });
    return true;
  } catch (error) {
    console.warn(
      "[fazercards][catalogue] écriture en base impossible :",
      error instanceof Error ? error.message : error,
    );
    return false;
  }
}
