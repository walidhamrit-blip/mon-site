import type { ManualPaymentMethod } from "@/lib/manual-payment-core";

export type OnchainVerification =
  | { status: "verified"; receivedAmount: string; sender: string; recipient: string; network: string }
  | { status: "pending"; reason: string }
  | { status: "contradictory"; reason: string };

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const EVM_NETWORKS = {
  usdt_bep20: {
    name: "BSC",
    chainId: "0x38",
    decimals: 18,
    contract: (process.env.USDT_BEP20_CONTRACT ?? "0x55d398326f99059fF775485246999027B3197955").toLowerCase(),
    rpc: process.env.BSC_RPC_URL ?? "https://bsc-dataseed.binance.org",
  },
  usdt_polygon: {
    name: "Polygon",
    chainId: "0x89",
    decimals: 6,
    contract: (process.env.USDT_POLYGON_CONTRACT ?? "0xc2132D05D31c914a87C6611C10748AEb04B58e8F").toLowerCase(),
    rpc: process.env.POLYGON_RPC_URL ?? "https://polygon-rpc.com",
  },
} as const;

function amountToUnits(amount: string, decimals: number): bigint | null {
  const normalized = String(amount ?? "").trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  if (fraction.length > decimals) return null;
  return BigInt(whole) * BigInt(10) ** BigInt(decimals) +
    BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0");
}

function unitsToAmount(value: bigint, decimals: number): string {
  const scale = BigInt(10) ** BigInt(decimals);
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

async function rpc(url: string, method: string, params: unknown[]): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`RPC HTTP ${response.status}`);
  const body = await response.json() as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(body.error.message ?? "RPC error");
  return body.result;
}

function normalizedAddress(value: string): string {
  return value.trim().toLowerCase().replace(/^0x/, "");
}

async function verifyEvm(
  method: "usdt_bep20" | "usdt_polygon",
  txHash: string,
  recipientInput: string,
  senderInput: string,
  expectedAmount: string,
  now: Date,
): Promise<OnchainVerification> {
  const network = EVM_NETWORKS[method];
  if (!/^0x[a-fA-F0-9]{64}$/.test(txHash)) {
    return { status: "contradictory", reason: "Hash EVM invalide." };
  }
  const expectedUnits = amountToUnits(expectedAmount, network.decimals);
  if (expectedUnits === null) return { status: "contradictory", reason: "Devis USDT invalide." };
  try {
    const chainId = await rpc(network.rpc, "eth_chainId", []) as string;
    if (chainId.toLowerCase() !== network.chainId) {
      return { status: "pending", reason: "Le RPC configuré ne correspond pas au réseau attendu." };
    }
    const receipt = await rpc(network.rpc, "eth_getTransactionReceipt", [txHash]) as {
      status?: string; blockNumber?: string; logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
    } | null;
    if (!receipt) return { status: "pending", reason: "Transaction non encore indexée sur le réseau." };
    if (receipt.status?.toLowerCase() !== "0x1" || !receipt.blockNumber) {
      return { status: "contradictory", reason: "Transaction échouée ou sans bloc confirmé." };
    }
    const block = await rpc(network.rpc, "eth_getBlockByNumber", [receipt.blockNumber, false]) as { timestamp?: string } | null;
    if (!block?.timestamp) return { status: "pending", reason: "Horodatage du bloc indisponible." };
    const blockTime = Number(BigInt(block.timestamp)) * 1000;
    const age = now.getTime() - blockTime;
    if (!Number.isFinite(age) || age < 0 || age > 72 * 60 * 60 * 1000) {
      return { status: "contradictory", reason: "Transaction hors de la fenêtre de validité de 72 heures." };
    }
    const transfers = (receipt.logs ?? []).filter((log) =>
      (log.address ?? "").toLowerCase() === network.contract &&
      log.topics?.[0]?.toLowerCase() === TRANSFER_TOPIC &&
      Boolean(log.topics?.[1]) && Boolean(log.topics?.[2]) && Boolean(log.data),
    );
    const expectedRecipient = normalizedAddress(recipientInput);
    const expectedSender = normalizedAddress(senderInput);
    const match = transfers.find((log) => {
      const sender = normalizedAddress(`0x${(log.topics?.[1] ?? "").slice(-40)}`);
      const recipient = normalizedAddress(`0x${(log.topics?.[2] ?? "").slice(-40)}`);
      return recipient === expectedRecipient && (!expectedSender || sender === expectedSender);
    });
    if (!match) return { status: "contradictory", reason: "Aucun transfert USDT confirmé vers le portefeuille attendu depuis l'expéditeur déclaré." };
    const receivedUnits = BigInt(match.data ?? "0x0");
    if (receivedUnits < expectedUnits) {
      return { status: "contradictory", reason: "Montant USDT reçu inférieur au devis." };
    }
    return {
      status: "verified",
      receivedAmount: unitsToAmount(receivedUnits, network.decimals),
      sender: `0x${(match.topics?.[1] ?? "").slice(-40)}`,
      recipient: `0x${(match.topics?.[2] ?? "").slice(-40)}`,
      network: network.name,
    };
  } catch (error) {
    return { status: "pending", reason: error instanceof Error ? error.message : "RPC indisponible." };
  }
}

async function verifyTron(
  txHash: string,
  recipient: string,
  sender: string,
  expectedAmount: string,
  now: Date,
): Promise<OnchainVerification> {
  if (!/^[a-fA-F0-9]{64}$/.test(txHash)) {
    return { status: "contradictory", reason: "Hash TRON invalide." };
  }
  const expectedUnits = amountToUnits(expectedAmount, 6);
  if (expectedUnits === null) return { status: "contradictory", reason: "Devis USDT invalide." };
  const base = (process.env.TRONGRID_API_URL ?? "https://api.trongrid.io").replace(/\/$/, "");
  const headers: Record<string, string> = {};
  if (process.env.TRONGRID_API_KEY) headers["TRON-PRO-API-KEY"] = process.env.TRONGRID_API_KEY;
  try {
    const response = await fetch(`${base}/v1/transactions/${txHash}/events?only_confirmed=true&limit=200`, {
      headers, cache: "no-store", signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 404) return { status: "pending", reason: "Transaction TRON non encore indexée." };
    if (!response.ok) return { status: "pending", reason: `TRON Grid HTTP ${response.status}` };
    const body = await response.json() as { data?: Array<{
      event_name?: string; contract_address?: string; block_timestamp?: number;
      result?: { from?: string; to?: string; value?: string };
    }> };
    const contract = (process.env.USDT_TRC20_CONTRACT ?? "TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj").trim();
    const events = (body.data ?? []).filter((event) =>
      event.event_name === "Transfer" && event.contract_address === contract && event.result,
    );
    const match = events.find((event) =>
      event.result?.to === recipient.trim() &&
      (!sender.trim() || event.result?.from === sender.trim()),
    );
    if (!match?.result?.value || !match.block_timestamp) {
      return { status: "contradictory", reason: "Aucun transfert USDT confirmé vers le portefeuille attendu depuis l'expéditeur déclaré." };
    }
    const age = now.getTime() - match.block_timestamp;
    if (age < 0 || age > 72 * 60 * 60 * 1000) {
      return { status: "contradictory", reason: "Transaction hors de la fenêtre de validité de 72 heures." };
    }
    const receivedUnits = BigInt(match.result.value);
    if (receivedUnits < expectedUnits) return { status: "contradictory", reason: "Montant USDT reçu inférieur au devis." };
    return {
      status: "verified",
      receivedAmount: unitsToAmount(receivedUnits, 6),
      sender: match.result.from ?? "",
      recipient: match.result.to ?? "",
      network: "TRON",
    };
  } catch (error) {
    return { status: "pending", reason: error instanceof Error ? error.message : "TRON Grid indisponible." };
  }
}

/** Vérifie uniquement les réseaux USDT directs ; TON/Solana restent à contrôler via leurs explorateurs. */
export async function verifyOnchainManualPayment(input: {
  method: ManualPaymentMethod;
  transactionRef: string;
  targetAccount: string;
  senderAccount: string;
  expectedAmount: string;
  now?: Date;
}): Promise<OnchainVerification> {
  const now = input.now ?? new Date();
  if (input.method === "usdt_bep20" || input.method === "usdt_polygon") {
    return verifyEvm(input.method, input.transactionRef.trim(), input.targetAccount, input.senderAccount, input.expectedAmount, now);
  }
  if (input.method === "usdt_trc20") {
    return verifyTron(input.transactionRef.trim().replace(/^0x/i, ""), input.targetAccount, input.senderAccount, input.expectedAmount, now);
  }
  return { status: "pending", reason: "Vérification automatique non disponible pour ce réseau ; utiliser l'explorateur." };
}
