/**
 * Demande réelle par fiche produit, pour la fenêtre du catalogue public.
 *
 * Source : `digital_orders` — les commandes **payées** (et celles déjà
 * livrées ou traitées manuellement), sur une fenêtre glissante. C'est le seul
 * signal de demande dont dispose le dépôt : il ne dépend d'aucun appel
 * fournisseur et n'ajoute aucune écriture.
 *
 * Cette fonction ne lève JAMAIS : sans base (déploiement, test, incident),
 * elle renvoie une table vide et la fenêtre retombe sur l'ordre du
 * fournisseur. Une panne de lecture ne doit pas vider la boutique.
 */

import { and, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { digitalOrders } from "@/db/schema";

/** Fenêtre d'observation : la demande récente, pas la popularité historique. */
export const DEMAND_WINDOW_DAYS = 180;

/** Statuts qui prouvent un achat réel (voir `digital_orders.status`). */
const PAID_STATUSES = ["paid", "manual", "delivered"] as const;

export async function readProductDemandCounts(): Promise<Record<string, number>> {
  try {
    const since = new Date(Date.now() - DEMAND_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const rows = await db
      .select({
        id: digitalOrders.productId,
        count: sql<number>`count(*)::int`,
      })
      .from(digitalOrders)
      .where(
        and(
          gte(digitalOrders.createdAt, since),
          // `inArray` paramétrise la liste : aucun `sql.raw` ni
          // interpolation de texte — la requête reste immunisée contre
          // l'injection même si la liste de statuts évolue.
          inArray(digitalOrders.status, [...PAID_STATUSES]),
        ),
      )
      .groupBy(digitalOrders.productId);

    const counts: Record<string, number> = {};
    for (const row of rows) {
      if (!row.id) continue;
      const value = Number(row.count);
      if (Number.isFinite(value) && value > 0) counts[row.id] = value;
    }
    return counts;
  } catch (error) {
    console.warn(
      "[catalogue] demande indisponible, fenêtre sur l'ordre fournisseur :",
      error instanceof Error ? error.message : error,
    );
    return {};
  }
}
