"use client";

import { useState } from "react";
import Image from "next/image";
import { LocalizedLink as Link } from "@/components/localized-link";
import { ArrowUp, ArrowUpRight, Check } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Price } from "@/components/price";
import { formatMainPrice } from "@/lib/installments";
import { formatServicePrice, lowestServicePrice, serviceStartingPrice } from "@/lib/service-pricing";
import { renderTemplate } from "@/lib/text-template";
import { resolveServiceLanding, servicePath, type ServiceLike } from "@/lib/services";
import { ComparisonStrip } from "@/components/comparison-strip";
import { Reveal } from "@/components/sections/home-motion";
import { imageOptimizationProps } from "@/lib/image-source";
import type { ComparisonSeo } from "@/lib/comparisons";
import type { Faq } from "@/lib/site-types";

/** Aperçu de galerie préparé côté serveur (capture locale de la démo). */
export interface ServicesGalleryItem {
  slug: string;
  titleAr: string;
  titleEn: string;
  src: string;
}

export interface ServicesSocials {
  instagram?: string;
  facebook?: string;
  tiktok?: string;
  whatsapp?: string;
}

/**
 * Page « Open services » (/services) — composant client.
 *
 * Présentation éditoriale (refonte 2026-12-21, inspirée du langage visuel
 * des portfolios studios : fond blanc cassé, titres monumentaux, mots
 * accentués en italique, sections aérées, aucun empilement de cartes).
 * Les contenus restent ceux du dictionnaire i18n et de la configuration
 * vivante : prix lus dans les props, textes existants réutilisés, aucune
 * statistique ajoutée. La sélection de service est un contrôle natif
 * (<button>) navigable au clavier, le panneau se met à jour en douceur.
 */
export function ServicesHubView({
  services,
  comparisons,
  faqs,
  galleryItems = [],
  contactEmail,
  contactPhone,
  whatsappUrl,
  socials,
}: {
  services: ReadonlyArray<ServiceLike>;
  comparisons: ReadonlyArray<ComparisonSeo>;
  faqs: ReadonlyArray<Faq>;
  galleryItems?: ReadonlyArray<ServicesGalleryItem>;
  contactEmail?: string;
  contactPhone?: string;
  whatsappUrl?: string;
  socials?: ServicesSocials;
}) {
  const { locale, t } = useI18n();
  const ar = locale === "ar";
  const s = t.servicesHub;
  const pick = <T,>(arValue: T, enValue: T): T => (ar ? arValue : enValue);

  const [selectedId, setSelectedId] = useState<string>(services[0]?.id ?? "");
  const selected = services.find((service) => service.id === selectedId) ?? services[0];

  // Prix d'entrée du catalogue : calculé, jamais recopié. Si un tarif change
  // dans /admin, le hero, la réponse et la sélection suivent ensemble.
  const lowestPrice = lowestServicePrice(services, 19);
  const fromLabel = formatServicePrice(lowestPrice, ar ? "ar" : "en");

  const price = (id: string, fallback: number) =>
    formatMainPrice(serviceStartingPrice(services, id, fallback), "$");

  const fill = (template: string, values: Record<string, string | number>) =>
    Object.entries(values).reduce(
      (text, [key, value]) => text.replace(`{${key}}`, String(value)),
      template,
    );

  const answer = fill(pick(s.answerAr, s.answerEn), {
    count: services.length,
    restyle: price("restyle", 49),
    addSection: price("add-section", 19),
    slides: price("slides", 29),
    branding: price("branding", 39),
    landing: price("landing", 59),
    fix: price("fix-optimize", 90),
  });

  const disclaimer = pick(
    "هذه خدمات مستقلة بنطاق خاص، وليست رسوماً إلزامية لتخصيص المحتوى الأولي المشمول في عرض الموقع الأساسي. إنشاء نصوص أو صفحات أو تصميم جديد يختلف عن إدخال محتواك في نموذج موجود.",
    "These are separate scoped services, not mandatory fees for the initial content personalization included in the base website offer. Creating copy, pages or a new design is different from inserting your content into an existing model.",
  );

  const steps = [
    {
      num: "01",
      title: pick(s.step1TitleAr, s.step1TitleEn),
      desc: pick(s.step1DescAr, s.step1DescEn),
    },
    {
      num: "02",
      title: pick(s.step2TitleAr, s.step2TitleEn),
      desc: pick(s.step2DescAr, s.step2DescEn),
    },
    {
      num: "03",
      title: pick(s.step3TitleAr, s.step3TitleEn),
      desc: pick(s.step3DescAr, s.step3DescEn),
    },
  ];

  const explore = [
    { href: "/sectors", label: pick(s.linkSectorsAr, s.linkSectorsEn) },
    { href: "/demos", label: pick(s.linkDemosAr, s.linkDemosEn) },
    { href: "/pricing", label: pick(s.linkPricingAr, s.linkPricingEn) },
    { href: "/apps", label: pick(s.linkAppsAr, s.linkAppsEn) },
    { href: "/contact", label: pick(s.linkContactAr, s.linkContactEn) },
  ];

  const selectService = (id: string) => setSelectedId(id);
  const hoverSelect = (id: string) => {
    // Sélection au survol réservée aux pointeurs fins (souris/trackpad) :
    // sur tactile, seul le tap/clic choisit — jamais de changement surprise.
    if (window.matchMedia("(pointer: fine)").matches) setSelectedId(id);
  };
  const scrollTop = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };

  const selectedLanding = selected ? resolveServiceLanding(selected) : null;
  const socialLinks = [
    { label: "Instagram", href: socials?.instagram },
    { label: "Facebook", href: socials?.facebook },
    { label: "TikTok", href: socials?.tiktok },
    { label: "WhatsApp", href: whatsappUrl ?? socials?.whatsapp },
  ].filter((link): link is { label: string; href: string } => Boolean(link.href));

  return (
    <div className="svc-root" dir={ar ? "rtl" : "ltr"}>
      {/* ── Hero : titre monumental en bas, description en bas de l'autre côté ── */}
      <section className="svc-hero">
        <div className="svc-container">
          <div className="svc-hero-top svc-in">
            <Link href="/" className="svc-crumb">
              <span aria-hidden="true">{ar ? "→" : "←"}</span>
              {pick(s.homeAr, s.homeEn)}
            </Link>
            <p className="svc-eyebrow">{pick(s.badgeAr, s.badgeEn)}</p>
          </div>

          <div className="svc-hero-bottom">
            <h1 className="svc-hero-title svc-in svc-in-1">
              {ar ? (
                <>
                  خدمات رقمية سريعة بأسعار <span className="svc-accent">معلنة</span> — طرابلس،
                  ليبيا
                </>
              ) : (
                <>
                  Fast digital services at <span className="svc-accent">published prices</span> —
                  Tripoli, Libya
                </>
              )}
            </h1>
            <div className="svc-hero-desc svc-in svc-in-2">
              <p>
                {renderTemplate(pick(s.heroTextAr, s.heroTextEn), {
                  from: fromLabel,
                  delivery: ar ? "24 ساعة" : "24 hours",
                })}
              </p>
              {ar && (
                <p className="svc-hero-desc-en" dir="ltr">
                  {renderTemplate(s.heroSecondaryEn, {
                    from: formatServicePrice(lowestPrice, "en"),
                    delivery: "24 hours",
                  })}
                </p>
              )}
              <div className="svc-hero-actions">
                <Link href="/contact" className="svc-btn svc-btn-primary">
                  {pick(s.ctaQuoteAr, s.ctaQuoteEn)}
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link href="/pricing" className="svc-text-link">
                  {pick(s.ctaPricingAr, s.ctaPricingEn)}
                </Link>
              </div>
            </div>
          </div>

          <div id="services-answer" className="svc-answer">
            <p>
              <strong>{pick(s.shortAr, s.shortEn)}</strong> {answer}
            </p>
          </div>
        </div>
      </section>

      {/* ── Présentation éditoriale ── */}
      <section className="svc-section" aria-labelledby="svc-about-title">
        <div className="svc-container">
          <Reveal>
            <p className="svc-eyebrow">
              <span className="svc-eyebrow-line" aria-hidden="true" />
              {pick("من نحن", "About")}
            </p>
            <h2 id="svc-about-title" className="svc-statement">
              {ar ? (
                <>
                  أهلاً، نحن <span className="svc-accent">نخبة</span> — الفريق خلف هذه الصفحة.
                  <br />
                  مهام صغيرة، تُنجز <span className="svc-accent">بإتقان.</span>
                </>
              ) : (
                <>
                  {"Hi, we're "}
                  <span className="svc-accent">Nukhba</span>
                  {" — the studio behind this page."}
                  <br />
                  {"Small tasks, "}
                  <span className="svc-accent">finished properly.</span>
                </>
              )}
            </h2>
            <p className="svc-lead">
              {pick(
                "مقرّنا طرابلس، ليبيا، ونعمل عن بُعد حول العالم: مهام رقمية بنطاق ثابت — إعادة تصميم، قسم جديد، عرض تقديمي، هوية بصرية، صفحة هبوط أو إصلاح — نتفق على السعر والنطاق كتابياً قبل البدء.",
                "Based in Tripoli, Libya and working remotely worldwide, we take on fixed-scope digital tasks — a restyle, a new section, a deck, an identity, a landing page, a fix — each agreed in writing with a fixed price before work starts.",
              )}
            </p>
          </Reveal>
        </div>
      </section>

      {/* ── Pourquoi nous : trois arguments éditoriaux, faits réels ── */}
      <section className="svc-section" aria-labelledby="svc-why-title">
        <div className="svc-container">
          <Reveal>
            <p className="svc-eyebrow">
              <span className="svc-eyebrow-line" aria-hidden="true" />
              {pick(s.badgeAr, s.badgeEn)}
            </p>
            <h2 id="svc-why-title" className="svc-big-title">
              {ar ? (
                <>
                  لماذا العمل <span className="svc-accent">معنا</span>
                </>
              ) : (
                <>
                  Why work with <span className="svc-accent">us</span>
                </>
              )}
            </h2>
            <div className="svc-stats">
              <p className="svc-stat">
                <span className="svc-stat-value">{services.length}</span>
                <span className="svc-stat-label">
                  {pick("خدمات جاهزة للتنفيذ", "ready-to-run services")}
                </span>
              </p>
              <p className="svc-stat">
                <span className="svc-stat-value">{fromLabel}</span>
                <span className="svc-stat-label">{pick("سعر البداية", "starting price")}</span>
              </p>
            </div>
          </Reveal>
          <div className="svc-why-grid">
            <Reveal>
              <article className="svc-why-block">
                <span className="svc-why-num" aria-hidden="true">
                  01
                </span>
                <h3>{pick(s.bulletPriceAr, s.bulletPriceEn)}</h3>
                <p>{pick(s.gridSubAr, s.gridSubEn)}</p>
              </article>
            </Reveal>
            <Reveal delay={0.08}>
              <article className="svc-why-block">
                <span className="svc-why-num" aria-hidden="true">
                  02
                </span>
                <h3>{pick(s.bulletDeliveryAr, s.bulletDeliveryEn)}</h3>
                <p>{pick(s.step2DescAr, s.step2DescEn)}</p>
              </article>
            </Reveal>
            <Reveal delay={0.16}>
              <article className="svc-why-block">
                <span className="svc-why-num" aria-hidden="true">
                  03
                </span>
                <h3>{pick(s.bulletRevisionsAr, s.bulletRevisionsEn)}</h3>
                <p>{pick(s.step3DescAr, s.step3DescEn)}</p>
              </article>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ── Galerie : travaux réels, composition asymétrique ── */}
      {galleryItems.length > 0 && (
        <section className="svc-section svc-gallery" aria-labelledby="svc-gallery-title">
          <div className="svc-container">
            <Reveal>
              <div className="svc-section-head">
                <div>
                  <p className="svc-eyebrow">
                    <span className="svc-eyebrow-line" aria-hidden="true" />
                    {pick("أعمال مختارة", "Selected work")}
                  </p>
                  <h2 id="svc-gallery-title" className="svc-big-title">
                    {ar ? (
                      <>
                        أعمال حقيقية، <span className="svc-accent">لا وعود</span>
                      </>
                    ) : (
                      <>
                        Proof, <span className="svc-accent">not promises.</span>
                      </>
                    )}
                  </h2>
                </div>
                <p className="svc-head-text">
                  {pick(
                    "لقطات من معرض أعمالنا الحية. افتح أي نموذج وتأمّل التفاصيل — يبدأ مشروعك من نموذج مشابه.",
                    "Screenshots from our live examples gallery. Open one and look closely — your project starts from a model like these.",
                  )}
                </p>
              </div>
            </Reveal>
            <div className="svc-shots">
              {galleryItems.map((item, index) => (
                <Reveal key={item.slug} className={`svc-shot-cell svc-shot-cell-${index + 1}`} y={36}>
                  <Link href={`/demos/${item.slug}`} className="svc-shot group">
                    <span className="svc-shot-media">
                      <Image
                        src={item.src}
                        alt=""
                        fill
                        sizes="(max-width: 767px) 92vw, (max-width: 1100px) 48vw, 36vw"
                        loading="lazy"
                        className="svc-shot-img"
                        {...imageOptimizationProps(item.src)}
                      />
                    </span>
                    <span className="svc-shot-caption">
                      <span>{pick(item.titleAr, item.titleEn)}</span>
                      <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </span>
                  </Link>
                </Reveal>
              ))}
            </div>
            <Reveal>
              <Link href="/demos" className="svc-text-link svc-gallery-more">
                {pick(s.linkDemosAr, s.linkDemosEn)}
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Reveal>
          </div>
        </section>
      )}

      {/* ── Sélection de service : liste éditoriale + panneau de détail ── */}
      <section className="svc-section" aria-labelledby="svc-services-title">
        <div className="svc-container">
          <Reveal>
            <p className="svc-eyebrow">
              <span className="svc-eyebrow-line" aria-hidden="true" />
              {pick("خدماتنا", "Services")}
            </p>
            <h2 id="svc-services-title" className="svc-big-title">
              {fill(pick(s.gridTitleAr, s.gridTitleEn), { count: services.length })}
            </h2>
            <p className="svc-head-text">
              {pick(s.gridSubAr, s.gridSubEn)}
              {ar && <span className="svc-head-text-en"> · {s.gridSubEn}</span>}
            </p>
          </Reveal>

          <div className="svc-picker">
            <div
              className="svc-list"
              role="group"
              aria-label={pick("اختر خدمة", "Choose a service")}
            >
              {services.map((service, index) => {
                const active = service.id === selected?.id;
                return (
                  <button
                    key={service.id}
                    type="button"
                    className={`svc-option${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => selectService(service.id)}
                    onMouseEnter={() => hoverSelect(service.id)}
                    onFocus={() => selectService(service.id)}
                  >
                    <span className="svc-option-num" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="svc-option-title">
                      {pick(service.titleAr, service.titleEn)}
                    </span>
                    {(service.badgeAr || service.badgeEn) && (
                      <span className="svc-badge">
                        {pick(service.badgeAr ?? "", service.badgeEn ?? "")}
                      </span>
                    )}
                    <ArrowUpRight className="svc-option-arrow" aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            {selected && selectedLanding && (
              <div className="svc-panel" key={selected.id} aria-live="polite">
                <h3 className="svc-panel-title">
                  <Link href={servicePath(selected.id)} className="svc-panel-link">
                    {pick(selected.titleAr, selected.titleEn)}
                  </Link>
                </h3>
                <p className="svc-panel-desc">{pick(selected.descAr, selected.descEn)}</p>
                {ar && (
                  <p className="svc-panel-desc-en" dir="ltr">
                    {selected.descEn}
                  </p>
                )}
                <ul className="svc-features">
                  {(ar ? selected.featuresAr : selected.featuresEn).map((feature) => (
                    <li key={feature}>
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
                <div className="svc-panel-foot">
                  <p className="svc-price">
                    <span className="svc-price-from">{pick(s.fromAr, s.fromEn)}</span>
                    <span className="svc-price-value">
                      <Price usd={selected.priceFromUsd} />
                    </span>
                  </p>
                  <p className="svc-delivery">
                    {fill(pick(s.deliveryAr, s.deliveryEn), {
                      value: pick(selectedLanding.deliveryAr, selectedLanding.deliveryEn),
                    })}
                  </p>
                  <div className="svc-panel-actions">
                    <Link href={servicePath(selected.id)} className="svc-btn svc-btn-primary">
                      {pick(s.detailsAr, s.detailsEn)}
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                    <Link href="/contact" className="svc-text-link">
                      {pick(s.ctaQuoteAr, s.ctaQuoteEn)}
                    </Link>
                  </div>
                </div>
                <p className="svc-disclaimer">{disclaimer}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Comparaisons — après la sélection des prestations : le visiteur qui hésite
          trouve ici la réponse comparative avant de passer au processus. */}
      <div className="svc-compare-wrap">
        <ComparisonStrip items={comparisons} />
      </div>

      {/* ── Organisation : les trois étapes, en lignes numérotées ── */}
      <section className="svc-section" aria-labelledby="svc-steps-title">
        <div className="svc-container">
          <Reveal>
            <p className="svc-eyebrow">
              <span className="svc-eyebrow-line" aria-hidden="true" />
              {pick("كيف نعمل", "How it works")}
            </p>
            <h2 id="svc-steps-title" className="svc-big-title">
              {pick(s.stepsTitleAr, s.stepsTitleEn)}
            </h2>
            <p className="svc-head-text">{pick(s.stepsSubAr, s.stepsSubEn)}</p>
          </Reveal>
          <Reveal>
            <ol className="svc-rows">
              {steps.map((step) => (
                <li key={step.num} className="svc-row">
                  <span className="svc-row-num" aria-hidden="true">
                    {step.num}
                  </span>
                  <h3 className="svc-row-title">{step.title}</h3>
                  <p className="svc-row-desc">{step.desc}</p>
                </li>
              ))}
            </ol>
          </Reveal>
        </div>
      </section>

      {/* ── FAQ ── */}
      <section className="svc-section" aria-labelledby="svc-faq-title">
        <div className="svc-container">
          <Reveal>
            <h2 id="svc-faq-title" className="svc-big-title">
              {pick(s.faqTitleAr, s.faqTitleEn)}
            </h2>
            <p className="svc-head-text">
              {pick(s.faqSubAr, s.faqSubEn)}
              {ar && <span className="svc-head-text-en"> · {s.faqSubEn}</span>}
            </p>
          </Reveal>
          <Reveal>
            <div className="svc-faq-grid">
              {faqs.map((faq) => (
                <article key={faq.qAr} className="svc-faq-item">
                  <h3>{pick(faq.qAr, faq.qEn)}</h3>
                  <p>{pick(faq.aAr, faq.aEn)}</p>
                </article>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── Contact ── */}
      <section className="svc-section svc-contact" aria-labelledby="svc-contact-title">
        <div className="svc-container">
          <Reveal>
            <p className="svc-eyebrow">
              <span className="svc-eyebrow-line" aria-hidden="true" />
              {pick("تواصل معنا", "Get in touch")}
            </p>
            <h2 id="svc-contact-title" className="svc-contact-title">
              {ar ? (
                <>
                  قل مرحباً — أخبرنا <span className="svc-accent">بماذا تحتاج.</span>
                </>
              ) : (
                <>
                  Say hello — tell us <span className="svc-accent">what you need.</span>
                </>
              )}
            </h2>
            <p className="svc-lead">
              {pick(
                "أرسل رابط موقعك أو الملف المطلوب وما تريد الوصول إليه — نرد خلال أوقات العمل بعرض سعر ثابت مكتوب، بلا التزام.",
                "Send your site link or file and what you want to achieve — we reply during opening hours with a written fixed-price quote, no commitment.",
              )}
            </p>
            <div className="svc-contact-actions">
              <Link href="/contact" className="svc-btn svc-btn-primary">
                {pick(s.ctaQuoteAr, s.ctaQuoteEn)}
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              {whatsappUrl && (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="svc-btn svc-btn-outline"
                >
                  WhatsApp
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
              <Link href="/pricing" className="svc-text-link">
                {pick(s.ctaPricingAr, s.ctaPricingEn)}
              </Link>
            </div>
            {(contactEmail || contactPhone) && (
              <ul className="svc-contact-list">
                {contactEmail && (
                  <li>
                    <span>{pick("البريد الإلكتروني", "Email")}</span>
                    <a href={`mailto:${contactEmail}`} dir="ltr">
                      {contactEmail}
                    </a>
                  </li>
                )}
                {contactPhone && (
                  <li>
                    <span>{pick("الهاتف", "Phone")}</span>
                    <a href={`tel:${contactPhone.replace(/\s/g, "")}`} dir="ltr">
                      {contactPhone}
                    </a>
                  </li>
                )}
              </ul>
            )}
            <div className="svc-explore">
              <p className="svc-explore-label">{pick(s.exploreAr, s.exploreEn)}</p>
              <div className="svc-explore-links">
                {explore.map((link) => (
                  <Link key={link.href} href={link.href} className="svc-chip">
                    {link.label}
                  </Link>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── Conclusion sobre : signature + réseaux + retour en haut ── */}
      <div className="svc-closing">
        <div className="svc-container">
          <p className="svc-wordmark" aria-hidden="true" translate="no">
            Nukhba
          </p>
          <div className="svc-closing-row">
            <p className="svc-closing-brand">
              {pick("استوديو نخبة — طرابلس، ليبيا", "Nukhba Studio — Tripoli, Libya")}
            </p>
            {socialLinks.length > 0 && (
              <ul className="svc-socials">
                {socialLinks.map((link) => (
                  <li key={link.label}>
                    <a href={link.href} target="_blank" rel="noopener noreferrer">
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="svc-top-btn" onClick={scrollTop}>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
              {pick("العودة إلى الأعلى", "Back to top")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
