import { notFound } from "next/navigation";
import { getSiteDataCachedShared as getSiteDataCached } from "@/lib/catalog-cache";
import { OG_SIZE, buildArticleOgImage } from "@/lib/og-image";
import { findArticle } from "@/lib/blog";
import { blogArticles } from "@/lib/blog-articles";

export const runtime = "nodejs";
export const alt = "Practical guide from the Nokhba blog";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const article = findArticle(blogArticles, slug);
  if (!article) notFound();
  const { config } = await getSiteDataCached();
  return buildArticleOgImage(article, config);
}
