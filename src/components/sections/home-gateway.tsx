import Image from "next/image";
import type { Locale } from "@/lib/locale";
import type { SiteVisuals } from "@/lib/site-types";
import { imageOptimizationProps } from "@/lib/image-source";
import { GatewayTrackedLink as Link } from "./gateway-tracked-link";
import { Reveal } from "./home-motion";
import { ArrowUpRight, Code2, Sparkles } from "lucide-react";
import { servicePath } from "@/lib/services";

type DoorVisual = { visual: { src: string; altAr?: string; altEn?: string }; alt: string };
type ServiceLink = { id: string; titleAr: string; titleEn: string };

/**
 * Deux grandes catégories de services, non chevauchantes (refonte
 * 2026-12-21, inspirée de Panda Design « Our Services ») :
 *
 * 01 — Création de sites & applications (/creation-sites) : le projet
 *      complet, de l'idée au lancement. Les applications (bientôt) sont
 *      une sous-offre de cette catégorie, pas une porte à part.
 * 02 — Services de création à la carte (/services) : la mission ponctuelle
 *      à périmètre fixe (restyle, section, landing, identité, slides,
 *      correctifs), prix publié, livraison rapide.
 *
 * La boutique n'y figure plus : sur l'accueil, elle n'apparaît qu'en tout
 * dernier, comme un simple lien « Nos produits numériques ».
 *
 * Chaque carte adopte l'identité sobre du studio (`data-universe-preview`),
 * le titre porte le lien principal (étendu à toute la carte) ; les
 * sous-liens (exemples, tarifs, services) sont de vrais liens distincts,
 * sans liens imbriqués. L'apparition au scroll est déléguée à la feuille
 * cliente `Reveal` : la section elle-même reste rendue côté serveur.
 */
export function HomeGateway({
  locale,
  visuals,
  services,
}: {
  locale: Locale;
  visuals: SiteVisuals;
  services: readonly ServiceLink[];
}) {
  const ar = locale === "ar";
  const doors: {
    num: string;
    icon: typeof Code2;
    href: string;
    badge: string;
    title: string;
    text: string;
    links: readonly { href: string; label: string; soon?: boolean }[];
    action: string;
    visuals: readonly DoorVisual[];
  }[] = [
    {
      num: "01",
      icon: Code2,
      href: "/creation-sites",
      badge: ar ? "استوديو نخبة" : "Nokhba Studio",
      title: ar ? "إنشاء مواقع وتطبيقات لنشاطك" : "Websites & apps creation for your business",
      text: ar
        ? "موقع تعريفي أو متجر إلكتروني أو تطبيق: من الفكرة إلى الإطلاق، بنطاق واضح وأسعار معلنة ومتابعة بعد التسليم."
        : "Showcase site, online store or app: from concept to launch, with a clear scope, published pricing and support after delivery.",
      links: [
        { href: "/demos", label: ar ? "نماذج حقيقية" : "Real examples" },
        { href: "/pricing", label: ar ? "أسعار معلنة" : "Published pricing" },
        { href: "/apps", label: ar ? "التطبيقات" : "Apps", soon: true },
      ],
      action: ar ? "اكتشف عروض الإنشاء" : "Explore creation offers",
      visuals: [{ visual: visuals.gatewayWebsites, alt: ar ? "إنشاء المواقع والمتاجر" : "Websites & online stores" }],
    },
    {
      num: "02",
      icon: Sparkles,
      href: "/services",
      badge: ar ? "خدمات حسب الطلب" : "À la carte services",
      title: ar ? "خدمات إنشاء واحدة بنطاق ثابت" : "Single creation services, fixed scope",
      text: ar
        ? "مهمة محددة لنشاطك الحالي: إعادة تصميم، قسم جديد، صفحة هبوط، هوية بصرية، شرائح أو إصلاح — بسعر معلن وتسليم سريع."
        : "One defined mission for your current business: restyle, new section, landing page, branding, slides or fixes — at a published price, delivered fast.",
      links: services.map((service) => ({
        href: servicePath(service.id),
        label: ar ? service.titleAr : service.titleEn,
      })),
      action: ar ? "كل خدمات الإنشاء" : "All creation services",
      visuals: [{ visual: visuals.webBanner, alt: ar ? "خدمات إنشاء المواقع" : "Website creation services" }],
    },
  ];
  return (
    <section aria-labelledby="home-services-title" className="home-gateway site-container relative z-10 px-4 pb-14 sm:px-6 lg:px-8 lg:pb-20">
      <Reveal>
        <div className="home-services-head">
          <div className="home-services-copy">
            <p className="section-eyebrow">{ar ? "خدماتنا" : "Our services"}</p>
            <h2 id="home-services-title" className="section-title">
              {ar ? "طريقتان لبناء حضورك الرقمي" : "Two ways to build your digital presence"}
            </h2>
            <p className="section-lead">
              {ar
                ? "مشروع كامل بنطاق واضح، أو مهمة واحدة دقيقة بسعر معلن — بلا تداخل وبلا التباس. اختر حسب حاجتك."
                : "A complete project with a clear scope, or one precise mission at a published price — no overlap, no confusion. Choose according to your need."}
            </p>
          </div>
          <div className="home-services-legend" aria-hidden="true">
            <span><strong>01</strong>{ar ? "مشروع كامل" : "Complete project"}</span>
            <span><strong>02</strong>{ar ? "خدمة واحدة" : "À la carte"}</span>
          </div>
        </div>
      </Reveal>
      <div className="home-category-grid">
        {doors.map(({ icon: Icon, ...door }, i) => (
          <Reveal key={door.href} className="h-full" delay={i * 0.14} y={32}>
            <article data-universe-preview="studio" data-category={i} className="universe-door home-category-card group relative h-full">
              <div className="universe-door-art home-category-art">
                {door.visuals.map((item) => (
                  <Image
                    key={item.visual.src}
                    src={item.visual.src}
                    alt={ar ? item.visual.altAr || item.alt : item.visual.altEn || item.alt}
                    width={900}
                    height={560}
                    sizes="(max-width: 767px) 92vw, 46vw"
                    loading={i === 0 ? "lazy" : "lazy"}
                    className="home-category-img"
                    {...imageOptimizationProps(item.visual.src)}
                  />
                ))}
                <span className="universe-door-badge"><Icon className="h-4 w-4" aria-hidden="true" />{door.badge}</span>
                <span className="home-category-ghost" aria-hidden="true">{door.num}</span>
              </div>
              <div className="universe-door-body home-category-body">
                <h2 className="font-extrabold">
                  <Link href={door.href} className="universe-door-link">
                    {door.title}
                  </Link>
                </h2>
                <p className="home-category-text">{door.text}</p>
                {door.links.length > 0 ? (
                  <ul className="universe-door-points is-links home-category-links">
                    {door.links.map((link) => (
                      <li key={link.href}>
                        <Link href={link.href}>
                          {link.label}
                          {link.soon ? <span className="nav-soon-badge ms-1.5">{ar ? "قريباً" : "Soon"}</span> : null}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <span className="universe-door-action home-category-action" aria-hidden="true">
                  <span>{door.action}</span>
                  <span className="home-category-arrow">
                    <ArrowUpRight className="h-4 w-4 rtl:rotate-[-90deg]" />
                  </span>
                </span>
              </div>
            </article>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
