// Noyau PUR de la vérification on-chain des paiements USDT directs
// (usdt_bep20, usdt_polygon, usdt_trc20) — aucune dépendance Node, aucun
// réseau : ce module est testable par `node --test` et importable partout.
//
// Contexte (arnaque de novembre) : des clients déclaraient un TxHash FABLEUX
// pour une commande payée en USDT, et des livraisons automatiques partaient
// avant que quiconque n'ouvre l'explorateur. Désormais :
//  1. la preuve doit ressembler au format EXACT de la chaîne
//     (voir `manual-payment-core.ts`) ;
//  2. à l'enregistrement, le serveur interroge un RPC public et refuse une
//     transaction dont le contrat, le destinataire, l'expéditeur, le montant
//     ou la fraîcheur ne correspondent pas (`manual-onchain-verify.ts`) ;
//  3. l'administrateur voit le verdict + un lien d'explorateur en un clic
//     avant d'accepter.
//
// Les décisions (comparaison contrat / adresses / montant / fraîcheur) vivent
// ici en PUR : la couche réseau (`manual-onchain-verify.ts`) ne fait que
// rapatrier les reçus puis appelle `decideOnchainTransfer`.

import type { ManualPaymentMethod } from "@/lib/manual-payment-core";

/** Verdict d'un contrôle on-chain. */
export type ManualOnchainVerdict =
  | "match"
  | "recipient_mismatch"
  | "sender_mismatch"
  | "amount_mismatch"
  | "failed_transaction"
  | "no_usdt_transfer"
  | "stale_transaction";

/** État global du contrôle enregistré en base (`manual_payments.onchain_check`). */
export type ManualOnchainStatus = "verified" | "mismatch" | "unverified" | "skipped";

/**
 * Résultat sérialisé du contrôle, stocké dans `manual_payments.onchain_check`
 * (jsonb). Il est affiché tel quel à l'administrateur : jamais de secret, mais
 * toujours le lien d'explorateur qui permet de vérifier en un clic.
 */
export interface ManualPaymentOnchainCheck {
  /** verified = tout correspond ; mismatch = preuve contredite par la chaîne. */
  status: ManualOnchainStatus;
  /** Méthode contrôlée (usdt_bep20, usdt_trc20…). */
  method: string;
  /** Hash tel que déclaré par le client. */
  txHash: string;
  /** Verdict précis quand `status` est verified / mismatch. */
  verdict?: ManualOnchainVerdict;
  /** Montant USDT lu sur la chaîne (décimales réelles du contrat). */
  chainAmount?: string;
  /** Montant attendu (devis accepté, même devise). */
  expectedAmount?: string;
  /** Lien explorateur prêt à cliquer (BscScan, PolygonScan, Tronscan…). */
  explorerUrl?: string;
  /** Explication lisible en français (affichée à l'admin). */
  reason?: string;
  /** Date ISO du contrôle. */
  checkedAt: string;
}

/** Fraîcheur maximale d'une transaction acceptée (heures). Au-delà, la preuve
 * décrit peut-être un paiement ancien déjà consommé : refusée à la déclaration,
 * l'administrateur reste libre d'accepter après vérification manuelle. */
export const ONCHAIN_MAX_AGE_HOURS = 72;

/** Seuil sous lequel un écart de montant est toléré (poussière d'arrondi). */
const AMOUNT_EPSILON = 1e-9;

interface OnchainChainConfig {
  /** Nom lisible (journal + interface admin). */
  label: string;
  /** Décimales du contrat USDT officiel sur cette chaîne. */
  decimals: number;
  /** Adresse du contrat USDT officiel (comparée sans casse). */
  contract: string;
  /** Regex du hash de transaction. */
  hashRe: RegExp;
  /** Regex d'une adresse de portefeuille. */
  addressRe: RegExp;
  /** URL explorateur pour un hash donné (les modules serveur ne réinventent rien). */
  explorerTxUrl: (txHash: string) => string;
}

/**
 * Contrats USDT OFFICIELS — la vérification ne reconnaît QUE ces contrats.
 * Un faux token déployé par l'arnaqueur n'est jamais accepté comme preuve.
 * - BSC (BEP20) : 18 décimales.
 * - Polygon : 6 décimales.
 * - TRON (TRC20) : 6 décimales.
 */
export const ONCHAIN_CHAIN_CONFIG: Partial<Record<ManualPaymentMethod, OnchainChainConfig>> = {
  usdt_bep20: {
    label: "BNB Smart Chain (BEP20)",
    decimals: 18,
    contract: "0x55d398326f99059ff775485246999027b3197955",
    hashRe: /^0x[0-9a-fA-F]{64}$/,
    addressRe: /^0x[0-9a-fA-F]{40}$/,
    explorerTxUrl: (txHash) => `https://bscscan.com/tx/${txHash}`,
  },
  usdt_polygon: {
    label: "Polygon (PoS)",
    decimals: 6,
    contract: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f",
    hashRe: /^0x[0-9a-fA-F]{64}$/,
    addressRe: /^0x[0-9a-fA-F]{40}$/,
    explorerTxUrl: (txHash) => `https://polygonscan.com/tx/${txHash}`,
  },
  usdt_trc20: {
    label: "TRON (TRC20)",
    decimals: 6,
    contract: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
    hashRe: /^[0-9a-fA-F]{64}$/,
    addressRe: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
    explorerTxUrl: (txHash) => `https://tronscan.org/#/transaction/${txHash}`,
  },
};

/** Chaînes vérifiables automatiquement (TON et Solana : lien explorateur seul). */
export function onchainVerifiableMethod(method: string): method is ManualPaymentMethod {
  return method === "usdt_bep20" || method === "usdt_polygon" || method === "usdt_trc20";
}

/** Configuration d'une chaîne (null = méthode non on-chain ou non couverte). */
export function onchainChainConfig(method: string): OnchainChainConfig | null {
  return ONCHAIN_CHAIN_CONFIG[method as ManualPaymentMethod] ?? null;
}

/** Lien explorateur en un clic (TON → Tonviewer, Solana → Solscan). */
export function manualOnchainExplorerUrl(method: string, txHash: string): string | null {
  switch (method) {
    case "usdt_bep20":
      return `https://bscscan.com/tx/${txHash}`;
    case "usdt_polygon":
      return `https://polygonscan.com/tx/${txHash}`;
    case "usdt_trc20":
      return `https://tronscan.org/#/transaction/${txHash}`;
    case "usdt_ton":
      return `https://tonviewer.com/${txHash}`;
    case "usdt_sol":
      return `https://solscan.io/tx/${txHash}`;
    default:
      return null;
  }
}

/** Conversion brut on-chain (unités entières du contrat) → montant décimal. */
export function onchainRawUnitsToAmount(rawUnits: string | bigint, decimals: number): string {
  try {
    const raw = BigInt(rawUnits);
    const zero = BigInt(0);
    if (raw < zero || decimals <= 0) return "0";
    const base = BigInt(10) ** BigInt(decimals);
    const whole = raw / base;
    const fraction = (raw % base).toString().padStart(decimals, "0").replace(/0+$/, "");
    return fraction ? `${whole}.${fraction}` : `${whole}`;
  } catch {
    return "0";
  }
}

/** Le montant lu sur la chaîne couvre-t-il le montant attendu ? */
export function onchainAmountCovers(chainAmount: string, expectedAmount: string): boolean {
  const chain = Number(chainAmount);
  const expected = Number(expectedAmount);
  if (!Number.isFinite(chain) || !Number.isFinite(expected)) return false;
  return chain + AMOUNT_EPSILON >= expected;
}

/** Comparaison d'adresses EVM : insensible à la casse (checksum ignoré). */
function sameEvmAddress(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Comparaison d'adresses TRON : la casse base58 doit être identique. */
function sameTronAddress(a: string, b: string): boolean {
  return a.trim() === b.trim();
}

/** Adresse TRON au format comparable (base58 reste base58 ; hex → lower). */
export function normalizeTronAddressLike(value: string): string {
  const trimmed = value.trim();
  // Trongrid peut renvoyer l'adresse en hex préfixé 41 ou en base58 selon le
  // point d'accès : on compare en minuscules dès que ce n'est pas du base58.
  return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed) ? trimmed : trimmed.toLowerCase();
}

/** Reçu on-chain normalisé produit par la couche réseau. */
export interface OnchainTransferReceipt {
  /** true = reçu récupéré et transaction confirmée sur la chaîne. */
  confirmed: boolean;
  /** Adresse du contrat qui a émis l'événement Transfer. */
  contractAddress: string;
  /** Adresse expéditeur du Transfer. */
  from: string;
  /** Adresse destinataire du Transfer. */
  to: string;
  /** Montant brut en unités entières du contrat (string ou bigint). */
  rawAmount: string;
  /** Horodatage du bloc (ms) si disponible — sinon null (fraîcheur ignorée). */
  blockTimestampMs: number | null;
}

/** Décision PUR : le reçu contredit-il la déclaration du client ? */
export function decideOnchainTransfer(input: {
  receipt: OnchainTransferReceipt | null;
  method: ManualPaymentMethod;
  targetAccount: string;
  senderAccount: string;
  expectedPayAmount: string;
  declaredAt?: number;
}): { verdict: ManualOnchainVerdict | "not_found"; reason: string } | null {
  const config = onchainChainConfig(input.method);
  if (!config) return null;
  const { receipt } = input;
  if (!receipt || !receipt.confirmed) {
    return {
      verdict: "not_found",
      reason:
        "Transaction introuvable ou pas encore confirmée sur la chaîne — vérifiez-la sur l'explorateur avant d'accepter.",
    };
  }
  const isTron = input.method === "usdt_trc20";
  const sameContract = isTron
    ? sameTronAddress(receipt.contractAddress, config.contract)
    : sameEvmAddress(receipt.contractAddress, config.contract);
  if (!sameContract) {
    return {
      verdict: "no_usdt_transfer",
      reason: `Aucun transfert USDT (contrat officiel ${config.label}) dans cette transaction.`,
    };
  }
  const sameRecipient = isTron
    ? sameTronAddress(receipt.to, input.targetAccount)
    : sameEvmAddress(receipt.to, input.targetAccount);
  if (!sameRecipient) {
    return {
      verdict: "recipient_mismatch",
      reason:
        "Le destinataire de la transaction on-chain n'est pas le compte à créditer déclaré pour ce moyen de paiement.",
    };
  }
  const sameSender = isTron
    ? sameTronAddress(receipt.from, input.senderAccount)
    : sameEvmAddress(receipt.from, input.senderAccount);
  if (!sameSender) {
    return {
      verdict: "sender_mismatch",
      reason:
        "L'expéditeur on-chain ne correspond pas au compte expéditeur déclaré par le client.",
    };
  }
  const chainAmount = onchainRawUnitsToAmount(receipt.rawAmount, config.decimals);
  if (!onchainAmountCovers(chainAmount, input.expectedPayAmount)) {
    return {
      verdict: "amount_mismatch",
      reason: `Montant on-chain insuffisant : ${chainAmount} USDT reçus pour ${input.expectedPayAmount} USDT attendus.`,
    };
  }
  if (
    receipt.blockTimestampMs != null &&
    Number.isFinite(receipt.blockTimestampMs) &&
    receipt.blockTimestampMs > 0
  ) {
    const referenceMs = input.declaredAt ?? Date.now();
    const ageHours = (referenceMs - receipt.blockTimestampMs) / 3_600_000;
    if (ageHours > ONCHAIN_MAX_AGE_HOURS) {
      return {
        verdict: "stale_transaction",
        reason: `Transaction on-chain trop ancienne (${Math.round(ageHours)} h) : elle décrit peut-être un paiement déjà consommé.`,
      };
    }
  }
  return {
    verdict: "match",
    reason: `Transfert USDT confirmé sur ${config.label} : ${chainAmount} USDT vers le compte à créditer.`,
  };
}
