"use client";

import { useState, type CSSProperties } from "react";
import Image from "next/image";
import { LocalizedLink as Link } from "@/components/localized-link";
import { imageOptimizationProps } from "@/lib/image-source";
import { whatsappLink } from "@/lib/utils";
import type { Locale } from "@/lib/locale";
import type { ServiceLike } from "@/lib/services";
import { ExperienceFooter } from "@/components/services-experience/footer";
import { ExperienceHeader } from "@/components/services-experience/header";
import { PageMotion } from "@/components/services-experience/motion";
import { Arrow, delay, Pill } from "@/components/services-experience/ui";
import type { ExperienceContact } from "@/components/services-experience/services-experience";
import type { ShowcaseApp, ShowcaseCat, ShowcaseDemo } from "@/lib/websites-apps";

const ROOT_ID = "websites-apps-experience";

/** Ordre des exemples dans la maquette (dossier « redesign page website creation »). */
const FEATURED = {
  hero: "elara-maison-beaute",
  diptych: ["fashion-2", "boutique-vetements-orientales"],
  alternate: ["maison-tripoli-meubles", "al-bay-family-restaurant", "hala-perfumes"],
  big: "toy-store-tripoly",
  duo: ["myphone-tripoli", "tulin-magazin"],
} as const;

const ALTERNATE_NUMBERS = ["04", "05", "06"];

const DEVICE_SIZES = "(max-width: 1024px) 92vw, 62vw";
const GALLERY_SIZES = "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw";

function Ring({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 300" className={className} aria-hidden="true">
      <defs>
        <path id="wax-ring" d="M150,150 m-128,0 a128,128 0 1,1 256,0 a128,128 0 1,1 -256,0" />
      </defs>
      <text direction="ltr" fill="currentColor" fontSize="15" fontWeight="700" letterSpacing="5" className="svx-latin">
        <textPath href="#wax-ring" textLength="800">
          NOKHBA • DIGITAL STUDIO • TRIPOLI • WEB &amp; APPS •
        </textPath>
      </text>
    </svg>
  );
}

/** Navigateur + téléphone : la vitrine d'un exemple. */
function Devices({
  demo,
  flip,
  priority = false,
  domain,
  ar,
}: {
  demo: ShowcaseDemo;
  flip?: boolean;
  priority?: boolean;
  domain: string;
  ar: boolean;
}) {
  return (
    <Link
      href={`/demos/${demo.slug}`}
      className="wax-device"
      aria-label={ar ? `استعراض موقع ${demo.nameAr}` : `Open the ${demo.nameEn} site`}
    >
      <div className="wax-device-frame">
        <div className="wax-device-bar" dir="ltr">
          <i className="wax-device-dot" />
          <i className="wax-device-dot" />
          <i className="wax-device-dot wax-device-dot--signal" />
          <span className="wax-device-url">
            {domain}/demos/{demo.slug}
          </span>
        </div>
        <div className="wax-shot-host wax-device-shot">
          <Image
            src={demo.img}
            alt={ar ? demo.altAr : demo.altEn}
            fill
            sizes={DEVICE_SIZES}
            quality={80}
            {...imageOptimizationProps(demo.img)}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            decoding="async"
            className="wax-shot"
          />
        </div>
      </div>
      {demo.mobile ? (
        <div className={`wax-device-phone ${flip ? "wax-device-phone--right" : ""}`}>
          <div className="wax-shot-host wax-device-phone-shot">
            <Image
              src={demo.mobile}
              alt=""
              fill
              sizes="20vw"
              quality={80}
              {...imageOptimizationProps(demo.mobile)}
              loading="lazy"
              decoding="async"
              className="wax-shot"
            />
          </div>
        </div>
      ) : null}
    </Link>
  );
}

function Caption({
  demo,
  no,
  whatsapp,
  ar,
}: {
  demo: ShowcaseDemo;
  no: string;
  whatsapp: string;
  ar: boolean;
}) {
  const like = ar
    ? `مرحباً نخبة، أعجبني نموذج «${demo.nameAr}» وأريد موقعاً مثله.`
    : `Hello Nokhba, I like the "${demo.nameEn}" showcase and want a site like it.`;
  return (
    <div className="wax-caption">
      <p className="wax-caption-meta">
        <span className="wax-caption-num">{no}</span>
        <span className="wax-caption-rule" aria-hidden="true" />
        <span>{ar ? demo.kindAr : demo.kindEn}</span>
      </p>
      <h3 className="wax-caption-title">{ar ? demo.nameAr : demo.nameEn}</h3>
      <div className="svx-actions">
        <Pill href={`/demos/${demo.slug}`} tone="solid">
          {ar ? "تصفّح الموقع" : "Open the site"}
        </Pill>
        <a
          href={whatsappLink(whatsapp, like)}
          target="_blank"
          rel="noopener noreferrer"
          className="svx-ulink"
        >
          {ar ? "أريد مثله" : "I want one like it"}
        </a>
      </div>
    </div>
  );
}

function Strip({ words, rev }: { words: string[]; rev?: boolean }) {
  const row = [...words, ...words, ...words];
  return (
    <div className={`wax-marquee${rev ? " wax-marquee--rev" : ""}`}>
      {[0, 1].map((copy) => (
        <div key={copy} className="wax-marquee-group" aria-hidden={copy === 1}>
          {row.map((word, index) => (
            <span key={`${copy}-${index}`} className="wax-ribbon-item">
              {word}
              <i aria-hidden="true" />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function PriceSection({
  pricing,
  whatsapp,
  ar,
}: {
  pricing: { base: number; language: number; content: number };
  whatsapp: string;
  ar: boolean;
}) {
  const [langs, setLangs] = useState(0);
  const [cms, setCms] = useState(false);
  const [shop, setShop] = useState(false);
  const total = pricing.base + langs * pricing.language + (cms ? pricing.content : 0);
  const message = [
    ar ? "مرحباً نخبة، أريد موقعاً:" : "Hello Nokhba, I want a website:",
    `• ${ar ? "لغات إضافية" : "Extra languages"}: ${langs}`,
    `• ${ar ? "إدارة المحتوى" : "Content management"}: ${cms ? (ar ? "نعم" : "Yes") : ar ? "لا" : "No"}`,
    `• ${ar ? "متجر / حجز / دفع" : "Store / booking / payment"}: ${shop ? (ar ? "نعم (بعرض سعر)" : "Yes (quoted)") : ar ? "لا" : "No"}`,
    `${ar ? "تقدير إرشادي" : "Indicative estimate"}: ${total}${cms ? "+" : ""} USD`,
  ].join("\n");

  return (
    <section id="price" className="svx-sec svx-sheet" data-tone="signal">
      <div className="svx-wrap wax-price">
        <div>
          <p className="wax-price-label">{ar ? "موقعك يبدأ من" : "Your site starts at"}</p>
          <p className="wax-price-amount" aria-live="polite">
            ${total}
            {cms ? <span>+</span> : null}
          </p>
        </div>
        <div className="wax-price-options">
          <div className="wax-price-row">
            <span className="wax-price-label">{ar ? "لغات إضافية" : "Extra languages"}</span>
            {[0, 1, 2].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setLangs(n)}
                aria-pressed={langs === n}
                className="wax-chip"
              >
                {n === 0 ? (ar ? "لغة واحدة" : "One language") : `+${n}`}
              </button>
            ))}
          </div>
          <div className="wax-price-row">
            <button
              type="button"
              onClick={() => setCms((value) => !value)}
              aria-pressed={cms}
              className="wax-chip"
            >
              {ar ? "أعدّل المحتوى بنفسي" : "I edit content myself"}
            </button>
            <button
              type="button"
              onClick={() => setShop((value) => !value)}
              aria-pressed={shop}
              className="wax-chip"
            >
              {ar ? "متجر / حجز / دفع" : "Store / booking / payment"}
            </button>
          </div>
          <p className="wax-price-note">
            {ar
              ? "تقدير إرشادي: الأساس موقع ثابت بلغة واحدة دون قاعدة بيانات. الترجمة يقدّمها العميل، وإدارة المحتوى من $10، والمتجر والحجز والدفع بعرض سعر منفصل (غير محتسب هنا)."
              : "Indicative estimate: the base is a static site in one language with no database. Translation is provided by the client, content management starts at $10, and store, booking and payment are quoted separately (not included here)."}
          </p>
          <div className="svx-actions">
            <Pill href={whatsappLink(whatsapp, message)} tone="solid">
              {ar ? "أرسل عبر واتساب" : "Send on WhatsApp"}
            </Pill>
          </div>
        </div>
      </div>
    </section>
  );
}

export interface WebsitesAppsExperienceProps {
  locale: Locale;
  domain: string;
  demos: ReadonlyArray<ShowcaseDemo>;
  apps: ReadonlyArray<ShowcaseApp>;
  pricing: { base: number; language: number; content: number };
  services: ReadonlyArray<ServiceLike>;
  contact: ExperienceContact;
  year: number;
  manualMethods: string[];
  phoneCardEnabled: boolean;
}

export function WebsitesAppsExperience({
  locale,
  domain,
  demos,
  apps,
  pricing,
  services,
  contact,
  year,
  manualMethods,
  phoneCardEnabled,
}: WebsitesAppsExperienceProps) {
  const ar = locale === "ar";
  const label = (arabic: string, english: string) => (ar ? arabic : english);
  const [cat, setCat] = useState<ShowcaseCat | "all">("all");

  const bySlug = new Map(demos.map((demo) => [demo.slug, demo]));
  const pick = (slug: string) => bySlug.get(slug);
  const hero = pick(FEATURED.hero) ?? demos[0];
  const diptych = FEATURED.diptych.map(pick).filter((demo): demo is ShowcaseDemo => Boolean(demo));
  const alternate = FEATURED.alternate.map(pick).filter((demo): demo is ShowcaseDemo => Boolean(demo));
  const big = pick(FEATURED.big);
  const duo = FEATURED.duo.map(pick).filter((demo): demo is ShowcaseDemo => Boolean(demo));

  const cats: ReadonlyArray<{ id: ShowcaseCat | "all"; label: string }> = [
    { id: "all", label: label("الكل", "All") },
    { id: "beauty", label: label("تجميل وعطور", "Beauty & perfume") },
    { id: "fashion", label: label("أزياء", "Fashion") },
    { id: "food", label: label("مطاعم", "Restaurants") },
    { id: "home", label: label("مفروشات ومنزل", "Furniture & home") },
    { id: "tech", label: label("تقنية وأدوات", "Tech & tools") },
    { id: "kids", label: label("أطفال", "Kids") },
  ];
  const gallery = demos.filter((demo) => cat === "all" || demo.cat === cat);

  const sections = [
    { id: "gallery", label: label("النماذج", "Showcases") },
    { id: "apps", label: label("التطبيقات", "Apps") },
    { id: "price", label: label("السعر", "Pricing") },
  ];
  const siteLinks = [
    { href: "/services", label: label("الخدمات", "Services") },
    { href: "/demos", label: label("كل النماذج", "All showcases") },
    { href: "/pricing", label: label("الأسعار", "Pricing") },
    { href: "/sectors", label: label("القطاعات", "Sectors") },
    { href: "/apps", label: label("التطبيقات القادمة", "Upcoming apps") },
    { href: "/contact", label: label("Contact", "Contact") },
  ];
  const headerTexts = {
    sections: label("أقسام الصفحة", "On this page"),
    site: label("الموقع", "Site"),
    home: label("الرئيسية", "Home"),
    quote: label("السعر", "Pricing"),
    menuOpen: label("فتح القائمة", "Open menu"),
    menuClose: label("إغلاق القائمة", "Close menu"),
    menuTitle: label("قائمة الصفحة", "Page menu"),
    language: label("لغة الموقع", "Site language"),
    theme: label("المظهر", "Theme"),
    currency: label("العملة", "Currency"),
  };

  return (
    <div id={ROOT_ID} className="svx" data-variant="creation">
      <ExperienceHeader
        brand={contact.brand}
        sections={sections}
        siteLinks={siteLinks}
        email={contact.email}
        phone={contact.phone}
        place={contact.place}
        texts={headerTexts}
      />

      {/* Ouverture : un seul titre, puis directement le premier exemple. */}
      <section id="top" className="svx-sec svx-hero" data-tone="base">
        <div className="svx-wrap">
          <div className="wax-hero-top">
            <h1 className="svx-display wax-t-title">
              {label("مواقع", "Websites")} <span className="svx-accent svx-mark">{label("تُرى.", "seen.")}</span>
            </h1>
            <p className="wax-hero-tag">
              <span className="wax-dot" aria-hidden="true" />
              {label("مواقع وتطبيقات · طرابلس", "Websites & apps · Tripoli")}
            </p>
          </div>
          {hero ? (
            <div className="wax-hero-card">
              <div className="wax-hero-info">
                <p className="wax-hero-kind">{ar ? hero.kindAr : hero.kindEn}</p>
                <h2 className="svx-display wax-hero-name">{ar ? hero.nameAr : hero.nameEn}</h2>
                <Pill href={`/demos/${hero.slug}`} tone="signal">
                  {label("تصفّح الموقع", "Open the site")}
                </Pill>
              </div>
              <div className="wax-hero-visual">
                <Devices demo={hero} priority domain={domain} ar={ar} />
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Le ن devient une sculpture. */}
      <section className="svx-sec svx-sheet" data-tone="signal">
        <div className="svx-wrap wax-emblem">
          <div data-reveal="">
            <p className="svx-display wax-emblem-title">
              {label("نقطةٌ", "A dot")}
              <br />
              <span className="svx-accent">{label("تصنع", "that makes")}</span> {label("الفرق.", "the difference.")}
            </p>
            <p className="svx-lead">
              {label(
                "هي نقطة النون. وهي التفصيل الذي نصمّمه لك.",
                "It is the dot of the noon — the detail we design for you.",
              )}
            </p>
          </div>
          <div className="wax-emblem-art" data-reveal="" style={delay(150)}>
            <Ring className="wax-spin" />
            <div className="wax-emblem-disc" />
            <svg viewBox="0 0 200 200" className="wax-emblem-mark" role="img" aria-label={label("حرف النون، شعار نخبة", "The noon letter, Nokhba mark")}>
              <path d="M46 92 C40 170 160 170 154 92" fill="none" stroke="#f3f0e8" strokeWidth="20" strokeLinecap="round" />
              <circle cx="100" cy="70" r="17" fill="#ffb800" />
            </svg>
          </div>
        </div>
      </section>

      {/* Diptyque. */}
      {diptych.length > 0 ? (
        <section className="svx-sec svx-sheet" data-tone="tan">
          <div className="svx-wrap wax-duo">
            {diptych[0] ? (
              <div className="wax-duo-col" data-reveal="">
                <Devices demo={diptych[0]} domain={domain} ar={ar} />
                <Caption demo={diptych[0]} no="02" whatsapp={contact.whatsapp} ar={ar} />
              </div>
            ) : null}
            {diptych[1] ? (
              <div className="wax-duo-col wax-duo-col--offset" data-reveal="" style={delay(120)}>
                <Caption demo={diptych[1]} no="03" whatsapp={contact.whatsapp} ar={ar} />
                <Devices demo={diptych[1]} flip domain={domain} ar={ar} />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Rubans typographiques. */}
      <section className="svx-sec svx-sheet wax-ribbons" data-tone="base">
        <div className="wax-ribbon wax-ribbon--ink" dir="ltr">
          <Strip
            words={[
              label("نصمّم", "Design"),
              label("نبني", "Build"),
              label("نُطلق", "Launch"),
              label("نرافق", "Support"),
            ]}
          />
        </div>
        <div className="wax-ribbon wax-ribbon--signal" dir="ltr">
          <Strip
            rev
            words={[contact.brand, label("مواقع", "sites"), label("متاجر", "stores"), label("تطبيقات", "apps")]}
          />
        </div>
      </section>

      {/* Exemples alternés. */}
      {alternate.length > 0 ? (
        <section className="svx-sec svx-sheet" data-tone="wine">
          <div className="svx-wrap wax-alt">
            {alternate.map((demo, index) => (
              <div
                key={demo.slug}
                className={`wax-alt-row ${index % 2 ? "wax-alt-row--flip" : ""}`}
                data-reveal=""
              >
                <div className="wax-alt-visual">
                  <Devices demo={demo} flip={index % 2 === 0} domain={domain} ar={ar} />
                </div>
                <div className="wax-alt-caption">
                  <Caption
                    demo={demo}
                    no={ALTERNATE_NUMBERS[index] ?? String(index + 4).padStart(2, "0")}
                    whatsapp={contact.whatsapp}
                    ar={ar}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Le nom rempli par les sites réalisés. */}
      <section className="svx-sec svx-sheet wax-collage" data-tone="deep">
        <div className="svx-wrap" data-reveal="">
          <p className="svx-accent wax-collage-kicker">
            {label("كل موقع قطعة من", "Every site is a piece of")}
          </p>
          <p className="svx-display wax-collage-word">{contact.brand}</p>
          <p className="wax-collage-latin">NOKHBA — TRIPOLI</p>
        </div>
      </section>

      {/* Grand écran + duo. */}
      {big || duo.length > 0 ? (
        <section className="svx-sec svx-sheet" data-tone="signal">
          <div className="svx-wrap">
            {big ? (
              <div className="wax-big" data-reveal="">
                <div>
                  <Caption demo={big} no="07" whatsapp={contact.whatsapp} ar={ar} />
                </div>
                <div>
                  <Devices demo={big} domain={domain} ar={ar} />
                </div>
              </div>
            ) : null}
            {duo.length > 0 ? (
              <div className="wax-duo wax-duo--signal">
                {duo[0] ? (
                  <div data-reveal="">
                    <Devices demo={duo[0]} domain={domain} ar={ar} />
                    <Caption demo={duo[0]} no="08" whatsapp={contact.whatsapp} ar={ar} />
                  </div>
                ) : null}
                {duo[1] ? (
                  <div data-reveal="" style={delay(120)}>
                    <Devices demo={duo[1]} flip domain={domain} ar={ar} />
                    <Caption demo={duo[1]} no="09" whatsapp={contact.whatsapp} ar={ar} />
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Planche d'identité. */}
      <section className="svx-sec svx-sheet" data-tone="base">
        <div className="svx-wrap wax-specimen">
          <div className="wax-tile wax-tile--ink" data-reveal="">
            <div className="wax-tile-circle" aria-hidden="true" />
            <span className="wax-tile-label">{label("طرابلس", "Tripoli")}</span>
          </div>
          <div className="wax-tile wax-tile--signal" data-reveal="" style={delay(80)}>
            <span className="svx-display wax-tile-letter">{label("ن", "N")}</span>
          </div>
          <div className="wax-tile wax-tile--outline" data-reveal="" style={delay(160)}>
            <div className="wax-tile-grid wax-spin">
              <i className="wax-shape wax-shape--tr" />
              <i className="wax-shape wax-shape--dot" />
              <i className="wax-shape wax-shape--ring" />
              <i className="wax-shape wax-shape--bl" />
            </div>
          </div>
          <div className="wax-tile wax-tile--deep" data-reveal="" style={delay(240)}>
            <span className="svx-accent wax-tile-accent">{label("علامتك أولاً،", "Your brand first,")}</span>
            <span className="svx-display wax-tile-strong">{label("ثم التصميم.", "then the design.")}</span>
          </div>
        </div>
      </section>

      {/* Galerie complète. */}
      <section id="gallery" className="svx-sec svx-sheet" data-tone="deep">
        <div className="svx-wrap">
          <h2 className="svx-display wax-t-title">
            {label("اختر", "Pick")} <span className="svx-accent svx-mark">{label("وجهك.", "your look.")}</span>
          </h2>
          <div className="wax-chips" role="group" aria-label={label("تصفية النماذج", "Filter showcases")}>
            {cats.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setCat(item.id)}
                aria-pressed={cat === item.id}
                className="wax-chip"
              >
                {item.label}
              </button>
            ))}
          </div>
          <ul className="wax-gallery-grid">
            {gallery.map((demo, index) => (
              <li key={demo.slug} className={index % 3 === 1 ? "wax-gallery-stagger" : undefined}>
                <Link href={`/demos/${demo.slug}`} className="wax-card">
                  <div className="wax-shot-host wax-card-shot">
                    <Image
                      src={demo.img}
                      alt={ar ? demo.altAr : demo.altEn}
                      fill
                      sizes={GALLERY_SIZES}
                      quality={75}
                      {...imageOptimizationProps(demo.img)}
                      loading="lazy"
                      decoding="async"
                      className="wax-shot wax-card-img"
                    />
                  </div>
                  <div className="wax-card-meta">
                    <div>
                      <h3 className="wax-card-name">{ar ? demo.nameAr : demo.nameEn}</h3>
                      <p className="wax-card-kind">{ar ? demo.kindAr : demo.kindEn}</p>
                    </div>
                    <span className="wax-card-arrow" aria-hidden="true">
                      <Arrow size={16} />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <div className="wax-center">
            <Pill href="/demos" tone="paper">
              {label("كل النماذج", "All showcases")}
            </Pill>
          </div>
        </div>
      </section>

      {/* Applications à venir. */}
      <section id="apps" className="svx-sec svx-sheet" data-tone="base">
        <div className="svx-wrap">
          <div className="wax-apps-head">
            <h2 className="svx-display wax-t-title">
              {label("وفي جيبك", "And in your pocket")} <span className="svx-accent svx-mark">{label("قريباً.", "soon.")}</span>
            </h2>
            <Pill href="/apps" tone="solid">
              {label("أعلمني عند الإطلاق", "Notify me at launch")}
            </Pill>
          </div>
          <div className="wax-apps-grid">
            {apps.slice(0, 4).map((app, index) => (
              <div
                key={app.id}
                className={index % 2 ? "wax-app-stagger" : undefined}
                data-reveal=""
                style={delay(index * 80)}
              >
                <div className={`wax-app-phone wax-app-phone--${index % 4}`}>
                  <i className="wax-app-notch" aria-hidden="true" />
                  <p className="wax-app-brand">{contact.brand}</p>
                  <h3 className="svx-display wax-app-name">{ar ? app.nameAr : app.nameEn}</h3>
                  <p className="wax-app-line">{ar ? app.lineAr : app.lineEn}</p>
                  <ul className="wax-app-list">
                    {(ar ? app.featuresAr : app.featuresEn).map((feature) => (
                      <li key={feature}>{feature}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <PriceSection pricing={pricing} whatsapp={contact.whatsapp} ar={ar} />

      {/* Appel final. */}
      <section id="contact" className="svx-sec svx-sheet wax-cta" data-tone="deep">
        <div className="svx-wrap wax-cta-inner">
          <p className="svx-display wax-t-title">
            {label("التالي", "Next")} <span className="svx-accent wax-cta-accent">{label("موقعك.", "your site.")}</span>
          </p>
          <Pill
            href={whatsappLink(
              contact.whatsapp,
              label("مرحباً نخبة، أريد إنشاء موقع.", "Hello Nokhba, I want to create a website."),
            )}
            tone="signal"
          >
            {label("تواصل عبر واتساب", "WhatsApp us")}
          </Pill>
          <p className="wax-cta-note">
            {label(
              "النماذج المعروضة أمثلة تصميم؛ وظائف المتجر والحجز تُفعّل بوحدات إضافية.",
              "The showcases shown are design examples; store and booking functions are enabled by add-on modules.",
            )}
          </p>
        </div>
      </section>

      <ExperienceFooter
        locale={locale}
        services={services}
        contact={contact}
        year={year}
        manualMethods={manualMethods}
        phoneCardEnabled={phoneCardEnabled}
      />

      <PageMotion rootId={ROOT_ID} revision={locale} />
    </div>
  );
}
