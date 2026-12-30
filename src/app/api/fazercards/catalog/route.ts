import { NextResponse } from "next/server";
import { DigitalOverridesUnavailableError } from "@/lib/digital-overrides";
import {
  FazercardsNoCopyError,
  fazercardsCatalogStatusLive,
  fazercardsSyncTimeBudgetMs,
  getFazercardsDigitalCatalog,
} from "@/lib/fazercards-catalog";
import { fazercardsConfigured } from "@/lib/fazercards";
import { isAdminAuthenticated } from "@/lib/auth";
import { enforceSameOrigin, hasForeignOrigin } from "@/lib/csrf";
import { hasCronSecret } from "@/lib/server-secret";
import { decideCatalogRefresh } from "@/lib/fazercards-refresh-auth";

/**
 * Catalogue public servi par FazerCards (source de vérité de la boutique).
 *
 * • GET : LECTURE STRICTE, publique. Aucun appel fournisseur, aucune tâche
 *   `after()`, aucun rattrapage d'instance froide, aucune écriture du
 *   catalogue, quel que soit le paramètre `refresh` (ignoré). Sert la copie
 *   mémoire ou la copie en base, même périmée (`stale: true`). Sans copie
 *   exploitable : 503 `catalog_unavailable` avec `degraded: true`.
 *
 * • POST : rafraîchissement manuel (synchronisation complète). Protégé :
 *   - `Authorization: Bearer <CRON_SECRET>` (automatisation), ou
 *   - session administrateur valide ET origine du même site (protection CSRF :
 *     `enforceSameOrigin`). Un GET ne peut donc jamais synchroniser, même
 *     depuis une page tierce qui forcerait la visite d'un administrateur.
 *   Refus : 403 si l'origine est explicitement étrangère (quelle que soit la
 *   preuve), 403 si la session est valide sans origine vérifiée, 401 sans
 *   preuve. Voir `fazercards-refresh-auth.ts`.
 *
 * Aucune donnée sensible : ni solde, ni coût fournisseur, ni secret.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * Le POST peut déclencher une synchro complète : fenêtre de 300 s, budget
 * LONG (`fazercardsSyncTimeBudgetMs`). Le GET ne synchronise jamais.
 */
export const maxDuration = 300;

const PUBLIC_CACHE = "public, max-age=60, stale-while-revalidate=300";

type PublicCatalog = Awaited<ReturnType<typeof getFazercardsDigitalCatalog>>;
type CatalogStatus = Awaited<ReturnType<typeof fazercardsCatalogStatusLive>>;

/** Corps public du catalogue : aucun coût fournisseur, aucun identifiant interne. */
function catalogBody(catalog: PublicCatalog, status: CatalogStatus) {
  return {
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
      // Pas de `supplierCostUsd` : le coût d'achat est une donnée interne.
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
  };
}

/** Lecture publique stricte : voir `readOnly` dans `getFazercardsCatalog`. */
export async function GET() {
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

  try {
    const catalog = await getFazercardsDigitalCatalog({ readOnly: true });
    const status = await fazercardsCatalogStatusLive();
    return NextResponse.json(catalogBody(catalog, status), {
      headers: { "Cache-Control": PUBLIC_CACHE },
    });
  } catch (error) {
    if (error instanceof DigitalOverridesUnavailableError) {
      // Surcharges admin illisibles : catalogue refusé plutôt que servi sans
      // suppressions ni prix personnalisés. Aucune synchro déclenchée.
      return NextResponse.json(
        {
          ok: false,
          error: "catalog_unavailable",
          degraded: true,
          message: "Catalogue indisponible : surcharges de la boutique illisibles.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (error instanceof FazercardsNoCopyError) {
      // Réponse dégradée explicite : aucune tentative de synchronisation.
      return NextResponse.json(
        {
          ok: false,
          error: "catalog_unavailable",
          degraded: true,
          message: "Aucune copie du catalogue disponible pour le moment.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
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

/**
 * Rafraîchissement manuel : synchronisation complète, uniquement sur preuve
 * d'autorisation (CRON_SECRET Bearer, ou session administrateur + origine du
 * même site). Aucune synchro avant la décision.
 */
export async function POST(req: Request) {
  // Les deux preuves sont calculées sans lire le corps ni les paramètres :
  // la décision ne dépend d'aucune donnée fournie par la requête hors
  // secret, cookie et origine.
  const decision = decideCatalogRefresh({
    cronSecret: hasCronSecret(req),
    adminSession: await isAdminAuthenticated(),
    sameOrigin: enforceSameOrigin(req),
    foreignOrigin: hasForeignOrigin(req),
  });
  if (!decision.allowed) {
    return NextResponse.json(
      { ok: false, error: decision.error },
      { status: decision.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!fazercardsConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "supplier_not_configured",
        message: "Catalogue fournisseur non configuré.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const catalog = await getFazercardsDigitalCatalog({
      force: true,
      noSync: false,
      timeBudgetMs: fazercardsSyncTimeBudgetMs(),
    });
    const status = await fazercardsCatalogStatusLive();
    return NextResponse.json(catalogBody(catalog, status), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error(
      "[fazercards][catalogue] synchronisation manuelle échouée :",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      {
        ok: false,
        error: "catalog_unavailable",
        message: "Catalogue fournisseur indisponible pour le moment.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
