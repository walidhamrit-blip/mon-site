import { createHash } from "node:crypto";
import { and, eq, gte, inArray, or, sql } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { adminSecurityEvents, adminSecurityState } from "@/db/schema";
import { clientIpKeyFromHeaders } from "@/lib/rate-limit";
import { sendTelegramMessage, telegramConfig } from "@/lib/telegram";
import { getSiteData } from "@/lib/store";
import { mailLeadRecipient, sendEmail } from "@/lib/mailer";
import { sessionTokenIssuedAt } from "@/lib/session-token";

function requestFingerprint(headers: Headers): string | null {
  const ua = headers.get("user-agent") ?? "";
  if (!ua) return null;
  return createHash("sha256")
    .update(`${ua}\n${headers.get("accept-language") ?? ""}`)
    .digest("hex")
    .slice(0, 32);
}

/** Journalise sans stocker mot de passe, cookie, jeton ou données sensibles. */
/** Limiteur persistant multi-instance pour la connexion administrateur. */
export async function isAdminLoginBlocked(headers: Headers): Promise<boolean> {
  try {
    await ensureSchema();
    const ip = clientIpKeyFromHeaders(headers);
    const fingerprint = requestFingerprint(headers);
    if (!ip && !fingerprint) return false;
    const identity = [];
    if (ip) identity.push(eq(adminSecurityEvents.ip, ip));
    if (fingerprint) identity.push(eq(adminSecurityEvents.fingerprint, fingerprint));
    const [recent] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(adminSecurityEvents)
      .where(and(
        inArray(adminSecurityEvents.eventType, ["login_failed", "login_rate_limited"]),
        gte(adminSecurityEvents.createdAt, new Date(Date.now() - 15 * 60 * 1000)),
        or(...identity),
      ));
    return Number(recent?.count ?? 0) >= 5;
  } catch (error) {
    console.warn("[admin-security] limite persistante indisponible :", error instanceof Error ? error.message : error);
    return false;
  }
}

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

/** Vérifie la révocation globale sans modifier le format des sessions existantes. */
export async function isAdminSessionRevoked(token: string): Promise<boolean> {
  const issuedAt = sessionTokenIssuedAt(token);
  if (issuedAt === null) return true;
  await ensureSchema();
  const rows = await db
    .select({ sessionsRevokedAt: adminSecurityState.sessionsRevokedAt })
    .from(adminSecurityState)
    .where(eq(adminSecurityState.id, 1))
    .limit(1);
  const revokedAt = rows[0]?.sessionsRevokedAt;
  return Boolean(revokedAt && issuedAt <= revokedAt.getTime());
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
