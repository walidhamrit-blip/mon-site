// Noyau PUR de la passerelle Carte Bancaire → USDC Polygon (PayGate.to).
//
// Rôle : permettre à un client de payer par Visa, Mastercard, Apple Pay,
// Google Pay ou SEPA sans compte crypto, tandis que l'agence encaisse
// directement et sans garde intermédiaire des USDC (Polygon) sur son propre
// portefeuille non-custodial (0x…), sans KYB ni société enregistrée.
//
// Ce module ne dépend ni de Next.js ni de la base de données : toutes ses
// fonctions sont pures et testables par `node --test`.

import {
  createHmac,
  createPublicKey,
  timingSafeEqual,
  verify as rsaVerify,
  type KeyObject,
} from "node:crypto";
import { Buffer } from "node:buffer";
import {
  DEFAULT_PAYGATE_CONFIG,
  type PayGateCloakMode,
  type PayGateConfigData,
  isForbiddenTokenContractAddress,
  isDedicatedPayGateApiDomain,
  isPayGateSharedDomain,
  isValidPayGateWallet,
  normalizePayGateApiDomain,
  normalizePayGateCheckoutDomain,
  normalizePayGateProvider,
  parsePayGateCheckoutVerificationUrl,
  PAYGATE_CHECKOUT_VERIFICATION_ENDPOINT,
  getPayGateCheckoutDisplayState,
  type PayGateCheckoutDisplayState,
  type PayGateCheckoutVerificationProof,
  type PayGateProviderOptionView,
  type PublicPayGateOption,
} from "./paygate-config.ts";

/**
 * Clé publique RSA officielle publiée par PayGate.to ("v1") pour signer les
 * callbacks de confirmation (`X-PayGate-Signature` / `X-PayGate-Key-Id`).
 * Source : https://github.com/paygate-to/paygate-node/blob/main/src/keys.ts
 */
export const PAYGATE_CALLBACK_PUBLIC_KEY_V1 =
  "-----BEGIN PUBLIC KEY-----\n" +
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsSTZxO5ze2B2QdkfYUuI\n" +
  "1KgBKcwuKfYq35ktaJFH0m3EfUQhn+6qgTsYHedF/49uFm6UP20tm3/mhwVfcTIa\n" +
  "vdfZhBtcQhyRAa4RDvHlrobZ0y/no99uPqOMLwOCgSRE6LPOpz2hOBM0/p1MX9UV\n" +
  "NiR7XuWDP+JPWEaI0agBK0hEzaEC1foyHv+QgjrM4Mt/1oXl0PDFbP5hVIg6rc7j\n" +
  "q8c4+cyC/iEPWraWnFipBDHA01svSkUoAB8WxlFDwaJ2dh5k1hRlYH2fbZOaGqIh\n" +
  "g1Vxb9qrSEEAZh/PxAtK7NkksvxyPa5eRQpCAyO7LJ2xKOuZ8iFJnI4+iJ76IHRR\n" +
  "TwIDAQAB\n" +
  "-----END PUBLIC KEY-----\n";

/** Paramètres réservés ajoutés par PayGate.to dans la query du callback. */
export const PAYGATE_RESERVED_PARAMS = [
  "value_coin",
  "coin",
  "txid_in",
  "txid_out",
  "address_in",
  "value_forwarded_coin",
  "address_out",
  "pending",
] as const;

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

// Configuration et devis : définis dans le module pur `paygate-config.ts`
// (importable par le navigateur) puis ré-exportés ici pour que le noyau
// serveur conserve une API unique.
export {
  PAYGATE_CLOAK_MODES,
  DEFAULT_PAYGATE_CONFIG,
  calculatePayGateCardQuote,
  formatPayGateProcessorSummary,
  getPayGateCheckoutDisplayState,
  isForbiddenTokenContractAddress,
  isDedicatedPayGateApiDomain,
  isPayGateSharedDomain,
  isValidPayGateApiDomain,
  isValidPayGateCheckoutDomain,
  isValidPayGateWallet,
  normalizePayGateApiDomain,
  normalizePayGateCheckoutDomain,
  normalizePayGateCloakMode,
  normalizePayGateConfig,
  normalizePayGateHost,
  normalizePayGateProvider,
  parsePayGateCheckoutVerificationUrl,
  PAYGATE_CHECKOUT_VERIFICATION_ENDPOINT,
  payGateReady,
  publicPayGateOption,
  resolveEffectiveCloakMode,
} from "./paygate-config.ts";
export type {
  PayGateCloakMode,
  PayGateConfigData,
  PayGateCheckoutDisplayState,
  PayGateCheckoutVerificationProof,
  PublicPayGateOption,
  PayGateCardQuote,
  PayGateProviderOptionView,
} from "./paygate-config.ts";

/* --------------------- Encodage URL compatible PayGate -------------------- */

/** `encodeURIComponent` strict façon `rawurlencode` PHP (utilisé par le SDK PayGate). */
export function payGateEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
}

/**
 * `address_in` et `ipn_token` sont renvoyés déjà encodés en `%XX` par
 * PayGate.to : on les conserve tels quels s'ils ne contiennent que des
 * caractères sûrs + séquences `%XX`, sinon on les encode (évite à la fois
 * le double-encodage et toute injection de paramètre `&`).
 */
export function payGateKeepEncoded(value: string): string {
  return /%[0-9A-Fa-f]{2}/.test(value) &&
    /^(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+$/.test(value)
    ? value
    : payGateEncode(value);
}

export function formatPayGateAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Montant PayGate invalide.");
  }
  return amount.toFixed(2).replace(/\.?0+$/, "");
}

/** URL API de création du wallet : uniquement sur l'endpoint API validé. */
export function buildPayGateWalletUrl(input: {
  apiDomain: string;
  wallet: string;
  callbackUrl: string;
}): string {
  const host = normalizePayGateApiDomain(input.apiDomain);
  const wallet = input.wallet.trim();
  const callbackUrl = input.callbackUrl.trim();
  if (!host || !wallet || !callbackUrl) {
    throw new Error("API PayGate, wallet ou callback absent pour wallet.php.");
  }
  return `https://${host}/control/wallet.php?address=${payGateEncode(wallet)}&callback=${payGateEncode(callbackUrl)}`;
}

/** URL API de la liste des processeurs, avec le slash final documenté. */
export function buildPayGateProviderStatusUrl(apiDomain: string): string {
  const host = normalizePayGateApiDomain(apiDomain);
  if (!host) throw new Error("Endpoint API PayGate absent ou invalide.");
  return `https://${host}/control/provider-status/`;
}

/** URL API du statut ponctuel ; aucun repli vers un ancien domaine. */
export function buildPayGatePaymentStatusUrl(
  apiDomain: string,
  ipnToken: string,
): string {
  const host = normalizePayGateApiDomain(apiDomain);
  const token = ipnToken.trim();
  if (!host || !token) throw new Error("API PayGate ou ipn_token absent.");
  return `https://${host}/control/payment-status.php?ipn_token=${payGateKeepEncoded(token)}`;
}

export interface BuildPayGateCheckoutUrlInput {
  addressIn: string;
  amountUsd: number;
  customerEmail: string;
  currency?: string;
  checkoutDomain: string;
  provider?: string;
  accentColor?: string;
  logoUrl?: string;
}

/**
 * Construit l'URL de paiement hébergée vers laquelle rediriger le client :
 * - `pay.php` (multi-fournisseurs adapté au pays du client, recommandé) ;
 * - `process-payment.php` si un fournisseur unique est forcé.
 */
export function buildPayGateCheckoutUrl(input: BuildPayGateCheckoutUrlInput): string {
  const addressIn = input.addressIn.trim();
  if (!addressIn) throw new Error("address_in manquant.");
  const email = input.customerEmail.trim();
  if (!email || !email.includes("@")) throw new Error("E-mail client requis pour PayGate.");

  const host = normalizePayGateCheckoutDomain(input.checkoutDomain);
  if (!host) {
    throw new Error(
      "Domaine Checkout PayGate absent ou invalide : utilisez votre domaine ou une adresse workers.dev conforme.",
    );
  }
  const currency = (input.currency ?? "USD").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`Devise ISO invalide : ${currency}`);

  const amount = formatPayGateAmount(input.amountUsd);
  const provider = normalizePayGateProvider(input.provider);

  if (provider) {
    const parts = [
      `address=${payGateKeepEncoded(addressIn)}`,
      `amount=${payGateEncode(amount)}`,
      `provider=${payGateEncode(provider)}`,
      `email=${payGateEncode(email)}`,
      `currency=${payGateEncode(currency)}`,
    ];
    return `https://${host}/process-payment.php?${parts.join("&")}`;
  }

  const parts = [
    `address=${payGateKeepEncoded(addressIn)}`,
    `amount=${payGateEncode(amount)}`,
    `email=${payGateEncode(email)}`,
    `currency=${payGateEncode(currency)}`,
  ];
  // PayGate impose `domain=` sur pay.php et exige qu'il soit sur le même
  // domaine que l'URL ouverte par le client. Le validateur ci-dessus garantit
  // qu'il ne s'agit jamais d'un hôte PayGate partagé ou de l'endpoint API.
  parts.push(`domain=${payGateEncode(host)}`);
  if (input.logoUrl && /^https:\/\/[^\s]+$/i.test(input.logoUrl.trim())) {
    parts.push(`logo=${payGateEncode(input.logoUrl.trim())}`);
  }
  if (input.accentColor && /^#[0-9a-fA-F]{6}$/.test(input.accentColor.trim())) {
    parts.push(`theme=${payGateEncode(input.accentColor.trim())}`);
    parts.push(`button=${payGateEncode(input.accentColor.trim())}`);
  }
  return `https://${host}/pay.php?${parts.join("&")}`;
}

/* ----------- Passerelle First-Party Anti-Antivirus (/pay/card/[ref]) ------ */

/**
 * Jeton HMAC-SHA256 à séparation de domaine (`paygate-checkout-ui:v1:`)
 * autorisant uniquement l'ouverture de la passerelle carte `/pay/card/[ref]`
 * et le déclenchement de la redirection serveur vers le processeur agréé.
 * Ne permet ni de forger un callback webhook, ni de lire un code livré.
 */
export function signPayGateCheckoutToken(orderRef: string, secret: string): string {
  const ref = orderRef.trim().toUpperCase();
  if (!ref) throw new Error("Référence de commande vide.");
  if (!secret || secret.length < 16) throw new Error("Secret PayGate insuffisant.");
  return createHmac("sha256", secret)
    .update(`paygate-checkout-ui:v1:${ref}`)
    .digest("hex")
    .slice(0, 40);
}

export function verifyPayGateCheckoutToken(
  orderRef: string | null | undefined,
  token: string | null | undefined,
  secret: string,
): boolean {
  const ref = (orderRef ?? "").trim().toUpperCase();
  const given = (token ?? "").trim().toLowerCase();
  if (!ref || !given || !secret || secret.length < 16) return false;
  const expected = signPayGateCheckoutToken(ref, secret);
  if (expected.length !== given.length) return false;
  return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(given, "utf8"));
}

/**
 * Construit l'URL de paiement hébergée directement sur VOTRE domaine
 * (`https://votredomaine.com/pay/card/{ref}?k={token}`), garantie à 100 % sans
 * aucun domaine `*.paygate.*` visible côté navigateur ni antivirus client.
 */
export function buildFirstPartyPayGateUrl(input: {
  baseOrigin: string;
  orderRef: string;
  checkoutToken: string;
  locale?: string | null;
}): string {
  const origin = input.baseOrigin.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+$/i.test(origin)) {
    throw new Error(`Origine invalide : ${input.baseOrigin}`);
  }
  const ref = input.orderRef.trim().toUpperCase();
  const params = [`k=${payGateEncode(input.checkoutToken.trim())}`];
  if (input.locale === "en" || input.locale === "ar") {
    params.push(`lang=${input.locale}`);
  }
  return `${origin}/pay/card/${payGateEncode(ref)}?${params.join("&")}`;
}

export interface PayGateProviderOption extends PayGateProviderOptionView {
  id: string;
  name: string;
  minimumUsd: number;
  eligible: boolean;
  methodsLabelEn: string;
  methodsLabelAr: string;
}

// La vue publique minimale (`PayGateProviderOptionView` : id, nom,
// éligibilité, minimum) et `formatPayGateProcessorSummary` vivent dans
// `paygate-config.ts`, importable par le navigateur : la page de paiement
// carte n'a pas besoin du graphe `node:crypto`. Le type ci-dessous l'étend
// avec les libellés de méthodes, uniquement rendus côté serveur.

const PROVIDER_PRIORITY_ORDER = [
  "wert",
  "guardarian",
  "moonpay",
  "topper",
  "banxa",
  "rampnetwork",
  "transak",
  "mercuryo",
  "alchemypay",
  "unlimit",
  "simplex",
  "sardine",
  "stix",
  "revolut",
  "stripe",
  "particle",
];

/**
 * Rails renvoyés par `control/provider-status/` qui ne sont PAS des passerelles
 * carte universelles : doublons de moyens de paiement ("Apple Pay", "Google Pay"
 * déjà inclus dans tous les vrais processeurs carte), connexions de comptes
 * d'exchanges crypto ("Binance Connect", "Coinbase Pay", "Blockchain.com") ou
 * virements domestiques locaux.
 */
const NON_CARD_GATEWAY_PROVIDER_IDS = new Set([
  "applepay",
  "apple_pay",
  "apple-pay",
  "googlepay",
  "google_pay",
  "google-pay",
  "binance",
  "binanceconnect",
  "binance_connect",
  "coinbase",
  "coinbasepay",
  "coinbase_pay",
  "blockchain",
  "blockchaincom",
  "blockchain_com",
  "upi",
  "interac",
  "pix",
  "pse",
  "spei",
  "gcash",
  "maya",
  "grabpay",
]);

const NON_CARD_GATEWAY_NAME_RE =
  /^(?:apple\s*pay|google\s*pay|binance\b|coinbase\b|blockchain\.com\b)/i;

/**
 * Rails strictement réservés aux résidents américains (PayGate les annote `(USA)`
 * dans `provider_name`) : notamment `PayPal (USA)` (PYUSD on-ramp US), `Venmo (USA)`,
 * `Cash App (USA)` et `Robinhood (USA)`. Il n'existe pas d'intégration PayPal
 * mondiale chez PayGate.to : les afficher hors USA provoque un rejet géographique.
 */
const US_ONLY_PROVIDER_IDS = new Set([
  "paypal",
  "pyusd",
  "venmo",
  "cashapp",
  "cash_app",
  "robinhood",
]);

const US_ONLY_PROVIDER_NAME_RE = /\(\s*USA\s*\)/i;

const PROVIDER_METHODS_HINT: Record<string, { en: string; ar: string }> = {
  wert: {
    en: "Visa · Mastercard · Apple Pay · Google Pay",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  guardarian: {
    en: "Visa · Mastercard · Apple Pay · Google Pay · SEPA",
    ar: "Visa · Mastercard · Apple Pay · Google Pay · SEPA",
  },
  moonpay: {
    en: "Visa · Mastercard · Apple Pay · Google Pay · SEPA",
    ar: "Visa · Mastercard · Apple Pay · Google Pay · SEPA",
  },
  rampnetwork: {
    en: "Visa · Mastercard · Apple Pay · Google Pay · Revolut",
    ar: "Visa · Mastercard · Apple Pay · Google Pay · Revolut",
  },
  transak: {
    en: "Visa · Mastercard · Apple Pay · Google Pay · SEPA",
    ar: "Visa · Mastercard · Apple Pay · Google Pay · SEPA",
  },
  mercuryo: {
    en: "Visa · Mastercard · Apple Pay · Google Pay",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  banxa: {
    en: "Visa · Mastercard · Apple Pay · Google Pay",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  topper: {
    en: "Visa · Mastercard · Apple Pay · Google Pay",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  alchemypay: {
    en: "Visa · Mastercard · Apple Pay · Google Pay",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  unlimit: {
    en: "Visa · Mastercard · Apple Pay · Google Pay",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  simplex: {
    en: "Visa · Mastercard · Apple Pay · Google Pay",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  sardine: {
    en: "Visa · Mastercard · Apple Pay · Google Pay",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  stix: {
    en: "Visa · Mastercard · Apple Pay · Google Pay",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  stripe: {
    en: "Visa · Mastercard · Apple Pay · Google Pay (US/EU)",
    ar: "Visa · Mastercard · Apple Pay · Google Pay",
  },
  revolut: {
    en: "Revolut Pay · Visa · Mastercard",
    ar: "Revolut Pay · Visa · Mastercard",
  },
  paypal: {
    en: "PayPal (US accounts only)",
    ar: "PayPal (الحسابات الأمريكية فقط)",
  },
  venmo: {
    en: "Venmo (US only)",
    ar: "Venmo (الولايات المتحدة فقط)",
  },
  cashapp: {
    en: "Cash App (US only)",
    ar: "Cash App (الولايات المتحدة فقط)",
  },
  robinhood: {
    en: "Robinhood Connect (US only)",
    ar: "Robinhood (الولايات المتحدة فقط)",
  },
};

export const FALLBACK_PAYGATE_RAW_PROVIDERS: ReadonlyArray<Record<string, unknown>> = [
  { id: "wert", provider_name: "Wert", status: "active", minimum_currency: "USD", minimum_amount: 5 },
  { id: "guardarian", provider_name: "Guardarian", status: "active", minimum_currency: "USD", minimum_amount: 15 },
  { id: "moonpay", provider_name: "MoonPay", status: "active", minimum_currency: "USD", minimum_amount: 15 },
  { id: "rampnetwork", provider_name: "Ramp Network", status: "active", minimum_currency: "USD", minimum_amount: 10 },
  { id: "transak", provider_name: "Transak", status: "active", minimum_currency: "USD", minimum_amount: 15 },
  { id: "mercuryo", provider_name: "Mercuryo", status: "active", minimum_currency: "USD", minimum_amount: 15 },
  { id: "banxa", provider_name: "Banxa", status: "active", minimum_currency: "USD", minimum_amount: 20 },
  { id: "topper", provider_name: "Topper", status: "active", minimum_currency: "USD", minimum_amount: 10 },
];

export interface NormalizePayGateProvidersOptions {
  /** Code ISO-2 du pays de l'acheteur (ex. "LY", "FR", "US") pour écarter les rails exclusifs USA hors US. */
  buyerCountry?: string | null;
}

/**
 * Normalise, filtre et trie la liste des processeurs carte internationaux actifs
 * renvoyée par `/control/provider-status/` selon le montant USD et le pays.
 */
export function normalizePayGateProviders(
  rawProviders: ReadonlyArray<Record<string, unknown>>,
  billedUsd: number,
  options?: NormalizePayGateProvidersOptions,
): PayGateProviderOption[] {
  const seen = new Set<string>();
  const out: PayGateProviderOption[] = [];
  const isUsBuyer = (options?.buyerCountry ?? "").trim().toUpperCase() === "US";

  for (const row of rawProviders) {
    if (!row || typeof row !== "object") continue;
    const id = normalizePayGateProvider(row.id);
    if (!id || seen.has(id)) continue;
    const status = String(row.status ?? "").trim().toLowerCase();
    if (status !== "active") continue;

    const name = String(row.provider_name ?? id).trim() || id;

    // Écarte les doublons de moyens ("Apple Pay", "Google Pay") et les portefeuilles
    // d'exchanges crypto ("Binance Connect", "Coinbase Pay", "Blockchain.com").
    if (NON_CARD_GATEWAY_PROVIDER_IDS.has(id) || NON_CARD_GATEWAY_NAME_RE.test(name)) {
      continue;
    }

    // Écarte les rails exclusivement américains (`PayPal (USA)`, `Venmo (USA)`,
    // `Cash App (USA)`, `Robinhood (USA)`) pour tout acheteur hors États-Unis.
    if (
      !isUsBuyer &&
      (US_ONLY_PROVIDER_IDS.has(id) || US_ONLY_PROVIDER_NAME_RE.test(name))
    ) {
      continue;
    }

    // On écarte les rails purement locaux non-USD (ex. INR UPI, CAD Interac)
    // lorsque minimum_currency n'est ni USD ni EUR, sauf processeurs globaux connus.
    const currency = String(row.minimum_currency ?? "USD").trim().toUpperCase();
    if (currency && currency !== "USD" && currency !== "EUR" && !PROVIDER_METHODS_HINT[id]) {
      continue;
    }

    const rawMin = Number(row.minimum_amount ?? 15);
    const minUsd =
      Number.isFinite(rawMin) && rawMin > 0
        ? Math.round((currency === "EUR" ? rawMin * 1.1 : rawMin) * 100) / 100
        : 15;
    const hint = PROVIDER_METHODS_HINT[id] ?? {
      en: "Visa · Mastercard · Apple Pay · Google Pay",
      ar: "Visa · Mastercard · Apple Pay · Google Pay",
    };

    seen.add(id);
    out.push({
      id,
      name,
      minimumUsd: minUsd,
      eligible: billedUsd + 1e-6 >= minUsd,
      methodsLabelEn: hint.en,
      methodsLabelAr: hint.ar,
    });
  }

  out.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    const ia = PROVIDER_PRIORITY_ORDER.indexOf(a.id);
    const ib = PROVIDER_PRIORITY_ORDER.indexOf(b.id);
    const ra = ia === -1 ? 999 : ia;
    const rb = ib === -1 ? 999 : ib;
    if (ra !== rb) return ra - rb;
    return a.minimumUsd - b.minimumUsd;
  });

  return out;
}

export type ExtractedProcessorRedirect =
  | { kind: "external_processor"; url: string }
  | { kind: "paygate_hop"; url: string }
  | { kind: "none" };

function classifyCandidateRedirectUrl(
  rawCandidate: string,
  currentUrl?: string,
  apiDomain?: string,
): ExtractedProcessorRedirect {
  const cleaned = rawCandidate
    .trim()
    .replace(/&amp;/gi, "&")
    .replace(/^['"]+|['"]+$/g, "");
  if (!cleaned || /^(javascript|data|vbscript|mailto):/i.test(cleaned)) {
    return { kind: "none" };
  }
  let resolved: URL;
  try {
    resolved = currentUrl ? new URL(cleaned, currentUrl) : new URL(cleaned);
  } catch {
    return { kind: "none" };
  }
  if (resolved.protocol !== "https:") {
    return { kind: "none" };
  }
  // /control/* appartient exclusivement à l'API validée. Une réponse de
  // process-payment.php ne doit jamais faire suivre ce chemin, même si son
  // hôte est un domaine personnel et non un ancien hôte PayGate partagé.
  if (resolved.pathname.startsWith("/control/")) {
    return { kind: "none" };
  }
  const apiHost = apiDomain ? normalizePayGateApiDomain(apiDomain) : "";
  if (apiHost && resolved.hostname === apiHost) {
    return { kind: "none" };
  }
  // Ne jamais suivre un ancien hôte PayGate partagé (ou un endpoint API)
  // depuis une réponse de process-payment.php. Seul un saut vers le même
  // domaine Checkout est acceptable côté serveur.
  if (isPayGateSharedDomain(resolved.hostname)) {
    return { kind: "none" };
  }
  if (currentUrl) {
    try {
      const currentHost = new URL(currentUrl).hostname;
      if (resolved.hostname === currentHost) {
        resolved.username = "";
        resolved.password = "";
        resolved.port = "";
        if (resolved.pathname.endsWith("/pay.php")) {
          resolved.searchParams.set("domain", currentHost);
        } else {
          resolved.searchParams.delete("domain");
        }
        return { kind: "paygate_hop", url: resolved.toString() };
      }
    } catch {
      // currentUrl est déjà validé par l'appelant ; ignorer un repli malformé.
    }
  }
  return { kind: "external_processor", url: resolved.toString() };
}

/**
 * Extrait de la réponse de `process-payment.php` l'URL HTTPS finale du
 * processeur agréé (MoonPay, Wert, Guardarian, Ramp, Stripe…), qu'elle soit
 * fournie par un en-tête HTTP `Location` (3xx) ou par une redirection HTML/JS,
 * tout en garantissant qu'aucun domaine `*.paygate.*` n'est renvoyé au client.
 */
export function extractProcessorRedirectUrl(input: {
  status: number;
  locationHeader?: string | null;
  htmlBody?: string | null;
  currentUrl?: string;
  apiDomain?: string;
}): ExtractedProcessorRedirect {
  if (input.status >= 300 && input.status < 400 && input.locationHeader) {
    return classifyCandidateRedirectUrl(input.locationHeader, input.currentUrl, input.apiDomain);
  }

  const html = input.htmlBody ?? "";
  if (!html) return { kind: "none" };

  // 1. <meta http-equiv="refresh" content="0;url=https://...">
  const metaMatch =
    /<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*?\burl=([^"'>\s]+)[^"']*["']/i.exec(
      html,
    ) ??
    /<meta[^>]+content=["'][^"']*?\burl=([^"'>\s]+)[^"']*["'][^>]+http-equiv=["']?refresh["']?/i.exec(
      html,
    );
  if (metaMatch?.[1]) {
    const res = classifyCandidateRedirectUrl(metaMatch[1], input.currentUrl, input.apiDomain);
    if (res.kind !== "none") return res;
  }

  // 2. Redirections JavaScript courantes : window.location(.href|.replace|.assign)
  const jsPatterns = [
    /(?:window\.)?location\.(?:replace|assign)\(\s*(['"])(https:\/\/[^'"]+)\1\s*\)/i,
    /(?:window\.)?location(?:\.href)?\s*=\s*(['"])(https:\/\/[^'"]+)\1/i,
  ];
  for (const pattern of jsPatterns) {
    const match = pattern.exec(html);
    if (match?.[2]) {
      const res = classifyCandidateRedirectUrl(match[2].replace(/\\\//g, "/"), input.currentUrl, input.apiDomain);
      if (res.kind !== "none") return res;
    }
  }

  // 3. Widget iframe unique d'un processeur externe (ex. widget.wert.io / buy.moonpay.com)
  const iframeMatch = /<iframe[^>]+src=["'](https:\/\/[^"']+)["']/i.exec(html);
  if (iframeMatch?.[1]) {
    const res = classifyCandidateRedirectUrl(iframeMatch[1], input.currentUrl, input.apiDomain);
    if (res.kind === "external_processor") return res;
  }

  return { kind: "none" };
}

/**
 * Génère un script Cloudflare Worker officiel prêt à coller pour connecter un
 * sous-domaine personnalisé (ex. `pay.votredomaine.com`) en White-Label complet.
 */
export function generatePayGateCloudflareWorker(input: {
  customCheckoutDomain: string;
  cloakMode?: PayGateCloakMode;
  upstreamApiDomain?: string;
  /** Origine Checkout amont explicitement choisie, distincte du domaine public. */
  upstreamCheckoutDomain?: string;
  /** Autre domaine public rattaché au même Worker, si l’API y est aussi connectée. */
  publicApiDomain?: string;
  fallbackUrl?: string;
}): string {
  const customDomain = normalizePayGateCheckoutDomain(input.customCheckoutDomain);
  if (!customDomain) {
    throw new Error("Domaine Checkout personnel ou workers.dev requis pour le Worker.");
  }
  const cloakMode =
    input.cloakMode === "custom_domain" || input.cloakMode === "direct"
      ? input.cloakMode
      : "self";
  const upstreamApiHost = normalizePayGateApiDomain(input.upstreamApiDomain);
  if (!upstreamApiHost) {
    throw new Error("Endpoint API PayGate dédié requis pour le Worker.");
  }
  // Un domaine API personnel peut être la destination d'un proxy distinct, mais
  // il ne doit jamais devenir la cible anonyme d'un Worker public : cela peut
  // le renvoyer vers lui-même. L’endpoint dédié est la seule cible sûre pour l’API du Worker.
  if (!isDedicatedPayGateApiDomain(upstreamApiHost)) {
    throw new Error(
      "Le Worker exige l’endpoint API PayGate dédié (api-….paygate.to), pas un ancien domaine partagé ou un domaine public personnel.",
    );
  }

  const requestedCheckoutUpstream = input.upstreamCheckoutDomain?.trim() ?? "";
  if (!requestedCheckoutUpstream) {
    throw new Error(
      "Checkout amont requis : renseignez son domaine personnel, son adresse workers.dev complète ou l’endpoint PayGate dédié choisi comme origine Checkout.",
    );
  }
  const upstreamCheckoutHost =
    normalizePayGateCheckoutDomain(requestedCheckoutUpstream) ||
    (isDedicatedPayGateApiDomain(requestedCheckoutUpstream)
      ? normalizePayGateApiDomain(requestedCheckoutUpstream)
      : "");
  if (!upstreamCheckoutHost) {
    throw new Error(
      "Checkout amont invalide : utilisez un domaine personnel, une adresse workers.dev complète ou l’endpoint PayGate dédié.",
    );
  }

  const requestedPublicApi = input.publicApiDomain?.trim() ?? "";
  const publicApiHost = requestedPublicApi
    ? normalizePayGateApiDomain(requestedPublicApi)
    : "";
  if (requestedPublicApi && !publicApiHost) {
    throw new Error("Domaine API public invalide pour le Worker.");
  }
  const publicHosts = new Set([customDomain]);
  if (publicApiHost) publicHosts.add(publicApiHost);
  for (const [route, target] of [
    ["API", upstreamApiHost],
    ["Checkout", upstreamCheckoutHost],
  ] as const) {
    if (publicHosts.has(target)) {
      throw new Error(
        `Boucle de proxy ${route} refusée : la cible amont ne doit pas être un domaine public du Worker.`,
      );
    }
  }

  // Aucun domaine de production implicite : une page de repli n'est utilisée
  // que si l'administrateur fournit explicitement une origine HTTPS distincte.
  let safeFallback = "";
  const fallbackRaw = input.fallbackUrl?.trim() ?? "";
  if (fallbackRaw) {
    let parsed: URL;
    try {
      parsed = new URL(fallbackRaw);
    } catch {
      throw new Error("URL de repli invalide pour le Worker.");
    }
    const fallbackHost = parsed.hostname.toLowerCase().replace(/[.]+$/, "");
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      isPayGateSharedDomain(fallbackHost) ||
      publicHosts.has(fallbackHost) ||
      upstreamApiHost === fallbackHost ||
      upstreamCheckoutHost === fallbackHost
    ) {
      throw new Error(
        "La page de repli doit être une origine HTTPS NOKHBA distincte, jamais un domaine PayGate ou le Worker lui-même.",
      );
    }
    safeFallback = parsed.origin;
  }

  return [
    "// Cloudflare Worker White-Label PayGate.to — généré depuis /admin/settings",
    "// Domaine personnalisé client : " + customDomain,
    "// Checkout public : " + customDomain,
    "// Mode d'ouverture : " + cloakMode,
    cloakMode === "self"
      ? "// La passerelle publique /pay/card/[ref] reste sur NOKHBA."
      : "// Le Checkout public est ouvert sur le domaine configuré.",
    "export default {",
    "  async fetch(request) {",
    `    const apiTargetHost = ${JSON.stringify(upstreamApiHost)};`,
    `    const checkoutTargetHost = ${JSON.stringify(upstreamCheckoutHost)};`,
    `    const customCheckoutDomain = ${JSON.stringify(customDomain)};`,
    `    const publicApiDomain = ${JSON.stringify(publicApiHost)};`,
    `    const fallbackOrigin = ${JSON.stringify(safeFallback)};`,
    "",
    "    const url = new URL(request.url);",
    "    const proxyHopParam = '__pg_proxy_hop';",
    "    const hadProxyHop = url.searchParams.has(proxyHopParam);",
    "    url.searchParams.delete(proxyHopParam);",
    "    const publicDomain = url.hostname.toLowerCase().replace(/[.]+$/, '');",
    "    const isControlPath = url.pathname === '/control' || url.pathname.startsWith('/control/');",
    "    // /control/* va à l'API ; les routes Checkout vont à leur origine Checkout.",
    "    const targetHost = isControlPath ? apiTargetHost : checkoutTargetHost;",
    "    const publicHosts = [customCheckoutDomain, publicApiDomain].filter(Boolean);",
    "    if (targetHost === publicDomain || publicHosts.includes(targetHost)) {",
    "      return new Response('Boucle de proxy PayGate refusée.', { status: 502 });",
    "    }",
    "    const checkoutPublicDomain = publicApiDomain && publicDomain === publicApiDomain",
    "      ? customCheckoutDomain",
    "      : publicDomain;",
    "    url.protocol = 'https:';",
    "    url.username = '';",
    "    url.password = '';",
    "    url.port = '';",
    "    url.hostname = targetHost;",
    "",
    "    // pay.php doit porter le domaine public réellement ouvert par le client.",
    "    // process-payment.php et /control/* ne reçoivent jamais ce paramètre.",
    "    if (!isControlPath && url.pathname.endsWith('/pay.php')) {",
    "      url.searchParams.set('domain', checkoutPublicDomain);",
    "    } else {",
    "      url.searchParams.delete('domain');",
    "    }",
    "",
    "    const headers = new Headers(request.headers);",
    "    headers.delete('host');",
    "    headers.delete('content-length');",
    "    if (!headers.has('PGTO-IPCountry')) {",
    "      headers.set('PGTO-IPCountry', request.cf?.country || 'XX');",
    "    }",
    "",
    "    const upstreamReq = new Request(url.toString(), {",
    "      method: request.method,",
    "      headers,",
    "      body: request.body ? request.clone().body : null,",
    "      redirect: 'manual',",
    "    });",
    "",
    "    const fallback = () => {",
    "      if (!fallbackOrigin) {",
    "        return new Response('Checkout PayGate indisponible.', { status: 502 });",
    "      }",
    "      const fallbackUrl = new URL(fallbackOrigin);",
    "      const fallbackHost = fallbackUrl.hostname.toLowerCase().replace(/[.]+$/, '');",
    "      if (fallbackHost === publicDomain || publicHosts.includes(fallbackHost)) {",
    "        return new Response('Boucle de repli PayGate refusée.', { status: 502 });",
    "      }",
    "      return Response.redirect(fallbackOrigin, 302);",
    "    };",
    "",
    "    let response;",
    "    try {",
    "      response = await fetch(upstreamReq);",
    "    } catch {",
    "      return fallback();",
    "    }",
    "    if (response.status >= 300 && response.status < 400) {",
    "      const loc = response.headers.get('location');",
    "      if (!loc) return response;",
    "      let redirectUrl;",
    "      try {",
    "        redirectUrl = new URL(loc, request.url);",
    "      } catch {",
    "        return fallback();",
    "      }",
    "      const redirectHost = redirectUrl.hostname.toLowerCase().replace(/[.]+$/, '');",
    "      const isControlRedirect = redirectUrl.pathname === '/control' || redirectUrl.pathname.startsWith('/control/');",
    "      if (isControlRedirect) return fallback();",
    "      const isAbsoluteLocation = /^[a-z][a-z0-9+.-]*:\\/\\//i.test(loc);",
    "      const isNetworkLocation = loc.startsWith('//');",
    "      const isRelativeLocation = !isAbsoluteLocation && !isNetworkLocation;",
    "      const isWorkerRedirect = redirectHost === publicDomain || publicHosts.includes(redirectHost);",
    "      // Une redirection absolue ou réseau vers le Worker est déjà une boucle.",
    "      // Une redirection relative interne est réécrite une fois, puis refusée.",
    "      if (isWorkerRedirect && !isRelativeLocation) return fallback();",
    "      const isPayGateHost = /(^|\\.)paygate\\.(to|sbs|one)$/i.test(redirectHost);",
    "      if (hadProxyHop && (isPayGateHost || isWorkerRedirect)) {",
    "        return fallback();",
    "      }",
    "      if (isPayGateHost || (isRelativeLocation && isWorkerRedirect)) {",
    "        // Ne jamais exposer l'hôte amont PayGate au navigateur et marquer",
    "        // l'unique réécriture interne avant le prochain appel amont.",
    "        redirectUrl.protocol = 'https:';",
    "        redirectUrl.username = '';",
    "        redirectUrl.password = '';",
    "        redirectUrl.port = '';",
    "        redirectUrl.hostname = checkoutPublicDomain;",
    "        if (redirectUrl.pathname.endsWith('/pay.php')) {",
    "          redirectUrl.searchParams.set('domain', checkoutPublicDomain);",
    "        } else {",
    "          redirectUrl.searchParams.delete('domain');",
    "        }",
    "        redirectUrl.searchParams.set(proxyHopParam, '1');",
    "        const redirectHeaders = new Headers(response.headers);",
    "        redirectHeaders.set('location', redirectUrl.toString());",
    "        redirectHeaders.delete('content-length');",
    "        return new Response(null, { status: response.status, headers: redirectHeaders });",
    "      }",
    "      if (redirectUrl.protocol !== 'https:') return fallback();",
    "      return response;",
    "    }",
    "",
    "    if (response.status >= 400) return fallback();",
    "",
    "    const outHeaders = new Headers(response.headers);",
    "    outHeaders.set('Access-Control-Allow-Origin', '*');",
    "    return new Response(response.body, {",
    "      status: response.status,",
    "      statusText: response.statusText,",
    "      headers: outHeaders,",
    "    });",
    "  },",
    "};",
    "",
  ].join("\n");
}

/**
 * Contrôle technique facultatif, en lecture seule et sans session de paiement.
 * Il interroge uniquement l'endpoint public de statut des processeurs via le
 * Checkout ; aucun wallet.php, process-payment.php ou payment-status.php n'est
 * appelé. Une réponse JSON valide et non redirigée constitue la preuve temporaire.
 */
export async function verifyPayGateCheckoutDeployment(input: {
  apiDomain: string;
  checkoutDomain: string;
  fetchImpl: typeof globalThis.fetch;
  now?: () => Date;
}): Promise<PayGateCheckoutVerificationProof> {
  const apiDomain = normalizePayGateApiDomain(input.apiDomain);
  const checkoutDomain = normalizePayGateCheckoutDomain(input.checkoutDomain);
  if (!apiDomain || !checkoutDomain) {
    throw new Error("Renseignez un API Domain et un Checkout Domain valides.");
  }
  const target = parsePayGateCheckoutVerificationUrl(
    `https://${checkoutDomain}${PAYGATE_CHECKOUT_VERIFICATION_ENDPOINT}`,
    checkoutDomain,
  );
  if (!target) {
    throw new Error("Destination de vérification PayGate invalide.");
  }
  const fetcher = input.fetchImpl;
  if (typeof fetcher !== "function") {
    throw new Error("Le transport HTTPS sûr est requis pour la vérification technique.");
  }

  let response: Response;
  try {
    response = await fetcher(target, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "Nokhba-PayGate-Verifier/1.0",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    throw new Error("Le Checkout ne répond pas au contrôle technique en lecture seule.");
  }
  if (!response.ok || response.status >= 300) {
    throw new Error(`Le Checkout a répondu HTTP ${response.status} au contrôle technique.`);
  }
  if (!parsePayGateCheckoutVerificationUrl(response.url, checkoutDomain)) {
    throw new Error("Le contrôle technique a été redirigé vers une destination non autorisée.");
  }

  let payload: { providers?: unknown } | null = null;
  try {
    const raw = await response.text();
    if (raw.length > 1_000_000) throw new Error("réponse trop grande");
    payload = raw ? (JSON.parse(raw) as { providers?: unknown }) : null;
  } catch {
    throw new Error("Le Checkout n’a pas renvoyé une réponse technique lisible.");
  }
  if (!payload || !Array.isArray(payload.providers)) {
    throw new Error("La réponse du Checkout ne confirme pas le service PayGate.");
  }

  const checkedAt = (input.now?.() ?? new Date()).toISOString();
  if (!Number.isFinite(Date.parse(checkedAt))) {
    throw new Error("Horodatage de vérification invalide.");
  }
  return {
    apiDomain,
    checkoutDomain,
    endpoint: PAYGATE_CHECKOUT_VERIFICATION_ENDPOINT,
    checkedAt,
  };
}

/* ---------------- Jeton HMAC d'ordre & Signature RSA Callback ------------- */

/** Jeton HMAC-SHA256 liant de façon infalsifiable une URL de callback à une commande. */
export function signPayGateOrderToken(orderRef: string, secret: string): string {
  const ref = orderRef.trim().toUpperCase();
  if (!ref) throw new Error("Référence de commande vide.");
  if (!secret || secret.length < 16) throw new Error("Secret callback PayGate insuffisant.");
  return createHmac("sha256", secret).update(`paygate-order:${ref}`).digest("hex");
}

export function verifyPayGateOrderToken(
  orderRef: string | null | undefined,
  token: string | null | undefined,
  secret: string,
): boolean {
  const ref = (orderRef ?? "").trim().toUpperCase();
  const given = (token ?? "").trim().toLowerCase();
  if (!ref || !given || !secret || secret.length < 16) return false;
  const expected = signPayGateOrderToken(ref, secret);
  if (expected.length !== given.length) return false;
  return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(given, "utf8"));
}

/** Construit l'URL de callback enregistrée auprès de `wallet.php`. */
export function buildPayGateCallbackUrl(
  baseOrigin: string,
  orderRef: string,
  secret: string,
): string {
  const origin = baseOrigin.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+$/i.test(origin)) {
    throw new Error(`Origine de callback invalide : ${baseOrigin}`);
  }
  const ref = orderRef.trim().toUpperCase();
  const token = signPayGateOrderToken(ref, secret);
  return `${origin}/api/payments/paygate/callback?order=${payGateEncode(ref)}&token=${payGateEncode(token)}`;
}

export function callbackBaseUrl(url: string): string | null {
  const value = String(url ?? "").trim();
  const cut = value.search(/[?#]/);
  const base = cut === -1 ? value : value.slice(0, cut);
  return /^https?:\/\/[^/\s]+/i.test(base) ? base : null;
}

export function extractRawQuery(requestUrl: string): string {
  let url = String(requestUrl ?? "");
  const hash = url.indexOf("#");
  if (hash !== -1) url = url.slice(0, hash);
  const mark = url.indexOf("?");
  return mark === -1 ? "" : url.slice(mark + 1);
}

const keyCache = new Map<string, KeyObject>();

function resolvePublicKey(keyId: string, customKeys?: Record<string, string>): KeyObject | null {
  const map: Record<string, string> = {
    v1: PAYGATE_CALLBACK_PUBLIC_KEY_V1,
    ...(customKeys ?? {}),
  };
  const pem = map[keyId];
  if (!pem) return null;
  const cacheKey = `${keyId}:${pem.slice(0, 64)}`;
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;
  try {
    const obj = createPublicKey(pem);
    keyCache.set(cacheKey, obj);
    return obj;
  } catch {
    return null;
  }
}

export type PayGateSignatureFailure =
  | "signature_absent"
  | "unknown_key_id"
  | "signature_not_base64"
  | "no_registered_callback"
  | "signature_mismatch";

export interface PayGateSignatureVerification {
  valid: boolean;
  reason: PayGateSignatureFailure | "";
  keyId: string;
}

/**
 * Vérifie la signature RSA-SHA256 de PayGate.to sur `${callbackBase}?${rawQuery}`.
 * Identique au `CallbackVerifier` du SDK officiel `paygate-to`.
 */
export function verifyPayGateCallbackSignature(params: {
  registeredCallbackUrl: string;
  rawQuery: string | null | undefined;
  signature: string | null | undefined;
  keyId?: string | null;
  customKeys?: Record<string, string>;
}): PayGateSignatureVerification {
  const sig = String(params.signature ?? "").trim();
  if (!sig) return { valid: false, reason: "signature_absent", keyId: "" };

  const keyId = String(params.keyId ?? "").trim() || "v1";
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(keyId)) {
    return { valid: false, reason: "unknown_key_id", keyId };
  }

  const key = resolvePublicKey(keyId, params.customKeys);
  if (!key) return { valid: false, reason: "unknown_key_id", keyId };

  const compact = sig.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.replace(/=+$/, "").length % 4 === 1) {
    return { valid: false, reason: "signature_not_base64", keyId };
  }

  const base = callbackBaseUrl(params.registeredCallbackUrl);
  if (!base) return { valid: false, reason: "no_registered_callback", keyId };

  const query = String(params.rawQuery ?? "").replace(/^\?/, "");
  const signedMessage = query === "" ? base : `${base}?${query}`;

  let ok = false;
  try {
    ok = rsaVerify(
      "sha256",
      Buffer.from(signedMessage, "utf8"),
      key,
      Buffer.from(compact, "base64"),
    );
  } catch {
    ok = false;
  }

  return ok
    ? { valid: true, reason: "", keyId }
    : { valid: false, reason: "signature_mismatch", keyId };
}

/* --------------------- Décodage des paramètres Callback ------------------- */

function safeDecode(part: string): string {
  const text = part.replace(/\+/g, " ");
  try {
    return decodeURIComponent(text);
  } catch {
    return text.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    });
  }
}

export interface ParsedPayGateCallback {
  order: string;
  token: string;
  valueCoin: string;
  coin: string;
  txidIn: string;
  txidOut: string;
  addressIn: string;
  valueForwardedCoin: string;
  addressOutRaw: string;
  pending: boolean;
  all: Record<string, string>;
}

/**
 * Décode la query brute du callback : lorsqu'un paramètre apparaît plusieurs
 * fois, la DERNIÈRE valeur (celle ajoutée par PayGate.to) l'emporte toujours.
 */
export function parsePayGateCallbackQuery(rawQuery: string): ParsedPayGateCallback {
  const params: Record<string, string> = Object.create(null);
  for (const pair of String(rawQuery ?? "").replace(/^\?/, "").split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const name = safeDecode(eq === -1 ? pair : pair.slice(0, eq));
    params[name] = eq === -1 ? "" : safeDecode(pair.slice(eq + 1));
  }
  const get = (k: string) =>
    Object.prototype.hasOwnProperty.call(params, k) ? params[k] : "";
  const pendingRaw = get("pending").trim().toLowerCase();
  const pending =
    pendingRaw !== "" && pendingRaw !== "0" && pendingRaw !== "false";

  return {
    order: get("order").trim().toUpperCase(),
    token: get("token").trim(),
    valueCoin: get("value_coin").trim(),
    coin: get("coin").trim().toLowerCase(),
    txidIn: get("txid_in").trim(),
    txidOut: get("txid_out").trim(),
    addressIn: get("address_in").trim(),
    valueForwardedCoin: get("value_forwarded_coin").trim(),
    addressOutRaw: get("address_out").trim(),
    pending,
    all: { ...params },
  };
}

function plainDecimal(text: string): string | null {
  const match = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(String(text).trim());
  if (!match) return null;
  let int = match[1];
  let frac = match[2] ?? "";
  const exp = match[3] ? parseInt(match[3], 10) : 0;
  if (exp > 0) {
    frac = frac.padEnd(exp, "0");
    int += frac.slice(0, exp);
    frac = frac.slice(exp);
  } else if (exp < 0) {
    int = int.padStart(-exp + 1, "0");
    frac = int.slice(exp) + frac;
    int = int.slice(0, exp);
  }
  const i = int.replace(/^0+/, "") || "0";
  const f = frac.replace(/0+$/, "");
  return f ? `${i}.${f}` : i;
}

function multiplyDecimal(a: string, b: string): string | null {
  const x = plainDecimal(a);
  const y = plainDecimal(b);
  if (!x || !y) return null;
  const [xi, xf = ""] = x.split(".");
  const [yi, yf = ""] = y.split(".");
  const decimals = xf.length + yf.length;
  const digits = (BigInt(xi + xf) * BigInt(yi + yf)).toString().padStart(decimals + 1, "0");
  const int = digits.slice(0, digits.length - decimals).replace(/^0+/, "") || "0";
  const frac = (decimals > 0 ? digits.slice(-decimals) : "").replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int;
}

/**
 * Extrait la part et le montant exact reversés au portefeuille `wallet` dans
 * `address_out` (calcul décimal exact sans virgule flottante).
 */
export function payoutForWallet(
  addressOutRaw: string,
  valueForwardedCoin: string,
  wallet: string,
): { share: number; amountCoin: string } | null {
  if (!addressOutRaw || !wallet.trim()) return null;
  let decoded: unknown;
  try {
    decoded = JSON.parse(
      addressOutRaw.replace(
        /([:\[,]\s*)(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}\]])/g,
        '$1"$2"',
      ),
    );
  } catch {
    return null;
  }
  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) return null;

  const wanted = wallet.trim().toLowerCase();
  for (const [payee, rawShare] of Object.entries(decoded as Record<string, unknown>)) {
    if (payee.trim().toLowerCase() !== wanted) continue;
    const shareStr = typeof rawShare === "string" ? plainDecimal(rawShare) : null;
    if (!shareStr) return null;
    const share = Number(shareStr);
    if (!Number.isFinite(share) || share <= 0) return null;
    const forwarded = plainDecimal(valueForwardedCoin || "0") ?? "0";
    const amountCoin = multiplyDecimal(forwarded, shareStr) ?? "0";
    return { share, amountCoin };
  }
  return null;
}

/** Vrai si le jeton reçu est un stablecoin indexé 1:1 sur l'USD (USDC / USDT). */
export function isUsdStablecoinTicker(coin: string): boolean {
  const normalized = coin.trim().toLowerCase();
  return /(?:^|[_/])(usdc|usdt)(?:\.e)?$/.test(normalized);
}

export interface ValidatePayGateSettlementInput {
  callback: ParsedPayGateCallback;
  expectedPolygonAddressIn: string;
  expectedMerchantWallet: string;
  minAcceptableUsd: number;
}

export type PayGateSettlementDecision =
  | {
      status: "pending";
      reason: string;
    }
  | {
      status: "paid";
      receivedUsd: number;
      merchantPayoutCoin: string;
    }
  | {
      status: "underpaid";
      reason: string;
      receivedUsd: number;
    }
  | {
      status: "rejected";
      reason: string;
      receivedUsd: number;
    };

/**
 * Valide l'ensemble des invariants métier d'un callback PayGate déjà signé :
 *  1. `pending` → attente (ne rien livrer) ;
 *  2. `txid_in` présent ;
 *  3. `address_in` correspond exactement à l'adresse Polygon créée pour CETTE commande ;
 *  4. si `address_out` est fourni, notre wallet marchand reçoit bien >= 90 % du montant transféré ;
 *  5. la pièce reçue est un stablecoin USD (USDC/USDT) et `value_coin >= minAcceptableUsd`.
 */
export function validatePayGateSettlement(
  input: ValidatePayGateSettlementInput,
): PayGateSettlementDecision {
  const { callback } = input;
  if (callback.pending) {
    return { status: "pending", reason: "Transaction signalée comme non confirmée (pending)." };
  }
  if (!callback.txidIn) {
    return { status: "rejected", reason: "txid_in manquant dans le callback.", receivedUsd: 0 };
  }

  const expectedDeposit = input.expectedPolygonAddressIn.trim().toLowerCase();
  if (
    expectedDeposit &&
    callback.addressIn.trim().toLowerCase() !== expectedDeposit
  ) {
    return {
      status: "rejected",
      reason: `address_in inattendue (${callback.addressIn} ≠ ${input.expectedPolygonAddressIn}).`,
      receivedUsd: 0,
    };
  }

  if (!isUsdStablecoinTicker(callback.coin)) {
    return {
      status: "underpaid",
      reason: `Pièce reçue non-stablecoin (${callback.coin || "inconnue"}) — vérification manuelle requise.`,
      receivedUsd: 0,
    };
  }

  const valueCoinNum = Number(plainDecimal(callback.valueCoin) ?? "NaN");
  if (!Number.isFinite(valueCoinNum) || valueCoinNum <= 0) {
    return {
      status: "rejected",
      reason: `Montant value_coin invalide (${callback.valueCoin}).`,
      receivedUsd: 0,
    };
  }

  let merchantPayoutCoin = callback.valueForwardedCoin || callback.valueCoin;
  if (callback.addressOutRaw && input.expectedMerchantWallet.trim()) {
    const payout = payoutForWallet(
      callback.addressOutRaw,
      callback.valueForwardedCoin || callback.valueCoin,
      input.expectedMerchantWallet,
    );
    if (!payout || payout.share < 0.9) {
      return {
        status: "rejected",
        reason: "Le portefeuille marchand configuré ne figure pas à >= 90 % dans address_out.",
        receivedUsd: valueCoinNum,
      };
    }
    merchantPayoutCoin = payout.amountCoin;
  }

  // Tolérance d'arrondi de 0,01 $ sur le seuil minimal calculé.
  if (valueCoinNum + 0.01 < input.minAcceptableUsd) {
    return {
      status: "underpaid",
      reason: `Montant reçu (${valueCoinNum.toFixed(2)} ${callback.coin}) inférieur au seuil attendu (${input.minAcceptableUsd.toFixed(2)} USD).`,
      receivedUsd: valueCoinNum,
    };
  }

  return {
    status: "paid",
    receivedUsd: Math.round(valueCoinNum * 100) / 100,
    merchantPayoutCoin,
  };
}
