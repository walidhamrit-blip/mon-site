import { createHash } from "node:crypto";
import { and, desc, eq, gte, like, or, sql } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { adminSecurityEvents, adminSecurityState, settings } from "@/db/schema";
import { clientIpKeyFromHeaders } from "@/lib/rate-limit";
import { sendTelegramMessage, telegramConfig } from "@/lib/telegram";
import { getSiteData } from "@/lib/store";
import { mailLeadRecipient, sendEmail } from "@/lib/mailer";
import {
  sessionTokenExpiresAt,
  sessionTokenFingerprint,
  sessionTokenIssuedAt,
  verifySessionToken,
} from "@/lib/session-token";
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
 * Révocation individuelle à la déconnexion (NEW-01).
 *
 * Le jeton v1 reste inchangé (aucune migration de format, les sessions en
 * cours survivent au déploiement). À la déconnexion, on stocke dans la
 * table `settings` EXISTANTE une ligne par jeton révoqué :
 * clé = préfixe fixe + SHA-256 du jeton, valeur = `{ v: 1, expiresAt }`
 * (l'expiration portée par le jeton). Ni le jeton ni son contenu ne sont
 * stockés. La lecture est une recherche par clé primaire — une seule
 * requête indexée, en parallèle de la requête de révocation globale déjà
 * effectuée à chaque contrôle de session.
 */
const REVOKED_SESSION_KEY_PREFIX = "admin:session-revoked:";

function revokedSessionSettingKey(fingerprint: string): string {
  return `${REVOKED_SESSION_KEY_PREFIX}${fingerprint}`;
}

function revokedSessionExpiry(value: unknown): number | null {
  if (!value || typeof value !== "object") return null;
  const expiresAt = (value as { expiresAt?: unknown }).expiresAt;
  return typeof expiresAt === "number" && Number.isFinite(expiresAt) ? expiresAt : null;
}

/**
 * Vrai si le jeton est révoqué globalement (émis avant le dernier
 * `revokeAllAdminSessions`) ou individuellement (déconnexion de CETTE
 * session). Une ligne de révocation individuelle illisible vaut révocation
 * (échec fermé), jamais une réouverture silencieuse.
 */
export async function isAdminSessionRevoked(token: string): Promise<boolean> {
  const issuedAt = sessionTokenIssuedAt(token);
  if (issuedAt === null) return true;
  await ensureSchema();
  const fingerprint = await sessionTokenFingerprint(token);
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
  const revokedAt = rows[0]?.sessionsRevokedAt;
  if (revokedAt && issuedAt <= revokedAt.getTime()) return true;
  const revoked = revokedRows[0];
  if (!revoked) return false;
  const expiresAt = revokedSessionExpiry(revoked.value);
  return expiresAt === null || expiresAt > Date.now();
}

/**
 * Révoque la session présentée (déconnexion). Idempotent : rappelé avec le
 * même jeton, il réécrit la même ligne. Ne fait rien pour un jeton invalide
 * ou expiré (rien à révoquer, et aucun remplissage par des chaînes forgées).
 * Retourne `true` si la révocation a été persistée.
 */
export async function revokeAdminSession(token: string): Promise<boolean> {
  try {
    if (!(await verifySessionToken(token))) return false;
    const expiresAt = sessionTokenExpiresAt(token);
    if (expiresAt === null || expiresAt <= Date.now()) return false;
    const fingerprint = await sessionTokenFingerprint(token);
    const key = revokedSessionSettingKey(fingerprint);
    await ensureSchema();
    await db
      .insert(settings)
      .values({ key, value: { v: 1, expiresAt }, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: { v: 1, expiresAt }, updatedAt: new Date() },
      });
    // Nettoyage opportuniste des révocations échues : au plus une ligne par
    // déconnexion admin, jamais sur le chemin de lecture. Un échec ici ne
    // doit pas annuler la révocation déjà persistée ci-dessus.
    try {
      await db
        .delete(settings)
        .where(and(
          like(settings.key, `${REVOKED_SESSION_KEY_PREFIX}%`),
          sql`(value->>'expiresAt')::bigint < ${Date.now()}`,
        ));
    } catch (error) {
      console.warn(
        "[admin-security] nettoyage des sessions révoquées impossible :",
        error instanceof Error ? error.message : error,
      );
    }
    return true;
  } catch (error) {
    console.warn(
      "[admin-security] révocation de session impossible :",
      error instanceof Error ? error.message : error,
    );
    return false;
  }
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
      await sendEmail({
        to: recipient,
        subject: "Alerte sécurité : identité bloquée après refus de paiements",
        text: message,
        html: `<p>${message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`,
      });
    }
  } catch (error) {
    console.warn("[admin-security] alerte blocage paiement impossible :", error instanceof Error ? error.message : error);
  }
}
