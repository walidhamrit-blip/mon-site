/** Server-only timings. Never record IDs, update bodies, SQL, URLs or credentials. */
//
// `node:async_hooks` est chargé PARESSEUSEMENT : `store.ts` importe
// `measureTelegram` (une simple mesure no-op sans contexte), et `store.ts`
// est lui-même référencé par la chaîne d'imports du navigateur. Un import
// statique de `node:async_hooks` faisait donc échouer l'évaluation côté
// client et tirait des polyfills Node inutiles dans le bundle.
export interface TelegramTiming {
  name: string;
  ms: number;
  failed: boolean;
}
export interface TelegramTrace {
  scope: "webhook" | "mini_app";
  started: number;
  spans: TelegramTiming[];
}
type AsyncLocalStorageLike<T> = {
  getStore(): T | undefined;
  run<R>(store: T, callback: () => R): R;
};

let asyncLocalCtor: Promise<(new () => AsyncLocalStorageLike<TelegramTrace>) | null> | null = null;

function loadAsyncLocalStorage() {
  if (typeof process === "undefined" || !process.versions?.node) return Promise.resolve(null);
  asyncLocalCtor ??= import("node:async_hooks")
    .then((mod) => mod.AsyncLocalStorage as unknown as new () => AsyncLocalStorageLike<TelegramTrace>)
    .catch(() => null);
  return asyncLocalCtor;
}

/**
 * Chargé de façon synchrone au premier usage serveur : `measureTelegram`
 * reste utilisable partout. En l'absence de runtime Node (bundle navigateur),
 * aucune trace n'est enregistrée et la fonction se contente d'appeler `work`.
 */
let traces: AsyncLocalStorageLike<TelegramTrace> | null = null;
const pending = loadAsyncLocalStorage().then((Ctor) => {
  if (Ctor) traces = new Ctor();
  return traces;
});

const round = (ms: number) => Math.round(ms * 10) / 10;

export async function measureTelegram<T>(name: string, work: () => T | PromiseLike<T>): Promise<T> {
  const trace = traces?.getStore();
  if (!trace) return await work();
  const started = performance.now();
  let failed = false;
  try {
    return await work();
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    if (trace.spans.length < 100) trace.spans.push({ name, ms: round(performance.now() - started), failed });
  }
}

export function telegramServerTiming(trace: TelegramTrace): string {
  const grouped = new Map<string, number>();
  for (const span of trace.spans) grouped.set(span.name, (grouped.get(span.name) ?? 0) + span.ms);
  return [...grouped].map(([name, ms]) => `${name.replace(/[^a-zA-Z0-9_-]/g, "_")};dur=${round(ms)}`).join(", ");
}

export async function traceTelegram<T>(
  scope: TelegramTrace["scope"],
  work: (trace: TelegramTrace) => Promise<T>,
): Promise<T> {
  const store = traces ?? (await pending);
  if (!store) return work({ scope, started: performance.now(), spans: [] });
  const trace: TelegramTrace = { scope, started: performance.now(), spans: [] };
  return store.run(trace, async () => {
    let failed = false;
    try { return await work(trace); }
    catch (error) { failed = true; throw error; }
    finally {
      if (process.env.TELEGRAM_PERF_LOG === "1" || process.env.VERCEL_ENV === "preview") {
        console.info(JSON.stringify({
          source: "telegram.performance", scope,
          durationMs: round(performance.now() - trace.started), failed,
          spans: trace.spans,
        }));
      }
    }
  });
}
