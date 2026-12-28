"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ArrowUpRight, ChevronLeft, ChevronRight, Maximize2, Pause, Play, X } from "lucide-react";
import { LocalizedLink as Link } from "@/components/localized-link";
import { imageOptimizationProps } from "@/lib/image-source";
import { useElementInView } from "@/lib/use-element-in-view";
import type { DemoCarouselItem } from "@/lib/demo-carousel-data";
import type { Locale } from "@/lib/locale";
import styles from "./demo-carousel.module.css";

const SLIDE_DURATION_MS = 6500;

/**
 * Bannière des réalisations : une diapositive à la fois, sans iframe tierce.
 * Le premier élément est le plus récent grâce au tri partagé des galeries.
 * La lecture s'arrête au survol, au focus, hors écran et sous mouvement réduit.
 */
export function DemoCarousel({
  items,
  locale,
}: {
  items: ReadonlyArray<DemoCarouselItem>;
  locale: Locale;
}) {
  const ar = locale === "ar";
  const slides = items.filter((item) => Boolean(item.image));
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  // Pause temporaire après une navigation manuelle (flèche, point, clavier) :
  // le défilement reprend tout seul après quelques secondes d'inactivité.
  // Seul le bouton Pause met la lecture en pause jusqu'au prochain appui.
  const [autoPaused, setAutoPaused] = useState(false);
  const resumeTimer = useRef<number | null>(null);
  const [interacting, setInteracting] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  // Aperçu plein écran : la capture entière, sans recadrage.
  const [fullscreen, setFullscreen] = useState(false);
  // Le portail n'existe qu'après l'hydratation : aucun `document` au build.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const reducedMotion = useReducedMotion();
  const { ref, inView } = useElementInView<HTMLDivElement>(0.2);
  const count = slides.length;
  const current = count === 0 ? 0 : index % count;
  const slide = slides[current];
  const effectivePaused = paused || autoPaused;
  const playing =
    count > 1 &&
    !paused &&
    !autoPaused &&
    !interacting &&
    !reducedMotion &&
    inView &&
    pageVisible &&
    !fullscreen;

  useEffect(() => {
    const update = () => setPageVisible(!document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [fullscreen]);

  useEffect(() => {
    if (!playing || count < 2) return;
    const timer = window.setTimeout(() => {
      setIndex((value) => (value + 1) % count);
    }, SLIDE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [playing, count, current]);

  const clearResumeTimer = () => {
    if (resumeTimer.current !== null) {
      window.clearTimeout(resumeTimer.current);
      resumeTimer.current = null;
    }
  };
  const pauseBriefly = () => {
    setAutoPaused(true);
    clearResumeTimer();
    resumeTimer.current = window.setTimeout(() => {
      resumeTimer.current = null;
      setAutoPaused(false);
    }, 12000);
  };
  useEffect(
    () => () => {
      if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
    },
    [],
  );

  if (!slide) return null;

  const goTo = (next: number) => {
    pauseBriefly();
    setIndex((next + count) % count);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(current + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(current - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      goTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      goTo(count - 1);
    }
  };

  const counter = `${String(current + 1).padStart(2, "0")} / ${String(count).padStart(2, "0")}`;

  return (
    <div
      ref={ref}
      className={styles.carousel}
      role="region"
      aria-roledescription={ar ? "عرض شرائح" : "carousel"}
      aria-label={ar ? "أمثلة المواقع، الأحدث أولاً" : "Website demos, newest first"}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseEnter={() => setInteracting(true)}
      onMouseLeave={() => setInteracting(false)}
      onFocusCapture={() => setInteracting(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setInteracting(false);
      }}
    >
      <div className={styles.frame}>
        <div className={styles.browser} aria-hidden="true">
          <span className={styles.browserDots}>
            <i />
            <i />
            <i />
          </span>
          <span className={styles.browserTitle}>{slide.title}</span>
          <span className={styles.browserCounter} dir="ltr">{counter}</span>
        </div>

        <div className={styles.stage}>
          <AnimatePresence initial={false} mode="sync">
            <m.div
              key={slide.slug}
              className={styles.slide}
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.45, ease: "easeOut" }}
            >
              <Image
                src={slide.image}
                alt={slide.alt}
                fill
                sizes="(max-width: 700px) 92vw, (max-width: 1280px) 90vw, 1240px"
                quality={90}
                loading={current === 0 ? "eager" : "lazy"}
                fetchPriority={current === 0 ? "high" : "auto"}
                decoding="async"
                className={styles.image}
                {...imageOptimizationProps(slide.image)}
              />
              <span className={styles.shade} aria-hidden="true" />
              <div
                className={styles.caption}
                aria-live={playing ? "off" : "polite"}
                aria-atomic="true"
              >
                <div className={styles.badges}>
                  {current === 0 && (
                    <span className={styles.featured}>
                      {ar ? "الأحدث" : "Latest"}
                    </span>
                  )}
                  <span className={styles.sector}>{slide.sector}</span>
                </div>
                <p className={styles.title}>
                  <Link href={`/demos/${slide.slug}`}>{slide.title}</Link>
                </p>
                {slide.detail && <p className={styles.detail}>{slide.detail}</p>}
                <Link href={`/demos/${slide.slug}`} className={styles.cta}>
                  {ar ? "استعراض الموقع" : "View the demo"}
                  <ArrowUpRight className="h-4 w-4 rtl:rotate-[-90deg]" aria-hidden="true" />
                </Link>
              </div>
            </m.div>
          </AnimatePresence>
        </div>
      </div>

      {count > 1 && (
        <div className={styles.controls}>
          <div className={styles.dots} role="group" aria-label={ar ? "اختيار مثال" : "Choose a demo"}>
            {slides.map((item, itemIndex) => (
              <button
                key={item.slug}
                type="button"
                className={styles.dot}
                onClick={() => goTo(itemIndex)}
                aria-label={`${ar ? "المثال" : "Demo"} ${itemIndex + 1} — ${item.title}`}
                aria-pressed={itemIndex === current}
              >
                <span className={itemIndex === current ? styles.dotActive : undefined} />
              </button>
            ))}
          </div>
          <div className={styles.controlButtons} dir="ltr">
            <span className={styles.counter} dir="ltr">{counter}</span>
            <button
              type="button"
              className={styles.control}
              onClick={() => setFullscreen(true)}
              aria-label={ar ? "عرض الصورة بملء الشاشة" : "View the preview fullscreen"}
              title={ar ? "ملء الشاشة" : "Fullscreen"}
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.control}
              onClick={() => goTo(current - 1)}
              aria-label={ar ? "المثال السابق" : "Previous demo"}
              title={ar ? "السابق" : "Previous"}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            {!reducedMotion && (
              <button
                type="button"
                className={styles.control}
                onClick={() => {
                  if (effectivePaused) {
                    setPaused(false);
                    setAutoPaused(false);
                    clearResumeTimer();
                  } else setPaused(true);
                }}
                aria-label={effectivePaused ? (ar ? "تشغيل العرض" : "Play slideshow") : (ar ? "إيقاف العرض مؤقتاً" : "Pause slideshow")}
                aria-pressed={effectivePaused}
                title={effectivePaused ? (ar ? "تشغيل" : "Play") : (ar ? "إيقاف مؤقت" : "Pause")}
              >
                {effectivePaused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
              </button>
            )}
            <button
              type="button"
              className={styles.control}
              onClick={() => goTo(current + 1)}
              aria-label={ar ? "المثال التالي" : "Next demo"}
              title={ar ? "التالي" : "Next"}
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {mounted &&
        fullscreen &&
        createPortal(
          <div
            className={styles.fullscreen}
            role="dialog"
            aria-modal="true"
            aria-label={`${ar ? "معاينة كاملة" : "Full preview"} — ${slide.title}`}
            onClick={() => setFullscreen(false)}
          >
            <Image
              src={slide.image}
              alt={slide.alt}
              fill
              sizes="100vw"
              quality={90}
              className={styles.fullscreenImage}
              {...imageOptimizationProps(slide.image)}
            />
            <button
              type="button"
              className={styles.fullscreenClose}
              onClick={(event) => {
                event.stopPropagation();
                setFullscreen(false);
              }}
              aria-label={ar ? "إغلاق المعاينة" : "Close the full preview"}
              autoFocus
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
