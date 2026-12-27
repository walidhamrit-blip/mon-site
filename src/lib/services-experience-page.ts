import { getSiteDataCachedShared as getSiteDataCached } from "@/lib/catalog-cache";
import { servicesHubFaqs, type ServiceLike } from "@/lib/services";
import { comparisonIds, getComparison, resolveComparisonTokens } from "@/lib/comparisons";
import { publicManualPaymentOptions } from "@/lib/manual-payment-public";
import { marketLabels, resolveMarket } from "@/lib/market";
import { comparisonHighlight, demoName, showcaseDemos } from "@/lib/services-experience";
import { getDemoPreview } from "@/lib/preview-manifest";
import type { ExperiencesProps } from "@/components/services-experience/services-experience";

/**
 * Données de l'expérience Studio, assemblées une seule fois.
 *
 * L'accueil et /services rendent le même composant : ils doivent donc lire
 * exactement les mêmes sources (configuration, démos publiées, comparaisons,
 * moyens de paiement manuels). Sans ce module, les deux pages rebâtiraient
 * leurs propres listes — c'est précisément ce qui produisait des prestations
 * décrites deux fois.
 */
export async function loadStudioExperience(
  locale: "ar" | "en",
): Promise<Omit<ExperiencesProps, "variant">> {
  const { config, content } = await getSiteDataCached();
  const services: ReadonlyArray<ServiceLike> = config.standaloneServices;
  const ar = locale === "ar";
  const pick = (arabic: string, english: string) => (ar ? arabic : english);

  const comparisons = comparisonIds
    .map((id) => getComparison(id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .map((item) => resolveComparisonTokens(item, config.market, config.standaloneServices))
    .map((item) => {
      const highlight = comparisonHighlight(item.id, item.criteria);
      return {
        id: item.id,
        rival: pick(item.competitorAr, item.competitorEn),
        rivalPrice: item.themPriceLabel,
        rivalNote: pick(item.themPriceAr, item.themPriceEn),
        ownTitle: highlight ? pick(highlight.labelAr, highlight.labelEn) : pick(item.usPriceLabelAr, item.usPriceLabelEn),
        ownNote: highlight ? pick(highlight.usAr, highlight.usEn) : pick(item.usPriceNoteAr, item.usPriceNoteEn),
      };
    });

  // Réalisations : toutes les démos publiées, triées par première publication
  // Nokhba. La capture locale est préférée, avec le visuel du projet en repli.
  const demos = showcaseDemos(content.demos).map((demo) => {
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

  return {
    locale,
    services,
    faqs: servicesHubFaqs,
    demos,
    demoCount: content.demos.length,
    comparisons,
    contact,
    year: new Date().getFullYear(),
    manualMethods: publicManualPaymentOptions(config.manualPayments).map(({ method }) => method),
    phoneCardEnabled: config.fazercards.phoneCardPaymentsEnabled,
  } satisfies Omit<ExperiencesProps, "variant">;
}

export type StudioExperienceData = Awaited<ReturnType<typeof loadStudioExperience>>;
