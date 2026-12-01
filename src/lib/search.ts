import type { DigitalProduct } from "@/lib/digital-types";

/** Literal matching only: no fuzzy suggestions or description/payment keywords. */
export function normalizeSearch(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function matchesSearch(query: string, fields: readonly (string | undefined)[]): boolean {
  const needle = normalizeSearch(query);
  return !needle || fields.some((field) => field != null && normalizeSearch(field).includes(needle));
}

export function matchesDigitalSearch(
  product: Pick<DigitalProduct, "titleAr" | "titleEn" | "platform">,
  query: string,
): boolean {
  return matchesSearch(query, [product.titleAr, product.titleEn, product.platform]);
}
