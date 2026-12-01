"use client";

import { useRouter } from "next/navigation";
import { DigitalCatalog } from "@/components/digital-catalog";
import { useCatalogFilters } from "@/components/use-catalog-filters";
import { applyCatalogFiltersToUrl, type CatalogFilters } from "@/lib/catalog-filters";
import type { DigitalKind, DigitalProduct } from "@/lib/digital-types";

/** Same illustrated cards and filters as /codes, with no paginated text-only view. */
export function DigitalCategoryCatalog({ products, initialFilters }: {
  products: DigitalProduct[];
  initialFilters: CatalogFilters;
}) {
  const router = useRouter();
  const filters = useCatalogFilters(products, initialFilters, initialFilters.kind);

  function selectCategory(kind: DigitalKind | "all") {
    if (kind === filters.kind) return;
    filters.cancelPendingQuery();
    // A different family is a real navigation: update its H1, guide and SEO too.
    const url = applyCatalogFiltersToUrl(new URL(window.location.href), {
      kind, platform: "all", region: "all", price: "all", sort: filters.sort, q: "",
    });
    router.push(`${url.pathname}${url.search}${url.hash}`);
  }

  return (
    <DigitalCatalog
      products={products}
      kind={filters.kind}
      onKindChange={selectCategory}
      query={filters.query}
      onQueryChange={filters.selectQuery}
      platform={filters.platform}
      onPlatformChange={filters.selectPlatform}
      region={filters.region}
      onRegionChange={filters.selectRegion}
      priceRange={filters.price}
      onPriceRangeChange={filters.selectPrice}
      sort={filters.sort}
      onSortChange={filters.selectSort}
      onResetFilters={filters.resetFilters}
    />
  );
}
