import type { Metadata } from "next";
import { pageLocale } from "@/lib/locale-server";
import type { LocalePageProps } from "@/lib/locale";
import { ServicesExperience } from "@/components/services-experience/services-experience";
import { loadStudioExperience } from "@/lib/services-experience-page";
import "@/app/services-experience.css";
import { getSiteDataCachedShared as getSiteDataCached } from "@/lib/catalog-cache";
import { pageMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { TrustpilotBadge } from "@/components/trustpilot-badge";
import { homeFaqs } from "@/lib/site-hierarchy";

/**
 * Accueil orienté services (refonte 2026-12-21) : la page présente les deux
 * catégories de création (sites & applications, puis services à la carte).
 * La boutique n'y est plus qu'un lien « Nos produits numériques » en tout
 * dernier : plus aucune lecture du catalogue vivant ici, donc plus de
 * vitrine produits au milieu de la page. Les pages /codes sont inchangées.
 */
export const revalidate = 3600;

export async function generateMetadata({ searchParams }: LocalePageProps): Promise<Metadata> {
  const { config } = await getSiteDataCached();
  // La page d'accueil est la porte d'entrée du marché : son titre suit la
  // langue de référence (arabe pour la Libye) et reste sous 60 caractères.
  const locale = await pageLocale(config, searchParams);
  return pageMetadata(config, {
    locale,
    path: "/",
    title:
      locale === "ar"
        ? "نخبة — إنشاء مواقع وتطبيقات وخدمات إنشاء"
        : "Nokhba — Websites, Apps & Creation Services",
    description: locale === "ar" ? "إنشاء مواقع ومتاجر إلكترونية وتطبيقات في {city}، وخدمات إنشاء حسب الطلب بأسعار معلنة. ابدأ مشروعك مع نخبة." : "Website, online store and app creation in {cityEn}, plus à la carte creation services at published prices. Start your project with Nokhba.",
    keywords: [
      "web design agency",
      "website design USD",
      "e-commerce website",
      "pay for a website with USDT",
      "تصميم مواقع",
      "تصميم مواقع {city}",
      "شركة تصميم مواقع {country}",
      "متجر إلكتروني {country}",
      "تصميم متجر إلكتروني {city}",
      "تحسين SEO {country}",
      "وكالة ويب {city}",
      "web design {cityEn}",
      "web design {countryEn}",
      "e-commerce {countryEn}",
      "Nokhba web agency",
      "web design agency worldwide",
    ],
  });
}

export default async function HomePage({ searchParams }: LocalePageProps) {
  const { config } = await getSiteDataCached();
  const locale = await pageLocale(config, searchParams);
  const ar = locale === "ar";
  const schemas = [{
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: locale,
    mainEntity: homeFaqs.map((faq) => ({ "@type": "Question", name: ar ? faq.qAr : faq.qEn, acceptedAnswer: { "@type": "Answer", text: ar ? faq.aAr : faq.aEn } })),
  }];

  const experience = await loadStudioExperience(locale);

  return (
    <>
      {schemas.length > 0 && <JsonLd data={schemas} />}
      <ServicesExperience {...experience} variant="home" />
      <div className="svx-wrap flex justify-center py-8">
        <TrustpilotBadge config={config} locale={locale} />
      </div>
    </>
  );
}
