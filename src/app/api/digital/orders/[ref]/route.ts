import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { orders } from "@/db/schema";
import { getPublicDigitalOrder } from "@/lib/digital-orders";
import { trackingTokenFromRequest } from "@/lib/order-tracking";
import { readPaymentBlockStatus } from "@/lib/payment-block";
import { paymentAttemptsPreview, paymentBlockEmailKey } from "@/lib/payment-block-core";
import { clientIpKeyFromHeaders } from "@/lib/rate-limit";

/**
 * Suivi public d'une commande digitale.
 *
 * Exige le jeton de suivi (en-tête `x-order-tracking-token`, `Bearer`, ou
 * `?t=`) : sans lui, la commande est introuvable (404), jamais « 403 » —
 * on ne révèle pas l'existence d'une référence.
 *
 * Les codes ne sont renvoyés qu'une fois la commande livrée, et le jeton
 * est le seul secret qui y donne accès.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, context: { params: Promise<{ ref: string }> }) {
  const { ref } = await context.params;
  const token = trackingTokenFromRequest(req);

  try {
    const order = await getPublicDigitalOrder(decodeURIComponent(ref ?? ""), token);
    if (!order) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    // Aperçu du compteur d'échecs consécutifs (blocage automatique) : la
    // page de suivi prévient le client avant que le prochain checkout ne
    // soit refusé. Clés = e-mail de la commande + IP de la requête, comme
    // le compteur lui-même ; aucune donnée personnelle n'est exposée.
    let paymentAttempts: ReturnType<typeof paymentAttemptsPreview> | null = null;
    if (order.status === "pending" || order.status === "failed") {
      try {
        await ensureSchema();
        const [paymentRow] = await db
          .select({ email: orders.email })
          .from(orders)
          .where(eq(orders.ref, order.ref))
          .limit(1);
        const view = await readPaymentBlockStatus({
          emailKey: paymentBlockEmailKey(paymentRow?.email ?? null),
          ipKey: clientIpKeyFromHeaders(req.headers),
        });
        if (view && view.attempts > 0) paymentAttempts = paymentAttemptsPreview(view);
      } catch {
        // Aperçu indisponible : la page de suivi reste utilisable telle quelle.
      }
    }
    return NextResponse.json(
      { ok: true, order, paymentAttempts },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error(
      "[digital][suivi] échec :",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { ok: false, error: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
