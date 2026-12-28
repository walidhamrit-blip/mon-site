import type { Metadata } from "next";
import { preload } from "react-dom";
import { pageLocale } from "@/lib/locale-server";
import type { LocalePageProps } from "@/lib/locale";
import { localizedAbsoluteUrl } from "@/lib/locale";
import { getSiteDataCachedShared as getSiteDataCached } from "@/lib/catalog-cache";
import { absoluteUrl, breadcrumbJsonLd, pageMetadata, siteLocale, webPageJsonLd } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { WebsitesAppsExperience } from "@/components/websites-apps-experience";
import type { ExperienceContact } from "@/components/services-experience/services-experience";
import { marketLabels, resolveMarket } from "@/lib/market";
import { publicManualPaymentOptions } from "@/lib/manual-payment-public";
import { toShowcaseApps, toShowcaseDemo } from "@/lib/websites-apps";
import {
  WEBSITE_BASE_PRICE_USD,
  WEBSITE_CONTENT_FROM_USD,
  WEBSITE_LANGUAGE_PRICE_USD,
} from "@/lib/website-offer";
import "@/app/services-experience.css";
import "@/app/websites-apps-experience.css";

export async function generateMetadata({ searchParams }: LocalePageProps): Promise<Metadata> {
  const { config } = await getSiteDataCached();
  const locale = await pageLocale(config, searchParams);
  const ar = locale === "ar";
  return pageMetadata(config, {
    locale,
    path: "/creation-sites",
    title: ar ? "إنشاء مواقع ومتاجر إلكترونية في {city}" : "Website & Online Store Creation in {cityEn}",
    description: ar
      ? "إنشاء مواقع وتطبيقات في {country}: استعرض النماذج الحقيقية، التطبيقات القادمة، ومقدّر السعر، ثم اطلب مشروعك عبر واتساب."
      : "Website and app creation in {countryEn}: browse real showcases, upcoming apps and a price estimator, then start your project on WhatsApp.",
    keywords: [
      "تصميم مواقع {city}",
      "إنشاء مواقع وتطبيقات {country}",
      "نماذج مواقع طرابلس",
      "web design {cityEn}",
      "websites & apps {countryEn}",
    ],
  });
}

export default async function WebsiteCreationPage({ searchParams }: LocalePageProps) {
  const { config, content } = await getSiteDataCached();
  const locale = await pageLocale(config, searchParams);
  const ar = locale === "ar";

  const demos = content.demos.map(toShowcaseDemo);
  const apps = toShowcaseApps(content.appsPage.items);

  const { city, country } = marketLabels(resolveMarket(config.market), locale);
  const telegram = (process.env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@/, "");
  const contact: ExperienceContact = {
    brand: ar ? config.nameAr : config.name,
    place: [city, country].filter(Boolean).join(ar ? "، " : ", "),
    whatsapp: config.whatsapp,
    email: config.email,
    phone: config.phone,
    hours: ar ? config.hours : config.hoursEn,
    address: ar ? config.address : config.addressEn,
    socials: [
      { label: "Instagram", href: config.social.instagram },
      { label: "Facebook", href: config.social.facebook },
      { label: "TikTok", href: config.social.tiktok },
    ].filter((social) => Boolean(social.href)),
    telegramUrl: /^[A-Za-z0-9_]{4,32}$/.test(telegram) ? `https://t.me/${telegram}` : "",
  };

  // Polices visibles à l'ouverture, dans la langue de la page.
  const fonts = ar
    ? ["noto-kufi-arabic-700", "noto-naskh-arabic-600", "plex-ar-400-core"]
    : ["inter-tight-latin-var", "instrument-serif-latin-400-italic"];
  for (const font of fonts) {
    preload(`/fonts/${font}.woff2`, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }

  const pageUrl = localizedAbsoluteUrl(config.url, "/creation-sites", locale, siteLocale(config));
  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": `${pageUrl}#collection`,
    name: ar ? "إنشاء المواقع والتطبيقات — نخبة" : "Websites & Apps — Nokhba",
    url: pageUrl,
    inLanguage: locale,
    isPartOf: { "@id": absoluteUrl(config, "#website") },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: demos.length,
      itemListElement: demos.map((demo, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: localizedAbsoluteUrl(config.url, `/demos/${demo.slug}`, locale, siteLocale(config)),
        name: ar ? demo.nameAr : demo.nameEn,
        description: ar ? demo.kindAr : demo.kindEn,
        image: demo.img,
      })),
    },
  };

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: ar
      ? [
          {
            "@type": "Question",
            name: "كم سعر إنشاء موقع إلكتروني؟",
            acceptedAnswer: {
              "@type": "Answer",
              text: `يبدأ سعر الموقع التعريفي السريع من ${WEBSITE_BASE_PRICE_USD} دولار أمريكي، مع إمكانية إضافة لغات (${WEBSITE_LANGUAGE_PRICE_USD} دولار لكل لغة) أو إدارة محتوى (ابتداءً من ${WEBSITE_CONTENT_FROM_USD} دولار).`,
            },
          },
          {
            "@type": "Question",
            name: "هل يمكن تجربة نموذج قبل الطلب؟",
            acceptedAnswer: {
              "@type": "Answer",
              text: "نعم، يمكنك تصفح النماذج الحقيقية في معرض المواقع واختيار القالب الأنسب لنشاطك.",
            },
          },
        ]
      : [
          {
            "@type": "Question",
            name: "How much does a website cost?",
            acceptedAnswer: {
              "@type": "Answer",
              text: `A fast showcase website starts at $${WEBSITE_BASE_PRICE_USD}, with optional extra languages ($${WEBSITE_LANGUAGE_PRICE_USD} each) and content management (from $${WEBSITE_CONTENT_FROM_USD}).`,
            },
          },
          {
            "@type": "Question",
            name: "Can I preview a demo before ordering?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Yes, browse our live demo showcase and pick the layout that fits your business.",
            },
          },
        ],
  };

  const howToSchema = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: ar ? "كيف تطلب موقعك الإلكتروني" : "How to order your website",
    step: ar
      ? [
          { "@type": "HowToStep", name: "اختر نموذجاً", text: "استعرض النماذج الحقيقية واختر التصميم الأقرب لنشاطك." },
          { "@type": "HowToStep", name: "قدّر السعر", text: "حدّد اللغات وإدارة المحتوى لمعرفة التكلفة التقديرية فوراً." },
          { "@type": "HowToStep", name: "تواصل عبر واتساب", text: "أرسل تفاصيل مشروعك عبر واتساب للبدء في التنفيذ." },
        ]
      : [
          { "@type": "HowToStep", name: "Pick a demo", text: "Browse the live showcases and pick the style that matches your brand." },
          { "@type": "HowToStep", name: "Estimate price", text: "Choose languages and content management for an instant estimate." },
          { "@type": "HowToStep", name: "Contact via WhatsApp", text: "Send your project details on WhatsApp to get started." },
        ],
  };

  return (
    <>
      <JsonLd
        data={[
          breadcrumbJsonLd(config, [
            { name: ar ? "الرئيسية" : "Home", path: "/" },
            { name: ar ? "إنشاء المواقع والتطبيقات" : "Websites & apps", path: "/creation-sites" },
          ], locale),
          webPageJsonLd(config, {
            path: "/creation-sites",
            locale,
            name: ar ? "إنشاء المواقع والتطبيقات" : "Websites & apps",
            description: ar
              ? "نماذج مواقع حقيقية، تطبيقات قادمة وتقدير سعر فوري لمشروعك."
              : "Real website showcases, upcoming apps and an instant price estimate for your project.",
          }),
          collectionSchema,
          faqSchema,
          howToSchema,
        ]}
      />
      <WebsitesAppsExperience
        locale={locale}
        domain={config.domain}
        demos={demos}
        apps={apps}
        pricing={{
          base: WEBSITE_BASE_PRICE_USD,
          language: WEBSITE_LANGUAGE_PRICE_USD,
          content: WEBSITE_CONTENT_FROM_USD,
        }}
        services={config.standaloneServices}
        contact={contact}
        year={new Date().getFullYear()}
        manualMethods={publicManualPaymentOptions(config.manualPayments).map(({ method }) => method)}
        phoneCardEnabled={config.fazercards.phoneCardPaymentsEnabled}
      />
    </>
  );
}
