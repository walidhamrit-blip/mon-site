// Journalisation du verdict RÉEL du fournisseur d'e-mail pour les codes
// livrés (boutique digitale).
//
// Un « envoyé » sans identifiant de message ni motif d'échec est
// indiagnosticable : c'est exactement ce qui rendait invisible un e-mail
// accepté mais jamais remis (domaine non vérifié, SPF/DKIM absents, spam).
// Le verdict est donc écrit sur la commande, quelle que soit l'origine de
// la livraison (Reloadly ou FazerCards).
//
// D2 : seuls les e-mails de livraison effective (codes, recharge livrée,
// confirmation hors système) passent par ici. L'e-mail « code en cours »
// de FazerCards ne contient aucun code et ne doit jamais alimenter ce
// journal — sinon son acceptation ferait croire que les codes sont
// envoyés. La traduction verdict → patch vit dans
// `@/lib/digital-email-log-core` (pure, testée sans base).

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { digitalOrders } from "@/db/schema";
import {
  digitalEmailOutcomePatch,
  type DigitalEmailResult,
} from "@/lib/digital-email-log-core";

export type { DigitalEmailResult } from "@/lib/digital-email-log-core";
export { digitalEmailOutcomePatch } from "@/lib/digital-email-log-core";

/**
 * Enregistre le résultat de l'envoi de l'e-mail de livraison.
 * N'échoue jamais : une erreur d'écriture ne doit pas faire perdre la
 * livraison (les codes restent consultables par le client et l'admin).
 */
export async function recordDigitalEmailOutcome(
  orderId: number,
  result: DigitalEmailResult,
): Promise<void> {
  const patch = digitalEmailOutcomePatch(result);
  try {
    await db.update(digitalOrders).set(patch).where(eq(digitalOrders.id, orderId));
  } catch (error) {
    console.warn(
      "[digital] suivi e-mail non enregistré :",
      error instanceof Error ? error.message : error,
    );
  }
  if (!result.ok) {
    console.warn("[digital] e-mail codes non envoyé :", result.error);
  }
}
