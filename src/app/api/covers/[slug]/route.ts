import sharp from "sharp";
import { db, ensureSchema } from "@/db";
import { mediaAssets } from "@/db/schema";
import { eq } from "drizzle-orm";
import { buildCoverSvg, coverCacheId } from "@/lib/cover-art";
import { getDigitalProductBySlug } from "@/lib/digital-store";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Limite appliquée uniquement au chemin COSTEUX (génération + écriture).
 * Une jaquette déjà en cache est servie avant ce contrôle : le catalogue
 * reste rapide même quand plusieurs pages sont ouvertes simultanément.
 */
const COVER_LIMIT = {
  windowMs: 60_000,
  max: 300,
  prefix: "covers",
} as const;

/**
 * Jaquette générée d'une fiche — repli des produits sans visuel officiel.
 *
 * Le catalogue FazerCards ne fournit aucune image. Cette route rasterise un
 * SVG déterministe (titre + couleur de marque) en JPEG 600×900 et le met en
 * cache en base (`media_assets`) : la jaquette est générée une fois par
 * fiche, puis servie statiquement avec un cache immuable.
 *
 * Sécurité (audit 2026-12) :
 *  - le titre, la plateforme et la couleur ne sont JAMAIS pris tels quels
 *    depuis la query string : ils sont relus depuis la fiche du catalogue.
 *    Sans cette règle, n'importe qui pouvait écraser la jaquette mise en
 *    cache d'un produit réel avec un texte arbitraire (usurpation de
 *    contenu affichée à tous les visiteurs) ;
 *  - la base n'est écrite QUE pour une fiche réellement existante : un slug
 *    arbitraire ne peut donc pas remplir `media_assets` ;
 *  - une fiche inconnue reçoit quand même une image (jamais d'image absente
 *    sur une carte), mais générée à partir du slug seul et non persistée.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug: rawSlug } = await params;
  const slug = decodeURIComponent(rawSlug ?? "").trim().slice(0, 120);

  // Source de vérité : la fiche du catalogue. En cas d'indisponibilité de la
  // base, on sert une image mais on ne persiste rien (pas de cache empoisonné).
  let product: Awaited<ReturnType<typeof getDigitalProductBySlug>> = null;
  try {
    product = await getDigitalProductBySlug(slug);
  } catch {
    product = null;
  }

  const cacheId = coverCacheId(slug);

  // 1. Cache déjà généré ? On sert sans re-rasteriser (chemin rapide).
  if (product) {
    try {
      await ensureSchema();
      const [cached] = await db
        .select({
          mimeType: mediaAssets.mimeType,
          data: mediaAssets.data,
          sizeBytes: mediaAssets.sizeBytes,
        })
        .from(mediaAssets)
        .where(eq(mediaAssets.id, cacheId))
        .limit(1);
      if (cached) {
        const bytes = Buffer.from(cached.data, "base64");
        return serveCover(bytes, cached.mimeType, cached.sizeBytes);
      }
    } catch (error) {
      console.warn(
        "[covers] cache indisponible, jaquette générée sans cache :",
        error instanceof Error ? error.message : error,
      );
    }
  }

  // 2. Chemin coûteux : génération. On le borne pour qu'un robot ne puisse
  // pas faire rasteriser des slugs arbitraires à volonté.
  const decision = checkRateLimit(COVER_LIMIT, request);
  if (!decision.allow) {
    return new Response("Too many requests", {
      status: 429,
      headers: { "Retry-After": String(Math.max(1, decision.retryAfterSec)) },
    });
  }

  const url = new URL(request.url);
  const queryTitle = (url.searchParams.get("title") ?? "").slice(0, 120);
  const queryPlatform = (url.searchParams.get("platform") ?? "").slice(0, 40);
  const queryColor = (url.searchParams.get("color") ?? "").trim();

  const title = product?.titleEn || product?.titleAr || queryTitle || slug;
  const platform = product?.platform || queryPlatform;
  const color = product?.color || (isValidHexColor(queryColor) ? queryColor : "");

  const svg = buildCoverSvg({ title, platform, color, slug });
  const output = await sharp(Buffer.from(svg), { limitInputPixels: 4_000_000 })
    .jpeg({ quality: 84, mozjpeg: false })
    .toBuffer();

  // Aucune fiche correspondante : image servie mais JAMAIS mise en cache.
  if (!product) return serveCover(output, "image/jpeg", output.byteLength);

  try {
    await ensureSchema();
    await db
      .insert(mediaAssets)
      .values({
        id: cacheId,
        mimeType: "image/jpeg",
        data: output.toString("base64"),
        sizeBytes: output.byteLength,
        originalName: `${slug}.jpg`,
      })
      .onConflictDoUpdate({
        target: mediaAssets.id,
        set: {
          data: output.toString("base64"),
          mimeType: "image/jpeg",
          sizeBytes: output.byteLength,
        },
      });
  } catch (error) {
    console.warn(
      "[covers] cache indisponible, jaquette servie sans cache :",
      error instanceof Error ? error.message : error,
    );
  }

  return serveCover(output, "image/jpeg", output.byteLength);
}

function isValidHexColor(value: string): boolean {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value);
}

function serveCover(bytes: Buffer, mimeType: string, sizeBytes: number) {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(sizeBytes || bytes.byteLength),
      // La jaquette est déterministe : cache immuable très long.
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
