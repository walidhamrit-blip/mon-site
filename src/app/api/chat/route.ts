import { z } from "zod";
import { enforceSameOrigin } from "@/lib/csrf";
import { containsScriptLikeText } from "@/lib/script-guard";
import { checkRateLimit } from "@/lib/rate-limit";
import { getPublicCatalogCached, getSiteDataCachedShared as getSiteDataCached } from "@/lib/catalog-cache";
import { digitalCatalogStatus } from "@/lib/digital-store";
import {
  actionsFromText,
  answerLocally,
  buildSiteKnowledge,
  buildSystemPrompt,
  detectLanguage,
  starterSuggestions,
  type AssistantLang,
  type AssistantReply,
  type SiteKnowledge,
} from "@/lib/site-assistant";

/**
 * Assistant du site — `/api/chat`.
 *
 * Répond aux questions des visiteurs sur TOUT le contenu du site (formules,
 * paiement crypto, abonnements, services, boutique de codes, portfolio,
 * secteurs, comparatifs, blog, conditions, remboursement, contact) en
 * arabe, anglais ou français.
 *
 *  1. La connaissance est construite à la demande à partir des données
 *     réelles (réglages /admin, contenu éditorial, catalogue digital live)
 *     et mémorisée 2 minutes.
 *  2. Si une clé LLM est configurée (`GEMINI_API_KEY`, `CHAT_API_KEY` ou
 *     `OPENAI_API_KEY` — voir `resolveProvider`), la réponse est générée par
 *     le modèle, ancrée sur un prompt système =
 *     résumé du site + fiches
 *     pertinentes (retrieval par mots-clés, indispensable car le catalogue
 *     peut dépasser 2 000 produits).
 *  3. Sans clé, ou si l'appel échoue / dépasse le délai, on renvoie la
 *     réponse déterministe locale — le visiteur a toujours une réponse.
 *
 * Fournisseurs : uniquement des API « compatible OpenAI Chat Completions »
 * appelées en `fetch` direct (Google Gemini en tête, puis n'importe quel
 * point d'entrée OpenAI compatible). Aucune passerelle de plateforme
 * d'hébergement, aucun SDK fournisseur : la route fonctionne sur Railway avec
 * zéro dépendance npm à un service de déploiement. Aucune clé de passerelle
 * hébergée n'est lue.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Une réponse rédigée par un LLM dépasse facilement les 10 s : on autorise
// 30 s, avec un délai interne plus court (timeout LLM à 18 s) pour que le
// repli local ait le temps de s'exécuter.
export const maxDuration = 30;

const MAX_MESSAGE_CHARS = 1000;
const MAX_HISTORY = 12;
const MAX_OUTPUT_TOKENS = 700;
const LLM_TIMEOUT_MS = 18_000;
const KNOWLEDGE_TTL_MS = 120_000;

const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
// Gemini expose un point d'entrée compatible OpenAI Chat Completions.
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
/** Modèles essayés tour à tour si Google répond 404 (modèle inconnu/retiré). */
const GEMINI_FALLBACK_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-latest"];

/** `models/gemini-2.5-flash` → `gemini-2.5-flash` (forme attendue par l'API OpenAI-compatible). */
function normalizeGeminiModel(model: string): string {
  return model.replace(/^models\//, "");
}

/**
 * Tolère une base URL saisie sans le suffixe `/openai`
 * (ex. `https://generativelanguage.googleapis.com/v1beta`).
 */
function normalizeGeminiBaseUrl(url: string): string {
  const base = url.replace(/\/+$/, "");
  if (/generativelanguage\.googleapis\.com\/v1(beta)?$/.test(base)) return `${base}/openai`;
  return base;
}

const RATE_LIMIT = { prefix: "chat", windowMs: 60_000, max: 20, minIntervalMs: 500 };

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  // Aucune écriture « script » dans la conversation (voir script-guard) :
  // l'historique est fourni par le client, il n'est pas cru sur parole.
  content: z
    .string()
    .trim()
    .min(1)
    .max(MAX_MESSAGE_CHARS * 2)
    .refine((value) => !containsScriptLikeText(value), "Message invalide."),
});

const bodySchema = z
  .object({
    prompt: z
      .string()
      .trim()
      .min(1)
      .max(MAX_MESSAGE_CHARS)
      .refine((value) => !containsScriptLikeText(value), "Message invalide.")
      .optional(),
    messages: z.array(messageSchema).max(MAX_HISTORY * 2).optional(),
    locale: z.enum(["ar", "en", "fr"]).optional(),
  })
  .refine((body) => body.prompt || (body.messages && body.messages.some((m) => m.role === "user")), {
    message: "Un message utilisateur est requis.",
  });

type ChatMessage = z.infer<typeof messageSchema>;

/* ───────────────────────── Connaissance (mémo 2 min) ────────────────────── */

let knowledgeCache: { at: number; value: SiteKnowledge } | null = null;

async function loadKnowledge(): Promise<SiteKnowledge> {
  const now = Date.now();
  // Lecture par requête : l'interrupteur admin doit aussi invalider le résumé
  // de l'assistant, sans attendre l'expiration du cache de deux minutes.
  const site = await getSiteDataCached();
  // Une panne de catalogue signalée entre-temps (par /codes, le cron…)
  // invalide le mémo : l'assistant ne doit plus citer de prix produit.
  if (
    knowledgeCache &&
    now - knowledgeCache.at < KNOWLEDGE_TTL_MS &&
    !digitalCatalogStatus().degraded &&
    knowledgeCache.value.phoneCardPaymentsEnabled === (site.config.fazercards?.phoneCardPaymentsEnabled !== false)
  ) {
    return knowledgeCache.value;
  }
  // Catalogue public partagé (cache `digital-catalog`, 650 s) : pas de relecture
  // Neon à chaque renouvellement du résumé de l'assistant.
  let products: Awaited<ReturnType<typeof getPublicCatalogCached>>["products"] = [];
  let snapshotDegraded = false;
  try {
    const snapshot = await getPublicCatalogCached();
    products = snapshot.products;
    snapshotDegraded = snapshot.degraded;
  } catch (error) {
    // Message brut d'erreur (peut contenir des détails internes / URL) n'est
    // JAMAIS journalisé : log structuré sans message.
    console.error("[/api/chat] catalogue digital indisponible : échec (détail non journalisé)");
  }
  const degraded = snapshotDegraded || digitalCatalogStatus().degraded;
  const value = buildSiteKnowledge({ config: site.config, content: site.content, digitalProducts: products, degraded });
  // Un repli dû à une panne n'est pas mémorisé : dès que la base revient,
  // l'assistant doit le voir immédiatement.
  if (!degraded) knowledgeCache = { at: now, value };
  return value;
}

/* ───────────────────────── Fournisseurs LLM ─────────────────────────────── */

type ProviderName = "gemini" | "chat" | "openai";

interface LlmProvider {
  name: ProviderName;
  model: string;
  run: (system: string, messages: ChatMessage[], signal: AbortSignal) => Promise<string>;
}

/**
 * Fournisseur compatible « OpenAI Chat Completions » (Gemini, DeepSeek,
 * OpenRouter, OpenAI…) : même format de requête, seule l'URL change.
 */
function openAiCompatible(
  name: ProviderName,
  apiKey: string,
  baseUrl: string,
  model: string,
  extra: Record<string, unknown> = {},
  fallbackModels: string[] = [],
): LlmProvider {
  const base = baseUrl.replace(/\/+$/, "");
  // Modèle configuré d'abord, puis les solutions de repli (sans doublon).
  const candidates = [model, ...fallbackModels.filter((m) => m !== model)];

  async function complete(
    candidate: string,
    system: string,
    messages: ChatMessage[],
    signal: AbortSignal,
  ): Promise<string> {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: candidate,
        temperature: 0.3,
        max_tokens: MAX_OUTPUT_TOKENS,
        messages: [{ role: "system", content: system }, ...messages],
        ...extra,
      }),
    });
    if (!response.ok) {
      // Le détail (modèle inconnu, clé refusée, quota…) va dans les logs
      // serveur pour diagnostiquer depuis Railway → Logs.
      const detail = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
      throw new Error(`${name} HTTP ${response.status}${detail ? ` — ${detail}` : ""}`);
    }
    const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = payload.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) throw new Error(`${name}: réponse vide`);
    return text;
  }

  return {
    name,
    model,
    run: async (system, messages, signal) => {
      let lastError: Error | null = null;
      for (const candidate of candidates) {
        try {
          return await complete(candidate, system, messages, signal);
        } catch (error) {
          lastError = error instanceof Error ? error : new Error(String(error));
          // Seul un 404 (modèle introuvable) justifie d'essayer le suivant.
          if (!/ HTTP 404\b/.test(lastError.message) || signal.aborted) throw lastError;
          console.warn(`[/api/chat] modèle « ${candidate} » introuvable (404), essai du suivant`);
        }
      }
      throw lastError ?? new Error(`${name}: aucun modèle disponible`);
    },
  };
}

/**
 * Ordre de priorité (la première clé présente l'emporte) :
 *  1. GEMINI_API_KEY — Google Gemini, point d'entrée compatible OpenAI ;
 *  2. CHAT_API_KEY   — tout fournisseur compatible OpenAI (DeepSeek,
 *                      OpenRouter, Mistral…) via CHAT_BASE_URL / CHAT_MODEL ;
 *  3. OPENAI_API_KEY — clé partagée avec le générateur SEO de l'admin.
 *
 * Il n'y a pas de 4e fournisseur : aucune passerelle IA hébergée par une
 * plateforme et aucun SDK de passerelle ne sont utilisés. Seules les trois
 * clés ci-dessus sont lues.
 */
function resolveProvider(): LlmProvider | null {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return openAiCompatible(
      "gemini",
      geminiKey,
      normalizeGeminiBaseUrl(process.env.GEMINI_BASE_URL?.trim() || GEMINI_BASE_URL),
      normalizeGeminiModel(process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL),
      // Gemini 2.5 « réfléchit » avant de répondre : on limite ce budget
      // pour rester sous le délai d'une fonction serverless.
      { reasoning_effort: "low" },
      GEMINI_FALLBACK_MODELS,
    );
  }

  const chatKey = process.env.CHAT_API_KEY?.trim();
  if (chatKey) {
    return openAiCompatible(
      "chat",
      chatKey,
      process.env.CHAT_BASE_URL?.trim() || "https://api.openai.com/v1",
      process.env.CHAT_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    );
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    return openAiCompatible(
      "openai",
      openaiKey,
      process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1",
      process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    );
  }
  return null;
}

/* ───────────────────────── Handler ──────────────────────────────────────── */

function json(body: unknown, init?: ResponseInit): Response {
  return Response.json(body, { ...init, headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) } });
}

/**
 * Diagnostic public sans secret : quel fournisseur l'assistant utilise-t-il
 * sur ce déploiement ? (`provider: null` = mode local). Permet de vérifier
 * en une visite que la clé est bien lue par la production.
 */
export async function GET(): Promise<Response> {
  const provider = resolveProvider();
  return json({
    assistant: "ok",
    provider: provider?.name ?? null,
    model: provider?.model ?? null,
    mode: provider ? "llm" : "local",
  });
}

export async function POST(req: Request): Promise<Response> {
  if (!enforceSameOrigin(req)) {
    return json({ error: "Origine non autorisée." }, { status: 403 });
  }
  const limit = checkRateLimit(RATE_LIMIT, req);
  if (!limit.allow) {
    return json(
      { error: "Trop de requêtes, réessayez dans un instant." },
      { status: 429, headers: { "Retry-After": String(Math.max(1, limit.retryAfterSec)) } },
    );
  }

  const raw: unknown = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: "Requête invalide : « prompt » ou « messages » requis." }, { status: 400 });
  }

  // Historique borné : les derniers échanges, terminés par la question courante.
  const history: ChatMessage[] = (parsed.data.messages ?? []).slice(-MAX_HISTORY * 2);
  if (parsed.data.prompt) {
    if (history.at(-1)?.role === "user") history.pop();
    history.push({ role: "user", content: parsed.data.prompt });
  }
  while (history.length > 0 && history[0].role !== "user") history.shift();
  const current = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
  if (!current) {
    return json({ error: "Requête invalide : question vide." }, { status: 400 });
  }

  const uiLocale: AssistantLang = parsed.data.locale ?? "en";
  const lang = detectLanguage(current, uiLocale);

  let knowledge: SiteKnowledge;
  try {
    knowledge = await loadKnowledge();
  } catch (error) {
    // Message brut d'erreur n'est JAMAIS journalisé : log structuré sans message.
    console.error("[/api/chat] connaissance du site indisponible : échec (détail non journalisé)");
    return json({ error: "Assistant temporairement indisponible." }, { status: 503 });
  }

  const local = answerLocally(knowledge, current, lang);
  const provider = resolveProvider();
  if (!provider) {
    return json({ ...local, provider: null } satisfies AssistantReply & { provider: null });
  }

  const userQueries = history.filter((m) => m.role === "user").map((m) => m.content).slice(-3);
  const system = buildSystemPrompt(knowledge, userQueries, lang);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  try {
    const text = (await provider.run(system, history, controller.signal)).trim();
    if (!text) throw new Error("réponse vide");
    const actions = actionsFromText(text, knowledge, lang);
    const reply: AssistantReply = {
      text,
      actions: actions.length > 0 ? actions : local.actions.slice(0, 1),
      suggestions: local.suggestions.length > 0 ? local.suggestions : starterSuggestions(lang).slice(0, 4),
      mode: "llm",
    };
    return json({ ...reply, provider: provider.name });
  } catch (error) {
    // Détail côté serveur uniquement ; le visiteur reçoit la réponse locale
    // sans aucun détail interne (pas de message LLM/passerelle exposé).
    // Le message brut de l'erreur LLM (peut contenir URL interne, clé,
    // détail réseau) n'est JAMAIS journalisé : seul le type (timeout /
    // erreur) et le provider sont conservés.
    const isTimeout = error instanceof Error && error.name === "AbortError";
    console.error(
      `[/api/chat] échec LLM (${provider.name}, ${provider.model}) : ${isTimeout ? "timeout" : "erreur"} (détail non journalisé)`,
    );
    return json({ ...local, provider: provider.name, fallback: "llm_error" });
  } finally {
    clearTimeout(timer);
  }
}
