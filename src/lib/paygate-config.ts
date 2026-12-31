// Types et valeurs pures de la configuration PayGate.
//
// Ce module est le SEUL que les composants client (et `site-types.ts`) peuvent
// importer : il ne dépend d'aucun module Node (`node:crypto`, `node:buffer`).
// Le reste du noyau — signatures de checkout, vérification des callbacks,
// habillage des fournisseurs — vit dans `paygate-core.ts`, réservé au serveur.
//
// Motif : `site-types.ts` est importé (pour ses types) par la quasi-totalité
// des composants client. Tant que `PayGateConfigData` venait de
// `paygate-core.ts`, Turbopack suivait le graphe complet et embarquait les
// polyfills navigateur de `crypto-browserify`, `stream-browserify` et
// `buffer` (≈ 455 Ko bruts) dans le bundle initial de toutes les pages.

/**
 * PayGate exige un endpoint API dédié et un domaine Checkout propre.
 * Il n'y a volontairement aucun domaine de production par défaut : une valeur
 * vide signifie « configuration à renseigner », jamais un repli vers PayGate.
 */
const PAYGATE_HOST_RE =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const DEDICATED_PAYGATE_API_RE =
  /^api-(?:[a-z0-9]{1,34}-)?[0-9a-f]{24}\.paygate\.to$/;

/**
 * Stratégie d'évitement des blocages antivirus / filtres DNS côté client :
 * - `"self"` (défaut recommandé, zéro configuration DNS) : le client ouvre
 *   uniquement une page hébergée sur VOTRE domaine (`/pay/card/[ref]`), puis
 *   notre serveur résout l'URL du processeur agréé (MoonPay, Wert, Guardarian,
 *   Ramp, Stripe…) et y redirige directement le navigateur sans JAMAIS passer
 *   par `*.paygate.to` ni `*.paygate.sbs`.
 * - `"custom_domain"` : sous-domaine personnalisé relié à un Cloudflare Worker
 *   (ex. `pay.votredomaine.com`), masquant 100 % des pages multi-fournisseurs et
 *   widgets embarqués sous votre propre nom de domaine.
 * - `"direct"` : ouverture directe du domaine amont PayGate (déconseillé : peut
 *   déclencher des alertes Avast / Kaspersky / Bitdefender chez certains clients).
 */
export const PAYGATE_CLOAK_MODES = ["self", "custom_domain", "direct"] as const;
export type PayGateCloakMode = (typeof PAYGATE_CLOAK_MODES)[number];

export interface PayGateConfigData {
  /** Interrupteur global : fermé par défaut tant que le wallet n'est pas saisi. */
  enabled: boolean;
  /** Portefeuille EVM personnel (0x…) qui reçoit les USDC sur Polygon. */
  usdcPolygonWallet: string;
  /** Montant minimum en USD pour proposer le paiement par carte (défaut : 15 $). */
  minOrderUsd: number;
  /** Majoration (%) appliquée au paiement par carte pour absorber les frais processeur. */
  feePercent: number;
  /**
   * Part minimale du total USD de base (entre 0,50 et 1,00) qui doit arriver en
   * stablecoin pour valider automatiquement la commande (défaut : 0,80 = 80 %).
   */
  minReceivedRatio: number;
  /** Vide = sélection multi-fournisseurs, sinon ID fournisseur (`wert`, `moonpay`…). */
  provider: string;
  /** Mode anti-blocage antivirus côté client (`"self"` par défaut). */
  cloakMode: PayGateCloakMode;
  /** Endpoint PayGate dédié (api-….paygate.to) ou domaine API personnel. Vide si absent/invalide. */
  apiDomain: string;
  /** Domaine Checkout personnel ou adresse workers.dev conforme. Vide si absent/invalide. */
  checkoutDomain: string;
}

export const DEFAULT_PAYGATE_CONFIG: PayGateConfigData = {
  enabled: false,
  usdcPolygonWallet: "",
  minOrderUsd: 15,
  feePercent: 5,
  minReceivedRatio: 0.8,
  provider: "",
  cloakMode: "self",
  apiDomain: "",
  checkoutDomain: "",
};

/**
 * Vue publique minimale envoyée au navigateur (sans jamais exposer le wallet 0x).
 */
export interface PublicPayGateOption {
  enabled: true;
  minOrderUsd: number;
  feePercent: number;
}

/* ---------------------------- Calcul du devis ---------------------------- */

export interface PayGateCardQuote {
  /** Prix catalogue de la commande (en USD). */
  baseUsd: number;
  /** Majoration appliquée au paiement par carte (%). */
  feePercent: number;
  /** Frais en USD ajoutés au montant carte. */
  feeUsd: number;
  /** Montant total présenté sur la page carte (en USD). */
  billedUsd: number;
  /** Plancher en stablecoin USD requis au callback pour libérer la commande. */
  minAcceptableUsd: number;
}

/**
 * Devis carte bancaire : montant de base, majoration de la passerelle et
 * plancher de règlement. Purement arithmétique — aucune dépendance serveur,
 * donc utilisable dans le navigateur (affichage du devis) et dans les tests.
 */
export function calculatePayGateCardQuote(
  baseAmountUsd: number,
  config: Pick<PayGateConfigData, "feePercent" | "minReceivedRatio">,
): PayGateCardQuote | null {
  if (!Number.isFinite(baseAmountUsd) || baseAmountUsd <= 0) return null;
  const baseUsd = Math.round(baseAmountUsd * 100) / 100;
  const feePercent =
    Number.isFinite(config.feePercent) && config.feePercent >= 0
      ? Math.round(config.feePercent * 100) / 100
      : 0;
  const ratio =
    Number.isFinite(config.minReceivedRatio) &&
    config.minReceivedRatio >= 0.5 &&
    config.minReceivedRatio <= 1
      ? config.minReceivedRatio
      : DEFAULT_PAYGATE_CONFIG.minReceivedRatio;

  const billedUsd = Math.round(baseUsd * (1 + feePercent / 100) * 100) / 100;
  const feeUsd = Math.round((billedUsd - baseUsd) * 100) / 100;
  const minAcceptableUsd = Math.round(baseUsd * ratio * 100) / 100;

  return {
    baseUsd,
    feePercent,
    feeUsd,
    billedUsd,
    minAcceptableUsd,
  };
}

/* ------------------- Normalisation & validation pures ------------------- */

/**
 * Adresses des contrats jetons USDC / USDT sur Polygon & Ethereum que des
 * utilisateurs copient parfois par erreur à la place de leur propre wallet :
 * envoyer des fonds dessus les brûlerait définitivement.
 */
const FORBIDDEN_TOKEN_CONTRACTS = new Set([
  "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", // USDC natif Polygon
  "0x2791bca1f2de4661ed88a30c99a7a9449aa84174", // USDC.e Polygon
  "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", // USDT Polygon
  "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", // USDC Ethereum
  "0xdac17f958d2ee523a2206206994597c13d831ec7", // USDT Ethereum
  "0x0000000000000000000000000000000000000000", // Adresse nulle
]);

/** Vrai si l'adresse est un contrat jeton connu (fonds perdus à l'envoi). */
export function isForbiddenTokenContractAddress(address: string): boolean {
  return FORBIDDEN_TOKEN_CONTRACTS.has(address.trim().toLowerCase());
}

/** Vrai uniquement pour une adresse EVM 0x + 40 caractères hexadécimaux valide et non-contrat. */
export function isValidPayGateWallet(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) return false;
  return !isForbiddenTokenContractAddress(trimmed);
}

/**
 * Vrai pour tout hôte appartenant à PayGate, y compris un endpoint dédié.
 * Cette fonction sert à empêcher une exposition navigateur ; les validateurs
 * ci-dessous distinguishent l'unique forme d'endpoint API dédiée acceptée.
 */
export function isPayGateSharedDomain(hostOrUrl: string): boolean {
  if (!hostOrUrl) return true;
  let host = hostOrUrl.trim().toLowerCase();
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  host = host.split("/")[0]?.split(":")[0]?.replace(/\.+$/, "") ?? "";
  if (!host) return true;
  return ["paygate.to", "paygate.sbs", "paygate.one"].some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

/**
 * Analyse un domaine sans jamais deviner de repli. Seuls un hôte seul ou une
 * URL HTTPS sans chemin/port/paramètre sont acceptés ; le résultat est toujours
 * un hôte DNS en minuscules, sans schéma.
 */
function parsePayGateHost(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().toLowerCase();
  if (!raw) return null;
  // Une expression stricte évite les confusions URL (utilisateur@hote, port,
  // chemin ou query) avant même la validation DNS.
  const match = /^(?:https:\/\/)?([a-z0-9.-]+)\/?$/.exec(raw);
  if (!match) return null;
  const host = match[1].replace(/\.+$/, "");
  return PAYGATE_HOST_RE.test(host) ? host : null;
}

export function normalizePayGateCloakMode(value: unknown): PayGateCloakMode {
  if (value === "self" || value === "custom_domain" || value === "direct") {
    return value;
  }
  return "self";
}

/** Normalise un hôte syntaxiquement valide, ou retourne une chaîne vide. */
export function normalizePayGateHost(value: unknown): string {
  return parsePayGateHost(value) ?? "";
}

/** Endpoint dédié au format publié par PayGate, ou domaine API personnel. */
export function isValidPayGateApiDomain(value: unknown): boolean {
  const host = parsePayGateHost(value);
  if (!host) return false;
  if (isPayGateSharedDomain(host)) return DEDICATED_PAYGATE_API_RE.test(host);
  return true;
}

/** Vrai uniquement pour l’endpoint PayGate dédié accepté comme amont du Worker. */
export function isDedicatedPayGateApiDomain(value: unknown): boolean {
  const host = parsePayGateHost(value);
  return Boolean(host && DEDICATED_PAYGATE_API_RE.test(host));
}

export function normalizePayGateApiDomain(value: unknown): string {
  const host = parsePayGateHost(value);
  return host && isValidPayGateApiDomain(host) ? host : "";
}

/**
 * Checkout doit être un domaine personnel, ou une adresse workers.dev avec au
 * moins un sous-domaine. `workers.dev` seul et tous les hôtes PayGate sont refusés.
 */
export function isValidPayGateCheckoutDomain(value: unknown): boolean {
  const host = parsePayGateHost(value);
  if (!host || host === "workers.dev" || isPayGateSharedDomain(host)) return false;
  if (host.endsWith(".workers.dev")) {
    return host.length > ".workers.dev".length;
  }
  return true;
}

export function normalizePayGateCheckoutDomain(value: unknown): string {
  const host = parsePayGateHost(value);
  return host && isValidPayGateCheckoutDomain(host) ? host : "";
}

export const PAYGATE_CHECKOUT_VERIFICATION_ENDPOINT = "/control/provider-status/" as const;

/**
 * Analyse une URL de contrôle sans jamais la traiter comme une simple chaîne.
 * L'hôte attendu, s'il est fourni, doit correspondre exactement au hostname
 * normalisé. L'URL canonique est ensuite comparée pour refuser les ports,
 * chemins, identifiants, paramètres ou fragments non prévus.
 */
export function parsePayGateCheckoutVerificationUrl(
  input: unknown,
  expectedCheckoutDomain?: unknown,
): URL | null {
  if (typeof input !== "string" && !(input instanceof URL)) return null;
  let url: URL;
  try {
    url = new URL(input.toString());
  } catch {
    return null;
  }

  const hostname = url.hostname.toLowerCase();
  const normalizedHost = normalizePayGateCheckoutDomain(hostname);
  if (!normalizedHost || hostname !== normalizedHost) return null;
  if (expectedCheckoutDomain !== undefined) {
    const expectedHost = normalizePayGateCheckoutDomain(expectedCheckoutDomain);
    if (!expectedHost || hostname !== expectedHost) return null;
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port !== "" ||
    url.pathname !== PAYGATE_CHECKOUT_VERIFICATION_ENDPOINT ||
    url.search ||
    url.hash
  ) {
    return null;
  }

  const canonical = new URL(`https://${hostname}${PAYGATE_CHECKOUT_VERIFICATION_ENDPOINT}`);
  return url.href === canonical.href ? url : null;
}

/**
 * Preuve produite par le contrôle admin en lecture seule. Elle est liée aux deux
 * domaines et expire : une simple validité DNS ou syntaxique ne suffit jamais.
 */
export interface PayGateCheckoutVerificationProof {
  apiDomain: string;
  checkoutDomain: string;
  endpoint: "/control/provider-status/";
  checkedAt: string;
}

export type PayGateCheckoutDisplayState = "missing" | "configured" | "verified";

export interface PayGateCheckoutDisplay {
  state: PayGateCheckoutDisplayState;
  label: "Domaine à configurer" | "Domaine configuré — déploiement à vérifier" | "Checkout vérifié";
}

/**
 * État honnête affiché dans l’administration. La preuve doit avoir été obtenue
 * après la configuration courante et rester récente ; elle ne peut pas être
 * déduite de `apiDomain`/`checkoutDomain` seuls.
 */
export function getPayGateCheckoutDisplayState(input: {
  apiDomain: unknown;
  checkoutDomain: unknown;
  verification?: PayGateCheckoutVerificationProof | null;
  now?: number;
}): PayGateCheckoutDisplay {
  const apiDomain = normalizePayGateApiDomain(input.apiDomain);
  const checkoutDomain = normalizePayGateCheckoutDomain(input.checkoutDomain);
  if (!apiDomain || !checkoutDomain) {
    return { state: "missing", label: "Domaine à configurer" };
  }

  const proof = input.verification;
  const checkedAt = proof ? Date.parse(proof.checkedAt) : Number.NaN;
  const now = input.now ?? Date.now();
  const proofIsCurrent = Boolean(
    proof &&
      proof.endpoint === "/control/provider-status/" &&
      normalizePayGateApiDomain(proof.apiDomain) === apiDomain &&
      normalizePayGateCheckoutDomain(proof.checkoutDomain) === checkoutDomain &&
      Number.isFinite(checkedAt) &&
      Number.isFinite(now) &&
      checkedAt <= now + 5 * 60 * 1000 &&
      now - checkedAt <= 15 * 60 * 1000,
  );
  if (proofIsCurrent) {
    return { state: "verified", label: "Checkout vérifié" };
  }
  return { state: "configured", label: "Domaine configuré — déploiement à vérifier" };
}

export function normalizePayGateProvider(value: unknown): string {
  if (typeof value !== "string") return "";
  const cleaned = value.trim().toLowerCase();
  if (!cleaned || cleaned === "hosted" || cleaned === "multi" || cleaned === "auto") return "";
  return /^[a-z0-9_-]{2,40}$/.test(cleaned) ? cleaned : "";
}

/**
 * Résout le mode sans repli silencieux. Une configuration sans Checkout valide
 * retourne `null` : elle ne doit pas ouvrir de session, même en mode intégré.
 * Le mode intégré et le mode personnalisé sont ensuite choisis par `cloakMode`,
 * jamais déduits du fait qu'un domaine est non partagé.
 */
export function resolveEffectiveCloakMode(
  config: Pick<PayGateConfigData, "cloakMode" | "checkoutDomain">,
): PayGateCloakMode | null {
  if (!isValidPayGateCheckoutDomain(config.checkoutDomain)) return null;
  if (config.cloakMode === "custom_domain") return "custom_domain";
  if (config.cloakMode === "direct") return "direct";
  return "self";
}

/**
 * Normalise une configuration PayGate issue de la base ou d'un formulaire.
 * Si le portefeuille 0x est absent ou invalide, `enabled` est forcé à `false`
 * afin qu'aucun client ne puisse ouvrir une page de paiement mal configurée.
 */
export function normalizePayGateConfig(raw: unknown): PayGateConfigData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_PAYGATE_CONFIG };
  }
  const src = raw as Record<string, unknown>;
  const rawWallet = typeof src.usdcPolygonWallet === "string" ? src.usdcPolygonWallet.trim() : "";
  const validWallet = isValidPayGateWallet(rawWallet) ? rawWallet : "";

  const minRaw = Number(src.minOrderUsd);
  const minOrderUsd =
    Number.isFinite(minRaw) && minRaw >= 1 && minRaw <= 10_000
      ? Math.round(minRaw * 100) / 100
      : DEFAULT_PAYGATE_CONFIG.minOrderUsd;

  const feeRaw = Number(src.feePercent);
  const feePercent =
    Number.isFinite(feeRaw) && feeRaw >= 0 && feeRaw <= 50
      ? Math.round(feeRaw * 100) / 100
      : DEFAULT_PAYGATE_CONFIG.feePercent;

  const ratioRaw = Number(src.minReceivedRatio);
  const minReceivedRatio =
    Number.isFinite(ratioRaw) && ratioRaw >= 0.5 && ratioRaw <= 1
      ? Math.round(ratioRaw * 100) / 100
      : DEFAULT_PAYGATE_CONFIG.minReceivedRatio;

  const apiDomain = normalizePayGateApiDomain(src.apiDomain);
  const checkoutDomain = normalizePayGateCheckoutDomain(src.checkoutDomain);
  const domainsReady = Boolean(apiDomain && checkoutDomain);
  // Si aucun mode n'a été enregistré, un Checkout personnel ouvre le mode
  // white-label ; sans Checkout valide, le mode intégré ne peut pas être actif.
  const defaultCloak: PayGateCloakMode = domainsReady ? "custom_domain" : "self";

  return {
    enabled:
      src.enabled === true && validWallet.length > 0 && domainsReady,
    usdcPolygonWallet: validWallet,
    minOrderUsd,
    feePercent,
    minReceivedRatio,
    provider: normalizePayGateProvider(src.provider),
    cloakMode:
      src.cloakMode !== undefined
        ? normalizePayGateCloakMode(src.cloakMode)
        : defaultCloak,
    apiDomain,
    checkoutDomain,
  };
}

/** Vrai si la passerelle carte est réellement utilisable, domaines compris. */
export function payGateReady(config: PayGateConfigData | null | undefined): boolean {
  if (!config) return false;
  return (
    config.enabled === true &&
    isValidPayGateWallet(config.usdcPolygonWallet) &&
    isValidPayGateApiDomain(config.apiDomain) &&
    isValidPayGateCheckoutDomain(config.checkoutDomain)
  );
}

/** Vue publique minimale envoyée au navigateur (sans jamais exposer le wallet 0x). */
export function publicPayGateOption(
  config: PayGateConfigData | null | undefined,
): PublicPayGateOption | null {
  if (!payGateReady(config) || !config) return null;
  return {
    enabled: true,
    minOrderUsd: config.minOrderUsd,
    feePercent: config.feePercent,
  };
}

/* -------------------- Affichage des processeurs carte -------------------- */

/**
 * Vue navigateur minimale d'un processeur de carte renvoyé par PayGate.
 * Le serveur en produit une version enrichie (`PayGateProviderOption` dans
 * `paygate-core.ts`) ; le client n'a besoin que du nom et de l'éligibilité.
 */
export interface PayGateProviderOptionView {
  /** Identifiant technique du fournisseur (`wert`, `moonpay`…). */
  id: string;
  /** Nom commercial affiché. */
  name: string;
  /** Vrai si le fournisseur peut traiter ce montant / cette devise. */
  eligible: boolean;
  /** Montant minimum accepté, en USD. */
  minimumUsd: number;
}

/**
 * Formate en mention discrète (petits caractères) les principaux prestataires
 * financiers agréés susceptibles de traiter la transaction carte.
 */
export function formatPayGateProcessorSummary(
  providers: ReadonlyArray<Pick<PayGateProviderOptionView, "name" | "eligible">>,
  maxNames = 5,
): string {
  const eligible = providers.filter((p) => p.eligible);
  const pool = eligible.length > 0 ? eligible : providers;
  const names: string[] = [];
  const seen = new Set<string>();

  for (const item of pool) {
    const clean = item.name
      .replace(/\s*\([^)]*\)\s*/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(clean);
    if (names.length >= maxNames) break;
  }

  if (names.length === 0) {
    return "Wert · Guardarian · MoonPay · Banxa · Topper";
  }
  return names.join(" · ");
}
