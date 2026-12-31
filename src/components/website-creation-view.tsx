"use client";

import { ArrowUpRight, Check } from "lucide-react";
import { LocalizedLink as Link } from "@/components/localized-link";
import { EditorialVisual } from "./editorial-visual";
import { CreationSitePreview } from "./creation-site-preview";
import { useI18n } from "@/lib/i18n";
import { useSiteConfig, useSiteContent } from "./site-provider";
import { marketLabels, resolveMarket } from "@/lib/market";
import { Pricing } from "./sections/pricing";
import { DemosGallery } from "./sections/demos-gallery";
import { Process } from "./sections/process";
import { CTAForm } from "./sections/cta-form";
import { FAQ } from "./sections/faq";
import { CreationAnchorNav } from "./creation-anchor-nav";
import { WebsiteChoiceGuide } from "./website-choice-guide";
import { collectAllDemos } from "@/lib/site-types";
import { sortDemosByRecency } from "@/lib/demo-order";

export function WebsiteCreationView() {
  const { locale } = useI18n();
  const siteContent = useSiteContent();
  const { hero } = siteContent;
  const config = useSiteConfig();
  const ar = locale === "ar";
  const market = marketLabels(resolveMarket(config.market), locale);
  const heroDemos = sortDemosByRecency(collectAllDemos(siteContent)).slice(0, 3);
  const benefits = [
    [ar ? "سعر أساسي واضح" : "Clear base price"],
    [ar ? "عربي وإنجليزي" : "Arabic + English"],
    [ar ? "محتوى نشاطك" : "Your business content"],
  ];

  return <>
    <section className="site-container px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
      <nav aria-label={ar ? "مسار التنقل" : "Breadcrumb"} className="mb-6 text-sm text-[var(--muted-foreground)]"><Link href="/">{ar ? "الرئيسية" : "Home"}</Link> / <span aria-current="page">{ar ? "إنشاء المواقع" : "Website creation"}</span></nav>
      <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)]">
        <div>
          <p className="text-sm font-bold text-[var(--accent)]">{market.place}</p>
          <h1 className="mt-3 max-w-2xl text-3xl font-black leading-tight sm:text-5xl">{ar ? "إنشاء مواقع ومتاجر إلكترونية لنشاطك" : "Website & online store creation for your business"}</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-[var(--muted-foreground)]">{ar ? hero.subtitleAr : hero.subtitleEn}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="#demos" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-black text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)]">
              {ar ? "اختر تصميمك" : "Choose a design"}<ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link href="#lead-form" className="inline-flex min-h-11 items-center justify-center rounded-full border border-[var(--border)] px-5 py-3 text-sm font-bold hover:border-[var(--accent)]">
              {ar ? "ابدأ مشروعك" : "Start your project"}
            </Link>
          </div>
          <ul className="mt-6 grid gap-2 sm:grid-cols-3" aria-label={ar ? "مشمول أساسي" : "Included foundation"}>
            {benefits.map(([label]) => <li key={label} className="flex items-center gap-2 text-xs font-bold"><Check className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />{label}</li>)}
          </ul>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-3 text-xs font-bold text-[var(--accent)]">
            {[["/services", ar ? "خدمات وتعديلات حسب الطلب" : "Individual services & improvements"], ["/abonnements", ar ? "الصيانة والاشتراكات" : "Maintenance & subscriptions"], ["/sectors", ar ? "حلول حسب نشاطك" : "Solutions by industry"]].map(([href, label]) => <Link key={href} href={href} className="underline underline-offset-4">{label}</Link>)}
          </div>
        </div>
        <div className="min-w-0">
          {heroDemos.length > 0 ? <CreationSitePreview demos={heroDemos} /> : <EditorialVisual kind="web" />}
        </div>
      </div>
    </section>
    <CreationAnchorNav />
    <WebsiteChoiceGuide compact />
    <DemosGallery />
    <Pricing includeGuide={false} />
    <div id="website-process"><Process /></div>
    <CTAForm />
    <FAQ />
  </>;
}
