"use client";

import Script from "next/script";
import { startMiniAppDiagnostics } from "./telegram-performance.client";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildMiniAppBrands,
  buildMiniAppFamilyChips,
  buildMiniAppPriceChips,
  buildMiniAppRegionChips,
  filterMiniAppProducts,
  formatMiniAppUsd,
  miniAppBrandHeading,
  miniAppBrandLabel,
  miniAppBrandBase,
  miniAppInitials,
  miniAppOpensExternally,
  miniAppProductHref,
  miniAppRegionLabel,
  miniAppRegionNote,
  resolveMiniAppLocale,
  TELEGRAM_WEB_APP_SCRIPT,
  type MiniAppCategory,
  type MiniAppLocale,
  type MiniAppProduct,
  type MiniAppPriceChip,
} from "@/lib/telegram-mini-app-core";
import styles from "./telegram-mini-app.module.css";

/* ------------------------------------------------------------------ */
/* SDK Telegram : seul le sous-ensemble utilisé est typé.             */
/* ------------------------------------------------------------------ */

interface TelegramBottomButton {
  show(): void;
  hide(): void;
  onClick(cb: () => void): void;
  offClick(cb: () => void): void;
}

interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: {
    user?: { first_name?: string; language_code?: string; photo_url?: string };
  };
  platform?: string;
  colorScheme?: "light" | "dark";
  ready(): void;
  expand(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  openLink?(url: string): void;
  openTelegramLink?(url: string): void;
  onEvent?(event: string, cb: () => void): void;
  offEvent?(event: string, cb: () => void): void;
  BackButton?: TelegramBottomButton;
  HapticFeedback?: {
    impactOccurred(style: "light" | "medium" | "heavy" | "rigid" | "soft"): void;
    selectionChanged(): void;
  };
  /** Stockage persistant de la Mini App (préférence de thème, entre visites). */
  CloudStorage?: {
    getItem(key: string, callback: (error: string | null, value: string | null) => void): void;
    setItem(key: string, value: string, callback: (error: string | null) => void): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

function telegramApp(): TelegramWebApp | null {
  const app = typeof window !== "undefined" ? window.Telegram?.WebApp : undefined;
  // Hors Telegram, le SDK se charge quand même mais `platform` vaut « unknown ».
  return app && app.platform && app.platform !== "unknown" ? app : null;
}

/* ------------------------------------------------------------------ */
/* Textes                                                             */
/* ------------------------------------------------------------------ */

const COPY = {
  ar: {
    hello: "مرحباً",
    welcome: "أهلاً بك 👋",
    badge: "تسليم فوري",
    heroTitle: "بطاقتك المثالية، في ثوانٍ.",
    heroCta: "استكشف المتجر",
    search: "ابحث عن بطاقة أو لعبة…",
    categories: "الفئات",
    families: "الفئات",
    banner: "الماركات",
    results: "النتائج",
    prices: "السعر",
    products: "الأكثر طلباً",
    brands: "العلامات التجارية",
    backToCategories: "الفئات",
    allRegions: "كل المناطق",
    count: (n: number) => `${n} منتج`,
    brandsCount: (n: number) => `${n} علامة`,
    from: "ابتداءً من",
    empty: "لا توجد نتائج.\nجرّب كلمة أخرى.",
    more: "عرض المزيد",
    help: "تحتاج مساعدة؟",
    helpSub: "تواصل معنا مباشرة على واتساب",
    usd: "الأسعار بالدولار الأمريكي (1 USD = 1 USDT) — التسليم فور تأكيد الدفع.",
    degraded: "المتجر في صيانة قصيرة — قد لا تظهر كل المنتجات.",
    lang: "EN",
  },
  en: {
    hello: "Hi",
    welcome: "Welcome 👋",
    badge: "Instant delivery",
    heroTitle: "The perfect card, in seconds.",
    heroCta: "Explore the store",
    search: "Search a card or a game…",
    categories: "Categories",
    families: "Families",
    banner: "Brands",
    results: "Results",
    prices: "Price",
    products: "Most popular",
    brands: "Brands",
    backToCategories: "Categories",
    allRegions: "All regions",
    count: (n: number) => `${n} product${n > 1 ? "s" : ""}`,
    brandsCount: (n: number) => `${n} brand${n > 1 ? "s" : ""}`,
    from: "From",
    empty: "No results.\nTry another word.",
    more: "Show more",
    help: "Need help?",
    helpSub: "Message us directly on WhatsApp",
    usd: "Prices in USD (1 USD = 1 USDT) — delivered as soon as payment is confirmed.",
    degraded: "The store is under short maintenance — some products may be missing.",
    lang: "ع",
  },
} as const;

const PAGE_SIZE = 24;
/** Marques affichées dans le bandeau par lot (évite de saturer la Mini App). */
const BANNER_PAGE = 16;
/** Produits de la grille « plus demandés » en première charge (lisser le WebView). */
const POPULAR_SIZE = 12;

/* Icônes du sélecteur de thème (soleil / lune), en `currentColor`. */
function SunIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Thème clair/sombre : préférence mémorisée du visiteur.               */
/* Source autoritaire = CloudStorage de la Mini App Telegram (persiste  */
/* entre les visites). Repli localStorage lorsque celui-ci est absent. */
/* ------------------------------------------------------------------ */

type AppTheme = "light" | "dark";
const THEME_STORAGE_KEY = "nokhba-tg-theme";

/** Cache local ; la restauration se fait après hydratation. */
function readThemeCache(): AppTheme | null {
  try {
    const cached = typeof window !== "undefined" ? window.localStorage?.getItem(THEME_STORAGE_KEY) : null;
    return cached === "light" || cached === "dark" ? cached : null;
  } catch {
    return null;
  }
}

/** Source autoritaire : CloudStorage de la Mini App Telegram. */
function loadStoredTheme(onLoad: (theme: AppTheme) => void): void {
  const tg = telegramApp();
  if (!tg?.CloudStorage) return;
  try {
    tg.CloudStorage.getItem(THEME_STORAGE_KEY, (error, value) => {
      if (!error && (value === "light" || value === "dark")) onLoad(value);
    });
  } catch {
    /* stockage indisponible : on garde la valeur par défaut */
  }
}

/** Écrit la préférence (CloudStorage + localStorage) sans jamais bloquer. */
function saveStoredTheme(theme: AppTheme): void {
  try {
    window.localStorage?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* localStorage indisponible : non bloquant */
  }
  const tg = telegramApp();
  try {
    tg?.CloudStorage?.setItem?.(THEME_STORAGE_KEY, theme, () => {});
  } catch {
    /* CloudStorage indisponible : non bloquant */
  }
}

/* ------------------------------------------------------------------ */

export interface TelegramMiniAppProps {
  siteName: string;
  products: MiniAppProduct[];
  categories: MiniAppCategory[];
  defaultLocale: MiniAppLocale;
  initialLocale: MiniAppLocale;
  /** `?lang=` reçu dans l'URL : prioritaire sur la langue Telegram. */
  explicitLocale: string | null;
  whatsapp: string | null;
  degraded: boolean;
}

export function TelegramMiniApp({
  siteName,
  products,
  categories,
  defaultLocale,
  initialLocale,
  explicitLocale,
  whatsapp,
  degraded,
}: TelegramMiniAppProps) {
  const [locale, setLocale] = useState<MiniAppLocale>(initialLocale);
  const [family, setFamily] = useState<string | null>(null);
  const [brand, setBrand] = useState<string | null>(null);
  const [region, setRegion] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [priceMax, setPriceMax] = useState<number | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  /* Nombre de marques affichées dans le bandeau : on ne rend jamais plus de
   * BANNER_PAGE de vignettes à la fois (sinon des centaines d'images optimisées
   * saturent la Mini App Telegram). Un bouton « + » en charge davantage. */
  const [bannerLimit, setBannerLimit] = useState(BANNER_PAGE);
  /* Nouvelle identité bleu nuit par défaut ; tout choix explicite reste prioritaire. */
  const [theme, setTheme] = useState<AppTheme>("dark");
  const themeInteracted = useRef(false);
  const cloudThemeRequested = useRef(false);
  const dark = theme === "dark";
  useEffect(startMiniAppDiagnostics, []);
  const [user, setUser] = useState<{ name: string; photo: string | null } | null>(null);
  const [platform, setPlatform] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const bannerRef = useRef<HTMLElement>(null);

  const copy = COPY[locale];
  const ar = locale === "ar";

  /* ---------- Intégration Telegram ---------- */
  /** Synchronise la couleur de la fenêtre Telegram avec le thème choisi. */
  const applyTelegramChrome = useCallback((isDark: boolean) => {
    const app = telegramApp();
    if (!app) return;
    const bg = isDark ? "#0b1020" : "#f3f4f8";
    try {
      app.setHeaderColor?.(bg);
      app.setBackgroundColor?.(bg);
    } catch {
      /* non bloquant */
    }
  }, []);

  const restoreCloudTheme = useCallback(() => {
    if (!telegramApp()?.CloudStorage || cloudThemeRequested.current) return;
    cloudThemeRequested.current = true;
    loadStoredTheme((stored) => {
      // Une réponse lente ne doit jamais annuler un choix fait entre-temps.
      if (themeInteracted.current) return;
      setTheme(stored);
      try { window.localStorage?.setItem(THEME_STORAGE_KEY, stored); } catch { /* facultatif */ }
    });
  }, []);

  const initTelegram = useCallback(() => {
    const app = telegramApp();
    if (!app) return;
    if (new URLSearchParams(window.location.search).get("perf") === "1") performance.mark("tg_sdk_ready");
    app.ready();
    app.expand();
    setPlatform(app.platform ?? null);
    const tgUser = app.initDataUnsafe?.user;
    if (tgUser?.first_name) setUser({ name: tgUser.first_name, photo: tgUser.photo_url ?? null });
    setLocale(resolveMiniAppLocale(explicitLocale, tgUser?.language_code, defaultLocale));
    applyTelegramChrome(theme === "dark");
    restoreCloudTheme();
  }, [defaultLocale, explicitLocale, theme, applyTelegramChrome, restoreCloudTheme]);

  /* Même rendu initial côté serveur/client ; restaure ensuite le cache. */
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const cached = readThemeCache();
      if (cached && !themeInteracted.current) setTheme(cached);
      restoreCloudTheme();
    });
    return () => { active = false; };
  }, [restoreCloudTheme]);

  /* Garde la couleur de la fenêtre Telegram alignée sur le thème choisi. */
  useEffect(() => {
    applyTelegramChrome(dark);
  }, [dark, applyTelegramChrome]);

  const saveTheme = useCallback((next: AppTheme) => {
    themeInteracted.current = true;
    setTheme(next);
    saveStoredTheme(next);
  }, []);

  const haptic = useCallback((style: "light" | "medium" = "light") => {
    try {
      telegramApp()?.HapticFeedback?.impactOccurred(style);
    } catch {
      /* haptique facultative */
    }
  }, []);

  /* ---------- Bandeau : familles → marques → (régions + prix + recherche) ---------- */
  const onAccueil = brand === null;
  const isSearching = query.trim().length > 0;

  // Produits couverts par le bandeau (filtre famille) et leurs marques.
  const bannerProducts = useMemo(
    () => (family ? products.filter((product) => product.kind === family) : products),
    [family, products],
  );
  const bannerBrands = useMemo(() => buildMiniAppBrands(bannerProducts), [bannerProducts]);
  // Limite de vignettes rendues dans le bandeau, avec un bouton « +N ».
  const bannerShown = useMemo(() => bannerBrands.slice(0, bannerLimit), [bannerBrands, bannerLimit]);
  const familyChips = useMemo(() => buildMiniAppFamilyChips(categories, locale), [categories, locale]);
  const priceChips = useMemo<MiniAppPriceChip[]>(() => buildMiniAppPriceChips(locale), [locale]);

  // Accueil : résultats de recherche (si recherché) sinon produits populaires.
  const accueilResults = useMemo(
    () =>
      isSearching
        ? filterMiniAppProducts(products, { kind: family, brand: null, region: null, query, priceMax: null })
        : [],
    [isSearching, products, family, query],
  );
  const popularProducts = useMemo(() => bannerProducts.slice(0, POPULAR_SIZE), [bannerProducts]);
  const accueilShown = useMemo(() => accueilResults.slice(0, limit), [accueilResults, limit]);

  // Vue marque : produits de la marque + filtres régions / prix / recherche.
  const brandProducts = useMemo(
    () => (brand ? products.filter((product) => miniAppBrandBase(product.platform) === brand) : []),
    [brand, products],
  );
  const brandRegions = useMemo(
    () => (brand ? buildMiniAppRegionChips(brandProducts) : []),
    [brand, brandProducts],
  );
  const brandVisible = useMemo(
    () => (brand ? filterMiniAppProducts(brandProducts, { kind: null, brand: null, region, query, priceMax }) : []),
    [brand, brandProducts, region, query, priceMax],
  );
  const brandShown = brandVisible.slice(0, limit);

  const scrollToList = useCallback(() => {
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const pickFamily = (next: string | null) => {
    haptic();
    setFamily(next);
    setBrand(null);
    setRegion(null);
    setPriceMax(null);
    setLimit(PAGE_SIZE);
    if (next) requestAnimationFrame(scrollToList);
  };

  const pickBrand = (next: string | null) => {
    try {
      telegramApp()?.HapticFeedback?.selectionChanged();
    } catch {
      /* facultatif */
    }
    setBrand(next);
    setRegion(null);
    setPriceMax(null);
    setLimit(PAGE_SIZE);
    if (next) requestAnimationFrame(scrollToList);
  };

  const pickRegion = (next: string | null) => {
    try {
      telegramApp()?.HapticFeedback?.selectionChanged();
    } catch {
      /* facultatif */
    }
    setRegion((current) => (current === next ? null : next));
    setLimit(PAGE_SIZE);
  };

  const pickPrice = (next: number | null) => {
    try {
      telegramApp()?.HapticFeedback?.selectionChanged();
    } catch {
      /* facultatif */
    }
    setPriceMax((current) => (current === next ? null : next));
    setLimit(PAGE_SIZE);
  };

  // Bandeau : la roulette de la souris fait défiler HORIZONTALEMENT.
  // On ne piège le scroll que s'il reste une marge horizontale (sinon la
  // page continue de défiler verticalement).
  const showBanner = onAccueil && !isSearching;
  useEffect(() => {
    const el = bannerRef.current;
    if (!el || !showBanner) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= 0) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const atStart = el.scrollLeft <= 0;
      const atEnd = el.scrollLeft >= max;
      if ((event.deltaY > 0 && atEnd) || (event.deltaY < 0 && atStart)) return;
      el.scrollLeft += event.deltaY;
      event.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [showBanner]);

  /* ---------- Bouton retour natif : remonte d'un niveau ---------- */
  const filtered = Boolean(brand || region || query || priceMax);
  useEffect(() => {
    const app = telegramApp();
    const back = app?.BackButton;
    if (!back) return;
    const onBack = () => {
      if (query) setQuery("");
      else if (priceMax) setPriceMax(null);
      else if (region) setRegion(null);
      else if (brand) setBrand(null);
      setLimit(PAGE_SIZE);
    };
    if (filtered) back.show();
    else back.hide();
    back.onClick(onBack);
    return () => back.offClick(onBack);
  }, [filtered, query, priceMax, region, brand]);

  /* ---------- Ouverture d'une fiche ---------- */
  const openProduct = (product: MiniAppProduct) => {
    haptic("medium");
    const href = miniAppProductHref(product.slug, locale, defaultLocale);
    const app = telegramApp();
    if (app && miniAppOpensExternally(platform) && app.openLink) {
      app.openLink(new URL(href, window.location.origin).toString());
      return;
    }
    window.location.assign(href);
  };

  const whatsappHref = useMemo(() => {
    const digits = (whatsapp ?? "").replace(/\D/g, "");
    if (!digits) return null;
    const text = ar ? "مرحباً نخبة 👋 أتواصل من متجر تيليجرام." : "Hi Nukhba 👋 I'm writing from the Telegram store.";
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  }, [whatsapp, ar]);

  const openWhatsapp = () => {
    if (!whatsappHref) return;
    const app = telegramApp();
    if (app?.openLink) app.openLink(whatsappHref);
    else window.open(whatsappHref, "_blank", "noopener");
  };

  const title = (product: MiniAppProduct) => (ar ? product.titleAr : product.titleEn);

  const renderGrid = (items: readonly MiniAppProduct[]) => (
    <section className={`${styles.grid}${items.length === 1 ? ` ${styles.gridSingle}` : ""}`}>
      {items.length === 0 && <p className={styles.empty}>{copy.empty}</p>}
      {items.map((product, index) => (
        <button
          key={product.slug}
          type="button"
          className={styles.product}
          style={{ animationDelay: `${Math.min(index % PAGE_SIZE, 12) * 30}ms` }}
          onClick={() => openProduct(product)}
        >
          <span
            className={styles.cover}
            style={{ background: `linear-gradient(145deg, ${product.color}, #141a26)` }}
          >
            {product.image ? (
              // Jaquette redimensionnée par l'optimiseur (~230 px, webp) :
              // les fichiers bruts font 24–140 Ko pour une vignette de ~100 px.
              <Image
                src={product.image}
                alt=""
                fill
                sizes={items.length === 1 ? "230px" : "(max-width: 419px) calc((100vw - 44px) / 2), (max-width: 559px) calc((100vw - 56px) / 3), 168px"}
                quality={70}
                priority={(brand !== null || isSearching) && index < 2}
                className={product.fit === "contain" ? styles.contain : undefined}
              />
            ) : (
              <span className={styles.initials}>{miniAppInitials(product.platform || product.titleEn)}</span>
            )}
            {product.regions[0] && (
              <span className={styles.region}>{miniAppRegionLabel(product.regions[0], locale)}</span>
            )}
          </span>
          <span className={styles.info}>
            <strong>{title(product)}</strong>
            <span>
              {copy.from} {formatMiniAppUsd(product.fromUsd, locale)}
            </span>
          </span>
        </button>
      ))}
    </section>
  );

  return (
    <div className={`${styles.app} ${dark ? styles.dark : ""}`} data-tg-app="true" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <Script src={TELEGRAM_WEB_APP_SCRIPT} strategy="afterInteractive" onReady={initTelegram} />

      <div className={styles.wrap}>
        {/* En-tête */}
        <header className={styles.top}>
          <div className={styles.hello}>
            <small>{user ? `${copy.hello}, ${user.name} 👋` : copy.welcome}</small>
            <strong>{siteName}</strong>
          </div>
          <div className={styles.topActions}>
            <button
              type="button"
              className={styles.themeToggle}
              onClick={() => {
                haptic();
                saveTheme(dark ? "light" : "dark");
              }}
              aria-label={ar ? "تبديل المظهر" : "Toggle theme"}
              aria-pressed={dark}
              title={dark ? (ar ? "المظهر الفاتح" : "Light theme") : ar ? "المظهر الداكن" : "Dark theme"}
            >
              {dark ? <SunIcon /> : <MoonIcon />}
            </button>
            <button
              type="button"
              className={styles.lang}
              onClick={() => {
                haptic();
                setLocale(ar ? "en" : "ar");
              }}
              aria-label={ar ? "English" : "العربية"}
            >
              {copy.lang}
            </button>
            <span className={styles.avatar} aria-hidden="true">
              {user?.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.photo} alt="" />
              ) : user ? (
                user.name.slice(0, 1).toUpperCase()
              ) : (
                "🎁"
              )}
            </span>
          </div>
        </header>

        {/* Bandeau (accueil uniquement) */}
        {onAccueil && !isSearching && (
          <section className={styles.hero}>
            <span className={styles.badge}>
              <i />
              {copy.badge}
            </span>
            <h1>{copy.heroTitle}</h1>
            <button
              type="button"
              className={styles.heroBtn}
              onClick={() => bannerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
            >
              {copy.heroCta} {ar ? "←" : "→"}
            </button>
          </section>
        )}

        {degraded && <p className={styles.notice}>{copy.degraded}</p>}

        {/* Recherche */}
        <label className={styles.search}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={query}
            placeholder={copy.search}
            autoComplete="off"
            enterKeyHint="search"
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(PAGE_SIZE);
            }}
          />
          {query && (
            <button type="button" className={styles.clear} onClick={() => setQuery("")} aria-label="×">
              ×
            </button>
          )}
        </label>

        {onAccueil && !isSearching ? (
          /* ================= ACCUEIL : bandeau marques + populaires ================= */
          <>
            {/* Cartes catégories illustrées : filtrent les marques du bandeau. */}
            <nav className={styles.categoryRow} aria-label={copy.families}>
              {familyChips.map((chip) => {
                const active = family === chip.kind;
                return (
                  <button
                    key={chip.kind ?? "all"}
                    type="button"
                    aria-pressed={active}
                    className={`${styles.categoryCard} ${active ? styles.categoryCardActive : ""}`}
                    onClick={() => pickFamily(chip.kind)}
                  >
                    <span className={styles.categoryThumb}>
                      {chip.image ? (
                        /* <img> simple (visuel local fixe) : pas de loader Next. */
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={chip.image}
                          alt=""
                          className={styles.categoryImg}
                          decoding="async"
                        />
                      ) : (
                        <span className={styles.categoryFallback} aria-hidden="true">
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="3" y="3" width="7" height="7" rx="1.5" />
                            <rect x="14" y="3" width="7" height="7" rx="1.5" />
                            <rect x="3" y="14" width="7" height="7" rx="1.5" />
                            <rect x="14" y="14" width="7" height="7" rx="1.5" />
                          </svg>
                        </span>
                      )}
                      <span className={styles.categoryCount}>{chip.count}</span>
                    </span>
                    <span className={styles.categoryLabel}>{chip.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Bandeau scrollable : une image par marque, sans prix/devise/régions. */}
            <section ref={bannerRef} className={styles.section}>
              <div className={styles.head}>
                <h2>{copy.banner}</h2>
                <span>{copy.count(bannerBrands.length)}</span>
              </div>
              <div className={styles.banner}>
                <div className={styles.bannerRow}>
                  {bannerShown.map((entry) => (
                    <button
                      key={entry.name}
                      type="button"
                      className={styles.brandTile}
                      onClick={() => pickBrand(entry.name)}
                    >
                      <span
                        className={styles.brandTileThumb}
                        style={entry.image ? undefined : { background: `linear-gradient(145deg, ${entry.color}, #141a26)` }}
                      >
                        {entry.image ? (
                          /* <img> simple au lieu de <Image> Next : une vignette de
                           * marque ne gagne rien au loader Next (résolution fixe
                           * 116px), et écarte un surcoût de hydratation sur les
                           * dizaines de vignettes du bandeau — la Mini App est
                           * plus légère et plante moins. */
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={entry.image}
                            alt=""
                            className={styles.brandTileImg}
                            decoding="async"
                          />
                        ) : (
                          <span className={styles.brandTileFallback} aria-hidden="true">
                            {miniAppInitials(entry.name)}
                          </span>
                        )}
                      </span>
                      <span className={styles.brandTileName}>{miniAppBrandLabel(entry.name, locale)}</span>
                      <span className={styles.brandTileEnter} aria-hidden="true">
                        {ar ? "‹" : "›"}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              {bannerBrands.length > bannerShown.length && (
                <button
                  type="button"
                  className={styles.more}
                  onClick={() => setBannerLimit((value) => value + BANNER_PAGE)}
                >
                  {copy.more} ({bannerBrands.length - bannerShown.length})
                </button>
              )}
            </section>

            <div ref={listRef} className={styles.head}>
              <h2>{copy.products}</h2>
              <span>{copy.count(popularProducts.length)}</span>
            </div>
            {renderGrid(popularProducts)}
          </>
        ) : onAccueil ? (
          /* ============ ACCUEIL : recherche ============ */
          <>
            <div ref={listRef} className={styles.head}>
              <h2>{copy.results}</h2>
              <span>{copy.count(accueilResults.length)}</span>
            </div>
            {renderGrid(accueilShown)}
            {accueilResults.length > accueilShown.length && (
              <button type="button" className={styles.more} onClick={() => setLimit((value) => value + PAGE_SIZE)}>
                {copy.more} ({accueilResults.length - accueilShown.length})
              </button>
            )}
          </>
        ) : (
          /* ============ VUE MARQUE : recherche + régions + tranches de prix ============ */
          <>
            <nav className={styles.crumbs}>
              <button
                type="button"
                className={styles.crumb}
                onClick={() => pickBrand(null)}
              >
                <span aria-hidden="true">{ar ? "→" : "←"}</span>
                {copy.backToCategories}
              </button>
            </nav>

            <div ref={listRef} className={styles.head}>
              <h2>{miniAppBrandHeading(brand, locale)}</h2>
              <span>{copy.count(brandVisible.length)}</span>
            </div>

            {/* Filtre régions. */}
            {brandRegions.length > 1 && (
              <nav className={styles.chips} aria-label={copy.allRegions}>
                <button
                  type="button"
                  className={`${styles.chip} ${region === null ? styles.chipActive : ""}`}
                  onClick={() => pickRegion(null)}
                >
                  {copy.allRegions}
                </button>
                {brandRegions.map((code) => (
                  <button
                    key={code}
                    type="button"
                    className={`${styles.chip} ${region === code ? styles.chipActive : ""}`}
                    onClick={() => pickRegion(code)}
                  >
                    {miniAppRegionLabel(code, locale)}
                  </button>
                ))}
              </nav>
            )}

            {/* Filtre prix : tranches dynamiques (Tout, <10, <20, <50, <100). */}
            <nav className={styles.chips} aria-label={copy.prices}>
              {priceChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className={`${styles.chip} ${priceMax === chip.max ? styles.chipActive : ""}`}
                  onClick={() => pickPrice(chip.max)}
                >
                  {chip.label}
                </button>
              ))}
            </nav>

            {/* Légende : les pays couverts par chaque code non-pays (MENA, GLOBAL, EU…). */}
            {brandRegions.some((code) => miniAppRegionNote(code, locale)) && (
              <div className={styles.legend}>
                {brandRegions.map((code) => {
                  const note = miniAppRegionNote(code, locale);
                  if (!note) return null;
                  return (
                    <small key={code}>
                      🗺️ {miniAppRegionLabel(code, locale)} : {note}
                    </small>
                  );
                })}
              </div>
            )}

            {renderGrid(brandShown)}
            {brandVisible.length > brandShown.length && (
              <button type="button" className={styles.more} onClick={() => setLimit((value) => value + PAGE_SIZE)}>
                {copy.more} ({brandVisible.length - brandShown.length})
              </button>
            )}
          </>
        )}

        {whatsappHref && (
          <button type="button" className={styles.support} onClick={openWhatsapp}>
            <span className={styles.supportIcon} aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
              </svg>
            </span>
            <span>
              <strong>{copy.help}</strong>
              <small>{copy.helpSub}</small>
            </span>
            <span className={styles.arrow} aria-hidden="true">
              {ar ? "‹" : "›"}
            </span>
          </button>
        )}

        <p className={styles.footnote}>{copy.usd}</p>
      </div>
    </div>
  );
}
