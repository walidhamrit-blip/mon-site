import { LocalizedLink as Link } from "@/components/localized-link";
import { PaymentMethodsRibbon } from "@/components/payment-methods";
import type { Locale } from "@/lib/locale";
import { servicesHubLabels } from "@/lib/services-hub-labels";
import { servicePath, type ServiceLike } from "@/lib/services";
import { experienceText } from "@/lib/services-experience";
import type { ExperienceContact } from "./services-experience";
import { Brand } from "./ui";

/**
 * Pied de page de /services. Il reprend les liens du pied de page « studio » du
 * site (`src/components/footer.tsx`), remplacé sur cette seule page, et le
 * bandeau des moyens de paiement.
 */
export function ExperienceFooter({
  locale,
  services,
  contact,
  year,
  manualMethods,
  phoneCardEnabled,
}: {
  locale: Locale;
  services: ReadonlyArray<ServiceLike>;
  contact: ExperienceContact;
  year: number;
  manualMethods: string[];
  phoneCardEnabled: boolean;
}) {
  const ar = locale === "ar";
  const label = (arabic: string, english: string) => (ar ? arabic : english);
  const columns = [
    {
      title: experienceText("footerServices", locale),
      links: services.map((service) => [servicePath(service.id), label(service.titleAr, service.titleEn)] as const),
    },
    {
      title: experienceText("footerStudio", locale),
      links: [
        ["/creation-sites", label("ابدأ مشروعك", "Start your project")],
        ["/demos", label(servicesHubLabels.linkDemosAr, servicesHubLabels.linkDemosEn)],
        ["/pricing", label(servicesHubLabels.linkPricingAr, servicesHubLabels.linkPricingEn)],
        ["/sectors", label(servicesHubLabels.linkSectorsAr, servicesHubLabels.linkSectorsEn)],
        ["/apps", label(servicesHubLabels.linkAppsAr, servicesHubLabels.linkAppsEn)],
        ["/abonnements", label("الصيانة والاشتراكات", "Maintenance & subscriptions")],
      ] as const,
    },
    {
      title: experienceText("footerResources", locale),
      links: [
        ["/blog", label("الأدلة", "Guides")],
        ["/compare", label("المقارنات", "Comparisons")],
        ["/products", label("منتجاتنا", "Our products")],
        ["/badge", label("شارة العملاء", "Client badge")],
        ["/avis", label("تقييمات العملاء", "Customer reviews")],
        ["/contact", label(servicesHubLabels.linkContactAr, servicesHubLabels.linkContactEn)],
      ] as const,
    },
  ];
  const legal = [
    ["/conditions", label("الشروط", "Terms")],
    ["/remboursement", label("الاسترداد", "Refund policy")],
    ["/mentions-legales", label("المعلومات القانونية", "Legal notice")],
  ] as const;

  return (
    <footer className="svx-footer" data-tone="deep">
      <PaymentMethodsRibbon manualMethods={manualMethods} phoneCardEnabled={phoneCardEnabled} />
      <div className="svx-wrap svx-footer-grid">
        <div>
          <Link href="/" className="svx-footer-brand">
            <Brand name={ar ? contact.brand : contact.brand.toUpperCase()} />
          </Link>
          <p>{experienceText("footerBlurb", locale)}</p>
          {contact.telegramUrl ? (
            <p>
              <a href={contact.telegramUrl} target="_blank" rel="noopener noreferrer" className="svx-ulink">
                Telegram<span className="sr-only"> ({experienceText("newTab", locale)})</span>
              </a>
            </p>
          ) : null}
        </div>
        {columns.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <h2>
              <span className="svx-label">{column.title}</span>
            </h2>
            <ul>
              {column.links.map(([href, name]) => (
                <li key={href}>
                  <Link href={href} className="svx-ulink">
                    {name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      <div className="svx-giant" aria-hidden="true">
        <span>{ar ? contact.brand : contact.brand.toUpperCase()}</span>
      </div>

      <div className="svx-wrap svx-footer-end">
        <p>
          © {year} {contact.brand} · {contact.place}
        </p>
        <ul>
          {legal.map(([href, name]) => (
            <li key={href}>
              <Link href={href} className="svx-ulink">
                {name}
              </Link>
            </li>
          ))}
        </ul>
        <p>
          {experienceText("footerSibling", locale, { brand: contact.brand })}{" "}
          <Link href="/codes" className="svx-ulink">
            {experienceText("navStore", locale)}
          </Link>
        </p>
        {/* Sur petits écrans, les bulles flottantes sont masquées (elles recouvraient
            le texte) : ce lien garde l'accès au haut de la page. */}
        <a href="#main-content" className="svx-ulink svx-top-link" data-top-link="">
          {experienceText("footerTop", locale)}
        </a>
      </div>
    </footer>
  );
}
