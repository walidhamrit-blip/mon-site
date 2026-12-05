/**
 * Blocage d'un client après N tentatives de paiement consécutives sans
 * succès — couche BASE DE DONNÉES (la logique pure vit dans
 * `payment-block-core.ts`, la table dans `payment_failure_blocks`).
 *
 * Identités suivies, par ordre de fiabilité :
 *  - e-mail (normalisé) : c'est la clé principale — le client l'a saisie
 *    lui-même au moment du paiement ;
 *  - IP (normalisée /64 pour IPv6, cf. `rate-limit.ts`) : repli pour les
 *    paiements sans e-mail (crypto flexible) et filet contre les
 *    changements d'adresse e-mail d'un même client.
 *
 * Deux lignes par tentative (une par type d'identité) ; la vue exposée
 * fusionne les deux (bloqué si l'une OU l'autre l'est).
 *
 * Tolérance aux pannes : le compteur ne doit JAMAIS casser le tunnel de
 * paiement. Toute erreur de base → fail-open (la tentative passe) + log.
 */
import { and, desc, eq, gte, lt, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { db, ensureSchema } from "@/db";
import { orders, paymentFailureBlocks } from "@/db/schema";
import {
  type PaymentBlockIdentityType,
  type PaymentBlockPayload,
  type PaymentBlockRow,
  type PaymentBlockStatusView,
  decidePendingCheckoutOverLimit,
  mergePaymentBlockRows,
  paymentBlockDurationHours,
  paymentBlockEmailKey,
  paymentBlockPayload,
  paymentBlockThreshold,
  pendingCheckoutLimit,
  pendingCheckoutPayload,
  pendingCheckoutWindowHours,
} from "@/lib/payment-block-core";
import { clientIpKeyFromHeaders, clientIpKeyFromString } from "@/lib/rate-limit";
import { getSiteData } from "@/lib/store";

/** Clés d'identité d'une tentative de paiement (les deux peuvent être absentes). */
export interface PaymentBlockKeys {
  emailKey: string | null;
  ipKey: string | null;
}

/** Extrait les clés d'identité d'une requête de checkout. */
export function paymentBlockKeysFromRequest(
  headers: Headers,
  email: string | null | undefined,
): PaymentBlockKeys {
  return {
    emailKey: paymentBlockEmailKey(email),
    ipKey: clientIpKeyFromHeaders(headers),
  };
}

/**
 * Relâche les blocages dont la durée configurée est dépassée : compteur et
 * flag remis à zéro, l'historique (totaux) est conservé pour l'audit.
 * Appelée avant chaque lecture/incrément — un seul UPDATE indexé, coût
 * négligeable. Avec `PAYMENT_BLOCK_DURATION_HOURS=0` (permanent), rien.
 */
async function releaseExpiredPaymentBlocks(): Promise<void> {
  const hours = paymentBlockDurationHours();
  if (hours <= 0) return;
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
  try {
    await db
      .update(paymentFailureBlocks)
      .set({
        blocked: false,
        blockedAt: null,
        consecutiveFailures: 0,
        updatedAt: new Date(),
      })
      .where(
        and(eq(paymentFailureBlocks.blocked, true), lt(paymentFailureBlocks.blockedAt, cutoff)),
      );
  } catch (error) {
    console.warn(
      "[payment-block] purge des blocages expirés impossible :",
      error instanceof Error ? error.message : error,
    );
  }
}

function rowsFromDb(
  raw: (typeof paymentFailureBlocks.$inferSelect)[],
): PaymentBlockRow[] {
  return raw.map((row) => ({
    identityType: row.identityType,
    identityKey: row.identityKey,
    consecutiveFailures: row.consecutiveFailures,
    totalFailures: row.totalFailures,
    totalSuccesses: row.totalSuccesses,
    blocked: row.blocked,
    blockedAt: row.blockedAt,
    lastFailureAt: row.lastFailureAt,
    lastSuccessAt: row.lastSuccessAt,
  }));
}

function identityCondition(keys: PaymentBlockKeys) {
  const conditions = [];
  if (keys.emailKey) {
    conditions.push(
      and(
        eq(paymentFailureBlocks.identityType, "email" satisfies PaymentBlockIdentityType),
        eq(paymentFailureBlocks.identityKey, keys.emailKey),
      ),
    );
  }
  if (keys.ipKey) {
    conditions.push(
      and(
        eq(paymentFailureBlocks.identityType, "ip" satisfies PaymentBlockIdentityType),
        eq(paymentFailureBlocks.identityKey, keys.ipKey),
      ),
    );
  }
  return conditions.length === 1 ? conditions[0] : or(...conditions);
}

/** Statut fusionné (e-mail + IP) pour des clés données. */
export async function readPaymentBlockStatus(
  keys: PaymentBlockKeys,
): Promise<PaymentBlockStatusView | null> {
  const threshold = paymentBlockThreshold();
  const durationHours = paymentBlockDurationHours();
  try {
    await ensureSchema();
    await releaseExpiredPaymentBlocks();
    const raw = await db
      .select()
      .from(paymentFailureBlocks)
      .where(identityCondition(keys));
    if (raw.length === 0) {
      return {
        blocked: false,
        attempts: 0,
        threshold,
        remaining: threshold,
        blockedAt: null,
        expiresAt: null,
        lastFailureAt: null,
      };
    }
    return mergePaymentBlockRows(rowsFromDb(raw), threshold, durationHours);
  } catch (error) {
    // Fail-open : une panne de la table de statistiques ne doit jamais
    // empêcher un client de payer.
    console.warn(
      "[payment-block] lecture du statut impossible :",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Enregistre un échec de paiement terminal (facture expirée, transaction
 * rejetée…) pour chaque identité disponible et bloque au seuil.
 * Retourne la vue fusionnée APRÈS incrément (utile pour répondre au
 * client avec le nombre de tentatives restantes).
 */
export async function recordPaymentFailure(
  keys: PaymentBlockKeys,
): Promise<PaymentBlockStatusView | null> {
  const threshold = paymentBlockThreshold();
  const durationHours = paymentBlockDurationHours();
  if (!keys.emailKey && !keys.ipKey) return null;
  try {
    await ensureSchema();
    await releaseExpiredPaymentBlocks();
    const now = new Date();
    const targets: PaymentBlockIdentityType[] = [];
    if (keys.emailKey) targets.push("email");
    if (keys.ipKey) targets.push("ip");

    for (const type of targets) {
      const key = type === "email" ? keys.emailKey! : keys.ipKey!;
      const freshDecision = 1 >= threshold;
      await db
        .insert(paymentFailureBlocks)
        .values({
          identityType: type,
          identityKey: key,
          email: type === "email" ? key : null,
          ip: type === "ip" ? key : null,
          consecutiveFailures: 1,
          totalFailures: 1,
          lastFailureAt: now,
          blocked: freshDecision,
          blockedAt: freshDecision ? now : null,
          blockReason: freshDecision ? "failed_attempts" : null,
        })
        // Échec supplémentaire sur une identité connue : incrément atomique
        // et blocage collant dès que le seuil est atteint (jamais rétrogradé).
        .onConflictDoUpdate({
          target: [paymentFailureBlocks.identityType, paymentFailureBlocks.identityKey],
          set: {
            consecutiveFailures: sql`${paymentFailureBlocks.consecutiveFailures} + 1`,
            totalFailures: sql`${paymentFailureBlocks.totalFailures} + 1`,
            lastFailureAt: now,
            updatedAt: now,
            blocked: sql`(${paymentFailureBlocks.blocked} OR ${paymentFailureBlocks.consecutiveFailures} + 1 >= ${threshold})`,
            blockedAt: sql`CASE
              WHEN ${paymentFailureBlocks.blocked} OR ${paymentFailureBlocks.consecutiveFailures} + 1 >= ${threshold}
                THEN coalesce(${paymentFailureBlocks.blockedAt}, ${now})
              ELSE ${paymentFailureBlocks.blockedAt}
            END`,
            blockReason: sql`CASE
              WHEN ${paymentFailureBlocks.blocked} OR ${paymentFailureBlocks.consecutiveFailures} + 1 >= ${threshold}
                THEN coalesce(${paymentFailureBlocks.blockReason}, 'failed_attempts')
              ELSE ${paymentFailureBlocks.blockReason}
            END`,
          },
        });
    }

    const raw = await db
      .select()
      .from(paymentFailureBlocks)
      .where(identityCondition(keys));
    return mergePaymentBlockRows(rowsFromDb(raw), threshold, durationHours);
  } catch (error) {
    console.warn(
      "[payment-block] enregistrement de l'échec impossible :",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Paiement réussi : remise à zéro des échecs si l'identité n'est pas bloquée.
 * Un blocage actif est permanent et reste en place jusqu'à l'action admin.
 * Les totaux (audit) sont conservés.
 */
export async function recordPaymentSuccess(
  keys: PaymentBlockKeys,
): Promise<void> {
  if (!keys.emailKey && !keys.ipKey) return;
  try {
    await ensureSchema();
    const now = new Date();
    const reset = {
      // Un paiement déjà en attente peut réussir après le blocage : il est
      // comptabilisé, mais ne réactive jamais automatiquement l'identité.
      consecutiveFailures: sql`CASE WHEN ${paymentFailureBlocks.blocked} THEN ${paymentFailureBlocks.consecutiveFailures} ELSE 0 END`,
      totalSuccesses: sql`${paymentFailureBlocks.totalSuccesses} + 1`,
      lastSuccessAt: now,
      updatedAt: now,
    };
    if (keys.emailKey) {
      await db
        .update(paymentFailureBlocks)
        .set(reset)
        .where(
          and(
            eq(paymentFailureBlocks.identityType, "email"),
            eq(paymentFailureBlocks.identityKey, keys.emailKey),
          ),
        );
    }
    if (keys.ipKey) {
      await db
        .update(paymentFailureBlocks)
        .set(reset)
        .where(
          and(
            eq(paymentFailureBlocks.identityType, "ip"),
            eq(paymentFailureBlocks.identityKey, keys.ipKey),
          ),
        );
    }
  } catch (error) {
    console.warn(
      "[payment-block] remise à zéro après succès impossible :",
      error instanceof Error ? error.message : error,
    );
  }
}

/**
 * Garde-fou des routes de création de paiement : renvoie une réponse 403
 * « payment_blocked » (message + liens support/WhatsApp) si l'une des
 * identités est bloquée, sinon null (la tentative peut continuer).
 * `locale` permet d'aligner le message sur la langue du formulaire.
 */
export async function paymentBlockGuardResponse(
  req: Request,
  email: string | null | undefined,
  locale?: "ar" | "en",
): Promise<NextResponse | null> {
  const keys = paymentBlockKeysFromRequest(req.headers, email);
  if (!keys.emailKey && !keys.ipKey) return null;
  const view = await readPaymentBlockStatus(keys);
  if (!view?.blocked) return null;
  const resolvedLocale = locale ?? "ar";
  // La configuration (numéro WhatsApp) n'est lue que sur le chemin refusé :
  // aucune lecture supplémentaire pour un checkout autorisé.
  let whatsapp = "";
  try {
    const { config } = await getSiteData();
    whatsapp = config.whatsapp ?? "";
  } catch {
    whatsapp = "";
  }
  const payload: PaymentBlockPayload = paymentBlockPayload(view, {
    whatsapp,
    locale: resolvedLocale,
  });
  return NextResponse.json(
    { ok: false, error: "payment_blocked", message: payload.message, block: payload },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

/* ────────── Plafond de commandes impayées simultanées ───────────────────── */

/**
 * Nombre de GROUPES de commandes impayées (`status = pending`) créées dans
 * la fenêtre glissante par cette identité (e-mail OU IP de checkout).
 *
 * Un groupe = un checkout : les tranches d'un même plan partagent
 * `group_ref` (sinon la référence propre). Compter les groupes plutôt que
 * les lignes évite qu'un checkout en 3 tranches (3 lignes d'un coup)
 * consomme tout le plafond.
 *
 * Erreurs de base → -1 : l'appelant fait fail-open (le plafond ne doit
 * jamais casser un checkout légitime).
 */
export async function pendingCheckoutGroupCount(
  keys: PaymentBlockKeys,
  windowHours: number,
): Promise<number> {
  const cutoff = new Date(Date.now() - windowHours * 60 * 60 * 1000);
  const identityConditions = [];
  if (keys.emailKey) {
    // Les e-mails sont stockés tels que saisis : comparaison insensible à
    // la casse pour rattraper « Client@X.com » vs « client@x.com ».
    identityConditions.push(sql`lower(${orders.email}) = ${keys.emailKey}`);
  }
  if (keys.ipKey) {
    identityConditions.push(eq(orders.checkoutIp, keys.ipKey));
  }
  if (identityConditions.length === 0) return 0;
  const [row] = await db
    .select({
      groups: sql<number>`count(distinct coalesce(${orders.groupRef}, ${orders.ref}))::int`,
    })
    .from(orders)
    .where(
      and(
        or(
          eq(orders.status, "pending"),
          // Les preuves manuelles/cartes refusées restent dans le plafond
          // anti-abus même si leur commande est passée en statut failed.
          sql`${orders.ipnStatus} IN ('manual_payment_rejected', 'phone_card_rejected')`,
        ),
        gte(orders.createdAt, cutoff),
        or(...identityConditions),
      ),
    );
  return Number(row?.groups ?? 0);
}

/**
 * Garde-fou « trop de commandes impayées » : refuse la création d'une
 * nouvelle commande quand l'identité (e-mail OU IP de checkout) a déjà
 * atteint `PENDING_CHECKOUT_LIMIT` groupes impayés dans la fenêtre
 * glissante. Réponse 403 `payment_blocked` (même code que le blocage à 5
 * échecs : les dialogues clients affichent le même panneau dédié), ou
 * null si la tentative peut continuer.
 */
export async function pendingCheckoutGuardResponse(
  req: Request,
  email: string | null | undefined,
  locale?: "ar" | "en",
): Promise<NextResponse | null> {
  const keys = paymentBlockKeysFromRequest(req.headers, email);
  if (!keys.emailKey && !keys.ipKey) return null;
  const limit = pendingCheckoutLimit();
  const windowHours = pendingCheckoutWindowHours();
  let count = 0;
  try {
    await ensureSchema();
    count = await pendingCheckoutGroupCount(keys, windowHours);
  } catch (error) {
    // Fail-open : une panne de base ne doit jamais bloquer un client.
    console.warn(
      "[payment-block] comptage des commandes impayées impossible :",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
  if (!decidePendingCheckoutOverLimit(count, limit)) return null;
  const resolvedLocale = locale ?? "ar";
  let whatsapp = "";
  try {
    const { config } = await getSiteData();
    whatsapp = config.whatsapp ?? "";
  } catch {
    whatsapp = "";
  }
  const payload = pendingCheckoutPayload(
    { count, limit, windowHours },
    { whatsapp, locale: resolvedLocale },
  );
  return NextResponse.json(
    { ok: false, error: "payment_blocked", message: payload.message, block: payload },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

/* ----------------------------- Administration ---------------------------- */

/** Ligne exposée au panneau d'administration (dates en ISO). */
export interface PaymentBlockAdminRow {
  identityType: string;
  identityKey: string;
  email: string | null;
  ip: string | null;
  consecutiveFailures: number;
  totalFailures: number;
  totalSuccesses: number;
  blocked: boolean;
  blockReason: string | null;
  blockNote: string | null;
  blockedByAdmin: boolean;
  blockedAt: string | null;
  lastFailureAt: string | null;
  lastSuccessAt: string | null;
  updatedAt: string | null;
}

/** Liste des identités (bloquées d'abord, puis les plus actives). */
export async function listPaymentBlockIdentities(): Promise<PaymentBlockAdminRow[]> {
  await ensureSchema();
  await releaseExpiredPaymentBlocks();
  const raw = await db
    .select()
    .from(paymentFailureBlocks)
    .orderBy(desc(paymentFailureBlocks.blocked), desc(paymentFailureBlocks.updatedAt))
    .limit(200);
  return raw.map((row) => ({
    identityType: row.identityType,
    identityKey: row.identityKey,
    email: row.email,
    ip: row.ip,
    consecutiveFailures: row.consecutiveFailures,
    totalFailures: row.totalFailures,
    totalSuccesses: row.totalSuccesses,
    blocked: row.blocked,
    blockReason: row.blockReason,
    blockNote: row.blockNote,
    blockedByAdmin: row.blockedByAdmin,
    blockedAt: row.blockedAt?.toISOString() ?? null,
    lastFailureAt: row.lastFailureAt?.toISOString() ?? null,
    lastSuccessAt: row.lastSuccessAt?.toISOString() ?? null,
    updatedAt: row.updatedAt?.toISOString() ?? null,
  }));
}

/**
 * Blocage manuel permanent par l'administrateur pour suspicion de fraude.
 * L'identité est validée et normalisée avant d'être enregistrée.
 */
export async function blockPaymentIdentity(
  identityType: "email" | "ip",
  rawKey: string,
  reason: string,
): Promise<boolean> {
  const key = identityType === "email"
    ? paymentBlockEmailKey(rawKey)
    : clientIpKeyFromString(rawKey);
  const note = reason.trim().slice(0, 500);
  if (!key || !note) return false;
  await ensureSchema();
  const now = new Date();
  const updated = await db
    .insert(paymentFailureBlocks)
    .values({
      identityType,
      identityKey: key,
      email: identityType === "email" ? key : null,
      ip: identityType === "ip" ? key : null,
      blocked: true,
      blockedAt: now,
      blockReason: "suspected_fraud",
      blockNote: note,
      blockedByAdmin: true,
    })
    .onConflictDoUpdate({
      target: [paymentFailureBlocks.identityType, paymentFailureBlocks.identityKey],
      set: {
        blocked: true,
        blockedAt: sql`coalesce(${paymentFailureBlocks.blockedAt}, ${now})`,
        blockReason: "suspected_fraud",
        blockNote: note,
        blockedByAdmin: true,
        updatedAt: now,
      },
    })
    .returning({ id: paymentFailureBlocks.id });
  return updated.length > 0;
}

/**
 * Déblocage manuel par le support : lève le blocage et remet le compteur à
 * zéro pour la clé fournie (e-mail ou IP, peu importe le type).
 */
export async function unblockPaymentIdentity(rawKey: string): Promise<boolean> {
  const key = rawKey.trim().toLowerCase();
  if (!key) return false;
  await ensureSchema();
  const updated = await db
    .update(paymentFailureBlocks)
    .set({
      blocked: false,
      blockedAt: null,
      consecutiveFailures: 0,
      blockReason: null,
      blockNote: null,
      blockedByAdmin: false,
      updatedAt: new Date(),
    })
    .where(eq(paymentFailureBlocks.identityKey, key))
    .returning({ id: paymentFailureBlocks.id });
  return updated.length > 0;
}
