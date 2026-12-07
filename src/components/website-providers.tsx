"use client";

import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { SiteData } from "@/lib/store";
import { siteConfig } from "@/lib/config";
import { ThemeProvider, type ThemeMode } from "./theme-provider";
import { I18nProvider } from "@/lib/i18n";
import { SiteProvider } from "./site-provider";
import { CurrencyProvider } from "./currency-provider";
import type { Locale } from "@/lib/locale";

const MotionProvider = dynamic(() => import("./motion-provider").then((mod) => mod.MotionProvider));

/** Same provider tree, behind a split point: /tg never renders/downloads it. */
export default function WebsiteProviders({
  config, content, defaultMode, defaultPalette, primaryLocale, urlLocale, children,
}: SiteData & {
  defaultMode: ThemeMode;
  defaultPalette: string;
  primaryLocale: Locale;
  urlLocale: Locale | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const needsMotion = pathname !== "/";
  return (
    <ThemeProvider defaultMode={defaultMode} defaultPalette={defaultPalette}>
      <I18nProvider defaultLocale={primaryLocale} urlLocale={urlLocale}>
        <SiteProvider config={config} content={content}>
          <CurrencyProvider
            rates={config.currency?.rates ?? siteConfig.currency.rates}
            enabled={[...(config.currency?.enabled ?? siteConfig.currency.enabled)]}
          >
            {needsMotion ? <MotionProvider>{children}</MotionProvider> : children}
          </CurrencyProvider>
        </SiteProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
