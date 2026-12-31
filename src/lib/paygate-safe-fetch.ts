import { lookup as dnsLookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import type { IncomingMessage } from "node:http";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import {
  parsePayGateCheckoutVerificationUrl,
  PAYGATE_CHECKOUT_VERIFICATION_ENDPOINT,
} from "./paygate-config.ts";

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 1_000_000;

// Les plages non globalement routables sont refusées, y compris les adresses
// de documentation et de test. Une adresse publique littérale est également
// refusée par le parseur d'URL : seuls des noms DNS sont acceptés.
const blockedIpv4Addresses = new BlockList();
const blockedIpv6Addresses = new BlockList();
for (const [subnet, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedIpv4Addresses.addSubnet(subnet, prefix, "ipv4");
}
for (const [subnet, prefix] of [
  // Seul 2000::/3 est de l'unicast global IPv6. Tout le reste est
  // réservé, local, multicast ou non routable publiquement.
  ["::", 3], // 0000::/3 : réservé, NAT64 et préfixe dummy 100:0:0:1::/64
  ["4000::", 3], // inclut aussi les SID SRv6 5f00::/16
  ["6000::", 3],
  ["8000::", 3],
  ["a000::", 3],
  ["c000::", 3],
  ["e000::", 3],
  // Plages spéciales à refuser aussi dans 2000::/3 : protocole IETF,
  // documentation et Teredo/6to4.
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) {
  blockedIpv6Addresses.addSubnet(subnet, prefix, "ipv6");
}

// Exceptions volontairement limitées aux services publics dont le registre
// IANA confirme la joignabilité globale. Les autres plages spéciales de
// 2001::/23 (Teredo, ORCHID, DETs, benchmarking…) restent bloquées.
const allowedIpv6Addresses = new BlockList();
for (const [subnet, prefix] of [
  ["2001:1::1", 128],
  ["2001:1::2", 128],
  ["2001:1::3", 128],
  ["2001:3::", 32],
  ["2001:4:112::", 48],
] as const) {
  allowedIpv6Addresses.addSubnet(subnet, prefix, "ipv6");
}

const blockedHostnames = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata",
  "metadata.google.internal",
]);
const blockedHostnameSuffixes = [
  ".localhost",
  ".local",
  ".internal",
  ".localdomain",
  ".home",
  ".lan",
  ".intranet",
  ".corp",
  ".private",
  ".onion",
  ".test",
  ".invalid",
  ".example",
];

export function isBlockedPayGateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/[.]+$/, "");
  return (
    blockedHostnames.has(host) ||
    blockedHostnameSuffixes.some((suffix) => host.endsWith(suffix))
  );
}

/** Vrai uniquement pour une adresse IP routable publiquement et non ambiguë. */
export function isPublicPayGateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  try {
    if (family === 6 && allowedIpv6Addresses.check(address, "ipv6")) return true;
    return family === 6
      ? !blockedIpv6Addresses.check(address, "ipv6")
      : !blockedIpv4Addresses.check(address, "ipv4");
  } catch {
    return false;
  }
}

type PayGateLookup = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<LookupAddress[]>;

export interface PayGateSafeFetchDependencies {
  lookup?: PayGateLookup;
  request?: typeof httpsRequest;
}

function lookupError(code: string, message: string): NodeJS.ErrnoException {
  const error = new Error(message) as NodeJS.ErrnoException;
  error.code = code;
  return error;
}

function createPinnedLookup(hostname: string, records: LookupAddress[]): LookupFunction {
  return (requestedHostname, options, callback) => {
    if (requestedHostname !== hostname) {
      callback(lookupError("EINVAL", "Hostname DNS inattendu"), []);
      return;
    }
    const family = options.family ?? 0;
    const matched = family === 0
      ? records
      : records.filter((record) => record.family === family);
    if (matched.length === 0) {
      callback(lookupError("ENODATA", "Aucune adresse DNS validée"), []);
      return;
    }
    if (options.all) {
      callback(null, matched);
    } else {
      callback(null, matched[0].address, matched[0].family);
    }
  };
}

async function withAbort<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw signal.reason ?? new Error("Requête annulée");
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error("Requête annulée"));
    signal.addEventListener("abort", onAbort, { once: true });
    operation.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
    if (signal.aborted) onAbort();
  });
}

async function readResponseBody(
  response: IncomingMessage,
  signal: AbortSignal,
): Promise<Buffer> {
  const contentLength = Number(response.headers["content-length"]);
  if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
    response.destroy();
    throw new Error("Réponse PayGate trop grande");
  }

  const reading = (async () => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      size += buffer.length;
      if (size > MAX_RESPONSE_BYTES) throw new Error("Réponse PayGate trop grande");
      chunks.push(buffer);
    }
    return Buffer.concat(chunks, size);
  })();

  try {
    return await withAbort(reading, signal);
  } catch (error) {
    response.destroy();
    throw error;
  }
}

function toWebResponse(response: IncomingMessage, body: Buffer, url: URL): Response {
  const status = response.statusCode ?? 502;
  if (status < 200 || status > 599) throw new Error("Statut HTTPS invalide");
  const headers = new Headers();
  for (const [name, value] of Object.entries(response.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else {
      headers.set(name, value);
    }
  }
  headers.delete("connection");
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  const nullBody = status === 204 || status === 205 || status === 304;
  const webResponse = new Response(nullBody ? null : new Uint8Array(body), {
    status,
    headers,
  });
  // Les Responses construites manuellement ont une URL vide ; la destination
  // exacte doit néanmoins rester vérifiable par le cœur PayGate.
  Object.defineProperty(webResponse, "url", { value: url.href, enumerable: true });
  return webResponse;
}

/**
 * Transport HTTPS réservé au contrôle PayGate. Le nom DNS est résolu une
 * seule fois ; toutes les réponses doivent être publiques. Le callback lookup
 * retourne ensuite exclusivement ces adresses validées, ce qui supprime la
 * fenêtre de DNS rebinding entre la validation et la connexion.
 */
export function createPayGateSafeFetch(
  dependencies: PayGateSafeFetchDependencies = {},
): typeof globalThis.fetch {
  const resolve = dependencies.lookup ?? (dnsLookup as unknown as PayGateLookup);
  const request = dependencies.request ?? httpsRequest;

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
    const url = parsePayGateCheckoutVerificationUrl(rawUrl);
    const literalAddress = url?.hostname.replace(/^\[|\]$/g, "") ?? "";
    if (
      !url ||
      isIP(literalAddress) !== 0 ||
      isBlockedPayGateHostname(url.hostname)
    ) {
      throw new Error("Destination PayGate non autorisée.");
    }
    if (
      (init?.method ?? "GET") !== "GET" ||
      init?.body != null ||
      (init?.redirect !== undefined && init.redirect !== "manual")
    ) {
      throw new Error("Seule une requête GET en lecture seule est autorisée.");
    }

    const signal = init?.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(TIMEOUT_MS)])
      : AbortSignal.timeout(TIMEOUT_MS);
    let records: LookupAddress[];
    try {
      records = await withAbort(
        resolve(url.hostname, { all: true, verbatim: true }),
        signal,
      );
    } catch {
      throw new Error("La résolution DNS du Checkout a échoué.");
    }
    if (
      !Array.isArray(records) ||
      records.length === 0 ||
      records.some((record) =>
        !record ||
        record.family !== isIP(record.address) ||
        !isPublicPayGateAddress(record.address)
      )
    ) {
      throw new Error("Le Checkout résout vers une destination non publique.");
    }

    // Ne jamais laisser le client HTTP re-résoudre le nom utilisateur : la
    // connexion va à l'IP validée, tandis que SNI et Host conservent le nom.
    const pinnedRecord = records.find((record) => record.family === 4) ?? records[0];
    const pinnedHostname = pinnedRecord.address;
    const pinnedLookup = createPinnedLookup(pinnedHostname, [pinnedRecord]);
    let incoming: IncomingMessage;
    try {
      incoming = await withAbort(new Promise<IncomingMessage>((resolveRequest, rejectRequest) => {
        const requestOptions: RequestOptions = {
          protocol: "https:",
          hostname: pinnedHostname,
          port: 443,
          path: PAYGATE_CHECKOUT_VERIFICATION_ENDPOINT,
          method: "GET",
          headers: {
            Accept: "application/json",
            "User-Agent": "Nokhba-PayGate-Verifier/1.0",
            Host: url.hostname,
          },
          agent: false,
          servername: url.hostname,
          lookup: pinnedLookup,
          signal,
        };
        const req = request(requestOptions, resolveRequest);
        req.on("error", rejectRequest);
        req.end();
      }), signal);
    } catch {
      throw new Error("Le Checkout ne répond pas au contrôle technique.");
    }

    const body = await readResponseBody(incoming, signal);
    return toWebResponse(incoming, body, url);
  };
}

export const safePayGateFetch = createPayGateSafeFetch();
