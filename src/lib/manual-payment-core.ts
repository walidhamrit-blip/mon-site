// Noyau PUR des moyens de paiement manuels sans passerelle :
// Skrill, Neteller, Airtm, D17, Volet (AdvCash), WebMoney, Kashy (TND),
// IZI Zitouna (TND), Binance Pay, OKX Pay, Bybit Pay, RedotPay et USDT direct
// (BEP20, TRC20, TON, Polygon, Solana).
//
// Principe identique aux cartes de recharge téléphonique : le client envoie
// l'argent LUI-MÊME sur le compte de l'agence, puis déclare sa preuve
// (titulaire + compte expéditeur + identifiant de transaction). Aucun
// déblocage n'est automatique : un administrateur vérifie la réception et
// libère la commande. Aucune API, aucune clé, aucune dépendance serveur ici.
//
// Toutes les fonctions de ce module sont pures : elles sont utilisées par le
// navigateur (affichage du devis), par le serveur (recalcul autoritaire avant
// enregistrement) et par les tests.

export const MANUAL_PAYMENT_METHODS = [
  "skrill",
  "neteller",
  "airtm",
  "d17",
  "advcash",
  "webmoney",
  "kashy",
  "izi_zitouna",
  "binance_pay",
  "okx_pay",
  "bybit_pay",
  "redotpay",
  "usdt_bep20",
  "usdt_trc20",
  "usdt_ton",
  "usdt_polygon",
  "usdt_sol",
] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

const FIAT_MANUAL_PAYMENT_CURRENCIES = ["USD", "LYD", "EUR", "TND"] as const;
/** Devises dans lesquelles le client peut régler, selon le réglage admin. */
export const MANUAL_PAYMENT_CURRENCIES = [...FIAT_MANUAL_PAYMENT_CURRENCIES, "WMZ", "USDT"] as const;
export type ManualPaymentCurrency = (typeof MANUAL_PAYMENT_CURRENCIES)[number];

/** Devises indexées 1:1 sur le dollar (aucun taux de conversion à saisir). */
export function isDollarPeggedManualCurrency(currency: ManualPaymentCurrency): boolean {
  return currency === "USD" || currency === "USDT";
}

/** Devises réellement autorisées pour chaque moyen (configuration manuelle). */
export const MANUAL_PAYMENT_METHOD_CURRENCIES: Record<
  ManualPaymentMethod,
  readonly ManualPaymentCurrency[]
> = {
  skrill: FIAT_MANUAL_PAYMENT_CURRENCIES,
  neteller: FIAT_MANUAL_PAYMENT_CURRENCIES,
  airtm: FIAT_MANUAL_PAYMENT_CURRENCIES,
  d17: FIAT_MANUAL_PAYMENT_CURRENCIES,
  advcash: ["USD"],
  // WebMoney use “WMZ”, which tracks the US dollar in practice but is not
  // the same currency. The rate is therefore always required.
  webmoney: ["WMZ", "LYD", "EUR", "TND"],
  kashy: ["TND"],
  // IZI (Zitouna Paiement) est un compte de paiement tunisien libellé en TND :
  // transfert entre membres via le numéro de téléphone, ou virement bancaire
  // via le RIB du compte. La devise est donc verrouillée sur le TND.
  izi_zitouna: ["TND"],
  binance_pay: ["USDT", "USD"],
  okx_pay: ["USDT", "USD"],
  bybit_pay: ["USDT", "USD"],
  redotpay: ["USDT", "USD"],
  usdt_bep20: ["USDT"],
  usdt_trc20: ["USDT"],
  usdt_ton: ["USDT"],
  usdt_polygon: ["USDT"],
  usdt_sol: ["USDT"],
};

export const MANUAL_PAYMENT_METHOD_DEFAULT_CURRENCY: Record<ManualPaymentMethod, ManualPaymentCurrency> = {
  skrill: "USD",
  neteller: "USD",
  airtm: "USD",
  d17: "USD",
  advcash: "USD",
  webmoney: "WMZ",
  kashy: "TND",
  izi_zitouna: "TND",
  binance_pay: "USDT",
  okx_pay: "USDT",
  bybit_pay: "USDT",
  redotpay: "USDT",
  usdt_bep20: "USDT",
  usdt_trc20: "USDT",
  usdt_ton: "USDT",
  usdt_polygon: "USDT",
  usdt_sol: "USDT",
};

export const MANUAL_PAYMENT_REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export type ManualPaymentReviewStatus = (typeof MANUAL_PAYMENT_REVIEW_STATUSES)[number];

/** Moyens crypto (Pay ID / UID et wallets USDT directs) pouvant afficher un QR code. */
export const CRYPTO_MANUAL_PAYMENT_METHODS = [
  "binance_pay",
  "okx_pay",
  "bybit_pay",
  "redotpay",
  "usdt_bep20",
  "usdt_trc20",
  "usdt_ton",
  "usdt_polygon",
  "usdt_sol",
] as const;

export function isCryptoManualPaymentMethod(method: ManualPaymentMethod): boolean {
  return (CRYPTO_MANUAL_PAYMENT_METHODS as readonly string[]).includes(method);
}

export function isDirectCryptoWalletMethod(method: ManualPaymentMethod): boolean {
  return method.startsWith("usdt_");
}

/** Longueurs maximales partagées entre le formulaire et la validation serveur. */
export const MANUAL_PAYMENT_LIMITS = {
  senderName: 120,
  senderAccount: 120,
  transactionRef: 120,
  note: 300,
  account: 160,
  beneficiary: 120,
  qrImage: 1000,
  /** RIB bancaire (virement entrant) : 20 chiffres tunisiens ou IBAN court. */
  bankRib: 40,
} as const;

/**
 * Plafond de RISQUE des paiements manuels sur la boutique de codes digitales
 * (FazerCards) : au-delà de 25 $ par commande, le virement déclaré n'est pas
 * proposé (crypto / carte bancaire restent ouverts).
 *
 * Motif (arnaque du 22 novembre) : des « preuves » déclarées sans vérification
 * possible ont déclenché des livraisons automatiques sur des montants élevés.
 * Le contrôle humain d'un virement Skrill / Airtm / USDT déclaré ne suit pas
 * au-delà de ce seuil. Ce plafond ne touche PAS `calculateManualPaymentQuote`
 * : les autres tunnels (sites web, abonnements) gardent leurs propres règles.
 */
export const MANUAL_PAYMENT_DIGITAL_MAX_ORDER_USD = 25;

export const MANUAL_PAYMENT_METHOD_LABELS: Record<ManualPaymentMethod, string> = {
  skrill: "Skrill",
  neteller: "Neteller",
  airtm: "Airtm",
  d17: "D17 — Poste Tunisienne",
  advcash: "Volet (AdvCash)",
  webmoney: "WebMoney (WMZ)",
  kashy: "Kashy (TND)",
  izi_zitouna: "IZI Zitouna (TND)",
  binance_pay: "Binance Pay (ID)",
  okx_pay: "OKX Pay (UID)",
  bybit_pay: "Bybit Pay (UID)",
  redotpay: "RedotPay (ID)",
  usdt_bep20: "USDT Direct · BEP20",
  usdt_trc20: "USDT Direct · TRC20",
  usdt_ton: "USDT Direct · TON",
  usdt_polygon: "USDT Direct · Polygon",
  usdt_sol: "USDT Direct · Solana",
};

/**
 * Texte d'aide : ce que le client doit saisir comme « compte à créditer ».
 * Le libellé change parce que la cible n'est pas la même partout (e-mail,
 * portefeuille, numéro de téléphone).
 */
export const MANUAL_PAYMENT_METHOD_KIND: Record<
  ManualPaymentMethod,
  "email" | "wallet" | "phone" | "id"
> = {
  skrill: "email",
  neteller: "email",
  airtm: "wallet",
  d17: "phone",
  advcash: "id",
  webmoney: "id",
  kashy: "phone",
  // IZI : l'identifiant du compte est le numéro de téléphone du membre
  // (transfert peer-to-peer) ; le RIB sert aux virements bancaires.
  izi_zitouna: "phone",
  binance_pay: "id",
  okx_pay: "id",
  bybit_pay: "id",
  redotpay: "id",
  usdt_bep20: "wallet",
  usdt_trc20: "wallet",
  usdt_ton: "wallet",
  usdt_polygon: "wallet",
  usdt_sol: "wallet",
};

export const MANUAL_PAYMENT_CURRENCY_LABELS: Record<ManualPaymentCurrency, string> = {
  USD: "USD $",
  LYD: "LYD د.ل",
  EUR: "EUR €",
  TND: "TND د.ت",
  WMZ: "WMZ — WebMoney",
  USDT: "USDT ₮",
};

export interface ManualPaymentMethodSettings {
  /** Activer cette méthode dans les tunnels de paiement. */
  enabled: boolean;
  /** Compte ou identifiant à créditer, affiché au client (e-mail, wallet, n° D17, WebMoney, Kashy…). */
  account: string;
  /** Bénéficiaire affiché au client (nom du compte). */
  beneficiary: string;
  /** Devise que le client doit envoyer. */
  currency: ManualPaymentCurrency;
  /** 1 USD = X devise. Ignoré quand la devise est USD ; null = non configuré. */
  rate: number | null;
  /** Majoration appliquée au montant envoyé (frais, perte de change). */
  feePercent: number;
  /** Consigne libre affichée au client avant son transfert. */
  instructions: string;
  /** Image QR code personnalisée (chemin `/api/media/...` ou URL HTTPS), facultative. */
  qrImage?: string;
  /**
   * RIB bancaire alternatif (virement entrant), facultatif. Utilisé par les
   * comptes de paiement qui acceptent aussi un virement depuis une banque
   * (ex. IZI Zitouna : transfert entre membres par numéro de téléphone OU
   * virement bancaire sur le RIB du compte de paiement).
   */
  bankRib?: string;
}

export type ManualPaymentsConfig = Record<ManualPaymentMethod, ManualPaymentMethodSettings>;

export const DEFAULT_MANUAL_PAYMENT_SETTINGS: ManualPaymentMethodSettings = {
  enabled: false,
  account: "",
  beneficiary: "",
  currency: "USD",
  rate: null,
  feePercent: 0,
  instructions: "",
  qrImage: "",
  bankRib: "",
};

/**
 * Normalise le RIB bancaire facultatif : majuscules, uniquement chiffres,
 * lettres (format IBAN) et espaces, espaces multiples réduits. Une valeur
 * invalide est nettoyée au lieu de fermer la méthode : le RIB ne sert qu'à
 * l'affichage, le compte principal reste la destination de référence.
 */
export function normalizeManualPaymentBankRib(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .toUpperCase()
    .replace(/[^0-9A-Z ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MANUAL_PAYMENT_LIMITS.bankRib);
}

export function defaultManualPaymentsConfig(): ManualPaymentsConfig {
  return Object.fromEntries(
    MANUAL_PAYMENT_METHODS.map((method) => [
      method,
      {
        ...DEFAULT_MANUAL_PAYMENT_SETTINGS,
        currency: MANUAL_PAYMENT_METHOD_DEFAULT_CURRENCY[method],
      },
    ]),
  ) as ManualPaymentsConfig;
}

/**
 * Normalise le bloc `manualPayments` d'une configuration enregistrée.
 *
 * Deux garde-fous volontaires :
 *  - une valeur absente ou corrompue NE PEUT PAS ouvrir une méthode (tout
 *    retombe à « désactivé ») ;
 *  - une méthode sans compte à créditer reste fermée, même cochée : sans
 *    destination, le client n'a aucun moyen de payer et se retrouverait
 *    bloqué après avoir choisi l'option.
 */
export function normalizeManualPaymentsConfig(input: unknown): ManualPaymentsConfig {
  const source =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const result = {} as ManualPaymentsConfig;
  for (const method of MANUAL_PAYMENT_METHODS) {
    const raw =
      source[method] && typeof source[method] === "object" && !Array.isArray(source[method])
        ? (source[method] as Record<string, unknown>)
        : {};
    const account = String(raw.account ?? "").trim().slice(0, MANUAL_PAYMENT_LIMITS.account);
    const beneficiary = String(raw.beneficiary ?? "")
      .trim()
      .slice(0, MANUAL_PAYMENT_LIMITS.beneficiary);
    const instructions = String(raw.instructions ?? "")
      .replace(/[\r\n]+/g, " ")
      .trim()
      .slice(0, MANUAL_PAYMENT_LIMITS.note);
    const allowedCurrencies = MANUAL_PAYMENT_METHOD_CURRENCIES[method];
    const defaultCurrency = MANUAL_PAYMENT_METHOD_DEFAULT_CURRENCY[method];
    const normalizedCurrency = normalizeManualPaymentCurrency(raw.currency, defaultCurrency);
    const currency = allowedCurrencies.includes(normalizedCurrency)
      ? normalizedCurrency
      : defaultCurrency;
    const rate = normalizeManualPaymentRate(raw.rate);
    const qrImage = normalizeManualPaymentQrImage(raw.qrImage);
    const bankRib = normalizeManualPaymentBankRib(raw.bankRib);
    result[method] = {
      // Une seule notion d'ouverture : cochée, compte présent, et taux
      // disponible hors USD/USDT. Aucun appelant ne peut ainsi proposer un
      // moyen dont le montant ne serait pas calculable.
      enabled:
        raw.enabled === true &&
        account.length > 0 &&
        (isDollarPeggedManualCurrency(currency) || rate != null),
      account,
      beneficiary,
      currency,
      rate,
      feePercent: normalizeManualPaymentFee(raw.feePercent),
      instructions,
      qrImage,
      bankRib,
    };
  }
  return result;
}

export function normalizeManualPaymentQrImage(value: unknown): string {
  const raw = String(value ?? "").trim().slice(0, MANUAL_PAYMENT_LIMITS.qrImage);
  if (!raw) return "";
  if (raw.startsWith("/")) {
    return !raw.startsWith("//") && !/[\\\u0000-\u001f]/.test(raw) ? raw : "";
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? raw : "";
  } catch {
    return "";
  }
}

/** Méthodes réellement proposables au client, dans l'ordre du catalogue. */
export function availableManualPaymentMethods(
  config: unknown,
): ManualPaymentMethod[] {
  const normalized = normalizeManualPaymentsConfig(config);
  return MANUAL_PAYMENT_METHODS.filter(
    (method) => normalized[method].enabled && manualPaymentMethodReady(normalized[method]),
  );
}

/* ------------------------------ Normalisation ----------------------------- */

export function isManualPaymentMethod(value: unknown): value is ManualPaymentMethod {
  return (MANUAL_PAYMENT_METHODS as readonly string[]).includes(String(value));
}

export function normalizeManualPaymentMethod(value: unknown): ManualPaymentMethod | null {
  const raw = String(value ?? "").trim().toLowerCase();
  return isManualPaymentMethod(raw) ? raw : null;
}

export function normalizeManualPaymentCurrency(
  value: unknown,
  fallback: ManualPaymentCurrency = "USD",
): ManualPaymentCurrency {
  const raw = String(value ?? "").trim().toUpperCase();
  return (MANUAL_PAYMENT_CURRENCIES as readonly string[]).includes(raw)
    ? (raw as ManualPaymentCurrency)
    : fallback;
}

export function normalizeManualPaymentReviewStatus(value: unknown): ManualPaymentReviewStatus {
  return (MANUAL_PAYMENT_REVIEW_STATUSES as readonly string[]).includes(String(value))
    ? (value as ManualPaymentReviewStatus)
    : "pending";
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Taux accepté : strictement positif et plausible. */
export function normalizeManualPaymentRate(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 100_000) return null;
  return round(rate, 6);
}

/** Majoration bornée : 0 % à 100 %. Une valeur corrompue retombe à 0. */
export function normalizeManualPaymentFee(value: unknown): number {
  const fee = Number(value);
  if (!Number.isFinite(fee) || fee < 0) return 0;
  return round(Math.min(fee, 100), 2);
}

/**
 * Interrupteur opérationnel : SEULES les valeurs explicitement `true`
 * ouvrent une méthode. Absent, corrompu ou partiel → aucune méthode active
 * (contrairement aux cartes téléphoniques, ces moyens sont nouveaux : on ne
 * suppose jamais qu'ils sont configurés).
 */
export function normalizeManualPaymentsEnabled(
  value: unknown,
): Record<ManualPaymentMethod, boolean> {
  const source =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const result = {} as Record<ManualPaymentMethod, boolean>;
  for (const method of MANUAL_PAYMENT_METHODS) {
    result[method] = source[method] === true;
  }
  return result;
}

/* --------------------------------- Devis ---------------------------------- */

export interface ManualPaymentQuote {
  method: ManualPaymentMethod;
  /** Total dû de la commande, en USD (toujours recalculé côté serveur). */
  amountUsd: number;
  /** Devise réellement envoyée par le client. */
  payCurrency: ManualPaymentCurrency;
  /** Taux appliqué (1 USD = X devise) ; 1 pour USD. */
  payRate: number;
  /** Majoration appliquée, en pourcentage. */
  feePercent: number;
  /** Montant exact à envoyer, dans `payCurrency`. */
  payAmount: number;
}

/**
 * Une méthode est proposée au client seulement si elle est ACTIVÉE par
 * l'interrupteur, qu'un compte à créditer est renseigné et que le taux est
 * présent quand la devise n'est pas l'USD. Un réglage incomplet ferme la
 * méthode au lieu d'inventer un montant.
 */
export function manualPaymentMethodReady(
  settings: Partial<ManualPaymentMethodSettings> | null | undefined,
): boolean {
  if (!settings) return false;
  const account = String(settings.account ?? "").trim();
  if (!account) return false;
  const currency = normalizeManualPaymentCurrency(settings.currency);
  if (isDollarPeggedManualCurrency(currency)) return true;
  return normalizeManualPaymentRate(settings.rate) != null;
}

/** Devise finale et taux utilisés pour un réglage donné. */
export function manualPaymentCurrencyAndRate(
  settings: Partial<ManualPaymentMethodSettings> | null | undefined,
): { currency: ManualPaymentCurrency; rate: number } | null {
  const currency = normalizeManualPaymentCurrency(settings?.currency);
  if (isDollarPeggedManualCurrency(currency)) return { currency, rate: 1 };
  const rate = normalizeManualPaymentRate(settings?.rate);
  return rate == null ? null : { currency, rate };
}

/**
 * Montant à envoyer = total USD × taux de la devise × (1 + majoration).
 * `null` si le montant ou le réglage ne permet pas un calcul sûr.
 */
export function calculateManualPaymentQuote(
  amountUsdInput: unknown,
  method: ManualPaymentMethod,
  settings: Partial<ManualPaymentMethodSettings> | null | undefined,
): ManualPaymentQuote | null {
  // Un moyen explicitement fermé n'a aucun devis : on ne calcule jamais un
  // montant à envoyer sur un compte que le client ne peut pas payer.
  if (settings && settings.enabled === false) return null;
  const amount = Number(amountUsdInput);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return null;
  const currencyAndRate = manualPaymentCurrencyAndRate(settings);
  if (!currencyAndRate) return null;
  const feePercent = normalizeManualPaymentFee(settings?.feePercent);
  const amountUsd = round(amount, 2);
  const payAmount = round(
    amountUsd * currencyAndRate.rate * (1 + feePercent / 100),
    2,
  );
  if (!Number.isFinite(payAmount) || payAmount <= 0) return null;
  return {
    method,
    amountUsd,
    payCurrency: currencyAndRate.currency,
    payRate: currencyAndRate.rate,
    feePercent,
    payAmount,
  };
}

/**
 * Vérifie que le client a accepté EXACTEMENT le devis que le serveur vient de
 * recalculer. Le montant envoyé par le navigateur sert uniquement de garde-fou
 * anti-dérive : le devis enregistré est toujours celui du serveur.
 */
export function manualPaymentQuoteMatches(
  candidate: unknown,
  expected: ManualPaymentQuote,
): boolean {
  if (!candidate || typeof candidate !== "object") return false;
  const value = candidate as Record<string, unknown>;
  const sameMoney = (input: unknown, target: number, decimals: number) => {
    const parsed = Number(input);
    return Number.isFinite(parsed) && parsed.toFixed(decimals) === target.toFixed(decimals);
  };
  return (
    normalizeManualPaymentMethod(value.method) === expected.method &&
    sameMoney(value.amountUsd, expected.amountUsd, 2) &&
    sameMoney(value.payAmount, expected.payAmount, 2) &&
    sameMoney(value.payRate, expected.payRate, 6) &&
    normalizeManualPaymentCurrency(value.payCurrency) === expected.payCurrency &&
    sameMoney(value.feePercent, expected.feePercent, 2)
  );
}

/** Montant affichable, sans dépendre d'Intl côté serveur. */
export function formatManualPaymentAmount(amount: number, currency: ManualPaymentCurrency): string {
  const value = Number.isFinite(amount) ? amount.toFixed(2) : "0.00";
  return `${value} ${currency}`;
}

/* -------------------------------- Validation ------------------------------- */

/* ------------------------- Anti-rejeu (empreinte) ------------------------- */

/**
 * Référence canonique : majuscules, sans espaces ni tirets — la MÊME
 * normalisation que le backfill SQL de `ensureSchema()` (les doublons de
 * l'arnaque `IZI-881122` / `IZI 881122` / `izi881122` partagent la clé).
 */
export function canonicalManualPaymentRef(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
}

/** Rail de comparaison : toutes les méthodes USDT partagent « onchain ». */
export function manualPaymentRail(method: ManualPaymentMethod): string {
  return method.startsWith("usdt_") ? "onchain" : method;
}

/**
 * Empreinte anti-rejeu d'une preuve déclarée : `<rail>:<référence canonique>`.
 * Un même identifiant de transaction ne peut ouvrir qu'UNE commande — l'index
 * unique partiel `manual_payments_tx_fingerprint_idx` l'impose en base, et le
 * rail « onchain » partagé bloque le re-déclarage d'un TxHash sur une autre
 * chaîne USDT (BEP20 → TRC20 → …).
 */
export function manualPaymentTxFingerprint(
  method: ManualPaymentMethod,
  transactionRef: string,
): string | null {
  const canonical = canonicalManualPaymentRef(transactionRef);
  if (!canonical) return null;
  return `${manualPaymentRail(method)}:${canonical}`;
}

/** Suffixe des doublons historiques (jamais acceptables à la revue). */
export const LEGACY_DUP_SUFFIX_PATTERN = /#legacy-dup-\d+$/;

/** Empreinte sans le suffixe des doublons historiques. */
export function canonicalTxFingerprint(fingerprint: string | null | undefined): string | null {
  const value = String(fingerprint ?? "").trim();
  if (!value) return null;
  return value.replace(LEGACY_DUP_SUFFIX_PATTERN, "");
}

/* ---------------------- Validation stricte par rail ---------------------- */

const EVM_HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const TRON_HASH_RE = /^[0-9a-fA-F]{64}$/;
const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const TON_HASH_RE = /^[A-Za-z0-9_-]{43,68}$/;
const TON_ADDRESS_RE = /^[A-Za-z0-9_-]{36,64}$/;
const SOLANA_HASH_RE = /^[1-9A-HJ-NP-Za-km-z]{80,92}$/;
const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Formats attendus par méthode directe USDT (hash + portefeuille expéditeur). */
const ONCHAIN_EVIDENCE_RULES: Partial<
  Record<ManualPaymentMethod, { hashLabel: string; hashRe: RegExp; senderLabel: string; senderRe: RegExp }>
> = {
  usdt_bep20: {
    hashLabel: "le TxHash BscScan (0x…, 66 caractères)",
    hashRe: EVM_HASH_RE,
    senderLabel: "votre portefeuille expéditeur BEP20 (0x…)",
    senderRe: EVM_ADDRESS_RE,
  },
  usdt_polygon: {
    hashLabel: "le TxHash PolygonScan (0x…, 66 caractères)",
    hashRe: EVM_HASH_RE,
    senderLabel: "votre portefeuille expéditeur Polygon (0x…)",
    senderRe: EVM_ADDRESS_RE,
  },
  usdt_trc20: {
    hashLabel: "l'identifiant TRON (64 caractères hexadécimaux)",
    hashRe: TRON_HASH_RE,
    senderLabel: "votre portefeuille expéditeur TRON (T…)",
    senderRe: TRON_ADDRESS_RE,
  },
  usdt_ton: {
    hashLabel: "l'identifiant TON visible sur Tonviewer",
    hashRe: TON_HASH_RE,
    senderLabel: "votre portefeuille expéditeur TON",
    senderRe: TON_ADDRESS_RE,
  },
  usdt_sol: {
    hashLabel: "la signature Solana (80 à 92 caractères base58)",
    hashRe: SOLANA_HASH_RE,
    senderLabel: "votre portefeuille expéditeur Solana",
    senderRe: SOLANA_ADDRESS_RE,
  },
};

/** Les méthodes USDT exigent une preuve au format exact de leur chaîne. */
export function manualPaymentEvidenceRules(
  method: ManualPaymentMethod,
): { hashLabel: string; hashRe: RegExp; senderLabel: string; senderRe: RegExp } | null {
  return ONCHAIN_EVIDENCE_RULES[method] ?? null;
}

/**
 * Référence manifestement fabriquée : un seul caractère répété (« AAAAA »,
 * « 11111 »), un bloc collé en boucle, ou une pseudo-séquence clavier. Une
 * vraie référence bancaire ou on-chain n'a jamais cette forme.
 */
function isGarbageRef(reference: string): boolean {
  const canonical = canonicalManualPaymentRef(reference);
  if (canonical.length < 4) return true;
  if (/^(.)\1+$/.test(canonical)) return true;
  if (/(.)\1{5,}/.test(canonical)) return true;
  if (
    /^(?:0123456789|1234567890|9876543210|abcdefghijklmnopqrstuvwxyz|qwertyuiop|azertyuiop)$/i.test(
      canonical,
    )
  ) {
    return true;
  }
  return false;
}

export interface ManualPaymentInput {
  method?: unknown;
  senderName?: unknown;
  senderAccount?: unknown;
  transactionRef?: unknown;
  note?: unknown;
  quoteAccepted?: unknown;
  quote?: unknown;
}

export interface ValidManualPaymentInput {
  method: ManualPaymentMethod;
  senderName: string;
  senderAccount: string;
  transactionRef: string;
  note: string | null;
}

/** Nettoie sans jamais inventer : contrôle des caractères de contrôle + taille. */
function cleanText(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * Validation serveur de secours (la route utilise aussi Zod) : elle protège
 * même un appel direct au module.
 */
export function validateManualPaymentInput(
  input: ManualPaymentInput | null | undefined,
): { ok: true; value: ValidManualPaymentInput } | { ok: false; error: string } {
  const method = normalizeManualPaymentMethod(input?.method);
  if (!method) {
    return { ok: false, error: "Choisissez un moyen de paiement manuel valide." };
  }
  const senderName = cleanText(input?.senderName, MANUAL_PAYMENT_LIMITS.senderName);
  if (senderName.length < 2) {
    return {
      ok: false,
      error: "Indiquez le nom du titulaire du compte depuis lequel vous avez payé.",
    };
  }
  const senderAccount = cleanText(input?.senderAccount, MANUAL_PAYMENT_LIMITS.senderAccount);
  if (senderAccount.length < 3) {
    return {
      ok: false,
      error: "Indiquez le compte expéditeur (e-mail, identifiant, portefeuille ou numéro de téléphone).",
    };
  }
  const transactionRef = cleanText(input?.transactionRef, MANUAL_PAYMENT_LIMITS.transactionRef);
  if (transactionRef.length < 3) {
    return {
      ok: false,
      error: "Indiquez l’identifiant de la transaction (numéro de référence du transfert).",
    };
  }
  if (isGarbageRef(transactionRef)) {
    return {
      ok: false,
      error:
        "Cette référence ne ressemble pas à un identifiant de transaction valide. Copiez-la depuis votre application de paiement ou l'explorateur de blockchain.",
    };
  }
  const rules = manualPaymentEvidenceRules(method);
  if (rules) {
    if (!rules.hashRe.test(transactionRef)) {
      return {
        ok: false,
        error: `Pour ce paiement USDT, saisissez ${rules.hashLabel} — la référence déclarée ne correspond pas au format attendu.`,
      };
    }
    if (!rules.senderRe.test(senderAccount)) {
      return {
        ok: false,
        error: `Indiquez ${rules.senderLabel} : l'adresse saisie ne correspond pas au format de ce réseau.`,
      };
    }
  }
  const note = cleanText(input?.note, MANUAL_PAYMENT_LIMITS.note);
  return {
    ok: true,
    value: { method, senderName, senderAccount, transactionRef, note: note || null },
  };
}

/** Comparaison d'identifiants de compte insensible à la casse/aux espaces. */
function sameAccountIdentity(a: string, b: string): boolean {
  const na = a.trim().toLowerCase().replace(/\s+/g, "");
  const nb = b.trim().toLowerCase().replace(/\s+/g, "");
  return na.length > 0 && na === nb;
}

/**
 * Le client a déclaré le COMPTE À CRÉDITER lui-même comme compte expéditeur :
 * incohérence manifeste (personne ne s'envoie de l'argent à soi-même pour
 * acheter ici) — signature typique des fausses déclarations. Les méthodes
 * USDT sont en plus vérifiées on-chain, mais ce filtre s'applique à tous.
 */
export function manualPaymentSelfTransfer(
  senderAccount: string,
  targetAccount: string | null | undefined,
): boolean {
  return sameAccountIdentity(senderAccount, String(targetAccount ?? ""));
}

/**
 * Le client a-t-il déclaré un montant suffisant ? Utilisé à l'acceptation :
 * l'administrateur saisit le montant RÉELLEMENT reçu, et seul un montant
 * supérieur ou égal au devis accepté autorise l'approbation (une commande
 * sous-payée ne devient jamais « payée »).
 */
export function manualPaymentCoversQuote(
  receivedAmount: unknown,
  expectedPayAmount: unknown,
): boolean {
  const received = Number(receivedAmount);
  const expected = Number(expectedPayAmount);
  if (!Number.isFinite(received) || !Number.isFinite(expected)) return false;
  if (received <= 0 || expected <= 0) return false;
  return received + 1e-9 >= expected;
}

/**
 * Vérification des 4 DERNIERS caractères de la référence à l'acceptation :
 * l'administrateur confirme qu'il regarde bien la ligne de SON relevé qui
 * correspond à la preuve déclarée (anti-approbation de la mauvaise ligne).
 * Retourne null quand la saisie est correcte, sinon un message d'erreur.
 */
export function checkManualPaymentRefTail(
  confirmTail: unknown,
  transactionRef: string,
): string | null {
  const expected = canonicalManualPaymentRef(transactionRef).slice(-4);
  const provided = String(confirmTail ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
  if (!provided) {
    return "Saisissez les 4 derniers caractères de l'identifiant de transaction pour confirmer que vous vérifiez la bonne ligne.";
  }
  if (provided.length !== 4) {
    return "Saisissez exactement les 4 derniers caractères de l'identifiant de transaction.";
  }
  if (expected.length < 4 || provided !== expected) {
    return "Les 4 derniers caractères ne correspondent pas à l'identifiant déclaré : vérifiez votre relevé.";
  }
  return null;
}

/* ------------------------------ Messages client --------------------------- */

export function manualPaymentUnavailableNotice(locale: "ar" | "en"): string {
  return locale === "ar"
    ? "الدفع اليدوي (Binance Pay / OKX / Bybit / RedotPay / USDT المباشر / Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna) متوقف مؤقتاً لأن التحقق اليدوي غير متاح. لا تُحوّل أي مبلغ؛ يمكنك اختيار الدفع الآلي بالعملات الرقمية. الطلبات السابقة تبقى قابلة للمعالجة."
    : "Manual payment (Binance Pay / OKX / Bybit / RedotPay / Direct USDT / Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna) is temporarily paused because manual verification is unavailable. Do not transfer any money; automated crypto payment remains available. Existing orders can still be processed.";
}

export function manualPaymentUnavailableShort(locale: "ar" | "en"): string {
  return locale === "ar"
    ? "الدفع اليدوي متوقف مؤقتاً."
    : "Manual payment is temporarily paused.";
}

/**
 * Consigne affichée au client AVANT son transfert : destination, montant
 * exact, et rappel que le déblocage est humain.
 */
export function manualPaymentInstructions(
  quote: ManualPaymentQuote,
  settings: Partial<ManualPaymentMethodSettings>,
  locale: "ar" | "en",
): string {
  const ar = locale === "ar";
  const amount = formatManualPaymentAmount(quote.payAmount, quote.payCurrency);
  const account = String(settings.account ?? "").trim();
  const beneficiary = String(settings.beneficiary ?? "").trim();
  const target = beneficiary
    ? ar
      ? `${account} (باسم ${beneficiary})`
      : `${account} (holder: ${beneficiary})`
    : account;
  return ar
    ? `حوّل بالضبط ${amount} إلى ${target}. بعد التحويل، أدخل بياناتك أدناه. لن يُسلَّم الكود إلا بعد التحقق اليدوي من وصول المبلغ.`
    : `Send exactly ${amount} to ${target}. Then submit your details below. Nothing is delivered until a person has verified that the money arrived.`;
}

/** Texte du suivi public : ne contient jamais l'identifiant de transaction. */
export function manualPaymentPublicNotice(
  status: ManualPaymentReviewStatus,
  locale: "ar" | "en",
): string {
  const ar = locale === "ar";
  if (status === "approved") {
    return ar
      ? "تم التحقق من الدفع اليدوي وقبوله. طلبك قيد التنفيذ، وسيتم تسليم الكود أو تأكيد الخدمة بالطريقة المعتادة."
      : "Your manual payment has been verified and accepted. Your order is being processed and the code or confirmation will follow as usual.";
  }
  if (status === "rejected") {
    return ar
      ? "تعذر قبول الدفع اليدوي بعد التحقق: لم يصل المبلغ أو أن المرجع غير مطابق. لم يتم تسليم أي كود. تواصل معنا مع ذكر مرجع الطلب."
      : "The manual payment could not be accepted after verification: the money was not received or the reference does not match. No code has been delivered. Contact us with your order reference.";
  }
  return ar
    ? "تم استلام بيانات الدفع اليدوي بأمان. نتحقق الآن من وصول المبلغ يدوياً. لا تُعد الإرسال؛ قد يبقى هذا الطلب معلّقاً حتى التحقق من وصول المبلغ كاملاً."
    : "Your manual payment details were received securely. We are now verifying by hand that the money arrived. Do not submit it again; this order stays pending until the exact amount is confirmed.";
}

/* --------------------------- Garde-fous de livraison ---------------------- */

/** Classification prudente : une preuve absente ou incohérente ne valide jamais un paiement manuel. */
export function resolveManualPaymentGate(input: {
  orderExists: boolean;
  paymentMethod: unknown;
  recordExists: boolean;
  recordMethod: unknown;
  reviewStatus: unknown;
}): { isManual: boolean; method: string | null; status: ManualPaymentReviewStatus } {
  const channel = String(input.paymentMethod ?? "").trim().toLowerCase();
  const recordMethod = normalizeManualPaymentMethod(input.recordMethod);
  // `paygate` (carte bancaire → USDC vérifiée par callback RSA) et
  // `nowpayments` (crypto vérifiée par IPN) sont des canaux VÉRIFIÉS par une
  // passerelle : ils ne sont jamais des paiements manuels. Sans `paygate`
  // ici, une commande payée par carte restait coincée dans la logique manuelle
  // (statut humain requis) au lieu de suivre sa callback automatique.
  const knownNonManual =
    channel === "nowpayments" || channel === "phone_card" || channel === "paygate";
  if (input.orderExists && knownNonManual && !input.recordExists) {
    return { isManual: false, method: null, status: "pending" };
  }
  const channelMethod = normalizeManualPaymentMethod(channel);
  const matching = input.orderExists && input.recordExists && recordMethod !== null &&
    (channel === "manual" || channelMethod === recordMethod);
  return {
    isManual: true,
    method: recordMethod ?? channelMethod,
    status: matching ? normalizeManualPaymentReviewStatus(input.reviewStatus) : "pending",
  };
}

/** Seul un paiement explicitement accepté débloque la livraison. */
export function manualPaymentDeliveryAllowed(status: unknown): boolean {
  return normalizeManualPaymentReviewStatus(status) === "approved";
}

/**
 * Décide ce que la livraison doit faire d'une commande payée par un moyen
 * manuel : `blocked` tant que rien n'est vérifié, `manual` après acceptation,
 * et `supplier` uniquement sur demande explicite d'un administrateur.
 */
export function manualPaymentDeliveryRoute(input: {
  isManual: boolean;
  status: unknown;
  autoDeliver?: boolean;
}): "supplier" | "manual" | "blocked" {
  if (!input.isManual) return "supplier";
  if (!manualPaymentDeliveryAllowed(input.status)) return "blocked";
  return input.autoDeliver === true ? "supplier" : "manual";
}

export type ManualPaymentAutoDeliveryOutcome =
  | "delivered"
  | "already_delivered"
  | "awaiting_codes"
  | "manual"
  | "failed"
  | "not_paid"
  | "not_found";

export function manualPaymentAutoDeliveryMessage(
  outcome: ManualPaymentAutoDeliveryOutcome,
  ref: string,
  detail?: string,
): string {
  const motif = (detail ?? "").trim();
  switch (outcome) {
    case "delivered":
      return `Paiement accepté et code livré automatiquement : le client a reçu son code par e-mail (commande ${ref}).`;
    case "already_delivered":
      return `Paiement accepté. La commande ${ref} était déjà livrée : aucun second achat effectué.`;
    case "awaiting_codes":
      return `Paiement accepté. Le fournisseur prépare le code : le client est prévenu par e-mail, relancez la livraison dans quelques minutes.${
        motif ? ` (${motif})` : ""
      }`;
    case "failed":
      return `Paiement accepté, mais le fournisseur a refusé l’achat : ${motif || "motif inconnu"}. Livrez le code à la main ou remboursez.`;
    case "not_paid":
      return `Paiement accepté, mais la livraison automatique a été bloquée : ${
        motif || "paiement non confirmé"
      }.`;
    case "not_found":
      return `Aucune commande trouvée pour ${ref}.`;
    case "manual":
    default:
      return `Paiement accepté, mais livraison manuelle requise : ${
        motif || "aucun achat fournisseur n’a été déclenché"
      } Saisissez le code cadeau ci-dessous.`;
  }
}

/**
 * Une commande dont le paiement manuel n'est pas accepté ne doit jamais
 * apparaître comme « payée » : ce libellé unique évite d'oublier un moyen
 * lors d'un futur ajout.
 */
export function isManualPaymentChannel(paymentMethod: unknown): boolean {
  return isManualPaymentMethod(String(paymentMethod ?? "").trim().toLowerCase());
}
