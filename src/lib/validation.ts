import { z } from "zod";
import { LEAD_STATUSES } from "@/lib/site-types";
import { DIGITAL_KINDS, DIGITAL_STATUSES } from "@/lib/digital-types";
import { DEFAULT_THEME_ID } from "@/lib/themes";
import { isValidDemoPublicationDate } from "@/lib/demo-order";
import {
  MANUAL_PAYMENT_CURRENCIES,
  MANUAL_PAYMENT_LIMITS,
  MANUAL_PAYMENT_METHODS,
  MANUAL_PAYMENT_METHOD_CURRENCIES,
  MANUAL_PAYMENT_METHOD_DEFAULT_CURRENCY,
  type ManualPaymentMethodSettings,
} from "@/lib/manual-payment-core";
import {
  DEFAULT_PAYGATE_CONFIG,
  PAYGATE_CLOAK_MODES,
  isForbiddenTokenContractAddress,
  isPayGateSharedDomain,
  isValidPayGateWallet,
} from "@/lib/paygate-config";
import { isValidWebhookUrl } from "@/lib/webhook-validate";

/* ---------- Paiements manuels sans passerelle (Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna) ---------- */

/**
 * Une méthode de paiement manuel, telle que saisie dans /admin → Réglages.
 *
 * Le compte à créditer est facultatif au niveau Zod (on peut vouloir préparer
 * un réglage sans l'activer) mais la normalisation serveur refermera la
 * méthode si le compte est vide : aucun client ne doit pouvoir choisir une
 * option sans destination.
 */
const manualPaymentMethodBaseSchema = (
  method: (typeof MANUAL_PAYMENT_METHODS)[number],
) =>
  z.object({
    enabled: z.boolean().default(false),
    account: z.string().trim().max(MANUAL_PAYMENT_LIMITS.account).default(""),
    beneficiary: z.string().trim().max(MANUAL_PAYMENT_LIMITS.beneficiary).default(""),
    currency: z.enum(MANUAL_PAYMENT_CURRENCIES).default(
      MANUAL_PAYMENT_METHOD_DEFAULT_CURRENCY[method],
    ),
    rate: z.coerce
      .number()
      .min(0.000001, "Le taux doit être supérieur à zéro.")
      .max(100_000, "Le taux est invraisemblable.")
      .nullable()
      .default(null),
    feePercent: z.coerce
      .number()
      .min(0, "La majoration ne peut pas être négative.")
      .max(100, "La majoration ne peut pas dépasser 100 %.")
      .default(0),
    instructions: z.string().trim().max(MANUAL_PAYMENT_LIMITS.note).default(""),
    qrImage: z
      .string()
      .trim()
      .max(MANUAL_PAYMENT_LIMITS.qrImage)
      .refine((value) => {
        if (value === "") return true;
        if (value.startsWith("/")) {
          return !value.startsWith("//") && !/[\\\u0000-\u001f]/.test(value);
        }
        try {
          return new URL(value).protocol === "https:";
        } catch {
          return false;
        }
      }, "Utilisez un chemin local (/…) ou une URL HTTPS")
      .default(""),
    // RIB bancaire alternatif (virement entrant, ex. IZI Zitouna) :
    // facultatif, chiffres / lettres majuscules / espaces uniquement.
    bankRib: z
      .string()
      .trim()
      .max(MANUAL_PAYMENT_LIMITS.bankRib,
        `Le RIB ne peut pas dépasser ${MANUAL_PAYMENT_LIMITS.bankRib} caractères.`)
      .refine((value) => value === "" || /^[0-9A-Z ]+$/.test(value),
        "Le RIB ne peut contenir que des chiffres, des espaces et des lettres majuscules.")
      .default(""),
  });

export const manualPaymentMethodSchema = manualPaymentMethodBaseSchema;

const methodSchema = (method: (typeof MANUAL_PAYMENT_METHODS)[number]) =>
  manualPaymentMethodBaseSchema(method).superRefine((value, ctx) => {
    const allowed = MANUAL_PAYMENT_METHOD_CURRENCIES[method];
    if (!allowed.includes(value.currency)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currency"],
        message: `${method} accepte uniquement : ${allowed.join(", ")}.`,
      });
    }
  });

export const manualPaymentsConfigSchema = z.object(
  Object.fromEntries(
    MANUAL_PAYMENT_METHODS.map((method) => [
      method,
      methodSchema(method).default(() =>
        defaultManualPaymentConfig(MANUAL_PAYMENT_METHOD_DEFAULT_CURRENCY[method]),
      ),
    ]),
  ) as Record<
    (typeof MANUAL_PAYMENT_METHODS)[number],
    z.ZodDefault<ReturnType<typeof methodSchema>>
  >,
);

export function defaultManualPaymentConfig(
  currency: ManualPaymentMethodSettings["currency"] = "USD",
): ManualPaymentMethodSettings & { qrImage: string; bankRib: string } {
  return {
    enabled: false,
    account: "",
    beneficiary: "",
    currency,
    rate: null,
    feePercent: 0,
    instructions: "",
    qrImage: "",
    bankRib: "",
  };
}

/* ---------- Passerelle Carte Bancaire → USDC Polygon (PayGate.to) ---------- */

export const payGateConfigSchema = z
  .object({
    enabled: z.boolean().default(DEFAULT_PAYGATE_CONFIG.enabled),
    usdcPolygonWallet: z
      .string()
      .trim()
      .max(120)
      .default(DEFAULT_PAYGATE_CONFIG.usdcPolygonWallet),
    minOrderUsd: z.coerce
      .number()
      .min(1, "Le montant minimum doit être d'au moins 1 $.")
      .max(10_000, "Le montant minimum ne peut pas dépasser 10 000 $.")
      .default(DEFAULT_PAYGATE_CONFIG.minOrderUsd),
    feePercent: z.coerce
      .number()
      .min(0, "La majoration carte ne peut pas être négative.")
      .max(50, "La majoration carte ne peut pas dépasser 50 %.")
      .default(DEFAULT_PAYGATE_CONFIG.feePercent),
    minReceivedRatio: z.coerce
      .number()
      .min(0.5, "Le ratio minimal reçu doit être d'au moins 0,50 (50 %).")
      .max(1, "Le ratio minimal reçu ne peut pas dépasser 1,00 (100 %).")
      .default(DEFAULT_PAYGATE_CONFIG.minReceivedRatio),
    provider: z.string().trim().max(40).default(DEFAULT_PAYGATE_CONFIG.provider),
    cloakMode: z.enum(PAYGATE_CLOAK_MODES).default(DEFAULT_PAYGATE_CONFIG.cloakMode),
    apiDomain: z.string().trim().max(253).default(DEFAULT_PAYGATE_CONFIG.apiDomain),
    checkoutDomain: z
      .string()
      .trim()
      .max(253)
      .default(DEFAULT_PAYGATE_CONFIG.checkoutDomain),
  })
  .superRefine((value, ctx) => {
    const wallet = value.usdcPolygonWallet.trim();
    if (!wallet && value.enabled) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["usdcPolygonWallet"],
        message:
          "Renseignez votre portefeuille personnel Polygon (0x…) avant d'activer la carte bancaire.",
      });
      return;
    }
    if (wallet) {
      if (isForbiddenTokenContractAddress(wallet)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["usdcPolygonWallet"],
          message:
            "Cette adresse est le contrat du jeton USDC/USDT (et non votre portefeuille personnel) : les fonds y seraient perdus.",
        });
      } else if (!isValidPayGateWallet(wallet)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["usdcPolygonWallet"],
          message:
            "Adresse EVM invalide : elle doit commencer par 0x suivi de 40 caractères hexadécimaux.",
        });
      }
    }
    if (
      value.cloakMode === "custom_domain" &&
      (!value.checkoutDomain.trim() || isPayGateSharedDomain(value.checkoutDomain))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["checkoutDomain"],
        message:
          "En mode Sous-domaine personnalisé, saisissez votre propre sous-domaine (ex. pay.votredomaine.com) et non un domaine partagé paygate.to / paygate.sbs.",
      });
    }
  })
  .default({ ...DEFAULT_PAYGATE_CONFIG });

/* ---------- Nouvelle demande (formulaire public -> /api/lead) ---------- */

/*
 * Découverte du 20/12/2026 dans `/admin/leads` : une salve de sondes XSS
 * stockées (marqueur `ZQ272009`, une variable `window.__zqN` par champ —
 * `<img onerror>`, `"><svg onload>`, `</td><script>`, `</script><script>`,
 * `{{7*7}}`…). Ces charges n'ont PAS été exécutées à l'affichage (React
 * échappe `{value}`, les e-mails passent par `escapeHtml`, Telegram par
 * `escapeTelegramHtml`, l'export CSV par `csvCell`) — la preuve : elles
 * s'affichent en texte brut dans l'administration. Mais elles étaient
 * entrées en base : les anciens schémas acceptaient n'importe quelle
 * chaîne pour les champs « à choix », donc un POST direct contournait les
 * `<select>` du formulaire. Les listes fermées ci-dessous (clés de
 * `lead-fields.ts`, plus les sentinelles du formulaire d'audit) et le
 * rejet des métacaractères HTML sur les champs libres ajoutent une
 * défense en profondeur : la charge n'est même plus stockée. L'encodage à
 * la sortie reste la barrière principale — ne jamais s'y substituer.
 *
 * Campagne du 29/11/2026 (marqueur `P3cfec0d94`, `source=p3`), même
 * pattern sur trois autres classes : injection SQL temporelle
 * (`pg_sleep(3)`, `SLEEP(3)`, `||…||`), injection de gabarit
 * (`{{7*7}}`, `${7*7}`, `#{7*7}`) et SSRF vers les métadonnées cloud
 * (`http://169.254.169.254/latest/meta-data/…` glissée dans le message du
 * formulaire d'audit). Aucune n'a pu s'exécuter : Drizzle paramètre
 * toutes les requêtes, aucun moteur de gabarit n'évalue ces chaînes et
 * rien ne va chercher l'URL d'audit sur le réseau. Leurs signatures sont
 * néanmoins rejetées ci-dessous (défense en profondeur), de même que
 * toute URL du message pointant vers un hôte privé/link-local — la
 * détection réutilise `isValidWebhookUrl` (mêmes règles que le webhook
 * sortant, IP encodées normalisées par le parseur d'URL).
 */
export const LEAD_SECTORS = [
  "restaurant",
  "clinic",
  "boutique",
  "realestate",
  "education",
  "hotel",
  "other",
  // Sentinelle de `AuditRequestForm` (source portée par la valeur brute).
  "audit",
] as const;
export const LEAD_NEEDS = [
  "static-site",
  "content",
  "booking",
  "language",
  "vitrine",
  "vitrine-plus",
  "shop",
  "redesign",
  "audit",
] as const;
export const LEAD_BUDGETS = [
  "35-50",
  "50-100",
  "100+",
  "quote",
  "under-300",
  "300-600",
  "600-1000",
  "1000+",
  // Anciennes clés encore affichées par `lead-fields.ts` (historique admin).
  "1000-1500",
  "1500-2500",
  "2500-4500",
  "4500+",
  "à définir",
] as const;
export const LEAD_DEADLINES = ["urgent", "7-14", "flexible", "24-48h"] as const;

/** Champs sur une ligne : ni chevrons, ni caractères de contrôle (un retour à la ligne injecterait des en-têtes dans l'objet de l'e-mail de notification). */
const SINGLE_LINE_FORBIDDEN = /[<>]|[\u0000-\u001f\u007f]/;
/** Message libre : on tolère « budget < 300 $ » ou « a < b », pas une balise (le HTML n'ouvre une balise que si une lettre suit immédiatement `<`) ni un gestionnaire d'événement. */
const MESSAGE_FORBIDDEN =
  /<[a-zA-Z/!?]|\bon(?:error|load|click|dblclick|mouse\w*|key\w*|pointer\w*|touch\w*|focus|blur|change|input|submit|toggle|animation\w*|scroll|resize)\s*=|j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t\s*:|v\s*b\s*s\s*c\s*r\s*i\s*p\s*t\s*:|data\s*:\s*text\/html/i;
const MESSAGE_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/**
 * Signatures d'injection SQL temporelle/booléenne et d'extraction.
 * Défense en profondeur uniquement : la vraie barrière est le
 * paramétrage Drizzle — un filtre par signatures se contourne toujours
 * (encodages, commentaires), il ne doit jamais porter seul la sécurité.
 * Volontairement étroit pour épargner le client légitime qui *décrit* un
 * problème (« je soupçonne une injection SQL » passe, `pg_sleep(` non).
 */
const SQL_INJECTION =
  /pg_sleep\s*\(|\bsleep\s*\(|\bbenchmark\s*\(|\bwaitfor\s+delay\b|\bunion\s+(?:all\s+)?select\b|;\s*(?:select|insert|update|delete|drop|alter|create|truncate|exec(?:ute)?)\b|\binformation_schema\b|\bxp_cmdshell\b|\bload_file\s*\(|\binto\s+(?:out|dump)file\b|'\s*(?:or|and)\s+(?:\d+\s*=\s*\d+|'[^']*'\s*=\s*')/i;

/** Syntaxes d'injection de gabarit (SSTI) — aucun moteur ne les évalue ici. */
const TEMPLATE_INJECTION = /\{\{|\$\{|#\{/;

const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/gi;

/**
 * Le message contient-il une URL vers un hôte privé, link-local ou de
 * métadonnées cloud (SSRF stockée — ex. formulaire d'audit) ? Réutilise
 * `isValidWebhookUrl` : le parseur WHATWG normalise les formes encodées
 * (`2130706433`, `0x7f000001`, IPv6) avant comparaison aux plages privées.
 * Une candidate non parsable est ignorée : aucun outil ne saura l'ouvrir.
 */
function messageHasPrivateUrl(message: string): boolean {
  for (const match of message.matchAll(URL_IN_TEXT)) {
    const candidate = match[0].replace(/[.,;:!?)\]}]+$/, "");
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      continue;
    }
    const host = parsed.hostname.toLowerCase();
    // IPv6 mappée IPv4 loopback (::ffff:127.0.0.1) — hors des plages du
    // validateur webhook, couverte ici par prudence.
    if (/::ffff:(7f00:|127\.)/.test(host)) return true;
    if (!isValidWebhookUrl(candidate)) return true;
  }
  return false;
}

const singleLine = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine(
      (value) =>
        !SINGLE_LINE_FORBIDDEN.test(value) &&
        !SQL_INJECTION.test(value) &&
        !TEMPLATE_INJECTION.test(value),
      "Caractères invalides.",
    );

export const leadInputSchema = z.object({
  business: singleLine(2, 300),
  sector: z.enum(LEAD_SECTORS),
  need: z.enum(LEAD_NEEDS),
  budget: z.enum(LEAD_BUDGETS),
  deadline: z.enum(LEAD_DEADLINES),
  name: singleLine(2, 200),
  phone: z
    .string()
    .trim()
    .min(6)
    .max(50)
    .refine(
      (value) =>
        /^[0-9\s\-().+]+$/.test(value) &&
        value.replace(/\D/g, "").length >= 6,
      "Numéro de téléphone invalide.",
    ),
  email: z
    .string()
    .email("Email invalide")
    .max(200)
    .optional()
    .or(z.literal("")),
  message: z
    .string()
    .max(4000)
    .refine(
      (value) =>
        !MESSAGE_FORBIDDEN.test(value) &&
        !MESSAGE_CONTROL.test(value) &&
        !SQL_INJECTION.test(value) &&
        !TEMPLATE_INJECTION.test(value) &&
        !messageHasPrivateUrl(value),
      "Caractères invalides.",
    )
    .optional(),
  utm: z
    .string()
    .trim()
    .max(1000)
    .refine(
      (value) =>
        !/[<>"']|[\u0000-\u001f\u007f]/.test(value) &&
        !SQL_INJECTION.test(value) &&
        !TEMPLATE_INJECTION.test(value),
      "Caractères invalides.",
    )
    .optional(),
  locale: z.enum(["ar", "en"]).optional(),
});

export type LeadInput = z.infer<typeof leadInputSchema>;

/* ---------- Contenu éditable ---------- */

export const demoSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug invalide (lettres minuscules, chiffres et tirets)"),
  sector: z.string().min(1).max(60),
  sectorAr: z.string().min(1).max(120),
  sectorEn: z.string().min(1).max(120),
  title: z.string().min(1).max(200),
  titleEn: z.string().min(1).max(200),
  description: z.string().min(1).max(500),
  descriptionEn: z.string().min(1).max(500),
  image: z.string().min(4).max(1000),
  color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, "Couleur hexadécimale attendue (#RRGGBB)"),
  features: z.array(z.string().max(200)).max(20),
  featuresEn: z.array(z.string().max(200)).max(20),
  previewUrl: z.string().max(1000),
  /** Date éditoriale du projet, au format AAAA-MM-JJ. */
  publishedAt: z
    .string()
    .max(10)
    .refine(isValidDemoPublicationDate, "Date de publication invalide (AAAA-MM-JJ)")
    .optional(),
  /** Formule utilisée pour classer le site (catégorie + prix). */
  planId: z.string().max(60).optional(),
  /** Numéro de catégorie affiché (1, 2, 3…). */
  categoryTier: z.coerce.number().int().min(1).max(99).optional(),
  /** Prix USD propre au projet (null / absent = prix de la catégorie). */
  priceUsd: z.coerce
    .number()
    .min(0)
    .max(1_000_000)
    .nullable()
    .optional(),
  /** SEO optionnel : valeur vide = fallback automatique côté page. */
  metaTitle: z.string().max(70).optional().or(z.literal("")),
  metaDescription: z.string().max(200).optional().or(z.literal("")),
  metaTitleEn: z.string().max(70).optional().or(z.literal("")),
  metaDescriptionEn: z.string().max(200).optional().or(z.literal("")),
  imageAltAr: z.string().max(150).optional().or(z.literal("")),
  imageAltEn: z.string().max(150).optional().or(z.literal("")),
});

export const faqSchema = z.object({
  qAr: z.string().min(1).max(500),
  qEn: z.string().min(1).max(500),
  aAr: z.string().min(1).max(3000),
  aEn: z.string().min(1).max(3000),
});

export const testimonialSchema = z.object({
  name: z.string().min(1).max(200),
  nameEn: z.string().min(1).max(200),
  role: z.string().min(1).max(300),
  roleEn: z.string().min(1).max(300),
  text: z.string().min(1).max(2000),
  textEn: z.string().min(1).max(2000),
  image: z.string().max(1000),
  rating: z.coerce.number().int().min(1).max(5),
  beforeAfter: z.object({ before: z.string().max(300), after: z.string().max(300) }),
  beforeAfterEn: z.object({ before: z.string().max(300), after: z.string().max(300) }),
});

/* ---------- Sections éditoriales de la page d'accueil ---------- */

export const heroSchema = z.object({
  badgeAr: z.string().max(300),
  badgeEn: z.string().max(300),
  title1Ar: z.string().max(200),
  title1En: z.string().max(200),
  title2Ar: z.string().max(200),
  title2En: z.string().max(200),
  title3Ar: z.string().max(200),
  title3En: z.string().max(200),
  subtitleAr: z.string().max(1000),
  subtitleEn: z.string().max(1000),
  ctaPrimaryAr: z.string().max(100),
  ctaPrimaryEn: z.string().max(100),
  ctaSecondaryAr: z.string().max(100),
  ctaSecondaryEn: z.string().max(100),
  trustedAr: z.string().max(300),
  trustedEn: z.string().max(300),
  ratingAr: z.string().max(100),
  ratingEn: z.string().max(100),
  chipsAr: z.array(z.string().max(200)).max(12),
  chipsEn: z.array(z.string().max(200)).max(12),
});

export const ribbonSchema = z.object({
  taglineAr: z.string().max(300),
  taglineEn: z.string().max(300),
  items: z
    .array(
      z.object({
        ar: z.string().max(200),
        en: z.string().max(200),
      }),
    )
    .max(30),
});

export const whyUsSchema = z
  .array(
    z.object({
      icon: z.string().max(40),
      titleAr: z.string().min(1).max(200),
      titleEn: z.string().min(1).max(200),
      descAr: z.string().max(1000),
      descEn: z.string().max(1000),
    }),
  )
  .max(20);

export const processSchema = z
  .array(
    z.object({
      num: z.string().max(10),
      titleAr: z.string().min(1).max(200),
      titleEn: z.string().min(1).max(200),
      descAr: z.string().max(1000),
      descEn: z.string().max(1000),
      durationAr: z.string().max(100),
      durationEn: z.string().max(100),
    }),
  )
  .max(20);

export const sectionHeadingSchema = z.object({
  titleAr: z.string().max(300),
  titleEn: z.string().max(300),
  subtitleAr: z.string().max(1000),
  subtitleEn: z.string().max(1000),
  noteAr: z.string().max(300).optional(),
  noteEn: z.string().max(300).optional(),
});

export const sectionHeadingsSchema = z.object({
  why: sectionHeadingSchema,
  demos: sectionHeadingSchema,
  identityCustomizer: sectionHeadingSchema,
  identityThemes: sectionHeadingSchema,
  process: sectionHeadingSchema,
  pricing: sectionHeadingSchema,
  flexPay: sectionHeadingSchema,
  services: sectionHeadingSchema,
  testimonials: sectionHeadingSchema,
  faq: sectionHeadingSchema,
  cta: sectionHeadingSchema,
});

export const customSiteSectionSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Identifiant de section invalide"),
  badgeAr: z.string().max(200),
  badgeEn: z.string().max(200),
  titleAr: z.string().min(1).max(300),
  titleEn: z.string().min(1).max(300),
  subtitleAr: z.string().max(1000),
  subtitleEn: z.string().max(1000),
  variant: z.enum(["interactive", "cards"]),
  sites: z.array(demoSchema).max(60),
});

export const homeLayoutSchema = z.object({
  entries: z
    .array(
      z.object({
        key: z.string().min(1).max(120),
        kind: z.enum(["builtin", "custom"]),
        builtinId: z
          .enum([
            "hero",
            "ribbon",
            "whyUs",
            "demos",
            "identityStudio",
            "process",
            "pricing",
            "services",
            "testimonials",
            "faq",
            "cta",
          ])
          .optional(),
        customId: z.string().max(100).optional(),
        enabled: z.boolean(),
      }),
    )
    .max(60),
  customSections: z.array(customSiteSectionSchema).max(40),
});

export const upcomingCatalogItemSchema = z.object({
  id: z.string().min(1).max(100),
  slug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug invalide (lettres minuscules, chiffres et tirets)"),
  status: z.enum(["in_preparation", "coming_soon", "available"]),
  badgeAr: z.string().max(120),
  badgeEn: z.string().max(120),
  categoryAr: z.string().max(120),
  categoryEn: z.string().max(120),
  titleAr: z.string().min(1).max(240),
  titleEn: z.string().min(1).max(240),
  descriptionAr: z.string().min(1).max(1200),
  descriptionEn: z.string().min(1).max(1200),
  image: z.string().min(4).max(1000),
  color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, "Couleur hexadécimale attendue (#RRGGBB)"),
  platforms: z.array(z.string().max(100)).max(12),
  featuresAr: z.array(z.string().max(200)).max(16),
  featuresEn: z.array(z.string().max(200)).max(16),
  progress: z.coerce.number().int().min(0).max(100).nullable().optional(),
  priceHintUsd: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
  demoUrl: z.string().max(1000).optional().or(z.literal("")),
});

export const showcasePageSchema = z.object({
  statusBadgeAr: z.string().max(200),
  statusBadgeEn: z.string().max(200),
  titleAr: z.string().min(1).max(300),
  titleEn: z.string().min(1).max(300),
  highlightAr: z.string().max(300),
  highlightEn: z.string().max(300),
  subtitleAr: z.string().max(1500),
  subtitleEn: z.string().max(1500),
  bannerNoteAr: z.string().max(1000),
  bannerNoteEn: z.string().max(1000),
  ctaLabelAr: z.string().max(120),
  ctaLabelEn: z.string().max(120),
  items: z.array(upcomingCatalogItemSchema).max(60),
});

export const visualImageSchema = z.object({
  src: z
    .string()
    .trim()
    .min(1, "Ajoutez une image ou une URL")
    .max(1500)
    .refine((value) => {
      if (value.startsWith("/")) {
        return !value.startsWith("//") && !/[\\\u0000-\u001f]/.test(value);
      }
      try {
        return new URL(value).protocol === "https:";
      } catch {
        return false;
      }
    }, "Utilisez un chemin local (/…) ou une URL HTTPS"),
  altAr: z.string().max(240),
  altEn: z.string().max(240),
});

export const siteVisualsSchema = z.object({
  homeHero: visualImageSchema,
  webBanner: visualImageSchema,
  storeBanner: visualImageSchema,
  gatewayWebsites: visualImageSchema,
  gatewayGiftCards: visualImageSchema,
  gatewayTopUps: visualImageSchema,
});

export const contentSchemas = {
  demos: z.array(demoSchema).max(80),
  faqs: z.array(faqSchema).max(60),
  testimonials: z.array(testimonialSchema).max(60),
  hero: heroSchema,
  ribbon: ribbonSchema,
  whyUs: whyUsSchema,
  process: processSchema,
  headings: sectionHeadingsSchema,
  layout: homeLayoutSchema,
  appsPage: showcasePageSchema,
  productsPage: showcasePageSchema,
  visuals: siteVisualsSchema,
} as const;

export type ContentSection = keyof typeof contentSchemas;

/* ---------- Configuration du site (coordonnées + tarifs) ---------- */

const planSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(200),
  nameEn: z.string().min(1).max(200),
  /**
   * Prix USD de la formule — devise unique du site, facturée telle
   * quelle par NOWPayments (1 USD = 1 USDT). `null` / absent = formule
   * non payable en crypto (le bouton « Pay with crypto » et les
   * paiements en tranches ne s'affichent pas).
   */
  priceUsd: z.coerce
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .nullable()
    .optional(),
  /** Personnalisation en pourcentage du prix modèle ; null/absent = devis avant paiement. */
  customizationPercent: z.coerce.number().min(0).max(100).nullable().optional(),
  period: z.string().max(100),
  periodEn: z.string().max(100),
  description: z.string().max(500),
  descriptionEn: z.string().max(500),
  featured: z.boolean(),
  badge: z.string().max(100).optional(),
  badgeEn: z.string().max(100).optional(),
  cta: z.string().max(100),
  ctaEn: z.string().max(100),
  features: z.array(z.string().max(300)).max(20),
  featuresEn: z.array(z.string().max(300)).max(20),
});

/* ---------- Marché & devises ---------- */

export const marketSchema = z.object({
  id: z.string().min(1).max(40),
  countryCode: z.string().min(2).max(4),
  countryAr: z.string().min(1).max(80),
  countryEn: z.string().min(1).max(80),
  cityAr: z.string().min(1).max(80),
  cityEn: z.string().min(1).max(80),
  timezone: z.string().min(1).max(60),
  locale: z.string().min(2).max(12),
  currency: z.string().min(2).max(8),
  currencyAr: z.string().max(12),
  currencyEn: z.string().max(12),
  phonePrefix: z.string().max(12),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  localRadiusKm: z.coerce.number().min(0).max(20_000),
  globalReach: z.boolean().default(true),
});

export const currencyConfigSchema = z.object({
  base: z.string().min(2).max(8),
  rates: z.record(z.string(), z.coerce.number().positive().max(1_000_000)),
  enabled: z.array(z.string().min(2).max(8)).min(1).max(12),
});

/**
 * URL de profil d'avis : vide (profil non configuré) ou https absolu.
 * La restriction aux domaines des plateformes est faite à l'affichage par
 * `src/lib/trust.ts` — ici on refuse déjà tout ce qui n'est pas https, ce qui
 * bloque `javascript:` et les schémas exotiques avant même l'enregistrement.
 */
const reviewProfileUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) => value === "" || /^https:\/\/[^\s]+$/i.test(value),
    "URL https attendue (ou champ vide si le profil n'existe pas encore)",
  );

export const trustSchema = z.object({
  trustpilotUrl: reviewProfileUrlSchema.default(""),
  /** Formulaire d'avis direct (`/evaluate/…`) — facultatif. */
  trustpilotReviewUrl: reviewProfileUrlSchema.default(""),
  scamadviserUrl: reviewProfileUrlSchema.default(""),
  googleReviewUrl: reviewProfileUrlSchema.default(""),
  reviewInvites: z.boolean().default(false),
  /** Identifiant du compte Trustpilot (24 hex) — vide = pas de widget. */
  businessUnitId: z
    .string()
    .trim()
    .max(40)
    .refine(
      (value) => value === "" || /^[a-f0-9]{16,40}$/i.test(value),
      "identifiant Trustpilot invalide (hexadécimal)",
    )
    .default(""),
  /** Gabarit du widget (nom lisible ou identifiant). */
  widgetTemplate: z.string().trim().max(40).default("micro-combo"),
  /** Seuil d'affichage du widget, en nombre d'avis. */
  widgetMinReviews: z.coerce.number().int().min(0).max(100_000).default(1),
});

export const legalSchema = z.object({
  companyName: z.string().trim().max(200).default(""),
  registrationNumber: z.string().trim().max(120).default(""),
  registrationAuthority: z.string().trim().max(200).default(""),
  publisherName: z.string().trim().max(200).default(""),
  hostName: z.string().trim().max(200).default(""),
  hostWebsite: reviewProfileUrlSchema.default(""),
});

export const siteConfigSchema = z.object({
  name: z.string().min(1).max(100),
  nameAr: z.string().min(1).max(100),
  tagline: z.string().max(200),
  domain: z
    .string()
    .trim()
    .max(200)
    .regex(
      /^(?=.{1,200}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i,
      "domaine invalide (ex. exemple.com)",
    ),
  url: z
    .string()
    .trim()
    .min(8)
    .max(500)
    .refine(
      (value) => {
        try {
          const parsed = new URL(value);
          return parsed.protocol === "https:" || parsed.protocol === "http:";
        } catch {
          return false;
        }
      },
      "URL absolue invalide (ex. https://exemple.com)",
    ),
  email: z.string().max(200),
  phone: z.string().max(100),
  whatsapp: z.string().max(100),
  address: z.string().max(400),
  addressEn: z.string().max(400),
  hours: z.string().max(200),
  hoursEn: z.string().max(200),
  pricing: z.object({
    currency: z.string().max(20),
    currencyEn: z.string().max(20),
    plans: z.array(planSchema).min(1).max(12),
  }),
  social: z.object({
    instagram: z.string().max(500),
    facebook: z.string().max(500),
    whatsapp: z.string().max(500),
    tiktok: z.string().max(500),
  }),
  stats: z.object({
    delivery: z.string().max(50),
    deliveryEn: z.string().max(50),
    // A11 : anciens champs non sourcés (sitesDelivered, satisfaction,
    // support) retirés — les clés héritées en base sont ignorées.
  }),
  reservation: z.object({
    enabled: z.boolean(),
    depositUsd: z.coerce.number().min(0).max(10_000),
  }),
  /**
   * Apparence principale du site : thème principal, mode clair/sombre et
   * langue principale (défauts des visiteurs, choisis dans /admin).
   */
  appearance: z
    .object({
      themeId: z.string().min(1).max(40).default(DEFAULT_THEME_ID),
      mode: z.enum(["light", "dark"]).default("light"),
      /**
       * Langue de référence du site. "auto" suit le marché : c'est le
       * réglage recommandé (arabe pour la Libye), surchargeable en un clic.
       */
      primaryLocale: z.enum(["auto", "ar", "en"]).default("auto"),
      defaultLocale: z.enum(["ar", "en"]).default("ar"),
    })
    .default({
      themeId: DEFAULT_THEME_ID,
      mode: "light",
      primaryLocale: "auto",
      defaultLocale: "ar",
    }),
  /** Paiement flexible « 1 $ ou plus » (section dédiée du site). */
  flexiblePayment: z
    .object({
      enabled: z.boolean(),
      minUsd: z.coerce.number().min(0).max(1_000_000),
      maxUsd: z.coerce.number().min(0).max(10_000_000),
      suggested: z
        .array(z.coerce.number().min(0).max(10_000_000))
        .max(30),
      noteAr: z.string().max(1000),
      noteEn: z.string().max(1000),
    })
    .refine((value) => value.maxUsd >= value.minUsd, {
      message: "Le montant maximum doit être supérieur ou égal au minimum.",
      path: ["maxUsd"],
    }),
  /**
   * Marché de référence (ville, pays, fuseau, devise locale…) :
   * c'est ce qui permet d'ouvrir le site à d'autres pays sans redéploiement.
   */
  market: marketSchema,
  /** Affichage des prix dans plusieurs devises (la facturation reste en USD). */
  currency: currencyConfigSchema,
  /** Services libres / à la carte vendus au forfait. */
  standaloneServices: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        icon: z.string().max(40),
        titleAr: z.string().min(1).max(200),
        titleEn: z.string().min(1).max(200),
        descAr: z.string().max(1000),
        descEn: z.string().max(1000),
        priceFromUsd: z.coerce.number().min(0).max(1_000_000),
        badgeAr: z.string().max(100).optional(),
        badgeEn: z.string().max(100).optional(),
        featuresAr: z.array(z.string().max(300)).max(30),
        featuresEn: z.array(z.string().max(300)).max(30),
      }),
    )
    .max(30),
  /** Paramètres FazerCards modifiables dans /admin → Réglages. */
  fazercards: z
    .object({
      maxOrderUsd: z.coerce
        .number()
        .min(1.5, "La valeur maximale doit être d'au moins 1,50 $.")
        .max(10_000, "La valeur maximale ne peut pas dépasser 10 000 $."),
      // phoneCardPaymentsEnabled est piloté par son action dédiée et stocké
      // dans une clé séparée : ce formulaire ne peut pas écraser sa valeur.
      phoneCardRateMode: z.enum(["auto", "manual"]).default("auto"),
      phoneCardManualRateLyd: z.coerce
        .number()
        .min(0.0001, "Le taux manuel doit être supérieur à zéro.")
        .max(10_000, "Le taux manuel est invraisemblable.")
        .nullable()
        .default(null),
      phoneCardManualRateUpdatedAt: z
        .string()
        .max(40)
        .refine((value) => Number.isFinite(Date.parse(value)), "Date du taux manuel invalide.")
        .nullable()
        .default(null),
    })
    .default({
      maxOrderUsd: 25,
      phoneCardRateMode: "auto",
      phoneCardManualRateLyd: null,
      phoneCardManualRateUpdatedAt: null,
    }),
  /**
   * Paiements manuels sans passerelle (Skrill, Neteller, Airtm, D17, Volet (AdvCash), WebMoney, Kashy et IZI Zitouna).
   *
   * `.default()` obligatoire : les configurations déjà enregistrées en base
   * n'ont pas ce bloc, et un enregistrement depuis l'admin ne doit pas
   * échouer pour autant. Les règles métier (compte obligatoire pour activer,
   * taux requis hors USD) sont appliquées par `normalizeManualPaymentsConfig`.
   */
  manualPayments: manualPaymentsConfigSchema.default(Object.fromEntries(
    MANUAL_PAYMENT_METHODS.map((method) => [
      method,
      defaultManualPaymentConfig(MANUAL_PAYMENT_METHOD_DEFAULT_CURRENCY[method]),
    ]),
  ) as Record<(typeof MANUAL_PAYMENT_METHODS)[number], ManualPaymentMethodSettings & { qrImage: string; bankRib: string }>),
  /**
   * Passerelle Carte Bancaire → USDC Polygon (PayGate.to).
   * `.default()` indispensable pour la compatibilité avec les configs déjà en base.
   */
  paygate: payGateConfigSchema.default({ ...DEFAULT_PAYGATE_CONFIG }),
  /**
   * Profils d'avis + demandes d'avis. `.default()` est indispensable : les
   * configurations déjà enregistrées en base n'ont pas ce bloc, et un
   * enregistrement depuis l'admin ne doit pas échouer pour autant.
   */
  trust: trustSchema.default({
    trustpilotUrl: "",
    trustpilotReviewUrl: "",
    scamadviserUrl: "",
    googleReviewUrl: "",
    reviewInvites: false,
    businessUnitId: "",
    widgetTemplate: "micro-combo",
    widgetMinReviews: 1,
  }),
  /** Identité légale — champs vides omis de la page publique. */
  legal: legalSchema.default({
    companyName: "",
    registrationNumber: "",
    registrationAuthority: "",
    publisherName: "",
    hostName: "Railway",
    hostWebsite: "https://railway.com",
  }),
});

/* ---------- Statut d'une demande ---------- */

export const leadStatusSchema = z.enum(LEAD_STATUSES);

/* ---------- Catalogue digital (codes logiciels & cartes cadeaux) ---------- */

export const digitalDenominationSchema = z.object({
  id: z.string().min(1).max(100),
  label: z.string().min(1).max(120),
  faceValue: z.string().max(120).default(""),
  region: z.string().min(1).max(20),
  priceUsd: z.coerce.number().min(0).max(1_000_000),
  noteAr: z.string().max(300).optional(),
  noteEn: z.string().max(300).optional(),
  available: z.boolean(),
  /** Valeur faciale Reloadly (unitPrice) ; vide = déduite de faceValue. */
  reloadlyUnitPrice: z.coerce.number().min(0).max(100_000).nullable().optional(),
  /** Devise de la face (« USD », « TRY »…) ; vide = USD. */
  faceCurrency: z
    .string()
    .max(3)
    .transform((value) => value.trim().toUpperCase())
    .nullable()
    .optional(),
  /** Coût réel en USD lu chez Reloadly (jamais saisi à la main). */
  supplierCostUsd: z.coerce.number().min(0).max(100_000).nullable().optional(),
});

export const digitalProductSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Identifiant invalide (minuscules, chiffres, tirets)"),
  slug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug invalide (minuscules, chiffres, tirets)"),
  kind: z.enum(DIGITAL_KINDS),
  status: z.enum(DIGITAL_STATUSES),
  platform: z.string().max(120),
  color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, "Couleur hexadécimale attendue (#RRGGBB)"),
  titleAr: z.string().min(1).max(240),
  titleEn: z.string().min(1).max(240),
  descriptionAr: z.string().max(1200),
  descriptionEn: z.string().max(1200),
  image: z.string().max(1000),
  regions: z.array(z.string().max(20)).max(20),
  featuresAr: z.array(z.string().max(300)).max(20),
  featuresEn: z.array(z.string().max(300)).max(20),
  deliveryNoteAr: z.string().max(500),
  deliveryNoteEn: z.string().max(500),
  denominations: z.array(digitalDenominationSchema).max(60),
  sortOrder: z.coerce.number().int().min(0).max(9999),
  /** Livraison : `manual` (agence) ou `auto` (achat Reloadly). */
  fulfillment: z.enum(["manual", "auto"]).optional(),
  /** Produit Reloadly relié à la fiche (achat automatique). */
  reloadlyProductId: z.coerce.number().int().min(0).max(9_999_999).nullable().optional(),
  reloadlyCountryCode: z.string().max(2).optional(),
  /** Marge nette visée, en % du prix payé (null = prix manuels). */
  marginPercent: z.coerce.number().min(0).max(50).nullable().optional(),
  /** Frais / remise publiés par Reloadly (null = inconnus). */
  supplierFeePercent: z.coerce.number().min(0).max(100).nullable().optional(),
  supplierDiscountPercent: z.coerce.number().min(0).max(100).nullable().optional(),
});

/* ---------- Éditeur complet de la boutique (/admin/digital/products) ---------- */

export const digitalProductFaqSchema = z.object({
  qAr: z.string().max(400).default(""),
  aAr: z.string().max(2000).default(""),
  qEn: z.string().max(400).default(""),
  aEn: z.string().max(2000).default(""),
});

export const digitalProductSeoSchema = z.object({
  seoTitleAr: z.string().max(180).optional(),
  seoTitleEn: z.string().max(180).optional(),
  seoDescriptionAr: z.string().max(350).optional(),
  seoDescriptionEn: z.string().max(350).optional(),
  h1Ar: z.string().max(240).optional(),
  h1En: z.string().max(240).optional(),
  imageAltAr: z.string().max(200).optional(),
  imageAltEn: z.string().max(200).optional(),
  keywordsAr: z.array(z.string().max(120)).max(30).optional(),
  keywordsEn: z.array(z.string().max(120)).max(30).optional(),
  geoSummaryAr: z.string().max(1500).optional(),
  geoSummaryEn: z.string().max(1500).optional(),
  redeemStepsAr: z.array(z.string().max(500)).max(12).optional(),
  redeemStepsEn: z.array(z.string().max(500)).max(12).optional(),
  faqs: z.array(digitalProductFaqSchema).max(20).optional(),
});

export const boutiqueBuyerFieldSchema = z.object({
  key: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(140),
  type: z.string().trim().min(1).max(40).default("text"),
});

export const boutiqueDenominationSchema = z.object({
  id: z.string().trim().min(1).max(160),
  label: z.string().trim().min(1).max(160),
  faceValue: z.string().max(160).default(""),
  region: z.string().trim().min(1).max(32).default("GLOBAL"),
  priceUsd: z.coerce.number().min(0).max(1_000_000),
  noteAr: z.string().max(400).optional(),
  noteEn: z.string().max(400).optional(),
  available: z.boolean().default(true),
  reloadlyUnitPrice: z.coerce.number().min(0).max(100_000).nullable().optional(),
  faceCurrency: z
    .string()
    .max(16)
    .transform((value) => {
      const cleaned = value.trim().toUpperCase();
      return cleaned || null;
    })
    .nullable()
    .optional(),
  supplierCostUsd: z.coerce.number().min(0).max(100_000).nullable().optional(),
  supplierOfferId: z.string().trim().max(160).optional(),
  maxQuantity: z.coerce.number().int().min(1).max(100).nullable().optional(),
  fields: z.array(boutiqueBuyerFieldSchema).max(15).optional(),
});

export const boutiqueProductSchema = z.object({
  id: z.string().trim().min(1).max(160),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug invalide (minuscules, chiffres, tirets)"),
  kind: z.enum(DIGITAL_KINDS),
  status: z.enum(DIGITAL_STATUSES),
  platform: z.string().trim().max(140).default(""),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{3,8}$/, "Couleur hexadécimale attendue (#RRGGBB)")
    .default("#172554"),
  titleAr: z.string().trim().min(1).max(260),
  titleEn: z.string().trim().min(1).max(260),
  descriptionAr: z.string().max(4000).default(""),
  descriptionEn: z.string().max(4000).default(""),
  image: z.string().trim().max(1000).default(""),
  regions: z.array(z.string().trim().min(1).max(32)).max(40).default(["GLOBAL"]),
  featuresAr: z.array(z.string().max(400)).max(30).default([]),
  featuresEn: z.array(z.string().max(400)).max(30).default([]),
  deliveryNoteAr: z.string().max(1000).default(""),
  deliveryNoteEn: z.string().max(1000).default(""),
  denominations: z.array(boutiqueDenominationSchema).max(300).default([]),
  sortOrder: z.coerce.number().int().min(-1000).max(100_000).default(0),
  fulfillment: z.enum(["manual", "auto"]).optional(),
  supplier: z.enum(["fazercards", "reloadly"]).optional(),
  supplierCategoryId: z.string().trim().max(160).optional(),
  marginPercent: z.coerce.number().min(0).max(500).nullable().optional(),
  seo: digitalProductSeoSchema.optional(),
});


/* ---------- Livraison d'un projet web (dossier remis au client) ---------- */
//
// Le contrôle fin des URL (http/https uniquement) est fait côté serveur par
// `sanitizeDeliveryLinks` : une validation zod seule laisserait passer
// `javascript:…` qui serait cliqué depuis la page de livraison.

export const deliveryInputSchema = z.object({
  clientName: z.string().trim().min(2, "Nom du client trop court").max(120),
  projectTitle: z.string().trim().min(2, "Intitulé du projet trop court").max(160),
  email: z
    .string()
    .trim()
    .email("E-mail invalide")
    .max(200)
    .optional()
    .or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  amountUsd: z.string().trim().max(20).optional().or(z.literal("")),
  links: z
    .array(z.object({ label: z.string().trim().max(120), url: z.string().trim().max(600) }))
    .max(12)
    .optional(),
  checklist: z
    .array(z.object({ label: z.string().trim().max(120) }))
    .max(30)
    .optional(),
  warrantyDays: z.number().int().min(1).max(365).optional(),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
});

export type DeliveryInput = z.infer<typeof deliveryInputSchema>;
