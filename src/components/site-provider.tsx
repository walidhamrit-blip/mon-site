"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { siteConfig } from "@/lib/config";
import { useI18n } from "@/lib/i18n";
import type { SectionHeadingId, SiteContent } from "@/lib/site-types";

interface SiteContextValue {
  config: typeof siteConfig;
  content: SiteContent;
}

const SiteContext = createContext<SiteContextValue | null>(null);

function useSiteContext(): SiteContextValue {
  const context = useContext(SiteContext);
  if (!context) throw new Error("SiteProvider is missing from the public provider tree.");
  return context;
}

export function SiteProvider({
  config,
  content,
  children,
}: {
  config: typeof siteConfig;
  content: SiteContent;
  children: ReactNode;
}) {
  return (
    <SiteContext.Provider value={{ config, content }}>
      {children}
    </SiteContext.Provider>
  );
}

export function useSiteConfig(): typeof siteConfig {
  return useSiteContext().config;
}

export function useSiteContent(): SiteContent {
  return useSiteContext().content;
}

export function useSectionHeading(id: SectionHeadingId) {
  const { headings } = useSiteContent();
  const { locale } = useI18n();
  const heading = headings[id];
  const ar = locale === "ar";
  return {
    title: ar ? heading.titleAr : heading.titleEn,
    subtitle: ar ? heading.subtitleAr : heading.subtitleEn,
    note: ar ? heading.noteAr : heading.noteEn,
  };
}
