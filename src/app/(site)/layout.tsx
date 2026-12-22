import "@/app/globals.css";
import "@/app/gaming.css";
import "@/app/universes.css";
import type { ReactNode } from "react";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { OrderSupportProvider } from "@/components/order-support";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { FloatingWidgets } from "@/components/floating-widgets";
import { PaymentMethodsRibbon } from "@/components/payment-methods";
import { SiteChrome } from "@/components/site-chrome";
import { SkipLink } from "@/components/skip-link";
import { getSiteDataCachedShared } from "@/lib/catalog-cache";
import { publicManualPaymentOptions } from "@/lib/manual-payment-public";
import { UniverseShell } from "@/components/universe-shell";
import { localBusinessJsonLd, offerCatalogJsonLd, siteLocale } from "@/lib/seo";
import { requestLocale } from "@/lib/locale-server";

// Layout des pages publiques du site (groupe de routes `(site)`).
// Le panneau d'administration /admin n'est PAS dans ce groupe :
// il n'affiche donc ni navbar, ni pied de page, ni bouton WhatsApp du site,
// et n'envoie aucune donnée à Vercel Web Analytics ni à Vercel Speed Insights.
//
// Deux univers sous la marque Nukhba (src/lib/universes.ts) : la boutique
// (`/codes`) et le studio web (`/creation-sites`, `/demos`…). `UniverseShell`
// pose `data-universe` sur `.public-shell` : en-tête, pied de page, style et
// données structurées « agence » s'adaptent, sans changer aucune URL.
export default async function SiteLayout({ children }: { children: ReactNode }) {
  // Vercel Web Analytics / Speed Insights ne sont servis que sur Vercel
  // (`VERCEL_ENV` y est toujours défini) : hors Vercel (Docker, VPS,
  // Railway…), leurs scripts appelleraient `/_vercel/…` en 404 à chaque
  // page. Réactivables explicitement avec
  // `NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS=1` si un jour ils sont auto-hébergés.
  const vercelAnalyticsEnabled =
    Boolean(process.env.VERCEL_ENV?.trim()) ||
    process.env.NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS === "1";
  const { config, content } = await getSiteDataCachedShared();
  const manualMethods = publicManualPaymentOptions(config.manualPayments).map(({ method }) => method);
  // ProfessionalService (SEO local + avis) + catalogue des offres web :
  // émis sur l'accueil et le studio, pas sur les pages de la boutique.
  const agencySchema = [localBusinessJsonLd(config, content.testimonials), offerCatalogJsonLd(config)];
  // Police réellement utilisée par cette page : le préchargement est émis ici,
  // côté serveur, sans aucun script client. Les deux variantes sont déclarées
  // avec un `unicode-range` distinct (globals.css) : une page arabe n'a pas
  // besoin des 33 Ko de la variante latine, et inversement.
  const { locale } = await requestLocale(siteLocale(config));

  return (
    <>
      {/* Pas sur /services, qui précharge ses propres polices. */}
      <SiteChrome>
        <link
          rel="preload"
          href={locale === "ar" ? "/fonts/cairo-arabic-var.woff2" : "/fonts/cairo-latin-var.woff2"}
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </SiteChrome>
      <OrderSupportProvider bot={process.env.TELEGRAM_BOT_USERNAME}>
      <UniverseShell className="public-shell" agencySchema={agencySchema}>
      <SkipLink />
      <SiteChrome>
        <Navbar telegramBot={process.env.TELEGRAM_BOT_USERNAME} />
      </SiteChrome>
      {/* tabIndex -1 : le lien d'évitement y place réellement le focus. */}
      <main id="main-content" tabIndex={-1} className="site-main min-h-screen focus:outline-none">
        {children}
      </main>
      {/* Absents de /services, qui porte son propre en-tête et pied de page. */}
      <SiteChrome>
        <PaymentMethodsRibbon
          manualMethods={manualMethods}
          phoneCardEnabled={config.fazercards.phoneCardPaymentsEnabled}
        />
        {/* @username du bot Telegram, lu côté serveur : aucun préfixe
            NEXT_PUBLIC_ n'est nécessaire (et un jeton ne doit jamais y être). */}
        {/* Année calculée côté serveur : le pied de page client hydrate alors
            le même texte que le HTML mis en cache (pas de décalage au 1er janvier). */}
        <Footer telegramBot={process.env.TELEGRAM_BOT_USERNAME} year={new Date().getFullYear()} />
      </SiteChrome>
      </UniverseShell>
      <FloatingWidgets />
      </OrderSupportProvider>
      {vercelAnalyticsEnabled ? <Analytics /> : null}
      {/* Speed Insights : mesure des Core Web Vitals réels (LCP, INP, CLS…).
          Le script est servi depuis `/_vercel/speed-insights/script.js`
          (même origine, donc couvert par la CSP `script-src 'self'`).
          Uniquement sur Vercel : voir `vercelAnalyticsEnabled` ci-dessus. */}
      {vercelAnalyticsEnabled ? <SpeedInsights /> : null}
    </>
  );
}
