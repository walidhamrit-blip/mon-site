import type { ReactNode } from "react";
import type { Locale } from "@/lib/locale";
import { LocalizedLink as Link } from "@/components/localized-link";
import { ArrowUpRight, Gamepad2 } from "lucide-react";
import { HomeLegacyAnchors } from "../home-legacy-anchors";
import { Hero } from "./hero";
import { HomeGateway } from "./home-gateway";
import { SelectedWork } from "./selected-work";
import { Reveal } from "./home-motion";
import { WhyUs } from "./why-us";
import { Testimonials } from "./testimonials";
import { Process } from "./process";
import { homeFaqs, storeCategories } from "@/lib/site-hierarchy";
import { marketLabels, resolveMarket, type MarketConfig } from "@/lib/market";
import type { Demo, SiteVisuals } from "@/lib/site-types";

/**
 * Page d'accueil orientée services (refonte 2026-12-21, inspirée de Panda
 * Design) : hero premium → deux catégories non chevauchantes → bandeau
 * visuel cinématique → travaux sélectionnés → pourquoi nous → témoignages
 * → processus → FAQ → appel à l'action → « Nos produits numériques » en
 * tout dernier, comme un simple lien.
 *
 * La boutique n'est plus une catégorie de l'accueil : aucun produit, aucun
 * prix, aucune vitrine au milieu de la page. Les pages /codes sont
 * inchangées. Les sections serveur délèguent leurs apparitions au scroll
 * à la feuille cliente `Reveal` sans perdre leur HTML initial.
 */
export function HomeSections({
  trustBadge,
  homeIntro,
  locale,
  market,
  visuals,
  demos,
  services,
}: {
  homeIntro?: ReactNode;
  locale: Locale;
  market?: MarketConfig | null;
  visuals: SiteVisuals;
  demos: readonly Demo[];
  services: readonly { id: string; titleAr: string; titleEn: string }[];
  /** Badge Trustpilot rendu côté serveur (absent tant qu'il n'y a pas d'avis). */
  trustBadge?: ReactNode;
}) {
  const ar = locale === "ar";
  const place = marketLabels(resolveMarket(market), locale);
  return (
    <>
      <HomeLegacyAnchors />
      <div className="home-stage">
        <span className="home-stage-orb is-start" aria-hidden="true" />
        <span className="home-stage-orb is-end" aria-hidden="true" />
        {homeIntro}
        <HomeGateway locale={locale} visuals={visuals} services={services} />
      </div>
      <Hero locale={locale} visuals={visuals} demos={demos} />
      <SelectedWork locale={locale} demos={demos} />
      <WhyUs />
      <Testimonials />
      <Process />
      <section className="section">
        <div className="site-container px-4 sm:px-6 lg:px-8">
          <Reveal className="mx-auto max-w-3xl">
            <p className="section-eyebrow">{ar ? "أسئلة قبل أن تبدأ" : "Before you start"}</p>
            <h2 className="section-title">{ar ? "أسئلة شائعة" : "Frequently asked questions"}</h2>
            <div className="mt-8 space-y-3">
              {homeFaqs.map((faq) => (
                <details key={faq.qEn} className="home-faq-item">
                  <summary className="cursor-pointer font-bold">{ar ? faq.qAr : faq.qEn}</summary>
                  <p className="mt-3 text-sm leading-7 text-[var(--muted-foreground)]">{ar ? faq.aAr : faq.aEn}</p>
                </details>
              ))}
            </div>
          </Reveal>
        </div>
      </section>
      <section aria-labelledby="home-cta-title" className="section section-muted">
        <div className="site-container px-4 sm:px-6 lg:px-8">
          <Reveal>
            <div className="home-final-cta-panel">
              <p className="section-eyebrow is-centered justify-center">{ar ? "استوديو نخبة" : "Nokhba Studio"}</p>
              <h2 id="home-cta-title" className="section-title">{ar ? "لنبنِ موقعك أو تطبيقك القادم." : "Let's build your next website or app."}</h2>
              <p className="section-lead mx-auto">{ar ? `خدمات إنشاء المواقع في ${place.place} وعن بُعد. اطلب عرض سعر مجانياً، نراجع النطاق والتكلفة معك قبل البدء.` : `Website creation in ${place.place} and remotely. Request a free quote — we review the scope and cost with you before starting.`}</p>
              {trustBadge ? <div className="mt-5 flex justify-center">{trustBadge}</div> : null}
              <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
                <Link href="/creation-sites#lead-form" className="home-button home-button-primary group">
                  {ar ? "اطلب عرض سعر لمشروعك" : "Request a project quote"}
                  <span className="home-button-arrow" aria-hidden="true">
                    <ArrowUpRight className="h-4 w-4 rtl:rotate-[-90deg]" />
                  </span>
                </Link>
                <Link href="/contact" className="home-button home-button-secondary">
                  {ar ? "تحدث معنا" : "Talk to us"}
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
      {/* Boutique : en tout dernier, comme un simple lien « Nos produits
          numériques ». Aucune vitrine, aucun produit, aucun prix ici. */}
      <section aria-labelledby="digital-products-title" className="home-digital-strip border-t border-[var(--border)]">
        <div className="site-container px-4 py-10 sm:px-6 lg:px-8">
          <Reveal>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="digital-products-title" className="inline-flex items-center gap-2 text-lg font-black">
                  <Gamepad2 className="h-5 w-5 text-[var(--muted-foreground)]" aria-hidden="true" />
                  {ar ? "منتجاتنا الرقمية" : "Nos produits numériques"}
                </h2>
                <p className="mt-1.5 max-w-2xl text-sm leading-7 text-[var(--muted-foreground)]">
                  {ar ? "خدمة مستقلة: بطاقات هدايا ومفاتيح ألعاب وبرامج وشحن ألعاب، بتسليم إلكتروني. راجع المنصة والمنطقة في صفحة كل منتج قبل الطلب." : "A separate service: gift cards, game and software keys and game top-ups, delivered electronically. Check the platform and region on each product page before ordering."}
                </p>
              </div>
              <Link href="/codes" className="home-button home-button-secondary group shrink-0">
                {ar ? "تصفح المنتجات الرقمية" : "Browse digital products"}
                <span className="home-button-arrow" aria-hidden="true">
                  <ArrowUpRight className="h-4 w-4 rtl:rotate-[-90deg]" />
                </span>
              </Link>
            </div>
            <nav aria-label={ar ? "فئات المنتجات الرقمية" : "Digital product categories"} className="mt-5 flex flex-wrap gap-2">
              {storeCategories.filter((category) => category.kind !== "all").map((category) => (
                <Link key={category.kind} href={`/codes/category/${category.kind}`} className="home-digital-chip">
                  {ar ? category.ar : category.en}
                </Link>
              ))}
            </nav>
          </Reveal>
        </div>
      </section>
    </>
  );
}
