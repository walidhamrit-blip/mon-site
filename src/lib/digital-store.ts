import { measureTelegram } from "@/lib/telegram-performance";
import { getEmergencyCatalogSnapshot } from "@/lib/emergency-catalog";
import {
  evaluateEmergencySnapshotActivation,
  isEmergencyStaticMode,
} from "@/lib/emergency-static-core";
import { applyGiftCardSalesPolicy } from "@/lib/digital-sales-policy";
import { applyCompetitorPricing } from "@/lib/competitor-pricing";
import { siteConfig } from "@/lib/config";
import { OWN_DIGITAL_PRODUCTS, withOwnProducts } from "@/lib/digital-own-products";
import { asc, eq, inArray } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { digitalDenominations, digitalProducts } from "@/db/schema";
import { defaultDigitalProducts } from "@/lib/digital-seed";
import { fazercardsConfigured } from "@/lib/fazercards";
import {
  fazercardsProductToDigital,
  getFazercardsCatalog,
  getFazercardsDigitalCatalog,
} from "@/lib/fazercards-catalog";
import {
  DigitalOverridesUnavailableError,
  invalidateDigitalOverridesCache,
  readDigitalOverrides,
} from "@/lib/digital-overrides";
import {
  EMPTY_DIGITAL_OVERRIDES_STATE,
  applyDigitalOverrides,
  stripInternalProductFields,
} from "@/lib/digital-overrides-core";
import { findDigitalProductBySlug } from "@/lib/digital-product-identity";
import {
  PUBLIC_DIGITAL_STATUSES,
  denominationMinQuantity,
  type DigitalDenomination,
  type DigitalFulfillment,
  type DigitalProduct,
  type DigitalStatus,
} from "@/lib/digital-types";

const DEFAULT_DIGITAL_PRODUCT_IMAGES = new Map(
  defaultDigitalProducts.map((product) => [product.id, product.image]),
);

/**
 * État de santé du catalogue public.
 *
 * Panne vécue le 29/10/2026 : le quota de calcul Neon était épuisé, la base
 * était suspendue, et la boutique affichait **8 fiches de démonstration
 * périmées** sans le moindre signe de panne — ni pour le visiteur, ni pour
 * le propriétaire, ni pour le sitemap. On enregistre donc le dernier échec
 * de lecture pour pouvoir :
 *  - afficher un bandeau « boutique momentanément indisponible » au lieu
 *    d'un faux catalogue (les commandes ne pourraient de toute façon pas
 *    être enregistrées) ;
 *  - retirer les fiches du sitemap pendant la panne (ne pas apprendre à
 *    Google que le catalogue fait 8 produits) ;
 *  - exposer l'état dans `/api/health` et dans `npm run doctor`.
 *
 * L'état est mémorisé par instance : un rendu réussi le remet à zéro.
 */
interface CatalogFailure {
  at: number;
  message: string;
  /** Cause racine de la panne courante. */
  reason: "database_unreachable" | "supplier_unavailable";
}

let catalogFailure: CatalogFailure | null = null;

export interface DigitalCatalogStatus {
  /** Vrai quand une base est configurée mais qu'elle ne répond plus. */
  degraded: boolean;
  reason: "database_unreachable" | "supplier_unavailable" | null;
  message: string | null;
  /** Horodatage ISO du premier échec encore en cours. */
  since: string | null;
}

/** Une base est-elle censée répondre ? (sinon : mode démo local/CI) */
export function databaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function recordCatalogFailure(error: unknown): void {
  // Sans DATABASE_URL (CI, `next build`, poste de dev sans base), le repli
  // sur les fiches codées en dur est le fonctionnement normal : ce n'est
  // pas une panne, et afficher un bandeau serait trompeur.
  if (!databaseConfigured()) return;
  catalogFailure = {
    at: catalogFailure?.at ?? Date.now(),
    message: error instanceof Error ? error.message : String(error),
    reason: "database_unreachable",
  };
}

/**
 * Fournisseur configuré mais copie introuvable (ni mémoire, ni base, et
 * rattrapage refusé/throttlé) : le repli sur les fiches de démonstration
 * n'est PAS un catalogue sain. Constat du 05/12/2026 : ce repli était servi
 * et mis en cache comme un catalogue normal — 11 fiches annoncées à Google
 * (ItemList) sans aucun bandeau, pendant des heures.
 *
 * La panne base (déjà enregistrée) reste prioritaire : c'est elle la cause
 * racine quand `getStoredCatalog` a aussi échoué.
 */
function recordSupplierCatalogFailure(): void {
  if (!databaseConfigured()) return;
  if (catalogFailure) return;
  catalogFailure = {
    at: Date.now(),
    message:
      "Catalogue fournisseur indisponible (copie en mémoire et copie en base introuvables) — repli sur les fiches de démonstration.",
    reason: "supplier_unavailable",
  };
}

/**
 * Surcharges admin illisibles (base injoignable, non configurée ou erreur SQL,
 * sans copie en mémoire) : le catalogue public est refusé plutôt que de
 * réafficher des fiches masquées ou d'ignorer des prix personnalisés.
 */
function recordOverridesFailure(): void {
  catalogFailure = {
    at: Date.now(),
    message:
      "Surcharges de la boutique illisibles (base) — catalogue indisponible par sécurité, aucun achat possible.",
    reason: "database_unreachable",
  };
}

function clearCatalogFailure(): void {
  catalogFailure = null;
}

/** État courant, sans requête supplémentaire (aucune consommation Neon). */
export function digitalCatalogStatus(): DigitalCatalogStatus {
  if (!catalogFailure) {
    return { degraded: false, reason: null, message: null, since: null };
  }
  return {
    degraded: true,
    reason: catalogFailure.reason,
    message: catalogFailure.message,
    since: new Date(catalogFailure.at).toISOString(),
  };
}

/**
 * Mémo du catalogue public (2 min).
 *
 * `/codes` est rendu à chaque requête (`force-dynamic`, indispensable pour
 * voir le catalogue fournisseur). Sans mémo, chaque visite — et chaque
 * passage d'un robot — refaisait une lecture en base. Deux minutes suffisent
 * largement pour une boutique : les écritures admin invalident le mémo
 * explicitement, et le fournisseur a déjà son propre cache.
 */
const PUBLIC_CATALOG_TTL_MS = 120_000;
let publicCatalogCache: { products: DigitalProduct[]; at: number } | null = null;

/**
 * À appeler après toute écriture du catalogue (admin, cron, seed).
 *
 * Trois niveaux sont purgés ensemble :
 *  1. le mémo mémoire de cette instance (ci-dessous) ;
 *  2. le cache de données PARTAGÉ entre instances (`unstable_cache`, tag
 *     `digital-catalog`) — sans lui, une écriture admin restait invisible
 *     jusqu'à la fin du TTL sur les autres instances Vercel ;
 *  3. le HTML des pages catalogue (`revalidatePath`).
 *
 * Les imports sont paresseux : `next/cache` n'est pas disponible hors
 * contexte Next (scripts, tests, cron de maintenance), et ce module est
 * chargé par beaucoup de chemins.
 */
export function clearPublicCatalogCache(): void {
  publicCatalogCache = null;
  invalidateDigitalOverridesCache();
  void (async () => {
    try {
      const { invalidateCatalogCaches } = await import("@/lib/cache-invalidate");
      invalidateCatalogCaches();
    } catch (error) {
      console.warn(
        "[digital] invalidation du cache partagé impossible :",
        error instanceof Error ? error.message : error,
      );
    }
  })();
}

/**
 * Accès au catalogue digital (codes logiciels & cartes cadeaux).
 *
 * Comme le reste du site, toute lecture est protégée : si la base est
 * indisponible, on retourne le catalogue par défaut (codé en dur) plutôt
 * que de casser la vitrine.
 *
 * Le catalogue par défaut est inséré en base au premier accès : l'admin
 * peut ensuite le modifier librement (les modifications ne sont jamais
 * écrasées par le catalogue par défaut).
 */

/**
 * Frais du processeur de paiement, en % (défaut 1,4 % — NOWPayments
 * multi-devises, e-mail du 18/10/2026 ; 0,9 % en mono-devise).
 * Override : `PAYMENT_FEE_PERCENT`. Sert au calcul du prix de vente.
 */
export function paymentFeePercent(): number {
  const raw = Number(process.env.PAYMENT_FEE_PERCENT);
  return Number.isFinite(raw) && raw >= 0 && raw < 20 ? raw : 1.4;
}

let seeded: Promise<void> | null = null;

/** Insère le catalogue par défaut s'il n'existe pas encore. */
async function ensureSeeded(): Promise<void> {
  if (!seeded) {
    seeded = (async () => {
      await ensureSchema();
      const existing = await db.select({ id: digitalProducts.id }).from(digitalProducts);
      const known = new Set(existing.map((row) => row.id));
      const missing = defaultDigitalProducts.filter((product) => !known.has(product.id));
      for (const product of missing) {
        await db
          .insert(digitalProducts)
          .values({
            id: product.id,
            slug: product.slug,
            kind: product.kind,
            status: product.status,
            platform: product.platform,
            color: product.color,
            titleAr: product.titleAr,
            titleEn: product.titleEn,
            descriptionAr: product.descriptionAr,
            descriptionEn: product.descriptionEn,
            image: product.image,
            regions: product.regions,
            featuresAr: product.featuresAr,
            featuresEn: product.featuresEn,
            deliveryNoteAr: product.deliveryNoteAr,
            deliveryNoteEn: product.deliveryNoteEn,
            sortOrder: product.sortOrder,
            fulfillment: product.fulfillment ?? "manual",
            reloadlyProductId: product.reloadlyProductId ?? null,
            reloadlyCountryCode: product.reloadlyCountryCode ?? "",
            marginPercent:
              product.marginPercent != null ? String(product.marginPercent) : null,
            supplierFeePercent: percentToColumn(product.supplierFeePercent),
            supplierDiscountPercent: percentToColumn(product.supplierDiscountPercent),
          })
          .onConflictDoNothing();
        if (product.denominations.length > 0) {
          await db.insert(digitalDenominations).values(
            product.denominations.map((denomination, index) => ({
              productId: product.id,
              label: denomination.label,
              faceValue: denomination.faceValue,
              region: denomination.region,
              priceUsd: denomination.priceUsd.toFixed(2),
              noteAr: denomination.noteAr ?? null,
              noteEn: denomination.noteEn ?? null,
              available: denomination.available ? 1 : 0,
              sortOrder: index,
              minQuantity: denominationMinQuantity(denomination.priceUsd),
              reloadlyUnitPrice:
                denomination.reloadlyUnitPrice != null
                  ? String(denomination.reloadlyUnitPrice)
                  : null,
              faceCurrency: denomination.faceCurrency
                ? String(denomination.faceCurrency).toUpperCase().slice(0, 3)
                : null,
              supplierCostUsd: costToColumn(denomination.supplierCostUsd),
            })),
          );
        }
      }
    })().catch((error) => {
      seeded = null; // permet de réessayer au prochain accès
      throw error;
    });
  }
  return seeded;
}

/** Normalise un pourcentage fournisseur pour la colonne texte. */
function percentToColumn(value: number | null | undefined): string | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? String(parsed) : null;
}

/** Coût USD en colonne texte (null si absent ou incohérent). */
function costToColumn(value: number | null | undefined): string | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed.toFixed(2) : null;
}

/** Lit un coût USD stocké en texte (null si absent ou illisible). */
function columnToCost(value: string | null): number | null {
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Lit un pourcentage stocké en texte (null si absent ou illisible). */
function columnToPercent(value: string | null): number | null {
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Normalise la marge pour la colonne texte (null si non renseignée). */
function marginToColumn(value: number | null | undefined): string | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? String(parsed) : null;
}

function toArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function rowToDenomination(row: typeof digitalDenominations.$inferSelect): DigitalDenomination {
  const price = Number(row.priceUsd);
  return {
    id: String(row.id),
    label: row.label,
    faceValue: row.faceValue,
    region: row.region,
    priceUsd: Number.isFinite(price) ? price : 0,
    noteAr: row.noteAr ?? undefined,
    noteEn: row.noteEn ?? undefined,
    available: row.available !== 0,
    reloadlyUnitPrice: row.reloadlyUnitPrice != null ? Number(row.reloadlyUnitPrice) : null,
    faceCurrency: row.faceCurrency ? String(row.faceCurrency).toUpperCase() : null,
    supplierCostUsd: columnToCost(row.supplierCostUsd),
    // Quantité minimale persistée ; à défaut (ligne ancienne sans valeur),
    // recalculée depuis le prix unitaire pour respecter le seuil de 1,50 USDT.
    minQuantity:
      row.minQuantity != null && Number(row.minQuantity) > 1
        ? Number(row.minQuantity)
        : denominationMinQuantity(Number.isFinite(price) ? price : 0),
  };
}

function rowToProduct(
  row: typeof digitalProducts.$inferSelect,
  denominations: DigitalDenomination[],
): DigitalProduct {
  return {
    id: row.id,
    slug: row.slug,
    kind: row.kind as DigitalProduct["kind"],
    status: row.status as DigitalStatus,
    platform: row.platform,
    color: row.color,
    titleAr: row.titleAr,
    titleEn: row.titleEn,
    descriptionAr: row.descriptionAr,
    descriptionEn: row.descriptionEn,
    // Les anciennes lignes ont été semées avant l'ajout des visuels et
    // contiennent donc une chaîne vide. On leur applique l'image locale par
    // défaut sans écraser une image personnalisée enregistrée dans l'admin.
    image:
      row.image.trim() || DEFAULT_DIGITAL_PRODUCT_IMAGES.get(row.id) || "",
    regions: toArray(row.regions),
    featuresAr: toArray(row.featuresAr),
    featuresEn: toArray(row.featuresEn),
    deliveryNoteAr: row.deliveryNoteAr,
    deliveryNoteEn: row.deliveryNoteEn,
    denominations,
    sortOrder: row.sortOrder,
    fulfillment: (row.fulfillment === "auto" ? "auto" : "manual") as DigitalFulfillment,
    reloadlyProductId: row.reloadlyProductId ?? null,
    reloadlyCountryCode: row.reloadlyCountryCode ?? "",
    marginPercent:
      row.marginPercent != null && Number.isFinite(Number(row.marginPercent))
        ? Number(row.marginPercent)
        : null,
    supplierFeePercent: columnToPercent(row.supplierFeePercent),
    supplierDiscountPercent: columnToPercent(row.supplierDiscountPercent),
    // Les fiches de la base sont les fiches historiques, reliées à Reloadly.
    supplier: "reloadly",
  };
}

/** Ajoute le fournisseur aux fiches de repli (codées en dur). */
function withSupplier(products: DigitalProduct[]): DigitalProduct[] {
  return products.map((product) => ({ ...product, supplier: product.supplier ?? "reloadly" }));
}

/**
 * Lit le catalogue.
 *
 * @param options.publicOnly limite aux fiches visibles publiquement
 *   (`coming_soon` et `available`) — les brouillons et les archives
 *   n'apparaissent jamais sur le site public.
 */
async function getStoredCatalog(
  options: { publicOnly?: boolean; readOnly?: boolean } = {},
): Promise<DigitalProduct[]> {
  const { publicOnly = true, readOnly = false } = options;
  try {
    // Lecture publique (`readOnly`) : jamais de seed (DDL + INSERT) pendant
    // une visite. Le seed reste réservé à l'administration.
    if (!readOnly) {
      await measureTelegram("db_catalog_init", () => ensureSeeded());
    }
    const rows = await measureTelegram("db_products", () => db
      .select()
      .from(digitalProducts)
      .orderBy(asc(digitalProducts.sortOrder), asc(digitalProducts.id)));
    // La base répond : la panne éventuelle est terminée.
    clearCatalogFailure();

    const visible = publicOnly
      ? rows.filter((row) =>
          (PUBLIC_DIGITAL_STATUSES as string[]).includes(row.status),
        )
      : rows;

    if (visible.length === 0) {
      return withSupplier(defaultDigitalProducts);
    }

    const ids = visible.map((row) => row.id);
    const denominationRows =
      ids.length > 0
        ? await measureTelegram("db_denominations", () => db
            .select()
            .from(digitalDenominations)
            .where(inArray(digitalDenominations.productId, ids))
            .orderBy(asc(digitalDenominations.sortOrder), asc(digitalDenominations.id)))
        : [];

    const byProduct = new Map<string, DigitalDenomination[]>();
    for (const row of denominationRows) {
      const list = byProduct.get(row.productId) ?? [];
      list.push(rowToDenomination(row));
      byProduct.set(row.productId, list);
    }

    return visible.map((row) => rowToProduct(row, byProduct.get(row.id) ?? []));
  } catch (error) {
    console.error(
      "[digital] lecture du catalogue impossible :",
      error instanceof Error ? error.message : error,
    );
    recordCatalogFailure(error);
    return withSupplier(defaultDigitalProducts);
  }
}

/**
 * Catalogue « live » du fournisseur (FazerCards).
 *
 * FazerCards est le fournisseur retenu : quand sa clé est configurée, c'est
 * SON catalogue qui est publié sur `/codes`, pas celui de la base (les
 * fiches historiques sont reliées à Reloadly, dont le compte a été fermé).
 *
 * Renvoie `null` — et la vitrine retombe alors sur la base — dans trois cas :
 *  - aucune clé fournisseur (site en mode catalogue historique) ;
 *  - build de production : un build ne doit pas dépendre d'une API tierce
 *    (lenteur, panne) ; les pages se rafraîchissent ensuite via ISR (60 s) ;
 *  - fournisseur injoignable ET aucun catalogue en cache.
 */
async function getLiveCatalog(): Promise<DigitalProduct[] | null> {
  if (!fazercardsConfigured()) return null;
  if (process.env.NEXT_PHASE === "phase-production-build") return null;
  try {
    // Rendu de page : jamais de synchronisation complète ici (elle dépasse
    // le temps d'exécution d'une fonction serverless). On lit la copie en
    // cache/base, rafraîchie par le cron.
    const { products, stale } = await getFazercardsDigitalCatalog({ readOnly: true });
    if (stale) {
      console.warn("[digital] catalogue fournisseur servi depuis un cache périmé");
    }
    return products.length > 0 ? products : null;
  } catch (error) {
    console.error(
      "[digital] catalogue fournisseur indisponible, repli sur la base :",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Lit le catalogue public.
 *
 * Source de vérité : le fournisseur (FazerCards) quand il est configuré ;
 * sinon la base (fiches historiques). L'administration, elle, travaille
 * toujours sur la base (`publicOnly: false`).
 *
 * @param options.publicOnly limite aux fiches visibles publiquement
 *   (`coming_soon` et `available`) — les brouillons et les archives
 *   n'apparaissent jamais sur le site public.
 */
export async function getDigitalCatalog(
  options: { publicOnly?: boolean } = {},
): Promise<DigitalProduct[]> {
  return measureTelegram("catalog_resolve", () => readDigitalCatalog(options));
}

async function readDigitalCatalog(
  options: { publicOnly?: boolean } = {},
): Promise<DigitalProduct[]> {
  const { publicOnly = true } = options;
  if (!publicOnly) return getStoredCatalog({ publicOnly: false });

  // Mode statique de secours (voir docs/mode-statique-secours.md) : quand
  // `NOKHBA_EMERGENCY_STATIC_MODE=1` est explicitement activé, la lecture
  // PUBLIQUE sert le snapshot versionné codé en dur — avant le mémo, avant
  // le fournisseur et avant toute requête Neon ou surcharge en base.
  // Le chemin administration (`publicOnly: false`, ci-dessus) et toutes les
  // écritures restent inchangés ; mode désactivé => branche inerte.
  if (isEmergencyStaticMode()) {
    const snapshot = getEmergencyCatalogSnapshot();
    // Garde-fou production : un snapshot seed/démonstration ne doit jamais
    // être servi comme le catalogue réel en production (échec explicite
    // plutôt qu'un faux catalogue). Voir evaluateEmergencySnapshotActivation.
    const activation = evaluateEmergencySnapshotActivation(snapshot);
    if (!activation.ok) {
      throw new Error(
        `[emergency-static] activation refusée en production (source du snapshot : "${snapshot.source}"). Régénérez le catalogue réel avec \`npm run catalog:export-static\` (BASE_URL=<URL publique du site>) avant d'activer NOKHBA_EMERGENCY_STATIC_MODE.`,
      );
    }
    return snapshot.products;
  }

  // Mémo court : `/codes` est rendu à chaque requête, et sans lui chaque
  // visite (donc chaque passage de robot) relisait la base. Les écritures
  // invalident explicitement le mémo (voir `clearPublicCatalogCache`).
  const now = Date.now();
  if (publicCatalogCache && now - publicCatalogCache.at < PUBLIC_CATALOG_TTL_MS) {
    return publicCatalogCache.products;
  }

  // Fail-closed : sans surcharges lisibles, on ne sert ni ne vend rien.
  // `readOnly` : un SELECT seul, aucun DDL, aucun appel fournisseur.
  let overridesState: Awaited<ReturnType<typeof readDigitalOverrides>>;
  try {
    overridesState = await readDigitalOverrides({ readOnly: true });
  } catch (error) {
    if (!(error instanceof DigitalOverridesUnavailableError)) throw error;
    if (error.reason === "not_configured") {
      // Aucune base configurée (CI, développement) : aucune surcharge ne peut
      // exister, donc rien à masquer ni à re-prix. Le catalogue par défaut est
      // servi, comme le prévoit le mode sans base. La caisse, elle, refuse
      // toujours sans base (voir checkout et Telegram).
      overridesState = EMPTY_DIGITAL_OVERRIDES_STATE;
    } else {
      // Base configurée mais illisible : fail-closed, rien n'est servi.
      console.error("[digital] surcharges illisibles, catalogue public refusé");
      recordOverridesFailure();
      return [];
    }
  }
  // Surcharges lisibles : une éventuelle panne « surcharges » antérieure est
  // levée. Les pannes catalogue sont enregistrées plus bas, dans cet appel.
  clearCatalogFailure();

  const live = await getLiveCatalog();
  let products: DigitalProduct[];
  if (live) {
    // La copie fournisseur répond : la panne éventuelle (base OU fournisseur)
    // est terminée, le repli ne doit plus être déclaré dégradé.
    clearCatalogFailure();
    // Les fiches maison (recharge Steam par identifiant…) n'existent pas chez
    // le fournisseur : elles sont alignées ici, fusionnées au catalogue live,
    // puis passées aux surcharges admin (masquage, prix manuel). Les fiches
    // du fournisseur arrivent déjà alignées et surchargées : le second passage
    // est idempotent.
    //
    // Les fiches CUSTOM de l'administration (abonnements, licences sans
    // équivalent fournisseur…) sont passées telles quelles : le fournisseur
    // n'a pas de famille « abonnements », et vider `customProducts` ici
    // rendait ces fiches invisibles sur /codes alors même que la caisse
    // savait les vendre (panne constatée le 30/11/2026 : 0
    // `subscription_code` affiché). Les dédoublonnages de slug et de statut
    // public sont appliqués par `applyDigitalOverrides`.
    const alignedOwn = applyCompetitorPricing(OWN_DIGITAL_PRODUCTS, siteConfig.pricingAlignment);
    products = applyDigitalOverrides(
      withOwnProducts([...live.map(stripInternalProductFields), ...alignedOwn]),
      overridesState,
      { publicOnly: true, keepInternalFields: false },
    );
  } else {
    const storedBase = withOwnProducts(
      (await getStoredCatalog({ publicOnly: false, readOnly: true })).map(applyGiftCardSalesPolicy),
    );
    products = applyDigitalOverrides(storedBase, overridesState, {
      publicOnly: true,
      keepInternalFields: false,
    });
    products = applyCompetitorPricing(products, siteConfig.pricingAlignment);
    // Fournisseur configuré mais copie introuvable : ce repli n'est pas un
    // catalogue sain. On le déclare dégradé — pas de mémo 2 min (condition
    // ci-dessous), pas d'ItemList/Store annoncés à Google, bandeau visible —
    // jusqu'à ce qu'une synchro (rattrapage d'instance froide, cron,
    // POST admin) ramène la copie fournisseur.
    if (fazercardsConfigured()) {
      recordSupplierCatalogFailure();
    }
  }
  // On ne mémorise pas un repli dû à une panne : dès que la base revient,
  // la page doit le voir tout de suite plutôt qu'au bout de deux minutes.
  if (live || !digitalCatalogStatus().degraded) {
    publicCatalogCache = { products, at: now };
  }
  return products;
}

export interface AdminBoutiqueCatalogData {
  /** Toutes les fiches actives, en brouillon, archivées ou bientôt disponibles (avec surcharges appliquées). */
  products: DigitalProduct[];
  /** Fiches sources non modifiées par `id` (pour afficher les écarts et permettre la réinitialisation). */
  baseById: Record<string, DigitalProduct>;
  /** Fiches fournisseur masquées/supprimées par l'admin (restaurables en 1 clic). */
  deletedProducts: DigitalProduct[];
  /** Identifiants des fiches ayant une surcharge admin enregistrée. */
  overriddenIds: string[];
  /** Identifiants des fiches créées manuellement dans l'admin. */
  customIds: string[];
  /** Source principale actuellement servie par la boutique. */
  source: "fazercards" | "stored";
  /** Horodatage ISO de la dernière synchro fournisseur (si FazerCards). */
  fetchedAt: string | null;
}

/**
 * Charge l'intégralité des produits de la boutique pour l'éditeur `/admin/digital/products`
 * (y compris `supplierCostUsd`, les fiches en brouillon/archivées et la corbeille).
 */
export async function getAdminBoutiqueCatalog(): Promise<AdminBoutiqueCatalogData> {
  let baseProducts: DigitalProduct[] = [];
  let source: "fazercards" | "stored" = "stored";
  let fetchedAt: string | null = null;

  if (fazercardsConfigured()) {
    try {
      const fzr = await getFazercardsCatalog({ readOnly: true });
      if (fzr.products.length > 0) {
        baseProducts = fzr.products.map((p, idx) => fazercardsProductToDigital(p, idx));
        source = "fazercards";
        fetchedAt = fzr.fetchedAt;
      }
    } catch {
      // Repli sur le catalogue stocké si aucune copie FazerCards n'est encore en cache.
    }
  }

  if (baseProducts.length === 0) {
    baseProducts = (await getStoredCatalog({ publicOnly: false })).map(applyGiftCardSalesPolicy);
    source = "stored";
  }

  // Fiches maison (recharge Steam par identifiant…) : présentes dans
  // l'administration comme les autres, avec leur coût, pour être alignées.
  baseProducts = withOwnProducts(baseProducts);

  const overridesState = await readDigitalOverrides({ fresh: true });
  const baseById: Record<string, DigitalProduct> = {};
  for (const base of baseProducts) {
    baseById[base.id] = base;
  }

  const deletedSet = new Set(overridesState.deletedIds);
  const deletedProducts = baseProducts.filter((base) => deletedSet.has(base.id));
  const products = applyCompetitorPricing(
    applyDigitalOverrides(baseProducts, overridesState, {
      publicOnly: false,
      keepInternalFields: true,
    }),
    siteConfig.pricingAlignment,
  );

  return {
    products,
    baseById,
    deletedProducts,
    overriddenIds: Object.keys(overridesState.overrides),
    customIds: overridesState.customProducts.map((p) => p.id),
    source,
    fetchedAt,
  };
}

/** Fiche unique par slug (public : seules les fiches publiées sont visées). */
export async function getDigitalProductBySlug(
  slug: string,
): Promise<DigitalProduct | null> {
  const catalog = await getDigitalCatalog({ publicOnly: true });
  return findDigitalProductBySlug(catalog, slug);
}

/** Fiche unique par identifiant interne (admin). */
export async function getDigitalProductById(id: string): Promise<DigitalProduct | null> {
  const catalog = await getDigitalCatalog({ publicOnly: false });
  return catalog.find((product) => product.id === id) ?? null;
}

/** Crée ou met à jour une fiche et ses dénominations. */
export async function upsertDigitalProduct(product: DigitalProduct): Promise<void> {
  clearPublicCatalogCache();
  await ensureSchema();
  await db
    .insert(digitalProducts)
    .values({
      id: product.id,
      slug: product.slug,
      kind: product.kind,
      status: product.status,
      platform: product.platform,
      color: product.color,
      titleAr: product.titleAr,
      titleEn: product.titleEn,
      descriptionAr: product.descriptionAr,
      descriptionEn: product.descriptionEn,
      image: product.image,
      regions: product.regions,
      featuresAr: product.featuresAr,
      featuresEn: product.featuresEn,
      deliveryNoteAr: product.deliveryNoteAr,
      deliveryNoteEn: product.deliveryNoteEn,
      sortOrder: product.sortOrder,
      fulfillment: product.fulfillment === "auto" ? "auto" : "manual",
      reloadlyProductId:
        product.reloadlyProductId != null && Number(product.reloadlyProductId) > 0
          ? Math.trunc(Number(product.reloadlyProductId))
          : null,
      reloadlyCountryCode: (product.reloadlyCountryCode ?? "").toUpperCase().slice(0, 2),
      marginPercent: marginToColumn(product.marginPercent),
      supplierFeePercent: percentToColumn(product.supplierFeePercent),
      supplierDiscountPercent: percentToColumn(product.supplierDiscountPercent),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: digitalProducts.id,
      set: {
        slug: product.slug,
        kind: product.kind,
        status: product.status,
        platform: product.platform,
        color: product.color,
        titleAr: product.titleAr,
        titleEn: product.titleEn,
        descriptionAr: product.descriptionAr,
        descriptionEn: product.descriptionEn,
        image: product.image,
        regions: product.regions,
        featuresAr: product.featuresAr,
        featuresEn: product.featuresEn,
        deliveryNoteAr: product.deliveryNoteAr,
        deliveryNoteEn: product.deliveryNoteEn,
        sortOrder: product.sortOrder,
        fulfillment: product.fulfillment === "auto" ? "auto" : "manual",
        reloadlyProductId:
          product.reloadlyProductId != null && Number(product.reloadlyProductId) > 0
            ? Math.trunc(Number(product.reloadlyProductId))
            : null,
        reloadlyCountryCode: (product.reloadlyCountryCode ?? "").toUpperCase().slice(0, 2),
        marginPercent: marginToColumn(product.marginPercent),
        supplierFeePercent: percentToColumn(product.supplierFeePercent),
        supplierDiscountPercent: percentToColumn(product.supplierDiscountPercent),
        updatedAt: new Date(),
      },
    });

  // Les dénominations sont réécrites intégralement : l'admin gère une liste
  // simple, l'invariance des identifiants de ligne n'a aucune valeur ici.
  await db.delete(digitalDenominations).where(eq(digitalDenominations.productId, product.id));
  if (product.denominations.length > 0) {
    await db.insert(digitalDenominations).values(
      product.denominations.map((denomination, index) => ({
        productId: product.id,
        label: denomination.label,
        faceValue: denomination.faceValue,
        region: denomination.region,
        priceUsd: denomination.priceUsd.toFixed(2),
        noteAr: denomination.noteAr ?? null,
        noteEn: denomination.noteEn ?? null,
        available: denomination.available ? 1 : 0,
        sortOrder: index,
        minQuantity: denominationMinQuantity(denomination.priceUsd),
        reloadlyUnitPrice:
          denomination.reloadlyUnitPrice != null &&
          Number(denomination.reloadlyUnitPrice) > 0
            ? String(Number(denomination.reloadlyUnitPrice))
            : null,
        faceCurrency: denomination.faceCurrency
          ? String(denomination.faceCurrency).toUpperCase().slice(0, 3)
          : null,
        supplierCostUsd: costToColumn(denomination.supplierCostUsd),
      })),
    );
  }
}

/** Supprime une fiche (et ses dénominations, en cascade). */
export async function deleteDigitalProduct(id: string): Promise<void> {
  clearPublicCatalogCache();
  await ensureSchema();
  await db.delete(digitalProducts).where(eq(digitalProducts.id, id));
}

/** Liste des plateformes présentes au catalogue (pour les filtres publics). */
export async function getDigitalPlatforms(publicOnly = true): Promise<string[]> {
  const catalog = await getDigitalCatalog({ publicOnly });
  const platforms = new Set<string>();
  for (const product of catalog) {
    if (product.platform) platforms.add(product.platform);
  }
  return Array.from(platforms).sort((a, b) => a.localeCompare(b));
}

/** Liste des régions couvertes par le catalogue (pour les filtres publics). */
export async function getDigitalRegions(publicOnly = true): Promise<string[]> {
  const catalog = await getDigitalCatalog({ publicOnly });
  const regions = new Set<string>();
  for (const product of catalog) {
    for (const region of product.regions) regions.add(region.toUpperCase());
    for (const denomination of product.denominations) {
      if (denomination.available) regions.add(denomination.region.toUpperCase());
    }
  }
  return Array.from(regions).sort((a, b) => a.localeCompare(b));
}

/** Filtre les fiches par statut (admin). */
export function filterByStatus(
  products: DigitalProduct[],
  status: DigitalStatus | "all",
): DigitalProduct[] {
  if (status === "all") return products;
  return products.filter((product) => product.status === status);
}
