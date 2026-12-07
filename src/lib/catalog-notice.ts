/**
 * Traduction de l'état de la source du catalogue en « bandeau à afficher ».
 *
 * Module PUR : la décision est testable sans rendre une page, et les pages
 * (serveur) comme les composants (client) reçoivent un objet simple.
 *
 * Règles :
 *   - source live du fournisseur (production) → AUCUN bandeau : c'est le
 *     catalogue réel, les achats sont ouverts ;
 *   - copie publique (Preview) → bandeau d'aperçu, avec la date et l'âge ;
 *   - copie franchement périmée → le bandeau change de ton (« archive ») et
 *     cesse d'annoncer un catalogue à jour ;
 *   - fiches de démonstration (aucune copie) → bandeau d'aperçu dégradé.
 */

export interface CatalogSourceStateLike {
  source: "fazercards-live" | "database" | "public-artifact" | "seed";
  generatedAt?: string | null;
  ageDays?: number | null;
  aging?: boolean;
  stale?: boolean;
  previewCopy?: boolean;
}

export interface CatalogNotice {
  kind: "preview" | "archived";
  generatedAt: string | null;
  ageDays: number | null;
  stale: boolean;
}

/** `null` = aucun bandeau à afficher. */
export function catalogNoticeFromSource(
  state: CatalogSourceStateLike | null | undefined,
): CatalogNotice | null {
  if (!state) return null;
  if (state.source === "fazercards-live") return null;
  if (state.source === "public-artifact") {
    return {
      kind: state.stale ? "archived" : "preview",
      generatedAt: state.generatedAt ?? null,
      ageDays: state.ageDays ?? null,
      stale: state.stale === true,
    };
  }
  // `seed` / `database` : aucune copie du fournisseur disponible.
  return {
    kind: "archived",
    generatedAt: state.generatedAt ?? null,
    ageDays: state.ageDays ?? null,
    stale: true,
  };
}
