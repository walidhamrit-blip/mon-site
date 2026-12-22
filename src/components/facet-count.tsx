"use client";

/**
 * Compteur d'une facette (catégorie, plateforme, région, prix).
 *
 * ## Le défaut corrigé (09/12/2026)
 *
 * Les compteurs étaient rendus inconditionnellement : `{count}`. Tant que le
 * catalogue n'était pas arrivé — première peinture, hydratation, ou data
 * encore vide un instant — ils affichaient **0**, puis sautaient à leur
 * valeur réelle. Un « 0 » transitoire se lit comme « aucune offre », ce qui
 * est faux et décourageant sur la page la plus commerciale du site.
 *
 * ## Le comportement retenu
 *
 * - **Données prêtes** (`ready`) : le nombre réel. C'est le cas normal, et le
 *   HTML servi par le serveur contient déjà les vrais compteurs — donc
 *   l'hydratation ne provoque aucun changement visuel, ni aucun mismatch.
 * - **Données pas prêtes** : un point de suspension (`…`) avec un libellé
 *   accessible, jamais « 0 ».
 *
 * Le composant ne *calcule* rien : il décide seulement comment présenter un
 * nombre qu'on lui donne. La cohérence compteur ↔ produits affichés reste
 * garantie en amont, par le même prédicat (voir `facets` dans
 * `digital-catalog.tsx`).
 */
export function FacetCount({
  count,
  active,
  ready = true,
  className,
}: {
  /** Nombre réel de résultats que ce filtre produirait. */
  count: number;
  /** Facette actuellement sélectionnée (pilote les couleurs). */
  active: boolean;
  /** `false` tant que les données du catalogue ne sont pas disponibles. */
  ready?: boolean;
  className?: string;
}) {
  /**
   * Une valeur négative ou non finie n'est pas un compteur : on la traite
   * comme « pas prêt » plutôt que d'afficher `NaN` ou `-1`.
   */
  const valid = Number.isFinite(count) && count >= 0;
  const showNumber = ready && valid;

  return (
    <span
      // Les lecteurs d'écran entendent une phrase, pas un chiffre nu.
      aria-label={showNumber ? undefined : "Chargement en cours"}
      aria-live="polite"
      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
        active
          ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
          : "bg-[var(--secondary)] text-[var(--muted-foreground)]"
      } ${showNumber ? "" : "animate-pulse"} ${className ?? ""}`}
    >
      {showNumber ? count : "…"}
    </span>
  );
}
