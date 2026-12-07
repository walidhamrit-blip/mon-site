"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import Image from "next/image";
import { useI18n } from "@/lib/i18n";
import { WhatsAppFloat } from "@/components/whatsapp-float";
import { BackToTop } from "@/components/back-to-top";

/**
 * L'assistant (567 lignes + moteur de conversation de 350 lignes) est chargé
 * à la demande : il n'est nécessaire qu'quand le visiteur l'ouvre, pas pour
 * rendre la page. `next/dynamic` le sort du JS initial de toutes les pages
 * (point 2 : réduction du JS initial) — il n'est pas essentielle au SSR,
 * d'où `ssr: false`.
 */
const SiteChatbot = dynamic(
  () => import("@/components/site-chatbot").then((mod) => mod.SiteChatbot),
  { ssr: false },
);

/**
 * Les widgets flottants restent hors du flux, mais dans un repère
 * d'accessibilité explicite (complémentaire) plutôt qu'isolés
 * du plan de page.
 */
export function FloatingWidgets() {
  const { locale } = useI18n();
  const ar = locale === "ar";
  return (
    <div role="complementary" aria-label={ar ? "أدوات مساعدة عائمة" : "Floating help tools"}>
      <WhatsAppFloat />
      <DeferredSiteChatbot />
      <BackToTop />
    </div>
  );
}


/** The assistant's heavy conversation UI and animation code load only after an explicit click. */
function DeferredSiteChatbot() {
  const [loaded, setLoaded] = useState(false);
  const { locale } = useI18n();
  const ar = locale === "ar";

  if (loaded) return <SiteChatbot initialOpen />;

  return (
    <div className="site-chatbot fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] end-4 z-[70] flex flex-col items-end gap-2 print:hidden sm:end-5">
      <span aria-hidden="true" className="chatbot-halo pointer-events-none absolute inset-0 rounded-full" />
      <button
        type="button"
        onClick={() => setLoaded(true)}
        aria-expanded={false}
        aria-label={ar ? "افتح مساعد نخبة" : "Open the Nukhba assistant"}
        className="group relative block h-14 w-14 cursor-pointer overflow-hidden rounded-full bg-[var(--secondary)] shadow-[0_8px_24px_rgba(0,0,0,0.25)] ring-2 ring-[var(--accent)] transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
      >
        <Image
          src="/chatbot/einstein-192.webp"
          alt=""
          width={96}
          height={96}
          loading="lazy"
          decoding="async"
          className="chatbot-wiggle h-full w-full rounded-full object-cover"
        />
        <span className="absolute -top-1 -end-1 grid h-5 w-5 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] ring-2 ring-[var(--background)]">
          <span className="text-[10px] font-black">?</span>
        </span>
      </button>
    </div>
  );
}
