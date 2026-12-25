import { NextResponse } from "next/server";
import { processG2gDeliveryQueue } from "@/lib/g2g-delivery";
import { hasCronSecret } from "@/lib/server-secret";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** La file traite quelques livraisons par exécution : largement sous la limite. */
export const maxDuration = 30;

/**
 * File de livraison G2G. Cron volontairement suspendu (`config/crons.json`) jusqu'à
 * validation de la configuration ; le handler reste disponible pour un appel
 * manuel protégé par CRON_SECRET.
 *
 * Les lignes anciennes ou en attente sont réclamées pour examen manuel.
 * Aucun code n'est envoyé tant que le format fournisseur n'est pas vérifié.
 * Une alerte Telegram est tentée ; surveiller aussi le panneau des échecs.
 *
 * Protégé par `CRON_SECRET` (obligatoire : le déclencheur — GitHub Actions ou
 * pingeur externe — envoie l'en-tête `Authorization: Bearer <secret>`).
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

  const { claimed, results } = await processG2gDeliveryQueue(20);

  const summary = results.reduce(
    (acc, r) => {
      acc[r.kind] = (acc[r.kind] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  return NextResponse.json({
    ok: true,
    claimed,
    results: summary,
    detail: results.map((r) => ({
      deliveryId: r.deliveryId,
      kind: r.kind,
      attempts: r.attempts,
      ...(r.reason ? { reason: r.reason.slice(0, 200) } : {}),
    })),
  });
}
