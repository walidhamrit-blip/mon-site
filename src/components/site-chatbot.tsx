"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { LocalizedLink as Link } from "@/components/localized-link";
import { AnimatePresence, m } from "framer-motion";
import { ArrowRight, RotateCcw, Send, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useSiteConfig } from "@/components/site-provider";
import { whatsappLink } from "@/lib/utils";
import { WhatsAppEnquiry } from "@/components/whatsapp-enquiry";
import {
  buildChatNodes,
  matchChatNode,
  FALLBACK_NODE,
  START_NODES,
} from "@/lib/chatbot";

interface ChatAction {
  label: string;
  href: string;
  external?: boolean;
}

interface Message {
  key: number;
  role: "bot" | "user";
  text: string;
  actions?: ChatAction[];
}

/** Puce proposée : soit un nœud local (id), soit une question libre. */
interface Suggestion {
  label: string;
  nodeId?: string;
}

interface ChatApiReply {
  text: string;
  actions?: ChatAction[];
  suggestions?: string[];
  mode?: "local" | "llm";
}

const MAX_INPUT_CHARS = 500;
const MAX_HISTORY_MESSAGES = 12;

/**
 * Avatar Einstein du assistant : badge circulaire (Einstein au casque
 * IA, ampoule, ADN, atome). L'image est affichée telle quelle, sans
 * calque de teinte, pour préserver ses couleurs d'origine ; seul
 * l'anneau autour du lanceur suit la palette du thème actif.
 * Source 192 px pour rester net sur les écrans retina (2x).
 */
function EinsteinAvatar({
  className = "",
  imgClassName = "",
}: {
  className?: string;
  imgClassName?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`isolate relative block overflow-hidden rounded-full bg-[var(--secondary)] ${className}`}
    >
      <Image
        src="/chatbot/einstein-192.webp"
        alt=""
        width={96}
        height={96}
        loading="eager"
        decoding="async"
        className={`h-full w-full object-cover ${imgClassName}`}
      />
    </span>
  );
}

/**
 * Assistant du site : il répond à toutes les questions sur le contenu du
 * site (formules, paiement, abonnements, services, codes digitaux,
 * portfolio, secteurs, comparatifs, blog, conditions, contact…).
 *
 * Les questions sont envoyées à `/api/chat`, qui s'appuie sur l'index
 * complet du site (voir src/lib/site-assistant.ts) et, si une clé est
 * configurée, sur un LLM ancré sur ces données. Hors ligne ou en cas
 * d'erreur réseau, l'arbre local (src/lib/chatbot.ts) prend le relais.
 */
export function SiteChatbot({ initialOpen = false, onReady }: { initialOpen?: boolean; onReady?: () => void }) {
  const { locale } = useI18n();
  const [initialOpenForFirstLocale, setInitialOpenForFirstLocale] = useState(initialOpen);
  useEffect(() => {
    onReady?.();
    setInitialOpenForFirstLocale(false);
  }, [onReady]);
  // La conversation repart de zéro au changement de langue, comme avant.
  return <ChatShell key={locale} initialOpen={initialOpenForFirstLocale} />;
}

function ChatShell({ initialOpen }: { initialOpen: boolean }) {
  const siteConfig = useSiteConfig();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [open, setOpen] = useState(initialOpen);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [messages, setMessages] = useState<Message[]>(() => [
    {
      key: 0,
      role: "bot",
        text:
          locale === "ar"
            ? "مرحبًا 👋 أنا مساعد نخبة. اسألني أي شيء عن الموقع: الأسعار، الدفع، الاشتراكات، الخدمات، متجر الأكواد، بطاقات الهدايا، مفاتيح الألعاب والبرامج، معرض الأعمال، الشروط… أو اختر سؤالًا."
            : "Hi 👋 I'm the Nukhba assistant. Ask me anything about the site: pricing, payment, subscriptions, services, the codes store, gift cards, game & software keys, portfolio, terms… or pick a question.",
    },
  ]);
  const [online, setOnline] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const [bubble, setBubble] = useState(false);
  // Le visiteur a-t-il déjà ouvert l'assistant ? La bulle d'accueil
  // n'a plus lieu d'être après une première ouverture.
  const openedOnce = useRef(initialOpen);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const nextKey = useRef(1);

  const nodes = useMemo(
    () =>
      buildChatNodes({
        locale,
        plans: siteConfig.pricing.plans,
        currency: siteConfig.pricing.currency,
        currencyEn: siteConfig.pricing.currencyEn,
        whatsappHref: whatsappLink(
          siteConfig.whatsapp,
          ar
            ? "مرحبا نخبة 👋 لدي سؤال حول موقع لنشاطي."
            : "Hello Nukhba 👋 I have a question about a website for my business.",
        ),
        reservationUsd: siteConfig.reservation?.depositUsd ?? 1,
        hours: ar ? siteConfig.hours : siteConfig.hoursEn,
        phone: siteConfig.phone,
        email: siteConfig.email,
        address: ar ? siteConfig.address : siteConfig.addressEn,
        services: siteConfig.standaloneServices,
      }),
    [locale, siteConfig, ar],
  );

  const startSuggestions = useCallback(
    (): Suggestion[] =>
      START_NODES.filter((id) => nodes[id]).map((id) => ({ label: nodes[id].label, nodeId: id })),
    [nodes],
  );

  const [suggestions, setSuggestions] = useState<Suggestion[]>(() => startSuggestions());

  // Annule une requête en cours au démontage (changement de langue…).
  useEffect(() => () => abortRef.current?.abort(), []);

  // Garde le dernier message visible.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);

  // Échap ferme l'assistant.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Bulle d'accueil : une seule fois par session, fermable, sans boucle.
  // Dès que le visiteur ouvre l'assistant ou ferme la bulle, elle ne
  // revient plus pendant cette session.
  useEffect(() => {
    if (open || openedOnce.current) return;
    let greeted = false;
    try {
      greeted = window.sessionStorage.getItem("nukhba-chat-greeted") === "1";
    } catch {
      greeted = false;
    }
    if (greeted) return;
    let hide: number | undefined;
    const first = window.setTimeout(() => {
      setBubble(true);
      hide = window.setTimeout(() => setBubble(false), 9000);
    }, 1600);
    return () => {
      window.clearTimeout(first);
      if (hide) window.clearTimeout(hide);
    };
  }, [open]);

  const dismissBubble = () => {
    setBubble(false);
    openedOnce.current = true;
    try {
      window.sessionStorage.setItem("nukhba-chat-greeted", "1");
    } catch {
      // Session storage indisponible : la bulle ne reviendra pas après ouverture.
    }
  };

  // Quand l'assistant est ouvert, les autres flotteurs ne concurrencent pas
  // la conversation en cours.
  useEffect(() => {
    if (open) document.documentElement.setAttribute("data-chatbot", "open");
    else document.documentElement.removeAttribute("data-chatbot");
    return () => document.documentElement.removeAttribute("data-chatbot");
  }, [open]);

  const pushBot = (text: string, actions?: ChatAction[]) => {
    setMessages((prev) => [...prev, { key: nextKey.current++, role: "bot", text, actions }]);
  };

  /** Réponse locale immédiate (puce cliquée ou repli hors ligne). */
  const answerLocal = (nodeId: string) => {
    const node = nodes[nodeId] ?? nodes[FALLBACK_NODE];
    if (!node) return;
    setTyping(true);
    window.setTimeout(() => {
      setTyping(false);
      pushBot(node.answer, node.action ? [node.action] : undefined);
      setSuggestions(
        node.followUps.filter((id) => nodes[id]).map((id) => ({ label: nodes[id].label, nodeId: id })),
      );
    }, 380);
  };

  /** Question libre : `/api/chat` (site complet), repli local si échec. */
  const ask = async (question: string, fallbackNodeId?: string) => {
    const history = messages
      .filter((m) => m.key !== 0)
      .slice(-MAX_HISTORY_MESSAGES)
      .map((m) => ({ role: m.role === "bot" ? "assistant" : "user", content: m.text }));
    setMessages((prev) => [...prev, { key: nextKey.current++, role: "user", text: question }]);
    setSuggestions([]);
    setTyping(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 25_000);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale,
          messages: [...history, { role: "user", content: question }],
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const reply = (await response.json()) as ChatApiReply;
      if (!reply || typeof reply.text !== "string" || !reply.text.trim()) throw new Error("empty");
      setOnline(true);
      setTyping(false);
      pushBot(reply.text, reply.actions?.slice(0, 3));
      setSuggestions(
        (reply.suggestions ?? []).slice(0, 4).map((label) => ({ label })),
      );
    } catch (error) {
      if (controller.signal.aborted && abortRef.current !== controller) return; // remplacé
      if (error instanceof Error && error.name !== "AbortError") setOnline(false);
      setTyping(false);
      answerLocal(fallbackNodeId ?? matchChatNode(question, nodes));
    } finally {
      window.clearTimeout(timer);
    }
  };

  const pick = (suggestion: Suggestion) => {
    // En ligne, toutes les puces passent par l'assistant complet (même
    // comportement qu'une question tapée) ; hors ligne, réponse locale.
    if (suggestion.nodeId && !online) {
      setMessages((prev) => [...prev, { key: nextKey.current++, role: "user", text: suggestion.label }]);
      setSuggestions([]);
      answerLocal(suggestion.nodeId);
    } else {
      void ask(suggestion.label, suggestion.nodeId);
    }
  };

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const value = input.trim();
    if (!value || typing) return;
    setInput("");
    void ask(value);
  };

  const restart = () => {
    abortRef.current?.abort();
    setMessages([
      {
        key: 0,
        role: "bot",
        text: ar
          ? "هيا بنا من جديد — اسأل أي شيء عن الموقع أو اختر سؤالًا:"
          : "Let's start again — ask anything about the site or pick a question:",
      },
    ]);
    setSuggestions(startSuggestions());
    setTyping(false);
    setInput("");
  };

  return (
    <div
      className={`site-chatbot fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] end-4 z-[70] flex flex-col items-end gap-2 sm:end-5 print:hidden ${
        open ? "max-sm:inset-x-3 max-sm:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:items-stretch" : ""
      }`}
    >
      <AnimatePresence>
        {open && (
          <m.section
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            role="dialog"
            aria-label={ar ? "مساعد نخبة" : "Nukhba assistant"}
            dir={ar ? "rtl" : "ltr"}
            className="mb-1 flex max-h-[calc(100dvh-var(--public-header-height,68px)-1.25rem-env(safe-area-inset-bottom))] w-full flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-[0_18px_45px_rgba(0,0,0,0.18)] sm:max-h-[min(560px,calc(100dvh-10rem))] sm:w-[calc(100vw-2rem)] sm:max-w-[360px]"
          >
            {/* En-tête */}
            <header className="flex shrink-0 items-center gap-2.5 border-b border-[var(--border)] bg-[var(--primary)] px-3 py-2.5 text-[var(--primary-foreground)]">
              <EinsteinAvatar className="h-9 w-9 shrink-0 ring-2 ring-[var(--accent)]" />
              <div className="min-w-0 flex-1 leading-tight">
                <div className="text-[13px] font-black">
                  {ar ? "مساعد نخبة" : "Nukhba assistant"}
                </div>
                <div className="flex items-center gap-1 text-[12px] opacity-80">
                  <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-emerald-400" : "bg-amber-400"}`} />
                  {online
                    ? ar ? "يجيب عن كل محتوى الموقع" : "Answers about the whole site"
                    : ar ? "وضع غير متصل — إجابات أساسية" : "Offline — basic answers"}
                </div>
              </div>
              <button
                type="button"
                onClick={restart}
                title={ar ? "إعادة البدء" : "Restart"}
                aria-label={ar ? "إعادة البدء" : "Restart"}
                className="grid h-11 w-11 place-items-center rounded-full opacity-70 hover:opacity-100 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={ar ? "إغلاق" : "Close"}
                className="grid h-11 w-11 place-items-center rounded-full opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </header>

            {/* Conversation */}
            <div
              ref={listRef}
              className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-3 sm:max-h-[min(52vh,360px)]"
              aria-live="polite"
            >
              {messages.map((message, messageIndex) =>
                message.role === "bot" ? (
                  <div key={message.key} className="flex items-end gap-1.5">
                    <EinsteinAvatar className="h-6 w-6 shrink-0" />
                    <div className="min-w-0 space-y-1.5">
                      <div className="max-w-[92%] whitespace-pre-line rounded-2xl rounded-ss-sm bg-[var(--secondary)] px-3 py-2 text-[12.5px] leading-5">
                        {message.text}
                      </div>
                      {message.actions && message.actions.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {message.actions.map((action) =>
                            action.external && /^https:\/\/wa\.me\//i.test(action.href) ? (
                              <WhatsAppEnquiry
                                key={action.href + action.label}
                                source="chatbot"
                                initialSubject={messages.slice(0, messageIndex).reverse().find((item) => item.role === "user")?.text ?? ""}
                                className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-black text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] transition-colors"
                              >
                                {action.label}
                                <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
                              </WhatsAppEnquiry>
                            ) : action.external ? (
                              <a
                                key={action.href + action.label}
                                href={action.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-black text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] transition-colors"
                              >
                                {action.label}
                                <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
                              </a>
                            ) : (
                              <Link
                                key={action.href + action.label}
                                href={action.href}
                                onClick={() => setOpen(false)}
                                className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-black text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] transition-colors"
                              >
                                {action.label}
                                <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
                              </Link>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div key={message.key} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-se-sm bg-[var(--primary)] px-3 py-2 text-[12.5px] leading-5 text-[var(--primary-foreground)]">
                      {message.text}
                    </div>
                  </div>
                ),
              )}

              {typing && (
                <div className="flex items-end gap-1.5">
                  <EinsteinAvatar className="h-6 w-6 shrink-0" />
                  <div className="flex w-14 items-center justify-center gap-1 rounded-2xl bg-[var(--secondary)] px-3 py-2.5">
                    {[0, 150, 300].map((delay) => (
                      <span
                        key={delay}
                        className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--muted-foreground)]"
                        style={{ animationDelay: `${delay}ms` }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Questions proposées */}
            {suggestions.length > 0 && !typing && (
              <div className="flex max-h-[104px] shrink-0 flex-wrap gap-1.5 overflow-y-auto border-t border-[var(--border)] px-3 pb-2.5 pt-2">
                {suggestions.map((suggestion) => (
                  <button
                    key={(suggestion.nodeId ?? "q:") + suggestion.label}
                    type="button"
                    onClick={() => pick(suggestion)}
                    className="min-h-9 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[11.5px] font-semibold hover:border-[var(--accent)] hover:bg-[var(--accent)]/10 transition-colors cursor-pointer"
                  >
                    {suggestion.label}
                  </button>
                ))}
              </div>
            )}

            {/* Saisie libre */}
            <form
              onSubmit={send}
              className="flex shrink-0 items-center gap-1.5 border-t border-[var(--border)] px-2.5 py-2"
            >
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={ar ? "اسأل سؤالك…" : "Ask your question…"}
                aria-label={ar ? "اكتب سؤالك" : "Type your question"}
                maxLength={MAX_INPUT_CHARS}
                name="question"
                autoComplete="off"
                /* Le champ reste actif pendant la réponse (le focus n'est pas
                   perdu) : c'est `send` et le bouton qui bloquent l'envoi. */
                className="h-11 min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--secondary)]/50 px-3 text-[13px] focus:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              />
              <button
                type="submit"
                aria-label={ar ? "إرسال" : "Send"}
                disabled={typing || input.trim().length === 0}
                className="disabled:opacity-50 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              >
                <Send className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              </button>
            </form>
          </m.section>
        )}
      </AnimatePresence>

      {/* Lanceur — avatar Einstein flottant : lévitation douce, halo
          aux couleurs du thème, dandinement au survol et bulle d'accueil
          unique (fermable, sans boucle). */}
      <div className={`relative ${open ? "max-sm:hidden" : "chatbot-float"}`}>
        {!open && (
          <span
            aria-hidden="true"
            className="chatbot-halo pointer-events-none absolute inset-0 rounded-full"
          />
        )}

        {/* Bulle d'accueil */}
        <AnimatePresence>
          {bubble && !open && (
            <m.div
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="absolute bottom-2 end-[calc(100%+10px)] flex max-w-[calc(100vw-6rem)] items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--popover)] py-1 pe-1 ps-3 text-[12px] font-bold text-[var(--popover-foreground)] shadow-[0_10px_25px_rgba(0,0,0,0.18)]"
            >
              <span className="truncate">{ar ? "مرحبًا 👋 عندك سؤال؟" : "Hi 👋 Got a question?"}</span>
              <button
                type="button"
                onClick={dismissBubble}
                aria-label={ar ? "إغلاق رسالة الترحيب" : "Dismiss welcome message"}
                className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </m.div>
          )}
        </AnimatePresence>

        <button
          type="button"
          onClick={() => {
            setOpen((v) => {
              if (!v) {
                openedOnce.current = true;
                try {
                  window.sessionStorage.setItem("nukhba-chat-greeted", "1");
                } catch {
                  // ignore
                }
                if (typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches) {
                  window.setTimeout(() => inputRef.current?.focus(), 120);
                }
              }
              return !v;
            });
            setBubble(false);
          }}
          aria-expanded={open}
          aria-label={ar ? "افتح مساعد نخبة" : "Open the Nukhba assistant"}
          className="group relative block h-14 w-14 cursor-pointer overflow-hidden rounded-full bg-[var(--secondary)] shadow-[0_8px_24px_rgba(0,0,0,0.25)] ring-2 ring-[var(--accent)] transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
        >
          <EinsteinAvatar
            className="chatbot-wiggle h-full w-full"
            imgClassName="transition-transform duration-200 group-hover:scale-110"
          />
          {open && (
            <span
              aria-hidden="true"
              className="absolute inset-0 bg-[var(--background)]/45"
            />
          )}
          <span className="absolute -top-1 -end-1 grid h-5 w-5 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] ring-2 ring-[var(--background)]">
            {open ? (
              <X className="h-3 w-3" aria-hidden="true" />
            ) : (
              <span className="text-[10px] font-black">?</span>
            )}
          </span>
        </button>
      </div>
    </div>
  );
}
