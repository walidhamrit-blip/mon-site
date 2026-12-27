"use client";

import { useState } from "react";
import Image from "next/image";
import { imageOptimizationProps } from "@/lib/image-source";
import { LocalizedLink as Link } from "@/components/localized-link";
import type { Demo } from "@/lib/site-types";
import { useI18n } from "@/lib/i18n";
import { useSiteConfig } from "@/components/site-provider";
import { isRealUrl, isEmbedBlockedDemo, FullscreenLiveViewer } from "@/components/live-site-frames";
import { ReservationButton } from "@/components/reservation-dialog";
import { demoImageAlt, resolveDemoClassification } from "@/lib/classification";
import { formatUsd } from "@/lib/installments";
import { ModelPriceBreakdown } from "@/components/model-price-breakdown";
import { ModelPurchaseButton } from "@/components/model-purchase-button";
import { DemoOfferChoices } from "@/components/demo-offer-choices";
import { getFrontEndModuleOffer } from "@/lib/website-offer";
import {
  ArrowUpRight,
  Check,
  Smartphone,
  Monitor,
  Sparkles,
} from "lucide-react";

export function DemoViewer({ demo, allDemos }: { demo: Demo; allDemos: Demo[] }) {
  const { locale } = useI18n();
  const config = useSiteConfig();
  const hasLiveUrl = isRealUrl(demo.previewUrl) && !isEmbedBlockedDemo(demo);
  const [mode, setMode] = useState<"desktop" | "mobile">("desktop");

  // Si la démo possède une vraie URL (ex: https://al-manhaj-company.pages.dev/),
  // on l'ouvre directement en plein écran intégral avec le choix des 2 vues (Desktop / Mobile),
  // sans aucun arrière-plan de l'ancien site.
  if (hasLiveUrl) {
    return (
      <FullscreenLiveViewer
        demo={demo}
        allDemos={allDemos}
        initialMode="desktop"
        backHref="/demos"
        standalone
      />
    );
  }

  const title = locale === "ar" ? demo.title : demo.titleEn;
  const sectorLabel = locale === "ar" ? demo.sectorAr : demo.sectorEn;
  const description = locale === "ar" ? demo.description : demo.descriptionEn;
  const features = locale === "ar" ? demo.features : demo.featuresEn;
  const classification = resolveDemoClassification(demo, config.pricing.plans);
  const classifiedPlan = classification
    ? config.pricing.plans.find((plan) => plan.id === classification.planId)
    : null;
  const frontEndModule = getFrontEndModuleOffer(demo.slug);
  const depositUsd = config.reservation?.depositUsd ?? 1;
  const whatsappNumber = (config.whatsapp || "218912345678").replace(/\D/g, "");
  const otherDemos = allDemos
    .filter((d) => d.slug !== demo.slug)
    .sort((a, b) => {
      const aScore =
        (a.sector === demo.sector ? 2 : 0) + (a.planId === demo.planId ? 1 : 0);
      const bScore =
        (b.sector === demo.sector ? 2 : 0) + (b.planId === demo.planId ? 1 : 0);
      return bScore - aScore;
    })
    .slice(0, 3);

  return (
    <div className="pt-6">
      <section className="py-8">
        <div className="site-container px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Link
              href="/demos"
              className="inline-flex items-center gap-1.5 text-sm font-medium opacity-70 hover:opacity-100"
            >
              {locale === "ar" ? "← الرجوع لكل المعارض" : "← Back to all demos"}
            </Link>

            <div className="flex items-center gap-1 p-1 rounded-full bg-[var(--secondary)] border border-[var(--border)]">
              <button
                type="button"
                onClick={() => setMode("desktop")}
                className={`min-h-10 px-4 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  mode === "desktop"
                    ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                    : "hover:bg-[var(--card)]"
                }`}
              >
                <Monitor className="h-3.5 w-3.5" /> {locale === "ar" ? "حاسوب" : "Desktop"}
              </button>
              <button
                type="button"
                onClick={() => setMode("mobile")}
                className={`min-h-10 px-4 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  mode === "mobile"
                    ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                    : "hover:bg-[var(--card)]"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> {locale === "ar" ? "هاتف" : "Mobile"}
              </button>
            </div>
          </div>

          <div className="mt-5 grid lg:grid-cols-[1.2fr_0.8fr] gap-8 items-start">
            <div className="rounded-[24px] overflow-hidden bg-zinc-950 p-3 shadow-2xl">
              <div
                className={`mx-auto rounded-[16px] overflow-hidden bg-white relative transition-[width,max-width,aspect-ratio] duration-300 ${
                  mode === "mobile" ? "max-w-[340px] aspect-[9/16]" : "w-full aspect-[16/11]"
                }`}
              >
                <Image
                  src={demo.image}
                  {...imageOptimizationProps(demo.image)}
                  alt={demoImageAlt(demo, locale)}
                  width={1200}
                  height={825}
                  sizes="(max-width: 1024px) 100vw, 60vw"
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent" />
                <div className="absolute bottom-0 p-4 text-white sm:p-6">
                  <span className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] text-xs font-bold">
                    {sectorLabel}
                  </span>
                  <h1 className="mt-2 text-2xl sm:text-3xl font-black">{title}</h1>
                  <p className="opacity-85 text-sm mt-1">{description}</p>
                </div>
              </div>
              <div className="flex items-center justify-center gap-2 mt-3 text-white/70 text-xs">
                <Monitor className="h-4 w-4" />
                {locale === "ar"
                  ? "متجاوب 100% — موبايل وحاسوب"
                  : "100% Responsive — Mobile & Desktop"}
                <Smartphone className="h-4 w-4" aria-hidden="true" />
              </div>
            </div>

            <div className="space-y-6">
              <div className="card-surface p-6">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] text-xs font-bold">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {locale === "ar" ? "معرض حي — قابل للتخصيص" : "Live Demo — Customizable"}
                </div>
                <h2 className="mt-3 text-2xl font-black">
                  {title} — {sectorLabel}
                </h2>
                <p className="mt-2 opacity-70 leading-7 text-sm">{description}</p>

                <ul className="mt-4 space-y-2">
                  {features.map((f) => (
                    <li key={f} className="flex gap-2 text-sm">
                      <span className="h-5 w-5 rounded-full bg-green-500 text-white grid place-items-center flex-shrink-0">
                        <Check className="h-3 w-3" aria-hidden="true" />
                      </span>
                      {f}
                    </li>
                  ))}
                </ul>

                {isRealUrl(demo.previewUrl) && (
                  <a
                    href={demo.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-5 h-12 w-full rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] flex items-center justify-center gap-2 font-black text-sm hover:opacity-90"
                  >
                    {locale === "ar" ? "فتح الموقع الحي الكامل" : "Open the Live Website"}
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                )}

                {classification && (
                  <div className="mt-5 rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent)]/5 p-4">
                    <div className="mb-3">
                      <div className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                        {locale === "ar"
                          ? "العرض الأساسي"
                          : "Base offer"}
                      </div>
                      <div className="font-black">
                        {locale === "ar" ? classification.name : classification.nameEn}
                      </div>
                    </div>
                    <ModelPriceBreakdown
                      breakdown={classification}
                    />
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
                          className="mt-3 h-10 w-full rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-black inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-colors cursor-pointer"
                        />
                      )
                    )}
                    <ReservationButton
                      demo={demo}
                      className="mt-2 h-10 w-full rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] text-xs font-black inline-flex items-center justify-center gap-1.5 hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
                    />
                    <p className="mt-2 text-[10px] opacity-70 leading-relaxed">
                      {locale === "ar"
                        ? `عربون ${formatUsd(depositUsd)} $ يُخصم من سعر الموقع الأساسي.`
                        : `$${formatUsd(depositUsd)} deposit is deducted from the base website price.`}
                    </p>
                  </div>
                )}

                <div className="mt-6 grid grid-cols-2 gap-3">
                  <Link
                    href="/contact"
                    className="h-11 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] grid place-items-center font-bold text-sm hover:opacity-90"
                  >
                    {locale === "ar" ? "اطلب مثل هذا" : "Request Similar"}
                  </Link>
                  <a
                    href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
                      locale === "ar" ? `أريد معرض ${demo.title}` : `I want a site like ${demo.titleEn}`,
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-11 rounded-full bg-[#0B6B3A] text-white grid place-items-center font-bold text-sm"
                  >
                    {locale === "ar" ? "واتساب" : "WhatsApp"}
                  </a>
                </div>
              </div>

              {otherDemos.length > 0 && (
                <div className="rounded-[24px] bg-[var(--card)] border border-[var(--border)] p-5">
                  <div className="text-xs font-bold uppercase tracking-wider opacity-60 mb-3">
                    {locale === "ar" ? "معارض أخرى" : "Other Showcases"}
                  </div>
                  <div className="space-y-2.5">
                    {otherDemos.map((item) => (
                      <Link
                        key={item.slug}
                        href={`/demos/${item.slug}`}
                        className="flex items-center gap-3 p-2 rounded-xl hover:bg-[var(--secondary)] transition-colors"
                      >
                        <Image
                          loading="lazy"
                          decoding="async"
                          src={item.image}
                          {...imageOptimizationProps(item.image)}
                          alt={demoImageAlt(item, locale)}
                          width={64}
                          height={48}
                          className="h-12 w-16 rounded-lg object-cover flex-shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold truncate">
                            {locale === "ar" ? item.title : item.titleEn}
                          </div>
                          <div className="text-xs opacity-60 truncate">
                            {locale === "ar" ? item.sectorAr : item.sectorEn}
                          </div>
                        </div>
                        <ArrowUpRight className="h-4 w-4 opacity-50 flex-shrink-0" aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
