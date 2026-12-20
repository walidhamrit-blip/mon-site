import { buildReviewTemplates, seedBrands, seedCategories, seedProducts } from "@/lib/catalog-data";
import type { Brand, Category, ColorOption, LocalizedText, OrderItem, SpecItem } from "@/db/schema";

/**
 * Vitrine statique : le catalogue est lu dans les données embarquées
 * (`catalog-data.ts`) au lieu de la base PostgreSQL. Les avis, notes et
 * compteurs sont déduits des mêmes gabarits que ceux utilisés par le seed
 * d'origine, pour garder un rendu identique sans serveur.
 */

export type ProductView = {
  id: number;
  slug: string;
  categorySlug: string;
  brandSlug: string;
  nameEn: string;
  nameAr: string;
  taglineEn: string;
  taglineAr: string;
  descriptionEn: string;
  descriptionAr: string;
  price: number;
  compareAtPrice: number | null;
  stock: number;
  rating: number;
  reviewCount: number;
  images: string[];
  colors: ColorOption[];
  storages: string[];
  specs: SpecItem[];
  badgeEn: string | null;
  badgeAr: string | null;
  featured: boolean;
  deal: boolean;
  isNew: boolean;
  createdAt: string;
};

export type ReviewView = {
  id: number;
  author: string;
  city: string;
  rating: number;
  title: string;
  body: string;
  lang: string;
  verified: boolean;
  status: string;
  createdAt: string;
  productName?: LocalizedText;
};

export type OrderView = {
  id: number;
  reference: string;
  customerName: string;
  phone: string;
  city: string;
  address: string;
  notes: string;
  paymentMethod: string;
  deliveryMethod: string;
  subtotal: number;
  shipping: number;
  total: number;
  status: string;
  lang: string;
  items: OrderItem[];
  createdAt: string;
};

export type SortKey = "featured" | "price-asc" | "price-desc" | "rating" | "newest";

export type ProductFilters = {
  category?: string;
  brand?: string;
  q?: string;
  min?: number;
  max?: number;
  sort?: SortKey;
  deals?: boolean;
  inStock?: boolean;
  page?: number;
  perPage?: number;
};

const DAY = 24 * 60 * 60 * 1000;
const BASE_DATE = Date.UTC(2026, 10, 15);
const TEMPLATES = buildReviewTemplates();

function reviewsForProduct(index: number): ReviewView[] {
  const count = index % 4 === 0 ? 5 : 4;
  const rows: ReviewView[] = [];
  for (let i = 0; i < count; i += 1) {
    // Comme le seed d'origine : un avis sur neuf restait "pending".
    if (index % 9 === 4 && i === 0) continue;
    const template = TEMPLATES[(index * 3 + i * 5) % TEMPLATES.length];
    const rating = i === count - 1 && index % 3 !== 0 ? 4 : template.rating;
    rows.push({
      id: index * 10 + i + 1,
      author: template.author,
      city: template.city,
      rating,
      title: template.title,
      body: template.body,
      lang: template.lang,
      verified: i !== 2,
      status: "approved",
      createdAt: new Date(BASE_DATE - (template.daysAgo + i * 3) * DAY).toISOString(),
    });
  }
  return rows;
}

const PRODUCTS: ProductView[] = seedProducts.map((product, index) => {
  const reviews = reviewsForProduct(index);
  const rating =
    reviews.length > 0 ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length : 4.8;
  return {
    id: index + 1,
    slug: product.slug,
    categorySlug: product.categorySlug,
    brandSlug: product.brandSlug,
    nameEn: product.nameEn,
    nameAr: product.nameAr,
    taglineEn: product.taglineEn,
    taglineAr: product.taglineAr,
    descriptionEn: product.descriptionEn,
    descriptionAr: product.descriptionAr,
    price: product.price,
    compareAtPrice: product.compareAt ?? null,
    stock: product.stock,
    rating: Math.round(rating * 100) / 100,
    reviewCount: reviews.length,
    images: product.images,
    colors: product.colors,
    storages: product.storages,
    specs: product.specs,
    badgeEn: product.badgeEn ?? null,
    badgeAr: product.badgeAr ?? null,
    featured: product.featured ?? false,
    deal: product.deal ?? false,
    isNew: product.isNew ?? false,
    createdAt: new Date(BASE_DATE - index * DAY).toISOString(),
  };
});

const REVIEWS_BY_PRODUCT_ID = new Map<number, ReviewView[]>(
  PRODUCTS.map((product) => [product.id, reviewsForProduct(product.id - 1)]),
);

function sortProducts(list: ProductView[], sort: SortKey | undefined): ProductView[] {
  const sorted = [...list];
  switch (sort) {
    case "price-asc":
      sorted.sort((a, b) => a.price - b.price);
      break;
    case "price-desc":
      sorted.sort((a, b) => b.price - a.price);
      break;
    case "rating":
      sorted.sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount);
      break;
    case "newest":
      sorted.sort((a, b) => Number(b.isNew) - Number(a.isNew) || b.id - a.id);
      break;
    default:
      sorted.sort(
        (a, b) => Number(b.featured) - Number(a.featured) || b.rating - a.rating || b.reviewCount - a.reviewCount,
      );
  }
  return sorted;
}

export async function getCategories(): Promise<Category[]> {
  return seedCategories.map((category, index) => ({ ...category, id: index + 1 }));
}

export async function getBrands(): Promise<Brand[]> {
  return seedBrands.map((brand, index) => ({ ...brand, id: index + 1 }));
}

export async function getProducts(filters: ProductFilters = {}) {
  const perPage = filters.perPage ?? 9;
  const page = Math.max(1, filters.page ?? 1);
  const term = filters.q?.trim().toLowerCase() ?? "";

  const filtered = PRODUCTS.filter(
    (product) =>
      (!filters.category || product.categorySlug === filters.category) &&
      (!filters.brand || product.brandSlug === filters.brand) &&
      (!filters.deals || product.deal) &&
      (!filters.inStock || product.stock >= 1) &&
      (typeof filters.min !== "number" || product.price >= filters.min) &&
      (typeof filters.max !== "number" || product.price <= filters.max) &&
      (!term ||
        [product.nameEn, product.nameAr, product.taglineEn, product.taglineAr, product.brandSlug].some((value) =>
          value.toLowerCase().includes(term),
        )),
  );

  const sorted = sortProducts(filtered, filters.sort);
  const total = sorted.length;
  const items = sorted.slice((page - 1) * perPage, page * perPage);

  return { items, total, page, pages: Math.max(1, Math.ceil(total / perPage)) };
}

export async function getFeaturedProducts(limit = 8): Promise<ProductView[]> {
  return PRODUCTS.filter((product) => product.featured)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, limit);
}

export async function getDealProducts(limit = 4): Promise<ProductView[]> {
  const discount = (product: ProductView) =>
    product.compareAtPrice ? 1 - product.price / product.compareAtPrice : 0;
  return PRODUCTS.filter((product) => product.deal)
    .sort((a, b) => discount(b) - discount(a) || b.rating - a.rating)
    .slice(0, limit);
}

export async function getCategoryCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const product of PRODUCTS) counts[product.categorySlug] = (counts[product.categorySlug] ?? 0) + 1;
  return counts;
}

export async function getNewProducts(limit = 4): Promise<ProductView[]> {
  return PRODUCTS.filter((product) => product.isNew)
    .sort((a, b) => b.id - a.id)
    .slice(0, limit);
}

export async function getProductBySlug(slug: string): Promise<ProductView | null> {
  return PRODUCTS.find((product) => product.slug === slug) ?? null;
}

export async function getRelatedProducts(
  categorySlug: string,
  slug: string,
  limit = 4,
): Promise<ProductView[]> {
  return PRODUCTS.filter((product) => product.categorySlug === categorySlug && product.slug !== slug)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, limit);
}

export async function getProductReviews(productId: number): Promise<ReviewView[]> {
  return REVIEWS_BY_PRODUCT_ID.get(productId) ?? [];
}

export async function getTestimonials(limit = 3): Promise<ReviewView[]> {
  return PRODUCTS.flatMap((product) => REVIEWS_BY_PRODUCT_ID.get(product.id) ?? [])
    .filter((review) => review.rating === 5)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function getProductsByIds(ids: number[]): Promise<ProductView[]> {
  return PRODUCTS.filter((product) => ids.includes(product.id)).sort(
    (a, b) => Number(b.featured) - Number(a.featured),
  );
}

export async function getAllProducts(): Promise<ProductView[]> {
  return [...PRODUCTS].sort((a, b) => b.id - a.id);
}

export async function getAllReviews(): Promise<ReviewView[]> {
  return PRODUCTS.flatMap((product) =>
    (REVIEWS_BY_PRODUCT_ID.get(product.id) ?? []).map((review) => ({
      ...review,
      productName: { en: product.nameEn, ar: product.nameAr },
    })),
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Vitrine statique : les commandes réelles ne sont plus stockées côté serveur. */
export async function getOrderByReference(_reference: string): Promise<OrderView | null> {
  return null;
}

export async function getAllOrders(): Promise<OrderView[]> {
  return [];
}
