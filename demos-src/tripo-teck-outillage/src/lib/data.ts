import { CATEGORIES, DEFAULT_SLIDES, PRODUCTS } from "@/lib/catalog-data";
import type { HeroSlide } from "@/db/schema";

/**
 * Vitrine statique : mêmes signatures que l'ancienne couche PostgreSQL,
 * mais les données viennent du catalogue embarqué (catalog-data.ts).
 */

export const SETTING_DEFAULTS = {
  shopName: "TRIPO-TECK",
  phone: "+218 91 344 2640",
  whatsapp: "218913442640",
  address: "Souk Al Joumaa — Tripoli, Libye",
  email: "",
};

export type SiteSettings = typeof SETTING_DEFAULTS;

export async function getSettings(): Promise<SiteSettings> {
  return { ...SETTING_DEFAULTS };
}

export async function getCategories() {
  return CATEGORIES;
}

export async function getAllProducts() {
  return PRODUCTS;
}

export async function getCategoryBySlug(slug: string) {
  return CATEGORIES.find((c) => c.slug === slug) ?? null;
}

export async function getProductsByCategory(categoryId: number) {
  return PRODUCTS.filter((p) => p.categoryId === categoryId);
}

export async function getProductBySlug(slug: string) {
  return PRODUCTS.find((p) => p.slug === slug) ?? null;
}

export async function getProductById(id: number) {
  return PRODUCTS.find((p) => p.id === id) ?? null;
}

export async function searchProducts(q: string) {
  const term = q.trim().toLowerCase();
  if (!term) return PRODUCTS;
  return PRODUCTS.filter(
    (p) => p.name.toLowerCase().includes(term) || p.description.toLowerCase().includes(term),
  );
}

const SLIDES: HeroSlide[] = DEFAULT_SLIDES.map((s, index) => ({ ...s, id: index + 1 }));

export async function getHeroSlides(includeInactive = false): Promise<HeroSlide[]> {
  return includeInactive ? SLIDES : SLIDES.filter((s) => s.active);
}

export async function getHeroSlide(id: number) {
  return SLIDES.find((s) => s.id === id) ?? null;
}
