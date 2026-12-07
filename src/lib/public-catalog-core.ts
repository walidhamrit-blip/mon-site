/**
 * Copie publique du catalogue fournisseur — NOYAU PUR (aucun import Next,
 * aucune base, aucun appel réseau).
 *
 * ── Le problème résolu ──
 * La boutique publique (`/codes`, `/codes/[slug]`, `/tg`, `/api/digital/products`)
 * affiche le catalogue FazerCards quand `FAZERCARDS_API_KEY` est configurée.
 * Cette clé n'existe QU'EN PRODUCTION (règle de sécurité : aucun secret
 * fournisseur sur Preview). Sur un déploiement Preview, `fazercardsConfigured()`
 * est donc faux et la vitrine retombait sur les fiches de démonstration codées
 * en dur (`digital-seed.ts`) : 9 fiches, présentées comme le catalogue.
 *
 * ── La solution ──
 * Un ARTEFACT PUBLIC versionné, produit par un script explicite à partir du
 * catalogue de production (`npm run catalog:publish`), et lu en lecture seule
 * par Preview. L'artefact ne contient QUE des champs publics :
 *   slug, nature, plateforme, titres, descriptions, régions, visuel, note de
 *   livraison, caractéristiques, et les montants (libellé, valeur faciale,
 *   région, prix de vente public, disponibilité, quantité min/max).
 *
 * ── Ce qui n'y figure JAMAIS (garanti par `toPublicCatalogArtifact` et
 *    vérifié par les tests + le script de publication) ──
 *   • `supplierCostUsd` (coût d'achat), `supplierOfferId`, `supplierCategoryId` ;
 *   • toute clé, tout jeton, toute URL d'API fournisseur ;
 *   • les identifiants de commande, les données clients.
 *
 * L'absence d'identifiant fournisseur est STRUCTURELLE : sans `offer_id`, une
 * commande ne peut pas être transmise au fournisseur. C'est la première des
 * deux protections d'achat (la seconde est le garde serveur `preview-guard.ts`).
 *
 * ── Fraîcheur ──
 * Une copie publique peut vieillir. Elle est donc datée (`generatedAt`) et
 * l'interface annonce honnêtement son âge ; au-delà de
 * `PUBLIC_CATALOG_MAX_AGE_DAYS`, elle n'est plus servie comme catalogue du
 * fournisseur mais signalée comme périmée (bandeau + `stale: true`), avec
 * renvoi vers les fiches maison et le contact. Voir `publicCatalogAge`.
 */

import {
  PUBLIC_DIGITAL_STATUSES,
  type DigitalDenomination,
  type DigitalProduct,
} from "./digital-types.ts";

/** Nom de l'artefact versionné, relatif à `public/catalog/`. */
export const PUBLIC_CATALOG_FILE = "fazercards-public-catalog.json";

/** Schéma de l'artefact. Toute évolution incompatible incrémente ce numéro. */
export const PUBLIC_CATALOG_SCHEMA = 1;

/** Âge au-delà duquel la copie n'est plus annoncée comme à jour (jours). */
export const PUBLIC_CATALOG_MAX_AGE_DAYS = 14;

/**
 * Âge au-delà duquel la copie est considérée PÉRIMÉE (jours) : elle reste
 * consultable (les fiches existent, les prix sont un ordre de grandeur) mais
 * la vitrine le dit explicitement et n'annonce plus de catalogue à jour.
 */
export const PUBLIC_CATALOG_STALE_AGE_DAYS = 45;

/** Sommaire public d'une fiche (aucun champ interne). */
export interface PublicCatalogProduct {
  slug: string;
  kind: string;
  status: string;
  platform: string;
  color: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  image: string;
  regions: string[];
  featuresAr: string[];
  featuresEn: string[];
  deliveryNoteAr: string;
  deliveryNoteEn: string;
  denominations: PublicCatalogDenomination[];
  sortOrder: number;
  pinned?: boolean;
}

/** Montant public d'une fiche (aucun champ interne). */
export interface PublicCatalogDenomination {
  id: string;
  label: string;
  faceValue: string;
  region: string;
  priceUsd: number;
  available: boolean;
  maxQuantity?: number | null;
  minQuantity?: number | null;
  fields?: { key: string; label: string; type: string }[];
}

/** Artefact versionné lu par Preview. */
export interface PublicCatalogArtifact {
  schema: number;
  /** Source de la copie (constante : le catalogue public de production). */
  source: "fazercards-public";
  /** Date ISO de la synchronisation fournisseur qui a produit ces données. */
  generatedAt: string;
  /** Nombre de fiches publiées. */
  total: number;
  /** Erreurs de synchronisation remontées par la production au moment de la copie. */
  syncErrors?: string[];
  products: PublicCatalogProduct[];
}

/**
 * Champs dont la présence dans un artefact publié est TOUJOURS une fuite.
 * Le script de publication refuse d'écrire un fichier qui les contient, et
 * un test le vérifie sur l'artefact réellement versionné.
 */
export const PUBLIC_CATALOG_FORBIDDEN_KEYS = [
  "supplierCostUsd",
  "supplierOfferId",
  "supplierCategoryId",
  "costUsd",
  "apiKey",
  "api_key",
  "secret",
  "token",
  "password",
] as const;

/**
 * Seuil de vraisemblance d'un instantané distant.
 *
 * Une passe de synchronisation peut légitimement livrer un instantané
 * PARTIEL (budget de temps, rotation des catégories) : on ne refuse pas un
 * catalogue qui bouge. Mais un instantané qui divise le catalogue par deux
 * n'est pas une actualisation, c'est une régression (synchronisation
 * interrompue, base de production en cours de restauration, réponse tronquée
 * par un proxy) — il ne doit pas remplacer un instantané plus complet.
 *
 *   - référence = le plus complet des artefacts connus (fichier versionné ou
 *     dernier instantané distant) : la protection vaut donc aussi au DÉMARRAGE
 *     à froid, pas seulement après une première synchronisation réussie ;
 *   - plancher absolu : sous `PUBLIC_CATALOG_MIN_FLOOR` fiches, aucune
 *     comparaison n'est faite (un premier déploiement légitime peut être petit).
 */
export const PUBLIC_CATALOG_MIN_RATIO = 0.8;
export const PUBLIC_CATALOG_MIN_FLOOR = 25;

export function publicCatalogRejectionReason(
  candidateCount: number,
  referenceCount: number | null,
): "implausibly_small" | null {
  if (!referenceCount || referenceCount <= 0) return null;
  const floor = Math.max(
    PUBLIC_CATALOG_MIN_FLOOR,
    Math.floor(referenceCount * PUBLIC_CATALOG_MIN_RATIO),
  );
  return candidateCount < floor ? "implausibly_small" : null;
}

/** Nombre de fiches publiques d'un artefact (0 si l'artefact est illisible). */
export function publicCatalogCount(artifact: PublicCatalogArtifact | null): number {
  return artifact?.products?.length ?? 0;
}

/**
 * Âge d'un artefact, en jours, avec son verdict de fraîcheur.
 *
 * `null` (artefact absent/illisible) n'est PAS « frais » : l'appelant doit
 * traiter ce cas comme « pas de copie publique ».
 */
export function publicCatalogAge(
  artifact: Pick<PublicCatalogArtifact, "generatedAt"> | null,
  now = Date.now(),
): {
  days: number;
  /** Copie datée mais plus assez récente pour être annoncée « à jour ». */
  aging: boolean;
  /** Copie trop ancienne : la vitrine ne doit plus la présenter comme à jour. */
  stale: boolean;
  generatedAt: string | null;
} {
  const parsed = artifact ? Date.parse(artifact.generatedAt) : NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { days: Number.POSITIVE_INFINITY, aging: true, stale: true, generatedAt: null };
  }
  const days = Math.max(0, Math.floor((now - parsed) / 86_400_000));
  const maxAge = envDays("PUBLIC_CATALOG_MAX_AGE_DAYS", PUBLIC_CATALOG_MAX_AGE_DAYS);
  const staleAge = envDays("PUBLIC_CATALOG_STALE_AGE_DAYS", PUBLIC_CATALOG_STALE_AGE_DAYS);
  return {
    days,
    aging: days >= maxAge,
    stale: days >= staleAge,
    generatedAt: new Date(parsed).toISOString(),
  };
}

function envDays(name: string, fallback: number): number {
  // `process` n'existe pas dans tous les contextes d'import (tests purs) :
  // on lit de façon défensive, sans jamais lever.
  const raw = typeof process !== "undefined" ? Number(process.env?.[name]) : NaN;
  return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
}

/** Vrai si la valeur est un objet simple (artefact bien formé). */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Reprend les valeurs de la production si elles existent, sinon les replis. */
function withDefaultList(values: string[], fallback: string[]): string[] {
  return values.length > 0 ? values : [...fallback];
}

function withDefaultText(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value : fallback;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}

/**
 * Valide un artefact relu (fichier ou réponse HTTP = donnée NON fiable).
 * Renvoie `null` plutôt que de lever : un artefact corrompu doit dégrader la
 * vitrine proprement, jamais casser le rendu.
 */
export function parsePublicCatalogArtifact(raw: unknown): PublicCatalogArtifact | null {
  if (!isRecord(raw)) return null;
  if (Number(raw.schema) !== PUBLIC_CATALOG_SCHEMA) return null;
  if (raw.source !== "fazercards-public") return null;
  const generatedAt = typeof raw.generatedAt === "string" ? raw.generatedAt : "";
  if (!Number.isFinite(Date.parse(generatedAt))) return null;
  if (!Array.isArray(raw.products) || raw.products.length === 0) return null;
  for (const key of PUBLIC_CATALOG_FORBIDDEN_KEYS) {
    if (JSON.stringify(raw).includes(`"${key}"`)) {
      // Artefact publié par erreur avec un champ interne : on refuse de le
      // servir (défense en profondeur — le script de publication l'interdit
      // déjà, le test le vérifie sur le fichier versionné).
      return null;
    }
  }
  const products: PublicCatalogProduct[] = [];
  for (const item of raw.products) {
    const product = parseProduct(item);
    if (product) products.push(product);
  }
  if (products.length === 0) return null;
  return {
    schema: PUBLIC_CATALOG_SCHEMA,
    source: "fazercards-public",
    generatedAt: new Date(generatedAt).toISOString(),
    total: products.length,
    syncErrors: stringList(raw.syncErrors),
    products,
  };
}


/**
 * Valeurs de repli d'AFFICHAGE, identiques à celles que la production applique
 * déjà (`fazercardsProductToDigital`) : la vitrine d'aperçu doit rendre les
 * mêmes cartes, pas des cartes grises et sans caractéristiques.
 */
const FALLBACK_COLORS = [
  "#1B2838", // bleu nuit (Steam)
  "#003791", // bleu (PlayStation)
  "#107C10", // vert (Xbox)
  "#E2231A", // rouge
  "#01875F", // vert profond (Google Play)
  "#6B21A8", // violet
  "#B45309", // ambre
  "#0F766E", // sarcelle
];

/** Couleur décorative déterministe (même fiche = même couleur). */
export function publicCatalogColor(slug: string): string {
  let hash = 0;
  for (let index = 0; index < slug.length; index += 1) {
    hash = (hash * 31 + slug.charCodeAt(index)) % 100000;
  }
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

const PUBLIC_FEATURES_AR = [
  "تسليم فوري إلى بريدك الإلكتروني",
  "دفع بالعملات الرقمية (USDT وغيرها)",
  "كود أصلي من الموزّع الرسمي",
];
const PUBLIC_FEATURES_EN = [
  "Instant delivery to your e-mail",
  "Crypto payment (USDT and others)",
  "Genuine code from the official distributor",
];
const PUBLIC_DELIVERY_AR = "يُسلَّم الكود بعد تأكيد الدفع — عادةً في أقل من 5 دقائق.";
const PUBLIC_DELIVERY_EN = "Code delivered after payment confirmation — usually under 5 minutes.";

function parseProduct(raw: unknown): PublicCatalogProduct | null {
  if (!isRecord(raw)) return null;
  const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
  if (!slug) return null;
  const denominations: PublicCatalogDenomination[] = [];
  if (Array.isArray(raw.denominations)) {
    for (const item of raw.denominations) {
      const denomination = parseDenomination(item);
      if (denomination) denominations.push(denomination);
    }
  }
  const status = typeof raw.status === "string" ? raw.status : "available";
  return {
    slug,
    kind: typeof raw.kind === "string" ? raw.kind : "gift_card",
    // Une copie publique ne doit jamais publier un brouillon : on borne aux
    // statuts publics connus, tout le reste retombe sur `available`.
    status: (PUBLIC_DIGITAL_STATUSES as string[]).includes(status) ? status : "available",
    platform: typeof raw.platform === "string" ? raw.platform : "",
    color:
      typeof raw.color === "string" && /^#[0-9a-f]{3,8}$/i.test(raw.color)
        ? raw.color
        : publicCatalogColor(slug),
    titleAr: typeof raw.titleAr === "string" ? raw.titleAr : "",
    titleEn: typeof raw.titleEn === "string" ? raw.titleEn : "",
    descriptionAr: typeof raw.descriptionAr === "string" ? raw.descriptionAr : "",
    descriptionEn: typeof raw.descriptionEn === "string" ? raw.descriptionEn : "",
    image: typeof raw.image === "string" ? raw.image : "",
    regions: stringList(raw.regions),
    featuresAr: withDefaultList(stringList(raw.featuresAr), PUBLIC_FEATURES_AR),
    featuresEn: withDefaultList(stringList(raw.featuresEn), PUBLIC_FEATURES_EN),
    deliveryNoteAr: withDefaultText(raw.deliveryNoteAr, PUBLIC_DELIVERY_AR),
    deliveryNoteEn: withDefaultText(raw.deliveryNoteEn, PUBLIC_DELIVERY_EN),
    denominations,
    sortOrder: Number.isFinite(Number(raw.sortOrder)) ? Number(raw.sortOrder) : 0,
    ...(raw.pinned === true ? { pinned: true } : {}),
  };
}

function parseDenomination(raw: unknown): PublicCatalogDenomination | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const priceUsd = Number(raw.priceUsd);
  if (!id || !Number.isFinite(priceUsd) || priceUsd <= 0) return null;
  return {
    id,
    label: typeof raw.label === "string" ? raw.label : "",
    faceValue: typeof raw.faceValue === "string" ? raw.faceValue : "",
    region: typeof raw.region === "string" ? raw.region : "GLOBAL",
    priceUsd,
    available: raw.available === true,
    maxQuantity: Number.isFinite(Number(raw.maxQuantity)) ? Number(raw.maxQuantity) : null,
    minQuantity: Number.isFinite(Number(raw.minQuantity)) ? Number(raw.minQuantity) : null,
    fields: Array.isArray(raw.fields)
      ? raw.fields.filter(isRecord).map((field) => ({
          key: String(field.key ?? ""),
          label: String(field.label ?? ""),
          type: String(field.type ?? "text"),
        }))
      : undefined,
  };
}

/**
 * Projette un `DigitalProduct` du catalogue de production vers sa forme
 * PUBLIQUE. C'est la seule transformation autorisée : elle énumère les champs
 * conservés, elle ne recopie jamais un objet entier.
 *
 * Un produit sans montant vendable n'est pas publié (même règle que la
 * vitrine de production : ne pas afficher une fiche qu'on ne peut pas vendre).
 */
export function toPublicCatalogProduct(product: DigitalProduct): PublicCatalogProduct | null {
  const denominations: PublicCatalogDenomination[] = (product.denominations ?? [])
    .filter(
      (denomination) =>
        Number.isFinite(denomination.priceUsd) && denomination.priceUsd > 0,
    )
    .map((denomination) => ({
      id: denomination.id,
      label: denomination.label,
      faceValue: denomination.faceValue,
      region: denomination.region,
      priceUsd: Math.round(denomination.priceUsd * 100) / 100,
      available: denomination.available === true,
      maxQuantity:
        typeof denomination.maxQuantity === "number" && Number.isFinite(denomination.maxQuantity)
          ? denomination.maxQuantity
          : null,
      minQuantity:
        typeof denomination.minQuantity === "number" && Number.isFinite(denomination.minQuantity)
          ? denomination.minQuantity
          : null,
      ...(denomination.fields && denomination.fields.length > 0
        ? {
            fields: denomination.fields.map((field) => ({
              key: field.key,
              label: field.label,
              type: field.type,
            })),
          }
        : {}),
    }));
  if (denominations.length === 0) return null;
  const status = (PUBLIC_DIGITAL_STATUSES as string[]).includes(product.status)
    ? product.status
    : "available";
  return {
    slug: product.slug,
    kind: product.kind,
    status,
    platform: product.platform,
    color: product.color,
    titleAr: product.titleAr,
    titleEn: product.titleEn,
    descriptionAr: product.descriptionAr,
    descriptionEn: product.descriptionEn,
    image: product.image,
    regions: [...(product.regions ?? [])],
    featuresAr: [...(product.featuresAr ?? [])],
    featuresEn: [...(product.featuresEn ?? [])],
    deliveryNoteAr: product.deliveryNoteAr,
    deliveryNoteEn: product.deliveryNoteEn,
    denominations,
    sortOrder: Number.isFinite(product.sortOrder) ? product.sortOrder : 0,
    ...(product.pinned === true ? { pinned: true } : {}),
  };
}

/**
 * Construit l'artefact à publier à partir du catalogue de production.
 * Idempotent et déterministe : deux exécutions sur le même catalogue
 * produisent le même fichier (hors `generatedAt`).
 */
export function toPublicCatalogArtifact(
  products: readonly DigitalProduct[],
  options: { fetchedAt: string; syncErrors?: readonly string[] },
): PublicCatalogArtifact {
  const seen = new Set<string>();
  const published: PublicCatalogProduct[] = [];
  for (const product of products) {
    if (!product.slug || seen.has(product.slug)) continue;
    const projected = toPublicCatalogProduct(product);
    if (!projected) continue;
    seen.add(product.slug);
    published.push(projected);
  }
  published.sort((a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug));
  return {
    schema: PUBLIC_CATALOG_SCHEMA,
    source: "fazercards-public",
    generatedAt: new Date(options.fetchedAt).toISOString(),
    total: published.length,
    syncErrors: (options.syncErrors ?? []).slice(0, 20),
    products: published,
  };
}

/**
 * Convertit un produit public en `DigitalProduct` affichable.
 *
 * Le `status` est forcé à `coming_soon` EN APERÇU PUBLIC : la fiche se
 * consulte (contenu, régions, prix, SEO) mais n'est jamais « vendable »
 * (`isSellable()` exige `available`) — la caisse est de toute façon fermée par
 * le garde serveur, ceci est la seconde barrière, côté données.
 *
 * ⚠️ Les MONTANTS restent `available: true` : c'est ce qui permet d'afficher
 * un prix (« à partir de », grille, Mini App). Les masquer casserait
 * l'affichage (constaté sur `/tg` : catalogue réduit à la seule fiche
 * maison) sans rien ajouter à la sécurité — la non-vente vient du statut de
 * la FICHE et du garde serveur, jamais d'un prix caché.
 *
 * `supplier` est volontairement OMIS : aucune route de commande ne doit
 * pouvoir router une fiche d'aperçu vers le fournisseur.
 */
export function publicProductToDigital(
  product: PublicCatalogProduct,
  index: number,
): DigitalProduct {
  const denominations: DigitalDenomination[] = product.denominations.map((denomination) => ({
    id: denomination.id,
    label: denomination.label,
    faceValue: denomination.faceValue,
    region: denomination.region,
    priceUsd: denomination.priceUsd,
    available: denomination.available,
    maxQuantity: denomination.maxQuantity ?? null,
    minQuantity: denomination.minQuantity ?? null,
    fields: denomination.fields ?? [],
  }));
  return {
    // L'identifiant public EST le slug : aucun préfixe interne ne doit
    // apparaître dans le HTML, le JSON-LD ou une URL partagée.
    id: product.slug,
    slug: product.slug,
    kind: product.kind as DigitalProduct["kind"],
    status: "coming_soon",
    platform: product.platform,
    color: product.color,
    titleAr: product.titleAr,
    titleEn: product.titleEn,
    descriptionAr: product.descriptionAr,
    descriptionEn: product.descriptionEn,
    image: product.image,
    regions: product.regions.length > 0 ? product.regions : ["GLOBAL"],
    featuresAr: product.featuresAr,
    featuresEn: product.featuresEn,
    deliveryNoteAr: product.deliveryNoteAr,
    deliveryNoteEn: product.deliveryNoteEn,
    denominations,
    sortOrder: product.sortOrder ?? index,
    ...(product.pinned ? { pinned: true } : {}),
    fulfillment: "manual",
  };
}

/** Convertit tout un artefact en catalogue affichable. */
export function publicArtifactToDigital(
  artifact: PublicCatalogArtifact,
): DigitalProduct[] {
  return artifact.products.map((product, index) => publicProductToDigital(product, index));
}

/**
 * Statistiques publiques d'un catalogue (pour le rapport et `/api/health`) :
 * nombre de fiches par nature et nombre de plateformes. Aucune donnée interne.
 */
export function publicCatalogStats(products: readonly DigitalProduct[]): {
  total: number;
  byKind: Record<string, number>;
  platforms: number;
} {
  const byKind: Record<string, number> = {};
  const platforms = new Set<string>();
  for (const product of products) {
    byKind[product.kind] = (byKind[product.kind] ?? 0) + 1;
    if (product.platform) platforms.add(product.platform);
  }
  return { total: products.length, byKind, platforms: platforms.size };
}

/* ------------------------------------------------------------------------ *
 * Politique de service de la copie publique
 * ------------------------------------------------------------------------ */

/**
 * Origine du catalogue servi à la vitrine. Sert au diagnostic (`/api/health`)
 * et à l'interface (bandeau honnête sur la fraîcheur d'une copie).
 */
export type CatalogSource =
  /** Catalogue live du fournisseur (production, clé présente). */
  | "fazercards-live"
  /** Fiches historiques de la base (fournisseur non configuré). */
  | "database"
  /** Copie publique datée (Preview sans clé fournisseur). */
  | "public-artifact"
  /** Fiches de démonstration codées en dur (dernier recours). */
  | "seed";

/**
 * Faut-il tenter de servir la COPIE PUBLIQUE ?
 *
 * Règles (ordonnées) :
 *  1. fournisseur configuré → NON : la production a sa source live, la copie
 *     n'est qu'un filet (elle n'est jamais prioritaire sur le live) ;
 *  2. copie absente → NON (l'appelant retombe sur la base / le seed) ;
 *  3. `publicOnly` faux (administration) → NON : l'admin ne doit jamais
 *     éditer une copie en lecture seule.
 *
 * ⚠️ Une copie PÉRIMÉE reste servie (`aged`/`stale` seulement signalent sa
 * fraîcheur) : retirer 1 000 fiches de la vitrine d'aperçu serait pire que
 * d'afficher des prix datés en le disant clairement.
 */
export function shouldUsePublicArtifact(options: {
  supplierConfigured: boolean;
  hasArtifact: boolean;
  publicOnly: boolean;
}): boolean {
  if (!options.publicOnly) return false;
  if (options.supplierConfigured) return false;
  return options.hasArtifact;
}

/**
 * Fusionne la copie publique avec les fiches maison (`digital-own-products`)
 * et les surcharges d'administration, puis restreint aux statuts publics.
 *
 * La copie est déjà en `coming_soon` (voir `publicProductToDigital`) : même
 * après surcharge, une fiche d'aperçu n'est jamais `available`. C'est
 * volontaire — l'aperçu ne vend pas.
 */
export function publicPreviewCatalog(
  products: readonly DigitalProduct[],
  publicOnly = true,
): DigitalProduct[] {
  if (!publicOnly) return [...products];
  return products.filter(
    (product) =>
      product.denominations.some(
        (denomination) =>
          Number.isFinite(denomination.priceUsd) && denomination.priceUsd > 0,
      ) && (PUBLIC_DIGITAL_STATUSES as string[]).includes(product.status),
  );
}

/* ------------------------------------------------------------------------ *
 * Synchronisation sécurisée depuis la vitrine de PRODUCTION
 * ------------------------------------------------------------------------ *
 *
 * Un déploiement Preview n'a AUCUN secret fournisseur, mais il peut lire le
 * catalogue PUBLIC que la production publie déjà sur
 * `/api/fazercards/catalog`. Cette route ne sert que des champs publics
 * (l'entête du fichier le documente) : aucun coût fournisseur, aucune clé.
 *
 * Les données reçues sont traitées comme NON FIABLES : elles repassent par la
 * même projection en liste blanche que l'artefact versionné, et un payload
 * qui contient un champ interne est refusé en bloc.
 */

/** Enveloppe renvoyée par `/api/fazercards/catalog` de production. */
export interface ProductionCatalogPayload {
  ok?: unknown;
  fetchedAt?: unknown;
  stale?: unknown;
  syncErrors?: unknown;
  products?: unknown;
  total?: unknown;
}

/**
 * Transforme la réponse de la vitrine de production en artefact public.
 * Renvoie `null` si la réponse est inexploitable (0 fiche, forme inattendue,
 * champ interne présent) : l'appelant retombe alors sur l'artefact versionné.
 */
export function artifactFromProductionPayload(
  payload: unknown,
): PublicCatalogArtifact | null {
  if (!isRecord(payload)) return null;
  if (payload.ok !== true) return null;
  if (!Array.isArray(payload.products)) return null;
  const fetchedAt = typeof payload.fetchedAt === "string" ? payload.fetchedAt : "";
  const generatedAt = Number.isFinite(Date.parse(fetchedAt))
    ? new Date(fetchedAt).toISOString()
    : new Date().toISOString();

  const products: PublicCatalogProduct[] = [];
  const seen = new Set<string>();
  for (const item of payload.products) {
    const product = parseProduct(item);
    if (!product || seen.has(product.slug)) continue;
    // Une fiche sans montant vendable n'a rien à faire dans la copie publique.
    if (!product.denominations.some((denomination) => denomination.available)) continue;
    seen.add(product.slug);
    products.push(product);
  }
  if (products.length === 0) return null;

  // Refus en bloc d'un payload qui divulgue un champ interne (défense en
  // profondeur : la projection ci-dessus ne les copie jamais).
  const serialized = JSON.stringify(payload);
  if (PUBLIC_CATALOG_FORBIDDEN_KEYS.some((key) => serialized.includes(`"${key}"`))) {
    return null;
  }

  products.sort((a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug));
  return {
    schema: PUBLIC_CATALOG_SCHEMA,
    source: "fazercards-public",
    generatedAt,
    total: products.length,
    syncErrors: stringList(payload.syncErrors),
    products,
  };
}

/**
 * Verdict de synchronisation à distance : faut-il tenter l'appel ?
 *
 * Jamais depuis la production elle-même (la production a le catalogue live ;
 * s'appeler soi-même serait une boucle et une dépendance inutile) et seulement
 * si le fournisseur n'est pas configuré.
 */
export function shouldSyncFromProduction(options: {
  supplierConfigured: boolean;
  vercelEnv?: string | null;
  disabled?: boolean;
}): boolean {
  if (options.disabled) return false;
  if (options.supplierConfigured) return false;
  return String(options.vercelEnv ?? "").trim().toLowerCase() !== "production";
}
