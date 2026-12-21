import Image from "next/image";
import type { Locale } from "@/lib/locale";
import type { Demo, SiteVisuals } from "@/lib/site-types";
import { imageOptimizationProps } from "@/lib/image-source";
import { LocalizedLink as Link } from "@/components/localized-link";
import { ArrowUpRight, CheckCircle2, Code2, Sparkles } from "lucide-react";
import { Counter } from "./home-motion";
import { getDemoPreview } from "@/lib/preview-manifest";

/**
 * Hero d'accueil, sur le modèle Panda Design (« Hey there… Get Started »,
 * statistiques animées, collage visuel flottant) : une seule promesse — la
 * création —, deux parcours nets et une preuve sociale chiffrée et réelle
 * (exemples publiés, services publiés, prix de base de l'offre). La
 * boutique n'y figure pas : elle n'apparaît qu'en tout dernier de la page,
 * comme un simple lien « Nos produits numériques ».
 *
 * Rendu côté serveur (le H1 et les chiffres finaux sont dans le HTML
 * initial) ; seuls le comptage et les révélations sont délégués à des
 * feuilles clientes (`home-motion.tsx`).
 */
export function HomeIntro({
  locale,
  visuals,
  featuredDemo,
  examplesCount,
  servicesCount,
  startingPriceUsd,
  siteDomain,
}: {
  locale: Locale;
  visuals: SiteVisuals;
  featuredDemo?: Demo | null;
  examplesCount: number;
  servicesCount: number;
  startingPriceUsd: number;
  /** Domaine configuré (barre d'adresse décorative du collage). */
  siteDomain: string;
}) {
  const ar = locale === "ar";
  const stats = [
    {
      value: examplesCount,
      suffix: "+",
      label: ar ? "نماذج مواقع حقيقية" : "Real website examples",
    },
    {
      value: servicesCount,
      suffix: "",
      label: ar ? "خدمات إنشاء بسعر معلن" : "Creation services, published prices",
    },
    {
      value: startingPriceUsd,
      prefix: "$",
      suffix: "",
      label: ar ? "سعر البداية لموقعك" : "Website starting price",
    },
  ] as const;
  const points = [
    ar ? "عرض سعر مجاني" : "Free quote",
    ar ? "أسعار معلنة" : "Published prices",
    ar ? "متابعة بعد التسليم" : "Support after delivery",
  ];
  return (
    <section className="home-intro site-container px-4 pb-10 pt-10 sm:px-6 lg:px-8 lg:pb-14 lg:pt-16">
      <div className="home-hero-grid">
        <div className="home-hero-copy">
          <p className="home-hero-badge">
            <span className="home-pulse-dot" aria-hidden="true" />
            {ar ? "نخبة — استوديو إنشاء المواقع والتطبيقات" : "Nukhba Studio — Websites & apps creation"}
          </p>
          <h1 className="home-hero-title">
            {ar ? (
              <>
                نصمم ونبني <span className="home-title-accent">مواقع وتطبيقات</span> تُعرّف بنشاطك وتبيع لك.
              </>
            ) : (
              <>
                We design &amp; build <span className="home-title-accent">websites and apps</span> that present your business — and sell for you.
              </>
            )}
          </h1>
          <p className="home-hero-lead">
            {ar
              ? "مساران واضحان: مشروع كامل لموقع أو تطبيق، أو خدمة إنشاء واحدة بنطاق ثابت وسعر معلن. اختر مسارك، راجع الأمثلة والأسعار، واطلب عرض سعر مجانياً."
              : "Two clear paths: a complete website or app project, or a single creation service with a fixed scope and published price. Choose your path, review examples and prices, and request a free quote."}
          </p>
          <div className="home-hero-actions">
            <Link href="/creation-sites" className="home-button home-button-primary group">
              <Code2 className="h-4 w-4" aria-hidden="true" />
              {ar ? "ابدأ مشروع موقع أو تطبيق" : "Start a website or app project"}
              <span className="home-button-arrow" aria-hidden="true">
                <ArrowUpRight className="h-4 w-4 rtl:rotate-[-90deg]" />
              </span>
            </Link>
            <Link href="/services" className="home-button home-button-secondary group">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {ar ? "خدمات الإنشاء حسب الطلب" : "À la carte creation services"}
            </Link>
          </div>
          <dl className="home-hero-stats" aria-label={ar ? "نخبة بالأرقام" : "Nukhba in numbers"}>
            {stats.map((stat) => (
              <div key={stat.label} className="home-hero-stat">
                <dt className="home-hero-stat-label">{stat.label}</dt>
                <dd className="home-hero-stat-value">
                  {"prefix" in stat && stat.prefix ? <span aria-hidden="true">$</span> : null}
                  <Counter value={stat.value} locale={locale} />
                  {stat.suffix}
                </dd>
              </div>
            ))}
          </dl>
          <ul className="home-hero-points">
            {points.map((item) => (
              <li key={item}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="home-hero-visual">
          <span className="home-hero-ring" aria-hidden="true" />
          <span className="home-hero-orb" aria-hidden="true" />
          <div className="home-hero-main-card group">
            <div className="home-hero-browser" aria-hidden="true">
              <span className="home-hero-dots">
                <span /><span /><span />
              </span>
              <span className="home-hero-url" translate="no">{siteDomain}</span>
              <span className="home-hero-live">
                <span className="home-pulse-dot is-small" />
                {ar ? "معاينة حقيقية" : "Real preview"}
              </span>
            </div>
            <div className="home-hero-media">
              <Image
                src={visuals.gatewayWebsites.src}
                alt={ar ? visuals.gatewayWebsites.altAr || "إنشاء المواقع والمتاجر" : visuals.gatewayWebsites.altEn || "Websites & online stores"}
                fill
                sizes="(max-width: 1023px) 92vw, 42vw"
                fetchPriority="high"
                className="home-hero-media-img"
                {...imageOptimizationProps(visuals.gatewayWebsites.src)}
              />
              <div className="home-hero-caption">
                <span>{ar ? "استوديو نخبة" : "Nukhba Studio"}</span>
                <strong>{ar ? "مواقع ومتاجر إلكترونية لنشاطك" : "Websites & online stores for your business"}</strong>
              </div>
            </div>
          </div>

          {featuredDemo ? (
            <Link href={`/demos/${featuredDemo.slug}`} className="home-hero-float group">
              <span className="home-hero-float-media">
                <Image
                  src={getDemoPreview(featuredDemo, "mobile").src}
                  alt=""
                  width={160}
                  height={112}
                  loading="lazy"
                  sizes="160px"
                  {...imageOptimizationProps(getDemoPreview(featuredDemo, "mobile").src)}
                />
              </span>
              <span className="home-hero-float-text">
                <small>{ar ? featuredDemo.sectorAr : featuredDemo.sectorEn}</small>
                <strong>{ar ? featuredDemo.title : featuredDemo.titleEn}</strong>
              </span>
              <span className="home-hero-float-arrow" aria-hidden="true">
                <ArrowUpRight className="h-4 w-4 rtl:rotate-[-90deg]" />
              </span>
            </Link>
          ) : null}

          <Link href="/pricing" className="home-hero-price group">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>
              <small>{ar ? "المواقع تبدأ من" : "Websites from"}</small>
              <strong>${startingPriceUsd}</strong>
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
}
