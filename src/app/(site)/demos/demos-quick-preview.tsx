"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Heart,
  Monitor,
  Smartphone,
  Tablet,
  X,
} from "lucide-react";
import Image from "next/image";
import { LocalizedLink as Link } from "@/components/localized-link";
import { Price } from "@/components/price";
import { imageOptimizationProps } from "@/lib/image-source";
import { getDemoPreview } from "@/lib/preview-manifest";
import { getDesktopViewportLayout, getMobileViewport } from "@/lib/demo-viewport";
import {
  getIframeSrc,
  isEmbedBlockedDemo,
  isRealUrl,
} from "@/components/live-site-frames";
import { useSiteConfig } from "@/components/site-provider";
import { useI18n } from "@/lib/i18n";
import { resolveDemoClassification } from "@/lib/classification";
import { whatsappLink } from "@/lib/utils";
import type { Demo } from "@/lib/site-types";
import { useDemosCopy } from "./demos-copy";
import { DemosBrowser } from "./demos-browser";

const DEVICES = ["desktop", "tablet", "mobile"] as const;
type Device = (typeof DEVICES)[number];
const TABLET_VIEWPORT = { width: 820, height: 1180 };
const SLOW_MS = 5000;

/**
 * Aperçu rapide du prototype, reconstruit sur les briques du site :
 * mêmes calculs de viewport que la visionneuse des fiches
 * (`getDesktopViewportLayout` / `getMobileViewport`, plus le format
 * tablette), mêmes garde-fous d'embarquement (`isEmbedBlockedDemo`),
 * et navigation précédent/suivant dans la sélection filtrée courante.
 */
export function DemosQuickPreview({
  demo,
  neighbours,
  isFavorite,
  onToggleFavorite,
  onChange,
  onClose,
}: {
  demo: Demo;
  neighbours: Demo[];
  isFavorite: boolean;
  onToggleFavorite: (slug: string) => void;
  onChange: (demo: Demo) => void;
  onClose: () => void;
}) {
  const t = useDemosCopy();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const config = useSiteConfig();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);

  const [device, setDevice] = useState<Device>(() =>
    typeof window !== "undefined" && window.innerWidth < 700 ? "mobile" : "desktop",
  );
  const [loadedSlug, setLoadedSlug] = useState("");
  const [slowSlug, setSlowSlug] = useState("");
  const [box, setBox] = useState({ w: 0, h: 0 });

  const list = neighbours.some((d) => d.slug === demo.slug) ? neighbours : [demo];
  const at = Math.max(0, list.findIndex((d) => d.slug === demo.slug));
  const go = (step: number) =>
    onChange(list[(at + step + list.length) % list.length]);

  const title = ar ? demo.title : demo.titleEn;
  const sector = ar ? demo.sectorAr : demo.sectorEn;
  const description = ar ? demo.description : demo.descriptionEn;
  const live = isRealUrl(demo.previewUrl);
  const embedBlocked = isEmbedBlockedDemo(demo);
  const classification = resolveDemoClassification(demo, config.pricing.plans);
  const preview = getDemoPreview(demo, "desktop");
  const detailUrl = `${config.url.replace(/\/+$/, "")}/demos/${demo.slug}`;
  const wantUrl = whatsappLink(
    config.whatsapp,
    t.msgOne(`${title} (${live ? demo.previewUrl : detailUrl})`),
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    restoreFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog && !dialog.open) dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.setAttribute("data-dialog", "open");
    return () => {
      document.body.style.overflow = previousOverflow;
      document.documentElement.removeAttribute("data-dialog");
      if (dialog?.open) dialog.close();
      restoreFocus.current?.focus?.();
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () =>
      setBox({ w: stage.clientWidth, h: stage.clientHeight });
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // Un site client lourd peut mettre plus de 5s à émettre `load` tout en
  // étant déjà visible : passé ce délai, on révèle l'iframe (même règle
  // que la visionneuse des fiches) avec un simple indicateur discret.
  useEffect(() => {
    if (loadedSlug === demo.slug) return;
    const timer = window.setTimeout(() => setSlowSlug(demo.slug), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [demo.slug, loadedSlug]);

  const stageW = box.w || 1280;
  const stageH = box.h || 800;
  const desktopLayout = getDesktopViewportLayout(stageW, stageH);
  const tabletViewport = TABLET_VIEWPORT;
  const mobileViewport = getMobileViewport("portrait");
  const fitScale = (vw: number, vh: number) =>
    Math.min(1, stageW / vw, stageH / vh) || 1;
  const frame =
    device === "desktop"
      ? {
          w: desktopLayout.width * desktopLayout.scale,
          h: desktopLayout.height * desktopLayout.scale,
          innerW: desktopLayout.width,
          innerH: desktopLayout.height,
          scale: desktopLayout.scale,
        }
      : device === "tablet"
        ? (() => {
            const s = fitScale(tabletViewport.width, tabletViewport.height);
            return { w: tabletViewport.width * s, h: tabletViewport.height * s, innerW: tabletViewport.width, innerH: tabletViewport.height, scale: s };
          })()
        : (() => {
            const s = fitScale(mobileViewport.width, mobileViewport.height);
            return { w: mobileViewport.width * s, h: mobileViewport.height * s, innerW: mobileViewport.width, innerH: mobileViewport.height, scale: s };
          })();

  const deviceIcons: Record<Device, typeof Monitor> = {
    desktop: Monitor,
    tablet: Tablet,
    mobile: Smartphone,
  };

  return (
    <dialog
      ref={dialogRef}
      className="dmx-preview"
      data-tone="deep"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") go(ar ? -1 : 1);
        if (event.key === "ArrowLeft") go(ar ? 1 : -1);
      }}
    >
      <div className="dmx-preview-top">
        <button
          type="button"
          className="svx-icon-button"
          onClick={onClose}
          aria-label={t.close}
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-bold">{title}</p>
          <p className="svx-label truncate opacity-60">
            {sector} · <span className="svx-num">{at + 1} / {list.length}</span>
            {classification?.totalPriceUsd != null && (
              <>
                {" · "}
                <bdi dir="ltr">
                  <Price usd={classification.totalPriceUsd} compact />
                </bdi>
              </>
            )}
          </p>
        </div>
        <div
          className="hidden rounded-full border border-white/20 p-1 md:flex"
          role="group"
          aria-label={t.deviceMode}
        >
          {DEVICES.map((key) => {
            const Icon = deviceIcons[key];
            return (
              <button
                key={key}
                type="button"
                className="dmx-seg"
                aria-pressed={device === key}
                onClick={() => setDevice(key)}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="hidden lg:inline">{t[key]}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className={`svx-icon-button ${isFavorite ? "text-[var(--svx-signal)]" : ""}`}
          onClick={() => onToggleFavorite(demo.slug)}
          aria-pressed={isFavorite}
          aria-label={isFavorite ? t.unsave : t.save}
          title={isFavorite ? t.unsave : t.save}
        >
          <Heart className="h-5 w-5" fill={isFavorite ? "currentColor" : "none"} aria-hidden="true" />
        </button>
        {live && (
          <a
            className="svx-icon-button"
            href={demo.previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.visit}
            title={t.visit}
          >
            <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden="true" />
          </a>
        )}
      </div>

      <div ref={stageRef} className="dmx-preview-stage" dir="ltr">
        {live && !embedBlocked ? (
          <div
            className="dmx-preview-frame"
            data-device={device}
            style={{ width: frame.w, height: frame.h }}
          >
            {loadedSlug !== demo.slug && slowSlug !== demo.slug && (
              <div className="dmx-preview-loading" aria-hidden="true">
                <Image
                  src={preview.src}
                  alt=""
                  width={828}
                  height={518}
                  {...imageOptimizationProps(preview.src)}
                />
                <span>
                  <i />
                  {t.loading}
                </span>
              </div>
            )}
            <iframe
              key={demo.slug}
              title={title}
              src={getIframeSrc(demo.previewUrl)}
              onLoad={() => setLoadedSlug(demo.slug)}
              allow="clipboard-write; fullscreen"
              style={{
                width: frame.innerW,
                height: frame.innerH,
                transform: `scale(${frame.scale})`,
                position: "absolute",
                insetInlineStart: 0,
                top: 0,
              } as CSSProperties}
            />
          </div>
        ) : (
          <div
            className="grid h-full w-full content-center justify-items-center gap-5 overflow-auto p-6"
            dir={ar ? "rtl" : "ltr"}
          >
            <div className="w-full max-w-[640px]">
              <DemosBrowser demo={demo} eager>
                <span className="dmx-card-veil" style={{ opacity: 1, pointerEvents: "none" }} aria-hidden="true" />
              </DemosBrowser>
            </div>
            <p className="max-w-[52ch] text-center opacity-80">{t.noEmbed}</p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link href={`/demos/${demo.slug}`} className="dmx-mini dmx-mini--solid">
                {t.details}
              </Link>
              {live && (
                <a
                  className="dmx-mini"
                  href={demo.previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t.visit}
                  <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="dmx-preview-bottom">
        <button type="button" className="dmx-mini" onClick={() => go(-1)}>
          <ArrowLeft className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
          <span className="hidden sm:inline">{t.prev}</span>
        </button>
        <button type="button" className="dmx-mini" onClick={() => go(1)}>
          <span className="hidden sm:inline">{t.next}</span>
          <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
        </button>
        <p className="hidden min-w-0 flex-1 truncate text-sm opacity-70 lg:block">
          {description}
        </p>
        <span className="ms-auto flex flex-wrap gap-2">
          <Link href={`/demos/${demo.slug}`} className="dmx-mini">
            {t.details}
          </Link>
          <a
            className="dmx-mini dmx-mini--solid"
            href={wantUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t.want}
          </a>
        </span>
      </div>
    </dialog>
  );
}
