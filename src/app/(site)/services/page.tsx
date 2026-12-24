import type { Metadata } from "next";
import { preload } from "react-dom";
import { pageLocale } from "@/lib/locale-server";
import type { LocalePageProps } from "@/lib/locale";
import { getSiteDataCachedShared as getSiteDataCached } from "@/lib/catalog-cache";
import { breadcrumbJsonLd, faqJsonLd, pageMetadata, siteLocale, webPageJsonLd } from "@/lib/seo";
import {
  resolveServiceLanding,
  servicesCollectionJsonLd,
  servicesHubFaqs,
  type ServiceLike,
} from "@/lib/services";
import { JsonLd } from "@/components/json-ld";
import { ServicesExperience } from "@/components/services-experience/services-experience";
import "@/app/services-experience.css";
import { formatMainPrice } from "@/lib/installments";
import { lowestServicePrice, serviceStartingPrice } from "@/lib/service-pricing";
import { loadStudioExperience } from "@/lib/services-experience-page";

export async function generateMetadata({ searchParams }: LocalePageProps): Promise<Metadata> {
  const { config } = await getSiteDataCached();
  const services: ReadonlyArray<ServiceLike> = config.standaloneServices;
  const price = (id: string, fallback: number) =>
    formatMainPrice(serviceStartingPrice(services, id, fallback), "$");

  // La langue des métadonnées suit la langue principale du site
  // (/admin → Réglages) : une seule version servie par URL, cohérente avec
  // le HTML initial.
  const locale = await pageLocale(config, searchParams);

  const titleAr = "خدمات رقمية سريعة بأسعار معلنة في {city}";
  const titleEn = "Fast Digital Services at Fixed Prices — {cityEn}";
  const descriptionAr =
    `خدمات نخبة الرقمية في طرابلس بأسعار معلنة: إعادة تصميم موقع من ${price("restyle", 49)}، ` +
    `إضافة قسم من ${price("add-section", 19)}، عرض تقديمي من ${price("slides", 29)}، ` +
    `هوية بصرية من ${price("branding", 39)}، صفحة هبوط من ${price("landing", 59)}، ` +
    `وإصلاح موقع من ${price("fix-optimize", 90)}.`;
  const descriptionEn =
    `Nokhba digital services in Tripoli at published prices: site restyle from ${price("restyle", 49)}, ` +
    `new section from ${price("add-section", 19)}, decks from ${price("slides", 29)}, ` +
    `branding from ${price("branding", 39)}, landing page from ${price("landing", 59)}, ` +
    `fix from ${price("fix-optimize", 90)}.`;

  return pageMetadata(config, {
    locale,
    path: "/services",
    title: locale === "ar" ? titleAr : titleEn,
    description: locale === "ar" ? descriptionAr : descriptionEn,
    keywords: [
      "خدمات رقمية {city}",
      "إعادة تصميم موقع {country}",
      "تصميم هوية بصرية",
      "صفحة هبوط {country}",
      "إصلاح موقع {city}",
      "digital services {cityEn}",
      "open services {cityEn}",
    ],
  });
}

export default async function ServicesPage({ searchParams }: LocalePageProps) {
  const { config } = await getSiteDataCached();
  const locale = await pageLocale(config, searchParams);
  const ar = locale === "ar";
  const services: ReadonlyArray<ServiceLike> = config.standaloneServices;
  const minUsd = lowestServicePrice(services, 19);
  const webPage = webPageJsonLd(config, {
    path: "/services",
    locale,
    name: ar
      ? "خدمات نخبة الرقمية السريعة — أسعار معلنة وتسليم سريع"
      : "Nokhba Open Digital Services — Published USD Prices",
    description: ar
      ? `خدمات رقمية حسب الطلب في طرابلس: إعادة تصميم موقع، إضافة قسم، عروض تقديمية، هوية بصرية، صفحة هبوط، وإصلاح وتحسين — بأسعار تبدأ من ${minUsd} دولاراً.`
      : `On-demand digital services in Tripoli: website restyle, new sections, pitch decks, brand identity, landing pages and site optimization — starting at $${minUsd}.`,
    speakable: ["h1", "#services-answer"],
    about: ar ? "خدمات تصميم وتطوير الويب في طرابلس، ليبيا" : "Web design and digital services in Tripoli, Libya",
  });

  // Polices visibles à l'ouverture, dans la langue de la page.
  const fonts = ar
    ? ["noto-kufi-arabic-700", "noto-naskh-arabic-600", "plex-ar-400-core"]
    : ["inter-tight-latin-var", "instrument-serif-latin-400-italic"];
  for (const font of fonts) {
    preload(`/fonts/${font}.woff2`, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }

  const experience = await loadStudioExperience(locale);

  return (
    <>
      <JsonLd
        data={[
          breadcrumbJsonLd(config, [
            { name: ar ? "الرئيسية" : "Home", path: "/" },
            { name: ar ? "الخدمات" : "Services", path: "/services" },
          ], locale),
          webPage,
          servicesCollectionJsonLd(config, services, locale),
          faqJsonLd(servicesHubFaqs, config.market, locale),
        ]}
      />
      <link rel="expect" href="#services-ready" blocking="render" />
      <ServicesExperience {...experience} variant="services" />
      <span id="services-ready" hidden />
    </>
  );
}
