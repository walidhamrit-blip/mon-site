"use client";

import { useMemo, useState } from "react";
import { matchesDigitalSearch } from "@/lib/search";
import Image from "next/image";
import { LocalizedLink as Link } from "@/components/localized-link";
import { m } from "framer-motion";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  Flame,
  Gamepad2,
  Gift,
  Globe2,
  KeyRound,
  Layers,
  LayoutGrid,
  LifeBuoy,
  Package,
  Search,
  SlidersHorizontal,
  Sparkles,
  Store,
  Tag,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { productDisplayName } from "@/lib/digital-seo";
import { useSiteConfig } from "@/components/site-provider";
import { Price } from "@/components/price";
import { RegionalAlert } from "@/components/regional-alert";
import { whatsappLink } from "@/lib/utils";
import {
  denominationsForRegion,
  facetRegions,
  lowestPriceInRegion,
  matchableZones,
  primaryRegionInContext,
  productMatchesRegion,
} from "@/lib/catalog-region";
import {
  DIGITAL_KIND_LABELS,
  denominationLabel,
  lowestPriceUsd,
  primaryRegionOf,
  regionLabel,
  type DigitalKind,
} from "@/lib/digital-types";
import type { DigitalCatalogItem } from "@/lib/digital-catalog-item";
import {
  demandWeightFor,
  isCryptoRegion,
  sortByDemand,
  sortRegionsForRail,
  topDemandSlugs,
} from "@/lib/digital-priority";
import { productVisual, productVisualFit } from "@/lib/game-covers";
import { FacetCount } from "@/components/facet-count";
import {
  PRICE_RANGES,
  type PriceRangeId,
  type SortId,
} from "@/lib/catalog-filters";

/* ------------------------------- Constantes ------------------------------- */

/** Ordre d'affichage des familles dans le rail (comme une boutique). */
/**
 * Ordre des familles dans la barre de filtres et dans le rail : les recharges
 * puis les cartes — ce que la clientèle de la région achète —, les clés
 * logicielles ensuite. Cet ordre est aussi celui des pastilles du haut.
 */
const FAMILY_ORDER: DigitalKind[] = [
  "game_topup",
  "gift_card",
  "software_key",
  "subscription_code",
];

/** Icône de chaque famille (rail + pastille des cartes). */
const FAMILY_ICONS: Record<DigitalKind, typeof KeyRound> = {
  software_key: KeyRound,
  gift_card: Gift,
  game_topup: Zap,
  subscription_code: Sparkles,
};

/** Libellé d'une tranche de prix dans la langue active. */
function priceRangeLabel(id: PriceRangeId, ar: boolean): string {
  const range = PRICE_RANGES.find((item) => item.id === id) ?? PRICE_RANGES[0];
  return ar ? range.ar : range.en;
}

/** Prix d'entrée d'une fiche (0 si aucun montant : la fiche passe en dernier). */
function entryPrice(product: DigitalCatalogItem): number {
  return lowestPriceUsd(product) ?? Number.POSITIVE_INFINITY;
}

/** Initiales d'une fiche pour le visuel de repli (« 7 Days to Die » → 7D). */
function initialsOf(product: DigitalCatalogItem): string {
  const source = (product.titleEn || product.platform || product.slug)
    .replace(/^.*?—\s*/, "")
    .trim();
  const words = source.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length === 0) return "••";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/* -------------------------------- Composant ------------------------------- */

/**
 * Vitrine du catalogue digital — organisation reprise de la boutique
 * FazerCards :
 *
 *  1. une **barre de filtres horizontale** collante (recherche, familles,
 *     tri) toujours visible pendant le défilement ;
 *  2. un **rail vertical** de facettes (familles, plateformes, régions,
 *     prix) placé à GAUCHE en anglais et à DROITE en arabe — il est écrit
 *     en propriétés logiques (`start`/`end`), donc le sens du document
 *     décide seul de son côté ;
 *  3. une **grille de 4 cartes par ligne** en grand écran, chaque carte
 *     affichant la jaquette du jeu, son titre, sa plateforme et sa région.
 *
 * Les familles couvrent déjà les codes de logiciels (`software_key`) : quand
 * le fournisseur en publiera, ils apparaîtront dans « Codes logiciels » sans
 * toucher au code de cette page.
 */
export function DigitalCatalog({
  products,
  kind,
  onKindChange,
  query,
  onQueryChange,
  platform,
  onPlatformChange,
  region,
  onRegionChange,
  priceRange,
  onPriceRangeChange,
  sort,
  onSortChange,
  onResetFilters,
}: {
  products: DigitalCatalogItem[];
  kind: DigitalKind | "all";
  onKindChange: (kind: DigitalKind | "all") => void;
  query: string;
  onQueryChange: (q: string) => void;
  platform: string;
  onPlatformChange: (platform: string) => void;
  region: string;
  onRegionChange: (region: string) => void;
  priceRange: PriceRangeId;
  onPriceRangeChange: (price: PriceRangeId) => void;
  sort: SortId;
  onSortChange: (sort: SortId) => void;
  onResetFilters: () => void;
}) {
  const siteConfig = useSiteConfig();
  const { locale } = useI18n();
  const ar = locale === "ar";

  // Filtres contrôlés par la vue (`digital-store-view.tsx`), qui les tient
  // aussi dans l'adresse : ce composant ne garde que l'état d'interface.
  const setQuery = onQueryChange;
  const setKind = onKindChange;
  const setPlatform = onPlatformChange;
  const setRegion = onRegionChange;
  const setPriceRange = onPriceRangeChange;
  const setSort = onSortChange;
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Nom commercial nettoyé, identique au H1 de la fiche : le catalogue ne
  // doit pas afficher « Game Top-Up — PUBG Mobile (Auto) » quand la page
  // cible s'intitule « PUBG Mobile ».
  const displayName = (product: DigitalCatalogItem) => productDisplayName(product, locale);
  /**
   * Lien vers la fiche en PRÉSERVANT la région active.
   *
   * Sans cela, le contexte était perdu au clic : la vitrine filtrée sur
   * l'Arabie saoudite ouvrait une fiche sans région, qui reproposait les
   * coupures US — exactement ce que le filtre venait de masquer.
   */
  const productHref = (slug: string) =>
    region === "all" ? `/codes/${slug}` : `/codes/${slug}?region=${encodeURIComponent(region)}`;

  /* ----------------------------- Facettes ----------------------------- */

  /**
   * Sous-ensemble sur lequel se CALCULENT les compteurs : tous les filtres
   * sauf la région (voir le commentaire dans la boucle). Mémorisé pour que
   * `facets` ne se recalcule pas à chaque rendu.
   */
  const facetScope = useMemo(() => {
    const range = PRICE_RANGES.find((item) => item.id === priceRange) ?? PRICE_RANGES[0];
    return products.filter((product) => {
      if (kind !== "all" && product.kind !== kind) return false;
      if (platform !== "all" && product.platform !== platform) return false;
      if (range.id !== "all") {
        const price = lowestPriceUsd(product);
        if (price == null || price < range.min || price >= range.max) return false;
      }
      return matchesDigitalSearch(product, query);
    });
  }, [products, kind, platform, priceRange, query]);

  /**
   * Les compteurs ne sont fiables que si le catalogue est réellement chargé.
   *
   * `products.length === 0` n'est pas un état « prêt » : soit c'est un
   * catalogue vide (rare), soit — bien plus souvent — les données ne sont pas
   * encore arrivées. Dans les deux cas, afficher « 0 » est un mensonge
   * pendant le chargement : on affiche un point de suspension (voir
   * `FacetCount`) et le vrai nombre dès que le catalogue est là. Le HTML
   * servi contient déjà les vrais compteurs : l'hydratation ne les change
   * pas, donc aucun écart serveur/client.
   */
  const catalogReady = products.length > 0;

  /**
   * Les quatre facettes (familles, plateformes, régions, prix) sont calculées
   * en UNE seule itération sur le catalogue (point 2 : `js-combine-iterations`).
   * Avant, chacune parcourait la liste — quatre passages sur jusqu'à 2 000
   * fiches à chaque changement de données. Un seul objet `facets` donc, dont
   * chaque facette déstructure sa partie.
   */
  const facets = useMemo(() => {
    const familyCounts = new Map<DigitalKind, number>();
    const platformCounts = new Map<string, number>();
    const regionCounts = new Map<string, number>();
    const priceCountsMap = new Map<PriceRangeId, number>();
    for (const range of PRICE_RANGES) priceCountsMap.set(range.id, 0);

    // Ensemble des régions réellement proposées par le rail, calculé UNE fois.
    // Un produit mondial est retenu pour CHACUNE d'elles (règle « GLOBAL
    // valable partout »). Sans cet ensemble, un produit mondial ne pouvait
    // incrémenter aucune facette pays alors qu'il apparaît bel et bien dans la
    // liste filtrée — c'est l'écart « compteur 4 / 8 résultats » corrigé ici.
    const offeredRegions = facetRegions(products, products.map((p) => p.regions).flat());

    // Compteurs CONTEXTUELS (défaut corrigé le 08/12/2026) : les facettes
    // doivent refléter les autres filtres actifs. Avant, « السعودية 6 »
    // s'affichait même avec la catégorie بطاقة هدايا active, où seules 3
    // fiches sont réellement proposées. Le compteur annonçait donc un chiffre
    // qu'aucun clic ne produisait.
    //
    // On applique catégorie, plateforme, prix et recherche — mais PAS la
    // région : c'est précisément la dimension que ce sélecteur sert à choisir,
    // et la neutraliser est ce qui permet d'afficher les autres régions.
    for (const product of facetScope) {
      familyCounts.set(product.kind, (familyCounts.get(product.kind) ?? 0) + 1);

      const platform = (product.platform ?? "").trim();
      if (platform) platformCounts.set(platform, (platformCounts.get(platform) ?? 0) + 1);

      // MÊME prédicat que le filtre : le compteur d'une région annonce
      // exactement le nombre de fiches que le clic affichera.
      for (const zone of matchableZones(product, offeredRegions)) {
        regionCounts.set(zone, (regionCounts.get(zone) ?? 0) + 1);
      }

      const price = lowestPriceUsd(product);
      if (price == null) continue;
      for (const range of PRICE_RANGES) {
        if (range.id === "all") {
          priceCountsMap.set("all", (priceCountsMap.get("all") ?? 0) + 1);
        } else if (price >= range.min && price < range.max) {
          priceCountsMap.set(range.id, (priceCountsMap.get(range.id) ?? 0) + 1);
        }
      }
    }

    // Toutes les familles restent proposées, y compris à 0 : un compteur
    // contextuel ne doit pas faire disparaître une catégorie du sélecteur,
    // sinon le visiteur ne peut plus en changer (« 0 » est une information).
  const families = FAMILY_ORDER.map((item) => ({
      kind: item,
      count: familyCounts.get(item) ?? 0,
    }));

    // Les plateformes proposées restent celles du CATALOGUE entier (le
    // sélecteur ne doit pas s'effondrer quand un compteur tombe à 0) ; seul
    // le compteur suit les filtres actifs.
    const allPlatforms = new Set<string>();
    for (const product of products) {
      const value = (product.platform ?? "").trim();
      if (value) allPlatforms.add(value);
    }
    const platforms = Array.from(allPlatforms).map(
      (value): [string, number] => [value, platformCounts.get(value) ?? 0],
    )
      .sort(
        (a, b) =>
          demandWeightFor(b[0]) - demandWeightFor(a[0]) ||
          b[1] - a[1] ||
          // Comparaison ASCII : l'ordre doit être identique en SSR et dans le
          // navigateur, sinon React signale une erreur d'hydratation.
          (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
      )
      .map(([value, count]) => ({ value, count }));

    // Le rail liste TOUTES les régions proposées, y compris celles dont le
    // compteur est 0 : une région vide reste informative (« تركيا 0 ») et ne
    // disparaît pas du rail au gré du stock — le compteur, lui, suit
    // exactement le filtre.
    const regions = sortRegionsForRail(
      Array.from(offeredRegions).map((value) => ({
        value,
        count: regionCounts.get(value) ?? 0,
      })),
    );

    return { families, platforms, regions, priceCounts: priceCountsMap };
  }, [facetScope, products]);

  const { families, platforms, regions, priceCounts } = facets;

  /**
   * Fiches mises en avant : les plus demandées du catalogue, calculées sur
   * l'ensemble (et non sur le résultat filtré) pour que l'étiquette ne
   * « saute » pas d'une carte à l'autre quand on filtre.
   */
  const popularSlugs = useMemo(() => new Set(topDemandSlugs(products, 8)), [products]);

  /* ----------------------------- Filtrage ----------------------------- */

  // Une recherche littérale sur le nom ou la plateforme uniquement : les
  // descriptions peuvent citer Binance comme paiement pour n'importe quel jeu.
  // Pas de valeur différée : ne jamais montrer les anciens jeux sous une nouvelle saisie.
  const filtered = useMemo(() => {
    const range = PRICE_RANGES.find((item) => item.id === priceRange) ?? PRICE_RANGES[0];

    const rows = products.filter((product) => {
      if (kind !== "all" && product.kind !== kind) return false;
      if (platform !== "all" && product.platform !== platform) return false;
      if (region !== "all" && !productMatchesRegion(product, region)) return false;
      if (range.id !== "all") {
        const price = lowestPriceUsd(product);
        if (price == null || price < range.min || price >= range.max) return false;
      }
      return matchesDigitalSearch(product, query);
    });

    if (sort === "popular") {
      return sortByDemand(rows);
    }
    if (sort === "price-asc") {
      rows.sort((a, b) => entryPrice(a) - entryPrice(b));
    } else if (sort === "price-desc") {
      rows.sort((a, b) => entryPrice(b) - entryPrice(a));
    } else if (sort === "name") {
      rows.sort((a, b) =>
        (ar ? a.titleAr : a.titleEn).localeCompare(ar ? b.titleAr : b.titleEn),
      );
    }
    return rows;
  }, [products, query, kind, platform, region, priceRange, sort, ar]);

  const activeFilters =
    (kind !== "all" ? 1 : 0) +
    (platform !== "all" ? 1 : 0) +
    (region !== "all" ? 1 : 0) +
    (priceRange !== "all" ? 1 : 0) +
    (query.trim() ? 1 : 0);

  // Réinitialisation en une seule écriture d'adresse (voir la vue) : le tri
  // est volontairement conservé, comme avant.
  const resetFilters = onResetFilters;

  const requestMessage = ar
    ? "مرحبا نخبة 👋 أبحث عن كود أو بطاقة هدايا غير مدرجة في الكتالوج."
    : "Hello Nukhba 👋 I'm looking for a code or gift card that isn't listed.";

  /* ------------------------------- Rendu ------------------------------- */

  const railSections = (
    <>
      {/* Familles */}
      <div className="border-b border-[var(--border)]/70 px-4 py-4">
        <p className="mb-2.5 text-[12px] font-black uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
          {ar ? "الأقسام" : "Sections"}
        </p>
        <ul className="space-y-0.5">
          <li>
            <RailButton
              active={kind === "all"}
              onClick={() => setKind("all")}
              icon={<LayoutGrid className="h-3.5 w-3.5" />}
              label={ar ? "كل المنتجات" : "All products"}
              count={products.length}
                ready={catalogReady}
            />
          </li>
          {families.map(({ kind: family, count }) => {
            const Icon = FAMILY_ICONS[family];
            return (
              <li key={family}>
                <RailButton
                  active={kind === family}
                  onClick={() => setKind(kind === family ? "all" : family)}
                  icon={<Icon className="h-3.5 w-3.5" />}
                  label={
                    ar ? DIGITAL_KIND_LABELS[family].ar : DIGITAL_KIND_LABELS[family].en
                  }
                  count={count}
                ready={catalogReady}
                />
              </li>
            );
          })}
        </ul>
      </div>

      {/* Plateformes */}
      {platforms.length > 1 && (
        <div className="border-b border-[var(--border)]/70 px-4 py-4">
          <p className="mb-2.5 text-[12px] font-black uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
            {ar ? "المنصات" : "Platforms"}
          </p>
          <ul className="space-y-0.5 lg:max-h-[13rem] lg:overflow-y-auto lg:pe-1">
            <li>
              <RailButton
                active={platform === "all"}
                onClick={() => setPlatform("all")}
                icon={<Gamepad2 className="h-3.5 w-3.5" aria-hidden="true" />}
                label={ar ? "كل المنصات" : "All platforms"}
                count={products.length}
                ready={catalogReady}
              />
            </li>
            {platforms.map((item) => (
              <li key={item.value}>
                <RailButton
                  active={platform === item.value}
                  onClick={() =>
                    setPlatform(platform === item.value ? "all" : item.value)
                  }
                  icon={<Gamepad2 className="h-3.5 w-3.5" aria-hidden="true" />}
                  label={item.value}
                  count={item.count}
                ready={catalogReady}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Régions */}
      {regions.length > 1 && (
        <div className="border-b border-[var(--border)]/70 px-4 py-4">
          <p className="mb-2.5 text-[12px] font-black uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
            {ar ? "المناطق" : "Regions"}
          </p>
          <ul className="space-y-0.5 lg:max-h-[13rem] lg:overflow-y-auto lg:pe-1">
            <li>
              <RailButton
                active={region === "all"}
                onClick={() => setRegion("all")}
                icon={<Globe2 className="h-3.5 w-3.5" />}
                label={ar ? "كل المناطق" : "All regions"}
                count={products.length}
                ready={catalogReady}
              />
            </li>
            {regions.map((item) => (
              <li key={item.value}>
                <RailButton
                  active={region === item.value}
                  onClick={() => setRegion(region === item.value ? "all" : item.value)}
                  icon={<Globe2 className="h-3.5 w-3.5" />}
                  label={regionLabel(item.value, locale)}
                  count={item.count}
                ready={catalogReady}
                  hint={isCryptoRegion(item.value) ? "USDT" : undefined}
                  hintLabel={
                    ar
                      ? "منطقة أساسية — الدفع بعملة USDT"
                      : "Priority region — payable in USDT"
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Prix */}
      <div className="border-b border-[var(--border)]/70 px-4 py-4">
        <p className="mb-2.5 text-[12px] font-black uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
          {ar ? "السعر" : "Price"}
        </p>
        <ul className="space-y-0.5">
          {PRICE_RANGES.map((range) => (
            <li key={range.id}>
              <RailButton
                active={priceRange === range.id}
                onClick={() => setPriceRange(range.id)}
                icon={<Wallet className="h-3.5 w-3.5" aria-hidden="true" />}
                label={priceRangeLabel(range.id, ar)}
                count={priceCounts.get(range.id) ?? 0}
                ready={catalogReady}
              />
            </li>
          ))}
        </ul>
      </div>

      {/* Carte d'aide */}
      <div className="px-4 py-4">
        <div className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--secondary)]/50 p-3.5">
          <p className="inline-flex items-center gap-1.5 text-[12px] font-black">
            <LifeBuoy className="h-3.5 w-3.5 text-[var(--accent)]" />
            {ar ? "لعبة غير موجودة؟" : "Game not listed?"}
          </p>
          <p className="mt-1.5 text-[11.5px] leading-5 text-[var(--muted-foreground)]">
            {ar
              ? "نوفّر أكواد معظم الألعاب عند الطلب — أرسل اسم اللعبة والمنطقة."
              : "We source most games on request — send us the game and the region."}
          </p>
          <a
            href={whatsappLink(siteConfig.whatsapp, requestMessage)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2.5 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[11.5px] font-black text-[var(--accent-foreground)] transition-colors hover:bg-[var(--accent-hover)]"
          >
            {ar ? "اطلبها عبر واتساب" : "Request on WhatsApp"}
          </a>
        </div>
      </div>
    </>
  );

  return (
    <div>
      {/* ───────────────── Barre de filtres (collante) ───────────────── */}
      <div className="sticky top-[var(--public-header-height,4.25rem)] z-30 border-b border-[var(--border)] bg-[var(--background)]/92 backdrop-blur-md">
        <div className="site-container px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 py-3">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 opacity-40" aria-hidden="true" />
              <input
                type="search"
                name="q"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={
                  ar ? "ابحث عن لعبة أو كود أو بطاقة…" : "Search a game, a code, a card…"
                }
                aria-label={ar ? "بحث في الكتالوج" : "Search the catalogue"}
                className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--card)] pe-10 ps-10 text-[13.5px] outline-none transition-colors focus:border-[var(--accent)]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label={ar ? "مسح البحث" : "Clear search"}
                  className="absolute end-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Tri */}
            <div className="relative hidden sm:block">
              <ArrowUpDown className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" />
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as SortId)}
                aria-label={ar ? "ترتيب" : "Sort"}
                className="h-11 cursor-pointer appearance-none rounded-full border border-[var(--border)] bg-[var(--card)] pe-8 ps-9 text-[12.5px] font-bold outline-none transition-colors focus:border-[var(--accent)]"
              >
                <option value="popular">{ar ? "الأكثر طلباً" : "Most popular"}</option>
                <option value="price-asc">{ar ? "السعر: الأقل أولاً" : "Price: low to high"}</option>
                <option value="price-desc">{ar ? "السعر: الأعلى أولاً" : "Price: high to low"}</option>
                <option value="name">{ar ? "الاسم (أ-ي)" : "Name (A–Z)"}</option>
              </select>
              <ChevronDown className="pointer-events-none absolute end-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" aria-hidden="true" />
            </div>

            {/* Filtres (mobile) */}
            <button
              type="button"
              onClick={() => setFiltersOpen((open) => !open)}
              aria-expanded={filtersOpen}
              aria-controls="catalog-filters"
              className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)] px-4 text-[12.5px] font-bold lg:hidden"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              {ar ? "فلترة" : "Filters"}
              {activeFilters > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--accent)] px-1 text-[10.5px] font-black text-[var(--accent-foreground)]">
                  {activeFilters}
                </span>
              )}
            </button>
          </div>

          {/* Familles en pastilles (défilement horizontal sur mobile) */}
          {families.length > 0 && (
            <div className="scroll-x -mx-4 flex gap-2 px-4 pb-3 sm:mx-0 sm:px-0">
              <FamilyChip
                active={kind === "all"}
                onClick={() => setKind("all")}
                label={ar ? "كل المنتجات" : "All products"}
                count={products.length}
                ready={catalogReady}
              />
              {families.map(({ kind: family, count }) => {
                const Icon = FAMILY_ICONS[family];
                return (
                  <FamilyChip
                    key={family}
                    active={kind === family}
                    onClick={() => setKind(kind === family ? "all" : family)}
                    icon={<Icon className="h-3.5 w-3.5" />}
                    label={
                      ar ? DIGITAL_KIND_LABELS[family].ar : DIGITAL_KIND_LABELS[family].en
                    }
                    count={count}
                ready={catalogReady}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ────────────────────── Rail + grille ────────────────────── */}
      <div className="site-container px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="lg:grid lg:grid-cols-[250px_minmax(0,1fr)] lg:items-start lg:gap-7">
          {/* Rail vertical : premier dans le DOM → gauche en LTR, droite en RTL */}
          <aside
            id="catalog-filters"
            className={`${
              filtersOpen ? "block" : "hidden"
            } mb-5 lg:sticky lg:top-[calc(var(--public-header-height,4.25rem)+7.5rem)] lg:mb-0 lg:block`}
          >
            <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-xs)]">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)]/70 px-4 py-3">
                <p className="inline-flex items-center gap-1.5 text-[12.5px] font-black">
                  <Store className="h-4 w-4 text-[var(--accent)]" />
                  {ar ? "تصفية النتائج" : "Filter the store"}
                </p>
                {activeFilters > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="min-h-9 cursor-pointer text-[12px] font-bold text-[var(--accent)] hover:underline"
                  >
                    {ar ? "إعادة تعيين" : "Reset"}
                  </button>
                )}
              </div>
              <div className="max-h-[60dvh] overflow-y-auto overscroll-contain lg:max-h-[calc(100vh-13rem)]">
                {railSections}
              </div>
              <div className="border-t border-[var(--border)]/70 p-3 lg:hidden">
                <button
                  type="button"
                  onClick={() => setFiltersOpen(false)}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full bg-[var(--primary)] px-4 text-[12.5px] font-black text-[var(--primary-foreground)]"
                >
                  {ar ? `عرض النتائج (${filtered.length})` : `Show results (${filtered.length})`}
                </button>
              </div>
            </div>
          </aside>

          {/* Résultats */}
          <div className="min-w-0">
            <h2 className="sr-only">{ar ? "المنتجات" : "Products"}</h2>
            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              {/* Annoncé par les lecteurs d'écran à chaque changement de filtre. */}
              <p role="status" aria-live="polite" className="text-[12.5px] font-bold tabular-nums text-[var(--muted-foreground)]">
                {ar
                  ? `${filtered.length} منتج من ${products.length}`
                  : `${filtered.length} of ${products.length} products`}
              </p>

              {/* Filtres actifs, retirables un par un */}
              {kind !== "all" && (
                <ActiveChip
                  label={
                    ar ? DIGITAL_KIND_LABELS[kind].ar : DIGITAL_KIND_LABELS[kind].en
                  }
                  onRemove={() => setKind("all")}
                />
              )}
              {platform !== "all" && (
                <ActiveChip label={platform} onRemove={() => setPlatform("all")} />
              )}
              {region !== "all" && (
                <ActiveChip
                  label={regionLabel(region, locale)}
                  onRemove={() => setRegion("all")}
                />
              )}
              {priceRange !== "all" && (
                <ActiveChip
                  label={priceRangeLabel(priceRange, ar)}
                  onRemove={() => setPriceRange("all")}
                />
              )}
              {activeFilters > 1 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="cursor-pointer text-[11.5px] font-bold text-[var(--muted-foreground)] underline-offset-2 hover:text-[var(--accent)] hover:underline"
                >
                  {ar ? "مسح الكل" : "Clear all"}
                </button>
              )}

              {/* Tri (mobile) */}
              <div className="relative ms-auto sm:hidden">
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value as SortId)}
                  aria-label={ar ? "ترتيب" : "Sort"}
                  className="h-11 cursor-pointer rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 text-[12.5px] font-bold outline-none transition-colors focus:border-[var(--accent)]"
                >
                  <option value="popular">{ar ? "الأكثر طلباً" : "Popular"}</option>
                  <option value="price-asc">{ar ? "الأقل سعراً" : "Price ↑"}</option>
                  <option value="price-desc">{ar ? "الأعلى سعراً" : "Price ↓"}</option>
                  <option value="name">{ar ? "الاسم" : "Name"}</option>
                </select>
              </div>
            </div>

            {filtered.length === 0 ? (
              <div role="status" className="card-surface p-10 text-center sm:p-14">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)]">
                  <Package className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="mt-4 text-xl font-black">
                  {ar ? "غير موجود — لا يوجد منتج مطابق" : "Does not exist — no matching product"}
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-[var(--muted-foreground)]">
                  {ar
                    ? "لا يوجد منتج يطابق بحثك والفلاتر المحددة. جرّب اسماً آخر أو امسح الفلاتر."
                    : "No product matches your search and selected filters. Try another name or clear the filters."}
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-[var(--border)] px-5 text-sm font-bold transition-colors hover:border-[var(--accent)]"
                  >
                    {ar ? "مسح الفلاتر" : "Clear filters"}
                  </button>
                  <a
                    href={whatsappLink(siteConfig.whatsapp, requestMessage)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-black text-[var(--accent-foreground)] transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    {ar ? "اطلبها عبر واتساب" : "Request it on WhatsApp"}
                  </a>
                </div>
              </div>
            ) : (
              <div className="gaming-product-grid grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
                {filtered.map((product, index) => {
                  const visual = productVisual(product);
                  const visualFit = productVisualFit(product);
                  // ── Carte contextualisée à la région sélectionnée ──
                  // Défaut corrigé (08/12/2026) : sous l'Arabie saoudite,
                  // PlayStation affichait « États-Unis » et 10,80 USDT — la
                  // coupure US, la moins chère du catalogue — alors que la
                  // seule offre vendable sur place était SAR 70 = 19,10 USDT.
                  // Prix, badge et montants suivent désormais les coupures
                  // RÉELLEMENT proposables dans la région active. Aucune
                  // donnée n'est modifiée : on choisit seulement l'affichage.
                  const from = lowestPriceInRegion(product, region) ?? (region === "all" ? lowestPriceUsd(product) : null);
                  const KindIcon = FAMILY_ICONS[product.kind] ?? Tag;
                  const primaryRegion =
                    region === "all" ? primaryRegionOf(product) : primaryRegionInContext(product, region);
                  // Seules les coupures de la région et les coupures mondiales
                  // sont listées ; celles d'un autre pays sont masquées ici et
                  // restent achetables dans leur propre région.
                  const denominations = (
                    region === "all"
                      ? product.denominations.filter((denomination) => denomination.available)
                      : denominationsForRegion(product.denominations, region)
                  ).slice(0, 4);

                  return (
                    <CardShell key={product.slug} index={index}>
                      {/* Jaquette */}
                      {/* Doublon du lien « Détails » : retiré du parcours clavier
                          et des lecteurs d'écran (un seul arrêt par carte). */}
                      {/*
                        Conteneur d'image à RATIO CONSTANT (2:3).
                        Le ratio est porté par le conteneur, pas par l'image :
                        toutes les cartes ont donc exactement la même hauteur
                        d'image, quelle que soit la source (jaquette 2:3,
                        visuel admin d'un autre ratio, ou repli généré).
                        `shrink-0` empêche la compression en grille serrée.
                      */}
                      <Link
                        href={productHref(product.slug)}
                        tabIndex={-1}
                        aria-hidden="true"
                        className="relative block aspect-[2/3] w-full shrink-0 overflow-hidden bg-[#0b1220]"
                      >
                        {visual ? (
                          visualFit === "contain" ? (
                            /* Visuel admin : ratio mesuré au chargement —
                               2:3 = plein cadre, sinon contenu sur fond flou. */
                            <AdminCoverImage
                              src={visual}
                              alt={
                                ar
                                  ? `صورة ${displayName(product)}`
                                  : `${displayName(product)} product visual`
                              }
                              sizes="(max-width: 359px) 100vw, (max-width: 767px) 50vw, (max-width: 1023px) 33vw, 22vw"
                              priority={index < 2}
                            />
                          ) : (
                            <Image
                              src={visual}
                              alt={
                                ar
                                  ? `غلاف ${displayName(product)}`
                                  : `${displayName(product)} cover art`
                              }
                              width={600}
                              height={900}
                              sizes="(max-width: 359px) 100vw, (max-width: 767px) 50vw, (max-width: 1023px) 33vw, 22vw"
                              quality={75}
                              loading={index < 2 ? "eager" : "lazy"}
                              fetchPriority={index === 0 ? "high" : "auto"}
                              className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.045]"
                            />
                          )
                        ) : (
                          <FallbackArt
                            product={product}
                            initials={initialsOf(product)}
                            name={displayName(product)}
                          />
                        )}

                        {/* Voile bas : lisibilité des étiquettes */}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-[linear-gradient(180deg,transparent_0%,rgba(3,7,18,0.72)_100%)]"
                        />

                        {/* Badges en flux : ils passent à la ligne au lieu de
                            se superposer quand la carte devient étroite. */}
                        <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap items-start gap-1">
                          <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-white/25 bg-black/55 px-2 py-0.5 text-[10px] font-black text-white backdrop-blur-md">
                            <KindIcon className="h-2.5 w-2.5 shrink-0" />
                            {ar
                              ? DIGITAL_KIND_LABELS[product.kind].ar
                              : DIGITAL_KIND_LABELS[product.kind].en}
                          </span>

                          {/* Les 8 fiches les plus demandées : repère visuel
                              posé une fois pour toutes sur le catalogue. */}
                          {popularSlugs.has(product.slug) && (
                            <span
                              className="inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black text-[var(--accent-foreground)] shadow-[var(--shadow-xs)]"
                              style={{ background: "var(--accent)" }}
                            >
                              <Flame className="h-2.5 w-2.5 shrink-0" />
                              {ar ? "مطلوب" : "Popular"}
                            </span>
                          )}
                        </div>

                        <div className="absolute inset-x-1.5 bottom-1.5 flex flex-wrap items-center gap-1">
                          <span className="inline-flex items-center gap-1 rounded-md border border-white/25 bg-white/12 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                            <Gamepad2 className="h-2.5 w-2.5" aria-hidden="true" />
                            {product.platform || "—"}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md border border-white/25 bg-white/12 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                            <Globe2 className="h-2.5 w-2.5" />
                            {regionLabel(primaryRegion, locale)}
                          </span>
                        </div>
                      </Link>

                      {/* Contenu */}
                      <div className="flex flex-1 flex-col p-2.5">
                        <h3 className="line-clamp-2 text-[13.5px] font-black leading-[1.3] tracking-[-0.01em] sm:text-[14.5px]">
                          {displayName(product)}
                        </h3>

                        {denominations.length > 0 && (
                          <p className="mt-0.5 line-clamp-1 text-[11.5px] font-semibold text-[var(--muted-foreground)]" dir="ltr">
                            {denominations
                              .map((denomination) =>
                                denominationLabel(denomination, locale),
                              )
                              .join(" · ")}
                          </p>
                        )}

                        {/* Carte strictement régionale : l'avertissement doit
                            être visible AVANT le clic sur la fiche. */}
                        <RegionalAlert regions={product.regions} compact className="mt-1.5" />

                        {/* Prix toujours lisible : jamais de troncature, et
                            bouton pleine largeur sous le prix en mobile. */}
                        <div className="mt-auto flex flex-col gap-1.5 pt-2 sm:flex-row sm:items-end sm:justify-between sm:gap-2">
                          <div className="min-w-0">
                            <div className="text-[12px] font-bold uppercase tracking-wide text-[var(--muted-foreground)]">
                              {ar ? "ابتداءً من" : "From"}
                            </div>
                            {from != null ? (
                              <Price
                                usd={from}
                                className="block whitespace-normal break-words text-[16px] font-black leading-6 text-[var(--accent)]"
                              />
                            ) : (
                              <span className="text-[12px] font-bold text-[var(--muted-foreground)]">
                                {ar ? "قريباً" : "Soon"}
                              </span>
                            )}
                          </div>
                          <Link
                            href={productHref(product.slug)}
                            className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-1 rounded-full bg-[var(--primary)] px-3.5 text-[12px] font-black text-[var(--primary-foreground)] transition-opacity hover:opacity-90 sm:w-auto"
                          >
                            {ar ? "التفاصيل" : "Details"}
                            <span className="sr-only"> — {displayName(product)}</span>
                          </Link>
                        </div>
                      </div>
                    </CardShell>
                  );
                })}
              </div>
            )}

            {/* Bandeau de réassurance, comme le bas de rayon d'une boutique */}
            <div className="mt-7 grid gap-2.5 sm:grid-cols-3">
              {[
                {
                  icon: <Zap className="h-4 w-4" aria-hidden="true" />,
                  title: ar ? "تسليم إلكتروني فوري" : "Instant digital delivery",
                  text: ar ? "الكود إلى بريدك بعد تأكيد الدفع." : "Your code lands in your inbox after payment.",
                },
                {
                  icon: <Layers className="h-4 w-4" aria-hidden="true" />,
                  title: ar ? "أكواد أصلية" : "Genuine codes",
                  text: ar ? "من موزّع رسمي، دون وسيط." : "Sourced from the official distributor.",
                },
                {
                  icon: <Check className="h-4 w-4" aria-hidden="true" />,
                  title: ar ? "دفع بالعملات الرقمية" : "Crypto payment",
                  text: ar ? "USDT وغيرها من الشبكات." : "USDT and other low-fee networks.",
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="flex items-start gap-2.5 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--secondary)]/40 px-3.5 py-3"
                >
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--accent)]/15 text-[var(--accent)]">
                    {item.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-black">{item.title}</span>
                    <span className="block text-[12px] leading-4 text-[var(--muted-foreground)]">
                      {item.text}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ Sous-composants ---------------------------- */

/** Ligne de facette du rail : libellé + compteur, état actif accentué. */
/**
 * Enveloppe d'une carte de la grille.
 *
 * La vitrine affiche TOUT le catalogue d'un coup (choix produit : le client
 * doit pouvoir parcourir l'offre complète sans cliquer). Avec 399 fiches — et
 * jusqu'à 2 000 au plafond du fournisseur — deux précautions rendent la page
 * tenable sur un mobile :
 *
 *  - **`content-visibility: auto`** : le navigateur ne calcule et ne peint que
 *    les cartes visibles, les autres coûtent une ligne de HTML. `auto` dans
 *    `contain-intrinsic-size` mémorise la hauteur réelle après le premier
 *    rendu, donc aucun saut de mise en page au défilement ;
 *  - **animation d'apparition limitée aux premières cartes** : `whileInView`
 *    installe un observateur par carte. Au-delà de la première ligne, une
 *    apparition au défilement n'apporte rien mais coûte cher.
 */
const REVEAL_LIMIT = 16;

const CARD_CLASS =
  "group flex flex-col overflow-hidden rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-xs)] transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-[color-mix(in_srgb,var(--accent)_55%,var(--border))] hover:shadow-[var(--shadow-md)]";

const CARD_STYLE: React.CSSProperties = {
  contentVisibility: "auto",
  containIntrinsicSize: "auto 430px",
};

function CardShell({
  index,
  children,
}: {
  index: number;
  children: React.ReactNode;
}) {
  if (index >= REVEAL_LIMIT) {
    return (
      <article className={CARD_CLASS} style={CARD_STYLE}>
        {children}
      </article>
    );
  }
  return (
    <m.article
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-30px" }}
      transition={{ duration: 0.32, delay: Math.min(index * 0.035, 0.21) }}
      className={CARD_CLASS}
      style={CARD_STYLE}
    >
      {children}
    </m.article>
  );
}

function RailButton({
  active,
  onClick,
  icon,
  label,
  count,
  ready = true,
  hint,
  hintLabel,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  count: number;
  /**
   * `false` tant que le catalogue n'est pas disponible : le compteur
   * affiche un point de suspension au lieu d'un « 0 » trompeur.
   */
  ready?: boolean;
  /** Pastille courte affichée avant le compteur (« USDT »). */
  hint?: string;
  /** Explication de la pastille (infobulle + lecteurs d'écran). */
  hintLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={hint ? hintLabel : undefined}
      className={`flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-[7px] text-start text-[12.5px] transition-colors ${
        active
          ? "bg-[var(--accent)]/14 font-black text-[var(--foreground)]"
          : "font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]"
      }`}
    >
      <span className={active ? "text-[var(--accent)]" : "opacity-55"}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && (
        <span
          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ${
            active
              ? "bg-[var(--accent-foreground)]/20 text-[var(--accent-foreground)]"
              : "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-[var(--accent)]"
          }`}
        >
          {hint}
        </span>
      )}
      <FacetCount count={count} active={active} ready={ready} />
    </button>
  );
}

/** Pastille de famille de la barre de filtres. */
  function FamilyChip({
    active,
    onClick,
    icon,
    label,
    count,
    ready = true,
  }: {
    active: boolean;
    onClick: () => void;
    icon?: React.ReactNode;
    label: string;
    count: number;
    /** `false` tant que le catalogue n'est pas disponible (voir FacetCount). */
    ready?: boolean;
  }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] transition-colors ${
        active
          ? "border-[var(--primary)] bg-[var(--primary)] font-black text-[var(--primary-foreground)]"
          : "border-[var(--border)] bg-[var(--card)] font-semibold hover:border-[var(--accent)]"
      }`}
    >
      {icon}
      {label}
      <FacetCount count={count} active={active} ready={ready} />
    </button>
  );
}

/** Filtre actif retirable (ligne de résultats). */
function ActiveChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  const { locale } = useI18n();
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={locale === "ar" ? `إزالة الفلتر: ${label}` : `Remove filter: ${label}`}
      className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-2.5 py-0.5 text-[12px] font-bold text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]/20"
    >
      {label}
      <X className="h-3 w-3 opacity-60" aria-hidden="true" />
    </button>
  );
}

/**
 * Visuel de repli d'une fiche sans jaquette : dégradé construit autour de la
 * couleur de la fiche + initiales du jeu. Aucun cadre gris, aucune image
 * distante en échec — la carte reste identifiable même hors correspondance.
 */
function FallbackArt({
  product,
  initials,
  name,
}: {
  product: DigitalCatalogItem;
  initials: string;
  name: string;
}) {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden"
      style={{
        background: `radial-gradient(115% 85% at 20% 0%, ${product.color}f2 0%, ${product.color}77 34%, #0a1120 76%)`,
      }}
    >
      {/* Trame discrète : donne une texture « produit » plutôt qu'un aplat. */}
      <div className="absolute inset-0 opacity-[0.14] [background-image:linear-gradient(rgba(255,255,255,.55)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.55)_1px,transparent_1px)] [background-size:24px_24px]" />
      {/* Halo lumineux derrière le monogramme. */}
      <div
        className="absolute left-1/2 top-[38%] h-40 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl"
        style={{ background: `${product.color}aa` }}
      />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-4 pb-8">
        <span className="grid h-16 w-16 place-items-center rounded-[1.15rem] border border-white/25 bg-white/12 text-[22px] font-black tracking-tight text-white shadow-[0_10px_30px_-12px_rgba(0,0,0,0.85)] backdrop-blur-sm">
          {initials}
        </span>
        <span className="line-clamp-2 text-center text-[12.5px] font-black leading-tight text-white/85 [text-shadow:0_1px_10px_rgba(0,0,0,0.65)]">
          {name}
        </span>
      </div>
    </div>
  );
}

/**
 * Visuel de marque enregistré en admin (`product.image`) : son ratio est
 * inconnu à l'avance. Au chargement, on mesure le ratio RÉEL de l'image :
 *  - 2:3 (600×900) → `object-cover` : l'image remplit toute la carte ;
 *  - tout autre ratio (souvent 16:9) → `object-contain` sur fond flou issu
 *    d'elle-même : le logo n'est jamais rogné.
 * Les cartes non conformes sont donc ajustées automatiquement.
 */
function AdminCoverImage({
  src,
  alt,
  sizes,
  priority,
}: {
  src: string;
  alt: string;
  sizes: string;
  priority: boolean;
}) {
  const [offRatio, setOffRatio] = useState(false);
  return (
    <>
      <Image
        src={src}
        alt=""
        aria-hidden="true"
        width={600}
        height={900}
        sizes={sizes}
        quality={75}
        className="absolute inset-0 h-full w-full scale-110 object-cover opacity-55 blur-xl"
      />
      <div aria-hidden="true" className="absolute inset-0 bg-black/25" />
      <Image
        src={src}
        alt={alt}
        width={600}
        height={900}
        sizes={sizes}
        quality={80}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        onLoad={(event) => {
          const img = event.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            const ratio = img.naturalWidth / img.naturalHeight;
            if (Math.abs(ratio - 2 / 3) > 0.03) setOffRatio(true);
          }
        }}
        className={
          offRatio
            ? "absolute inset-0 h-full w-full object-contain object-center p-2.5 transition-transform duration-500 ease-out group-hover:scale-[1.045]"
            : "absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.045]"
        }
      />
    </>
  );
}
