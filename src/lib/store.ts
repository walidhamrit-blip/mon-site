import { measureTelegram } from "@/lib/telegram-performance";
import { normalizeLegacyWebsiteContent } from "@/lib/website-content-migration";
import { cache } from "react";
import { eq, inArray } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { settings } from "@/db/schema";
import { siteConfig } from "@/lib/config";
import { normalizePhoneCardPaymentsEnabled } from "@/lib/phone-card-core";
import { normalizeManualPaymentsConfig } from "@/lib/manual-payment-core";
import { normalizePayGateConfig } from "@/lib/paygate-config";
import { fazercardsMaxOrderUsd } from "@/lib/fazercards";
import { ensureDemoSeoFields, templateSeoCopy } from "@/lib/ai/seo-generator";
import {
  PROCESS_STEP_06_MARKER,
  migrateProcessHeading,
  withProcessStep06,
} from "@/lib/process-migration";
import {
  demos as defaultDemos,
  faqs as defaultFaqs,
  testimonials as defaultTestimonials,
  heroContent as defaultHero,
  servicesRibbonContent as defaultRibbon,
  defaultWhyUs,
  defaultProcess,
  defaultSectionHeadings,
  defaultHomeLayout,
  defaultAppsPage,
  defaultProductsPage,
  defaultVisuals,
} from "@/lib/content";
import {
  BUILTIN_SECTION_IDS,
  SECTION_HEADING_IDS,
  collectAllDemos,
  type CustomSiteSection,
  type Demo,
  type Faq,
  type HeroContent,
  type HomeLayoutConfig,
  type HomeSectionEntry,
  type ProcessStep,
  type RibbonContent,
  type SectionHeading,
  type SectionHeadings,
  type ShowcasePageConfig,
  type SiteContent,
  type Testimonial,
  type UpcomingCatalogItem,
  VISUAL_IMAGE_IDS,
  type WhyUsItem,
  type SiteVisualImage,
  type SiteVisuals,
} from "@/lib/site-types";

// Accès aux données « vivantes » du site (configuration + contenu éditables
// depuis le panneau d'administration). Toutes les lectures sont protégées :
// en cas d'indisponibilité de la base, on retombe proprement sur les
// valeurs par défaut codées dans src/lib/config.ts et src/lib/content.ts.

const KEY_CONFIG = "site_config";
// Clé séparée : un formulaire de réglages ouvert avant le changement ne peut
// pas réactiver accidentellement le paiement manuel en enregistrant ses autres champs.
const KEY_PHONE_CARD_PAYMENTS_ENABLED = "phone_card_payments_enabled";
const KEY_DEMOS = "content_demos";
const KEY_FAQS = "content_faqs";
const KEY_TESTIMONIALS = "content_testimonials";
const KEY_HERO = "content_hero";
const KEY_RIBBON = "content_ribbon";
const KEY_WHY_US = "content_why_us";
const KEY_PROCESS = "content_process";
const KEY_HEADINGS = "content_headings";
const KEY_LAYOUT = "content_layout";
const KEY_APPS_PAGE = "content_apps_page";
const KEY_PRODUCTS_PAGE = "content_products_page";
const KEY_VISUALS = "content_visuals";

export const SETTINGS_KEYS = {
  config: KEY_CONFIG,
  phoneCardPaymentsEnabled: KEY_PHONE_CARD_PAYMENTS_ENABLED,
  demos: KEY_DEMOS,
  faqs: KEY_FAQS,
  testimonials: KEY_TESTIMONIALS,
  hero: KEY_HERO,
  ribbon: KEY_RIBBON,
  whyUs: KEY_WHY_US,
  process: KEY_PROCESS,
  headings: KEY_HEADINGS,
  layout: KEY_LAYOUT,
  appsPage: KEY_APPS_PAGE,
  productsPage: KEY_PRODUCTS_PAGE,
  visuals: KEY_VISUALS,
} as const;

/** Liste fermée : ne jamais charger catalogues, journaux ou budgets fournisseur ici. */
const SITE_DATA_SETTING_KEYS = [...Object.values(SETTINGS_KEYS), PROCESS_STEP_06_MARKER];

export interface SiteData {
  config: typeof siteConfig;
  content: SiteContent;
}

/**
 * Retourne l'ensemble dédoublonné des sites connus du portfolio principal
 * et des sections personnalisées actives, afin que `/demos/[slug]` et
 * `/sitemap.xml` résolvent aussi tout site créé dans une section dédiée.
 */
export const getAllKnownDemos = collectAllDemos;

/** Fusionne une configuration enregistrée par-dessus les valeurs par défaut. */
export function mergeConfig(override: unknown, phoneCardPaymentsEnabled?: unknown): typeof siteConfig {
  const defaultMaxOrderUsd = fazercardsMaxOrderUsd();
  const baseWithEnv = {
    ...siteConfig,
    fazercards: {
      ...siteConfig.fazercards,
      maxOrderUsd: defaultMaxOrderUsd,
    },
  };
  if (!override || typeof override !== "object") {
    return baseWithEnv as unknown as typeof siteConfig;
  }
  const o = override as Record<string, unknown>;
  const base = baseWithEnv as unknown as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...base };
  for (const key of Object.keys(o)) {
    const value = o[key];
    if (value === undefined) continue;
    const baseValue = base[key];

    const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
    const isOldDefaultDomain = key === "domain" && normalized === "nukhba.ly";
    const isOldDefaultUrl =
      key === "url" && normalized.replace(/\/+$/, "") === "https://nukhba.ly";
    // Migrate only the historical placeholders; preserve custom admin contacts.
    const isOldDefaultContact =
      (key === "email" && normalized === "hello@nukhba.ly") ||
      ((key === "phone" || key === "whatsapp") &&
        normalized.replace(/\D/g, "") === "218912345678");
    if (isOldDefaultDomain || isOldDefaultUrl || isOldDefaultContact) {
      merged[key] = baseValue;
      continue;
    }

    // The unified offer supersedes legacy persisted tiers/20% fees. This is
    // read-time normalization only: existing orders and subscriptions are untouched.
    if (key === "pricing") {
      merged.pricing = siteConfig.pricing;
    } else if (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      baseValue !== null &&
      typeof baseValue === "object" &&
      !Array.isArray(baseValue)
    ) {
      merged[key] = { ...(baseValue as object), ...(value as object) };
    } else {
      merged[key] = value;
    }
  }
  // Owner confirmed 22:00 closing (2026-11-23). Correct known old defaults,
  // including the English 18:00 value observed publicly; leave bespoke schedules
  // and historical records untouched. No database write is performed here.
  if (merged.hours === "السبت - الخميس: 9:00 - 23:00") {
    merged.hours = siteConfig.hours;
  }
  if (merged.hoursEn === "Sat - Thu: 9:00 AM - 6:00 PM" ||
      merged.hoursEn === "Sat - Thu: 9:00 AM - 11:00 PM") {
    merged.hoursEn = siteConfig.hoursEn;
  }
  const stats = merged.stats as Record<string, unknown>;
  if (stats.delivery === "7 أيام") stats.delivery = siteConfig.stats.delivery;
  if (stats.deliveryEn === "7 days") stats.deliveryEn = siteConfig.stats.deliveryEn;
  const fzrRaw = merged.fazercards as {
    maxOrderUsd?: unknown;
    phoneCardRateMode?: unknown;
    phoneCardManualRateLyd?: unknown;
    phoneCardManualRateUpdatedAt?: unknown;
  } | undefined;
  const fzrMax = Number(fzrRaw?.maxOrderUsd);
  const manualRate = Number(fzrRaw?.phoneCardManualRateLyd);
  const manualRateDate = fzrRaw?.phoneCardManualRateUpdatedAt;
  merged.fazercards = {
    ...fzrRaw,
    maxOrderUsd:
      Number.isFinite(fzrMax) && fzrMax > 0 ? Math.round(fzrMax * 100) / 100 : defaultMaxOrderUsd,
    // Source unique : clé opérationnelle dédiée, jamais le formulaire global.
    phoneCardPaymentsEnabled: normalizePhoneCardPaymentsEnabled(phoneCardPaymentsEnabled),
    phoneCardRateMode: fzrRaw?.phoneCardRateMode === "manual" ? "manual" : "auto",
    phoneCardManualRateLyd:
      Number.isFinite(manualRate) && manualRate > 0 && manualRate <= 10_000
        ? Math.round(manualRate * 10_000) / 10_000
        : null,
    phoneCardManualRateUpdatedAt:
      typeof manualRateDate === "string" && Number.isFinite(Date.parse(manualRateDate))
        ? manualRateDate
        : null,
  };

  // Paiements manuels (Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna) : on normalise chaque
  // méthode au lieu de faire confiance à la valeur stockée. Une config
  // ancienne (bloc absent) retombe sur « tout désactivé, tout vide » — aucune
  // méthode n'est jamais supposée configurée.
  merged.manualPayments = normalizeManualPaymentsConfig(merged.manualPayments);
  merged.paygate = normalizePayGateConfig(merged.paygate);
  return merged as unknown as typeof siteConfig;
}

/** Ré-export : la normalisation vit dans le noyau pur (testable sans base). */
export { normalizeManualPaymentsConfig } from "@/lib/manual-payment-core";

/**
 * Résout le plafond de commande FazerCards en USD à partir des réglages
 * enregistrés dans `/admin/settings` (avec repli sur `FAZERCARDS_MAX_ORDER_USD` / 25 $).
 */
export async function resolveFazercardsMaxOrderUsd(): Promise<number> {
  try {
    const { config } = await getSiteData();
    return fazercardsMaxOrderUsd(config.fazercards?.maxOrderUsd);
  } catch {
    return fazercardsMaxOrderUsd();
  }
}

/**
 * Si la clé existe explicitement en base (`hasKey`), on respecte la liste
 * enregistrée (y compris vide `[]` lorsque l'administrateur a supprimé tous
 * les éléments d'une section). Sinon on retombe sur les valeurs par défaut.
 */
function resolveStoredList<T>(
  map: Map<string, unknown>,
  key: string,
  fallback: readonly unknown[],
): T[] {
  if (map.has(key) && Array.isArray(map.get(key))) {
    return map.get(key) as T[];
  }
  return fallback as T[];
}

function mergeObject<T extends object>(defaults: T, value: unknown): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaults;
  return { ...defaults, ...(value as Partial<T>) };
}

function resolveHero(value: unknown): HeroContent {
  const merged = mergeObject(defaultHero, value);
  return {
    ...merged,
    chipsAr: Array.isArray(merged.chipsAr) ? merged.chipsAr : defaultHero.chipsAr,
    chipsEn: Array.isArray(merged.chipsEn) ? merged.chipsEn : defaultHero.chipsEn,
  };
}

function resolveVisuals(value: unknown): SiteVisuals {
  const stored = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const result = {} as SiteVisuals;
  for (const id of VISUAL_IMAGE_IDS) {
    const merged = mergeObject(defaultVisuals[id], stored[id]);
    result[id] = {
      ...merged,
      // Une ancienne valeur vide ou corrompue ne doit jamais casser next/image.
      src: typeof merged.src === "string" && merged.src.trim()
        ? merged.src
        : defaultVisuals[id].src,
      altAr: typeof merged.altAr === "string" ? merged.altAr : defaultVisuals[id].altAr,
      altEn: typeof merged.altEn === "string" ? merged.altEn : defaultVisuals[id].altEn,
    } satisfies SiteVisualImage;
  }
  return result;
}

function resolveRibbon(map: Map<string, unknown>): RibbonContent {
  if (!map.has(KEY_RIBBON)) return defaultRibbon;
  const merged = mergeObject(defaultRibbon, map.get(KEY_RIBBON));
  return {
    ...merged,
    items: Array.isArray(merged.items) ? merged.items : defaultRibbon.items,
  };
}

function resolveHeadings(value: unknown): SectionHeadings {
  const result = { ...defaultSectionHeadings };
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const id of SECTION_HEADING_IDS) {
    const stored = (value as Record<string, unknown>)[id];
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      result[id] = {
        ...defaultSectionHeadings[id],
        ...(stored as Partial<SectionHeading>),
      };
    }
  }
  return result;
}

const LEGACY_PLACEHOLDER_SLUGS = new Set([
  "al-diwan-restaurant",
  "noor-clinic",
  "dar-property",
  "zay-boutique",
  "itqan-academy",
  "safir-hotel",
]);

/**
 * Démos retirées du catalogue par décision éditoriale. La galerie peut être
 * stockée en base (`settings.content_demos`) : sans ce filtre, une fiche
 * supprimée du code réapparaîtrait tant que l'administrateur n'a pas
 * réenregistré la liste depuis /admin. Le slug reste réservé — une ancienne
 * fiche ne peut pas revenir par une sauvegarde antérieure.
 */
const RETIRED_DEMO_SLUGS = new Set([
  "cabinet-sante-medecin",
  "al-massa-mattresses",
  "cinematic-scroll",
]);

/**
 * Modèles du catalogue codé qui doivent toujours figurer dans la galerie
 * publique, même si la liste enregistrée en base (`content_demos`) ne les
 * contient pas. Sans ce filet, une sauvegarde admin partie d'une ancienne
 * liste fait définitivement disparaître des démos pourtant mergées dans le
 * code — cas réel de décembre 2026 : `fashion-2` (Atelier Véra) et
 * `boutique-vetements-orientales` (Olfa Création), ajoutées par PR le
 * 2026-12-24, étaient absentes de la galerie en production faute d'avoir
 * été réenregistrées dans la liste en base. La déduplication se fait par
 * slug ET par URL d'aperçu normalisée : une fiche renommée dans l'admin
 * (slug différent, même `previewUrl`) ne crée pas de doublon. Toutes les
 * autres suppressions admin restent respectées (voir `resolveDemos`).
 */
const ALWAYS_INCLUDED_DEMO_SLUGS = new Set([
  "fashion-2",
  "boutique-vetements-orientales",
  "elara-maison-beaute",
  "argima-maison-beaute",
]);

const DEMO_SEO_KEYS = [
  "metaTitle",
  "metaDescription",
  "metaTitleEn",
  "metaDescriptionEn",
  "imageAltAr",
  "imageAltEn",
] as const;

function pickDemoSeoField(
  key: (typeof DEMO_SEO_KEYS)[number],
  base: Demo,
  stored: Demo,
  storedTemplate: ReturnType<typeof templateSeoCopy>,
  baseTemplate: ReturnType<typeof templateSeoCopy>,
): string | undefined {
  const rawStored = stored[key]?.trim();
  const rawBase = base[key]?.trim();
  if (!rawStored) return rawBase;
  // Promeut le texte SEO optimisé en code lorsque la base ne contient que
  // le gabarit mécanique auto-généré, sans jamais écraser une saisie admin.
  if (
    rawBase &&
    rawBase !== storedTemplate[key] &&
    rawBase !== baseTemplate[key] &&
    (rawStored === storedTemplate[key] || rawStored === baseTemplate[key])
  ) {
    return rawBase;
  }
  return stored[key];
}

function backfillClassification(base: Demo, stored: Demo): Demo {
  const storedTemplate = templateSeoCopy(stored);
  const baseTemplate = templateSeoCopy(base);
  return {
    ...stored,
    planId: stored.planId ?? base.planId,
    categoryTier: stored.categoryTier ?? base.categoryTier,
    priceUsd: stored.priceUsd !== undefined ? stored.priceUsd : base.priceUsd,
    publishedAt: stored.publishedAt ?? base.publishedAt,
    metaTitle: pickDemoSeoField("metaTitle", base, stored, storedTemplate, baseTemplate),
    metaDescription: pickDemoSeoField("metaDescription", base, stored, storedTemplate, baseTemplate),
    metaTitleEn: pickDemoSeoField("metaTitleEn", base, stored, storedTemplate, baseTemplate),
    metaDescriptionEn: pickDemoSeoField("metaDescriptionEn", base, stored, storedTemplate, baseTemplate),
    imageAltAr: pickDemoSeoField("imageAltAr", base, stored, storedTemplate, baseTemplate),
    imageAltEn: pickDemoSeoField("imageAltEn", base, stored, storedTemplate, baseTemplate),
  };
}

/**
 * Résout la galerie des sites :
 * - Si `content_demos` n'a jamais été enregistré en base, retourne les démos par défaut.
 * - Si `content_demos` a été enregistré par l'administrateur, respecte exactement
 *   les ajouts ET les suppressions (sans réinjecter les sites supprimés) —
 *   à l'exception des modèles `ALWAYS_INCLUDED_DEMO_SLUGS`, réinjectés depuis
 *   le catalogue codé lorsqu'ils manquent à la liste en base (voir ci-dessus).
 */
function resolveDemos(map: Map<string, unknown>, fallback: readonly unknown[]): Demo[] {
  const defaults = (fallback as Demo[]).map((d) => ensureDemoSeoFields(d));
  if (!map.has(KEY_DEMOS)) return defaults;

  const value = map.get(KEY_DEMOS);
  if (!Array.isArray(value)) return defaults;

  const stored = (value as Demo[]).filter(
    (d) =>
      !RETIRED_DEMO_SLUGS.has(String(d?.slug ?? "").trim()) &&
      !(LEGACY_PLACEHOLDER_SLUGS.has(d.slug) && (!d.previewUrl || d.previewUrl === "#")),
  );

  const resolved = stored.map((item) => {
    const base = defaults.find(
      (def) =>
        def.slug === item.slug ||
        (Boolean(def.previewUrl) && def.previewUrl === item.previewUrl),
    );
    const merged = base ? backfillClassification(base, item) : item;
    return ensureDemoSeoFields(merged);
  });

  // Filet de sécurité : les modèles toujours inclus absents de la liste en
  // base (slug inconnu ET URL d'aperçu différente, slash final ignoré) sont
  // réinjectés depuis les défauts codés, en fin de liste — le tri public par
  // date de publication les replace ensuite en tête de galerie.
  // Clé de comparaison d'URL : schéma/hôte insensibles à la casse (une
  // saisie admin en `HTTPS://…` doit dédupliquer avec le défaut codé).
  const normalizePreviewUrl = (url?: string) => {
    const trimmed = String(url ?? "").trim();
    try {
      const parsed = new URL(trimmed);
      parsed.hash = "";
      parsed.search = "";
      return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
    } catch {
      return trimmed.replace(/[#?].*$/, "").replace(/\/+$/, "");
    }
  };
  const presentSlugs = new Set(resolved.map((d) => d.slug));
  const presentPreviewUrls = new Set(
    resolved.map((d) => normalizePreviewUrl(d.previewUrl)).filter(Boolean),
  );
  const forced = defaults.filter(
    (d) =>
      ALWAYS_INCLUDED_DEMO_SLUGS.has(d.slug) &&
      !presentSlugs.has(d.slug) &&
      !presentPreviewUrls.has(normalizePreviewUrl(d.previewUrl)),
  );
  return [...resolved, ...forced];
}

function resolveLayout(value: unknown): HomeLayoutConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      entries: defaultHomeLayout.entries.map((e) => ({ ...e })),
      customSections: [],
    };
  }
  const raw = value as Partial<HomeLayoutConfig>;
  const customSections: CustomSiteSection[] = Array.isArray(raw.customSections)
    ? raw.customSections.map((sec) => ({
        ...sec,
        variant: sec.variant === "cards" ? "cards" : "interactive",
        sites: Array.isArray(sec.sites)
          ? sec.sites.map((site) => ensureDemoSeoFields(site))
          : [],
      }))
    : [];

  const customIds = new Set(customSections.map((s) => s.id));
  const storedEntries: HomeSectionEntry[] = Array.isArray(raw.entries)
    ? raw.entries.filter((entry) => {
        if (entry.kind === "builtin") {
          return (
            Boolean(entry.builtinId) &&
            (BUILTIN_SECTION_IDS as readonly string[]).includes(entry.builtinId!)
          );
        }
        return Boolean(entry.customId) && customIds.has(entry.customId!);
      })
    : [];

  // S'assure que toute section native et toute section personnalisée figurent
  // dans `entries` (même désactivées) pour pouvoir être réactivées depuis l'admin.
  const seenBuiltin = new Set(
    storedEntries
      .filter((e) => e.kind === "builtin" && e.builtinId)
      .map((e) => e.builtinId!),
  );
  for (const builtinId of BUILTIN_SECTION_IDS) {
    if (!seenBuiltin.has(builtinId)) {
      storedEntries.push({
        key: builtinId,
        kind: "builtin",
        builtinId,
        enabled: true,
      });
    }
  }

  const seenCustom = new Set(
    storedEntries
      .filter((e) => e.kind === "custom" && e.customId)
      .map((e) => e.customId!),
  );
  for (const sec of customSections) {
    if (!seenCustom.has(sec.id)) {
      storedEntries.push({
        key: `custom:${sec.id}`,
        kind: "custom",
        customId: sec.id,
        enabled: true,
      });
    }
  }

  return {
    entries: storedEntries,
    customSections,
  };
}

function resolveShowcasePage(
  map: Map<string, unknown>,
  key: string,
  defaults: ShowcasePageConfig,
): ShowcasePageConfig {
  if (!map.has(key)) {
    return {
      ...defaults,
      items: defaults.items.map((item) => ({ ...item })),
    };
  }
  const merged = mergeObject(defaults, map.get(key));
  const rawItems: UpcomingCatalogItem[] = Array.isArray(merged.items)
    ? merged.items
    : defaults.items;
  return {
    ...merged,
    items: rawItems,
  };
}

/**
 * Migration unique de l'étape 06 — voir src/lib/process-migration.ts.
 *
 * L'écriture est déclenchée depuis une lecture (`getSiteData`) parce que le
 * site n'a aucun point d'entrée d'administration au déploiement : c'est le
 * seul endroit où l'on voit le contenu réellement servi. Elle est
 * idempotente, journalisée, et ne bloque jamais le rendu : en cas d'échec
 * (base inaccessible), la page s'affiche quand même avec l'étape 06 et la
 * migration est retentée au prochain rendu.
 */
let processStep06Migration: Promise<void> | null = null;

function persistProcessStep06(payload: {
  process: ProcessStep[] | null;
  headings: SectionHeadings | null;
}): Promise<void> {
  if (processStep06Migration) return processStep06Migration;
  processStep06Migration = (async () => {
    try {
      if (payload.process) await upsertSetting(KEY_PROCESS, payload.process);
      if (payload.headings) await upsertSetting(KEY_HEADINGS, payload.headings);
      await upsertSetting(PROCESS_STEP_06_MARKER, {
        migratedAt: new Date().toISOString(),
        reason: "process-step-06-handover-warranty",
      });
      console.log("[store] migration étape 06 appliquée : étape ajoutée au processus enregistré.");
    } catch (error) {
      processStep06Migration = null; // autorise une nouvelle tentative
      console.error(
        "[store] migration étape 06 impossible :",
        error instanceof Error ? error.message : error,
      );
    }
  })();
  return processStep06Migration;
}

/**
 * Construit `SiteData` à partir des lignes `settings` déjà lues.
 *
 * Fonction PURE (aucune base, aucun réseau) : c'est elle qui est mémoïsée
 * par `getSiteDataCached()`, ce qui permet de mettre en cache
 * l'assemblage sans mettre en cache la fonction qui touche à la base.
 */
export function buildSiteData(rows: { key: string; value: unknown }[]): SiteData {
    const map = new Map<string, unknown>(
      rows.map((r) => [r.key, ([KEY_HERO, KEY_WHY_US, KEY_PROCESS, KEY_HEADINGS, KEY_RIBBON, KEY_FAQS] as string[]).includes(r.key)
        ? normalizeLegacyWebsiteContent(r.value) : r.value] as [string, unknown]),
    );
    const headings = resolveHeadings(map.get(KEY_HEADINGS));
    const storedProcess = resolveStoredList<ProcessStep>(
      map,
      KEY_PROCESS,
      defaultProcess,
    );
    const step06 = withProcessStep06(storedProcess, defaultProcess);
    const headingFix = migrateProcessHeading(headings.process);
    if (headingFix.heading) headings.process = headingFix.heading;
    // Déjà migrée ? On respecte le choix de l'administrateur : une étape 06
    // supprimée volontairement ne doit pas réapparaître.
    if ((step06.added || headingFix.changed) && !map.has(PROCESS_STEP_06_MARKER)) {
      void persistProcessStep06({
        process: step06.added ? step06.steps : null,
        headings: headingFix.changed ? headings : null,
      });
    }
    return {
      config: mergeConfig(map.get(KEY_CONFIG), map.get(KEY_PHONE_CARD_PAYMENTS_ENABLED)),
      content: {
        demos: resolveDemos(map, defaultDemos),
        faqs: [
          ...defaultFaqs,
          ...resolveStoredList<Faq>(map, KEY_FAQS, []).filter(faq =>
            !defaultFaqs.some(base => base.qEn === faq.qEn || base.qAr === faq.qAr)),
        ],
        testimonials: resolveStoredList<Testimonial>(
          map,
          KEY_TESTIMONIALS,
          defaultTestimonials,
        ),
        hero: { ...resolveHero(map.get(KEY_HERO)), subtitleAr: defaultHero.subtitleAr,
          subtitleEn: defaultHero.subtitleEn, chipsAr: defaultHero.chipsAr, chipsEn: defaultHero.chipsEn },
        ribbon: resolveRibbon(map),
        whyUs: resolveStoredList<WhyUsItem>(map, KEY_WHY_US, defaultWhyUs),
        process: step06.steps,
        headings,
        layout: resolveLayout(map.get(KEY_LAYOUT)),
        appsPage: resolveShowcasePage(map, KEY_APPS_PAGE, defaultAppsPage),
        productsPage: resolveShowcasePage(map, KEY_PRODUCTS_PAGE, defaultProductsPage),
        visuals: resolveVisuals(map.get(KEY_VISUALS)),
      },
    };
}

/**
 * Données par défaut codées en dur — le repli historique quand la base est
 * indisponible (comportement inchangé depuis l'origine). Exporté pour le
 * mode statique de secours : `catalog-cache.ts` s'en sert SANS requête
 * Neon quand `NOKHBA_EMERGENCY_STATIC_MODE=1`. `getSiteData` lui-même
 * n'est jamais court-circuité : l'administration continue de lire la base.
 */
export function getDefaultSiteData(): SiteData {
  return {
    config: siteConfig,
    content: {
      demos: (defaultDemos as unknown as Demo[]).map((d) => ensureDemoSeoFields(d)),
      faqs: defaultFaqs as unknown as Faq[],
      testimonials: defaultTestimonials as unknown as Testimonial[],
      hero: defaultHero,
      ribbon: defaultRibbon,
      whyUs: defaultWhyUs,
      process: defaultProcess,
      headings: defaultSectionHeadings,
      layout: {
        entries: defaultHomeLayout.entries.map((e) => ({ ...e })),
        customSections: [],
      },
      appsPage: {
        ...defaultAppsPage,
        items: defaultAppsPage.items.map((item) => ({ ...item })),
      },
      productsPage: {
        ...defaultProductsPage,
        items: defaultProductsPage.items.map((item) => ({ ...item })),
      },
      visuals: resolveVisuals(null),
    },
  };
}

/**
 * Lit configuration + contenu depuis la base (avec repli sur les défauts).
 * Non mise en cache : appelée par le wrapper `getSiteDataCached` et par les
 * chemins qui ont besoin de la valeur FRAÎCHE (après une écriture admin).
 */
export async function getSiteData(): Promise<SiteData> {
  try {
    await measureTelegram("db_schema", () => ensureSchema());
    // Filtrage SQL, pas JavaScript : le catalogue FazerCards partage cette
    // table et ne doit jamais transiter pour afficher le thème ou le SEO.
    const rows = await measureTelegram("db_settings", () => db
      .select({ key: settings.key, value: settings.value })
      .from(settings)
      .where(inArray(settings.key, SITE_DATA_SETTING_KEYS)));
    return buildSiteData(rows);
  } catch (error) {
    console.error(
      "[store] lecture des réglages impossible :",
      error instanceof Error ? error.message : error,
    );
    return getDefaultSiteData();
  }
}

export const getSiteDataCached = cache(getSiteData);

export async function upsertSetting(key: string, value: unknown): Promise<void> {
  await ensureSchema();
  await db
    .insert(settings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, updatedAt: new Date() },
    });
  // Cache partagé (réglages + catalogue) et HTML public : une écriture admin
  // ne doit jamais attendre 5 minutes pour devenir visible.
  const { invalidateSiteCaches } = await import("@/lib/cache-invalidate");
  invalidateSiteCaches();
}

export async function deleteSetting(key: string): Promise<void> {
  await ensureSchema();
  await db.delete(settings).where(eq(settings.key, key));
  const { invalidateSiteCaches } = await import("@/lib/cache-invalidate");
  invalidateSiteCaches();
}
