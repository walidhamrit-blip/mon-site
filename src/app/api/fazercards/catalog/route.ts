import { NextResponse } from "next/server";
import {
  fazercardsCatalogStatusLive,
  fazercardsSyncTimeBudgetMs,
  getFazercardsDigitalCatalog,
} from "@/lib/fazercards-catalog";
import { fazercardsConfigured } from "@/lib/fazercards";

/**
 * Catalogue public servi par FazerCards (source de vérité de la boutique).
 *
 * Sert le cache mémoire (`FAZERCARDS_CATALOG_TTL_SECONDS`, 10 min) : cet
 * endpoint ne déclenche pas une synchronisation par requête, et il continue
 * de répondre avec le dernier catalogue connu si le fournisseur est en panne
 * (`stale: true`).
 *
 * Aucune donnée sensible : ni solde, ni coût fournisseur, ni identifiant
 * interne. `?refresh=1` force une resynchronisation (throttlé par le cache :
 * les appels concurrents partagent la même synchro).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * `?refresh=1` déclenche une synchro complète : avec le budget LONG
 * (`fazercardsSyncTimeBudgetMs`, 120 s par défaut) elle peut couvrir la
 * quasi-totalité du catalogue — Vercel Pro autorise 300 s par fonction.
 */
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!fazercardsConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "supplier_not_configured",
        message: "Catalogue fournisseur non configuré.",
      },
      { status: 503 },
    );
  }

  const url = new URL(req.url);
  const force = url.searchParams.get("refresh") === "1";

  try {
    const catalog = await getFazercardsDigitalCatalog({
      force,
      // Synchro forcée (diagnostic admin) : budget LONG, comme le cron —
      // la route autorise 300 s sur Vercel Pro. Sans `refresh=1`, la lecture
      // reste servie depuis le cache et le budget ne sert à rien.
      timeBudgetMs: force ? fazercardsSyncTimeBudgetMs() : undefined,
    });
    // Diagnostic : familles LISTÉES par le fournisseur et position de la
    // fenêtre glissante — c'est ce qui permet de voir d'un coup d'œil qu'une
    // famille est reportée faute de budget (ex. « gamekeys: 351 » reportées
    // le 30/11/2026). Aucun secret dans ces compteurs.
    const status = await fazercardsCatalogStatusLive();
    return NextResponse.json(
      {
        ok: true,
        total: catalog.products.length,
        cached: catalog.cached,
        stale: catalog.stale,
        fetchedAt: catalog.fetchedAt,
        // Erreurs de la dernière synchro (ex. « budget de temps atteint ») :
        // utiles pour diagnostiquer une fiche absente ; aucun secret n'y figure.
        syncErrors: catalog.errors,
        categoriesListed: status.categories,
        rotation: status.rotation,
        products: catalog.products.map((product) => ({
          slug: product.slug,
          kind: product.kind,
          platform: product.platform,
          titleAr: product.titleAr,
          titleEn: product.titleEn,
          descriptionAr: product.descriptionAr,
          descriptionEn: product.descriptionEn,
          regions: product.regions,
          image: product.image,
          // Pas de `supplierCostUsd` : le coût d'achat est une donnée
          // interne, jamais exposée au navigateur.
          denominations: product.denominations.map((denomination) => ({
            id: denomination.id,
            label: denomination.label,
            faceValue: denomination.faceValue,
            region: denomination.region,
            priceUsd: denomination.priceUsd,
            available: denomination.available,
            maxQuantity: denomination.maxQuantity ?? null,
            fields: denomination.fields ?? [],
          })),
        })),
      },
      { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } },
    );
  } catch (error) {
    console.error(
      "[fazercards][catalogue] échec :",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      {
        ok: false,
        error: "catalog_unavailable",
        message: "Catalogue fournisseur indisponible pour le moment.",
      },
      { status: 502 },
    );
  }
}
