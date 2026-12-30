import { NextResponse } from "next/server";
import {
  fazercardsCatalogStatusLive,
  fazercardsSyncTimeBudgetMs,
  getFazercardsDigitalCatalog,
} from "@/lib/fazercards-catalog";
import { fazercardsConfigured } from "@/lib/fazercards";
import { isAdminAuthenticated } from "@/lib/auth";
import { hasCronSecret } from "@/lib/server-secret";
import {
  isRefreshRequested,
  planFazercardsCatalogRead,
} from "@/lib/fazercards-refresh-auth";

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
 * les appels concurrents partagent la même synchro). Ce rafraîchissement
 * manuel exige `CRON_SECRET` (en-tête Bearer) ou une session administrateur ;
 * sans autorisation, la route répond 401 et ne synchronise rien
 * (voir `fazercards-refresh-auth.ts`). La lecture publique n'appelle jamais
 * la synchro (`noSync`).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * `?refresh=1` déclenche une synchro complète : avec le budget LONG
 * (`fazercardsSyncTimeBudgetMs`, 120 s par défaut) elle peut couvrir la
 * quasi-totalité du catalogue — la route déclare explicitement 300 s.
 */
export const maxDuration = 300;

export async function GET(req: Request) {
  // Garde d'abord, avant toute autre réponse : un refresh non autorisé reçoit
  // 401 même si la clé fournisseur est absente. Le rafraîchissement manuel
  // (`refresh=1`) exige CRON_SECRET (Bearer) ou une session administrateur ;
  // la lecture publique ne synchronise jamais.
  // L'autorisation est calculée SANS dépendre du paramètre `refresh` : la
  // demande de l'utilisateur ne conditionne jamais la vérification elle-même.
  // Elle ne fait que choisir entre lecture publique et synchro (voir
  // `planFazercardsCatalogRead` : force = demandé ET autorisé).
  const url = new URL(req.url);
  const authorized = hasCronSecret(req) || (await isAdminAuthenticated());
  const plan = planFazercardsCatalogRead(
    isRefreshRequested(url.searchParams.get("refresh")),
    authorized,
  );
  if (plan.reject) {
    return NextResponse.json(
      { ok: false, error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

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

  const force = plan.force;

  try {
    const catalog = await getFazercardsDigitalCatalog({
      force,
      // Lecture publique : jamais de synchro déclenchée par l'appelant
      // (`noSync`). Synchro forcée autorisée : budget LONG, comme le cron —
      // la route déclare 300 s.
      noSync: plan.noSync,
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
