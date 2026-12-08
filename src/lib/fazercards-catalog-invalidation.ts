/**
 * Persiste un catalogue FazerCards non vide avant de choisir l'invalidation.
 *
 * La fonction reste indépendante de Next et de la base : le rafraîchisseur
 * lui fournit l'écriture et les deux actions de cache. Cela permet de tester
 * les conditions d'appel sans synchronisation fournisseur ni cache Next.
 */
export async function persistFazercardsCatalogAndInvalidate<T extends { products: readonly unknown[] }>(
  result: T,
  persist: () => Promise<boolean>,
  invalidateSharedCatalog: () => void,
  revalidatePages: () => void,
): Promise<boolean> {
  if (result.products.length === 0) return false;

  const persisted = await persist();
  if (persisted) {
    invalidateSharedCatalog();
  } else {
    revalidatePages();
  }

  return persisted;
}
