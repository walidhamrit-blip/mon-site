/** Produit résolu par son URL publique, indépendamment de son identifiant fournisseur. */
export type SluggedDigitalProduct = { slug: string };

/** Recherche exacte par slug, identité stable des URLs de fiches publiques. */
export function findDigitalProductBySlug<T extends SluggedDigitalProduct>(
  products: readonly T[],
  slug: string,
): T | null {
  return products.find((product) => product.slug === slug) ?? null;
}
