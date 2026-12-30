"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useReducedMotion } from "framer-motion";
import { Eye, ArrowUpRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useElementInView } from "@/lib/use-element-in-view";
import { whatsappLink } from "@/lib/utils";
import { useSiteConfig } from "@/components/site-provider";
import type { Demo } from "@/lib/site-types";
import { DisplayTitle, Eyebrow, Pill, delay } from "@/components/services-experience/ui";
import { DemosBrowser } from "./demos-browser";
import { useDemosCopy } from "./demos-copy";

const ROTATE_MS = 6000;
const RESUME_MS = 12000;

function isRealUrl(url?: string): boolean {
  return Boolean(url && url !== "#" && /^https?:\/\//i.test(url.trim()));
}

/**
 * Section « Derniers » du prototype : accordéon des projets les plus
 * récents (même tri que le catalogue), défilement automatique suspendu au
 * survol, au focus, hors écran, en mouvement réduit — et repris 12s après
 * une navigation manuelle, comme le carrousel des autres pages.
 */
export function DemosLatest({
  demos,
  onOpen,
}: {
  demos: Demo[];
  onOpen: (demo: Demo) => void;
}) {
  const t = useDemosCopy();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const config = useSiteConfig();
  const reducedMotion = useReducedMotion();
  const { ref, inView } = useElementInView<HTMLDivElement>(0.2);

  const [index, setIndex] = useState(0);
  const [hover, setHover] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const [held, setHeld] = useState(false);
  const count = demos.length;
  const current = count === 0 ? 0 : index % count;
  const demo = demos[current];
  const running =
    count > 1 && !held && !hover && !focusWithin && !reducedMotion && inView;

  useEffect(() => {
    if (!running || count < 2) return;
    const timer = window.setTimeout(
      () => setIndex((value) => (value + 1) % count),
      ROTATE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [running, count, current]);

  // Reprise automatique après une pause manuelle (même contrat que
  // DemoCarousel : seul un choix explicite met le défilement en pause,
  // et il reprend après RESUME_MS d'inactivité).
  const resumeTimer = useRef<number | null>(null);
  const hold = useCallback(() => {
    setHeld(true);
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => {
      resumeTimer.current = null;
      setHeld(false);
    }, RESUME_MS);
  }, []);
  useEffect(
    () => () => {
      if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
    },
    [],
  );

  if (!demo) return null;
  const title = ar ? demo.title : demo.titleEn;
  const sector = ar ? demo.sectorAr : demo.sectorEn;
  const features = ar ? demo.features : demo.featuresEn;
  const live = isRealUrl(demo.previewUrl);

  return (
    <section
      className="svx-sec svx-sheet"
      data-tone="deep"
      id="latest"
      aria-labelledby="latest-title"
    >
      <div className="svx-wrap">
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
          <div>
            <Eyebrow>{t.latestEyebrow}</Eyebrow>
            <div className="mt-5">
              <DisplayTitle id="latest-title" size="giant" lines={t.latestTitle} />
            </div>
          </div>
          <p className="svx-lead" data-reveal="" style={delay(150)}>
            {t.latestNote}
          </p>
        </div>

        <div
          ref={ref}
          className="mt-14 grid items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
          onPointerEnter={() => setHover(true)}
          onPointerLeave={() => setHover(false)}
          onFocusCapture={() => setFocusWithin(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocusWithin(false);
          }}
        >
          <ul className="order-2 border-t border-[var(--line)] lg:order-1">
            {demos.map((item, k) => {
              const itemTitle = ar ? item.title : item.titleEn;
              const active = k === current;
              return (
                <li key={item.slug} className={`dmx-picker ${active ? "is-active" : ""}`}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setIndex(k);
                      hold();
                    }}
                  >
                    <span className="dmx-picker-fill" aria-hidden="true" />
                    <span className="svx-label svx-num w-7 opacity-70">
                      {String(k + 1).padStart(2, "0")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="svx-display dmx-picker-name">
                        {itemTitle.split(" — ")[0]}
                      </span>
                      <span className="svx-label block opacity-60">
                        {ar ? item.sectorAr : item.sectorEn}
                      </span>
                    </span>
                    {active && running && <span className="dmx-picker-timer" key={current} />}
                  </button>
                </li>
              );
            })}
          </ul>

          <div
            className="dmx-stage order-1 lg:sticky lg:top-32 lg:order-2"
            style={{ "--dmx-c": demo.color || undefined } as CSSProperties}
          >
            <button
              type="button"
              className="dmx-stage-visual"
              key={demo.slug}
              onClick={() => onOpen(demo)}
              aria-label={`${t.preview}: ${title}`}
            >
              <DemosBrowser demo={demo} eager={current === 0}>
                <span className="dmx-card-veil" aria-hidden="true">
                  <span className="dmx-card-pill">
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    {t.preview}
                  </span>
                </span>
              </DemosBrowser>
            </button>
            <div className="flex flex-col gap-5 pt-6" key={`${demo.slug}-text`}>
              <h3 className="svx-display dmx-rise" style={{ "--size": "clamp(22px,2.4vw,34px)", "--size-ar": "clamp(21px,2.2vw,32px)" } as CSSProperties}>
                {title}
              </h3>
              <p className="svx-label opacity-60">{sector}</p>
              <ul className="flex flex-wrap gap-2">
                {features.map((f, k) => (
                  <li
                    key={f}
                    className="dmx-chip-static dmx-rise"
                    style={{ "--d": `${k * 0.06}s` } as CSSProperties}
                  >
                    {f}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  className="svx-btn svx-btn--signal svx-btn--small"
                  onClick={() => onOpen(demo)}
                >
                  <span>{t.preview}</span>
                  <span className="svx-btn-chip">
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  </span>
                </button>
                {live && (
                  <a
                    className="svx-btn svx-btn--ghost svx-btn--small"
                    href={demo.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>{t.visit}</span>
                    <span className="svx-btn-chip">
                      <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
                    </span>
                  </a>
                )}
                <Pill
                  small
                  tone="ghost"
                  href={whatsappLink(
                    config.whatsapp,
                    t.msgOne(`${title} (${live ? demo.previewUrl : demo.sectorAr})`),
                  )}
                  newTab={t.newTab}
                >
                  {t.want}
                </Pill>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
