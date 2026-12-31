import { alertPendingDigitalPayments } from "@/lib/pending-payment-alerts";
import { NextResponse } from "next/server";
import { resumeStaleDigitalOrders } from "@/lib/digital-resume";
import { deliveryQueueStats, runDeliveryQueue } from "@/lib/delivery-queue";
import { runDeliveryWatchdog } from "@/lib/delivery-watchdog";
import { hasCronSecret } from "@/lib/server-secret";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Un balayage enchaîne plusieurs livraisons fournisseur. */
export const maxDuration = 60;

/**
 * Travailleur de la file de livraison + reprise des commandes bloquées
 * (tâche planifiée toutes les 5 minutes).
 *
 * Deux étages, dans cet ordre :
 *
 *  1. **File de livraison** (`delivery_jobs`) : jobs dont l'heure de retry
 *     est passée — échec transitoire fournisseur, bail expiré d'un worker
 *     tué par la limite serverless, ou `awaiting_codes` à relire. Chaque
 *     job porte sa propre politique de backoff (60 s → 30 min) et son
 *     compteur de tentatives ; l'épuisement déclenche la revue manuelle et
 *     l'alerte Telegram.
 *  2. **Reprise historique** (`resumeStaleDigitalOrders`) : filet de
 *     sécurité pour les commandes payées dont le webhook s'est perdu
 *     avant même la création du job (grâce 15 min, 6 tentatives, 14 jours).
 *
 * Fréquence du plan : toutes les 5 minutes, inscrite à `config/crons.json`,
 * déclenchée hors de la plateforme — pingeur externe
 * (cron-job.org / UptimeRobot) ou `workflow_dispatch` de
 * `.github/workflows/cron-externe.yml` (voir docs/hebergement-production.md § 9).
 * Chaque passage réclame jusqu'à 5 jobs, soit ≤ 12 jobs/min tous passages
 * confondus — bien en dessous d'un achat par commande payée. Si le pingeur
 * venait à manquer, la latence des retries reste portée par l'IPN (`after()`),
 * le sondage client (15 s) et `/api/digital/orders/[ref]`.
 * Voir docs/webhooks-resilience.md.
 *
 * Protégée par `CRON_SECRET` : sans secret configuré, la route refuse de
 * tourner. `?dry=1` produit le diagnostic sans rien acheter.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "cron_not_configured" },
      { status: 503 },
    );
  }
  if (!hasCronSecret(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const params = new URL(req.url).searchParams;
  const dryRun = params.get("dry") === "1";
  // `?queue=0` : ne lancer que la reprise historique (diagnostic ciblé).
  const withQueue = params.get("queue") !== "0";

  try {
    let stats: Awaited<ReturnType<typeof deliveryQueueStats>> | null = null;
    let queue: Awaited<ReturnType<typeof runDeliveryQueue>> | null = null;

    if (withQueue) {
      stats = await deliveryQueueStats();
      queue = await runDeliveryQueue({ limit: 5, dryRun });
      if (queue.claimed > 0) {
        console.info("[delivery][file]", JSON.stringify(queue.results));
      }
    }

    const report = await resumeStaleDigitalOrders({ dryRun });
    if (report.attempted > 0 || report.manual > 0 || report.errors > 0) {
      console.info("[digital][reprise]", JSON.stringify(report));
    }

    // Une panne d'alerte ne doit jamais empêcher la file de livraison.
    const pendingAlerts = await alertPendingDigitalPayments({ dryRun }).catch((error) => {
      console.warn("[payments] alertes en attente indisponibles :", error instanceof Error ? error.message : error);
      return null;
    });

    // Watchdog de cohérence livraison/paiement (incident du 05/12/2026) :
    // détecte une commande livrée sans paiement confirmé et alerte sur
    // Telegram. Strictement en lecture sur les commandes ; une panne du
    // watchdog ne doit jamais affecter la file de livraison.
    const watchdog = await runDeliveryWatchdog({ dryRun }).catch((error) => {
      console.warn("[delivery][watchdog] passage impossible :", error instanceof Error ? error.message : error);
      return null;
    });

    return NextResponse.json({
      ok: true,
      pendingAlerts,
      watchdog,
      dryRun,
      ...report,
      queue,
      stats,
      // Le détail reste borné : un rapport de plusieurs mégaoctets ne sert à rien.
      results: report.results.slice(0, 30),
    });
  } catch (error) {
    console.error(
      "[digital][reprise] échec :",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ ok: false, error: "resume_failed" }, { status: 500 });
  }
}
