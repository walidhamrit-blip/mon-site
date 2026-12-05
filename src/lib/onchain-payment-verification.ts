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
      status?: string; blockNumber?: string; blockHash?: string; logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
    } | null;
    if (!receipt) return { status: "pending", reason: "Transaction non encore indexée sur le réseau." };
    if (receipt.status?.toLowerCase() !== "0x1" || !receipt.blockNumber) {
      return { status: "contradictory", reason: "Transaction échouée ou sans bloc confirmé." };
    }
    const block = await rpc(network.rpc, "eth_getBlockByNumber", [receipt.blockNumber, false]) as { timestamp?: string; hash?: string } | null;
    if (!block?.timestamp || !block.hash || !receipt.blockHash) {
      return { status: "pending", reason: "Bloc ou empreinte du bloc indisponible." };
    }
    if (block.hash.toLowerCase() !== receipt.blockHash.toLowerCase()) {
      return { status: "pending", reason: "Le bloc de la transaction a changé ; nouvelle vérification nécessaire." };
    }
    const latestBlock = await rpc(network.rpc, "eth_blockNumber", []) as string;
    if (!/^0x[0-9a-f]+$/i.test(latestBlock)) {
      return { status: "pending", reason: "Hauteur du dernier bloc indisponible." };
    }
    const confirmations = BigInt(latestBlock) - BigInt(receipt.blockNumber) + BigInt(1);
    const minimumConfirmations = method === "usdt_bep20" ? BigInt(15) : BigInt(128);
    if (confirmations < minimumConfirmations) {
      return { status: "pending", reason: `Confirmations insuffisantes : ${confirmations}/${minimumConfirmations}.` };
    }
    const blockTime = Number(BigInt(block.timestamp)) * 1000;
    const age = now.getTime() - blockTime;
    if (!Number.isFinite(age) || age < 0 || age > 72 * 60 * 60 * 1000) {
      return { status: "contradictory", reason: "Transaction hors de la fenêtre de validité de 72 heures." };
    }
    const expectedRecipient = normalizedAddress(recipientInput);
    const expectedSender = normalizedAddress(senderInput);
    if (!expectedRecipient || !expectedSender) {
      return { status: "contradictory", reason: "Adresse destinataire ou expéditeur manquante." };
    }
    const matchingTransfers = (receipt.logs ?? []).filter((log) => {
      if ((log.address ?? "").toLowerCase() !== network.contract ||
          log.topics?.[0]?.toLowerCase() !== TRANSFER_TOPIC ||
          !log.topics?.[1] || !log.topics?.[2] || !log.data) return false;
      const sender = normalizedAddress(`0x${log.topics[1].slice(-40)}`);
      const recipient = normalizedAddress(`0x${log.topics[2].slice(-40)}`);
      return recipient === expectedRecipient && sender === expectedSender;
    });
    if (matchingTransfers.length === 0) {
      return { status: "contradictory", reason: "Aucun transfert USDT confirmé vers le portefeuille attendu depuis l'expéditeur déclaré." };
    }
    let receivedUnits = BigInt(0);
    try {
      for (const transfer of matchingTransfers) receivedUnits += BigInt(transfer.data!);
    } catch {
      return { status: "pending", reason: "Données de transfert USDT illisibles." };
    }
    if (receivedUnits < expectedUnits) {
      return { status: "contradictory", reason: "Montant USDT reçu inférieur au devis." };
    }
    return {
      status: "verified",
      receivedAmount: unitsToAmount(receivedUnits, network.decimals),
      sender: `0x${matchingTransfers[0].topics![1].slice(-40)}`,
      recipient: `0x${matchingTransfers[0].topics![2].slice(-40)}`,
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
  if (!recipient.trim() || !sender.trim()) {
    return { status: "contradictory", reason: "Adresse destinataire ou expéditeur manquante." };
  }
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
    const matchingEvents = events.filter((event) =>
      event.result?.to === recipient.trim() && event.result?.from === sender.trim() &&
      Boolean(event.result?.value) && Boolean(event.block_timestamp),
    );
    if (matchingEvents.length === 0) {
      return { status: "contradictory", reason: "Aucun transfert USDT confirmé vers le portefeuille attendu depuis l'expéditeur déclaré." };
    }
    const blockTimestamp = matchingEvents[0].block_timestamp!;
    if (matchingEvents.some((event) => event.block_timestamp !== blockTimestamp)) {
      return { status: "pending", reason: "Horodatages des événements de transfert incohérents." };
    }
    const age = now.getTime() - blockTimestamp;
    if (age < 0 || age > 72 * 60 * 60 * 1000) {
      return { status: "contradictory", reason: "Transaction hors de la fenêtre de validité de 72 heures." };
    }
    let receivedUnits = BigInt(0);
    try {
      for (const event of matchingEvents) receivedUnits += BigInt(event.result!.value!);
    } catch {
      return { status: "pending", reason: "Données de transfert TRON illisibles." };
    }
    if (receivedUnits < expectedUnits) return { status: "contradictory", reason: "Montant USDT reçu inférieur au devis." };
    return {
      status: "verified",
      receivedAmount: unitsToAmount(receivedUnits, 6),
      sender: matchingEvents[0].result!.from!,
      recipient: matchingEvents[0].result!.to!,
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
