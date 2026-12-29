"use client";

import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { LocalizedLink as Link } from "@/components/localized-link";
import {
  Monitor,
  Smartphone,
  RotateCcw,
  ExternalLink,
  Minimize2,
  Maximize2,
  RotateCw,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import type { Demo } from "@/lib/site-types";
import { useI18n } from "@/lib/i18n";
import { useSiteConfig } from "@/components/site-provider";
import { ReservationButton } from "@/components/reservation-dialog";
import { resolveDemoClassification } from "@/lib/classification";
import { Price } from "@/components/price";
import { formatMainPrice, formatUsd } from "@/lib/installments";
import { ModelPriceBreakdown } from "@/components/model-price-breakdown";
import { ModelPurchaseButton } from "@/components/model-purchase-button";
import { DemoOfferChoices } from "@/components/demo-offer-choices";
import { getFrontEndModuleOffer } from "@/lib/website-offer";
import {
  DEMO_VIEWPORT,
  getDesktopViewportLayout,
  getMobileViewport,
  type DesktopViewportLayout,
  type MobileOrientation,
} from "@/lib/demo-viewport";

export function isRealUrl(url?: string): boolean {
  return Boolean(url && url !== "#" && (/^https?:\/\//i.test(url.trim()) || url.trim().startsWith("/")));
}

// Sites qui refusent l'affichage en iframe (en-têtes anti-cadrage du site
// cible) : le navigateur affiche alors « refused to connect » dans le cadre.
// Pour ces démos, on ne tente jamais l'iframe : on propose l'ouverture
// directe dans un nouvel onglet (le visiteur ne quitte pas Nokhba).
// Liste vide aujourd'hui : La Dolce Maison (Worker Cloudflare) y figurait,
// mais son site autorise désormais l'encadrement par ce site via
// `frame-ancestors` (notre origine seule) et ne pose plus `X-Frame-Options` :
// il s'affiche donc comme les autres.
export const EMBED_BLOCKED_SLUGS = new Set<string>([
  // Élara : le site live externe affiche encore le portrait d'une personne
  // dans son hero. Pour ne pas la montrer sur Nokhba, la fiche démo n'encadre
  // pas le site live : elle affiche le visuel statique édité (sans personne,
  // `public/previews/elara-maison-beaute-visual.webp`). L'ouverture directe
  // dans un nouvel onglet reste possible via le bouton dédié.
  "elara-maison-beaute",
]);
const EMBED_BLOCKED_HOST_SUFFIXES: string[] = [];

export function isEmbedBlockedUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return EMBED_BLOCKED_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    );
  } catch {
    return false;
  }
}

export function isEmbedBlockedDemo(demo: Pick<Demo, "slug" | "previewUrl">): boolean {
  return EMBED_BLOCKED_SLUGS.has(demo.slug) || isEmbedBlockedUrl(demo.previewUrl);
}

export function getIframeSrc(url: string): string {
  if (/tulin-magazin\.vercel\.app/i.test(url)) {
    return "/live-demos/tulin-magazin/index.html";
  }
  return url;
}

/**
 * Visionneuse plein écran (100vw x 100vh) avec choix de 2 vues : Desktop ou Mobile.
 * Rendue via un Portal dans document.body avec z-[9999] pour masquer totalement
 * l'arrière-plan, la barre de navigation et le bouton WhatsApp de l'ancien site.
 */
export function FullscreenLiveViewer({
  demo,
  allDemos = [],
  initialMode = "desktop",
  onClose,
  backHref,
  standalone = false,
}: {
  demo: Demo;
  allDemos?: Demo[];
  initialMode?: "desktop" | "mobile";
  onClose?: () => void;
  backHref?: string;
  /**
   * Page dédiée (/demos/[slug]) : le viewer est alors le contenu principal.
   * On émet un bloc sémantique complet (h1, description bilingue, h2
   * fonctionnalités, prix/catégorie et maillage interne vers les projets
   * liés) rendu côté serveur, donc présent dans le HTML initial pour
   * Googlebot et les crawlers IA. En usage modale (page d'accueil), on
   * reste sans h1 pour ne pas doubler celui du hero.
   */
  standalone?: boolean;
}) {
  const { locale } = useI18n();
  const config = useSiteConfig();
  const classification = resolveDemoClassification(demo, config.pricing.plans);
  const classifiedPlan = classification
    ? config.pricing.plans.find((plan) => plan.id === classification.planId)
    : null;
  const frontEndModule = getFrontEndModuleOffer(demo.slug);
  const depositUsd = config.reservation?.depositUsd ?? 1;
  const [mode, setMode] = useState<"desktop" | "mobile">(initialMode);
  const [siteFullscreen, setSiteFullscreen] = useState(false);
  const [mobileOrientation, setMobileOrientation] =
    useState<MobileOrientation>("portrait");
  const mobileViewport = getMobileViewport(mobileOrientation);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failedFrameKey, setFailedFrameKey] = useState("");
  const [slowFrameKey, setSlowFrameKey] = useState("");
  const loadingRef = useRef(loading);
  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);
  const frameKey = `${demo.slug}-${reloadKey}`;
  const loadFailed = failedFrameKey === frameKey;
  const slow = slowFrameKey === frameKey;
  const viewportStageRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const [desktopLayout, setDesktopLayout] = useState<DesktopViewportLayout>({
    width: DEMO_VIEWPORT.desktop.minWidth,
    height: DEMO_VIEWPORT.desktop.minHeight,
    scale: 1,
  });
  const [phoneViewport, setPhoneViewport] = useState({
    isPhone: false,
    isLandscape: false,
  });

  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    const updatePhoneViewport = () => {
      // Ne change jamais le mode demandé : cette mesure adapte seulement la
      // présentation Desktop sur un viewport tactile compact.
      const isPhone = navigator.maxTouchPoints > 0 && window.innerWidth < 1024;
      const isLandscape = window.innerWidth > window.innerHeight;
      setPhoneViewport((current) =>
        current.isPhone === isPhone && current.isLandscape === isLandscape
          ? current
          : { isPhone, isLandscape },
      );
    };

    updatePhoneViewport();
    window.addEventListener("resize", updatePhoneViewport);
    window.addEventListener("orientationchange", updatePhoneViewport);
    return () => {
      window.removeEventListener("resize", updatePhoneViewport);
      window.removeEventListener("orientationchange", updatePhoneViewport);
    };
  }, []);

  const usePhoneLandscapeDesktop = phoneViewport.isPhone && phoneViewport.isLandscape;
  const showRotatePhonePrompt =
    mode === "desktop" &&
    phoneViewport.isPhone &&
    !phoneViewport.isLandscape &&
    !siteFullscreen;

  const enterSiteFullscreen = () => {
    setSiteFullscreen(true);
    const viewer = viewerRef.current;
    if (viewer?.requestFullscreen) {
      // Dans un preview embarqué, le navigateur peut refuser cette demande.
      // Le mode CSS ci-dessous reste alors utilisable sans quitter le viewer.
      void viewer.requestFullscreen().catch(() => undefined);
    }
  };

  const exitSiteFullscreen = () => {
    setSiteFullscreen(false);
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  };

  useEffect(() => {
    if (!siteFullscreen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") exitSiteFullscreen();
    };
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) setSiteFullscreen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, [siteFullscreen]);

  useEffect(() => {
    if (mode !== "desktop") return;
    const stage = viewportStageRef.current;
    if (!stage) return;

    const updateLayout = () => {
      const availableWidth = stage.clientWidth;
      const availableHeight = stage.clientHeight;
      if (availableWidth <= 0 || availableHeight <= 0) return;
      const nextLayout = usePhoneLandscapeDesktop
        ? getDesktopViewportLayout(availableWidth, availableHeight, false)
        : getDesktopViewportLayout(availableWidth, availableHeight);
      setDesktopLayout((current) =>
        current.width === nextLayout.width &&
        current.height === nextLayout.height &&
        current.scale === nextLayout.scale
          ? current
          : nextLayout,
      );
    };

    updateLayout();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateLayout);
      return () => window.removeEventListener("resize", updateLayout);
    }
    const observer = new ResizeObserver(updateLayout);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [mode, mounted, usePhoneLandscapeDesktop]);

  // Certains sites clients pèsent plusieurs mégaoctets (photos éditoriales
  // non compressées) : l'événement `load` de l'iframe peut mettre plus de
  // 10 s à arriver alors que la page est déjà largement affichée. Un délai
  // dépassé ne prouve donc PAS que le site refuse l'embedding — c'était la
  // cause du faux « تعذر العرض المضمّن لهذا الموقع » sur HALA Perfumes
  // (hala-ak1.pages.dev, qui n'envoie aucun en-tête anti-cadrage). Au bout
  // de 5 s on révèle donc l'iframe (rendu progressif) et l'on garde
  // seulement un lien discret « ouvrir le site » tant que le chargement
  // n'est pas terminé. L'écran d'erreur reste réservé aux sites connus
  // pour bloquer l'iframe (`isEmbedBlockedDemo`) et aux échecs réels
  // (`onError`).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (loadingRef.current) setSlowFrameKey(frameKey);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [frameKey]);
  // Proposition de réservation : visible à l'ouverture, masquable pour
  // laisser toute la place au site en démonstration.
  const [offerVisible, setOfferVisible] = useState(true);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.setAttribute("data-dialog", "open");
    return () => {
      document.body.style.overflow = prevOverflow;
      document.documentElement.removeAttribute("data-dialog");
    };
  }, []);

  const title = locale === "ar" ? demo.title : demo.titleEn;
  const isMobileLandscape = mobileOrientation === "landscape";
  const mobileOrientationLabel = isMobileLandscape
    ? locale === "ar"
      ? "عرض عمودي"
      : "Portrait"
    : locale === "ar"
      ? "عرض أفقي"
      : "Landscape";
  const mobileOrientationAction = isMobileLandscape
    ? locale === "ar"
      ? "العودة إلى العرض العمودي"
      : "Switch to portrait"
    : locale === "ar"
      ? "عرض الموقع في الوضع الأفقي"
      : "Switch to landscape";
  const rotationHint =
    locale === "ar"
      ? "دوّر الهاتف لعرض الموقع في الوضع الأفقي"
      : "Rotate your phone to view the site in landscape";
  const siteFullscreenEnterLabel =
    locale === "ar" ? "عرض الموقع بملء الشاشة" : "View site fullscreen";
  const siteFullscreenExitLabel =
    locale === "ar" ? "الخروج من ملء الشاشة" : "Exit site fullscreen";
  const embedBlocked = isEmbedBlockedDemo(demo);

  const content = (
    <div
      ref={viewerRef}
      data-site-fullscreen={siteFullscreen ? "true" : undefined}
      className="fixed inset-0 z-[9999] flex h-dvh w-full flex-col overflow-hidden bg-[#0B0B0E] text-white"
      style={{ isolation: "isolate" }}
    >
      {/* Barre supérieure de contrôle plein écran */}
      <div
        data-viewer-controls
        className={`${siteFullscreen ? "hidden" : "flex"} min-h-14 h-auto flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#111116] px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-5`}
      >
        {/* Gauche : Retour / Fermer + Titre */}
        <div className="flex items-center gap-2.5 min-w-0">
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label={locale === "ar" ? "إغلاق العرض الكامل" : "Exit Fullscreen"}
              className="min-h-10 px-3.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer flex-shrink-0"
            >
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                {locale === "ar" ? "إغلاق العرض الكامل" : "Exit Fullscreen"}
              </span>
            </button>
          ) : backHref ? (
            <Link
              href={backHref}
              aria-label={locale === "ar" ? "الرجوع للمعارض" : "Back to Demos"}
              className="min-h-10 px-3.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1.5 transition-colors flex-shrink-0"
            >
              {locale === "ar" ? (
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {locale === "ar" ? "الرجوع للمعارض" : "Back to Demos"}
              </span>
            </Link>
          ) : null}

          <div className="hidden md:flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-400 text-[11px] font-black flex-shrink-0">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              {locale === "ar" ? "موقع حقيقي مباشر" : "LIVE SITE"}
            </span>
            <span className="font-bold text-sm truncate">{title}</span>
          </div>
        </div>

        {/* Centre : Choix des 2 vues (Desktop ou Mobile) */}
        <div className="order-3 w-full justify-center sm:order-none sm:w-auto flex items-center gap-1 p-1 rounded-full bg-white/10 border border-white/15">
          <button
            type="button"
            onClick={() => setMode("desktop")}
            className={`min-h-9 flex-1 justify-center sm:flex-none px-3.5 sm:px-4 rounded-full text-xs sm:text-sm font-black inline-flex items-center gap-1.5 transition-[background-color,border-color,color] cursor-pointer ${
              mode === "desktop"
                ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow"
                : "text-zinc-300 hover:text-white"
            }`}
          >
            <Monitor className="h-4 w-4 shrink-0" />
            <span className="sm:hidden">{locale === "ar" ? "حاسوب" : "Desktop"}</span>
            <span className="hidden sm:inline">{locale === "ar" ? "عرض حاسوب (Desktop)" : "Desktop View"}</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("mobile")}
            className={`min-h-9 flex-1 justify-center sm:flex-none px-3.5 sm:px-4 rounded-full text-xs sm:text-sm font-black inline-flex items-center gap-1.5 transition-[background-color,border-color,color] cursor-pointer ${
              mode === "mobile"
                ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow"
                : "text-zinc-300 hover:text-white"
            }`}
          >
            <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">{locale === "ar" ? "هاتف" : "Mobile"}</span>
            <span className="hidden sm:inline">{locale === "ar" ? "عرض هاتف (Mobile)" : "Mobile View"}</span>
          </button>
        </div>

        {/* Droite : Classification + Réservation + Actualiser + Ouvrir */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
          {classification && (
            <span
              className="hidden xl:inline-flex items-center gap-1.5 h-10 px-3 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold text-zinc-200"
              dir="ltr"
              title={locale === "ar" ? "فئة الموقع وسعره" : "Site category & price"}
            >
              <Tag className="h-3.5 w-3.5 text-[var(--accent)]" />
              {locale === "ar" ? "العرض الأساسي" : "Base offer"}
              <span className="text-white/30">·</span>
              {classification.totalPriceUsd != null ? (
                <Price usd={classification.totalPriceUsd} />
              ) : classification.priceUsd != null ? (
                <>
                  {locale === "ar" ? "النموذج" : "Model"}{" "}
                  <Price usd={classification.priceUsd} />
                </>
              ) : (
                <Price usd={classification.priceUsd ?? 0} />
              )}
            </span>
          )}

          {config.reservation?.enabled && (
            <ReservationButton
              demo={demo}
              label={
                locale === "ar"
                  ? `احجز — ${formatUsd(depositUsd)} $`
                  : `Reserve — $${formatUsd(depositUsd)}`
              }
              className="min-h-10 px-3.5 sm:px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-foreground)] text-xs font-black inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            />
          )}

          <button
            type="button"
            data-enter-site-fullscreen
            onClick={enterSiteFullscreen}
            title={siteFullscreenEnterLabel}
            aria-label={siteFullscreenEnterLabel}
            className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 grid place-items-center transition-colors cursor-pointer"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadKey((k) => k + 1);
            }}
            title={locale === "ar" ? "إعادة تحميل الموقع" : "Reload site"}
            aria-label={locale === "ar" ? "إعادة تحميل الموقع" : "Reload site"}
            className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 grid place-items-center transition-colors cursor-pointer"
          >
            <RotateCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>

          <Link
            href="/contact"
            onClick={() => onClose?.()}
            className="hidden lg:inline-flex h-10 px-4 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold items-center gap-1.5 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>{locale === "ar" ? "اطلب موقعاً مماثلاً" : "Order Similar Site"}</span>
          </Link>

          <a
            href={demo.previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={locale === "ar" ? "فتح في نافذة جديدة" : "Open in New Tab"}
            className="min-h-10 px-3.5 sm:px-4 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <span className="hidden sm:inline">
              {locale === "ar" ? "فتح في نافذة جديدة" : "Open in New Tab"}
            </span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      {mode === "mobile" && !siteFullscreen && (
        <div
          data-mobile-orientation-controls
          dir={locale === "ar" ? "rtl" : "ltr"}
          className="hidden lg:flex flex-shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#111116] px-5 py-2"
        >
          <p className="text-xs text-zinc-300">{rotationHint}</p>
          <button
            type="button"
            onClick={() =>
              setMobileOrientation((current) =>
                current === "portrait" ? "landscape" : "portrait",
              )
            }
            aria-pressed={isMobileLandscape}
            aria-label={mobileOrientationAction}
            className="min-h-10 shrink-0 px-4 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{mobileOrientationLabel}</span>
          </button>
        </div>
      )}

      {/* Le cadre reste dans l'écran ; le viewport interne garde sa taille de référence. */}
      <div
        ref={viewportStageRef}
        data-mobile-orientation={mode === "mobile" ? mobileOrientation : undefined}
        data-desktop-layout={
          mode === "desktop" && usePhoneLandscapeDesktop
            ? "full-width-scroll"
            : undefined
        }
        dir="ltr"
        data-mode={mode}
        role="region"
        aria-label={locale === "ar" ? "zone de démonstration" : "Demonstration viewport"}
        tabIndex={0}
        className={`flex-1 w-full min-h-0 overflow-auto overscroll-contain flex relative focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-[-2px] ${
          siteFullscreen
            ? "bg-white p-0"
            : mode === "mobile"
              ? "bg-[#0B0B0E] p-0 sm:p-6"
              : "bg-white p-0"
        }`}
      >
        {showRotatePhonePrompt && (
          <div
            data-rotate-phone-prompt
            role="status"
            dir={locale === "ar" ? "rtl" : "ltr"}
            className="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-[#111116]/95 px-3 py-2 text-center text-xs font-bold text-white shadow-lg"
          >
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {locale === "ar"
                ? "دوّر الهاتف إلى الوضع الأفقي لعرض Desktop أكبر"
                : "Turn your phone to landscape for a larger Desktop view"}
            </span>
          </div>
        )}
        {(loadFailed || (loading && !slow)) &&
          !embedBlocked &&
          (loadFailed ? (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0B0B0E] text-white p-6 text-center">
              <div className="text-base font-bold">
                {locale === "ar"
                  ? "تعذر تحميل الموقع المباشر"
                  : "The live website could not be loaded"}
              </div>
              <p className="mt-2 max-w-sm text-sm leading-6 text-zinc-400">
                {locale === "ar"
                  ? "قد يكون الموقع غير متاح مؤقتاً أو يمنع العرض داخل إطار داخلي. افتحه في نافذة جديدة لمشاهدته كاملاً."
                  : "The website may be temporarily unavailable or block display inside a frame. Open it in a new window to view it fully."}
              </p>
              <a
                href={demo.previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-6 text-sm font-black text-[var(--accent-foreground)] hover:opacity-90"
              >
                {locale === "ar" ? "فتح الموقع الحي" : "Open Live Website"}
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          ) : (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0B0B0E] text-white p-6 text-center">
              <div className="h-11 w-11 rounded-full border-3 border-[var(--accent)] border-t-transparent animate-spin mb-3" />
              <div className="text-base font-bold">{title}</div>
              <div className="text-xs text-zinc-400 mt-1 break-all" dir="ltr">
                {demo.previewUrl}
              </div>
            </div>
          ))}

        {loading && !embedBlocked && slow && !siteFullscreen && (
          <div
            dir={locale === "ar" ? "rtl" : "ltr"}
            className="absolute top-3 end-3 z-20 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-white/15 bg-[#111116]/90 px-3 py-2 text-xs text-white shadow-lg backdrop-blur"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" aria-hidden="true" />
            <span className="font-bold">
              {locale === "ar" ? "جارٍ تحميل الموقع…" : "Still loading…"}
            </span>
            <a
              href={demo.previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-black text-white underline underline-offset-2 hover:opacity-80"
            >
              {locale === "ar" ? "فتح في نافذة جديدة" : "Open in new tab"}
            </a>
          </div>
        )}

        <div
          data-viewport-scaler
          className={
            siteFullscreen
              ? "relative h-full w-full flex-none"
              : mode === "desktop"
                ? "relative m-auto flex-none"
                : "contents"
          }
          style={
            siteFullscreen
              ? { width: "100%", height: "100%" }
              : mode === "desktop"
                ? {
                    width: desktopLayout.width * desktopLayout.scale,
                    height: desktopLayout.height * desktopLayout.scale,
                  }
                : undefined
          }
        >
          <div
            data-viewport={mode}
            className={`flex flex-none flex-col overflow-hidden bg-white ${
              siteFullscreen
                ? "h-full w-full"
                : mode === "mobile"
                  ? "m-auto sm:rounded-[38px] sm:border-[10px] sm:border-zinc-800 sm:shadow-[0_25px_80px_rgba(0,0,0,0.85)]"
                  : "absolute left-0 top-0 origin-top-left"
            }`}
            style={
              siteFullscreen
                ? { width: "100%", height: "100%", transform: "none" }
                : mode === "desktop"
                  ? {
                      width: desktopLayout.width,
                      height: desktopLayout.height,
                      transform: `scale(${desktopLayout.scale})`,
                      transformOrigin: "top left",
                    }
                  : undefined
            }
          >
            <div
              aria-hidden="true"
              className={`h-6 w-full flex-shrink-0 items-center justify-center bg-zinc-900 ${
                !siteFullscreen && mode === "mobile" ? "hidden sm:flex" : "hidden"
              }`}
            >
              <div className="h-1.5 w-16 rounded-full bg-zinc-700" />
            </div>
            {embedBlocked ? (
              <div
                className="w-full flex-1 min-h-0 bg-[#0B0B0E] text-white flex flex-col items-center justify-center gap-3 p-6 text-center overflow-y-auto"
                style={
                  siteFullscreen
                    ? { width: "100%", height: "100%", flex: "none" }
                    : mode === "mobile"
                      ? { width: mobileViewport.width, height: mobileViewport.height, flex: "none" }
                      : undefined
                }
              >
                <div className="text-base font-bold">{title}</div>
                <p className="max-w-sm text-sm leading-6 text-zinc-400">
                  {locale === "ar"
                    ? "هذا الموقع يمنع عرضه داخل إطار داخلي. افتحه في نافذة جديدة لمشاهدته كاملاً."
                    : "This website blocks display inside a frame. Open it in a new window to view it fully."}
                </p>
                <a
                  href={demo.previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-6 text-sm font-black text-[var(--accent-foreground)] hover:opacity-90"
                >
                  {locale === "ar" ? "فتح الموقع الحي" : "Open Live Website"}
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
            ) : (
              <iframe
                data-viewport-frame={mode}
                key={`${demo.slug}-${reloadKey}`}
                src={getIframeSrc(demo.previewUrl)}
                title={title}
                className="block w-full min-h-0 border-0 bg-white"
                style={
                  siteFullscreen
                    ? { width: "100%", height: "100%", flex: "1 1 0%" }
                    : mode === "mobile"
                      ? { width: mobileViewport.width, height: mobileViewport.height, flex: "none" }
                      : { height: "100%", flex: "1 1 0%" }
                }
                loading="eager"
                onLoad={() => setLoading(false)}
                onError={() => setFailedFrameKey(frameKey)}
                allow="clipboard-write; fullscreen"
              />
            )}
          </div>
        </div>
      </div>

      {siteFullscreen && (
        <div
          data-site-fullscreen-controls
          className="absolute end-3 top-3 z-50 flex items-center gap-2"
        >
          <a
            href={demo.previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-open-site-new-tab
            title={locale === "ar" ? "فتح في نافذة جديدة" : "Open in New Tab"}
            aria-label={locale === "ar" ? "فتح في نافذة جديدة" : "Open in New Tab"}
            className="grid h-10 w-10 place-items-center rounded-full bg-black/65 text-white shadow-lg backdrop-blur-sm"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
          <button
            type="button"
            data-exit-site-fullscreen
            onClick={exitSiteFullscreen}
            title={siteFullscreenExitLabel}
            aria-label={siteFullscreenExitLabel}
            className="grid h-10 w-10 place-items-center rounded-full bg-black/65 text-white shadow-lg backdrop-blur-sm"
          >
            <Minimize2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Proposition de réservation prioritaire — classification + prix + acompte */}
      {!siteFullscreen && (config.reservation?.enabled || classifiedPlan) && offerVisible && (
        <div
          dir={locale === "ar" ? "rtl" : "ltr"}
          className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] start-3 end-3 sm:end-auto sm:w-[330px] max-h-[46dvh] overflow-y-auto overscroll-contain z-30 rounded-2xl border border-white/15 bg-[#111116]/95 backdrop-blur-md p-4 text-white shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 pt-1 text-[10px] font-black uppercase tracking-wider text-[var(--accent)]">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              {locale === "ar" ? "عرض الموقع الأساسي" : "Base website offer"}
            </span>
            <button
              type="button"
              onClick={() => setOfferVisible(false)}
              className="h-10 w-10 -mt-1.5 -me-1.5 grid shrink-0 place-items-center rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              aria-label={locale === "ar" ? "إخفاء العرض" : "Dismiss offer"}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {classification && (
            <div className="mt-2 rounded-xl bg-white/5 p-3">
              <div className="mb-2 text-[10px] uppercase tracking-wider text-zinc-500">
                {locale === "ar" ? classification.name : classification.nameEn}
              </div>
              <ModelPriceBreakdown
                breakdown={classification}
                compact
                className="text-white"
              />
            </div>
          )}

          {classifiedPlan && (
            frontEndModule ? (
              <DemoOfferChoices
                demo={demo}
                plan={classifiedPlan}
                module={frontEndModule}
                className="mt-3"
              />
            ) : (
              <ModelPurchaseButton
                plan={classifiedPlan}
                demo={demo}
                className="mt-3 min-h-11 w-full rounded-full bg-[var(--accent)] px-3 text-[var(--accent-foreground)] text-xs font-black inline-flex items-center justify-center gap-1.5 hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              />
            )
          )}
          {config.reservation?.enabled && (
            <>
              <ReservationButton
                demo={demo}
                className="mt-2 min-h-11 w-full rounded-full border border-white/20 bg-white/10 px-3 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 hover:bg-white/15 transition-colors cursor-pointer"
              />
              <p className="mt-2 text-[10px] text-zinc-500 leading-relaxed">
                {locale === "ar"
                  ? `العربون ${formatUsd(depositUsd)} $ (= ${formatUsd(depositUsd)} USDT) يُخصم من سعر الموقع الأساسي.`
                  : `$${formatUsd(depositUsd)} deposit (= ${formatUsd(depositUsd)} USDT) is deducted from the base website price.`}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );

  const relatedDemos = allDemos
    .filter((d) => d.slug !== demo.slug)
    .sort((a, b) => {
      const aScore =
        (a.sector === demo.sector ? 2 : 0) + (a.planId === demo.planId ? 1 : 0);
      const bScore =
        (b.sector === demo.sector ? 2 : 0) + (b.planId === demo.planId ? 1 : 0);
      return bScore - aScore;
    })
    .slice(0, 4);

  return (
    <>
      {!mounted && standalone && classifiedPlan && frontEndModule && (
        <div className="mx-auto max-w-2xl p-6">
          <h2 className="mb-4 text-2xl font-black">{title}</h2>
          <DemoOfferChoices
            demo={demo}
            plan={classifiedPlan}
            module={frontEndModule}
          />
        </div>
      )}
      {standalone && (
        <article className="sr-only" aria-label={title}>
          <h1>{title}</h1>
          <p>{demo.description}</p>
          <p lang="en" dir="ltr">
            {demo.titleEn} — {demo.descriptionEn}
          </p>

          <section>
            <h2>القطاع والباقة — Sector &amp; Package</h2>
            <p>
              {demo.sectorAr} ({demo.sectorEn})
              {classification
                ? ` — العرض الأساسي: ${classification.name} (${classification.nameEn}) · نموذج الموقع: ${classification.priceUsd != null ? `$${formatUsd(classification.priceUsd)} USD (= USDT)` : "حسب الطلب"} · التخصيص${classification.customizationPercent != null ? ` (${classification.customizationPercent}٪)` : ""}: ${classification.customizationUsd != null ? `$${formatUsd(classification.customizationUsd)} USD` : "عرض سعر مكتوب قبل الدفع"} · الإجمالي: ${classification.totalPriceUsd != null ? `$${formatUsd(classification.totalPriceUsd)} USD (= USDT)` : "يُحدد ويُعتمد قبل الدفع النهائي"}`
                : ""}
            </p>
          </section>

          {(demo.features.length > 0 || demo.featuresEn.length > 0) && (
            <section>
              <h2>المميزات الرئيسية — Key Features</h2>
              <ul>
                {demo.features.map((feat, idx) => (
                  <li key={feat}>
                    {feat}
                    {demo.featuresEn[idx] ? ` — ${demo.featuresEn[idx]}` : ""}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {isRealUrl(demo.previewUrl) && (
            <p>
              <a href={demo.previewUrl} target="_blank" rel="noopener noreferrer">
                معاينة الموقع الحي — Live Preview: {demo.titleEn}
              </a>
            </p>
          )}

          <nav aria-label="مشاريع مشابهة وروابط داخلية — Related portfolio projects">
            <h2>معارض أعمال أخرى — Related Showcases</h2>
            <ul>
              {relatedDemos.map((item) => (
                <li key={item.slug}>
                  <Link href={`/demos/${item.slug}`}>
                    {item.title} — {item.titleEn} ({item.sectorAr})
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/demos">كل المعارض الحية — All Live Demos</Link>
              </li>
              <li>
                <Link href="/pricing">الباقات والأسعار — Pricing Plans</Link>
              </li>
              <li>
                <Link href="/contact">تواصل معنا — Contact Nokhba</Link>
              </li>
            </ul>
          </nav>
        </article>
      )}
      {mounted && createPortal(content, document.body)}
    </>
  );
}
