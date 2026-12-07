"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useI18n } from "@/lib/i18n";
import { WhatsAppFloat } from "@/components/whatsapp-float";
import { BackToTop } from "@/components/back-to-top";

// Le moteur de conversation et Framer Motion ne sont téléchargés qu'au premier clic.
const SiteChatbot = dynamic(
  () => import("@/components/site-chatbot").then((mod) => mod.SiteChatbot),
  { ssr: false },
);

export function FloatingWidgets() {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [chatRequested, setChatRequested] = useState(false);
  const [chatReady, setChatReady] = useState(false);
  const [bubble, setBubble] = useState(false);

  // Conserve le message de bienvenue sans charger le moteur du chat.
  useEffect(() => {
    let greeted = false;
    try {
      greeted = window.sessionStorage.getItem("nukhba-chat-greeted") === "1";
    } catch {
      greeted = false;
    }
    if (greeted) return;
    let hide: number | undefined;
    const show = window.setTimeout(() => {
      setBubble(true);
      hide = window.setTimeout(() => setBubble(false), 9000);
    }, 1600);
    return () => {
      window.clearTimeout(show);
      if (hide) window.clearTimeout(hide);
    };
  }, []);

  const requestChat = useCallback(() => {
    setBubble(false);
    try {
      window.sessionStorage.setItem("nukhba-chat-greeted", "1");
    } catch {
      // Le chat reste disponible si le stockage de session est bloqué.
    }
    setChatRequested(true);
  }, []);

  const dismissBubble = useCallback(() => {
    setBubble(false);
    try {
      window.sessionStorage.setItem("nukhba-chat-greeted", "1");
    } catch {
      // Le stockage de session est facultatif.
    }
  }, []);

  const markChatReady = useCallback(() => setChatReady(true), []);

  return (
    <div role="complementary" aria-label={ar ? "أدوات مساعدة عائمة" : "Floating help tools"}>
      <WhatsAppFloat />
      {!chatReady && (
        <div className="relative chatbot-float">
          {bubble && !chatRequested && (
            <div className="absolute bottom-2 end-[calc(100%+10px)] flex max-w-[calc(100vw-6rem)] items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--popover)] py-1 pe-1 ps-3 text-[12px] font-bold text-[var(--popover-foreground)] shadow-[0_10px_25px_rgba(0,0,0,0.18)]">
              <span className="truncate">{ar ? "مرحبًا 👋 عندك سؤال؟" : "Hi 👋 Got a question?"}</span>
              <button
                type="button"
                onClick={dismissBubble}
                aria-label={ar ? "إغلاق رسالة الترحيب" : "Dismiss welcome message"}
                className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)]"
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
          )}
          <span aria-hidden="true" className="chatbot-halo pointer-events-none absolute inset-0 rounded-full" />
          <button
            type="button"
            onClick={requestChat}
            disabled={chatRequested}
            aria-busy={chatRequested && !chatReady}
            aria-expanded={chatRequested}
            aria-label={chatRequested
              ? ar ? "جارٍ فتح مساعد نخبة" : "Opening the Nukhba assistant"
              : ar ? "افتح مساعد نخبة" : "Open the Nukhba assistant"}
            className="group relative block h-14 w-14 cursor-pointer overflow-hidden rounded-full bg-[var(--secondary)] shadow-[0_8px_24px_rgba(0,0,0,0.25)] ring-2 ring-[var(--accent)] transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-[var(--ring)] disabled:cursor-wait"
          >
            <Image
              src="/chatbot/einstein-192.webp"
              alt=""
              width={96}
              height={96}
              loading="lazy"
              decoding="async"
              className="chatbot-wiggle h-full w-full object-cover transition-transform duration-200 group-hover:scale-110"
            />
            <span className="absolute -top-1 -end-1 grid h-5 w-5 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] ring-2 ring-[var(--background)]">
              <span className="text-[10px] font-black">?</span>
            </span>
          </button>
        </div>
      )}
      {chatRequested && <SiteChatbot initialOpen={!chatReady} onReady={markChatReady} />}
      <BackToTop />
    </div>
  );
}
