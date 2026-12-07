import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  fazercardsSyncTimeBudgetMs,
  getFazercardsCatalog,
} from "@/lib/fazercards-catalog";
import { fazercardsConfigured } from "@/lib/fazercards";
import { productionPaymentsEnabled } from "@/lib/preview-guard-core";

/**
 * Rafraîchissement du catalogue FazerCards (cron Vercel).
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
 * Déclenchée par `vercel.json` **une fois par jour** et protégée par
 * `CRON_SECRET` si la variable est définie.
 *
 * ⚠️ Pourquoi pas plus souvent, alors que le plan Pro le permettrait : une
 * synchro complète coûte un appel HTTP par catégorie (~123) plus les détails,
 * soit plusieurs dizaines de secondes de fonction. Le rafraîchissement utile
 * est déjà assuré après chaque réponse (`after()` dans le rendu) et par le
 * TTL du cache ; multiplier le cron ne ferait qu'empiler des synchros
 * concurrentes et de la facture d'invocations.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * Une synchro complète peut prendre plusieurs dizaines de secondes — et sur
 * Vercel Pro, la fonction autorise jusqu'à 300 s : le budget LONG
 * (`fazercardsSyncTimeBudgetMs`, 120 s par défaut) permet au cron quotidien
 * de couvrir la quasi-totalité du catalogue fournisseur (~1 100–1 300
 * catégories) en une seule passe, au lieu d'une fenêtre glissante de 25 s.
 */
export const maxDuration = 300;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const header = req.headers.get("authorization")?.trim() ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const token = header.slice(7).trim();
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  // Jamais de synchronisation fournisseur hors production : le cron tourne
  // aussi sur Preview, où il ne doit ni appeler le fournisseur ni écrire dans
  // la base d'aperçu. Le catalogue public y vient de la copie (voir
  // `docs/catalogue-preview.md`).
  if (!productionPaymentsEnabled()) {
    return NextResponse.json(
      { ok: false, error: "not_production", message: "Synchronisation fournisseur réservée à la production." },
      { status: 403 },
    );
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
