"use server";

import { LEGACY_SUPPLIER_RETIRED, RETIRED_SUPPLIER_MESSAGE } from "@/lib/retired-supplier";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db, ensureSchema } from "@/db";
import { leads } from "@/db/schema";
import { ADMIN_COOKIE, checkPassword, createSessionToken, requireAdmin } from "@/lib/auth";
import { deleteSetting, getSiteData, getSiteDataCached, upsertSetting, SETTINGS_KEYS } from "@/lib/store";
import { ensureDemoSeoFields } from "@/lib/ai/seo-generator";
import { pingAllPublicPages } from "@/lib/indexnow";
import { sectorSeo } from "@/lib/sectors";
import { siteConfig } from "@/lib/config";
import { checkRateLimitHeaders } from "@/lib/rate-limit";
import { consumeTotp, totpStatus } from "@/lib/totp";
import { adminLoginGate, recordAdminSecurityEvent, revokeAdminSessionResult, revokeAllAdminSessions } from "@/lib/admin-security";
import {
  boutiqueProductSchema,
  contentSchemas,
  deliveryInputSchema,
  digitalProductSchema,
  leadStatusSchema,
  siteConfigSchema,
  type ContentSection,
} from "@/lib/validation";
import {
  clearPublicCatalogCache,
  deleteDigitalProduct,
  upsertDigitalProduct,
} from "@/lib/digital-store";
import {
  removeDigitalProduct,
  resetDigitalProductOverride,
  restoreDigitalProduct,
  upsertDigitalProductOverride,
  upsertDigitalProductOverridesBatch,
} from "@/lib/digital-overrides";
import {
  deliverApprovedPhoneCardOrder,
  deliverDigitalOrderManually,
  deliverPaidDigitalOrder,
  getAdminDigitalOrder,
  markDigitalOrderDeliveredOffPlatform,
  resendDigitalCodesEmail,
} from "@/lib/digital-orders";
import { sendPhoneCardApprovedEmail } from "@/lib/digital-emails";
import { addCreditMovement, recordPhoneCardOverpayment } from "@/lib/client-credits";
import { approveCreditRequest, rejectCreditRequest } from "@/lib/client-credit-requests";
import { denominationUnitPrice, type DigitalProduct } from "@/lib/digital-types";
import { computeSalePrice } from "@/lib/digital-order-core";
import { getGiftCardProduct, reloadlyConfigured } from "@/lib/reloadly";
import { mailDiagnostics, sendTestEmail } from "@/lib/mailer";
import { deliveryEmailStatusClause } from "@/lib/digital-email-log-core";
import { applyDigitalSync, type SyncApplyResult, type SyncRequest } from "@/lib/digital-sync";
import { applyCatalogRecalc } from "@/lib/digital-audit";
import {
  createDelivery,
  deleteDelivery,
  deliveryTokenForRef,
  findDeliveryByRef,
} from "@/lib/deliveries";
import { deliveryAcceptUrl } from "@/lib/delivery-kit";
import { sendDeliveryLinkEmail } from "@/lib/delivery-notifications";
import { resolveSiteOrigin } from "@/lib/site-identity";
import {
  verifyPayGateCheckoutDeployment,
  type PayGateCheckoutVerificationProof,
} from "@/lib/paygate-core";
import { safePayGateFetch } from "@/lib/paygate-safe-fetch";
import { reviewPhoneCardPayment } from "@/lib/phone-card-payments";
import { phoneCardAutoDeliveryMessage } from "@/lib/phone-card-core";

export interface ActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

export interface PayGateCheckoutVerificationResult extends ActionResult {
  verification?: PayGateCheckoutVerificationProof;
}

/**
 * Vérifie seulement la joignabilité technique du Checkout via son endpoint de
 * statut en lecture seule. Cette action ne crée aucune session PayGate et ne
 * lance aucun paiement ; elle ne modifie aucune configuration ou base de données.
 */
export async function verifyPayGateCheckoutAction(input: {
  apiDomain?: string;
  checkoutDomain?: string;
}): Promise<PayGateCheckoutVerificationResult> {
  await requireAdmin();
  try {
    const verification = await verifyPayGateCheckoutDeployment({
      apiDomain: input?.apiDomain ?? "",
      checkoutDomain: input?.checkoutDomain ?? "",
      fetchImpl: safePayGateFetch,
    });
    return {
      ok: true,
      verification,
      message: "Checkout vérifié par un contrôle HTTPS en lecture seule. Aucun paiement ni session créé.",
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Vérification technique impossible.",
    };
  }
}

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Données invalides";
  const path = issue.path.join(".") || "racine";
  return `${path} : ${issue.message}`;
}

function dbIssue(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  console.error("[admin]", msg);
  if (/DATABASE_URL|ECONNREFUSED|ENOTFOUND|connect|password|SASL/i.test(msg)) {
    return "Base de données inaccessible — vérifiez DATABASE_URL sur Railway (Variables du service).";
  }
  return `Échec de l'enregistrement : ${msg.slice(0, 200)}`;
}

/** Enregistre uniquement une règle de surveillance ; aucun virement n'est lancé. */
export async function saveFazercardsReplenishmentRule(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  const { validReplenishmentSettings } = await import("@/lib/fazercards-replenishment-core");
  if (!validReplenishmentSettings(input)) {
    return { ok: false, error: "Montants invalides : la cible doit dépasser le seuil, avec deux décimales maximum (cible ≤ 50 000 USD)." };
  }
  try {
    const { saveReplenishmentSettings } = await import("@/lib/fazercards-replenishment");
    await saveReplenishmentSettings(input);
    revalidatePath("/admin/digital");
    return { ok: true, message: "Règle de surveillance enregistrée. Aucun transfert n'a été effectué." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/* ---------------- Connexion / déconnexion ---------------- */

const LOGIN_LIMIT = { windowMs: 15 * 60 * 1000, max: 10, prefix: "login" } as const;
// Verrouillage persistant indisponible (base injoignable) : on ne peut plus
// compter les échecs entre instances, donc la limite en mémoire devient la
// seule protection et elle est resserrée (3 essais / 15 min au lieu de 10).
const LOGIN_LIMIT_DEGRADED = { windowMs: 15 * 60 * 1000, max: 3, prefix: "login-degrade" } as const;

export async function login(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  // Limite par IP + empreinte UA. Un même attaquant derrière un NAT partagé
  // n'est pas confondu avec d'autres utilisateurs : la clé composite
  // (voir src/lib/rate-limit.ts) garde la limite par empreinte UA aussi.
  const h = await headers();
  const gate = await adminLoginGate(h);
  if (gate === "blocked") {
    await recordAdminSecurityEvent("login_rate_limited", h, "Blocage persistant après plusieurs échecs");
    return { ok: false, error: "Accès temporairement bloqué après plusieurs échecs. Réessayez dans 15 minutes." };
  }
  const decision = checkRateLimitHeaders(gate === "unavailable" ? LOGIN_LIMIT_DEGRADED : LOGIN_LIMIT, h);
  if (!decision.allow) {
    await recordAdminSecurityEvent("login_rate_limited", h, "Limite de connexion atteinte");
    return {
      ok: false,
      error: `Trop de tentatives. Réessayez dans ${Math.max(1, decision.retryAfterSec)} secondes.`,
    };
  }

  const result = checkPassword(String(formData.get("password") ?? ""));
  if (result === "unconfigured") {
    return {
      ok: false,
      error: "ADMIN_PASSWORD n'est pas configuré sur Railway (Variables du service).",
    };
  }
  if (result !== "ok") {
    await recordAdminSecurityEvent("login_failed", h, "Mot de passe invalide");
    return { ok: false, error: "Mot de passe incorrect." };
  }

  // Second facteur : les échecs comptent dans le même blocage persistant.
  const totp = totpStatus();
  if (totp === "misconfigured") {
    return { ok: false, error: "ADMIN_TOTP_SECRET est invalide : corrigez ou supprimez cette variable." };
  }
  if (totp === "enabled" && !consumeTotp(String(formData.get("code") ?? ""))) {
    await recordAdminSecurityEvent("login_failed", h, "Code de double authentification invalide");
    return { ok: false, error: "Code à 6 chiffres incorrect ou déjà utilisé." };
  }

  await recordAdminSecurityEvent("login_success", h, "Connexion admin réussie");
  const token = await createSessionToken();
  const store = await cookies();
  const forwardedProto = h.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const useSecureCookie =
    forwardedProto === "https" ||
    (process.env.NODE_ENV === "production" && forwardedProto !== "http");
  // Préfixe `__Host-` sur HTTPS (Railway / reverse-proxy TLS) : impose
  // `Path=/` et `Secure`. Sur HTTP local (`next start` hors TLS), on utilise
  // le cookie sans préfixe `__Host-` pour éviter un rejet navigateur.
  const cookieName = useSecureCookie ? `__Host-${ADMIN_COOKIE}` : ADMIN_COOKIE;
  store.set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: useSecureCookie,
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  });
  redirect("/admin");
}

/** Révocation d'urgence de toutes les sessions, accessible depuis /admin/login. */
export async function emergencyRevokeAdminSessions(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const h = await headers();
  const decision = checkRateLimitHeaders({ windowMs: 15 * 60 * 1000, max: 3, prefix: "admin-revoke" }, h);
  if (!decision.allow) {
    await recordAdminSecurityEvent("revoke_rate_limited", h, "Limite de révocation atteinte");
    return { ok: false, error: "Trop de tentatives. Réessayez plus tard." };
  }
  const result = checkPassword(String(formData.get("confirmPassword") ?? ""));
  if (result !== "ok") {
    await recordAdminSecurityEvent("revoke_failed", h, "Confirmation du mot de passe invalide");
    return { ok: false, error: "Mot de passe administrateur incorrect." };
  }
  await revokeAllAdminSessions(h);
  const store = await cookies();
  for (const name of cookieCandidatesForDelete()) store.delete(name);
  return { ok: true, message: "Toutes les sessions administrateur ont été révoquées. Reconnectez-vous." };
}

export async function logout(): Promise<void> {
  const store = await cookies();
  // Révoque d'abord le jeton présenté (empreinte seule persistée en base) :
  // une copie du cookie faite avant la déconnexion ne doit plus ouvrir de
  // session. Les autres sessions (autres appareils) restent intactes — la
  // révocation globale d'urgence reste un geste séparé, protégé par mot de
  // passe. Si la base est injoignable, la révocation ne peut pas être
  // persistée, mais `isAdminAuthenticated()` échoue alors fermé : aucun
  // jeton ne passe pendant l'incident.
  //
  // Distinction explicite : la suppression du cookie ci-dessous n'est que la
  // déconnexion LOCALE de ce navigateur. Si une session vivante n'a pas pu
  // être révoquée côté serveur (`persistence-failed`), on ne présente jamais
  // la déconnexion comme une révocation réussie : la page de connexion
  // affiche un avertissement générique (aucun détail technique), la copie
  // éventuelle de l'ancien jeton pouvant rester valide jusqu'à expiration.
  // Un jeton invalide/déjà expiré (`not-a-live-session`) ne déclenche pas
  // cet avertissement : il ne peut plus authentifier personne.
  let revocationFailed = false;
  for (const name of cookieCandidatesForDelete()) {
    const token = store.get(name)?.value;
    if (token && (await revokeAdminSessionResult(token)) === "persistence-failed") {
      revocationFailed = true;
    }
  }
  for (const name of cookieCandidatesForDelete()) store.delete(name);
  redirect(revocationFailed ? "/admin/login?logout=revocation_failed" : "/admin/login");
}

function cookieCandidatesForDelete(): string[] {
  return [`__Host-${ADMIN_COOKIE}`, ADMIN_COOKIE];
}

/* ---------------- Demandes (leads) ---------------- */

export async function updateLeadStatus(
  id: number,
  status: string,
): Promise<ActionResult> {
  await requireAdmin();
  const parsed = leadStatusSchema.safeParse(status);
  if (!parsed.success) return { ok: false, error: "Statut invalide." };
  try {
    await ensureSchema();
    await db.update(leads).set({ status: parsed.data }).where(eq(leads.id, id));
    revalidatePath("/admin/leads");
    revalidatePath("/admin");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function saveLeadNotes(
  id: number,
  notes: string,
): Promise<ActionResult> {
  await requireAdmin();
  try {
    await ensureSchema();
    await db
      .update(leads)
      .set({ notes: notes.trim() ? notes.trim().slice(0, 4000) : null })
      .where(eq(leads.id, id));
    revalidatePath("/admin/leads");
    return { ok: true, message: "Notes enregistrées." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function deleteLead(id: number): Promise<ActionResult> {
  await requireAdmin();
  try {
    await ensureSchema();
    await db.delete(leads).where(eq(leads.id, id));
    revalidatePath("/admin/leads");
    revalidatePath("/admin");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/* ---------------- Configuration du site ---------------- */

export async function saveSiteConfig(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  const parsed = siteConfigSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: `Configuration invalide — ${firstIssue(parsed.error)}` };
  }
  try {
    // L'horodatage du taux manuel vient du serveur, pas de l'horloge du
    // navigateur admin. Il ne change pas lors d'une sauvegarde sans rapport.
    const { config: currentConfig } = await getSiteData();
    const previousRate = Number(currentConfig.fazercards?.phoneCardManualRateLyd) || null;
    const nextRate = Number(parsed.data.fazercards.phoneCardManualRateLyd) || null;
    parsed.data.fazercards.phoneCardManualRateUpdatedAt = nextRate
      ? previousRate === nextRate && currentConfig.fazercards?.phoneCardManualRateUpdatedAt
        ? currentConfig.fazercards.phoneCardManualRateUpdatedAt
        : new Date().toISOString()
      : null;
    await upsertSetting(SETTINGS_KEYS.config, parsed.data);
    const { invalidateFazercardsBalanceCache } = await import("@/lib/fazercards-balance");
    invalidateFazercardsBalanceCache();
    revalidatePath("/", "layout");
    revalidatePath("/codes", "layout");
    revalidatePath("/admin/digital");
    revalidatePath("/admin/settings");
    // Notification IndexNow en arrière-plan (ne bloque pas la réponse admin).
    void pingAllPublicPages();
    return { ok: true, message: "Configuration enregistrée — le site public est à jour." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function resetSiteConfig(): Promise<ActionResult> {
  await requireAdmin();
  try {
    await deleteSetting(SETTINGS_KEYS.config);
    const { invalidateFazercardsBalanceCache } = await import("@/lib/fazercards-balance");
    invalidateFazercardsBalanceCache();
    revalidatePath("/", "layout");
    revalidatePath("/codes", "layout");
    revalidatePath("/admin/digital");
    revalidatePath("/admin/settings");
    void pingAllPublicPages();
    return { ok: true, message: "Configuration réinitialisée aux valeurs par défaut." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Interrupteur opérationnel immédiat : aucune sauvegarde globale nécessaire.
 * La clé séparée protège ce choix des formulaires de réglages déjà ouverts.
 */
export async function setPhoneCardPaymentsEnabled(enabled: unknown): Promise<ActionResult> {
  await requireAdmin();
  if (typeof enabled !== "boolean") {
    return { ok: false, error: "Valeur invalide : true ou false attendu." };
  }
  try {
    await upsertSetting(SETTINGS_KEYS.phoneCardPaymentsEnabled, enabled);
    revalidatePath("/", "layout");
    revalidatePath("/codes", "layout");
    revalidatePath("/admin", "layout");
    return {
      ok: true,
      message: enabled
        ? "Paiement manuel activé : les clients peuvent de nouveau envoyer une carte Libyana / Al Madar."
        : "Paiement manuel désactivé : les nouvelles cartes sont refusées. La crypto reste disponible et les cartes déjà reçues restent traitables.",
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/* ---------------- Contenu éditable ---------------- */

const CONTENT_KEYS: Record<ContentSection, string> = {
  demos: SETTINGS_KEYS.demos,
  faqs: SETTINGS_KEYS.faqs,
  testimonials: SETTINGS_KEYS.testimonials,
  hero: SETTINGS_KEYS.hero,
  ribbon: SETTINGS_KEYS.ribbon,
  whyUs: SETTINGS_KEYS.whyUs,
  process: SETTINGS_KEYS.process,
  headings: SETTINGS_KEYS.headings,
  layout: SETTINGS_KEYS.layout,
  appsPage: SETTINGS_KEYS.appsPage,
  productsPage: SETTINGS_KEYS.productsPage,
  visuals: SETTINGS_KEYS.visuals,
};

export async function saveContentSection(
  section: ContentSection,
  input: unknown,
): Promise<ActionResult> {
  await requireAdmin();
  const schema = contentSchemas[section];
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: `Contenu invalide — ${firstIssue(parsed.error)}` };
  }

  let dataToStore: unknown = parsed.data;
  if (section === "demos") {
    const items = parsed.data as ({ slug: string } & Parameters<typeof ensureDemoSeoFields>[0])[];
    const slugs = new Set<string>();
    for (const item of items) {
      if (slugs.has(item.slug)) {
        return { ok: false, error: `Slug dupliqué : « ${item.slug} » doit être unique.` };
      }
      slugs.add(item.slug);
    }
    dataToStore = items.map((item) => ensureDemoSeoFields(item));
  } else if (section === "layout") {
    const layoutData = parsed.data as z.infer<typeof contentSchemas.layout>;
    const secIds = new Set<string>();
    for (const sec of layoutData.customSections) {
      if (secIds.has(sec.id)) {
        return { ok: false, error: `Identifiant de section dupliqué : « ${sec.id} ».` };
      }
      secIds.add(sec.id);
    }
    dataToStore = {
      ...layoutData,
      customSections: layoutData.customSections.map((sec) => ({
        ...sec,
        sites: sec.sites.map((site) => ensureDemoSeoFields(site)),
      })),
    };
  }

  try {
    await upsertSetting(CONTENT_KEYS[section], dataToStore);
    revalidatePath("/", "layout");
    void pingAllPublicPages();
    return { ok: true, message: "Contenu enregistré — le site public est à jour." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function saveSectionsWorkspace(input: {
  layout: unknown;
  demos: unknown;
}): Promise<ActionResult> {
  await requireAdmin();
  const parsedLayout = contentSchemas.layout.safeParse(input.layout);
  if (!parsedLayout.success) {
    return { ok: false, error: `Sections invalides — ${firstIssue(parsedLayout.error)}` };
  }
  const parsedDemos = contentSchemas.demos.safeParse(input.demos);
  if (!parsedDemos.success) {
    return { ok: false, error: `Sites invalides — ${firstIssue(parsedDemos.error)}` };
  }

  const demoSlugs = new Set<string>();
  for (const item of parsedDemos.data) {
    if (demoSlugs.has(item.slug)) {
      return { ok: false, error: `Slug dupliqué dans la galerie : « ${item.slug} ».` };
    }
    demoSlugs.add(item.slug);
  }

  const secIds = new Set<string>();
  for (const sec of parsedLayout.data.customSections) {
    if (secIds.has(sec.id)) {
      return { ok: false, error: `Identifiant de section dupliqué : « ${sec.id} ».` };
    }
    secIds.add(sec.id);
    const localSlugs = new Set<string>();
    for (const site of sec.sites) {
      if (localSlugs.has(site.slug)) {
        return {
          ok: false,
          error: `Slug dupliqué « ${site.slug} » dans la section « ${sec.titleEn || sec.titleAr} ».`,
        };
      }
      localSlugs.add(site.slug);
    }
  }

  const normalizedDemos = parsedDemos.data.map((d) => ensureDemoSeoFields(d));
  const normalizedLayout = {
    ...parsedLayout.data,
    customSections: parsedLayout.data.customSections.map((sec) => ({
      ...sec,
      sites: sec.sites.map((site) => ensureDemoSeoFields(site)),
    })),
  };

  try {
    await upsertSetting(SETTINGS_KEYS.demos, normalizedDemos);
    await upsertSetting(SETTINGS_KEYS.layout, normalizedLayout);
    revalidatePath("/", "layout");
    void pingAllPublicPages();
    return {
      ok: true,
      message: "Architecture des sections et sites enregistrée — le site public est à jour.",
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function resetSectionsWorkspace(): Promise<ActionResult> {
  await requireAdmin();
  try {
    await deleteSetting(SETTINGS_KEYS.layout);
    await deleteSetting(SETTINGS_KEYS.demos);
    revalidatePath("/", "layout");
    void pingAllPublicPages();
    return {
      ok: true,
      message: "Sections et galerie de sites réinitialisées aux valeurs par défaut.",
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function resetContentSection(
  section: ContentSection,
): Promise<ActionResult> {
  await requireAdmin();
  try {
    await deleteSetting(CONTENT_KEYS[section]);
    revalidatePath("/", "layout");
    void pingAllPublicPages();
    return { ok: true, message: "Contenu réinitialisé aux valeurs par défaut." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/* ---------------- Génération auto fiche démo depuis un lead (Projet livré → Avis) ---------------- */

function slugify(input: string): string {
  const lower = input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
  return lower.slice(0, 60).replace(/-+$/, "");
}

const NEED_TO_PLAN: Record<string, string> = {
  vitrine: "vitrine",
  "vitrine-plus": "vitrine-plus",
  shop: "boutique",
  redesign: "vitrine-plus",
};

const LEAD_SECTOR_TO_DEMO_SECTOR: Record<string, string> = {
  restaurant: "restaurant",
  clinic: "medical",
  medical: "medical",
  boutique: "beauty",
  beauty: "beauty",
  realestate: "hardware",
  education: "stationery",
  hotel: "appliances",
  electronics: "electronics",
  hardware: "hardware",
  furniture: "furniture",
  toys: "toys",
  appliances: "appliances",
  stationery: "stationery",
  sanitary: "sanitary",
  other: "other",
};

// Images placeholder par secteur (Unsplash optimisé)
const SECTOR_IMAGES: Record<string, string> = {
  medical: "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1200&q=80",
  restaurant: "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=900&q=80",
  beauty: "https://hala-ak1.pages.dev/images/hero-perfume.jpg",
  furniture: "https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?auto=format&fit=crop&w=1200&q=85",
  toys: "https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?q=80&w=1200&auto=format&fit=crop",
  appliances: "https://images.pexels.com/photos/6585763/pexels-photo-6585763.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=1200&h=800",
  electronics: "https://myphone-tripoli.pages.dev/images/hero-phone.jpg",
  hardware: "https://ripo-teck-outillage.pages.dev/images/hero1.jpg",
  stationery: "https://al-manhaj-company.pages.dev/images/new/landscape-01.jpg",
  sanitary: "https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=1200&q=80",
  other: "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=800&q=80&auto=format&fit=crop",
};

export interface GenerateDemoResult extends ActionResult {
  demoSlug?: string;
  whatsappUrl?: string;
  whatsappMessage?: string;
  demoUrl?: string;
}

export async function generateDemoFromLead(leadId: number): Promise<GenerateDemoResult> {
  await requireAdmin();
  try {
    await ensureSchema();
    const rows = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
    const lead = rows[0];
    if (!lead) return { ok: false, error: "Demande introuvable." };

    // Récupère config + contenu actuels
    const { config, content } = await getSiteData();
    const existingDemos = content.demos ?? [];

    // Détermine secteur
    const rawSector = (lead.sector || "").trim().toLowerCase();
    const demoSectorId = LEAD_SECTOR_TO_DEMO_SECTOR[rawSector] ?? (sectorSeo[rawSector] ? rawSector : "other");
    const sectorInfo = sectorSeo[demoSectorId];
    const sectorAr = sectorInfo?.labelAr ?? lead.sector;
    const sectorEn = sectorInfo?.labelEn ?? lead.sector;

    // Plan / catégorie via need
    const rawNeed = (lead.need || "").trim().toLowerCase();
    const planId = NEED_TO_PLAN[rawNeed] ?? "vitrine-plus";
    const planIndex = config.pricing.plans.findIndex((p) => p.id === planId);
    const categoryTier = planIndex >= 0 ? planIndex + 1 : 2;

    // Génère slug unique
    let baseSlug = slugify(lead.business || lead.name || `projet-${lead.id}`);
    if (!baseSlug || baseSlug.length < 3) baseSlug = `projet-${lead.id}-${Date.now().toString(36)}`;
    // Si business arabe pur, slug sera vide — on fallback
    if (!/^[a-z0-9]/.test(baseSlug)) baseSlug = `projet-${lead.id}-${Date.now().toString(36).slice(0, 4)}`;
    let slug = baseSlug;
    const existingSlugs = new Set(existingDemos.map((d) => d.slug));
    let counter = 2;
    while (existingSlugs.has(slug)) {
      slug = `${baseSlug}-${counter}`;
      counter += 1;
    }

    // Contenu de la fiche
    const business = lead.business?.trim() || lead.name?.trim() || "Projet livré";
    const title = `${business} — موقع من إنجاز نخبة`;
    const titleEn = `${business} — website by Nokhba`;
    const needLabelAr =
      lead.need === "vitrine"
        ? "موقع واجهة"
        : lead.need === "vitrine-plus"
          ? "واجهة بلس مع حجز"
          : lead.need === "shop"
            ? "متجر إلكتروني متكامل"
            : lead.need;
    const budgetLabel = lead.budget || "—";
    const deadlineLabel = lead.deadline || "—";

    const description =
      `موقع ${business} في طرابلس — ${needLabelAr} أنجزته وكالة نخبة لصالح ${lead.name} (${lead.business}). القطاع: ${lead.sector}، الميزانية: ${budgetLabel}، المدة: ${deadlineLabel}. ${lead.message ? lead.message.slice(0, 200) : ""}`.slice(0, 480);
    const descriptionEn =
      `${business} website in Tripoli — ${lead.need} delivered by Nokhba for ${lead.name} (${lead.business}). Sector: ${lead.sector}, Budget: ${budgetLabel}, Deadline: ${deadlineLabel}. ${lead.message ? lead.message.slice(0, 200) : ""}`.slice(0, 480);

    const image = SECTOR_IMAGES[demoSectorId] ?? SECTOR_IMAGES.other;
    const color = sectorInfo ? (existingDemos.find((d) => d.sector === demoSectorId)?.color ?? "#C6A664") : "#C6A664";

    // Crée l'objet Demo avec SEO auto-complété
    const rawDemo = {
      slug,
      sector: demoSectorId,
      sectorAr,
      sectorEn,
      title,
      titleEn,
      description,
      descriptionEn,
      image,
      color,
      features: ["تصميم حسب الهوية", "متجاوب 100% — موبايل أولاً", "تحسين SEO محلي", "تواصل واتساب مباشر"],
      featuresEn: ["Brand-aligned design", "100% responsive — mobile first", "Local SEO optimized", "Direct WhatsApp contact"],
      previewUrl: "#",
      planId,
      categoryTier,
      priceUsd: null as number | null,
    };

    const demoWithSeo = ensureDemoSeoFields(rawDemo as Parameters<typeof ensureDemoSeoFields>[0]);

    // Sauvegarde — ajoute au début pour visibilité
    const newDemos = [demoWithSeo, ...existingDemos];
    await upsertSetting(SETTINGS_KEYS.demos, newDemos);
    revalidatePath("/", "layout");
    void pingAllPublicPages();

    // Message WhatsApp avis Google
    const baseUrl = config.url.replace(/\/+$/, "") || siteConfig.url;
    const demoUrl = `${baseUrl}/demos/${slug}`;
    // Lien d'avis Google — utilise la localisation Tripoli (GeoCoordinates du site)
    // L'admin pourra remplacer par son lien g.page réel dans les réglages futurs
    const googleReviewUrl = `https://www.google.com/maps/search/?api=1&query=32.8872,13.1913`;
    // Fallback si Google Business Profile configuré avec lien direct — on garde générique pour l'instant

    const whatsappMessage =
      `مرحبا ${lead.name} 👋\n` +
      `شكرًا لثقتك بنخبة — موقع ${business} الآن مباشر 🎉\n` +
      `${demoUrl}\n\n` +
      `هل تمنحنا دقيقة لتقييم تجربتك على خرائط Google؟ رأيك يساعدنا كثيرًا ويثبت جودة عملنا لعملاء جدد في طرابلس 🙏\n` +
      `⭐ اترك رأيك هنا: ${googleReviewUrl}\n\n` +
      `سننشر أيضًا شهادتك (بموافقتك) على موقعنا مع before/after. شكرًا مقدمًا!\n` +
      `— فريق نخبة | Nokhba Premium Web Agency`;

    const phoneDigits = lead.phone.replace(/[^0-9]/g, "");
    const whatsappUrl = `https://wa.me/${phoneDigits}?text=${encodeURIComponent(whatsappMessage)}`;

    return {
      ok: true,
      message: `Fiche « ${business} » créée (/demos/${slug}) — message WhatsApp prêt.`,
      demoSlug: slug,
      demoUrl,
      whatsappUrl,
      whatsappMessage,
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Applique la révision du catalogue Reloadly (fiches validées dans l'aperçu).
 *
 * L'analyse — donc les prix — est recalculée côté serveur : le navigateur
 * n'envoie que les clés des fiches retenues et les paramètres de l'analyse.
 */
export async function applyDigitalSyncAction(
  request: SyncRequest,
  keys: string[],
): Promise<ActionResult & { applied?: string[]; created?: number; updated?: number }> {
  await requireAdmin();
  if (LEGACY_SUPPLIER_RETIRED) return { ok: false, error: RETIRED_SUPPLIER_MESSAGE };
  try {
    const result: SyncApplyResult = await applyDigitalSync(request, keys);
    revalidatePath("/codes", "layout");
    revalidatePath("/admin/digital");
    void pingAllPublicPages();

    const parts: string[] = [];
    if (result.updated > 0) parts.push(`${result.updated} fiche(s) mise(s) à jour`);
    if (result.created > 0) parts.push(`${result.created} fiche(s) créée(s)`);
    const summary = parts.length > 0 ? parts.join(" · ") : "Aucune fiche modifiée";

    return {
      ok: result.errors.length === 0,
      message: result.errors.length === 0 ? `${summary}.` : `${summary}.`,
      error: result.errors.length > 0 ? result.errors.slice(0, 4).join(" | ") : undefined,
      applied: result.applied,
      created: result.created,
      updated: result.updated,
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Réapplique marge + arrondi (pas de 0,50) aux fiches sélectionnées.
 *
 * Le recalcul est refait côté serveur : le navigateur n'envoie que des
 * identifiants de fiche et le taux de frais de paiement.
 */
export async function applyCatalogRecalcAction(
  paymentFeePercent: number,
  ficheIds: string[],
): Promise<ActionResult & { fiches?: number; prices?: number }> {
  await requireAdmin();
  if (LEGACY_SUPPLIER_RETIRED) return { ok: false, error: RETIRED_SUPPLIER_MESSAGE };
  try {
    const fee = Number(paymentFeePercent);
    const safeFee = Number.isFinite(fee) && fee >= 0 && fee < 20 ? fee : 1;
    const result = await applyCatalogRecalc(safeFee, ficheIds);
    revalidatePath("/codes", "layout");
    revalidatePath("/admin/digital");
    void pingAllPublicPages();

    const summary = `${result.fiches} fiche(s) · ${result.prices} prix ajusté(s)`;
    return {
      ok: result.errors.length === 0,
      message: result.errors.length === 0 ? `${summary}.` : `${summary}.`,
      error: result.errors.length > 0 ? result.errors.slice(0, 4).join(" | ") : undefined,
      fiches: result.fiches,
      prices: result.prices,
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Liste les montants vendus sous leur coût réel (valeur Reloadly + frais).
 * Renvoie [] si le fournisseur est injoignable : la vérification ne doit
 * jamais empêcher un enregistrement légitime.
 */
async function findLosses(product: DigitalProduct, reloadlyProductId: number): Promise<string[]> {
  let supplier: { senderFeePercentage: number; discountPercentage: number };
  try {
    const info = await getGiftCardProduct(reloadlyProductId);
    supplier = {
      senderFeePercentage: Number(info.senderFeePercentage ?? 0),
      discountPercentage: Number(info.discountPercentage ?? 0),
    };
  } catch (error) {
    console.warn(
      "[admin][digital] coût non vérifiable :",
      error instanceof Error ? error.message : error,
    );
    return [];
  }

  const fee = Number(process.env.PAYMENT_FEE_PERCENT);
  const paymentFeePercent = Number.isFinite(fee) && fee >= 0 && fee < 20 ? fee : 1.4;

  return product.denominations
    .filter((denomination) => denomination.available)
    .filter((denomination) => {
      const breakdown = computeSalePrice({
        faceValue: denominationUnitPrice(denomination),
        senderFeePercent: supplier.senderFeePercentage,
        discountPercent: supplier.discountPercentage,
        // Marge 0 : on vérifie le prix face au coût, pas à la marge visée.
        marginPercent: 0,
        paymentFeePercent: 0,
      });
      if (!breakdown.ok) return false;
      return denomination.priceUsd > 0 && denomination.priceUsd < breakdown.cost;
    })
    .map((denomination) => `${denomination.label} (${denomination.priceUsd.toFixed(2)} $)`);
}

/* ---------------------------- Diagnostic e-mail --------------------------- */

export interface MailTestResult extends ActionResult {
  provider?: string;
  from?: string;
  id?: string;
}

/**
 * Envoie un e-mail de test depuis l'admin et rapporte le verdict RÉEL du
 * fournisseur (identifiant du message ou refus exact).
 *
 * C'est le seul moyen de distinguer « accepté par le fournisseur » de
 * « réellement remis » : un domaine non vérifié ou sans SPF/DKIM renvoie
 * souvent un identifiant puis échoue en silence.
 */
export async function sendTestEmailAction(to: string): Promise<MailTestResult> {
  await requireAdmin();
  const address = String(to ?? "").trim();
  const diagnostics = mailDiagnostics();

  if (!diagnostics.configured) {
    return {
      ok: false,
      provider: diagnostics.provider,
      from: diagnostics.from,
      error:
        "Aucun fournisseur d'e-mail configuré : ajoutez RESEND_API_KEY (ou SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS) dans les Variables Railway, puis redéployez.",
    };
  }
  if (!address) {
    return { ok: false, provider: diagnostics.provider, error: "Adresse de destination manquante." };
  }

  try {
    const result = await sendTestEmail(address);
    return result.ok
      ? {
          ok: true,
          provider: result.provider,
          from: diagnostics.from,
          id: result.id,
          message: `Accepté par ${result.provider}${result.id ? ` (message ${result.id})` : ""} — vérifiez la boîte et le dossier spam de ${address}.`,
        }
      : {
          ok: false,
          provider: result.provider,
          from: diagnostics.from,
          error: result.error ?? "Envoi refusé par le fournisseur.",
        };
  } catch (error) {
    return { ok: false, provider: diagnostics.provider, error: dbIssue(error) };
  }
}

/* ---------------- Catalogue digital (codes logiciels & cartes cadeaux) ---------------- */

/**
 * Crée ou met à jour une fiche du catalogue digital.
 *
 * Les dénominations (montants, régions, prix) sont réécrites avec la fiche :
 * l'admin gère une liste simple, l'historique des lignes n'a pas de valeur
 * ici — il n'y a pas encore de stock ni de commande rattachée.
 */
export async function saveDigitalProduct(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  if (LEGACY_SUPPLIER_RETIRED) return { ok: false, error: RETIRED_SUPPLIER_MESSAGE };
  const parsed = digitalProductSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: `Fiche invalide — ${firstIssue(parsed.error)}` };
  }
  try {
    const product = parsed.data as DigitalProduct;

    // Garde-fou financier : un montant vendu sous son coût réel fait perdre
    // de l'argent à chaque vente. On refuse l'enregistrement quand les frais
    // Reloadly sont lisibles ; si le fournisseur est injoignable, on laisse
    // passer (mieux vaut enregistrer que bloquer sur une vérification
    // facultative) — l'admin affiche alors l'alerte dans l'éditeur.
    if (product.fulfillment === "auto" && reloadlyConfigured()) {
      const reloadlyProductId = Number(product.reloadlyProductId);
      if (Number.isInteger(reloadlyProductId) && reloadlyProductId > 0) {
        const losses = await findLosses(product, reloadlyProductId);
        if (losses.length > 0) {
          return {
            ok: false,
            error: `Vente à perte refusée : ${losses.join(", ")}. Augmentez le prix ou retirez la marge.`,
          };
        }
      }
    }

    await upsertDigitalProduct(product);
    // La fiche produit est pré-générée (`generateStaticParams`) : sans
    // revalidation de son chemin, elle reste servie depuis le cache du build
    // — statut « bientôt disponible » et aucun bouton d'achat, même après
    // enregistrement. `type: "layout"` couvre /codes ET toutes les fiches
    // /codes/<slug> ; la seconde ligne vise explicitement la fiche modifiée.
    revalidatePath("/codes", "layout");
    revalidatePath(`/codes/${parsed.data.slug}`);
    revalidatePath("/admin/digital");
    void pingAllPublicPages();
    return {
      ok: true,
      message: `Fiche « ${parsed.data.titleAr} » enregistrée — le catalogue public est à jour.`,
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/** Supprime une fiche du catalogue digital (et ses dénominations). */
export async function deleteDigitalProductAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  const productId = String(id ?? "").trim();
  if (!productId) return { ok: false, error: "Fiche non identifiée." };
  try {
    await deleteDigitalProduct(productId);
    // Même raison que pour l'enregistrement : supprimer une fiche doit aussi
    // invalider son URL publique /codes/<slug> déjà pré-générée.
    revalidatePath("/codes", "layout");
    revalidatePath("/admin/digital");
    void pingAllPublicPages();
    return { ok: true, message: "Fiche supprimée du catalogue." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/* ---------------- Commandes digitales (livraison Reloadly) ---------------- */

/**
 * Relance la livraison d'une commande de code.
 *
 * Sans achat préalable : achète le code chez Reloadly (si la fiche est en
 * livraison automatique) puis envoie l'e-mail au client.
 * Avec un achat déjà enregistré mais sans codes : récupère seulement les
 * codes — jamais de second débit.
 */
export async function retryDigitalDeliveryAction(ref: string): Promise<ActionResult> {
  await requireAdmin();
  const orderRef = String(ref ?? "").trim().toUpperCase();
  if (!orderRef) return { ok: false, error: "Référence manquante." };

  try {
    // `phoneCardApproved` : cette relance vient d'un administrateur
    // authentifié. Pour une carte téléphonique, l'achat reste conditionné à
    // l'acceptation de la carte (vérifiée dans le module de livraison).
    const result = await deliverPaidDigitalOrder(orderRef, {
      force: true,
      phoneCardApproved: true,
    });
    revalidatePath("/admin/digital/orders");
    switch (result.outcome) {
      case "delivered": {
        // D3 : livraison du code et envoi de l'e-mail sont deux verdicts
        // distincts. On ne dit « accepté » que sur preuve du fournisseur ;
        // un refus laisse `ok: true` (le code EST livré) mais le nomme et
        // demande le renvoi ; l'inconnu ne prétend rien.
        const emailStatus = deliveryEmailStatusClause(result.emailStatus, result.emailError);
        return {
          ok: true,
          message:
            result.emailStatus === "refused"
              ? `Commande ${orderRef} livrée, mais ${emailStatus} — le code est livré, renvoyez l'e-mail au client.`
              : result.emailStatus === "accepted"
                ? `Commande ${orderRef} livrée — ${emailStatus}.`
                : `Commande ${orderRef} livrée — ${emailStatus} : vérifiez « E-mail codes » dans le tableau des commandes avant d'affirmer l'envoi au client.`,
        };
      }
      case "already_delivered":
        return {
          ok: true,
          message: `Commande ${orderRef} déjà livrée — aucun nouvel envoi tenté lors de cette relance, statut de l'e-mail non vérifié ici.`,
        };
      case "awaiting_codes":
        return {
          ok: false,
          error: result.message ?? "Le fournisseur n'a pas encore émis le code — réessayez dans quelques minutes.",
        };
      case "manual":
        return { ok: false, error: result.message ?? "Livraison manuelle requise (voir le motif)." };
      case "failed":
        return { ok: false, error: result.message ?? "Achat refusé par le fournisseur." };
      case "not_paid":
        return { ok: false, error: "Le paiement n'est pas encore confirmé." };
      default:
        return { ok: false, error: "Commande introuvable." };
    }
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/** Renvoie l'e-mail contenant les codes d'une commande livrée. */
export async function resendDigitalEmailAction(ref: string): Promise<ActionResult> {
  await requireAdmin();
  const orderRef = String(ref ?? "").trim().toUpperCase();
  if (!orderRef) return { ok: false, error: "Référence manquante." };
  try {
    const result = await resendDigitalCodesEmail(orderRef);
    if (!result.ok) {
      return { ok: false, error: result.error ?? "Envoi impossible." };
    }
    return { ok: true, message: `Codes renvoyés au client (${orderRef}).` };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Enregistre des codes achetés à la main et les transmet au client.
 * L'e-mail part automatiquement (comme pour une livraison Reloadly).
 */
/**
 * Clôture une recharge de jeu livrée SANS code.
 *
 * Une recharge crédite le compte du joueur : il n'y a aucun code à saisir.
 * Sans cette action, l'admin devait inventer un faux code pour sortir la
 * commande de l'état « livraison manuelle ».
 */
export async function closeDigitalOrderWithoutCodeAction(
  ref: string,
): Promise<ActionResult> {
  await requireAdmin();
  const orderRef = String(ref ?? "").trim().toUpperCase();
  if (!orderRef) return { ok: false, error: "Référence manquante." };
  try {
    const result = await deliverDigitalOrderManually(orderRef, "", {
      withoutCodes: true,
    });
    revalidatePath("/admin/digital/orders");
    if (!result.ok) return { ok: false, error: result.error ?? "Clôture impossible." };
    return {
      ok: true,
      message: result.error
        ? `Recharge clôturée. ${result.error}`
        : "Recharge clôturée et client prévenu par e-mail.",
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Marque une commande livrée alors que le code a été remis HORS du système
 * (WhatsApp, téléphone, e-mail direct).
 *
 * Cas réel : achat manuel envoyé au client par WhatsApp, sans passer par la
 * saisie des codes. Sans cette action, la commande restait `manual` pour
 * toujours, la page de suivi affichait « en cours de préparation » et le
 * client ne recevait aucune preuve écrite.
 *
 * Le code n'est ni demandé ni stocké ; l'e-mail envoyé au client ne le
 * contient pas, mais donne la date, le canal et le lien de suivi.
 */
export async function markDeliveredOffPlatformAction(
  ref: string,
  channel: string,
  note?: string,
): Promise<ActionResult> {
  await requireAdmin();
  const orderRef = String(ref ?? "").trim().toUpperCase();
  if (!orderRef) return { ok: false, error: "Référence manquante." };
  try {
    const result = await markDigitalOrderDeliveredOffPlatform(orderRef, { channel, note });
    revalidatePath("/admin/digital/orders");
    revalidatePath("/codes/commande");
    if (!result.ok) return { ok: false, error: result.error ?? "Marquage impossible." };
    return {
      ok: true,
      message: result.warning
        ? `Commande marquée livrée (code transmis hors système). E-mail non envoyé : ${result.warning}`
        : `Commande marquée livrée et client prévenu par e-mail (${orderRef}).`,
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Accepte/refuse une recharge téléphonique.
 *
 * L'acceptation reste un geste **humain** : c'est lui qui confirme que le
 * crédit a réellement été reçu. Ensuite, deux choix :
 *  - `autoDeliver` → le site achète le code au fournisseur et l'envoie au
 *    client dans la même action (message détaillé en cas d'échec) ;
 *  - sans `autoDeliver` → livraison manuelle, le gérant saisit le code.
 * Un refus ne livre jamais rien.
 */
export async function reviewPhoneCardPaymentAction(
  ref: string,
  decision: "approved" | "rejected",
  note?: string,
  options: { autoDeliver?: boolean } = {},
): Promise<ActionResult> {
  await requireAdmin();
  if (decision !== "approved" && decision !== "rejected") {
    return { ok: false, error: "Décision de vérification invalide." };
  }
  const autoDeliver = options?.autoDeliver === true;
  try {
    const result = await reviewPhoneCardPayment(ref, decision, note);
    if (!result.ok) return { ok: false, error: result.error ?? "Vérification impossible." };
    revalidatePath("/admin/digital/orders");
    revalidatePath("/admin/orders");

    // Carte acceptée : le client n'a reçu que « paiement reçu ». Sans ce
    // message, il croit sa commande bloquée pendant toute la préparation.
    // Un échec d'e-mail ne doit jamais annuler l'acceptation.
    let mailWarning = "";
    if (decision === "approved") {
      try {
        const order = await getAdminDigitalOrder(ref);
        if (order) {
          const { config } = await getSiteData();
          const email = await sendPhoneCardApprovedEmail(order, config.name, config.url, config.email);
          if (!email.ok) mailWarning = ` E-mail non envoyé : ${email.error ?? "échec inconnu"}`;
        }
      } catch (error) {
        mailWarning = ` E-mail non envoyé : ${dbIssue(error)}`;
      }
    }
    // Livraison automatique demandée par l'admin : la carte vient d'être
    // acceptée, donc l'achat fournisseur est autorisé. Un échec ne remet
    // jamais en cause l'acceptation : le message explique quoi faire.
    let deliveryMessage = "";
    if (decision === "approved" && autoDeliver) {
      try {
        const delivery = await deliverApprovedPhoneCardOrder(ref);
        deliveryMessage = ` ${phoneCardAutoDeliveryMessage(delivery.outcome, ref, delivery.message, {
          status: delivery.emailStatus,
          error: delivery.emailError,
        })}`;
      } catch (error) {
        deliveryMessage = ` Livraison automatique impossible : ${dbIssue(error)} Saisissez le code manuellement.`;
      }
      revalidatePath("/admin/digital/orders");
      revalidatePath("/codes/commande");
    }

    // Trop-perçu : le client a payé une carte de valeur supérieure au devis.
    // L'écart lui reste dû — on l'enregistre comme solde, jamais on ne l'oublie.
    let creditMessage = "";
    if (decision === "approved") {
      try {
        const credit = await recordPhoneCardOverpayment(ref);
        if (credit.ok && credit.message) creditMessage = ` ${credit.message}`;
        else if (credit.ok && credit.skipped && credit.creditId) creditMessage = ` ${credit.skipped}`;
        revalidatePath("/admin/soldes");
      } catch (error) {
        creditMessage = ` Solde client non enregistré : ${dbIssue(error)}`;
      }
    }

    return {
      ok: true,
      message:
        decision === "approved"
          ? autoDeliver
            ? `${deliveryMessage.trim()}${creditMessage}${mailWarning}`
            : `Carte acceptée. La commande est maintenant « à livrer manuellement » : saisissez le code cadeau ci-dessous.${creditMessage}${mailWarning}`
          : "Carte refusée et commande marquée comme non payée. Aucun code cadeau ne sera livré.",
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Enregistre (ou rappelle) le solde dû à partir d'une carte acceptée.
 * Utile pour rattraper une carte acceptée avant l'arrivée du suivi des soldes :
 * l'opération est idempotente, un second clic ne crédite pas deux fois.
 */
export async function recordOverpaymentAction(ref: string): Promise<ActionResult> {
  await requireAdmin();
  const orderRef = String(ref ?? "").trim().toUpperCase();
  if (!orderRef) return { ok: false, error: "Référence manquante." };
  try {
    const result = await recordPhoneCardOverpayment(orderRef);
    revalidatePath("/admin/soldes");
    revalidatePath("/admin/digital/orders");
    if (!result.ok) return { ok: false, error: result.error ?? "Enregistrement impossible." };
    return { ok: true, message: result.message ?? result.skipped ?? "Rien à enregistrer." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/** Utilisation, remboursement ou ajustement d'un solde client. */
export async function addCreditMovementAction(input: {
  creditId: number;
  kind: string;
  amountLyd: string;
  note?: string;
  orderRef?: string;
}): Promise<ActionResult> {
  await requireAdmin();
  const creditId = Number(input?.creditId);
  if (!Number.isInteger(creditId) || creditId <= 0) {
    return { ok: false, error: "Solde client invalide." };
  }
  try {
    const result = await addCreditMovement({
      creditId,
      kind: input.kind,
      amountLyd: input.amountLyd,
      note: input.note,
      orderRef: input.orderRef,
    });
    revalidatePath("/admin/soldes");
    if (!result.ok) return { ok: false, error: result.error };
    return { ok: true, message: result.message };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Valide la demande d'utilisation d'un solde envoyée par un client.
 *
 * Le débit passe par `addCreditMovement` (mouvement « use ») : le solde ne
 * peut pas devenir négatif et la même commande ne peut pas être débitée deux
 * fois. Aucun montant n'est accepté depuis le navigateur — seulement l'id de
 * la demande.
 */
export async function approveCreditRequestAction(
  requestId: number,
  note?: string,
): Promise<ActionResult> {
  await requireAdmin();
  try {
    const result = await approveCreditRequest(Number(requestId), note);
    revalidatePath("/admin/soldes");
    revalidatePath("/codes/commande");
    if (!result.ok) return { ok: false, error: result.error };
    return { ok: true, message: result.message };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/** Refuse une demande : aucun mouvement, le solde reste dû au client. */
export async function rejectCreditRequestAction(
  requestId: number,
  note?: string,
): Promise<ActionResult> {
  await requireAdmin();
  try {
    const result = await rejectCreditRequest(Number(requestId), note);
    revalidatePath("/admin/soldes");
    revalidatePath("/codes/commande");
    if (!result.ok) return { ok: false, error: result.error };
    return { ok: true, message: result.message };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function manualDigitalDeliveryAction(
  ref: string,
  codes: string,
): Promise<ActionResult> {
  await requireAdmin();
  const orderRef = String(ref ?? "").trim().toUpperCase();
  if (!orderRef) return { ok: false, error: "Référence manquante." };
  try {
    const result = await deliverDigitalOrderManually(orderRef, String(codes ?? ""));
    revalidatePath("/admin/digital/orders");
    if (!result.ok) return { ok: false, error: result.error ?? "Enregistrement impossible." };
    return {
      ok: true,
      message: result.error
        ? `${result.delivered} code(s) enregistré(s). ${result.error}`
        : `${result.delivered} code(s) enregistré(s) et envoyé(s) au client.`,
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/* ---------------- Modification complète des produits de la boutique (/codes) ---------------- */

function revalidateBoutiquePages(slug?: string): void {
  clearPublicCatalogCache();
  revalidatePath("/");
  revalidatePath("/codes", "layout");
  if (slug) {
    revalidatePath(`/codes/${slug}`);
  }
  revalidatePath("/llms.txt");
  revalidatePath("/llms-full.txt");
  revalidatePath("/sitemap.xml");
  revalidatePath("/admin/digital");
  revalidatePath("/admin/digital/products");
}

export async function saveBoutiqueProductAction(
  input: unknown,
  options: { isBaseProduct: boolean },
): Promise<ActionResult> {
  await requireAdmin();
  const parsed = boutiqueProductSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Fiche produit invalide — ${firstIssue(parsed.error)}`,
    };
  }

  try {
    await upsertDigitalProductOverride(parsed.data, {
      isBaseProduct: Boolean(options?.isBaseProduct),
    });
    revalidateBoutiquePages(parsed.data.slug);
    void pingAllPublicPages();
    return {
      ok: true,
      message: `Fiche « ${parsed.data.titleEn} » enregistrée et publiée sur la boutique.`,
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function saveBoutiqueProductsBatchAction(
  items: { product: unknown; isBaseProduct: boolean }[],
): Promise<ActionResult> {
  await requireAdmin();
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: "Aucune fiche à enregistrer." };
  }
  if (items.length > 200) {
    return { ok: false, error: "Lot trop volumineux (maximum 200 fiches par enregistrement)." };
  }

  const validated: { product: DigitalProduct; isBaseProduct: boolean }[] = [];
  for (const item of items) {
    const parsed = boutiqueProductSchema.safeParse(item?.product);
    if (!parsed.success) {
      return {
        ok: false,
        error: `Fiche invalide dans le lot — ${firstIssue(parsed.error)}`,
      };
    }
    validated.push({
      product: parsed.data,
      isBaseProduct: Boolean(item?.isBaseProduct),
    });
  }

  try {
    await upsertDigitalProductOverridesBatch(validated);
    revalidateBoutiquePages();
    void pingAllPublicPages();
    return {
      ok: true,
      message: `${validated.length} fiche(s) enregistrée(s) avec succès.`,
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function resetBoutiqueProductAction(
  productId: string,
): Promise<ActionResult> {
  await requireAdmin();
  const id = String(productId ?? "").trim();
  if (!id) return { ok: false, error: "Identifiant produit manquant." };
  try {
    await resetDigitalProductOverride(id);
    revalidateBoutiquePages();
    void pingAllPublicPages();
    return {
      ok: true,
      message: "Fiche réinitialisée aux données d'origine du fournisseur.",
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function deleteBoutiqueProductAction(
  productId: string,
  isBaseProduct: boolean,
): Promise<ActionResult> {
  await requireAdmin();
  const id = String(productId ?? "").trim();
  if (!id) return { ok: false, error: "Identifiant produit manquant." };
  try {
    await removeDigitalProduct(id, { isBaseProduct: Boolean(isBaseProduct) });
    revalidateBoutiquePages();
    return {
      ok: true,
      message: isBaseProduct
        ? "Fiche masquée de la boutique (restaurable à tout moment depuis l'onglet Masqués)."
        : "Fiche personnalisée supprimée.",
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function restoreBoutiqueProductAction(
  productId: string,
): Promise<ActionResult> {
  await requireAdmin();
  const id = String(productId ?? "").trim();
  if (!id) return { ok: false, error: "Identifiant produit manquant." };
  try {
    await restoreDigitalProduct(id);
    revalidateBoutiquePages();
    return { ok: true, message: "Fiche restaurée dans la boutique." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/* ---------------- Livraison des projets web (remise des clés) ---------------- */

export interface CreateDeliveryResult extends ActionResult {
  delivery?: { ref: string; token: string; url: string };
  /** true si le lien a été envoyé automatiquement à la création du dossier. */
  emailSent?: boolean;
  /** Erreur de l'envoi automatique — non bloquant pour la création. */
  emailError?: string | null;
}

/**
 * Crée le dossier de livraison et transmet le lien de validation au client :
 * l'envoi se déclenche automatiquement dès la création (e-mail client
 * présent) — la livraison d'une demande client est censée être immédiate.
 * Le jeton n'existe que dans cette réponse et dans l'URL : la base ne
 * conserve que son empreinte.
 *
 * L'envoi est « au mieux » : une panne d'e-mail ne rate jamais la création
 * du dossier, elle est signalée dans `emailError` pour l'admin.
 */
export async function createDeliveryAction(input: unknown): Promise<CreateDeliveryResult> {
  await requireAdmin();
  const parsed = deliveryInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const data = parsed.data;
  try {
    const { ref, token } = await createDelivery({
      clientName: data.clientName,
      projectTitle: data.projectTitle,
      email: data.email || null,
      phone: data.phone || null,
      amountUsd: data.amountUsd || "",
      links: data.links ?? [],
      checklist: data.checklist ?? [],
      warrantyDays: data.warrantyDays,
      notes: data.notes || null,
    });
    const { config } = await getSiteData();
    const url = deliveryAcceptUrl(
      resolveSiteOrigin({ url: config.url, domain: config.domain }),
      ref,
      token,
    );
    revalidatePath("/admin/livraisons");
    revalidatePath("/admin");

    // Livraison automatique : le lien arrive au client dès la création du
    // dossier. Sans e-mail client, le dossier se transmet par WhatsApp.
    let emailSent = false;
    let emailError: string | null = null;
    const clientEmail = data.email?.trim();
    if (clientEmail) {
      try {
        const row = await findDeliveryByRef(ref);
        if (!row) {
          emailError = "dossier introuvable après création";
        } else {
          const result = await sendDeliveryLinkEmail(row, config, url);
          if (result?.ok) emailSent = true;
          else emailError = result?.error ?? "fournisseur indisponible";
        }
      } catch (error) {
        emailError = error instanceof Error ? error.message : String(error);
      }
    }

    const emailPart = emailSent
      ? ` — lien envoyé à ${clientEmail}.`
      : clientEmail
        ? " — envoi impossible ; transmettez le lien (WhatsApp)."
        : " — transmettez le lien au client (WhatsApp).";
    return {
      ok: true,
      message: `Dossier ${ref} créé${emailPart}`,
      delivery: { ref, token, url },
      emailSent,
      emailError,
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/**
 * Lien public de validation d'un dossier. Le jeton est relu depuis sa forme
 * chiffrée : il n'est jamais exposé ailleurs qu'à l'admin.
 */
export async function deliveryLinkAction(
  ref: string,
): Promise<ActionResult & { url?: string }> {
  await requireAdmin();
  const cleanRef = String(ref ?? "").trim().toUpperCase();
  if (!cleanRef) return { ok: false, error: "Référence manquante." };
  try {
    const row = await findDeliveryByRef(cleanRef);
    if (!row) return { ok: false, error: "Dossier introuvable." };
    const token = await deliveryTokenForRef(cleanRef);
    if (!token) {
      return {
        ok: false,
        error:
          "Jeton illisible : aucun secret configuré (DIGITAL_CODES_SECRET ou SESSION_SECRET) ou dossier créé avant cette version.",
      };
    }
    const { config } = await getSiteData();
    return {
      ok: true,
      url: deliveryAcceptUrl(
        resolveSiteOrigin({ url: config.url, domain: config.domain }),
        row.ref,
        token,
      ),
    };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

/** Renvoie au client le lien de validation de sa livraison. */
export async function sendDeliveryLinkAction(ref: string): Promise<ActionResult> {
  await requireAdmin();
  const cleanRef = String(ref ?? "").trim().toUpperCase();
  if (!cleanRef) return { ok: false, error: "Référence manquante." };
  try {
    const row = await findDeliveryByRef(cleanRef);
    if (!row) return { ok: false, error: "Dossier introuvable." };
    if (!row.email) {
      return {
        ok: false,
        error:
          "Aucun e-mail client sur ce dossier : copiez le lien et envoyez-le par WhatsApp.",
      };
    }
    const link = await deliveryLinkAction(cleanRef);
    if (!link.ok || !link.url) return { ok: false, error: link.error ?? "Lien indisponible." };
    const { config } = await getSiteData();
    const result = await sendDeliveryLinkEmail(row, config, link.url);
    if (result && !result.ok) {
      return { ok: false, error: `Envoi impossible : ${result.error ?? "fournisseur indisponible"}` };
    }
    return { ok: true, message: `Lien envoyé à ${row.email}.` };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}

export async function deleteDeliveryAction(id: number): Promise<ActionResult> {
  await requireAdmin();
  const parsedId = Number(id);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    return { ok: false, error: "Identifiant invalide." };
  }
  try {
    await deleteDelivery(parsedId);
    revalidatePath("/admin/livraisons");
    revalidatePath("/admin");
    return { ok: true, message: "Dossier supprimé." };
  } catch (error) {
    return { ok: false, error: dbIssue(error) };
  }
}
