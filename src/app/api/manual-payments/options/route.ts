import { NextResponse } from "next/server";
import { getSiteData } from "@/lib/store";
import { siteConfig } from "@/lib/config";
import { publicManualPaymentOptions } from "@/lib/manual-payment-public";
import { readManualPaymentsAvailability } from "@/lib/manual-payment-availability";
import { readPhoneCardAvailability } from "@/lib/phone-card-availability";
import { getPublicPayGateOption, mergePayGateConfigWithEnv } from "@/lib/paygate";
import { publicPayGateOption } from "@/lib/paygate-core";
import { checkRateLimit } from "@/lib/rate-limit";
import { paymentBlockKeysFromRequest, readPaymentBlockStatus } from "@/lib/payment-block";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OPTIONS_LIMIT = {
  windowMs: 10 * 60 * 1000,
  max: 240,
  prefix: "manual-payment-options",
} as const;

/**
 * Méthodes de paiement manuel réellement proposables (Skrill / Neteller /
 * Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna).
 *
 * L'interface client ne peut pas lire la configuration serveur : cette route
 * lui donne uniquement ce qu'il faut pour afficher le compte à créditer, la
 * devise, le taux et la majoration. Aucun compte désactivé ou vide n'est
 * exposé, et aucun autre champ de configuration n'est renvoyé.
 *
 * Anti-abus (post-arnaque) : une identité bloquée par le compteur d'échecs de
 * paiement (déclarations refusées répétées) ne voit AUCUNE option déclarative
 * — ni virement manuel ni carte téléphonique. Le blocage est posé par
 * `payment_failure_blocks` et la réponse reste 200 avec des listes vides :
 * l'interface bascule sur la crypto automatique sans erreur visible.
 */
export async function GET(req: Request) {
  const decision = checkRateLimit(OPTIONS_LIMIT, req);
  if (!decision.allow) {
    return NextResponse.json(
      { ok: false, error: "rate_limited", retryAfterSec: decision.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(decision.retryAfterSec) } },
    );
  }

  // Identité bloquée (e-mail inconnu ici, donc IP + empreinte UA) → options masquées.
  const blockKeys = paymentBlockKeysFromRequest(req.headers, null);
  if (blockKeys.ipKey) {
    const blockStatus = await readPaymentBlockStatus(blockKeys);
    if (blockStatus?.blocked) {
      const cardGateway = await getPublicPayGateOption().catch(() => null);
      return NextResponse.json(
        {
          ok: true,
          options: [],
          phoneCardAvailable: false,
          cardGateway,
          paymentBlocked: true,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const availability = await readManualPaymentsAvailability();
  const phoneCardAvailable = (await readPhoneCardAvailability()) === "enabled";
  if (availability.status !== "enabled") {
    const cardGateway = await getPublicPayGateOption().catch(() => null);
    return NextResponse.json(
      { ok: true, options: [], phoneCardAvailable: false, cardGateway },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  try {
    const { config } = await getSiteData();
    const cardGateway = publicPayGateOption(mergePayGateConfigWithEnv(config.paygate));
    return NextResponse.json(
      {
        ok: true,
        options: publicManualPaymentOptions(config.manualPayments),
        phoneCardAvailable,
        cardGateway,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    // La configuration livrée par défaut est FERMÉE : l'échec de lecture ne
    // peut donc jamais exposer un moyen non configuré. Le tunnel de paiement
    // doit rester utilisable (le client garde la crypto), d'où le repli.
    console.error(
      "[manual-payment] configuration illisible, repli sur les valeurs par défaut :",
      error instanceof Error ? error.message : error,
    );
    const cardGateway = publicPayGateOption(mergePayGateConfigWithEnv(siteConfig.paygate));
    return NextResponse.json(
      {
        ok: true,
        options: publicManualPaymentOptions(siteConfig.manualPayments),
        phoneCardAvailable,
        cardGateway,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}
