"use client";

import { useEffect, useRef } from "react";
import { useLinkStatus } from "next/link";

/**
 * Indicateur de navigation en attente, posé DANS le lien concerné.
 *
 * Pourquoi pas `loading.tsx` : mesuré le 2026-12-08 sur `/codes`, une frontière
 * `loading.tsx` force le serveur à envoyer la page en deux phases (coquille,
 * puis flux). Le coût vient de l'existence de la frontière, pas de sa taille —
 * 10 à 12 points de performance perdus sur toutes les pages
 * (accueil 89 → 79, `/codes` 86 → 73).
 *
 * Pourquoi pas uniquement `next-route-announcer` : Next annonce bien le
 * CHANGEMENT de page (`role=alert`, vérifié : titre de la page cible annoncé à
 * 1 263 ms), mais dit tout au plus à l'utilisateur que la page a changé. Il ne
 * dit rien pendant l'attente, et rien ne se passe du tout quand la navigation
 * échoue. Cet indicateur comble ce trou : pendant l'attente, le lien devient
 * `aria-busy` et son nom accessible devient « الخدمات (جارٍ التحميل) ».
 *
 * Ce qui reste indicible faute d'API : une navigation DÉFINITIVEMENT échouée
 * n'est exposée par aucun hook de `next/link`. On nettoie donc l'état dès le
 * retour — on n'annonce pas une promesse qu'on ne peut pas tenir.
 *
 * Vérifié à l'audit du 2026-12-08 : nom accessible mis à jour pendant l'attente
 * (roue `aria-busy`, CDP `busy=1`), point décoratif jamais exposé, animation
 * neutralisée par `prefers-reduced-motion`.
 */
export function NavPendingDot() {
  const { pending } = useLinkStatus();
  const host = useRef<HTMLSpanElement | null>(null);
  const originalLabel = useRef<string | null>(null);

  useEffect(() => {
    const anchor = host.current?.closest("a");
    if (!anchor) return;

    if (!pending) {
      anchor.removeAttribute("aria-busy");
      if (originalLabel.current !== null) {
        anchor.setAttribute("aria-label", originalLabel.current);
        originalLabel.current = null;
      }
      return;
    }

    anchor.setAttribute("aria-busy", "true");
    // Nom accessible explicite : sans cela, `aria-busy` seul est exposé comme
    // une propriété technique, pas comme une information pour l'utilisateur.
    if (originalLabel.current === null) {
      originalLabel.current = anchor.getAttribute("aria-label") ?? anchor.textContent.trim();
      anchor.setAttribute("aria-label", `${originalLabel.current} (جارٍ التحميل)`);
    }

    return () => {
      anchor.removeAttribute("aria-busy");
    };
  }, [pending]);

  if (!pending) return <span ref={host} hidden aria-hidden="true" />;
  return (
    <span
      ref={host}
      aria-hidden="true"
      data-nav-pending=""
      className="ms-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]"
    />
  );
}
