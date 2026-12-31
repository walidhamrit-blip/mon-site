"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { m, useInView, useReducedMotion } from "framer-motion";
import type { Locale } from "@/lib/locale";

/**
 * Petites primitives d'animation de l'accueil.
 *
 * Tout l'accueil ne devient pas « client » pour autant : les sections
 * restent rendues côté serveur et ne délèguent à ces feuilles que le
 * geste d'animation (apparition au scroll, comptage). Le contenu est
 * donc toujours présent dans le HTML initial.
 */

/** Apparition douce au scroll : fondu + montée de 24 px, une seule fois. */
export function Reveal({
  children,
  className,
  delay = 0,
  y = 24,
}: {
  children: ReactNode;
  className?: string;
  /** Retard en secondes (cascade entre cartes voisines). */
  delay?: number;
  /** Distance de montée initiale, en pixels. */
  y?: number;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <m.div
      className={className}
      initial={reduceMotion ? false : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-72px" }}
      transition={{ duration: 0.75, delay, ease: "easeOut" }}
    >
      {children}
    </m.div>
  );
}

/**
 * Compteur animé (preuve sociale du hero, sur le modèle des statistiques
 * de Panda Design). La valeur finale est rendue dans le HTML : sans
 * JavaScript, le chiffre reste lisible ; avec JavaScript, il monte en
 * douceur dès qu'il entre dans le viewport. Mouvement réduit = valeur
 * finale immédiate. Aucune valeur n'est inventée : ce sont les comptes
 * réels passés en props (exemples publiés, services, prix de base).
 */
export function Counter({
  value,
  locale,
  duration = 1200,
}: {
  value: number;
  locale: Locale;
  /** Durée totale du comptage, en millisecondes. */
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const node = ref.current;
    if (!node || !inView || reduceMotion || value <= 0) return;
    const format = (n: number) =>
      new Intl.NumberFormat(locale === "ar" ? "ar-LY" : "en-US").format(Math.round(n));
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min((now - start) / duration, 1);
      // easeOutCubic : le compteur part vite, puis se pose en douceur.
      const eased = 1 - Math.pow(1 - progress, 3);
      node.textContent = format(value * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [inView, reduceMotion, value, locale, duration]);

  return (
    <span ref={ref} className="home-counter">
      {new Intl.NumberFormat(locale === "ar" ? "ar-LY" : "en-US").format(value)}
    </span>
  );
}
