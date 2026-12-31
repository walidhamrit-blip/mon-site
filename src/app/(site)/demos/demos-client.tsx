"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { Heart, LayoutGrid, List, Search, Shuffle, X } from "lucide-react";
import { useSiteConfig, useSiteContent } from "@/components/site-provider";
import { collectAllDemos } from "@/lib/site-types";
import { sortDemosByRecency } from "@/lib/demo-order";
import { getDemoPreview } from "@/lib/preview-manifest";
import { imageOptimizationProps } from "@/lib/image-source";
import { useI18n } from "@/lib/i18n";
import {
  resolveDemoClassification,
  resolvePlanPriceBreakdown,
  type DemoClassification,
  type PlanPriceBreakdown,
} from "@/lib/classification";
import { ModelPriceBreakdown } from "@/components/model-price-breakdown";
import { DemoCard } from "@/components/demo-card";
import { PageMotion } from "@/components/services-experience/motion";
import { PriceFigure } from "@/components/services-experience/price";
import {
  Arrow,
  DisplayTitle,
  Eyebrow,
  HeroTitle,
  Pill,
  delay,
} from "@/components/services-experience/ui";
import { HalftoneWordmark } from "@/components/services-experience/halftone";
import { LocalizedLink as Link } from "@/components/localized-link";
import { whatsappLink } from "@/lib/utils";
import type { Demo } from "@/lib/site-types";
import { DemosLatest } from "./demos-latest";
import { DemosListView } from "./demos-list-view";
import { DemosOutro } from "./demos-outro";
import { useDemosCopy } from "./demos-copy";

// L'aperçu rapide (et la visionneuse qu'il embarque) ne se chargent qu'à
// la première ouverture : la page catalogue reste légère.
const DemosQuickPreview = dynamic(
  () => import("./demos-quick-preview").then((m) => m.DemosQuickPreview),
  { ssr: false },
);

interface Entry {
  demo: Demo;
  classification: DemoClassification | null;
  haystack: string;
}

interface Group {
  tier: number;
  name: string;
  nameEn: string;
  breakdown: PlanPriceBreakdown;
  entries: Entry[];
}

/** Recherche insensible aux accents et aux variantes arabes (ة/ه، ى/ي…). */
function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u064b-\u065f]/g, "")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[إأآ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي");
}

const FAVOURITES_KEY = "nukhba-demo-favourites-v1";
type SectorFilter = "all" | "saved" | string;
type GalleryView = "grid" | "list";

/**
 * Page /demos refondue d'après le dossier Drive « refonte page demos » :
 * ouverture éditoriale (mot en demi-teinte, ruban cliquable, chiffres),
 * section « Derniers » en accordéon, galerie filtrable par secteur avec
 * favoris et aperçu rapide, puis prix/étapes/contact. Le catalogue, les
 * prix et les fiches restent ceux du site (admin + plans réels) ; l'en-
 * tête et le pied de page sont ceux du site, pas ceux du prototype.
 */
export function DemosClient() {
  const siteContent = useSiteContent();
  const demos = useMemo(
    () => sortDemosByRecency(collectAllDemos(siteContent)),
    [siteContent],
  );
  const config = useSiteConfig();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const t = useDemosCopy();

  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<SectorFilter>("all");
  const [view, setView] = useState<GalleryView>("grid");
  const [favs, setFavs] = useState<string[]>([]);
  const [previewSlug, setPreviewSlug] = useState("");
  const [previewList, setPreviewList] = useState<string[]>([]);

  // Favoris : lus au montage (rien côté serveur, donc aucun mismatch
  // d'hydratation), puis persistés à chaque changement.
  const skipSave = useRef(true);
  const surpriseCursor = useRef(0);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FAVOURITES_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // Hydratation unique depuis le stockage local (aucun favori
          // côté serveur) : pas de rendu en cascade, comme theme-provider.
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setFavs(parsed.filter((v): v is string => typeof v === "string"));
        }
      }
    } catch {
      /* stockage indisponible */
    }
  }, []);
  useEffect(() => {
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    try {
      window.localStorage.setItem(FAVOURITES_KEY, JSON.stringify(favs));
    } catch {
      /* stockage indisponible */
    }
  }, [favs]);

  const toggleFav = (slug: string) =>
    setFavs((current) =>
      current.includes(slug)
        ? current.filter((s) => s !== slug)
        : [...current, slug],
    );

  const entries = useMemo<Entry[]>(
    () =>
      demos.map((demo) => ({
        demo,
        classification: resolveDemoClassification(demo, config.pricing.plans),
        haystack: normalizeSearch(
          [
            demo.title,
            demo.titleEn,
            demo.sector,
            demo.sectorAr,
            demo.sectorEn,
            demo.description,
            demo.descriptionEn,
            ...(demo.features ?? []),
            ...(demo.featuresEn ?? []),
          ].join(" "),
        ),
      })),
    [demos, config.pricing.plans],
  );

  const groups = useMemo<Group[]>(() => {
    const byTier = new Map<number, Entry[]>();
    for (const entry of entries) {
      const tier = entry.classification?.tier ?? 1;
      byTier.set(tier, [...(byTier.get(tier) ?? []), entry]);
    }
    return config.pricing.plans
      .map((plan, index) => ({
        tier: index + 1,
        name: plan.name,
        nameEn: plan.nameEn,
        breakdown: resolvePlanPriceBreakdown(plan),
        entries: byTier.get(index + 1) ?? [],
      }))
      .filter((group) => group.entries.length > 0)
      .sort((a, b) => a.tier - b.tier);
  }, [entries, config.pricing.plans]);

  const sectorChips = useMemo(() => {
    const bySector = new Map<string, { ar: string; en: string; count: number }>();
    for (const demo of demos) {
      const current = bySector.get(demo.sector);
      if (current) current.count += 1;
      else bySector.set(demo.sector, { ar: demo.sectorAr, en: demo.sectorEn, count: 1 });
    }
    return [...bySector.entries()].map(([id, v]) => ({ id, ...v }));
  }, [demos]);

  const query = normalizeSearch(q.trim());
  const matches = (entry: Entry) => {
    if (filter === "saved" && !favs.includes(entry.demo.slug)) return false;
    if (filter !== "all" && filter !== "saved" && entry.demo.sector !== filter) return false;
    return !query || entry.haystack.includes(query);
  };

  const visibleGroups = groups.map((group) => ({
    ...group,
    entries: group.entries.filter(matches),
  }));
  const visibleEntries = entries.filter(matches);
  const visibleDemos = visibleEntries.map(({ demo }) => demo);
  const totalVisible = visibleDemos.length;

  const bySlug = useMemo(
    () => new Map(demos.map((demo) => [demo.slug, demo])),
    [demos],
  );
  const openPreview = (demo: Demo, ids: string[] = visibleDemos.map((d) => d.slug)) => {
    setPreviewList(ids);
    setPreviewSlug(demo.slug);
  };
  const previewDemo = previewSlug ? bySlug.get(previewSlug) : undefined;
  const previewNeighbours = previewList
    .map((slug) => bySlug.get(slug))
    .filter((d): d is Demo => Boolean(d));
  const existingFavs = demos.filter((d) => favs.includes(d.slug));

  const lowestPrice = useMemo(() => {
    const prices = config.pricing.plans
      .map((plan) => plan.priceUsd)
      .filter((v): v is number => typeof v === "number" && v > 0);
    return prices.length ? Math.min(...prices) : null;
  }, [config.pricing.plans]);
  const sectorCount = sectorChips.length;
  const city = ar ? config.market?.cityAr : config.market?.cityEn;
  const country = ar ? config.market?.countryAr : config.market?.countryEn;
  const latestDemos = demos.slice(0, 6);
  const marqueeDemos = demos.slice(0, 14);

  return (
    <div id="demos-experience" className="svx">
      <PageMotion rootId="demos-experience" revision={locale} />

      {/* ── Ouverture ── */}
      <section className="svx-sec dmx-hero" data-tone="base" id="top">
        <div className="svx-wrap">
          <div className="dmx-hero-top">
            <Eyebrow>{t.eyebrow(city || (ar ? "طرابلس" : "Tripoli"), country || (ar ? "ليبيا" : "Libya"))}</Eyebrow>
            <p className="svx-label hidden items-center gap-3 text-[var(--muted)] sm:flex" aria-hidden="true">
              <span className="h-px w-8 bg-current" />
              {t.scroll}
            </p>
          </div>
          <div className="svx-wordmark" aria-hidden="true">
            <HalftoneWordmark key={locale} text={t.word} />
          </div>
          <div className="svx-hero-grid">
            <HeroTitle lines={t.hero} />
            <div className="svx-hero-side">
              <p>{t.heroText}</p>
              <div className="svx-actions">
                <Pill href="#demos-gallery" magnetic>
                  {t.browse}
                </Pill>
                {demos.length > 0 && (
                  <button
                    type="button"
                    className="svx-btn svx-btn--ghost"
                    onClick={() => {
                      // Curseur déterministe : chaque clic avance dans la
                      // liste par pas de 7 — effet « surprise » sans
                      // fonction impure pendant le rendu.
                      const index =
                        (surpriseCursor.current * 7 + 3) % demos.length;
                      surpriseCursor.current += 1;
                      const pick = demos[index];
                      if (pick) {
                        openPreview(pick, demos.map((d) => d.slug));
                      }
                    }}
                  >
                    <span>{t.surprise}</span>
                    <span className="svx-btn-chip">
                      <Shuffle className="h-[17px] w-[17px]" aria-hidden="true" />
                    </span>
                  </button>
                )}
              </div>
              <p className="dmx-note">{t.note}</p>
              <Link
                href="/pricing#website-guide"
                className="svx-ulink inline-flex min-h-11 items-center gap-2 text-sm font-bold"
              >
                {t.guideLink}
                <Arrow />
              </Link>
            </div>
          </div>
        </div>

        {marqueeDemos.length > 0 && (
          <div className="dmx-marquee mt-14" dir="ltr">
            <div className="dmx-marquee-track">
              {[...marqueeDemos, ...marqueeDemos].map((demo, i) => {
                const demoTitle = ar ? demo.title : demo.titleEn;
                const src = getDemoPreview(demo, "desktop").src;
                return (
                  <button
                    key={`${demo.slug}-${i}`}
                    type="button"
                    className="dmx-marquee-item"
                    tabIndex={i < marqueeDemos.length ? 0 : -1}
                    aria-hidden={i >= marqueeDemos.length || undefined}
                    aria-label={`${t.preview}: ${demoTitle}`}
                    onClick={() => openPreview(demo)}
                  >
                    <Image
                      src={src}
                      alt=""
                      width={640}
                      height={400}
                      sizes="(max-width: 768px) 240px, 340px"
                      loading="lazy"
                      decoding="async"
                      {...imageOptimizationProps(src)}
                    />
                    <span dir="auto">{demoTitle}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="svx-wrap">
          <dl className="dmx-facts">
            <div>
              <dt className="svx-label text-[var(--muted)]">{t.facts[0]}</dt>
              <dd className="svx-display svx-num">{demos.length}</dd>
            </div>
            <div>
              <dt className="svx-label text-[var(--muted)]">{t.facts[1]}</dt>
              <dd className="svx-display">
                {lowestPrice != null ? <PriceFigure usd={lowestPrice} /> : t.onRequest}
              </dd>
            </div>
            <div>
              <dt className="svx-label text-[var(--muted)]">{t.facts[2]}</dt>
              <dd className="svx-display svx-num">{sectorCount}</dd>
            </div>
          </dl>
        </div>
      </section>

      {/* ── Derniers ── */}
      {latestDemos.length > 0 && (
        <DemosLatest demos={latestDemos} onOpen={(demo) => openPreview(demo)} />
      )}

      {/* ── Galerie ── */}
      <section
        className="svx-sec svx-sheet"
        data-tone="base"
        id="demos-gallery"
        aria-labelledby="gallery-title"
      >
        <div className="svx-wrap">
          <Eyebrow>{t.galleryEyebrow}</Eyebrow>
          <div className="mt-5">
            <DisplayTitle id="gallery-title" size="giant" lines={t.galleryTitle} />
          </div>

          <div className="dmx-toolbar mt-10">
            <div className="flex flex-wrap items-center gap-2">
              <label className="dmx-search">
                <Search className="h-[18px] w-[18px] shrink-0 opacity-50" aria-hidden="true" />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t.search}
                  aria-label={t.searchLabel}
                />
                {q && (
                  <button
                    type="button"
                    onClick={() => setQ("")}
                    aria-label={t.clearSearch}
                    className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center opacity-60 hover:opacity-100"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </label>
              <div
                className="ms-auto flex rounded-full border border-[var(--line)] p-1"
                role="group"
                aria-label={t.viewMode}
              >
                {(
                  [
                    ["grid", LayoutGrid, t.grid],
                    ["list", List, t.list],
                  ] as const
                ).map(([key, Icon, label]) => (
                  <button
                    key={key}
                    type="button"
                    className="dmx-seg"
                    aria-pressed={view === key}
                    onClick={() => setView(key)}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="dmx-chips" role="group" aria-label={t.galleryEyebrow}>
              <button
                type="button"
                className="dmx-chip"
                aria-pressed={filter === "all"}
                onClick={() => setFilter("all")}
              >
                {t.all}
                <small>{demos.length}</small>
              </button>
              {sectorChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  className="dmx-chip"
                  aria-pressed={filter === chip.id}
                  onClick={() => setFilter(chip.id)}
                >
                  {ar ? chip.ar : chip.en}
                  <small>{chip.count}</small>
                </button>
              ))}
              <button
                type="button"
                className="dmx-chip"
                aria-pressed={filter === "saved"}
                onClick={() => setFilter("saved")}
              >
                <Heart className="h-4 w-4" fill="currentColor" aria-hidden="true" />
                {t.saved}
                <small>{existingFavs.length}</small>
              </button>
            </div>
          </div>

          <p className="svx-label mt-5 text-[var(--muted)]" aria-live="polite">
            {t.count(totalVisible)}
          </p>

          {totalVisible === 0 ? (
            <div className="grid justify-items-center gap-6 py-20 text-center">
              <p className="max-w-md text-[var(--muted)]">{t.empty}</p>
              <button
                type="button"
                className="svx-btn svx-btn--solid svx-btn--small"
                onClick={() => {
                  setFilter("all");
                  setQ("");
                }}
              >
                <span>{t.reset}</span>
                <span className="svx-btn-chip">
                  <Arrow />
                </span>
              </button>
            </div>
          ) : view === "list" ? (
            <DemosListView
              entries={visibleEntries}
              favs={favs}
              onToggleFav={toggleFav}
              onOpen={(demo) => openPreview(demo)}
            />
          ) : (
            visibleGroups.map((group, index) =>
              group.entries.length === 0 ? null : (
                <section
                  key={group.tier}
                  aria-labelledby={`tier-${group.tier}`}
                  className={index === 0 ? "pt-10" : "pt-12"}
                >
                  <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-[var(--line)] pb-4">
                    <h2 id={`tier-${group.tier}`}>
                      <span
                        className="svx-display"
                        style={
                          {
                            "--size": "clamp(24px,2.6vw,38px)",
                            "--size-ar": "clamp(23px,2.4vw,35px)",
                          } as CSSProperties
                        }
                      >
                        {ar ? group.name : group.nameEn}
                      </span>
                    </h2>
                    <div className="w-full rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3 sm:w-auto sm:min-w-[260px]">
                      <ModelPriceBreakdown breakdown={group.breakdown} compact />
                      <p className="mt-1 text-[10px] text-[var(--muted)]">
                        {ar
                          ? "الأسعار بالدولار — يحوّلها المتصفح إلى عملتك"
                          : "Prices in USD — your browser converts them"}
                      </p>
                    </div>
                  </div>

                  <div
                    className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3"
                    key={`${filter}-${q}`}
                  >
                    {group.entries.map(({ demo }, entryIndex) => (
                      // Une catégorie peut ne contenir qu'un seul site : la carte
                      // passe alors en format large pour remplir la ligne.
                      <DemoCard
                        key={demo.slug}
                        demo={demo}
                        commonPrice={group.breakdown}
                        priority={index === 0 && entryIndex === 0}
                        solo={group.entries.length === 1}
                        onQuickPreview={() => openPreview(demo)}
                        favorite={{
                          active: favs.includes(demo.slug),
                          onToggle: () => toggleFav(demo.slug),
                        }}
                      />
                    ))}
                  </div>
                </section>
              ),
            )
          )}
        </div>
      </section>

      <DemosOutro />

      {existingFavs.length > 0 && !previewSlug && (
        <div className="dmx-dock" data-reveal="" style={delay(0)}>
          <span className="dmx-dock-count">
            <Heart className="h-4 w-4" fill="currentColor" aria-hidden="true" />
            {t.savedCount(existingFavs.length)}
          </span>
          <button
            type="button"
            className="dmx-dock-link"
            onClick={() => {
              setFilter("saved");
              setQ("");
              document.getElementById("demos-gallery")?.scrollIntoView();
            }}
          >
            {t.saved}
          </button>
          <a
            className="dmx-dock-send"
            target="_blank"
            rel="noopener noreferrer"
            href={whatsappLink(
              config.whatsapp,
              t.msgMany(
                existingFavs
                  .map(
                    (d) =>
                      `• ${ar ? d.title : d.titleEn} — ${config.url.replace(/\/+$/, "")}/demos/${d.slug}`,
                  )
                  .join("\n"),
              ),
            )}
          >
            {t.sendSaved}
          </a>
        </div>
      )}

      {previewDemo && (
        <DemosQuickPreview
          demo={previewDemo}
          neighbours={previewNeighbours}
          isFavorite={favs.includes(previewDemo.slug)}
          onToggleFavorite={toggleFav}
          onChange={(demo) => setPreviewSlug(demo.slug)}
          onClose={() => setPreviewSlug("")}
        />
      )}
    </div>
  );
}
