"use client";

import { useEffect, useRef } from "react";
import { useLinkStatus } from "next/link";

/**
 * Indicateur de navigation en attente, posé DANS le lien concerné.
 *
 * `useLinkStatus` (Next 16) lit l'état de navigation de son propre `<Link>`
 * sans passer par une frontière `<Suspense>` / `loading.tsx`. C'est le point
 * important, mesuré le 2026-12-08 sur `/codes` : une frontière `loading.tsx`
 * force le serveur à envoyer la page en DEUX phases (coquille, puis contenu),
 * ce qui ajoute un aller-retour réseau, peint un écran que React jette ensuite,
 * et coûtait 10 à 12 points de performance sur TOUTES les pages du site
 * (accueil 89 → 79, `/codes` 86 → 73). L'indicateur par lien donne la même
 * information « ta navigation est en cours » pour un coût serveur nul.
 *
 * Accessibilité : l'information n'est pas seulement visuelle. `aria-busy` est
 * posé sur le lien pendant l'attente, donc un lecteur d'écran sait qu'une
 * navigation est en cours même sans voir le point.
 */
export function NavPendingDot() {
  const { pending } = useLinkStatus();
  const host = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const anchor = host.current?.closest("a");
    if (!anchor) return;
    if (pending) anchor.setAttribute("aria-busy", "true");
    else anchor.removeAttribute("aria-busy");
    return () => anchor.removeAttribute("aria-busy");
  }, [pending]);

  if (!pending) return <span ref={host} hidden aria-hidden="true" />;
  return (
    <span ref={host} aria-hidden="true" className="ms-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />
  );
}
