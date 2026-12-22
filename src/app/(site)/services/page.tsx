import type { Metadata } from "next";
import { preload } from "react-dom";
import { pageLocale } from "@/lib/locale-server";
import type { LocalePageProps } from "@/lib/locale";
import { getSiteDataCached } from "@/lib/store";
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
import { comparisonIds, getComparison, resolveComparisonTokens } from "@/lib/comparisons";
import { publicManualPaymentOptions } from "@/lib/manual-payment-public";
import { marketLabels, resolveMarket } from "@/lib/market";
import { demoName, showcaseDemos } from "@/lib/services-experience";
import { formatMainPrice } from "@/lib/installments";
import { lowestServicePrice, serviceStartingPrice } from "@/lib/service-pricing";
import { getDemoPreview } from "@/lib/preview-manifest";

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
    `Nukhba digital services in Tripoli at published prices: site restyle from ${price("restyle", 49)}, ` +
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
  const { config, content } = await getSiteDataCached();
  const locale = await pageLocale(config, searchParams);
  const services: ReadonlyArray<ServiceLike> = config.standaloneServices;
  const ar = locale === "ar";
  const pick = (arabic: string, english: string) => (ar ? arabic : english);

  // Tout est résolu ici, dans la langue de l'URL : la page n'envoie au
  // navigateur que les textes qu'elle affiche.
  const comparisons = comparisonIds
    .map((id) => getComparison(id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .map((item) => resolveComparisonTokens(item, config.market, config.standaloneServices))
    .map((item) => ({
      id: item.id,
      rival: pick(item.competitorAr, item.competitorEn),
      rivalPrice: item.themPriceLabel,
      rivalNote: pick(item.themPriceAr, item.themPriceEn),
      ownPrice: pick(item.usPriceLabelAr, item.usPriceLabelEn),
      ownNote: pick(item.usPriceNoteAr, item.usPriceNoteEn),
    }));

  // Réalisations : uniquement des démos publiées qui ont une capture locale.
  const demos = showcaseDemos(content.demos.filter((demo) => getDemoPreview(demo, "desktop").local)).map((demo) => {
    const name = demoName(pick(demo.title, demo.titleEn));
    const sector = pick(demo.sectorAr, demo.sectorEn);
    return {
      slug: demo.slug,
      name,
      sector,
      features: (ar ? demo.features : demo.featuresEn).slice(0, 3).join(" · "),
      alt: (ar ? demo.imageAltAr : demo.imageAltEn) || `${name} — ${sector}`,
      src: getDemoPreview(demo, "desktop").src,
    };
  });

  const { city, country } = marketLabels(resolveMarket(config.market), locale);
  const telegram = (process.env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@/, "");
  const contact = {
    brand: pick(config.nameAr, config.name),
    place: [city, country].filter(Boolean).join(ar ? "، " : ", "),
    whatsapp: config.whatsapp,
    email: config.email,
    phone: config.phone,
    hours: pick(config.hours, config.hoursEn),
    address: pick(config.address, config.addressEn),
    socials: [
      { label: "Instagram", href: config.social.instagram },
      { label: "Facebook", href: config.social.facebook },
      { label: "TikTok", href: config.social.tiktok },
    ].filter((social) => Boolean(social.href)),
    // Même contrôle que le pied de page du site : un @username public, rien d'autre.
    telegramUrl: /^[A-Za-z0-9_]{4,32}$/.test(telegram) ? `https://t.me/${telegram}` : "",
  };

  const minUsd = lowestServicePrice(services, 19);
  const webPage = webPageJsonLd(config, {
    path: "/services",
    locale,
    name: ar
      ? "خدمات نخبة الرقمية السريعة — أسعار معلنة وتسليم سريع"
      : "Nukhba Open Digital Services — Published USD Prices",
    description: ar
      ? `خدمات رقمية حسب الطلب في طرابلس: إعادة تصميم موقع، إضافة قسم، عروض تقديمية، هوية بصرية، صفحة هبوط، وإصلاح وتحسين — بأسعار تبدأ من ${minUsd} دولاراً.`
      : `On-demand digital services in Tripoli: website restyle, new sections, pitch decks, brand identity, landing pages and site optimization — starting at $${minUsd}.`,
    speakable: ["h1", "#services-answer"],
    about: ar ? "خدمات تصميم وتطوير الويب في طرابلس، ليبيا" : "Web design and digital services in Tripoli, Libya",
  });

  // Polices visibles à l'ouverture, dans la langue de la page : demandées en même
  // temps que la feuille de style, elles sont prêtes au premier affichage et le
  // texte ne se recompose pas.
  const fonts = ar
    ? ["noto-kufi-arabic-700", "noto-naskh-arabic-600", "plex-ar-400-core"]
    : ["inter-tight-latin-var", "instrument-serif-latin-400-italic"];
  for (const font of fonts) {
    preload(`/fonts/${font}.woff2`, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }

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

      {/* Premier affichage : la page elle-même, et non l'écran « جارٍ التحميل »
          suivi 300 ms plus tard du contenu (délai imposé par React entre les
          deux). Le navigateur attend d'avoir lu `#services-ready`, placé à la
          fin de la page. Ignoré sans dommage par les navigateurs qui ne
          connaissent pas `rel="expect"`. */}
      <link rel="expect" href="#services-ready" blocking="render" />
      <ServicesExperience
        locale={locale}
        services={services}
        faqs={servicesHubFaqs}
        demos={demos}
        demoCount={content.demos.length}
        comparisons={comparisons}
        contact={contact}
        year={new Date().getFullYear()}
        manualMethods={publicManualPaymentOptions(config.manualPayments).map(({ method }) => method)}
        phoneCardEnabled={config.fazercards.phoneCardPaymentsEnabled}
      />
      <span id="services-ready" hidden />
    </>
  );
}
