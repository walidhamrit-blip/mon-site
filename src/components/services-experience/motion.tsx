"use client";

import { useEffect, useRef } from "react";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/**
 * Mouvement de la page, posé sur le HTML rendu par le serveur.
 *
 * Apparitions : le contenu est visible par défaut. Seuls les blocs encore sous
 * l'écran au montage sont mis en attente (`data-reveal-state="wait"`), puis
 * révélés à leur arrivée. Si le script échoue, ou si le visiteur demande moins
 * de mouvement, rien n'est jamais masqué.
 *
 * Boutons magnétiques : `data-magnetic` suit légèrement le pointeur, uniquement
 * avec une souris.
 */
export function PageMotion({ rootId, revision }: { rootId: string; revision: string }) {
  useEffect(() => {
    const root = document.getElementById(rootId);
    if (!root || window.matchMedia(REDUCED_MOTION).matches) return;

    const waiting = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]")).filter(
      (element) => element.getBoundingClientRect().top > window.innerHeight * 0.92,
    );
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.revealState = "in";
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    for (const element of waiting) {
      element.dataset.revealState = "wait";
      observer.observe(element);
    }

    const cleanups: Array<() => void> = [];
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      for (const element of root.querySelectorAll<HTMLElement>("[data-magnetic]")) {
        const onMove = (event: PointerEvent) => {
          const box = element.getBoundingClientRect();
          const x = (event.clientX - (box.left + box.width / 2)) * 0.18;
          const y = (event.clientY - (box.top + box.height / 2)) * 0.28;
          element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        };
        const onLeave = () => {
          element.style.transform = "";
        };
        element.addEventListener("pointermove", onMove);
        element.addEventListener("pointerleave", onLeave);
        cleanups.push(() => {
          element.removeEventListener("pointermove", onMove);
          element.removeEventListener("pointerleave", onLeave);
          onLeave();
        });
      }
    }

    return () => {
      observer.disconnect();
      for (const element of waiting) delete element.dataset.revealState;
      for (const cleanup of cleanups) cleanup();
    };
  }, [rootId, revision]);

  return null;
}

/**
 * Déclaration dont les mots s'allument à mesure que le visiteur défile.
 * Le texte complet est dans le HTML initial, à pleine intensité.
 */
export function ScrollWords({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || window.matchMedia(REDUCED_MOTION).matches) return;
    const words = Array.from(element.querySelectorAll<HTMLElement>("[data-word]"));
    let request = 0;
    const update = () => {
      request = 0;
      const box = element.getBoundingClientRect();
      const screen = window.innerHeight;
      const progress = Math.min(1, Math.max(0, (screen * 0.88 - box.top) / (box.height + screen * 0.38)));
      words.forEach((word, index) => {
        const lit = Math.min(1, Math.max(0, progress * (words.length + 6) - index));
        // Mot en attente : encore lisible (contraste de 3:1 sur ce grand texte).
        word.style.opacity = (0.38 + 0.62 * lit).toFixed(2);
      });
    };
    const schedule = () => {
      if (!request) request = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(request);
      for (const word of words) word.style.opacity = "";
    };
  }, [text]);

  return (
    <span ref={ref}>
      {text.split(/\s+/).map((word, index) => (
        <span key={`${index}-${word}`} data-word="">
          {word}{" "}
        </span>
      ))}
    </span>
  );
}
