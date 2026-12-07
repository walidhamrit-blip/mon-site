import sharp from "sharp";
import { db, ensureSchema } from "@/db";
import { mediaAssets } from "@/db/schema";
import { eq } from "drizzle-orm";
import { buildCoverSvg, coverCacheId } from "@/lib/cover-art";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Jaquette générée d'une fiche — repli des produits sans visuel officiel.
 *
 * Le catalogue FazerCards ne fournit aucune image. Cette route rasterise
 * un SVG déterministe (titre + couleur de marque) en JPEG 600×900 et le
 * met en cache en base (`media_assets`) : la jaquette est générée une
 * fois par fiche, puis servie statiquement avec un cache immuable.
 *
 * Aucune image inventée : le visuel est une jaquette neutre construite
 * à partir du titre réel de la fiche, jamais la jaquette d'un autre jeu.
 *
 * Le cache est clé sur le slug : une même fiche retrouve toujours la
 * même image. Les paramètres (`title`, `platform`, `color`) ne servent
 * qu'à la première génération.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const url = new URL(request.url);
  const title = url.searchParams.get("title") ?? "";
  const platform = url.searchParams.get("platform") ?? "";
  const color = url.searchParams.get("color") ?? "";

  const cacheId = coverCacheId(slug);

  // Le cache est consulté AVANT sharp : les jaquettes déjà générées
  // ne doivent pas être rasterisées à chaque visite.
  const svg = buildCoverSvg({ title, platform, color, slug });
  let cacheReady = false;

  try {
    await ensureSchema();
    cacheReady = true;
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
    // Le cache est facultatif : on continue avec le visuel déterministe.
    console.warn(
      "[covers] lecture du cache indisponible :",
      error instanceof Error ? error.message : error,
    );
  }

  let output: Buffer;
  try {
    output = await sharp(Buffer.from(svg), { limitInputPixels: 4_000_000 })
      .jpeg({ quality: 84, mozjpeg: false })
      .toBuffer();
  } catch (error) {
    // Fontconfig/Sharp peut être absent ou incomplet sur un runtime serverless.
    // Le SVG autonome reste une image valide : ne jamais renvoyer une 5xx.
    console.warn(
      "[covers] rasterisation indisponible, SVG servi directement :",
      error instanceof Error ? error.message : error,
    );
    return serveSvgCover();
  }

  if (cacheReady) {
    try {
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
      // Base indisponible : l'image générée est quand même servie.
      console.warn(
        "[covers] écriture du cache impossible :",
        error instanceof Error ? error.message : error,
      );
    }
  }

  return serveCover(output, "image/jpeg", output.byteLength);
}

const FALLBACK_COVER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900">
  <rect width="600" height="900" rx="32" fill="#101827"/>
  <rect x="48" y="48" width="504" height="804" rx="24" fill="#1c2a3d" stroke="#C6A664" stroke-opacity=".45" stroke-width="2"/>
  <circle cx="300" cy="350" r="74" fill="none" stroke="#C6A664" stroke-width="8"/>
  <path d="M270 350h60M300 320v60" stroke="#C6A664" stroke-width="8" stroke-linecap="round"/>
  <text x="300" y="500" text-anchor="middle" fill="#F5F0E6" font-family="Arial,sans-serif" font-size="24">Cover temporarily unavailable</text>
</svg>`;

function serveSvgCover() {
  return new Response(FALLBACK_COVER_SVG, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Length": String(Buffer.byteLength(FALLBACK_COVER_SVG)),
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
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
