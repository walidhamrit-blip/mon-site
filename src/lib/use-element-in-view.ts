"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Visibilité d'un élément dans le viewport via IntersectionObserver natif.
 *
 * Remplace `useInView` de framer-motion pour les carrousels en défilement
 * automatique : dans notre environnement (React 19 + framer-motion v14),
 * son observer ne signalait jamais l'entrée dans la vue — la lecture
 * restait bloquée à `false` alors que l'élément était parfaitement visible
 * (reproduit en test isolé : notre IntersectionObserver natif passe à
 * `true`, celui de framer-motion reste à `false`). Le défilement auto des
 * bannières (DemoCarousel, HeroVisual) dépend de ce signal.
 *
 * Sémantique alignée sur `amount` de framer-motion : `true` quand au moins
 * la fraction `threshold` de l'élément est visible. Sans IntersectionObserver
 * (très vieux navigateur), on considère l'élément visible : mieux vaut un
 * carrousel qui défile qu'un carrousel figé.
 */
export function useElementInView<T extends HTMLElement>(threshold = 0.2) {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setInView(true), 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setInView(entry.isIntersecting && entry.intersectionRatio >= threshold);
        }
      },
      { threshold },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [threshold]);

  return { ref, inView };
}
