import { createHash } from "node:crypto";
import { and, desc, eq, gte, like, or, sql } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { adminSecurityEvents, adminSecurityState, settings } from "@/db/schema";
import { clientIpKeyFromHeaders } from "@/lib/rate-limit";
import { sendTelegramMessage, telegramConfig } from "@/lib/telegram";
import { getSiteData } from "@/lib/store";
import { mailLeadRecipient, sendEmail } from "@/lib/mailer";
import { adminNoticeFailureDetail } from "@/lib/digital-email-log-core";
import {
  REVOKED_SESSION_KEY_PREFIX,
  isAdminSessionRevokedWithStore,
  revokeAdminSessionWithStore,
  revokeAdminSessionWithStoreResult,
  revokedSessionSettingKey,
  type AdminSessionRevocationOutcome,
  type AdminSessionRevocationStore,
} from "@/lib/admin-session-revocation";

export {
  isAdminSessionRevokedWithStore,
  revokeAdminSessionWithStore,
  revokeAdminSessionWithStoreResult,
  type AdminSessionRevocationOutcome,
  type AdminSessionRevocationStore,
};
import { ACCESS_COUNTER_LIMIT, ACCESS_EVENT_LIMIT, type AccessEventRow } from "@/lib/admin-access";

function requestFingerprint(headers: Headers): string | null {
  const ua = headers.get("user-agent") ?? "";
  if (!ua) return null;
  return createHash("sha256")
    .update(`${ua}\n${headers.get("accept-language") ?? ""}`)
    .digest("hex")
    .slice(0, 32);
}

/**
 * État du verrouillage persistant de la connexion administrateur.
 *
 * - `open` : aucune série d'échecs récente, connexion autorisée ;
 * - `blocked` : au moins 5 `login_failed` en 15 min pour cette IP ou cette
 *   empreinte (UA + langue) ;
 * - `unavailable` : la base n'a pas répondu (DATABASE_URL absente, Neon en
 *   veille, table pas encore créée). Le verrouillage persistant ne peut pas
 *   être évalué : l'appelant ne doit pas afficher « Accès temporairement
 *   bloqué » (message faux et définitif) mais resserrer le limiteur en
 *   mémoire, seule protection encore fiable.
 */
export type AdminLoginGate = "open" | "blocked" | "unavailable";

/**
 * Limiteur persistant multi-instance pour la connexion administrateur.
 *
 * Seuls les `login_failed` comptent : inclure `login_rate_limited` rendrait
 * le blocage auto-entretenu (chaque tentative bloquée enregistre un nouvel
 * événement, qui prolonge le blocage indéfiniment si l'utilisateur réessaie).
 *
 * Un incident base ne verrouille pas l'admin : il renvoie `unavailable`
 * (dégradé) au lieu de `blocked`, et `login()` compense avec une limite en
 * mémoire resserrée. L'ancien `return true` sur erreur affichait « Accès
 * temporairement bloqué » dès la première tentative alors que le mot de
 * passe pouvait être parfaitement correct.
 */
export async function adminLoginGate(headers: Headers): Promise<AdminLoginGate> {
  try {
    await ensureSchema();
    const ip = clientIpKeyFromHeaders(headers);
    const fingerprint = requestFingerprint(headers);
    if (!ip && !fingerprint) return "open";
    const identity = [];
    if (ip) identity.push(eq(adminSecurityEvents.ip, ip));
    if (fingerprint) identity.push(eq(adminSecurityEvents.fingerprint, fingerprint));
    const [recent] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(adminSecurityEvents)
      .where(and(
        eq(adminSecurityEvents.eventType, "login_failed"),
        gte(adminSecurityEvents.createdAt, new Date(Date.now() - 15 * 60 * 1000)),
        or(...identity),
      ));
    return Number(recent?.count ?? 0) >= 5 ? "blocked" : "open";
  } catch (error) {
    console.warn("[admin-security] limite persistante indisponible (mode dégradé) :", error instanceof Error ? error.message : error);
    return "unavailable";
  }
}

/** Compatibilité : `true` uniquement pour un blocage réel, jamais pour une panne base. */
export async function isAdminLoginBlocked(headers: Headers): Promise<boolean> {
  return (await adminLoginGate(headers)) === "blocked";
}

/** Journalise sans stocker mot de passe, cookie, jeton ou données sensibles. */

export async function recordAdminSecurityEvent(
  eventType: string,
  headers: Headers,
  details = "",
): Promise<void> {
  try {
    await ensureSchema();
    const ip = clientIpKeyFromHeaders(headers);
    await db.insert(adminSecurityEvents).values({
      eventType: eventType.slice(0, 80),
      ip,
      fingerprint: requestFingerprint(headers),
      details: details.slice(0, 240),
    });
    if (eventType === "login_failed") {
      const [recent] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(adminSecurityEvents)
        .where(and(
          eq(adminSecurityEvents.eventType, "login_failed"),
          gte(adminSecurityEvents.createdAt, new Date(Date.now() - 15 * 60 * 1000)),
        ));
      const count = Number(recent?.count ?? 0);
      if (count > 0 && count % 5 === 0) {
        const { adminChatId } = telegramConfig();
        if (adminChatId) {
          await sendTelegramMessage(adminChatId, `⚠️ Sécurité admin : ${count} échecs de connexion enregistrés en 15 minutes. IP : ${ip ?? "indisponible"}.`);
        }
      }
    }
  } catch (error) {
    console.warn("[admin-security] journal indisponible :", error instanceof Error ? error.message : error);
  }
}

/**
 * Révocation individuelle à la déconnexion (NEW-01) — implémentation Drizzle.
 *
 * Le cœur de la vérification/révocation vit dans le module pur
 * `admin-session-revocation.ts` (testable avec un adaptateur mémoire) ;
 * ici ne restent que l'accès aux tables existantes et les wrappers
 * utilisés par `auth.ts` / les Server Actions. Aucune table nouvelle :
 * globale dans `admin_security_state`, individuelle par empreinte dans
 * `settings` (clé primaire existante).
 */
export function createDbAdminSessionRevocationStore(): AdminSessionRevocationStore {
  return {
    async load(fingerprint) {
      const [rows, revokedRows] = await Promise.all([
        db
          .select({ sessionsRevokedAt: adminSecurityState.sessionsRevokedAt })
          .from(adminSecurityState)
          .where(eq(adminSecurityState.id, 1))
          .limit(1),
        db
          .select({ value: settings.value })
          .from(settings)
          .where(eq(settings.key, revokedSessionSettingKey(fingerprint)))
          .limit(1),
      ]);
      const value = rows[0]?.sessionsRevokedAt;
      return {
        globalRevokedAt: value ? new Date(value) : null,
        hasRevokedRow: revokedRows.length > 0,
        revokedValue: revokedRows[0]?.value,
      };
    },
    async put(key, value) {
      await db
        .insert(settings)
        .values({ key, value, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value, updatedAt: new Date() },
        });
    },
    async deleteExpired(now) {
      await db
        .delete(settings)
        .where(and(
          like(settings.key, `${REVOKED_SESSION_KEY_PREFIX}%`),
          sql`(value->>'expiresAt')::bigint < ${now}`,
        ));
    },
  };
}

/** Vérifie la révocation globale + individuelle sur la base réelle. */
export async function isAdminSessionRevoked(token: string): Promise<boolean> {
  await ensureSchema();
  return isAdminSessionRevokedWithStore(token, createDbAdminSessionRevocationStore());
}

/**
 * Révoque la session présentée sur la base réelle, avec le résultat
 * détaillé : distinguant « session vivante révoquée », « jeton déjà mort »
 * (rien à faire, sans risque) et « session vivante non révoquée faute de
 * persistance » (à signaler à l'utilisateur, jamais à masquer). Toute
 * erreur technique (schéma ou écriture) vaut `persistence-failed` et reste
 * journalisée sans donnée sensible.
 */
export async function revokeAdminSessionResult(
  token: string,
): Promise<AdminSessionRevocationOutcome> {
  try {
    await ensureSchema();
    return await revokeAdminSessionWithStoreResult(token, createDbAdminSessionRevocationStore());
  } catch (error) {
    console.warn(
      "[admin-security] révocation de session impossible :",
      error instanceof Error ? error.message : error,
    );
    return "persistence-failed";
  }
}

/**
 * Révoque la session présentée sur la base réelle. Retourne `true` si la
 * révocation a été persistée, `false` sinon (jeton invalide/expiré ou base
 * injoignable) — jamais un faux succès. Délègue à
 * `revokeAdminSessionResult` pour ne conserver qu'une seule logique.
 */
export async function revokeAdminSession(token: string): Promise<boolean> {
  return (await revokeAdminSessionResult(token)) === "revoked";
}

/** Révoque les sessions émises avant l'instant courant. */
export async function revokeAllAdminSessions(headers: Headers): Promise<void> {
  await ensureSchema();
  const now = new Date();
  await db
    .insert(adminSecurityState)
    .values({ id: 1, sessionsRevokedAt: now })
    .onConflictDoUpdate({
      target: adminSecurityState.id,
      set: { sessionsRevokedAt: now },
    });
  await recordAdminSecurityEvent("sessions_revoked", headers, "Révocation globale déclenchée depuis la page de connexion");
  const { adminChatId } = telegramConfig();
  if (adminChatId) {
    await sendTelegramMessage(adminChatId, "🚨 Sécurité admin : toutes les sessions administrateur ont été révoquées depuis la page de connexion.");
  }
}


const ACCESS_EVENT_COLUMNS = {
  id: adminSecurityEvents.id,
  createdAt: adminSecurityEvents.createdAt,
  eventType: adminSecurityEvents.eventType,
  ip: adminSecurityEvents.ip,
  fingerprint: adminSecurityEvents.fingerprint,
  details: adminSecurityEvents.details,
};

/**
 * Dernières lignes du journal, pour /admin/acces.
 *
 * Lecture seule : aucune écriture, aucune nouvelle donnée collectée. Les
 * colonnes exposées sont celles déjà journalisées (jamais de mot de passe, de
 * cookie ni de jeton).
 */
export async function listRecentAdminAccessEvents(
  limit = ACCESS_EVENT_LIMIT,
): Promise<AccessEventRow[]> {
  await ensureSchema();
  const rows = await db
    .select(ACCESS_EVENT_COLUMNS)
    .from(adminSecurityEvents)
    .orderBy(desc(adminSecurityEvents.createdAt))
    .limit(Math.max(1, Math.min(limit, ACCESS_COUNTER_LIMIT)));
  return rows.map((row) => ({ ...row, createdAt: new Date(row.createdAt) }));
}

/** Lignes de la fenêtre de comptage (7 jours par défaut), bornées. */
export async function listAdminAccessEventsSince(days: number): Promise<AccessEventRow[]> {
  await ensureSchema();
  const since = new Date(Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000);
  const rows = await db
    .select(ACCESS_EVENT_COLUMNS)
    .from(adminSecurityEvents)
    .where(gte(adminSecurityEvents.createdAt, since))
    .orderBy(desc(adminSecurityEvents.createdAt))
    .limit(ACCESS_COUNTER_LIMIT);
  return rows.map((row) => ({ ...row, createdAt: new Date(row.createdAt) }));
}

/** Date de la dernière révocation globale, ou `null` si elle n'a jamais eu lieu. */
export async function adminSessionsRevokedAt(): Promise<Date | null> {
  await ensureSchema();
  const rows = await db
    .select({ sessionsRevokedAt: adminSecurityState.sessionsRevokedAt })
    .from(adminSecurityState)
    .where(eq(adminSecurityState.id, 1))
    .limit(1);
  const value = rows[0]?.sessionsRevokedAt;
  return value ? new Date(value) : null;
}

/** Alerte immédiate après chaque achat fournisseur qui débite le solde marchand. */
export async function alertAdminSupplierSpend(input: {
  orderRef: string;
  amountUsd?: number;
  supplierTransactionId: string;
}): Promise<void> {
  try {
    await ensureSchema();
    await db.insert(adminSecurityEvents).values({
      eventType: "supplier_balance_spent",
      details: `Commande ${input.orderRef.slice(0, 80)} · montant fournisseur ${Number.isFinite(input.amountUsd) ? input.amountUsd!.toFixed(2) + " USD" : "non communiqué par l'API"} · transaction ${input.supplierTransactionId.slice(0, 80)}`,
    });
    const { adminChatId } = telegramConfig();
    if (adminChatId) {
      await sendTelegramMessage(
        adminChatId,
        `💸 Achat fournisseur FazerCards effectué\nCommande : ${input.orderRef}\nMontant : ${Number.isFinite(input.amountUsd) ? input.amountUsd!.toFixed(2) + " USD" : "non communiqué par l'API"}\nTransaction fournisseur : ${input.supplierTransactionId}`,
      );
    }
  } catch (error) {
    console.warn("[admin-security] alerte dépense fournisseur impossible :", error instanceof Error ? error.message : error);
  }
}


/** Alerte quand l'identité d'un payeur atteint le blocage anti-abus. */
export async function alertAdminPaymentAbuse(input: {
  ip: string | null;
  email: string | null;
}): Promise<void> {
  try {
    await ensureSchema();
    await db.insert(adminSecurityEvents).values({
      eventType: "payment_abuse_blocked",
      ip: input.ip,
      details: `Blocage anti-abus activé · e-mail ${(input.email ?? "inconnu").slice(0, 100)}`,
    });
    const message = `Identité bloquée après plusieurs preuves de paiement refusées. IP : ${input.ip ?? "indisponible"} ; e-mail : ${input.email ?? "inconnu"}.`;
    const { adminChatId } = telegramConfig();
    if (adminChatId) {
      await sendTelegramMessage(
        adminChatId,
        `🚫 Anti-abus paiement : ${message}`,
      );
    }
    const { config } = await getSiteData();
    if (config.email) {
      const recipient = mailLeadRecipient(config.email);
      const mailResult = await sendEmail({
        to: recipient,
        subject: "Alerte sécurité : identité bloquée après refus de paiements",
        text: message,
        html: `<p>${message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`,
      });
      // D4 : le mailer ne lance jamais — l'échec doit être journalisé
      // avec son verdict réel, pas avalé.
      if (!mailResult.ok) {
        console.warn(
          "[admin-security] alerte e-mail non envoyée :",
          adminNoticeFailureDetail(mailResult),
        );
      }
    }
  } catch (error) {
    console.warn("[admin-security] alerte blocage paiement impossible :", error instanceof Error ? error.message : error);
  }
}
