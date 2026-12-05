// Couche SERVEUR de la vérification on-chain des paiements USDT directs.
//
// Interroge des RPC publics (aucune clé API) pour confronter une preuve
// déclarée à la réalité de la blockchain :
//  - BEP20 / Polygon : `eth_getTransactionReceipt` + `eth_getBlockByNumber` ;
//  - TRC20 : Trongrid (`gettransactionbyid` + events TRC20).
// TON et Solana ne sont pas vérifiables automatiquement ici : le contrôle est
// marqué `skipped` et l'administrateur suit le lien explorateur en un clic.
//
// Règles de panne (jamais de faux positif contre un client honnête) :
//  - RPC injoignable / timeout → `unverified` (fail-open) : la déclaration est
//    enregistrée et la revue humaine reste obligatoire ;
//  - preuve CONTREDITE par la chaîne (contrat différent, mauvais destinataire,
//    mauvais expéditeur, montant insuffisant, transaction échouée, transaction
//    trop ancienne) → `mismatch` : la déclaration est REFUSÉE immédiatement
//    (l'arnaque du TxHash inventé ne peut plus créer de commande).
//
// Toutes les décisions métier sont dans `manual-onchain-core.ts` (pur) ; ce
// module ne fait que rapatrier les reçus et normaliser les formats d'adresses.

import { createHash } from "node:crypto";
import {
  decideOnchainTransfer,
  manualOnchainExplorerUrl,
  normalizeTronAddressLike,
  onchainChainConfig,
  onchainRawUnitsToAmount,
  type ManualPaymentOnchainCheck,
  type OnchainTransferReceipt,
} from "@/lib/manual-onchain-core";
import type { ManualPaymentMethod } from "@/lib/manual-payment-core";

const RPC_TIMEOUT_MS = 7_000;

/** Topic0 de l'événement ERC20 `Transfer(address,address,uint256)`. */
const EVM_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const EVM_RPC_URL: Partial<Record<string, string>> = {
  usdt_bep20: "https://bsc-dataseed.binance.org",
  usdt_polygon: "https://polygon-rpc.com",
};

const TRON_USDT_CONTRACT_HEX_BODY = "a614f803b6fd780986a86c658e5397456988877b";

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Décodage base58 (TRON) → octets bruts. */
function base58Decode(input: string): Uint8Array | null {
  if (!input) return null;
  const bytes: number[] = [];
  for (const char of input) {
    const value = BASE58_ALPHABET.indexOf(char);
    if (value < 0) return null;
    let carry = value;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  // Zéros initiaux (« 1 ») conservés.
  for (const char of input) {
    if (char !== "1") break;
    bytes.push(0);
  }
  return new Uint8Array(bytes.reverse());
}

/**
 * Adresse TRON base58 → corps hexadécimal de 20 octets (checksum vérifié).
 * Permet de comparer une adresse base58 (client, réglage admin) avec une
 * adresse hex renvoyée par Trongrid — quel que soit le format de l'API.
 */
export function tronBase58ToHexBody(address: string): string | null {
  const decoded = base58Decode(address.trim());
  if (!decoded || decoded.length !== 25) return null;
  const payload = decoded.subarray(0, 21);
  const checksum = decoded.subarray(21);
  const hash = createHash("sha256").update(createHash("sha256").update(payload).digest()).digest();
  for (let i = 0; i < 4; i++) {
    if (hash[i] !== checksum[i]) return null;
  }
  return Buffer.from(payload.subarray(1)).toString("hex");
}

/** Adresse TRON hexadécimale (« 41… ») → corps de 20 octets en minuscules. */
function tronHexToHexBody(value: string): string | null {
  const hex = value.trim().toLowerCase();
  if (/^[0-9a-f]{40}$/.test(hex)) return hex;
  if (/^41[0-9a-f]{40}$/.test(hex)) return hex.slice(2);
  return null;
}

/** Normalise une adresse TRON (base58 ou hex) vers son corps hex 20 octets. */
function tronAddressToHexBody(value: string): string | null {
  const trimmed = value.trim();
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed)) return tronBase58ToHexBody(trimmed);
  return tronHexToHexBody(trimmed);
}

function sameTronAddress(a: string, b: string): boolean {
  const hexA = tronAddressToHexBody(a);
  const hexB = tronAddressToHexBody(b);
  return hexA != null && hexB != null && hexA === hexB;
}

async function fetchJsonWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

interface EvmReceipt {
  status?: string;
  blockNumber?: string;
  blockHash?: string;
  logs?: {
    address?: string;
    topics?: string[];
    data?: string;
  }[];
}

/** Reçu EVM via `eth_getTransactionReceipt` (null = transaction pas encore minée). */
async function fetchEvmReceipt(method: ManualPaymentMethod, txHash: string): Promise<EvmReceipt | null> {
  const rpcUrl = EVM_RPC_URL[method];
  if (!rpcUrl) return null;
  const payload = await fetchJsonWithTimeout(
    rpcUrl,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_getTransactionReceipt",
        params: [txHash],
      }),
    },
    RPC_TIMEOUT_MS,
  );
  const receipt = (payload as { result?: EvmReceipt | null })?.result ?? null;
  return receipt;
}

/** Horodatage du bloc EVM (ms), sinon null (fraîcheur ignorée). */
async function fetchEvmBlockTimestampMs(
  method: ManualPaymentMethod,
  blockNumber: string | undefined,
): Promise<number | null> {
  if (!blockNumber) return null;
  const rpcUrl = EVM_RPC_URL[method];
  if (!rpcUrl) return null;
  try {
    const payload = await fetchJsonWithTimeout(
      rpcUrl,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "eth_getBlockByNumber",
          params: [blockNumber, false],
        }),
      },
      RPC_TIMEOUT_MS,
    );
    const timestamp = (payload as { result?: { timestamp?: string } })?.result?.timestamp;
    if (!timestamp) return null;
    const seconds = Number.parseInt(timestamp, 16);
    return Number.isFinite(seconds) ? seconds * 1000 : null;
  } catch {
    return null;
  }
}

interface TronTransactionInfo {
  id?: string;
  blockTimeStamp?: number;
  ret?: { contractRet?: string }[];
}

interface TronEvent {
  contract_address?: string;
  event_type?: string;
  event_name?: string;
  block_timestamp?: number;
  result?: Record<string, string>;
}

/** Événements TRC20 d'une transaction via Trongrid (fail → null). */
async function fetchTronEvents(txHash: string): Promise<TronEvent[] | null> {
  try {
    const payload = await fetchJsonWithTimeout(
      `https://api.trongrid.io/v1/transactions/${txHash}/events`,
      { method: "GET", headers: { Accept: "application/json" } },
      RPC_TIMEOUT_MS,
    ) as { data?: TronEvent[]; success?: boolean };
    if (payload?.success !== true || !Array.isArray(payload.data)) return null;
    return payload.data;
  } catch {
    return null;
  }
}

/** Transaction TRON via Trongrid (null = transaction inconnue). */
async function fetchTronTransaction(txHash: string): Promise<TronTransactionInfo | null> {
  try {
    const payload = await fetchJsonWithTimeout(
      `https://api.trongrid.io/wallet/gettransactionbyid?value=${txHash}`,
      { method: "GET", headers: { Accept: "application/json" } },
      RPC_TIMEOUT_MS,
    ) as TronTransactionInfo;
    return payload?.id ? payload : null;
  } catch {
    return null;
  }
}

/** Les champs result Trongrid nomment les paramètres selon l'ABI connue. */
function tronEventField(event: TronEvent, names: string[]): string | null {
  const result = event.result ?? {};
  for (const name of names) {
    const value = result[name];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return null;
}

/**
 * Vérifie une déclaration USDT directe contre la chaîne publique.
 * Retourne TOUJOURS un `ManualPaymentOnchainCheck` (jamais d'exception) :
 * `verified` / `mismatch` / `unverified` (panne RPC, hash inconnu) / `skipped`
 * (chaîne non vérifiable automatiquement : TON, Solana).
 */
export async function verifyManualPaymentOnchain(input: {
  method: ManualPaymentMethod;
  txHash: string;
  senderAccount: string;
  targetAccount: string;
  expectedPayAmount: string;
}): Promise<ManualPaymentOnchainCheck> {
  const { method, txHash, senderAccount, targetAccount, expectedPayAmount } = input;
  const checkedAt = new Date().toISOString();
  const explorerUrl = manualOnchainExplorerUrl(method, txHash) ?? undefined;
  const config = onchainChainConfig(method);
  if (!config) {
    return {
      status: "skipped",
      method,
      txHash,
      explorerUrl,
      reason:
        "Vérification automatique non disponible sur cette chaîne : contrôlez la transaction sur l'explorateur avant d'accepter.",
      checkedAt,
    };
  }

  try {
    if (method === "usdt_trc20") {
      const transaction = await fetchTronTransaction(txHash);
      if (!transaction) {
        return {
          status: "unverified",
          method,
          txHash,
          explorerUrl,
          reason:
            "Transaction introuvable sur TRON (rpc.trongrid.io) — elle n'existe peut-être pas encore : vérifiez le hash sur Tronscan avant d'accepter.",
          checkedAt,
        };
      }
      const contractRet = transaction.ret?.[0]?.contractRet;
      if (contractRet && contractRet !== "SUCCESS") {
        return {
          status: "mismatch",
          method,
          txHash,
          verdict: "failed_transaction",
          explorerUrl,
          reason: `La transaction TRON a échoué sur la chaîne (statut ${contractRet}) : aucun USDT n'a été transféré.`,
          checkedAt,
        };
      }
      const events = await fetchTronEvents(txHash);
      if (events == null) {
        return {
          status: "unverified",
          method,
          txHash,
          explorerUrl,
          reason:
            "Événements TRON indisponibles (Trongrid) : vérifiez le transfert USDT sur Tronscan avant d'accepter.",
          checkedAt,
        };
      }
      const usdtContractHexBody = tronAddressToHexBody(config.contract);
      const candidates = events.filter((event) => {
        const contractBody = event.contract_address
          ? tronAddressToHexBody(event.contract_address)
          : null;
        const kind = event.event_type ?? event.event_name ?? "";
        const isTransfer =
          kind.toLowerCase() === "transfer" ||
          (event.result && "from" in (event.result ?? {}) && "to" in (event.result ?? {}));
        return (
          contractBody != null &&
          usdtContractHexBody != null &&
          contractBody === usdtContractHexBody &&
          isTransfer
        );
      });
      const matching =
        candidates.find((event) => {
          const to = tronEventField(event, ["to", "1"]);
          return to != null && sameTronAddress(to, targetAccount);
        }) ?? candidates[0];
      if (!matching) {
        return {
          status: "mismatch",
          method,
          txHash,
          verdict: "no_usdt_transfer",
          explorerUrl,
          reason: `Aucun transfert USDT (contrat officiel ${config.label}) dans cette transaction TRON.`,
          checkedAt,
        };
      }
      const from = tronEventField(matching, ["from", "0"]);
      const to = tronEventField(matching, ["to", "1"]);
      const value = tronEventField(matching, ["value", "2"]) ?? "0";
      const chainAmount = onchainRawUnitsToAmount(value, config.decimals);
      const receipt: OnchainTransferReceipt = {
        confirmed: true,
        contractAddress: normalizeTronAddressLike(matching.contract_address ?? ""),
        from: from ?? "",
        to: to ?? "",
        rawAmount: value,
        blockTimestampMs:
          typeof matching.block_timestamp === "number"
            ? matching.block_timestamp
            : typeof transaction.blockTimeStamp === "number"
              ? transaction.blockTimeStamp
              : null,
      };
      const decision = decideOnchainTransfer({
        receipt,
        method,
        targetAccount,
        senderAccount,
        expectedPayAmount,
      });
      return finalizeDecision({ decision, method, txHash, explorerUrl, chainAmount, expectedPayAmount, checkedAt, config });
    }

    // EVM (BSC / Polygon).
    const receipt = await fetchEvmReceipt(method, txHash);
    if (!receipt) {
      return {
        status: "unverified",
        method,
        txHash,
        explorerUrl,
        reason:
          "Reçu de transaction introuvable (RPC public) — la transaction n'est peut-être pas encore minée : vérifiez le hash sur l'explorateur avant d'accepter.",
        checkedAt,
      };
    }
    const statusNumber = receipt.status != null ? Number.parseInt(receipt.status, 16) : NaN;
    if (Number.isFinite(statusNumber) && statusNumber !== 1) {
      return {
        status: "mismatch",
        method,
        txHash,
        verdict: "failed_transaction",
        explorerUrl,
        reason: "La transaction a échoué sur la chaîne (statut reverted) : aucun USDT n'a été transféré.",
        checkedAt,
      };
    }
    const logs = Array.isArray(receipt.logs) ? receipt.logs : [];
    const candidates = logs.filter(
      (log) =>
        typeof log.address === "string" &&
        log.address.toLowerCase() === config.contract.toLowerCase() &&
        Array.isArray(log.topics) &&
        log.topics[0]?.toLowerCase() === EVM_TRANSFER_TOPIC,
    );
    if (candidates.length === 0) {
      return {
        status: "mismatch",
        method,
        txHash,
        verdict: "no_usdt_transfer",
        explorerUrl,
        reason: `Aucun transfert USDT (contrat officiel ${config.label}) dans cette transaction.`,
        checkedAt,
      };
    }
    const matching =
      candidates.find((log) => {
        const to = evmAddressFromTopic(log.topics?.[2]);
        return to != null && to === targetAccount.toLowerCase();
      }) ?? candidates[0];
    const from = evmAddressFromTopic(matching.topics?.[1]) ?? "";
    const to = evmAddressFromTopic(matching.topics?.[2]) ?? "";
    const rawAmount = normalizeEvmAmountHex(matching.data ?? "0x0");
    const chainAmount = onchainRawUnitsToAmount(rawAmount, config.decimals);
    const blockTimestampMs = await fetchEvmBlockTimestampMs(method, receipt.blockNumber);
    const decision = decideOnchainTransfer({
      receipt: {
        confirmed: true,
        contractAddress: matching.address ?? config.contract,
        from,
        to,
        rawAmount,
        blockTimestampMs,
      },
      method,
      targetAccount,
      senderAccount,
      expectedPayAmount,
    });
    return finalizeDecision({ decision, method, txHash, explorerUrl, chainAmount, expectedPayAmount, checkedAt, config });
  } catch (error) {
    // Fail-open : une panne réseau ne doit jamais rejeter un paiement réel.
    return {
      status: "unverified",
      method,
      txHash,
      explorerUrl,
      reason: `Vérification on-chain indisponible (${
        error instanceof Error ? error.message : "erreur inconnue"
      }) : vérifiez la transaction sur l'explorateur avant d'accepter.`,
      checkedAt,
    };
  }
}

function finalizeDecision(input: {
  decision: ReturnType<typeof decideOnchainTransfer>;
  method: ManualPaymentMethod;
  txHash: string;
  explorerUrl?: string;
  chainAmount: string;
  expectedPayAmount: string;
  checkedAt: string;
  config: NonNullable<ReturnType<typeof onchainChainConfig>>;
}): ManualPaymentOnchainCheck {
  const { decision } = input;
  if (!decision) {
    return {
      status: "skipped",
      method: input.method,
      txHash: input.txHash,
      explorerUrl: input.explorerUrl,
      reason: "Chaîne non couverte par la vérification automatique.",
      checkedAt: input.checkedAt,
    };
  }
  if (decision.verdict === "match") {
    return {
      status: "verified",
      method: input.method,
      txHash: input.txHash,
      verdict: "match",
      chainAmount: input.chainAmount,
      expectedAmount: input.expectedPayAmount,
      explorerUrl: input.explorerUrl,
      reason: decision.reason,
      checkedAt: input.checkedAt,
    };
  }
  if (decision.verdict === "not_found") {
    // Défense en profondeur : un reçu non confirmé reste « unverified »
    // (fail-open) — seul un reçu confirmé mais CONTRADICTOIRE bloque.
    return {
      status: "unverified",
      method: input.method,
      txHash: input.txHash,
      explorerUrl: input.explorerUrl,
      reason: decision.reason,
      checkedAt: input.checkedAt,
    };
  }
  return {
    status: "mismatch",
    method: input.method,
    txHash: input.txHash,
    verdict: decision.verdict,
    chainAmount: input.chainAmount,
    expectedAmount: input.expectedPayAmount,
    explorerUrl: input.explorerUrl,
    reason: decision.reason,
    checkedAt: input.checkedAt,
  };
}

/** topics[1] / topics[2] sont des adresses paddées sur 32 octets. */
function evmAddressFromTopic(topic: string | undefined): string | null {
  if (typeof topic !== "string" || topic.length < 42) return null;
  return `0x${topic.slice(-40).toLowerCase()}`;
}

/** `data` contient le montant en unités brutes (hex) ; `0x` seul = 0. */
function normalizeEvmAmountHex(data: string): string {
  const hex = data.trim().toLowerCase();
  const body = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (!body || !/^[0-9a-f]+$/.test(body)) return "0";
  try {
    return BigInt(`0x${body}`).toString();
  } catch {
    return "0";
  }
}

/** Référence hex du contrat USDT TRON (tests & diagnostics). */
export const TRON_USDT_HEX_BODY = TRON_USDT_CONTRACT_HEX_BODY;
