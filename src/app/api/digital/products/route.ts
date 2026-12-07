import {
  digitalCatalogSourceState,
  getDigitalPlatforms,
  getDigitalRegions,
} from "@/lib/digital-store";
import { effectiveDenominationMinQuantity, lowestPriceUsd } from "@/lib/digital-types";
import { absoluteUrl } from "@/lib/seo";
import {
  getPublicCatalogCached,
  getSiteDataCachedShared as getSiteDataCached,
} from "@/lib/catalog-cache";

/**
 * API publique du catalogue digital (codes logiciels & cartes cadeaux).
 *
 * Lecture seule : aucune donnée sensible n'y figure (ni stock, ni prix
 * d'achat interne, ni référence de commande). Les prix sont exprimés en USD
 * — la devise de facturation — pour que le client puisse les convertir
 * avec les mêmes taux que l'interface.
 *
 * Réponse cacheable : le catalogue bouge peu. La lecture passe par le cache
 * de données partagé (`tag digital-catalog`), purgé à chaque écriture du
 * catalogue ; les en-têtes CDN (`s-maxage`) laissent en plus Vercel servir
 * la réponse sans exécuter la fonction.
 */
/**
 * Jamais pré-rendu au build.
 *
 * Le handler est un GET sans paramètre : sans cette déclaration, Next
 * l'exécute à la construction du site et mémorise la réponse. Au build, la
 * lecture du catalogue renvoie volontairement un repli (aucune clé
 * fournisseur, aucune synchronisation) : l'API servait donc **4 fiches** en
 * production d'exécution alors que `/codes` en servait 1 082 — deux réponses
 * incohérentes sur le même déploiement. Défaut reproduit le 07/12/2026.
 *
 * Le cache de bord reste utile et explicite : voir l'en-tête `Cache-Control`
 * de la réponse (`s-maxage`, `stale-while-revalidate`).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const [{ config }, snapshot, platforms, regions] = await Promise.all([
    getSiteDataCached(),
    getPublicCatalogCached(),
    getDigitalPlatforms(true),
    getDigitalRegions(true),
  ]);
  const catalog = snapshot.products;
  // Fraîcheur réelle : sur Preview, le catalogue est une copie datée du
  // catalogue de production, et les achats y sont fermés. Lue dans le MÊME
  // instantané que les produits servis — sinon l'API peut annoncer la date du
  // fichier versionné tout en renvoyant la synchronisation du jour.
  const source = snapshot.source ?? digitalCatalogSourceState();
  const purchasesEnabled = source.source === "fazercards-live";

  const products = catalog.map((product) => ({
    id: product.id,
    slug: product.slug,
    kind: product.kind,
    status: product.status,
    platform: product.platform,
    color: product.color,
    titleAr: product.titleAr,
    titleEn: product.titleEn,
    descriptionAr: product.descriptionAr,
    descriptionEn: product.descriptionEn,
    image: product.image,
    regions: product.regions,
    featuresAr: product.featuresAr,
    featuresEn: product.featuresEn,
    deliveryNoteAr: product.deliveryNoteAr,
    deliveryNoteEn: product.deliveryNoteEn,
    url: absoluteUrl(config, `/codes/${product.slug}`),
    fromUsd: lowestPriceUsd(product),
    denominations: product.denominations
      .filter((denomination) => denomination.available)
      .map((denomination) => ({
        label: denomination.label,
        faceValue: denomination.faceValue,
        region: denomination.region,
        priceUsd: denomination.priceUsd,
        noteAr: denomination.noteAr,
        noteEn: denomination.noteEn,
        // Quantité minimale d'achat (commande ≥ 1,50 USDT) : plafond(1,50 / prix).
        minQuantity: effectiveDenominationMinQuantity(denomination),
      })),
  }));

  return Response.json(
    {
      ok: true,
      count: products.length,
      baseCurrency: config.currency?.base ?? "USD",
      /**
       * Provenance et fraîcheur du catalogue servi. Un client (Mini App,
       * intégration) doit pouvoir distinguer le catalogue live d'une copie
       * d'aperçu sans deviner d'après le nombre de fiches.
       */
      source: {
        kind: source.source,
        previewCopy: source.previewCopy,
        generatedAt: source.generatedAt,
        ageDays: source.ageDays,
        aging: source.aging,
        stale: source.stale,
        /** `false` sur Preview : aucune commande ne peut aboutir. */
        purchasesEnabled,
      },
      // Affichage public : USDT (à parité avec le dollar, aucune conversion).
      displayCurrency: "USDT",
      platforms,
      regions,
      products,
    },
    {
      headers: {
        // `s-maxage` : 5 min au CDN, puis 1 h de service périmé pendant la
        // revalidation en arrière-plan. Une commande ne dépend JAMAIS de
        // cette réponse : le serveur recalcule prix et disponibilité.
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        "Vary": "Accept-Encoding",
      },
    },
  );
}
