import { NextResponse } from "next/server";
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

  // Rasterise le SVG une fois. La base n'est qu'un cache : si elle est
  // indisponible, on sert quand même l'image générée (sans la persister)
  // pour que la carte ne tombe jamais sur une image absente.
  const svg = buildCoverSvg({ title, platform, color, slug });
  const output = await sharp(Buffer.from(svg), { limitInputPixels: 4_000_000 })
    .jpeg({ quality: 84, mozjpeg: false })
    .toBuffer();

  try {
    await ensureSchema();

    // 1. Cache déjà généré ? On sert sans re-rasteriser.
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

    // 2. Première demande : on génère et on met en cache.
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
    // Base indisponible : on garde l'image générée, on ne la cache pas.
    console.warn(
      "[covers] cache indisponible, jaquette servie sans cache :",
      error instanceof Error ? error.message : error,
    );
  }

  return serveCover(output, "image/jpeg", output.byteLength);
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
