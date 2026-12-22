"use client";

import { useState } from "react";
import Image from "next/image";
import { LocalizedLink as Link } from "@/components/localized-link";
import { ArrowUp, ArrowUpRight, Check, RefreshCcw, Tag, Timer } from "lucide-react";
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
import { ReferenceHeader } from "./reference-header";
import { PixelEdge } from "./pixel-edge";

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
 * Expérience autonome de la page /services (refonte 2026-12-21, §3 du cahier).
 *
 * Reconstruite d'après la capture pleine page de cnsl404.com
 * (docs/2026-12-21-cnsl404-reference-analysis.md) : header fixe à capsule,
 * hero halftone + titre à italiques, skyline pixel, bande noire wordmark
 * embossé, grand vide, « Why » asymétrique, selected work sombre, services
 * en sélecteur radio, processus chronologique, FAQ éditoriale, pill géante
 * de contact et footer local. Tous les contenus, prix et délais restent
 * ceux du dictionnaire i18n et de la configuration vivante (props serveur) :
 * aucun montant n'est figé ici.
 */
export function ServicesExperience({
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
  const selectedLanding = selected ? resolveServiceLanding(selected) : null;
  const [copied, setCopied] = useState(false);

  // Prix d'entrée calculé depuis les données vivantes — jamais recopié.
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

  const whyItems = [
    { icon: Tag, title: pick(s.bulletPriceAr, s.bulletPriceEn), desc: pick(s.gridSubAr, s.gridSubEn) },
    { icon: Timer, title: pick(s.bulletDeliveryAr, s.bulletDeliveryEn), desc: pick(s.step2DescAr, s.step2DescEn) },
    { icon: RefreshCcw, title: pick(s.bulletRevisionsAr, s.bulletRevisionsEn), desc: pick(s.step3DescAr, s.step3DescEn) },
  ];
  const steps = [
    { num: "01", title: pick(s.step1TitleAr, s.step1TitleEn), desc: pick(s.step1DescAr, s.step1DescEn) },
    { num: "02", title: pick(s.step2TitleAr, s.step2TitleEn), desc: pick(s.step2DescAr, s.step2DescEn) },
    { num: "03", title: pick(s.step3TitleAr, s.step3TitleEn), desc: pick(s.step3DescAr, s.step3DescEn) },
  ];
  const explore = [
    { href: "/sectors", label: pick(s.linkSectorsAr, s.linkSectorsEn) },
    { href: "/demos", label: pick(s.linkDemosAr, s.linkDemosEn) },
    { href: "/pricing", label: pick(s.linkPricingAr, s.linkPricingEn) },
    { href: "/apps", label: pick(s.linkAppsAr, s.linkAppsEn) },
    { href: "/contact", label: pick(s.linkContactAr, s.linkContactEn) },
  ];
  const socialLinks = [
    { label: "Instagram", href: socials?.instagram },
    { label: "Facebook", href: socials?.facebook },
    { label: "TikTok", href: socials?.tiktok },
    { label: "WhatsApp", href: whatsappUrl ?? socials?.whatsapp },
  ].filter((link): link is { label: string; href: string } => Boolean(link.href));

  const selectService = (id: string) => setSelectedId(id);
  const hoverSelect = (id: string) => {
    if (window.matchMedia("(pointer: fine)").matches) setSelectedId(id);
  };
  const scrollTop = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };
  const copyEmail = async () => {
    if (!contactEmail) return;
    try {
      await navigator.clipboard.writeText(contactEmail);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="svc2-root" dir={ar ? "rtl" : "ltr"}>
      <ReferenceHeader />

      {/* ── Hero : halftone, titre monumental, description à droite ── */}
      <section className="svc2-hero">
        <p className="svc2-halftone svc2-in" dir="ltr" aria-hidden="true" translate="no">
          NOKHBA
        </p>
        <div className="svc2-hero-grid">
          <h1 className="svc2-hero-title svc2-in svc2-in-1">
            {ar ? (
              <>
                خدمات رقمية سريعة بأسعار <span className="svc2-accent">معلنة</span> — طرابلس،
                ليبيا
              </>
            ) : (
              <>
                Fast digital services at <span className="svc2-accent">published prices</span> —
                Tripoli, Libya
              </>
            )}
          </h1>
          <div className="svc2-in svc2-in-2">
            <p className="svc2-hero-desc">
              {renderTemplate(pick(s.heroTextAr, s.heroTextEn), {
                from: fromLabel,
                delivery: ar ? "24 ساعة" : "24 hours",
              })}
            </p>
            {ar && (
              <p className="svc2-hero-desc-en" dir="ltr">
                {renderTemplate(s.heroSecondaryEn, {
                  from: formatServicePrice(lowestPrice, "en"),
                  delivery: "24 hours",
                })}
              </p>
            )}
            <div className="svc2-hero-actions">
              <Link href="/contact" className="svc2-btn-dark">
                {pick(s.ctaQuoteAr, s.ctaQuoteEn)}
                <ArrowUpRight className="svc2-arrow h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href="/pricing" className="svc2-text-link">
                {pick(s.ctaPricingAr, s.ctaPricingEn)}
              </Link>
            </div>
          </div>
        </div>

        <div id="services-answer" className="svc2-answer svc2-in svc2-in-3">
          <p>
            <strong>{pick(s.shortAr, s.shortEn)}</strong> {answer}
          </p>
        </div>
        <PixelEdge className="svc2-pixel svc2-in svc2-in-4" />
      </section>

      {/* ── Bande noire : wordmark embossé, grand vide, bande pixel fine ── */}
      <div className="svc2-band">
        <p className="svc2-wordmark" dir="ltr" aria-hidden="true" translate="no">
          NOKHBA
        </p>
      </div>
      <div className="svc2-void" aria-hidden="true" />
      <div className="svc2-thinband" aria-hidden="true">
        <PixelEdge down className="svc2-pixel" />
      </div>

      {/* ── Why : titre à gauche, trois arguments à droite, boîtes stats ── */}
      <section className="svc2-section" id="svc2-about" aria-labelledby="svc2-why-title">
        <div className="svc2-why-grid">
          <div className="svc2-why-left">
            <Reveal>
              <p className="svc2-eyebrow">
                {pick(s.badgeAr, s.badgeEn)}
              </p>
              <h2 id="svc2-why-title" className="svc2-title">
                {ar ? (
                  <>
                    لماذا العمل <span className="svc2-accent">معنا</span>
                  </>
                ) : (
                  <>
                    Why work with <span className="svc2-accent">us</span>
                  </>
                )}
              </h2>
              <p className="svc2-head-text">
                {ar
                  ? "مقرّنا طرابلس، ليبيا، ونعمل عن بُعد حول العالم: مهام رقمية بنطاق ثابت — إعادة تصميم، قسم جديد، عرض تقديمي، هوية بصرية، صفحة هبوط أو إصلاح — نتفق على السعر والنطاق كتابياً قبل البدء."
                  : "Based in Tripoli, Libya and working remotely worldwide, we take on fixed-scope digital tasks — a restyle, a new section, a deck, an identity, a landing page, a fix — each agreed in writing with a fixed price before work starts."}
              </p>
            </Reveal>
            <Reveal delay={0.1}>
              <div className="svc2-stats">
                <p className="svc2-stat">
                  <span className="svc2-stat-value">{services.length}</span>
                  <span className="svc2-stat-label">{pick("خدمات جاهزة للتنفيذ", "ready-to-run services")}</span>
                </p>
                <p className="svc2-stat">
                  <span className="svc2-stat-value">{fromLabel}</span>
                  <span className="svc2-stat-label">{pick("سعر البداية", "starting price")}</span>
                </p>
              </div>
            </Reveal>
          </div>
          <div className="svc2-why-right">
            {whyItems.map((item, index) => (
              <Reveal key={item.title} delay={index * 0.08}>
                <div className="svc2-why-item">
                  <item.icon aria-hidden="true" />
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
        <Reveal>
          <div className="svc2-center-actions">
            <a href="#svc2-work" className="svc2-btn-dark">
              {pick("شاهد الأعمال المختارة", "See selected work")}
            </a>
            <Link href="/contact" className="svc2-btn-outline">
              {pick(s.ctaQuoteAr, s.ctaQuoteEn)}
            </Link>
          </div>
        </Reveal>
      </section>

      {/* ── Sombre continu : selected work, services, comparaison ── */}
      <div className="svc2-dark">
        {galleryItems.length > 0 && (
          <section id="svc2-work" aria-labelledby="svc2-work-title">
            <div className="svc2-work-head">
              <Reveal>
                <div className="svc2-work-head-row">
                  <div>
                    <p className="svc2-eyebrow svc2-eyebrow-onblack">
                      {pick("أعمال مختارة", "Selected work")}
                    </p>
                    <h2 id="svc2-work-title" className="svc2-title">
                      {ar ? (
                        <>
                          أعمال حقيقية، <span className="svc2-accent">لا وعود</span>
                        </>
                      ) : (
                        <>
                          Proof, <span className="svc2-accent">not promises.</span>
                        </>
                      )}
                    </h2>
                  </div>
                  <p className="svc2-work-note">
                    {pick(
                      "لقطات من معرض أعمالنا الحية. افتح أي نموذج وتأمّل التفاصيل — يبدأ مشروعك من نموذج مشابه.",
                      "Screenshots from our live examples gallery. Open one and look closely — your project starts from a model like these.",
                    )}{" "}
                    <Link href="/demos" className="svc2-text-link" style={{ color: "inherit" }}>
                      {pick(s.linkDemosAr, s.linkDemosEn)}
                    </Link>
                  </p>
                </div>
              </Reveal>
            </div>
            <div className="svc2-panels">
              {galleryItems.slice(0, 3).map((item) => (
                <Reveal key={item.slug} y={32}>
                  <Link href={`/demos/${item.slug}`} className="svc2-panel">
                    <span className="svc2-panel-media">
                      <Image
                        src={item.src}
                        alt=""
                        fill
                        sizes="(max-width: 767px) 100vw, 34vw"
                        loading="lazy"
                        className="svc2-panel-img"
                        {...imageOptimizationProps(item.src)}
                      />
                    </span>
                    <span className="svc2-panel-caption">
                      <span>{pick(item.titleAr, item.titleEn)}</span>
                      <ArrowUpRight className="svc2-arrow" aria-hidden="true" />
                    </span>
                  </Link>
                </Reveal>
              ))}
            </div>
          </section>
        )}

        <section className="svc2-services" id="svc2-services" aria-labelledby="svc2-services-title">
          <Reveal>
            <p className="svc2-eyebrow svc2-eyebrow-onblack">{pick("خدماتنا", "Services")}</p>
            <h2 id="svc2-services-title" className="svc2-title">
              {fill(pick(s.gridTitleAr, s.gridTitleEn), { count: services.length })}
            </h2>
            <p className="svc2-head-text svc2-head-text-onblack">
              {pick(s.gridSubAr, s.gridSubEn)}
              {ar && <span> · {s.gridSubEn}</span>}
            </p>
          </Reveal>

          <div className="svc2-picker">
            <div>
              <p className="svc2-picker-label">{pick("اختر خدمة", "Choose a service")}</p>
              <div role="group" aria-label={pick("اختر خدمة", "Choose a service")}>
                {services.map((service) => {
                  const active = service.id === selected?.id;
                  return (
                    <button
                      key={service.id}
                      type="button"
                      className={`svc2-radio${active ? " is-active" : ""}`}
                      aria-pressed={active}
                      onClick={() => selectService(service.id)}
                      onMouseEnter={() => hoverSelect(service.id)}
                      onFocus={() => selectService(service.id)}
                    >
                      <span className="svc2-radio-dot" aria-hidden="true" />
                      <span className="svc2-radio-title">{pick(service.titleAr, service.titleEn)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {selected && (
              <div key={selected.id} className="svc2-panel-detail" aria-live="polite">
                <h3 className="svc2-panel-title">
                  <Link href={servicePath(selected.id)} className="svc2-panel-link">
                    {pick(selected.titleAr, selected.titleEn)}
                  </Link>
                </h3>
                <p className="svc2-panel-desc">{pick(selected.descAr, selected.descEn)}</p>
                {ar && (
                  <p className="svc2-panel-desc-en" dir="ltr">
                    {selected.descEn}
                  </p>
                )}
                <ul className="svc2-features">
                  {(ar ? selected.featuresAr : selected.featuresEn).map((feature) => (
                    <li key={feature}>
                      <Check aria-hidden="true" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {selected && selectedLanding && (
              <div key={`price-${selected.id}`} className="svc2-panel-detail">
                <p className="svc2-price-label">{pick(s.fromAr, s.fromEn)}</p>
                <p className="svc2-price-value">
                  <Price usd={selected.priceFromUsd} />
                </p>
                <p className="svc2-delivery">
                  {fill(pick(s.deliveryAr, s.deliveryEn), {
                    value: pick(selectedLanding.deliveryAr, selectedLanding.deliveryEn),
                  })}
                </p>
                <div className="svc2-panel-actions">
                  <Link href={servicePath(selected.id)} className="svc2-btn-light">
                    {pick(s.detailsAr, s.detailsEn)}
                    <ArrowUpRight className="svc2-arrow h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link href="/contact" className="svc2-btn-ghost-dark">
                    {pick(s.ctaQuoteAr, s.ctaQuoteEn)}
                  </Link>
                </div>
                <p className="svc2-disclaimer">{disclaimer}</p>
              </div>
            )}
          </div>

          <div className="svc2-compare-dark">
            <ComparisonStrip items={comparisons} />
          </div>
        </section>
      </div>

      {/* ── Processus : chronologie en lignes ── */}
      <section className="svc2-section" id="svc2-process" aria-labelledby="svc2-steps-title">
        <Reveal>
          <p className="svc2-eyebrow">{pick("كيف نعمل", "How it works")}</p>
          <h2 id="svc2-steps-title" className="svc2-title">
            {pick(s.stepsTitleAr, s.stepsTitleEn)}
          </h2>
          <p className="svc2-head-text">{pick(s.stepsSubAr, s.stepsSubEn)}</p>
        </Reveal>
        <Reveal>
          <ol className="svc2-steps">
            {steps.map((step) => (
              <li key={step.num} className="svc2-step">
                <span className="svc2-step-num" aria-hidden="true">{step.num}</span>
                <h3 className="svc2-step-title">{step.title}</h3>
                <p className="svc2-step-desc">{step.desc}</p>
              </li>
            ))}
          </ol>
        </Reveal>
      </section>

      {/* ── FAQ éditoriale ── */}
      <section className="svc2-section" id="svc2-faq" aria-labelledby="svc2-faq-title" style={{ paddingTop: 0 }}>
        <Reveal>
          <p className="svc2-eyebrow">{pick(s.faqTitleAr, s.faqTitleEn)}</p>
          <h2 id="svc2-faq-title" className="svc2-title">
            {pick(s.faqTitleAr, s.faqTitleEn)}
          </h2>
          <p className="svc2-head-text">
            {pick(s.faqSubAr, s.faqSubEn)}
            {ar && <span> · {s.faqSubEn}</span>}
          </p>
        </Reveal>
        <Reveal>
          <div className="svc2-faq-list">
            {faqs.map((faq) => (
              <article key={faq.qAr} className="svc2-faq-item">
                <h3>{pick(faq.qAr, faq.qEn)}</h3>
                <p>{pick(faq.aAr, faq.aEn)}</p>
              </article>
            ))}
          </div>
        </Reveal>
      </section>

      {/* ── Contact sombre : pill géante ── */}
      <section className="svc2-contact" id="svc2-contact" aria-labelledby="svc2-contact-title">
        <Reveal>
          <p className="svc2-eyebrow svc2-eyebrow-onblack">{pick("تواصل معنا", "Get in touch")}</p>
          <h2 id="svc2-contact-title" className="svc2-contact-title">
            {ar ? (
              <>
                قل مرحباً — أخبرنا <span className="svc2-accent">بماذا تحتاج.</span>
              </>
            ) : (
              <>
                Say hello — tell us <span className="svc2-accent">what you need.</span>
              </>
            )}
          </h2>
          <p className="svc2-contact-lead">
            {pick(
              "أرسل رابط موقعك أو الملف المطلوب وما تريد الوصول إليه — نرد خلال أوقات العمل بعرض سعر ثابت مكتوب، بلا التزام.",
              "Send your site link or file and what you want to achieve — we reply during opening hours with a written fixed-price quote, no commitment.",
            )}
          </p>
          <Link href="/contact" className="svc2-giant-pill">
            <span>{pick(s.ctaQuoteAr, s.ctaQuoteEn)}</span>
            <span className="svc2-giant-circle" aria-hidden="true">
              <ArrowUpRight className="svc2-arrow" />
            </span>
          </Link>
          <div className="svc2-contact-actions">
            {whatsappUrl && (
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="svc2-btn-ghost-dark">
                WhatsApp
                <ArrowUpRight className="svc2-arrow h-4 w-4" aria-hidden="true" />
              </a>
            )}
            <Link href="/pricing" className="svc2-text-link" style={{ color: "inherit" }}>
              {pick(s.ctaPricingAr, s.ctaPricingEn)}
            </Link>
          </div>
          {(contactEmail || contactPhone) && (
            <ul className="svc2-contact-list">
              {contactEmail && (
                <li>
                  <span className="svc2-cl-label">{pick("البريد الإلكتروني", "Email")}</span>
                  <a href={`mailto:${contactEmail}`} dir="ltr">{contactEmail}</a>
                </li>
              )}
              {contactPhone && (
                <li>
                  <span className="svc2-cl-label">{pick("الهاتف", "Phone")}</span>
                  <a href={`tel:${contactPhone.replace(/\s/g, "")}`} dir="ltr">{contactPhone}</a>
                </li>
              )}
            </ul>
          )}
          <div className="svc2-explore">
            <p className="svc2-explore-label">{pick(s.exploreAr, s.exploreEn)}</p>
            <div className="svc2-explore-links">
              {explore.map((link) => (
                <Link key={link.href} href={link.href}>
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
        </Reveal>
      </section>

      {/* ── Footer local : statut / e-mail + copie / réseaux, dégradé ── */}
      <footer className="svc2-footer">
        <div className="svc2-footer-grid">
          <div>
            <p className="svc2-footer-label">{pick("الحالة", "Status")}</p>
            <p className="svc2-footer-value">
              <span className="svc2-status-dot" aria-hidden="true" />
              {pick(s.badgeAr, s.badgeEn)}
            </p>
          </div>
          {contactEmail && (
            <div className="svc2-footer-center">
              <p className="svc2-footer-label">{pick("البريد الإلكتروني", "Email")}</p>
              <p className="svc2-footer-value">
                <span dir="ltr">{contactEmail}</span>
                <button type="button" className="svc2-copy-btn" onClick={copyEmail} aria-live="polite">
                  {copied ? pick("تم النسخ", "Copied") : pick("نسخ", "Copy")}
                </button>
              </p>
            </div>
          )}
          {socialLinks.length > 0 && (
            <div className="svc2-footer-socials">
              <span className="svc2-footer-label" style={{ margin: 0 }}>{pick("تابعنا", "Elsewhere")}</span>
              {socialLinks.map((link) => (
                <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer">
                  {link.label}
                  <ArrowUpRight className="svc2-arrow" aria-hidden="true" />
                </a>
              ))}
            </div>
          )}
        </div>
        <div className="svc2-footer-fade" aria-hidden="true" />
        <div className="svc2-footer-final">
          <p className="svc2-footer-brand" translate="no">
            {pick("نخبة — طرابلس، ليبيا", "NUKHBA — TRIPOLI, LIBYA")}
          </p>
          <button type="button" className="svc2-top-btn" onClick={scrollTop}>
            {pick("العودة إلى الأعلى", "Back to top")}
            <ArrowUp aria-hidden="true" />
          </button>
        </div>
      </footer>
    </div>
  );
}
