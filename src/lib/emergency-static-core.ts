/**
 * Mode statique de secours — noyau PUR (aucune importation base/réseau/Next).
 *
 * Ce module est volontairement isolé du mode normal :
 * - il ne lit ni Neon, ni le fournisseur, ni aucun secret ;
 * - il ne connaît que le catalogue public préconstruit (snapshot JSON)
 *   et la préparation manuelle d'une commande WhatsApp ;
 * - quand `NOKHBA_EMERGENCY_STATIC_MODE` n'est pas activé, tout le site
 *   suit exactement son chemin habituel (voir les gardes dans
 *   `digital-store.ts` et `catalog-cache.ts`).
 *
 * Le snapshot est nettoyé par LISTE BLANCHE : seuls les champs publics
 * d'affichage survivent (noms, descriptions, prix, images, régions).
 * Les coûts fournisseur, identifiants internes et marges ne peuvent
 * jamais fuiter dans le catalogue de secours, même si la source de
 * régénération les contenait.
 */
import type { DigitalDenomination, DigitalKind, DigitalProduct } from "./digital-types.ts";

/* ---------------- Activation (configuration explicite) ----------------- */

/**
 * Variable d'environnement qui active le mode de secours.
 *
 * Choix délibéré : une variable SERVEUR (sans préfixe `NEXT_PUBLIC_`),
 * lue uniquement par les composants serveur. Les composants client
 * reçoivent le mode par props — aucun état « secours » ne dépend donc
 * d'un cache navigateur. Valeurs acceptées : `1` ou `true`
 * (insensible à la casse, espaces tolérés). Tout le reste = mode normal.
 */
export const EMERGENCY_STATIC_MODE_ENV = "NOKHBA_EMERGENCY_STATIC_MODE";

export function isEmergencyStaticMode(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const raw = env?.[EMERGENCY_STATIC_MODE_ENV]?.trim().toLowerCase();
  return raw === "1" || raw === "true";
}

/**
 * Segment de clé des caches partagés propre à chaque mode.
 *
 * Les entrées `unstable_cache` du mode normal et du mode secours ne doivent
 * JAMAIS se partager : une bascule ne doit ni servir le cache normal comme
 * secours, ni resservir le cache secours au retour au mode normal. La clé
 * inclut donc le mode ; tags et TTL restent ceux du mode normal (l'invalidation
 * par tag continue de purger les deux modes). La variable d'environnement est
 * figée au démarrage/déploiement : un changement de mode passe par un
 * redéploiement, qui démarre sur la nouvelle clé.
 */
export function emergencyCacheModeKey(
  env: Record<string, string | undefined> = process.env,
): "emergency-static" | "normal" {
  return isEmergencyStaticMode(env) ? "emergency-static" : "normal";
}

/** « Production » au sens de l'hébergeur : même règle que `next.config.ts`. */
export function isEmergencyProductionEnv(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const hosted = env?.VERCEL_ENV?.trim();
  if (hosted) return hosted === "production";
  return env?.NODE_ENV?.trim() === "production";
}

export type EmergencySnapshotActivation =
  | { ok: true }
  | { ok: false; reason: "seed_defaults_in_production" | "unknown_source_in_production" };

/**
 * Garde-fou d'activation : en production, seul un snapshot régénéré depuis
 * l'API publique réelle (`source: "public-api"`) peut être servi. Un snapshot
 * `seed-defaults` (fiches codées en dur) ou d'origine inconnue y est refusé —
 * mieux vaut un échec explicite qu'un faux catalogue présenté comme réel.
 * Hors production (dev, CI, démo locale), le snapshot seed reste utilisable.
 */
export function evaluateEmergencySnapshotActivation(
  snapshot: Pick<EmergencyCatalogSnapshot, "source">,
  env: Record<string, string | undefined> = process.env,
): EmergencySnapshotActivation {
  if (!isEmergencyProductionEnv(env)) return { ok: true };
  if (snapshot.source === "public-api") return { ok: true };
  return {
    ok: false,
    reason:
      snapshot.source === "seed-defaults"
        ? "seed_defaults_in_production"
        : "unknown_source_in_production",
  };
}

/* ------------------------------- Snapshot ------------------------------ */

export interface EmergencyCatalogSnapshot {
  version: number;
  /** Horodatage ISO de régénération du snapshot (transparence visiteur). */
  generatedAt: string | null;
  /** Origine des données : API publique du site ou fiches par défaut codées en dur. */
  source: "public-api" | "seed-defaults" | "unknown";
  products: DigitalProduct[];
}

/** Plafond de sécurité du snapshot (un catalogue réel en compte quelques centaines). */
const MAX_EMERGENCY_PRODUCTS = 5000;

const PUBLIC_STATUSES = new Set(["available", "coming_soon"]);
const DIGITAL_KINDS = new Set(["software_key", "gift_card", "game_topup", "subscription_code"]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const text = asString(item);
    if (text) out.push(text);
  }
  return out;
}

function asPositiveInt(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Arrondi monétaire en centimes (évite 0.1 + 0.2 = 0.30000000000000004). */
export function roundUsd(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function sanitizeDenomination(raw: unknown, index: number): DigitalDenomination | null {
  const denom = asRecord(raw);
  if (!denom) return null;
  const price = roundUsd(Number(denom.priceUsd));
  // Un montant sans prix positif et fini n'est jamais affichable ni facturable.
  if (!Number.isFinite(price) || price <= 0) return null;
  const label = asString(denom.label) || asString(denom.faceValue);
  if (!label) return null;
  const sanitized: DigitalDenomination = {
    id: asString(denom.id) || `denom-${index}`,
    label,
    faceValue: asString(denom.faceValue) || label,
    region: asString(denom.region) || "global",
    priceUsd: price,
    available: denom.available === true,
  };
  const noteAr = asString(denom.noteAr);
  if (noteAr) sanitized.noteAr = noteAr;
  const noteEn = asString(denom.noteEn);
  if (noteEn) sanitized.noteEn = noteEn;
  const faceCurrency = asString(denom.faceCurrency).toUpperCase();
  if (/^[A-Z]{3}$/.test(faceCurrency)) sanitized.faceCurrency = faceCurrency;
  const maxQuantity = asPositiveInt(denom.maxQuantity);
  if (maxQuantity) sanitized.maxQuantity = maxQuantity;
  const minQuantity = asPositiveInt(denom.minQuantity);
  if (minQuantity) sanitized.minQuantity = minQuantity;
  return sanitized;
}

function sanitizeProduct(raw: unknown, index: number): DigitalProduct | null {
  const product = asRecord(raw);
  if (!product) return null;
  const status = asString(product.status);
  // Seules les fiches publiques du mode normal ont le droit d'entrer dans
  // le snapshot : ni brouillons, ni archivées.
  if (!PUBLIC_STATUSES.has(status)) return null;
  const kind = asString(product.kind);
  if (!DIGITAL_KINDS.has(kind)) return null;
  const titleAr = asString(product.titleAr);
  const titleEn = asString(product.titleEn);
  if (!titleAr && !titleEn) return null;
  const denominations = (Array.isArray(product.denominations) ? product.denominations : [])
    .map((denom, denomIndex) => sanitizeDenomination(denom, denomIndex))
    .filter((denom): denom is DigitalDenomination => denom !== null);
  const sortOrder = Number(product.sortOrder);
  return {
    id: asString(product.id) || asString(product.slug) || `product-${index}`,
    slug: asString(product.slug) || asString(product.id),
    kind: kind as DigitalKind,
    status: status as DigitalProduct["status"],
    platform: asString(product.platform),
    color: asString(product.color) || "#555555",
    titleAr: titleAr || titleEn,
    titleEn: titleEn || titleAr,
    descriptionAr: asString(product.descriptionAr),
    descriptionEn: asString(product.descriptionEn),
    image: asString(product.image),
    regions: asStringList(product.regions),
    featuresAr: asStringList(product.featuresAr),
    featuresEn: asStringList(product.featuresEn),
    deliveryNoteAr: asString(product.deliveryNoteAr),
    deliveryNoteEn: asString(product.deliveryNoteEn),
    denominations,
    sortOrder: Number.isFinite(sortOrder) ? sortOrder : index,
    // Mode secours = livraison MANUELLE, toujours. Aucun `auto` ne survit.
    fulfillment: "manual",
    ...(product.pinned === true ? { pinned: true } : {}),
  };
}

/**
 * Nettoie un snapshot brut (JSON versionné ou réponse de l'API publique).
 * Retourne TOUJOURS une liste exploitable (vide si la source est inexploitable) :
 * l'appelant affiche alors un état vide explicite, jamais de faux catalogue.
 */
export function sanitizeEmergencyCatalog(raw: unknown): EmergencyCatalogSnapshot {
  const root = asRecord(raw);
  const candidates = Array.isArray(raw)
    ? raw
    : Array.isArray(root?.products)
      ? root.products
      : [];
  const products: DigitalProduct[] = [];
  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  for (const [index, candidate] of candidates.entries()) {
    if (products.length >= MAX_EMERGENCY_PRODUCTS) break;
    const product = sanitizeProduct(candidate, index);
    if (!product || !product.slug) continue;
    if (seenIds.has(product.id) || seenSlugs.has(product.slug)) continue;
    seenIds.add(product.id);
    seenSlugs.add(product.slug);
    products.push(product);
  }
  const generatedAtRaw = asString(root?.generatedAt);
  const sourceRaw = asString(root?.source);
  return {
    version: Number.isFinite(Number(root?.version)) ? Number(root!.version) : 1,
    generatedAt: generatedAtRaw && !Number.isNaN(Date.parse(generatedAtRaw)) ? generatedAtRaw : null,
    source:
      sourceRaw === "public-api" || sourceRaw === "seed-defaults" ? sourceRaw : "unknown",
    products,
  };
}

/* ------------------------ Commande manuelle ---------------------------- */

/**
 * Montants réellement commandables en mode secours.
 *
 * Double condition, jamais affaiblie : la fiche doit être `available` ET le
 * montant doit être marqué disponible au snapshot. Une fiche `coming_soon`
 * — même avec des montants artificiellement marqués `available` dans la
 * copie locale — n'ouvre AUCUNE commande : l'interface ne propose alors
 * qu'une demande de renseignement, sans prix présenté comme commandable.
 * La disponibilité fournisseur en temps réel n'est jamais affirmée ici.
 */
export function emergencyOrderableDenominations(
  product: Pick<DigitalProduct, "status" | "denominations">,
): DigitalDenomination[] {
  if (product.status !== "available") return [];
  return product.denominations.filter(
    (denomination) => denomination.available && denomination.priceUsd > 0,
  );
}

/** Vrai si ce montant précis peut être commandé manuellement (voir ci-dessus). */
export function isEmergencyOrderableDenomination(
  product: Pick<DigitalProduct, "status" | "denominations">,
  denomination: DigitalDenomination,
): boolean {
  return emergencyOrderableDenominations(product).some((item) => item.id === denomination.id);
}

/** Bornes absolues d'une quantité manuelle (le catalogue peut resserrer). */
export const EMERGENCY_MIN_QUANTITY = 1;
export const EMERGENCY_MAX_QUANTITY = 99;

export interface EmergencyQuantityDenomination {
  priceUsd: number;
  minQuantity?: number | null;
  maxQuantity?: number | null;
}

/** Quantité minimale applicable : contrainte du catalogue si elle existe, sinon 1. */
export function emergencyMinQuantity(denomination: EmergencyQuantityDenomination): number {
  const stored = asPositiveInt(denomination.minQuantity);
  return stored ? Math.max(EMERGENCY_MIN_QUANTITY, stored) : EMERGENCY_MIN_QUANTITY;
}

/** Quantité maximale applicable : contrainte du catalogue bornée par le plafond secours. */
export function emergencyMaxQuantity(denomination: EmergencyQuantityDenomination): number {
  const stored = asPositiveInt(denomination.maxQuantity);
  const cap = stored ?? EMERGENCY_MAX_QUANTITY;
  return Math.max(emergencyMinQuantity(denomination), Math.min(cap, EMERGENCY_MAX_QUANTITY));
}

/** Ramène une saisie à un entier dans [min, max] du montant choisi. */
export function clampEmergencyQuantity(
  value: number,
  denomination: EmergencyQuantityDenomination,
): number {
  const min = emergencyMinQuantity(denomination);
  const max = emergencyMaxQuantity(denomination);
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export type EmergencyQuantityValidation =
  | { ok: true; quantity: number }
  | { ok: false; reason: "not_an_integer" | "below_minimum" | "above_maximum" };

/**
 * Valide une quantité SANS la corriger silencieusement : l'interface
 * affiche la raison, le total n'est calculé que sur une valeur valide.
 */
export function validateEmergencyQuantity(
  value: number,
  denomination: EmergencyQuantityDenomination,
): EmergencyQuantityValidation {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    return { ok: false, reason: "not_an_integer" };
  }
  if (value < emergencyMinQuantity(denomination)) return { ok: false, reason: "below_minimum" };
  if (value > emergencyMaxQuantity(denomination)) return { ok: false, reason: "above_maximum" };
  return { ok: true, quantity: value };
}

export interface EmergencyOrderLine {
  /** Titre du produit dans la langue du message. */
  productTitle: string;
  /** Libellé du montant (« $10 », face value…). */
  denominationLabel: string;
  /** Région du montant, si connue. */
  region?: string;
  /** Valeur faciale, si différente du libellé. */
  faceValue?: string;
  unitPriceUsd: number;
  quantity: number;
}

export function emergencyLineTotalUsd(line: EmergencyOrderLine): number {
  return roundUsd(line.unitPriceUsd * line.quantity);
}

export function emergencyOrderTotalUsd(lines: readonly EmergencyOrderLine[]): number {
  return roundUsd(lines.reduce((sum, line) => sum + emergencyLineTotalUsd(line), 0));
}

function formatUsd(value: number): string {
  return roundUsd(value).toFixed(2);
}

/**
 * Message WhatsApp de la commande manuelle.
 *
 * Le texte dit explicitement qu'il s'agit d'une DEMANDE manuelle non
 * enregistrée et non confirmée : le propriétaire confirme la
 * disponibilité, le moyen de paiement manuel et la livraison du code.
 * Le message ne prétend jamais qu'une commande a été créée en base.
 */
export function buildEmergencyWhatsAppMessage(input: {
  locale: "ar" | "en";
  lines: readonly EmergencyOrderLine[];
  /** Demande de disponibilité quand aucun montant n'est commandable. */
  enquiryProductTitle?: string;
  note?: string;
}): string {
  const ar = input.locale === "ar";
  const note = (input.note ?? "").trim().slice(0, 500);
  const lines: string[] = [];
  if (ar) {
    lines.push("مرحباً نخبة — طلب يدوي (وضع الطوارئ)");
    if (input.enquiryProductTitle) {
      lines.push(`أرغب في التحقق من توفر هذا المنتج: ${input.enquiryProductTitle}`);
    }
    for (const line of input.lines) {
      lines.push(`المنتج: ${line.productTitle}`);
      const amountParts = [line.denominationLabel];
      if (line.faceValue && line.faceValue !== line.denominationLabel) amountParts.push(line.faceValue);
      if (line.region) amountParts.push(line.region);
      lines.push(`المبلغ: ${amountParts.join(" · ")}`);
      lines.push(`سعر الوحدة: ${formatUsd(line.unitPriceUsd)} USD`);
      lines.push(`الكمية: ${line.quantity}`);
      lines.push(`المجموع الفرعي: ${formatUsd(emergencyLineTotalUsd(line))} USD`);
    }
    if (input.lines.length > 0) {
      lines.push(`المجموع: ${formatUsd(emergencyOrderTotalUsd(input.lines))} USD`);
    }
    if (note) lines.push(`ملاحظة: ${note}`);
    lines.push(
      "هذا طلب يدوي وليس طلباً مسجلاً أو مؤكداً تلقائياً. المرجو تأكيد التوفر وطريقة الدفع اليدوي وتسليم الكود يدوياً.",
    );
  } else {
    lines.push("Hello Nokhba — manual order request (emergency mode)");
    if (input.enquiryProductTitle) {
      lines.push(`Please check availability of: ${input.enquiryProductTitle}`);
    }
    for (const line of input.lines) {
      lines.push(`Product: ${line.productTitle}`);
      const amountParts = [line.denominationLabel];
      if (line.faceValue && line.faceValue !== line.denominationLabel) amountParts.push(line.faceValue);
      if (line.region) amountParts.push(line.region);
      lines.push(`Amount: ${amountParts.join(" · ")}`);
      lines.push(`Unit price: ${formatUsd(line.unitPriceUsd)} USD`);
      lines.push(`Quantity: ${line.quantity}`);
      lines.push(`Subtotal: ${formatUsd(emergencyLineTotalUsd(line))} USD`);
    }
    if (input.lines.length > 0) {
      lines.push(`Total: ${formatUsd(emergencyOrderTotalUsd(input.lines))} USD`);
    }
    if (note) lines.push(`Note: ${note}`);
    lines.push(
      "This is a manual request — NOT automatically registered or confirmed. Please confirm availability, the manual payment method and manual code delivery.",
    );
  }
  return lines.join("\n");
}

/**
 * Construit le lien `wa.me` officiel. Retourne `null` si le numéro
 * configuré n'est pas un numéro plausible (7–15 chiffres, format E.164
 * sans le « + ») : l'interface affiche alors le récapitulatif à copier
 * et le numéro à composer manuellement, au lieu d'un lien cassé.
 */
export function buildEmergencyWhatsAppUrl(phone: string, message: string): string | null {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  const text = message.trim();
  return text ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : `https://wa.me/${digits}`;
}
