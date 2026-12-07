/**
 * Gardes serveur d'un environnement d'APERÇU (Preview).
 *
 * Ce module est l'adaptateur Next du noyau pur `preview-guard-core.ts`. Il ne
 * contient aucune décision : les règles (et leurs tests) vivent dans le noyau.
 *
 * Usage — en tête de TOUTE route capable de créer une commande, d'encaisser
 * ou d'acheter chez un fournisseur :
 *
 *   const blocked = previewPaymentsBlocked(req);
 *   if (blocked) return blocked;
 *
 * Le garde est appliqué AVANT la lecture du corps, la validation, le contrôle
 * de sécurité métier et tout appel réseau : une requête forgée à la main ne
 * peut donc rien déclencher, même si elle contourne l'interface.
 */

import { NextResponse } from "next/server";
import {
  purchaseEnvironment,
  purchaseGuardDecision,
} from "./preview-guard-core.ts";

/**
 * Réponse de refus, ou `null` quand les achats sont autorisés.
 *
 * La réponse est volontairement explicite (statut 402, code machine stable,
 * message bilingue) : une intégration qui reçoit un refus incompréhensible
 * finit par être « corrigée » en désactivant le garde.
 */
export function previewPaymentsBlocked(
  req?: Request,
  action: "checkout" | "payment" = "payment",
): NextResponse | null {
  const decision = purchaseGuardDecision(purchaseEnvironment(), action);
  if (!decision.blocked) return null;

  const french = decision.message;
  const english =
    action === "checkout"
      ? "Purchases are disabled on this environment (preview). No order was created and no payment was requested."
      : "Payments are disabled on this environment (preview). No transaction was triggered.";

  const body = {
    ok: false,
    error: decision.code,
    message: `${french} / ${english}`,
    environment: decision.environment,
    /** Rien n'a été créé : le client peut réessayer sans risque de doublon. */
    orderCreated: false,
  };

  const headers: Record<string, string> = {
    // Jamais de cache d'un refus d'achat : le déploiement peut changer.
    "Cache-Control": "no-store",
    // Aucun robot ne doit indexer une réponse d'erreur de caisse.
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (req) {
    const origin = req.headers.get("origin");
    if (origin) headers["Vary"] = "Origin";
  }

  return NextResponse.json(body, { status: decision.status, headers });
}
