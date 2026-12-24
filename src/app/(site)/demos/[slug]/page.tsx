import type { Metadata } from "next";
import { pageLocale } from "@/lib/locale-server";
import type { LocalePageProps } from "@/lib/locale";
import { getAllKnownDemos } from "@/lib/store";
import { getSiteDataCachedShared as getSiteDataCached } from "@/lib/catalog-cache";
import {
  breadcrumbJsonLd,
  demoJsonLd,
  demoSeoMeta,
  pageMetadata,
  siteLocale,
} from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { notFound } from "next/navigation";
import { DemoViewer } from "./demo-viewer";
import { DemoDetails } from "./demo-details";

export async function generateStaticParams() {
  const { content } = await getSiteDataCached();
  return getAllKnownDemos(content).map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
} & LocalePageProps): Promise<Metadata> {
  // `params` et la configuration sont indépendants : lectures en parallèle
  // (point 2).
  const [{ slug }, { config, content }] = await Promise.all([params, getSiteDataCached()]);
  const locale = await pageLocale(config, searchParams);
  const allDemos = getAllKnownDemos(content);
  const demo = allDemos.find((d) => d.slug === slug);
  if (!demo) {
    return pageMetadata(config, {
    locale,
      path: `/demos/${slug}`,
      title: "معرض غير موجود",
      description: "هذا المعرض غير متاح حالياً.",
      noindex: true,
    });
  }

  const seo = demoSeoMeta(demo, locale);

  return pageMetadata(config, {
    locale,
    path: `/demos/${demo.slug}`,
    title: seo.title,
    description: seo.description,
    image: false,
    keywords:
      locale === "ar"
        ? [demo.sectorAr, demo.sectorEn, "تصميم مواقع {city}", "نخبة"]
        : [demo.sectorEn, demo.sectorAr, "web design {cityEn}", "Nokhba"],
  });
}

export default async function DemoPage({ params, searchParams }: { params: Promise<{ slug: string }> } & LocalePageProps) {
  // `params` et la configuration sont indépendants : lectures en parallèle
  // (point 2).
  const [{ slug }, { config, content }] = await Promise.all([params, getSiteDataCached()]);
  const locale = await pageLocale(config, searchParams);
  const allDemos = getAllKnownDemos(content);
  const demo = allDemos.find((d) => d.slug === slug);
  if (!demo) notFound();

  const ar = locale === "ar";
  return (
    <>
      <JsonLd
        data={[
          breadcrumbJsonLd(config, [
            { name: ar ? "الرئيسية" : "Home", path: "/" },
            { name: ar ? "المعارض" : "Live Portfolio", path: "/demos" },
            { name: ar ? demo.title : demo.titleEn, path: `/demos/${demo.slug}` },
          ], locale),
          demoJsonLd(config, demo, locale),
        ]}
      />
      <DemoViewer demo={demo} allDemos={allDemos} />
      {/* Contenu éditorial visible (contexte secteur + formule) : la
          visionneuse plein écran seule laissait la fiche quasi vide
          pour les moteurs (article sr-only uniquement). */}
      <DemoDetails demo={demo} config={config} />
    </>
  );
}
