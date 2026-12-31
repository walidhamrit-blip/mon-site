import { NextResponse } from "next/server";
import { hasCronSecret } from "@/lib/server-secret";
import {
  fazercardsSyncTimeBudgetMs,
  getFazercardsCatalog,
} from "@/lib/fazercards-catalog";
import { fazercardsConfigured } from "@/lib/fazercards";

/**
 * Rafraîchissement du catalogue FazerCards (tâche planifiée).
 *
 * Pourquoi une route dédiée : une synchronisation complète enchaîne un
 * appel HTTP par catégorie (~123 aujourd'hui). Dans le rendu d'une page,
 * cela dépasse le temps d'exécution d'une fonction serverless — la page
 * expirait et retombait silencieusement sur le catalogue historique, et les
 * fiches produit renvoyaient une erreur 500.
 *
 * Ici, l'exécution est longue mais bornée (`maxDuration`), et le résultat
 * est persisté en base : toutes les instances lisent ensuite la même copie
 * en une requête.
 *
 * Déclenchée par le plan `config/crons.json` **une fois par jour** et
 * protégée par `CRON_SECRET` si la variable est définie.
 *
 * ⚠️ Pourquoi pas plus souvent : une
 * synchro complète coûte un appel HTTP par catégorie (~123) plus les détails,
 * soit plusieurs dizaines de secondes de fonction. Le rafraîchissement utile
 * est assuré par CE cron et par le POST administrateur protégé. Le rendu
 * public ne synchronise JAMAIS (lecture seule, aucun `after()` de synchro) :
 * la copie peut donc avoir jusqu'à ~24 h. La caisse refuse les commandes au-delà
 * de `FAZERCARDS_CATALOG_MAX_STALE_MINUTES` (1440 par défaut, voir
 * fazercards-checkout-gate.ts). Multiplier le cron ferait empiler des synchros
 * concurrentes et de la facture d'invocations.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * Une synchro complète peut prendre plusieurs dizaines de secondes : la
 * fenêtre est bornée à 300 s (`maxDuration` ci-dessous), ce qui autorise le budget LONG
 * (`fazercardsSyncTimeBudgetMs`, 120 s par défaut) permet au cron quotidien
 * de couvrir la quasi-totalité du catalogue fournisseur (~1 100–1 300
 * catégories) en une seule passe, au lieu d'une fenêtre glissante de 25 s.
 */
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!process.env.CRON_SECRET?.trim()) {
    return NextResponse.json(
      { ok: false, error: "cron_not_configured" },
      { status: 503 },
    );
  }
  if (!hasCronSecret(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  if (!fazercardsConfigured()) {
    return NextResponse.json(
      { ok: false, error: "supplier_not_configured" },
      { status: 503 },
    );
  }

  const startedAt = Date.now();
  try {
    const catalog = await getFazercardsCatalog({
      force: true,
      timeBudgetMs: fazercardsSyncTimeBudgetMs(),
    });
    const durationMs = Date.now() - startedAt;
    console.info(
      `[fazercards][cron] ${catalog.products.length} produits synchronisés en ${durationMs} ms`,
    );
    return NextResponse.json({
      ok: true,
      products: catalog.products.length,
      fetchedAt: catalog.fetchedAt,
      durationMs,
      // Les erreurs par catégorie sont utiles au diagnostic mais restent
      // bornées : un fournisseur en panne ne doit pas produire une réponse
      // de plusieurs mégaoctets.
      errors: catalog.errors.slice(0, 10),
    });
  } catch (error) {
    console.error(
      "[fazercards][cron] synchronisation impossible :",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { ok: false, error: "sync_failed" },
      { status: 502 },
    );
  }
}
