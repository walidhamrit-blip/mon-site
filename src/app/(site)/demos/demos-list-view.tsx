"use client";

import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Heart } from "lucide-react";
import { Price } from "@/components/price";
import { ProjectPreview } from "@/components/project-preview";
import { useI18n } from "@/lib/i18n";
import type { DemoClassification } from "@/lib/classification";
import type { Demo } from "@/lib/site-types";
import { DemosBrowser } from "./demos-browser";
import { useDemosCopy } from "./demos-copy";

export interface DemosListEntry {
  demo: Demo;
  classification: DemoClassification | null;
}

/**
 * Vue liste du prototype : lignes numérotées, aperçu flottant qui suit le
 * pointeur sur grand écran. Le prix et le favori restent ceux du catalogue
 * réel ; la miniature des écrans étroits est la capture du projet.
 */
export function DemosListView({
  entries,
  favs,
  onToggleFav,
  onOpen,
}: {
  entries: DemosListEntry[];
  favs: string[];
  onToggleFav: (slug: string) => void;
  onOpen: (demo: Demo) => void;
}) {
  const t = useDemosCopy();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [hover, setHover] = useState<Demo | null>(null);
  const floating = useRef<HTMLDivElement>(null);

  const follow = (event: PointerEvent) => {
    const el = floating.current;
    if (!el) return;
    const x = Math.max(12, Math.min(event.clientX + 24, window.innerWidth - 390));
    el.style.transform = `translate3d(${x}px, ${Math.max(12, event.clientY - 120)}px, 0)`;
  };

  return (
    <>
      <ul
        className="mt-4 border-t border-[var(--line)]"
        onPointerMove={follow}
        onPointerLeave={() => setHover(null)}
      >
        {entries.map(({ demo, classification }, i) => {
          const title = ar ? demo.title : demo.titleEn;
          const sector = ar ? demo.sectorAr : demo.sectorEn;
          const fav = favs.includes(demo.slug);
          return (
            <li
              key={demo.slug}
              className="dmx-row"
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setHover(demo);
              }}
            >
              <button
                type="button"
                className="dmx-row-main"
                onClick={() => onOpen(demo)}
                aria-label={`${t.preview}: ${title}`}
              >
                <span className="dmx-picker-fill" aria-hidden="true" />
                <span className="svx-label svx-num hidden w-7 opacity-60 sm:block">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="dmx-row-thumb" aria-hidden="true">
                  <ProjectPreview demo={demo} />
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className="svx-display block"
                    style={
                      {
                        "--size": "clamp(17px,2.2vw,32px)",
                        "--size-ar": "clamp(16px,2vw,29px)",
                      } as CSSProperties
                    }
                  >
                    {title}
                  </span>
                  <span className="svx-label block opacity-60">{sector}</span>
                </span>
                <span className="shrink-0 text-end">
                  {classification?.totalPriceUsd != null ? (
                    <bdi className="text-sm font-black text-[var(--svx-signal)]" dir="ltr">
                      <Price usd={classification.totalPriceUsd} compact />
                    </bdi>
                  ) : (
                    <span className="svx-label opacity-70">{t.onRequest}</span>
                  )}
                </span>
              </button>
              <button
                type="button"
                className={`dmx-fav ${fav ? "is-on" : ""}`}
                aria-pressed={fav}
                aria-label={fav ? t.unsave : t.save}
                title={fav ? t.unsave : t.save}
                onClick={() => onToggleFav(demo.slug)}
              >
                <Heart
                  className="h-[18px] w-[18px]"
                  fill={fav ? "currentColor" : "none"}
                  aria-hidden="true"
                />
              </button>
            </li>
          );
        })}
      </ul>

      <div
        ref={floating}
        className="dmx-floating"
        data-show={hover || undefined}
        aria-hidden="true"
      >
        {hover && <DemosBrowser demo={hover} eager />}
      </div>
    </>
  );
}
