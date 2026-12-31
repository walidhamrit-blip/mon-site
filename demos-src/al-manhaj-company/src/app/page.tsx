"use client";

import { BrandRibbon } from "@/components/BrandRibbon";
import { INITIAL_BRANDS, INITIAL_BRAND_SECTIONS, type Brand, type BrandSection } from "@/lib/brand-data";
import { ribbonSections } from "@/lib/brand-ribbons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useState, useEffect, useMemo, useCallback } from "react";
import type { Category, Product, StoreSettings } from "@/db/schema";
import {
  THEMES,
  UI_TEXT,
  bannerImageFrameClass,
  bannerScrimClass,
  type Language,
  type ThemeId,
} from "@/lib/i18n-themes";
import { useStoreTheme } from "@/lib/use-store-theme";
import { hydrateFallbackStore, INITIAL_STORE_SETTINGS } from "@/lib/fallbackData";
import { limitHeroSlides } from "@/lib/homepage-slides";
import {
  getProductParentSlug,
  getProductSubcategorySlug,
} from "@/lib/category-hierarchy";
import { ProductCard } from "@/components/ProductCard";
import { ProductCarousel } from "@/components/ProductCarousel";
import { CatalogVerticalMenu } from "@/components/CatalogVerticalMenu";
import { CategoryImage } from "@/components/CategoryImage";
import { SectionBannerCarousel } from "@/components/SectionBannerCarousel";
import { ArticleBannerGrid } from "@/components/ArticleBannerGrid";
import { TopBannerRow } from "@/components/TopBannerRow";
import { StoreImage } from "@/components/StoreImage";
import { MasterCatalogDrawer } from "@/components/MasterCatalogDrawer";
import { CartDrawer, type CartItem } from "@/components/CartDrawer";
import { ProductQuickViewModal } from "@/components/ProductQuickViewModal";
import NukhbaBadge from "@/components/NukhbaBadge";

import {
  BookOpen,
  Search,
  ShoppingBag,
  PackageSearch,
  Palette,
  Sun,
  Moon,
  Globe,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Layers,
  MessageCircle,
  Check,
  ArrowRight,
  Phone,
  Mail,
  MapPin,
  Clock,
  Building2,
  Truck,
  Headphones,
  CreditCard,
  Printer,
} from "lucide-react";

export default function StorefrontPage() {
  // Language & Direction state
  const [lang, setLang] = useState<Language>("ar");
  const isRtl = lang === "ar";
  const t = UI_TEXT[lang];

  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  // "All departments" mega menu in the navigation strip.
  const [isDeptMenuOpen, setIsDeptMenuOpen] = useState(false);

  const [brands, setBrands] = useState<Brand[]>(INITIAL_BRANDS);
  const [brandSections, setBrandSections] = useState<BrandSection[]>(INITIAL_BRAND_SECTIONS);

  // Store Data from PostgreSQL
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  // Visual theme: the visitor's own choice (7 palettes + dark/light switch)
  // wins, then the default theme saved by the admin, then the principal
  // light palette rendered by the server. See src/lib/use-store-theme.ts.
  const {
    themeId,
    theme: currentTheme,
    isDark: isDarkTheme,
    hasVisitorChoice: hasThemeChoice,
    selectTheme,
    toggleMode: toggleThemeMode,
    resetToStoreDefault,
  } = useStoreTheme(settings?.defaultTheme);
  const categoriesBySlug = useMemo(
    () => new Map(categories.map((category) => [category.slug, category])),
    [categories]
  );
  const topLevelCategories = useMemo(
    () =>
      [...categories]
        .filter((category) => !category.parentSlug)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );
  // Sections de la page d'accueil (tuiles, carrousels, grille, pied de page) :
  // uniquement les catégories cochées « Afficher sur la page d'accueil ».
  // Le méga-menu et le tiroir catalogue reçoivent toujours la liste complète.
  const homeCategories = useMemo(
    () => topLevelCategories.filter((category) => category.showOnHome !== false),
    [topLevelCategories]
  );
  const productMatchesCategory = useCallback(
    (product: Product, categorySlug: string) => {
      const category = categoriesBySlug.get(categorySlug);
      return category?.parentSlug
        ? getProductSubcategorySlug(product, categoriesBySlug) === categorySlug
        : getProductParentSlug(product, categoriesBySlug) === categorySlug;
    },
    [categoriesBySlug]
  );

  // Hero Carousel state
  const [heroIndex, setHeroIndex] = useState(0);

  // Search state — shared by the header search bar and the master catalog drawer
  const [searchQuery, setSearchQuery] = useState<string>("");
  // Department highlighted when the master catalog drawer opens
  const [catalogDeptSlug, setCatalogDeptSlug] = useState<string>("all");

  // Drawers & Modals state
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(
    null
  );

  // Cookie notice: shown only when the visitor has not accepted it yet.
  const [showCookieBanner, setShowCookieBanner] = useState(false);

  // Shopping Cart state (persisted in localStorage)
  const [cart, setCart] = useState<CartItem[]>([]);

  // The order-tracking section lives on the dedicated /vente-en-ligne page.
  const router = useRouter();
  const goToOrderTracking = useCallback(
    (orderNumber?: string, phone?: string) => {
      setIsCartOpen(false);
      const params = new URLSearchParams();
      if (orderNumber) params.set("order", orderNumber);
      if (phone) params.set("phone", phone);
      const query = params.toString();
      router.push(`/vente-en-ligne${query ? `?${query}` : ""}#order-tracking`);
    },
    [router]
  );

  // Vitrine statique : catalogue embarqué (fallbackData), plus d'API ni de base.
  const fetchStoreData = useCallback(async () => {
    try {
      const fallback = hydrateFallbackStore();
      setBrands(INITIAL_BRANDS);
      setBrandSections(INITIAL_BRAND_SECTIONS);
      setCategories(fallback.categories as Category[]);
      setProducts(fallback.products as Product[]);
      setSettings(fallback.settings as StoreSettings);
    } catch {}

  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchStoreData();
      try {
        const savedCart = localStorage.getItem("atelier_cart_v1");
        if (savedCart) {
          setCart(JSON.parse(savedCart));
        }
        if (!localStorage.getItem("almanhaj_cookie")) {
          setShowCookieBanner(true);
        }
      } catch {
        // ignore storage errors
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchStoreData]);

  // Apply a cart update and persist it. Every mutation goes through the
  // functional updater, so rapid updates (fast clicks on the quantity stepper)
  // always build on the latest cart instead of a stale snapshot, and the stored
  // copy stays in sync with the state.
  const updateCart = useCallback((updater: (prev: CartItem[]) => CartItem[]) => {
    setCart((prev) => {
      const nextCart = updater(prev);
      try {
        localStorage.setItem("atelier_cart_v1", JSON.stringify(nextCart));
      } catch {
        // ignore
      }
      return nextCart;
    });
  }, []);

  // Keep cart synced with latest product prices/stocks from DB. The refreshed
  // cart also goes through updateCart so the stored copy can never drift from
  // the state (an item dropped here used to come back on the next reload).
  useEffect(() => {
    if (products.length === 0) return;
    const timer = window.setTimeout(() => {
      updateCart((prev) =>
        prev
          .map((item) => {
            const fresh = products.find((p) => p.id === item.product.id);
            return fresh ? { ...item, product: fresh } : item;
          })
          .filter((item) => products.some((p) => p.id === item.product.id))
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [products, updateCart]);

  const handleAddToCart = (product: Product, qtyToAdd: number) => {
    updateCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id
            ? { ...i, product, quantity: i.quantity + qtyToAdd }
            : i
        );
      }
      return [...prev, { product, quantity: qtyToAdd }];
    });
  };

  const handleUpdateCartQty = (productId: number, newQty: number) => {
    if (newQty <= 0) {
      handleRemoveCartItem(productId);
      return;
    }
    updateCart((prev) =>
      prev.map((item) =>
        item.product.id === productId ? { ...item, quantity: newQty } : item
      )
    );
  };

  // Quantities are applied as a delta on the freshest cart, so N clicks on the
  // stepper always mean N units even when React batches them into one render
  // (fast clicking, slow devices) — the "+"/"−" buttons used to send an absolute
  // value computed from the render they were drawn in, losing all but one click.
  const handleAdjustCartQty = (productId: number, delta: number) => {
    updateCart((prev) =>
      prev.flatMap((item) => {
        if (item.product.id !== productId) return [item];
        const nextQty = item.quantity + delta;
        return nextQty > 0 ? [{ ...item, quantity: nextQty }] : [];
      })
    );
  };

  const handleRemoveCartItem = (productId: number) => {
    updateCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const handleClearCart = () => {
    updateCart(() => []);
  };

  const handleAcceptCookies = () => {
    setShowCookieBanner(false);
    try {
      localStorage.setItem("almanhaj_cookie", "1");
    } catch {
      // ignore storage errors
    }
  };

  const handleSelectTheme = (id: ThemeId) => {
    selectTheme(id);
    setIsThemeMenuOpen(false);
  };

  const handleUseStoreDefaultTheme = () => {
    resetToStoreDefault();
    setIsThemeMenuOpen(false);
  };

  // Show only banner images configured in the admin. If no settings have been
  // loaded yet, use the same seeded slides that the admin editor starts with;
  // an explicitly empty slide list must not reveal an uneditable fallback image.
  const heroSlides = useMemo(() => {
    const configuredSlides = Array.isArray(settings?.heroSlides)
      ? settings.heroSlides
      : INITIAL_STORE_SETTINGS.heroSlides;
    return limitHeroSlides(configuredSlides).filter(
      (slide) => typeof slide?.imageUrl === "string" && slide.imageUrl.trim().length > 0
    );
  }, [settings]);

  // Bannières entre les sections, lues des réglages sinon du seed.
  // Le repli ne s'applique QUE quand le champ est absent (base pas encore semée) :
  // un tableau vide est un choix de l'administrateur, la section doit alors
  // disparaître au prochain démarrage à froid plutôt que de se repeupler.
  const midBanners = useMemo(() => {
    const raw = settings?.midBanners;
    if (Array.isArray(raw)) {
      return raw.filter((banner) => Boolean(banner?.imageUrl?.trim()));
    }
    return (INITIAL_STORE_SETTINGS.midBanners ?? []).filter((banner) =>
      Boolean(banner?.imageUrl?.trim())
    );
  }, [settings]);

  // Medium article/offer banners are a single editable list. An explicit empty
  // list hides the section; only a missing field uses the seeded photos.
  const articleBanners = useMemo(() => {
    const raw = settings?.articleBanners;
    if (Array.isArray(raw)) {
      return raw.filter((banner) => Boolean(banner?.imageUrl?.trim()));
    }
    return (INITIAL_STORE_SETTINGS.articleBanners ?? []).filter((banner) =>
      Boolean(banner?.imageUrl?.trim())
    );
  }, [settings]);

  // Rangée de 3 bannières sous les rubans de marques, entièrement administrable.
  const topBanners = useMemo(() => {
    const raw = settings?.topBanners;
    const list = Array.isArray(raw)
      ? raw
      : INITIAL_STORE_SETTINGS.topBanners ?? [];
    return list.filter((banner) => Boolean(banner?.imageUrl?.trim())).slice(0, 3);
  }, [settings]);

  // Auto-advance Hero Carousel every 6 seconds
  useEffect(() => {
    if (heroSlides.length <= 1) return;
    const timer = setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroSlides.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [heroSlides.length]);

  const currencySymbol = lang === "ar" ? "د.ل" : "LYD";

  // Featured / Promotion products for the highlight section after Landscape Banner (hidden products excluded)
  const featuredProducts = useMemo(() => {
    return products.filter((p) => !p.isHidden && (p.isFeatured || p.isPromotion)).slice(0, 10);
  }, [products]);

  const promoProducts = useMemo(() => {
    return products.filter((p) => !p.isHidden && p.isPromotion).slice(0, 10);
  }, [products]);

  const categorySelections = useMemo(() => {
    return homeCategories
      .map((category) => ({
        category,
        items: products
          .filter(
            (product) =>
              !product.isHidden &&
              productMatchesCategory(product, category.slug)
          )
          .slice(0, 10),
      }))
      .filter((group) => group.items.length > 0);
  }, [homeCategories, products, productMatchesCategory]);

  // Category selection handler: open the master catalog drawer on that department
  const handleOpenCatalog = (slug: string) => {
    setCatalogDeptSlug(slug);
    setIsCatalogOpen(true);
  };

  const handleSearchSubmit = (event?: React.FormEvent) => {
    event?.preventDefault();
    setCatalogDeptSlug("all");
    setIsCatalogOpen(true);
  };

  const totalCartUnits = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const currentHero =
    heroSlides.length > 0 ? heroSlides[heroIndex % heroSlides.length] : null;
  const landscapeBanner = settings?.landscapeBanner || {
    imageUrl: "/images/landscape-banner.jpg",
    badgeEn: "THE COMPLETE STUDIO & OFFICE ECOSYSTEM",
    badgeAr: "منظومة متكاملة للدراسة والمكاتب الحديثة",
    titleEn:
      "Where Traditional Paper Craftsmanship Meets Digital Productivity",
    titleAr: "حيث تلتقي حرفية الورق الفاخر مع أحدث تقنيات المكتب الرقمي",
    subtitleEn:
      "Every item in our catalog is tested for durability, archival quality, and daily ergonomics — available individually or in wholesale cartons with instant WhatsApp ordering.",
    subtitleAr:
      "كل منتج في كتالوجنا مختبر بعناية لضمان المتانة والجودة العالية والراحة اليومية — متوفر بالقطعة أو بكميات الجملة مع طلب فوري ومباشر عبر واتساب.",
    ctaEn: "Open Full Master Catalog",
    ctaAr: "افتح الكتالوج الشامل",
  };

  // Editable homepage strings (Admin → Store & homepage) with their built-in fallbacks
  const announcementEnabled = settings?.announcementEnabled ?? true;
  const pickText = (en?: string | null, ar?: string | null, fallback = "") =>
    ((lang === "ar" ? ar : en) || "").trim() || fallback;
  const announcementText = pickText(
    settings?.announcementEn,
    settings?.announcementAr,
    lang === "ar"
      ? "توصيل مجاني داخل طرابلس فوق 1900 د.ل — Free Standard Shipping $60+"
      : "Free shipping inside Tripoli over 1,900 LYD"
  );
  const announcementShort = pickText(
    settings?.announcementShortEn,
    settings?.announcementShortAr,
    lang === "ar" ? "توصيل مجاني 1900 د.ل+" : "Free shipping 1,900 LYD+"
  );
  const announcementNote = pickText(
    settings?.announcementNoteEn,
    settings?.announcementNoteAr,
    lang === "ar" ? "البيفي، طرابلس • 0912145050" : "Al Bivi, Tripoli • 0912145050"
  );
  // Contact details shown in the homepage hero come from the admin panel too
  const whatsappDigits = (settings?.whatsappNumber || "218912145050").replace(
    /[^\d]/g,
    ""
  );
  const contactPhoneDisplay =
    (settings?.contactPhone || "").trim() || "+218 91-214-5050";
  const headerTagline = pickText(
    settings?.headerTaglineEn,
    settings?.headerTaglineAr,
    "PAPER • STATIONERY • ATELIER • TRIPOLI"
  );

  // Legal footer bar (Admin → Store & homepage → الشريط القانوني)
  const complianceEnabled = settings?.complianceEnabled ?? true;
  const complianceStatus = pickText(
    settings?.complianceStatusEn,
    settings?.complianceStatusAr,
    lang === "ar"
      ? "متجر قيد التسجيل في منصة موثوق بوزارة الاقتصاد والتجارة"
      : "Store registration with the Mawthooq platform (Ministry of Economy) is in progress"
  );
  const commercialRegistry =
    (settings?.commercialRegistry || "").trim() || "[XXXXXX]";
  const mawthooqLicense = (settings?.mawthooqLicense || "").trim() || "[MTQ-XXXX]";
  const paymentNotice = pickText(
    settings?.paymentNoticeEn,
    settings?.paymentNoticeAr,
    lang === "ar"
      ? "الدفع عند التسليم و عبر التحويل المصرفي حالياً — الدفع الإلكتروني (LYPay / معاملات / تداول / مسارات) يُفعّل بعد إصدار ترخيص موثوق حسب تعليمات مصرف ليبيا المركزي (منشور 7/2020)."
      : "Cash on delivery and bank transfer are available today — electronic payment (LYPay / Moamalat / Tadawul / Masarat) will be enabled once the Mawthooq licence is issued, in line with the Central Bank of Libya instructions (Circular 7/2020)."
  );
  const copyrightLine = pickText(
    settings?.copyrightEn,
    settings?.copyrightAr,
    lang === "ar"
      ? "© {year} شركة المنهج للقرطاسية — جميع الحقوق محفوظة • البيفي، طرابلس — الدينار الليبي"
      : "© {year} Al Manhaj Company for Stationery — All rights reserved • Al Bivi, Tripoli — Libyan Dinar (LYD)"
  ).replaceAll("{year}", String(new Date().getFullYear()));
  const paymentProvidersUrl =
    (settings?.paymentProvidersUrl || "").trim() ||
    "https://cbl.gov.ly/electronic-payment/";

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      suppressHydrationWarning
      style={{
        backgroundColor: currentTheme.colors.bgPrimary,
        color: currentTheme.colors.textPrimary,
      }}
      data-preview="8"
      className="min-h-screen flex flex-col transition-colors duration-300 pb-20 lg:pb-0"
    >
      {announcementEnabled && (
        <div className="w-full bg-[#222] text-white">
          <div className="storefront-shell flex items-center justify-between gap-3 py-1.5 text-[11px] sm:text-xs">
            <div className="flex min-w-0 items-center gap-3">
              <a href={`tel:+${whatsappDigits}`} className="hidden sm:inline-flex items-center gap-1.5 font-semibold hover:opacity-80">
                <Phone className="h-3.5 w-3.5" />
                <span dir="ltr">{contactPhoneDisplay}</span>
              </a>
              <span className="truncate font-medium opacity-90">
                <span className="hidden sm:inline">{announcementText}</span>
                <span className="sm:hidden">{announcementShort}</span>
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {announcementNote ? (
                <span className="hidden md:inline opacity-70">{announcementNote}</span>
              ) : null}
              <button type="button" onClick={() => goToOrderTracking()} className="hidden sm:inline hover:underline">
                {t.trackOrder}
              </button>
              <button
                type="button"
                onClick={() => setLang((prev) => (prev === "en" ? "ar" : "en"))}
                className="inline-flex items-center gap-1 font-bold hover:underline"
              >
                <Globe className="h-3.5 w-3.5" />
                {lang === "en" ? "العربية" : "English"}
              </button>
            </div>
          </div>
        </div>
      )}

      <header
        className="sticky top-0 z-40 shadow-sm"
        style={{
          backgroundColor: currentTheme.colors.bgElevated,
          color: currentTheme.colors.textPrimary,
        }}
      >
        <div className="storefront-shell flex items-center gap-3 sm:gap-5 py-3">
          <a href="#top" className="flex min-w-0 shrink-0 items-center gap-2.5">
            <span
              className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-sm text-lg font-black"
              style={{
                backgroundColor: currentTheme.colors.accentPrimary,
                color: "#FFFFFF",
              }}
            >
              {lang === "ar" ? "م" : "A"}
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-base sm:text-xl font-extrabold tracking-tight max-w-[150px] sm:max-w-xs">
                {settings
                  ? lang === "ar"
                    ? settings.storeNameAr
                    : settings.storeNameEn
                  : lang === "ar"
                    ? "شركة المنهج للقرطاسية"
                    : "AL-MANHAJ"}
              </span>
              <span
                className="hidden md:block max-w-xs truncate text-[10px] font-medium uppercase tracking-wider"
                style={{ color: currentTheme.colors.textSecondary }}
              >
                {headerTagline}
              </span>
            </span>
          </a>

          <form
            className="hidden md:flex flex-1 max-w-2xl"
            onSubmit={handleSearchSubmit}
          >
            <div className="flex w-full overflow-hidden rounded-sm border-2" style={{ borderColor: currentTheme.colors.accentPrimary }}>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                style={{
                  backgroundColor: currentTheme.colors.bgSecondary,
                  color: currentTheme.colors.textPrimary,
                }}
                className="w-full px-4 py-2.5 text-sm outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 text-sm font-bold"
                style={{
                  backgroundColor: currentTheme.colors.accentPrimary,
                  color: "#FFFFFF",
                }}
              >
                <Search className="h-4 w-4" />
                <span className="hidden lg:inline">{t.searchBtn}</span>
              </button>
            </div>
          </form>

          {/* Right Utility Controls: dark/light, palettes, tracking, admin, cart */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {/* Dark / light switch — one click, the palette menu is next to it */}
            <button
              type="button"
              onClick={toggleThemeMode}
              aria-pressed={isDarkTheme}
              aria-label={
                isDarkTheme ? t.themeModeSwitchToLight : t.themeModeSwitchToDark
              }
              title={
                isDarkTheme ? t.themeModeSwitchToLight : t.themeModeSwitchToDark
              }
              data-theme-toggle
              style={{
                backgroundColor: currentTheme.colors.bgSecondary,
                borderColor: currentTheme.colors.border,
                color: currentTheme.colors.textPrimary,
              }}
              className="hidden sm:flex items-center gap-1.5 rounded-none border px-2.5 sm:px-3 py-2 text-xs font-bold transition hover:opacity-85"
            >
              {isDarkTheme ? (
                <Sun
                  style={{ color: currentTheme.colors.accentPrimary }}
                  className="h-4 w-4"
                />
              ) : (
                <Moon
                  style={{ color: currentTheme.colors.accentPrimary }}
                  className="h-4 w-4"
                />
              )}
              <span className="hidden xl:inline">
                {isDarkTheme ? t.themeModeLight : t.themeModeDark}
              </span>
            </button>

            {/* 7-Theme Selector Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsThemeMenuOpen((prev) => !prev)}
                style={{
                  backgroundColor: currentTheme.colors.bgSecondary,
                  borderColor: currentTheme.colors.border,
                  color: currentTheme.colors.textPrimary,
                }}
                className="flex items-center gap-1.5 rounded-none border px-2.5 sm:px-3 py-2 text-xs font-bold transition hover:opacity-85"
                title={t.themeSelectorTitle}
              >
                <Palette
                  style={{ color: currentTheme.colors.accentPrimary }}
                  className="h-4 w-4"
                />
                <span className="hidden xl:inline" suppressHydrationWarning>
                  {lang === "ar" ? currentTheme.nameAr : currentTheme.nameEn}
                </span>
              </button>

              {isThemeMenuOpen && (
                <>
                  <div
                    onClick={() => setIsThemeMenuOpen(false)}
                    className="fixed inset-0 z-30"
                  />
                  <div
                    style={{
                      backgroundColor: currentTheme.colors.bgElevated,
                      borderColor: currentTheme.colors.border,
                      color: currentTheme.colors.textPrimary,
                    }}
                    className="absolute end-0 mt-2 z-40 w-72 rounded-none border p-3 shadow-2xl space-y-1.5"
                  >
                    <div className="px-2 py-1 text-xs font-extrabold uppercase tracking-wider opacity-70">
                      {t.themeSelectorTitle} ({THEMES.length})
                    </div>
                    {THEMES.map((th) => {
                      const active = th.id === themeId;
                      return (
                        <button
                          key={th.id}
                          type="button"
                          onClick={() => handleSelectTheme(th.id)}
                          style={{
                            backgroundColor: active
                              ? currentTheme.colors.bgSecondary
                              : "transparent",
                            borderColor: active
                              ? currentTheme.colors.accentPrimary
                              : "transparent",
                          }}
                          className="flex w-full items-center justify-between gap-3 rounded-none border px-3 py-2 text-start transition hover:opacity-90"
                        >
                          <div className="flex items-center gap-2.5">
                            {/* Swatch Preview */}
                            <div className="flex -space-x-1 rtl:space-x-reverse">
                              <span
                                style={{ backgroundColor: th.colors.bgPrimary }}
                                className="h-5 w-5 rounded-full border border-black/20"
                              />
                              <span
                                style={{
                                  backgroundColor: th.colors.accentPrimary,
                                }}
                                className="h-5 w-5 rounded-full border border-white/40"
                              />
                              <span
                                style={{
                                  backgroundColor: th.colors.textPrimary,
                                }}
                                className="h-5 w-5 rounded-full border border-white/40"
                              />
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 text-xs font-bold">
                                <span>
                                  {lang === "ar" ? th.nameAr : th.nameEn}
                                </span>
                                {th.isDark ? (
                                  <Moon className="h-3 w-3 shrink-0" />
                                ) : (
                                  <Sun className="h-3 w-3 shrink-0" />
                                )}
                                {settings?.defaultTheme === th.id && (
                                  <span
                                    style={{
                                      backgroundColor:
                                        currentTheme.colors.bgSecondary,
                                      color: currentTheme.colors.textSecondary,
                                    }}
                                    className="rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide"
                                  >
                                    {lang === "ar" ? "افتراضي" : "default"}
                                  </span>
                                )}
                              </div>
                              <div
                                style={{
                                  color: currentTheme.colors.textSecondary,
                                }}
                                className="text-[10px]"
                              >
                                {lang === "ar" ? th.subtitleAr : th.subtitleEn}
                              </div>
                            </div>
                          </div>
                          {active && (
                            <Check
                              style={{
                                color: currentTheme.colors.accentPrimary,
                              }}
                              className="h-4 w-4 shrink-0"
                            />
                          )}
                        </button>
                      );
                    })}

                    {/* Back to the admin default — also useful to check what a
                        first-time visitor actually sees. */}
                    <button
                      type="button"
                      onClick={handleUseStoreDefaultTheme}
                      data-theme-use-default
                      style={{
                        borderColor: currentTheme.colors.border,
                      }}
                      className="mt-2 flex w-full items-center justify-between gap-3 border-t px-3 pt-3 text-start text-[11px]"
                    >
                      <span>
                        <span className="block font-bold">
                          {t.themeModeUseStoreDefault}
                          {settings?.defaultTheme
                            ? ` — ${
                                lang === "ar"
                                  ? THEMES.find(
                                      (th) => th.id === settings.defaultTheme
                                    )?.nameAr
                                  : THEMES.find(
                                      (th) => th.id === settings.defaultTheme
                                    )?.nameEn
                              }`
                            : ""}
                        </span>
                        <span
                          style={{ color: currentTheme.colors.textSecondary }}
                          className="block text-[10px]"
                        >
                          {t.themeModeStoreDefaultHint}
                        </span>
                      </span>
                      {!hasThemeChoice && (
                        <Check
                          style={{ color: currentTheme.colors.accentPrimary }}
                          className="h-4 w-4 shrink-0"
                        />
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Order Tracking Shortcut */}
            <button
              type="button"
              onClick={() => goToOrderTracking()}
              style={{
                backgroundColor: currentTheme.colors.bgSecondary,
                borderColor: currentTheme.colors.border,
                color: currentTheme.colors.textPrimary,
              }}
              className="hidden lg:flex items-center gap-1.5 rounded-none border px-3 py-2 text-xs font-bold transition hover:opacity-85"
            >
              <PackageSearch
                style={{ color: currentTheme.colors.accentPrimary }}
                className="h-4 w-4"
              />
              <span>{t.trackOrder}</span>
            </button>

            {/* Secured Admin Button */}
            <button
              type="button"
              
              style={{
                backgroundColor: currentTheme.colors.bgSecondary,
                borderColor: currentTheme.colors.border,
                color: currentTheme.colors.textPrimary,
              }}
              className="hidden sm:flex items-center gap-1.5 rounded-none border px-3 py-2 text-xs font-bold transition hover:opacity-85"
            >
              <ShieldCheck
                style={{ color: currentTheme.colors.accentPrimary }}
                className="h-4 w-4"
              />
              <span>{t.adminBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              className="relative flex items-center gap-2 px-1 py-1 text-xs sm:text-sm font-bold"
            >
              <span className="relative">
                <ShoppingBag className="h-6 w-6" />
                <span
                  className="absolute -top-1.5 -end-2 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-extrabold"
                  style={{
                    backgroundColor: currentTheme.colors.accentPrimary,
                    color: "#FFFFFF",
                  }}
                >
                  {totalCartUnits}
                </span>
              </span>
              <span className="hidden sm:flex flex-col leading-tight">
                <span className="text-[10px] font-medium text-neutral-500">{t.myCart}</span>
                <span className="tabular-nums text-xs font-extrabold">{totalCartUnits}</span>
              </span>
            </button>
          </div>
        </div>

        <div
          className="md:hidden flex items-center gap-2 border-t px-2 py-2"
          style={{ borderColor: currentTheme.colors.border }}
        >
          <form
            className="flex min-w-0 flex-1 overflow-hidden rounded-sm border-2"
            style={{ borderColor: currentTheme.colors.accentPrimary }}
            onSubmit={handleSearchSubmit}
          >
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              style={{
                backgroundColor: currentTheme.colors.bgSecondary,
                color: currentTheme.colors.textPrimary,
              }}
              className="w-full px-3 py-2 text-sm outline-none"
            />
            <button
              type="submit"
              className="px-3"
              style={{
                backgroundColor: currentTheme.colors.accentPrimary,
                color: "#FFFFFF",
              }}
            >
              <Search className="h-4 w-4" />
            </button>
          </form>

          {/* Same dark/light switch on phones: the utility cluster is too tight
              below 640 px for a second icon button, the search row is not. */}
          <button
            type="button"
            onClick={toggleThemeMode}
            aria-pressed={isDarkTheme}
            aria-label={
              isDarkTheme ? t.themeModeSwitchToLight : t.themeModeSwitchToDark
            }
            title={
              isDarkTheme ? t.themeModeSwitchToLight : t.themeModeSwitchToDark
            }
            data-theme-toggle
            style={{
              backgroundColor: currentTheme.colors.bgSecondary,
              borderColor: currentTheme.colors.border,
              color: currentTheme.colors.textPrimary,
            }}
            className="flex sm:hidden shrink-0 items-center justify-center rounded-none border px-2.5 py-2 transition hover:opacity-85"
          >
            {isDarkTheme ? (
              <Sun
                style={{ color: currentTheme.colors.accentPrimary }}
                className="h-4 w-4"
              />
            ) : (
              <Moon
                style={{ color: currentTheme.colors.accentPrimary }}
                className="h-4 w-4"
              />
            )}
          </button>
        </div>

        <nav
          style={{
            backgroundColor: currentTheme.colors.accentPrimary,
            color: "#FFFFFF",
          }}
        >
          {/* Two boxes on purpose: the departments trigger must NOT live inside
              the horizontally scrollable link track. An `overflow-x-auto`
              ancestor clips every absolutely positioned descendant, so the mega
              menu dropped below the strip was entirely swallowed and the button
              looked dead. The trigger sits outside the scroller; only the links
              scroll. */}
          <div className="storefront-shell flex min-h-14 items-stretch gap-0">
            <CatalogVerticalMenu
              isOpen={isDeptMenuOpen}
              onOpenChange={setIsDeptMenuOpen}
              categories={categories}
              products={products}
              lang={lang}
              theme={currentTheme}
              onSelectCategory={handleOpenCatalog}
              onQuickView={setQuickViewProduct}
            />
            <div className="flex min-w-0 flex-1 items-stretch gap-0 overflow-x-auto no-scrollbar">
              <a
                href="/magasin"
                className="flex shrink-0 items-center gap-2 px-3 py-3 text-[13px] font-bold hover:bg-black/15 sm:px-4 sm:py-3.5 sm:text-sm lg:text-base"
              >
                <MapPin className="h-5 w-5 shrink-0" />
                {t.ourStore}
              </a>
              <Link
                href="/wholesale"
                className="flex shrink-0 items-center gap-2 px-3 py-3 text-[13px] font-bold hover:bg-black/15 sm:px-4 sm:py-3.5 sm:text-sm lg:text-base"
              >
                <Layers className="h-5 w-5 shrink-0" />
                {t.navWholesale}
              </Link>
              <Link
                href="/vente-en-ligne"
                className="flex shrink-0 items-center gap-2 px-3 py-3 text-[13px] font-bold hover:bg-black/15 sm:px-4 sm:py-3.5 sm:text-sm lg:text-base"
              >
                <ShoppingBag className="h-5 w-5 shrink-0" />
                {t.navOnlineSales}
              </Link>
              <Link
                href="/services"
                className="flex shrink-0 items-center gap-2 px-3 py-3 text-[13px] font-bold hover:bg-black/15 sm:px-4 sm:py-3.5 sm:text-sm lg:text-base"
              >
                <Printer className="h-5 w-5 shrink-0" />
                {lang === "ar" ? "الخدمات" : "Services"}
              </Link>
              <button
                type="button"
                onClick={() => handleOpenCatalog("all")}
                className="ms-auto flex shrink-0 items-center gap-2 px-3 py-3 text-[13px] font-bold hover:bg-black/15 sm:px-4 sm:py-3.5 sm:text-sm lg:text-base"
              >
                <BookOpen className="h-5 w-5 shrink-0" />
                {t.masterCatalog}
              </button>
            </div>
          </div>
        </nav>
      </header>

      <main id="top" className="flex-1">
        {currentHero && (
          <section className="relative w-full overflow-hidden bg-black">
            <div className="relative h-[260px] w-full sm:h-[360px] lg:h-[430px] xl:h-[480px]">
              <div className={bannerImageFrameClass(lang, currentHero.mirrorInArabic)}>
                <StoreImage
                  src={currentHero.imageUrl}
                  alt={lang === "ar" ? currentHero.titleAr : currentHero.titleEn}
                  className="object-cover transition-all duration-700"
                  priority
                  sizes="100vw"
                />
              </div>
              <div className={bannerScrimClass(lang, "from-black/70 via-black/25 to-transparent")} />
              <div className="absolute inset-0 flex flex-col justify-end p-5 sm:p-10 lg:p-14 text-white">
              <div className="mx-auto w-full max-w-[1760px]">
                <span className="mb-2 inline-flex w-fit bg-white/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider backdrop-blur-sm">
                  {lang === "ar" ? currentHero.badgeAr : currentHero.badgeEn}
                </span>
                <h1 className="max-w-3xl text-3xl font-extrabold leading-tight sm:text-5xl lg:text-6xl">
                  {lang === "ar" ? currentHero.titleAr : currentHero.titleEn}
                </h1>
                <p className="mt-2 max-w-2xl text-sm text-white/85 sm:text-base">
                  {lang === "ar" ? currentHero.subtitleAr : currentHero.subtitleEn}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenCatalog(currentHero.targetCategory || "all")
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-extrabold"
                    style={{
                      backgroundColor: currentTheme.colors.accentPrimary,
                      color: "#FFFFFF",
                    }}
                  >
                    <span>{lang === "ar" ? currentHero.ctaAr : currentHero.ctaEn}</span>
                    <ArrowRight className={`h-3.5 w-3.5 ${isRtl ? "rotate-180" : ""}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCatalogOpen(true)}
                    className="inline-flex items-center gap-2 border border-white/70 bg-white/10 px-4 py-2 text-xs font-bold text-white backdrop-blur-sm"
                  >
                    {t.masterCatalog}
                  </button>
                </div>
              </div>
              </div>
              {heroSlides.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setHeroIndex((heroIndex - 1 + heroSlides.length) % heroSlides.length)
                    }
                    aria-label="Previous slide"
                    className="absolute top-1/2 left-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-neutral-900 shadow"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroIndex((heroIndex + 1) % heroSlides.length)}
                    aria-label="Next slide"
                    className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-neutral-900 shadow"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                  <div className="absolute bottom-3 start-1/2 flex -translate-x-1/2 items-center gap-1.5">
                    {heroSlides.map((slide, idx) => (
                      <button
                        key={slide.id || idx}
                        type="button"
                        onClick={() => setHeroIndex(idx)}
                        aria-label={`Slide ${idx + 1}`}
                        className={`h-2 rounded-full transition-all ${
                          heroIndex === idx ? "w-6 bg-white" : "w-2 bg-white/50"
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {ribbonSections(brandSections).map((section) => (
          <BrandRibbon key={section.slug} section={section} brands={brands} lang={lang}
            onSearch={(query) => { setSearchQuery(query); setCatalogDeptSlug("all"); setIsCatalogOpen(true); }} />
        ))}

        <TopBannerRow
          banners={topBanners}
          lang={lang}
          theme={currentTheme}
          onOpenCatalog={handleOpenCatalog}
        />

        <section className="storefront-shell pt-3">
          {/* Grille, pas piste défilante : `repeat(auto-fit, minmax(...))`
              (globals.css) ouvre autant de colonnes que la largeur le permet et
              étire les tuiles sur toute la ligne. Les départements tombent donc
              sur les mêmes bords que les sections voisines et aucun n'est coupé
              au bord — s'il y en a davantage, ils passent à la ligne suivante
              au lieu de déborder. */}
          <div className="category-tile-grid" role="group" aria-label={t.categoriesTitle}>
            {homeCategories.map((cat) => (
              <button
                key={`tile-${cat.slug}`}
                type="button"
                onClick={() => handleOpenCatalog(cat.slug)}
                className="group flex h-full flex-col overflow-hidden border text-start transition hover:shadow-md"
                style={{
                  backgroundColor: currentTheme.colors.bgElevated,
                  borderColor: currentTheme.colors.border,
                  color: currentTheme.colors.textPrimary,
                }}
              >
                <div className="relative aspect-[16/9] overflow-hidden bg-white">
                  <CategoryImage
                    slug={cat.slug}
                    src={cat.imageUrl}
                    alt={lang === "ar" ? cat.nameAr : cat.nameEn}
                    className="h-full w-full object-contain p-2 transition group-hover:scale-105"
                  />
                </div>
                <div className="mt-auto border-t px-2 py-2 text-center text-[11px] font-bold leading-tight sm:text-xs" style={{ borderColor: currentTheme.colors.border }}>
                  {lang === "ar" ? cat.nameAr : cat.nameEn}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Bannières images défilantes, entre les tuiles de catégories et les
            carrousels produits. Rendues seulement si l'admin en laisse au moins
            une : un tableau vide cache la section entière. */}
        {midBanners.length > 0 && (
          <SectionBannerCarousel
            banners={midBanners}
            lang={lang}
            theme={currentTheme}
            onOpenCatalog={handleOpenCatalog}
          />
        )}

        <ProductCarousel
          title={t.dealsTitle}
          promoBadge
          products={promoProducts.length ? promoProducts : featuredProducts}
          categories={categories}
          brands={brands}
          lang={lang}
          theme={currentTheme}
          currencySymbol={currencySymbol}
          cart={cart}
          onAddToCart={handleAddToCart}
          onQuickView={setQuickViewProduct}
          onSeeMore={() => handleOpenCatalog("all")}
        />

        {/* Deux bannières articles : juste sous le carrousel Hot Deals. */}
        {articleBanners.length > 0 && (
          <ArticleBannerGrid
            banners={articleBanners}
            lang={lang}
            theme={currentTheme}
            onOpenCatalog={handleOpenCatalog}
          />
        )}

        {categorySelections.slice(0, 4).map((group, index) => (
          <div key={`sel-${group.category.slug}`}>
            {index === 1 && (
              <section className="storefront-shell py-2">
                <button
                  type="button"
                  onClick={() => setIsCatalogOpen(true)}
                  className="relative block h-[140px] w-full overflow-hidden sm:h-[200px]"
                >
                  <div className={bannerImageFrameClass(lang, landscapeBanner.mirrorInArabic)}>
                    <StoreImage
                      src={landscapeBanner.imageUrl}
                      alt={lang === "ar" ? landscapeBanner.titleAr : landscapeBanner.titleEn}
                      className="object-cover"
                      sizes="100vw"
                    />
                  </div>
                  <div className={bannerScrimClass(lang, "from-black/70 via-black/35 to-transparent")} />
                  <div className="absolute inset-0 flex flex-col justify-center p-6 text-white sm:p-10">
                    <span className="text-[11px] font-bold uppercase tracking-widest">
                      {lang === "ar" ? landscapeBanner.badgeAr : landscapeBanner.badgeEn}
                    </span>
                    <h2 className="mt-1 max-w-xl text-xl font-extrabold sm:text-3xl">
                      {lang === "ar" ? landscapeBanner.titleAr : landscapeBanner.titleEn}
                    </h2>
                    <span
                      className="mt-3 inline-flex w-fit items-center gap-2 px-4 py-2 text-xs font-extrabold"
                      style={{
                        backgroundColor: currentTheme.colors.accentPrimary,
                        color: "#FFFFFF",
                      }}
                    >
                      {lang === "ar" ? landscapeBanner.ctaAr : landscapeBanner.ctaEn}
                      <ArrowRight className={`h-3.5 w-3.5 ${isRtl ? "rotate-180" : ""}`} />
                    </span>
                  </div>
                </button>
              </section>
            )}
            <ProductCarousel
              title={`${t.selectionPrefix} ${lang === "ar" ? group.category.nameAr : group.category.nameEn}`}
              products={group.items}
              categories={categories}
              brands={brands}
              lang={lang}
              theme={currentTheme}
              currencySymbol={currencySymbol}
              cart={cart}
              onAddToCart={handleAddToCart}
              onQuickView={setQuickViewProduct}
              onSeeMore={() => handleOpenCatalog(group.category.slug)}
            />
          </div>
        ))}

      {/* =====================================================================
          6. B2B WHOLESALE GATEWAY (estimator lives on /wholesale)
      ===================================================================== */}
      <section
        id="wholesale-section"
        data-wholesale-gateway
        className="storefront-shell pb-10 sm:pb-14"
      >
        <div
          style={{
            backgroundColor: currentTheme.colors.bgElevated,
            borderColor: currentTheme.colors.border,
          }}
          className="rounded-none border p-6 sm:p-8 shadow-sm"
        >
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl space-y-3">
              <span
                style={{
                  backgroundColor: currentTheme.colors.badgeBg,
                  color: currentTheme.colors.badgeText,
                }}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider"
              >
                <Building2 className="h-3.5 w-3.5" />
                {t.wholesaleSectionBadge}
              </span>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                {t.wholesaleSectionTitle}
              </h2>
              <p
                style={{ color: currentTheme.colors.textSecondary }}
                className="text-sm leading-relaxed"
              >
                {t.wholesaleOpenPageHint}
              </p>
              <div className="flex flex-wrap gap-2 text-[11px] font-extrabold">
                <span
                  className="rounded-none border px-2.5 py-1"
                  style={{ borderColor: currentTheme.colors.border }}
                >
                  -{settings?.wholesaleDiscountTier1Pct ?? 15}% · {t.tier1Label}
                </span>
                <span
                  className="rounded-none border px-2.5 py-1"
                  style={{ borderColor: currentTheme.colors.border }}
                >
                  -{settings?.wholesaleDiscountTier2Pct ?? 22}% · {t.tier2Label}
                </span>
                <span
                  className="rounded-none border-2 px-2.5 py-1"
                  style={{
                    borderColor: currentTheme.colors.accentPrimary,
                    backgroundColor: currentTheme.colors.badgeBg,
                    color: currentTheme.colors.badgeText,
                  }}
                >
                  -{settings?.wholesaleDiscountTier3Pct ?? 30}% · {t.tier3Label}
                </span>
              </div>
            </div>
            <Link
              href="/wholesale"
              style={{
                backgroundColor: currentTheme.colors.accentPrimary,
                color: "#FFFFFF",
              }}
              className="inline-flex shrink-0 items-center justify-center gap-2 px-5 py-3 text-sm font-extrabold shadow-md"
            >
              <Layers className="h-4 w-4" />
              {t.wholesaleOpenPage}
              <ArrowRight className={`h-4 w-4 ${isRtl ? "rotate-180" : ""}`} />
            </Link>
          </div>
        </div>
      </section>

      </main>

      <section
        className="border-y"
        style={{
          backgroundColor: currentTheme.colors.bgPrimary,
          borderColor: currentTheme.colors.border,
        }}
      >
        <div
          className="storefront-shell grid grid-cols-2 gap-px lg:grid-cols-4"
          style={{ backgroundColor: currentTheme.colors.border }}
        >
          {[
            { icon: Truck, title: t.servicesDelivery, sub: t.servicesDeliverySub },
            { icon: CreditCard, title: t.servicesPayment, sub: t.servicesPaymentSub },
            { icon: Headphones, title: t.servicesSupport, sub: t.servicesSupportSub },
            { icon: Building2, title: t.servicesWholesale, sub: t.servicesWholesaleSub, href: "/wholesale" },
          ].map((item) => {
            const inner = (
              <>
                <item.icon className="h-8 w-8 shrink-0" style={{ color: currentTheme.colors.accentPrimary }} />
                <div>
                  <div className="text-sm font-extrabold">{item.title}</div>
                  <div className="text-xs" style={{ color: currentTheme.colors.textSecondary }}>{item.sub}</div>
                </div>
              </>
            );
            return item.href ? (
              <Link
                key={item.title}
                href={item.href}
                className="flex items-center gap-3 px-4 py-4"
                style={{
                  backgroundColor: currentTheme.colors.bgElevated,
                  color: currentTheme.colors.textPrimary,
                }}
              >
                {inner}
              </Link>
            ) : (
              <div
                key={item.title}
                className="flex items-center gap-3 px-4 py-4"
                style={{
                  backgroundColor: currentTheme.colors.bgElevated,
                  color: currentTheme.colors.textPrimary,
                }}
              >
                {inner}
              </div>
            );
          })}
        </div>
      </section>

      <footer className="mt-auto bg-[#1a1a1a] py-10 text-white">
        <div className="storefront-shell grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-3">
            <h3 className="text-lg font-black">
              {settings
                ? lang === "ar"
                  ? settings.storeNameAr
                  : settings.storeNameEn
                : lang === "ar"
                  ? "شركة المنهج للقرطاسية"
                  : "Al Manhaj Company for Stationery"}
            </h3>
            <p className="text-xs sm:text-sm leading-relaxed text-neutral-400">
              {settings
                ? lang === "ar"
                  ? settings.taglineAr
                  : settings.taglineEn
                : ""}
            </p>
            <div className="pt-2 flex items-center gap-2">
              <button
                type="button"
                
                className="inline-flex items-center gap-1.5 rounded-sm border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{t.adminBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => goToOrderTracking()}
                className="inline-flex items-center gap-1.5 rounded-sm border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white"
              >
                <PackageSearch className="h-4 w-4" />
                <span>{t.trackOrder}</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2">
              <a
                href="/magasin"
                className="inline-flex text-xs font-semibold text-neutral-300 hover:text-white hover:underline"
              >
                {t.ourStore}
              </a>
              <Link
                href="/wholesale"
                className="inline-flex text-xs font-semibold text-neutral-300 hover:text-white hover:underline"
              >
                {t.navWholesale}
              </Link>
              <Link
                href="/vente-en-ligne"
                className="inline-flex text-xs font-semibold text-neutral-300 hover:text-white hover:underline"
              >
                {t.navOnlineSales}
              </Link>
              <Link
                href="/services"
                className="inline-flex text-xs font-semibold text-neutral-300 hover:text-white hover:underline"
              >
                {lang === "ar" ? "خدمات الطباعة" : "Printing Services"}
              </Link>
            </div>
          </div>

          {/* Dynamic Contact Details from PostgreSQL */}
          <div className="space-y-2.5 text-xs sm:text-sm">
            <h4 className="text-sm font-extrabold uppercase tracking-wider mb-3">
              {t.contactUsTitle}
            </h4>
            <div className="flex items-center gap-2.5">
              <Phone
                style={{ color: currentTheme.colors.accentPrimary }}
                className="h-4 w-4 shrink-0"
              />
              <span className="font-mono font-semibold">
                {settings?.contactPhone || "+218 91-214-5050"}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <Mail
                style={{ color: currentTheme.colors.accentPrimary }}
                className="h-4 w-4 shrink-0"
              />
              <span>
                {settings?.contactEmail || "info@almanhaj.ly"}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <MapPin
                style={{ color: currentTheme.colors.accentPrimary }}
                className="h-4 w-4 shrink-0"
              />
              <span>
                {settings
                  ? lang === "ar"
                    ? settings.addressAr
                    : settings.addressEn
                  : ""}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <Clock
                style={{ color: currentTheme.colors.accentPrimary }}
                className="h-4 w-4 shrink-0"
              />
              <span>
                {settings
                  ? lang === "ar"
                    ? settings.workingHoursAr
                    : settings.workingHoursEn
                  : ""}
              </span>
            </div>
          </div>

        </div>
        {/* ===== CBL / Mawthooq Compliance Bar (editable from Admin) ===== */}
        {complianceEnabled && (
          <div className="storefront-shell mt-10 pt-6 border-t border-white/15">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 text-[11px] sm:text-xs leading-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white px-3 py-1.5 font-bold text-neutral-900">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" /> {complianceStatus}
                </span>
                <span className="opacity-70">
                  {t.footerCommercialRegistry}: <span className="font-mono font-extrabold">{commercialRegistry}</span> — {t.footerMawthooqLicense}: <span className="font-mono font-extrabold">{mawthooqLicense}</span>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-bold">
                <a href="/privacy" className="hover:underline underline-offset-4">{t.footerPrivacy}</a>
                <span className="opacity-30">•</span>
                <a href="/terms" className="hover:underline underline-offset-4">{t.footerTerms}</a>
                <span className="opacity-30">•</span>
                <a href="/returns" className="hover:underline underline-offset-4">{t.footerReturns}</a>
                <span className="opacity-30">•</span>
                <a href={paymentProvidersUrl} target="_blank" rel="noopener" className="hover:underline underline-offset-4">{t.footerPaymentProviders}</a>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-[11px] leading-5 text-neutral-400">
              <span>{paymentNotice}</span>
              <span className="hidden sm:inline opacity-30">—</span>
              <span>{copyrightLine}</span>
            </div>
          </div>
        )}
        {/* ===== « Website by Nukhba » credit badge (nokhba.net.ly/badge) ===== */}
        <div className="storefront-shell mt-8 border-t border-white/15 pt-5">
          <NukhbaBadge />
        </div>
      </footer>

      {/* =====================================================================
          MOBILE STICKY BOTTOM BAR (PERFECT ERGONOMICS ON SMARTPHONES)
      ===================================================================== */}
      <nav
        style={{
          backgroundColor: currentTheme.colors.bgElevated,
          borderColor: currentTheme.colors.border,
        }}
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 flex items-center justify-around border-t py-2 px-2 shadow-2xl"
      >
        <button
          type="button"
          onClick={() => setIsCatalogOpen(true)}
          className="flex flex-col items-center gap-0.5 text-[11px] font-bold"
        >
          <BookOpen
            style={{ color: currentTheme.colors.accentPrimary }}
            className="h-5 w-5"
          />
          <span>{t.masterCatalog}</span>
        </button>

        <Link
          href="/wholesale"
          className="flex flex-col items-center gap-0.5 text-[11px] font-bold"
        >
          <Layers
            style={{ color: currentTheme.colors.accentPrimary }}
            className="h-5 w-5"
          />
          <span>{t.navWholesale}</span>
        </Link>

        <Link
          href="/services"
          className="flex flex-col items-center gap-0.5 text-[11px] font-bold"
        >
          <Printer
            style={{ color: currentTheme.colors.accentPrimary }}
            className="h-5 w-5"
          />
          <span>{lang === "ar" ? "الخدمات" : "Services"}</span>
        </Link>

        <button
          type="button"
          onClick={() => goToOrderTracking()}
          className="flex flex-col items-center gap-0.5 text-[11px] font-bold"
        >
          <PackageSearch
            style={{ color: currentTheme.colors.accentPrimary }}
            className="h-5 w-5"
          />
          <span>{t.trackOrderShort}</span>
        </button>

        <button
          type="button"
          onClick={() => setIsCartOpen(true)}
          style={{
            backgroundColor: currentTheme.colors.accentPrimary,
            color: "#FFFFFF",
          }}
          className="flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold shadow-md"
        >
          <MessageCircle className="h-4 w-4 fill-current" />
          <span>
            {t.cartTitle} ({totalCartUnits})
          </span>
        </button>

        <button
          type="button"
          
          className="flex flex-col items-center gap-0.5 text-[11px] font-bold"
        >
          <ShieldCheck
            style={{ color: currentTheme.colors.accentPrimary }}
            className="h-5 w-5"
          />
          <span>Admin</span>
        </button>
      </nav>

      {/* =====================================================================
          OVERLAYS: MASTER CATALOGUE DRAWER, CART DRAWER, QUICK VIEW, ADMIN
      ===================================================================== */}
      <MasterCatalogDrawer
        isOpen={isCatalogOpen}
        onClose={() => setIsCatalogOpen(false)}
        categories={categories}
        products={products}
        lang={lang}
        theme={currentTheme}
        currencySymbol={currencySymbol}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        activeDeptSlug={catalogDeptSlug}
        onActiveDeptSlugChange={setCatalogDeptSlug}
        onAddToCart={handleAddToCart}
        onQuickView={(prod) => {
          setIsCatalogOpen(false);
          setQuickViewProduct(prod);
        }}
      />

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cart={cart}
        onUpdateQty={handleUpdateCartQty}
        onAdjustQty={handleAdjustCartQty}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={handleClearCart}
        settings={settings}
        lang={lang}
        theme={currentTheme}
        currencySymbol={currencySymbol}
        onTrackOrder={goToOrderTracking}
      />

      <ProductQuickViewModal
        key={quickViewProduct?.id ?? "closed"}
        product={quickViewProduct}
        category={categories.find(
          (c) => c.slug === quickViewProduct?.categorySlug
        )}
        onClose={() => setQuickViewProduct(null)}
        lang={lang}
        theme={currentTheme}
        currencySymbol={currencySymbol}
        onAddToCart={handleAddToCart}
      />


      {/* Cookie Consent - CBL Privacy requirement. Rendered by React: an inline
          <script> inside a client component never runs, so the notice used to
          stay hidden (and React logged a script-tag warning in the console). */}
      {showCookieBanner && (
        <div className="fixed bottom-20 lg:bottom-4 inset-x-4 lg:inset-x-auto lg:end-4 lg:max-w-md z-[60]">
          <div style={{backgroundColor: currentTheme.colors.bgElevated, borderColor: currentTheme.colors.border}} className="rounded-none border shadow-2xl p-4 flex flex-col gap-3">
            <p className="text-xs leading-5 font-semibold">
              {lang === "ar" ? (
                <>نستخدم ملفات ضرورية فقط لتذكر سلتك ولغتك. بالمتابعة أنت توافق على سياسة الخصوصية. <a href="/privacy" className="underline text-amber-700">اقرأ المزيد</a></>
              ) : (
                <>We only use the cookies required to remember your cart and your language. By continuing you agree to the privacy policy. <a href="/privacy" className="underline text-amber-700">Read more</a></>
              )}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={handleAcceptCookies} style={{backgroundColor: currentTheme.colors.accentPrimary, color: "#FFFFFF"}} className="flex-1 rounded-none py-2 text-xs font-extrabold">{lang === "ar" ? "موافق" : "Accept"}</button>
              <a href="/privacy" className="flex-1 text-center rounded-none border py-2 text-xs font-bold" style={{borderColor: currentTheme.colors.border}}>{lang === "ar" ? "سياسة الخصوصية" : "Privacy policy"}</a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
