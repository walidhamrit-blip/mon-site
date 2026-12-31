"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DigitalKind } from "@/lib/digital-types";
import type { DigitalCatalogItem } from "@/lib/digital-catalog-item";
import {
  applyCatalogFiltersToUrl,
  parseCatalogFiltersFromUrl,
  validPlatformsFromProducts,
  validRegionsFromProducts,
  type CatalogFilters,
  type PriceRangeId,
  type SortId,
} from "@/lib/catalog-filters";

/** Délai avant que la recherche tapée apparaisse dans l'adresse. */
const QUERY_URL_DELAY_MS = 300;

/** Shared URL state for the store and its illustrated category catalogues. */
export function useCatalogFilters(products: DigitalCatalogItem[], initialFilters: CatalogFilters, defaultKind: DigitalKind | "all" = "all") {
  // Une seule source de vérité pour les filtres : l'adresse de la page
  // (`?kind=&platform=&region=&price=&sort=&q=`). Les pastilles, le rail, la
  // barre de filtres et la nav SEO partagent cet état ; le serveur l'a déjà
  // lu dans la requête, le client le relit à chaque `popstate`.
  const [kind, setKind] = useState<DigitalKind | "all">(initialFilters.kind);
  const [platform, setPlatform] = useState(initialFilters.platform);
  const [region, setRegion] = useState(initialFilters.region);
  const [price, setPrice] = useState<PriceRangeId>(initialFilters.price);
  const [sort, setSort] = useState<SortId>(initialFilters.sort);
  const [query, setQuery] = useState(initialFilters.q);
  const [syncedInitialFilters, setSyncedInitialFilters] = useState(initialFilters);
  if (syncedInitialFilters !== initialFilters) {
    setSyncedInitialFilters(initialFilters);
    setKind(initialFilters.kind);
    setPlatform(initialFilters.platform);
    setRegion(initialFilters.region);
    setPrice(initialFilters.price);
    setSort(initialFilters.sort);
    setQuery(initialFilters.q);
  }
  const validPlatforms = useMemo(() => validPlatformsFromProducts(products), [products]);
  const validRegions = useMemo(() => validRegionsFromProducts(products), [products]);

  const queryTimer = useRef<number | null>(null);
  const cancelQueryTimer = useCallback(() => {
    if (queryTimer.current != null) {
      window.clearTimeout(queryTimer.current);
      queryTimer.current = null;
    }
  }, []);
  useEffect(() => cancelQueryTimer, [cancelQueryTimer]);

  const writeUrl = useCallback((next: CatalogFilters, mode: "push" | "replace") => {
    const url = applyCatalogFiltersToUrl(new URL(window.location.href), next);
    if (mode === "push") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }, []);

  // Changement discret (pastille, facette, tri) : une entrée d'historique,
  // pour que le bouton retour restaure l'état précédent. La recherche en
  // cours est incluse telle quelle et son minuteur est annulé.
  const selectKind = useCallback((next: DigitalKind | "all") => {
    setKind(next);
    cancelQueryTimer();
    writeUrl({ kind: next, platform, region, price, sort, q: query }, "push");
  }, [platform, region, price, sort, query, cancelQueryTimer, writeUrl]);
  const selectPlatform = useCallback((next: string) => {
    setPlatform(next);
    cancelQueryTimer();
    writeUrl({ kind, platform: next, region, price, sort, q: query }, "push");
  }, [kind, region, price, sort, query, cancelQueryTimer, writeUrl]);
  const selectRegion = useCallback((next: string) => {
    setRegion(next);
    cancelQueryTimer();
    writeUrl({ kind, platform, region: next, price, sort, q: query }, "push");
  }, [kind, platform, price, sort, query, cancelQueryTimer, writeUrl]);
  const selectPrice = useCallback((next: PriceRangeId) => {
    setPrice(next);
    cancelQueryTimer();
    writeUrl({ kind, platform, region, price: next, sort, q: query }, "push");
  }, [kind, platform, region, sort, query, cancelQueryTimer, writeUrl]);
  const selectSort = useCallback((next: SortId) => {
    setSort(next);
    cancelQueryTimer();
    writeUrl({ kind, platform, region, price, sort: next, q: query }, "push");
  }, [kind, platform, region, price, query, cancelQueryTimer, writeUrl]);

  // Recherche : l'état suit la frappe immédiatement, l'adresse suit après
  // ~300 ms sans créer d'entrée d'historique (sinon chaque lettre serait un
  // pas en arrière).
  const selectQuery = useCallback((next: string) => {
    setQuery(next);
    cancelQueryTimer();
    queryTimer.current = window.setTimeout(() => {
      queryTimer.current = null;
      writeUrl({ kind, platform, region, price, sort, q: next }, "replace");
    }, QUERY_URL_DELAY_MS);
  }, [kind, platform, region, price, sort, cancelQueryTimer, writeUrl]);

  const resetFilters = useCallback(() => {
    setKind(defaultKind);
    setPlatform("all");
    setRegion("all");
    setPrice("all");
    setQuery("");
    cancelQueryTimer();
    writeUrl({ kind: defaultKind, platform: "all", region: "all", price: "all", sort, q: "" }, "push");
  }, [defaultKind, sort, cancelQueryTimer, writeUrl]);

  useEffect(() => {
    const onPopState = () => {
      cancelQueryTimer();
      const parsed = parseCatalogFiltersFromUrl(new URL(window.location.href), {
        platforms: validPlatforms,
        regions: validRegions,
      });
      setKind(parsed.kind);
      setPlatform(parsed.platform);
      setRegion(parsed.region);
      setPrice(parsed.price);
      setSort(parsed.sort);
      setQuery(parsed.q);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [validPlatforms, validRegions, cancelQueryTimer]);
  return {
    kind, platform, region, price, sort, query,
    selectKind, selectPlatform, selectRegion, selectPrice, selectSort, selectQuery, resetFilters,
    cancelPendingQuery: cancelQueryTimer,
  };
}
