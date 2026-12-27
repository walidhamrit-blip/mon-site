import Image from "next/image";
import { LocalizedLink as Link } from "@/components/localized-link";
import { DemoCarousel } from "@/components/demo-carousel";
import { DEMO_CAROUSEL_LIMIT } from "@/lib/demo-carousel-data";
import { imageOptimizationProps } from "@/lib/image-source";
import { compareLabels } from "@/lib/compare-labels";
import { studioOfferGroups } from "@/lib/services-experience";
import type { Locale } from "@/lib/locale";
import { servicesHubLabels } from "@/lib/services-hub-labels";
import { resolveServiceLanding, servicePath, type ServiceLike } from "@/lib/services";
import {
  deliveryRange,
  experienceText,
  formatDuration,
  serviceTint,
  stretchArabicName,
  titleLines,
  type ExperienceCopyKey,
} from "@/lib/services-experience";
import { lowestServicePrice } from "@/lib/service-pricing";
import type { Faq } from "@/lib/site-types";
import { universeNavigation } from "@/lib/universes";
import { sectorSeo } from "@/lib/sectors";
import { whatsappLink } from "@/lib/utils";
import { WEBSITE_BASE_PRICE_USD, WEBSITE_LANGUAGE_PRICE_USD } from "@/lib/website-offer";
import { ExperienceFooter } from "./footer";
import { ServiceTabs } from "./service-tabs";
import { ShopBlock } from "./shop-block";
import { DotWave, HalftoneWordmark } from "./halftone";
import { ExperienceHeader } from "./header";
import { CopyButton, FaqList, QuoteBuilder, WhatsAppPill } from "./interactions";
import { PageMotion, ScrollWords } from "./motion";
import { BillingNote, CurrencyField, PriceFigure } from "./price";
import { ServicePicker } from "./service-picker";
import { ServiceVisual } from "./service-visual";
import { Arrow, delay, DisplayTitle, Eyebrow, HeroTitle, Pill } from "./ui";

export interface ExperienceDemo {
  slug: string;
  name: string;
  sector: string;
  features: string;
  alt: string;
  src: string;
}

export interface ExperienceComparison {
  id: string;
  rival: string;
  rivalPrice: string;
  rivalNote: string;
  /** Différence propre à cette alternative (critère publié sur /compare). */
  ownTitle: string;
  ownNote: string;
}

export interface ExperienceContact {
  brand: string;
  /** « Tripoli, Libya », depuis le marché configuré. */
  place: string;
  whatsapp: string;
  email: string;
  phone: string;
  hours: string;
  address: string;
  socials: ReadonlyArray<{ label: string; href: string }>;
  telegramUrl: string;
}

const ROOT_ID = "services-experience";
const number = (index: number) => String(index + 1).padStart(2, "0");

/**
 * Page /services : direction artistique du prototype « Claude Sonnet 5.5 High »
 * portée sur les données, les liens, les deux langues et le thème du site.
 *
 * Rendu serveur : textes, prix et liens sont dans le HTML initial. Seuls les
 * gestes (en-tête, scène des services, FAQ, devis, trames) sont des composants
 * client. Voir docs/2026-12-22-services-experience.md.
 */
export interface ExperiencesProps {
  locale: Locale;
  services: ReadonlyArray<ServiceLike>;
  faqs: ReadonlyArray<Faq>;
  demos: ReadonlyArray<ExperienceDemo>;
  demoCount: number;
  comparisons: ReadonlyArray<ExperienceComparison>;
  contact: ExperienceContact;
  year: number;
  manualMethods: string[];
  phoneCardEnabled: boolean;
  /**
   * `home` : la page principale — identité, studio, onglets d'offres,
   * réalisations, arguments, comparaisons, méthode, boutique, contact. Les
   * prestations n'y sont listées qu'une fois : dans les onglets.
   * `services` : la page /services, recentrée sur les six prestations, la FAQ
   * et la demande de devis. Même composant, mêmes données, aucune section
   * recopiée d'une page à l'autre.
   */
  variant?: "home" | "services";
}

export function ServicesExperience({
  locale,
  services,
  faqs,
  demos,
  demoCount,
  comparisons,
  contact,
  year,
  manualMethods,
  phoneCardEnabled,
  variant = "services",
}: ExperiencesProps) {
  const ar = locale === "ar";
  const labels = servicesHubLabels;
  const label = <T,>(arabic: T, english: T): T => (ar ? arabic : english);
  const tokens = {
    brand: contact.brand,
    place: contact.place,
    count: demoCount,
  };
  const text = (key: ExperienceCopyKey, values: Record<string, string | number> = {}) =>
    experienceText(key, locale, { ...tokens, ...values });

  // Prix et délais : toujours calculés depuis les services publiés.
  const lowest = lowestServicePrice(services, 19);
  const range = deliveryRange(services);
  const fast = range ? formatDuration(range.minHours, locale) : "";

  const generalMessage = text("contactGeneral");
  const title = (first: ExperienceCopyKey, second: ExperienceCopyKey) => [
    { text: text(first) },
    { text: text(second), accent: true },
  ];

  // Navigation interne : uniquement les ancres réellement présentes dans la
  // variante affichée, sinon le menu pointerait dans le vide.
  const sectionNav = [
    { id: "work", label: text("navWork"), home: true },
    { id: "studio", label: text("navStudio"), home: true },
    { id: "offers", label: text("navOffers"), home: true },
    { id: "why", label: text("navWhy"), home: true },
    { id: "compare", label: text("navCompare"), home: true },
    { id: "process", label: text("navProcess"), home: true },
    { id: "shop", label: text("navShop"), home: true },
    { id: "services", label: text("navServices"), home: false },
    { id: "faq", label: text("navFaq"), home: false },
    { id: "contact", label: text("navContact") },
  ];
  const sections = sectionNav
    .filter((entry) => entry.home === undefined || entry.home === (variant === "home"))
    .map(({ id, label }) => ({ id, label }));
  const siteLinks = [
    { href: "/", label: text("home") },
    ...universeNavigation.studio
      .filter((link) => link.href !== "/services")
      .map((link) => ({ href: link.href, label: label(link.ar, link.en) })),
    { href: "/codes", label: text("navStore") },
  ];

  const pillars = (["pillar1", "pillar2", "pillar3"] as const).map((key) => ({
    key,
    kicker: text(`${key}Key`),
    title: text(`${key}Title`),
    text: text(`${key}Text`),
  }));
  const offerGroups = studioOfferGroups(
    locale,
    services.map((service) => ({
      id: service.id,
      titleAr: service.titleAr,
      titleEn: service.titleEn,
      descAr: service.descAr,
      descEn: service.descEn,
      priceFromUsd: service.priceFromUsd,
    })),
    Object.values(sectorSeo).map((sector) => ({ id: sector.id, labelAr: sector.labelAr, labelEn: sector.labelEn })),
  );
  const isHome = variant === "home";
  // Ouverture : l'accueil présente les réalisations les plus récentes (`#work`),
  // /services annonce ses tarifs et mène aux prestations (`#services`). Les
  // ancres existent dans leur variante respective.
  const opening = isHome
    ? {
        eyebrow: text("homeEyebrow"),
        title: titleLines(text("homeTitle"), text("homeAccent")),
        lead: text("homeText"),
        exploreHref: "#work",
        explore: text("discoverWork"),
      }
    : {
        eyebrow: text("heroEyebrow"),
        title: titleLines(label(labels.heroTitleAr, labels.heroTitleEn), text("heroAccent")),
        lead: label(labels.heroTextAr, labels.heroTextEn),
        exploreHref: "#services",
        explore: text("exploreServices"),
      };

  const reasons = (["why1", "why2", "why3", "why4"] as const).map((key) => ({
    key,
    title: text(`${key}Title`),
    text: text(`${key}Text`),
  }));
  const steps = [
    { title: label(labels.step1TitleAr, labels.step1TitleEn), text: label(labels.step1DescAr, labels.step1DescEn) },
    { title: label(labels.step2TitleAr, labels.step2TitleEn), text: label(labels.step2DescAr, labels.step2DescEn) },
    { title: label(labels.step3TitleAr, labels.step3TitleEn), text: label(labels.step3DescAr, labels.step3DescEn) },
  ];

  return (
    <div id={ROOT_ID} className="svx" data-variant={variant}>
      <PageMotion rootId={ROOT_ID} revision={locale} />
      {/* En-tête et pied d'expérience : seulement là où la coque publique est masquée (/services). */}
      {!isHome ? (
        <ExperienceHeader
          brand={contact.brand}
          sections={sections}
          siteLinks={siteLinks}
          email={contact.email}
          phone={contact.phone}
          place={contact.place}
          texts={{
            sections: text("navSections"),
            site: text("navSite"),
            home: text("home"),
            quote: text("quote"),
            menuOpen: text("menuOpen"),
            menuClose: text("menuClose"),
            menuTitle: text("menuTitle"),
            language: text("language"),
            theme: text("theme"),
            currency: text("currency"),
          }}
        />
      ) : null}

      {/* ── Ouverture ── */}
      <div id="top" className="svx-sec svx-hero" data-tone="base">
        <div className="svx-wrap">
          <div className="svx-hero-top">
            <Eyebrow>{opening.eyebrow}</Eyebrow>
            <p className="svx-label svx-hero-scroll" aria-hidden="true">
              <span />
              {text("scroll")}
            </p>
          </div>
          <div className="svx-wordmark" aria-hidden="true">
            <HalftoneWordmark
              key={locale}
              text={ar ? stretchArabicName(contact.brand) : contact.brand.toUpperCase()}
              fill={ar ? 0.82 : 0.9}
            />
          </div>
          <div className="svx-hero-grid">
            <HeroTitle lines={opening.title} />
            <div className="svx-hero-side">
              <p>{opening.lead}</p>
              <div className="svx-actions">
                <Pill href="#contact" magnetic>
                  {label(labels.ctaQuoteAr, labels.ctaQuoteEn)}
                </Pill>
                <Pill href={opening.exploreHref} tone="ghost">
                  {opening.explore}
                </Pill>
              </div>
            </div>
          </div>

          {/* Chiffres et conditions : sur la page des tarifs seulement. */}
          {!isHome ? (
            <>
              <dl className="svx-facts">
                <div>
                  <dt className="svx-label">{text("factServices")}</dt>
                  <dd className="svx-display svx-num">{services.length}</dd>
                </div>
                <div>
                  <dt className="svx-label">{text("factPrice")}</dt>
                  <dd className="svx-display">
                    <PriceFigure usd={lowest} />
                  </dd>
                </div>
                {range ? (
                  <div>
                    <dt className="svx-label">{text("factDelivery")}</dt>
                    <dd className="svx-display">{fast}</dd>
                  </div>
                ) : null}
              </dl>

              {/* Réponse directe, citée par le balisage `speakable` de la page. */}
              <div className="svx-answer">
                <p className="svx-label">{label(labels.shortAr, labels.shortEn)}</p>
                <p id="services-answer">{label(labels.answerAr, labels.answerEn)}</p>
              </div>
            </>
          ) : null}
        </div>
      </div>

      {/* ── Réalisations ── */}
      {isHome ? (
<section id="work" className="svx-sec svx-sheet" data-tone="base" aria-labelledby="work-title">
        <div className="svx-wrap">
          <div className="mt-8">
            <DemoCarousel
              locale={locale}
              items={demos.slice(0, DEMO_CAROUSEL_LIMIT).map((demo) => ({
                slug: demo.slug,
                title: demo.name,
                sector: demo.sector,
                detail: demo.features,
                image: demo.src,
                alt: demo.alt,
              }))}
            />
          </div>
          <div className="svx-head svx-head--end">
            <Eyebrow>{text("workEyebrow")}</Eyebrow>
            <DisplayTitle id="work-title" size="large" lines={title("workTitle1", "workTitle2")} />
            <p className="svx-lead" data-reveal="">
              {text("workLead")}
            </p>
          </div>
          <ul className="svx-work">
            {demos.map((demo, index) => (
              <li key={demo.slug} className="svx-card" data-reveal="" style={delay((index % 3) * 120)}>
                <div className="svx-shot">
                  <div>
                    <Image
                      src={demo.src}
                      alt={demo.alt}
                      fill
                      sizes="(min-width: 1024px) 42vw, (min-width: 640px) 48vw, 92vw"
                      {...imageOptimizationProps(demo.src)}
                    />
                  </div>
                  <span className="svx-shot-arrow">
                    <Arrow size={18} />
                  </span>
                </div>
                <div className="svx-work-line">
                  <h3>
                    {/* Le lien couvre toute la carte (`.svx-card-link::after`). */}
                    <Link href={`/demos/${demo.slug}`} className="svx-card-link svx-display svx-t-card">
                      {demo.name}
                      <span className="sr-only"> — {text("workOpen")}</span>
                    </Link>
                  </h3>
                  <span className="svx-label svx-num" aria-hidden="true">
                    {number(index)}
                  </span>
                </div>
                <p className="svx-label svx-work-sector">{demo.sector}</p>
                <p className="svx-work-features">{demo.features}</p>
              </li>
            ))}
          </ul>
          <div className="svx-work-foot">
            <p className="svx-label">{text("workCaption")}</p>
            <Pill tone="paper" href="/demos">
              {text("workAll")}
            </Pill>
          </div>
        </div>
      </section>
      ) : null}

      {/* ── Présentation ── */}
      {isHome ? (
<section id="studio" className="svx-sec svx-sheet svx-studio" data-tone="deep" aria-labelledby="studio-title">
        <div className="svx-wrap">
          <div className="svx-head">
            <Eyebrow>{text("studioEyebrow")}</Eyebrow>
            <h2 id="studio-title" className="sr-only">
              {text("studioEyebrow")}
            </h2>
            <p className="svx-display svx-t-statement">
              <ScrollWords key={locale} text={text("studioStatement")} />
            </p>
          </div>
          <ul className="svx-pillars">
            {pillars.map((pillar, index) => (
              <li key={pillar.key} data-reveal="" style={delay(index * 110)}>
                <span className="svx-label">
                  <span className="svx-num">{number(index)}</span> / {pillar.kicker}
                </span>
                <h3>
                  <span className="svx-display svx-t-card">{pillar.title}</span>
                </h3>
                <p>{pillar.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
      ) : null}

      {/* ── Services ── */}
{!isHome ? (
      <section id="services" className="svx-sec svx-sheet" data-tone="base" aria-labelledby="services-title">
        <div className="svx-wrap">
          <div className="svx-services-head">
            <div>
              <Eyebrow>{label(labels.gridTitleAr, labels.gridTitleEn)}</Eyebrow>
              <DisplayTitle id="services-title" size="giant" lines={title("servicesTitle1", "servicesTitle2")} />
            </div>
            <div className="svx-services-note" data-reveal="">
              <p>{text("servicesNote")}</p>
              <CurrencyField label={text("currency")} />
            </div>
          </div>

          <ServicePicker
            fromLabel={text("from")}
            hint={text("servicesHint")}
            items={services.map((service, index) => {
              const landing = resolveServiceLanding(service);
              const name = label(service.titleAr, service.titleEn);
              const badge = label(service.badgeAr, service.badgeEn);
              return {
                id: service.id,
                title: name,
                tint: serviceTint(service.id, index),
                price: <PriceFigure usd={service.priceFromUsd} />,
                panel: (
                  <>
                    <div className="svx-stage-top">
                      <span className="svx-label svx-num">
                        {number(index)} / {String(services.length).padStart(2, "0")}
                      </span>
                      {badge ? <span className="svx-label svx-stage-badge">{badge}</span> : null}
                    </div>
                    <div className="svx-stage-visual">
                      <ServiceVisual id={service.id} locale={locale} />
                    </div>
                    <p className="svx-label svx-stage-caption">{text("illustration")}</p>
                    <p className="svx-display svx-stage-name" aria-hidden="true">
                      {name}
                    </p>
                    <p className="svx-stage-desc">{label(service.descAr, service.descEn)}</p>
                    <div className="svx-stage-details">
                      <div>
                        <h4 className="svx-label">{text("included")}</h4>
                        <ul>
                          {label(service.featuresAr, service.featuresEn).map((feature) => (
                            <li key={feature}>
                              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none">
                                <circle cx="7" cy="7" r="7" fill="#0d0d0b" />
                                <path d="M4 7.2l2 2 4-4.2" stroke="#f3f0e8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                              {feature}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h4 className="svx-label">{text("best")}</h4>
                        <p>{label(landing.bestForAr, landing.bestForEn)}</p>
                      </div>
                    </div>
                    <div className="svx-stage-offer">
                      <div className="svx-stage-price">
                        <p className="svx-label">{text("from")}</p>
                        <p className="svx-display">
                          <PriceFigure usd={service.priceFromUsd} />
                        </p>
                        <p className="svx-label">
                          <BillingNote usd={service.priceFromUsd} parity={text("parity")} />
                        </p>
                      </div>
                      <div className="svx-stage-delivery">
                        <p className="svx-label">{text("delivery")}</p>
                        <p>{label(landing.deliveryAr, landing.deliveryEn)}</p>
                      </div>
                      <div className="svx-actions">
                        <WhatsAppPill
                          small
                          source={`services-${service.id}`}
                          href={whatsappLink(contact.whatsapp, text("askService", { service: name }))}
                          newTab={text("newTab")}
                        >
                          {text("request")}
                        </WhatsAppPill>
                        <Pill small tone="ghost" href={servicePath(service.id)}>
                          {text("details")}
                          <span className="sr-only"> : {name}</span>
                        </Pill>
                      </div>
                    </div>
                  </>
                ),
              };
            })}
          />

          <aside className="svx-other" data-tone="deep" data-reveal="" aria-labelledby="other-offer-title">
            <div>
              <Eyebrow>{text("otherOffer")}</Eyebrow>
              <h3 id="other-offer-title">
                <span className="svx-display svx-t-offer">{text("otherOfferTitle")}</span>
              </h3>
              <dl className="svx-other-prices">
                <div>
                  <dt>{text("otherOfferFact")}</dt>
                  <dd>
                    <PriceFigure usd={WEBSITE_BASE_PRICE_USD} />
                  </dd>
                </div>
                <div>
                  <dt>{text("otherOfferLanguage")}</dt>
                  <dd>
                    <PriceFigure usd={WEBSITE_LANGUAGE_PRICE_USD} />
                  </dd>
                </div>
              </dl>
            </div>
            <div>
              <p>{text("separate")}</p>
              <div className="svx-actions">
                <Pill tone="paper" href="/pricing">
                  {text("otherOfferCta")}
                </Pill>
                <Pill tone="ghost" href="/demos">
                  {text("otherOfferDemos")}
                </Pill>
              </div>
            </div>
          </aside>
        </div>
      </section>
      ) : null}

      {/* ── Catalogue des offres ── */}
      {isHome ? (
        <section id="offers" className="svx-sec svx-sheet svx-offers" data-tone="base" aria-labelledby="offers-title">
          <div className="svx-wrap">
            <div className="svx-offers-head">
              <p className="svx-eyebrow"><span aria-hidden="true" />{text("offersEyebrow")}</p>
              <h2 id="offers-title" className="svx-display svx-offers-title">{text("offersTitle")}</h2>
            </div>
            <ServiceTabs groups={offerGroups} locale={locale} />
          </div>
        </section>
      ) : null}

      {/* ── Arguments ── */}
      {isHome ? (
<section id="why" className="svx-sec svx-sheet" data-tone="base" aria-labelledby="why-title">
        <div className="svx-wrap">
          <div className="svx-head">
            <Eyebrow>{text("navWhy")}</Eyebrow>
            <DisplayTitle id="why-title" size="large" lines={title("whyTitle1", "whyTitle2")} />
          </div>
          <ul className="svx-why">
            {reasons.map((reason, index) => (
              <li key={reason.key} data-reveal="" style={delay((index % 3) * 90)}>
                <span className="svx-label svx-num" aria-hidden="true">
                  {number(index)}
                </span>
                <div>
                  <h3>
                    <span className="svx-display svx-t-reason">{reason.title}</span>
                  </h3>
                  <p>{reason.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
      ) : null}

      {/* ── Comparaisons ── */}
      {isHome ? (
<section id="compare" className="svx-sec svx-sheet" data-tone="deep" aria-labelledby="compare-title">
        <div className="svx-wrap">
          <div className="svx-head">
            <Eyebrow>{label(compareLabels.badgeAr, compareLabels.badgeEn)}</Eyebrow>
            <DisplayTitle
              id="compare-title"
              size="large"
              lines={titleLines(label(compareLabels.stripTitleAr, compareLabels.stripTitleEn), text("compareAccent"))}
            />
            <p className="svx-lead" data-reveal="">
              {label(compareLabels.stripSubtitleAr, compareLabels.stripSubtitleEn)}
            </p>
          </div>
          <div className="svx-versus-legend svx-label" aria-hidden="true">
            <span />
            <span>{text("compareTheirs")}</span>
            <span>{text("compareOurs")}</span>
          </div>
          <ul className="svx-versus">
            {comparisons.map((item, index) => (
              <li key={item.id} className="svx-card svx-versus-row" data-reveal="" style={delay(index * 60)}>
                <span aria-hidden="true" className="svx-versus-fill" />
                <h3 className="svx-versus-name">
                  <Link href={`/compare/${item.id}`} className="svx-card-link">
                    <span className="svx-display">{item.rival}</span>{" "}
                    <span className="svx-versus-or">
                      <span className="svx-accent">{text("compareVersus")}</span> {contact.brand}
                    </span>
                  </Link>
                </h3>
                <p className="svx-versus-cell">
                  <span className="svx-versus-side">{text("compareTheirs")}</span>
                  <strong dir="ltr">{item.rivalPrice}</strong>
                  <span>{item.rivalNote}</span>
                </p>
                <p className="svx-versus-cell">
                  <span className="svx-versus-side">{text("compareOurs")}</span>
                  <strong>{item.ownTitle}</strong>
                  <span>{item.ownNote}</span>
                </p>
                <span className="svx-versus-arrow">
                  <Arrow size={18} />
                </span>
              </li>
            ))}
          </ul>
          <div className="svx-versus-foot">
            <Pill tone="paper" href="/compare">
              {label(compareLabels.stripCtaAr, compareLabels.stripCtaEn)}
            </Pill>
          </div>
        </div>
      </section>
      ) : null}

      {/* ── Étapes ── */}
      {isHome ? (
<section id="process" className="svx-sec svx-sheet" data-tone="signal" aria-labelledby="process-title">
        <div className="svx-wrap">
          <div className="svx-head">
            <Eyebrow>{text("processEyebrow")}</Eyebrow>
            <DisplayTitle
              id="process-title"
              size="process"
              lines={[{ text: label(labels.stepsTitleAr, labels.stepsTitleEn) }]}
            />
            <p className="svx-lead svx-process-lead" data-reveal="">
              {label(labels.stepsSubAr, labels.stepsSubEn)}
            </p>
          </div>
          <ol className="svx-steps">
            {steps.map((step, index) => (
              <li key={step.title} data-reveal="" style={delay(index * 140)}>
                <span className="svx-steps-number" aria-hidden="true">
                  <span className="svx-display svx-num">{number(index)}</span>
                  <i />
                </span>
                <div>
                  <h3>
                    <span className="svx-display svx-t-step">{step.title}</span>
                  </h3>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
      ) : null}

      {/* ── Questions ── */}
      {!isHome ? (
<section id="faq" className="svx-sec svx-sheet" data-tone="base" aria-labelledby="faq-title">
        <div className="svx-wrap svx-faq-grid">
          <div>
            <Eyebrow>{label(labels.faqSubAr, labels.faqSubEn)}</Eyebrow>
            <DisplayTitle id="faq-title" size="faq" lines={title("faqTitle1", "faqTitle2")} />
          </div>
          <FaqList items={faqs.map((faq) => ({ question: label(faq.qAr, faq.qEn), answer: label(faq.aAr, faq.aEn) }))} />
        </div>
      </section>
      ) : null}

      {/* ── Boutique ── */}
      {isHome ? <ShopBlock locale={locale} /> : null}

      {/* ── Contact ── */}
      <section id="contact" className="svx-sec svx-sheet svx-contact" data-tone="deep" aria-labelledby="contact-title">
        <div className="svx-wrap">
          <div className="svx-head">
            <Eyebrow>{text("contactEyebrow")}</Eyebrow>
            <DisplayTitle id="contact-title" size="contact" lines={title("contactTitle1", "contactTitle2")} />
            <p className="svx-lead" data-reveal="">
              {text(isHome ? "homeContactLead" : "contactLead")}
            </p>
          </div>
        </div>
        <div className="svx-wave">
          <DotWave />
          <WhatsAppPill
            tone="paper"
            magnetic
            className="svx-wave-cta"
            source={isHome ? "home-contact" : "services-contact"}
            href={whatsappLink(contact.whatsapp, isHome ? text("homeContactMessage") : generalMessage)}
            newTab={text("newTab")}
          >
            {label(labels.ctaQuoteAr, labels.ctaQuoteEn)}
          </WhatsAppPill>
        </div>
        <div className="svx-wrap svx-contact-grid">
          {/* Le choix des prestations vit avec les prestations, sur /services. */}
          {!isHome ? (
            <QuoteBuilder
              whatsapp={contact.whatsapp}
              services={services.map((service, index) => ({
                id: service.id,
                title: label(service.titleAr, service.titleEn),
                tint: serviceTint(service.id, index),
              }))}
              texts={{
                pick: text("contactPick"),
                brief: text("contactBrief"),
                placeholder: text("contactPlaceholder"),
                send: text("contactSend"),
                note: text("contactNote"),
                privacy: text("contactPrivacy"),
                // `{count}` et `{services}` sont remplis dans le navigateur, au fil des choix.
                selected: experienceText("contactSelected", locale),
                general: generalMessage,
                greeting: experienceText("contactGreeting", locale, { brand: contact.brand }),
                details: text("contactDetails"),
                separator: ar ? "، " : ", ",
                newTab: text("newTab"),
              }}
            />
          ) : null}
          <div className="svx-details">
            <dl>
              <div>
                <dt className="svx-label">{text("contactWhatsapp")}</dt>
                <dd>
                  <a href={whatsappLink(contact.whatsapp)} target="_blank" rel="noopener noreferrer" className="svx-ulink svx-num" dir="ltr">
                    {contact.phone}
                    <span className="sr-only"> ({text("newTab")})</span>
                  </a>
                </dd>
              </div>
              <div>
                <dt className="svx-label">{text("contactEmail")}</dt>
                <dd>
                  <a href={`mailto:${contact.email}`} className="svx-ulink" dir="ltr">
                    {contact.email}
                  </a>
                  <CopyButton value={contact.email} label={text("copy")} done={text("copied")} />
                </dd>
              </div>
              <div>
                <dt className="svx-label">{text("contactPhone")}</dt>
                <dd>
                  <a href={`tel:${contact.phone.replace(/\s/g, "")}`} className="svx-ulink svx-num" dir="ltr">
                    {contact.phone}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="svx-label">{text("contactForm")}</dt>
                <dd>
                  <Link href="/contact" className="svx-ulink">
                    {text("contactFormLink")}
                  </Link>
                </dd>
              </div>
              <div>
                <dt className="svx-label">{text("contactHours")}</dt>
                <dd>{contact.hours}</dd>
              </div>
              <div>
                <dt className="svx-label">{text("contactAddress")}</dt>
                <dd>{contact.address}</dd>
              </div>
            </dl>
            <ul className="svx-socials">
              {contact.socials.map((social) => (
                <li key={social.label}>
                  <a href={social.href} target="_blank" rel="noopener noreferrer">
                    {social.label}
                    <span className="sr-only"> ({text("newTab")})</span>
                    <Arrow size={12} />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {!isHome ? (
        <ExperienceFooter
          locale={locale}
          services={services}
          contact={contact}
          year={year}
          manualMethods={manualMethods}
          phoneCardEnabled={phoneCardEnabled}
        />
      ) : null}
    </div>
  );
}
