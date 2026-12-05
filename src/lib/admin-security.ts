// Sécurité DURABLE de l'espace /admin (serveur uniquement).
//
// Problème corrigé : la limitation de connexion (`src/app/admin/actions.ts`)
// vivait uniquement EN MÉMOIRE (`src/lib/rate-limit.ts`). Sur Vercel, chaque
// instance serverless garde son propre compteur : une attaque par force
// brute répartie sur les instances (ou simplement après un redéploiement)
// repartait de zéro à chaque requête.
//
// Désormais :
//  - chaque tentative de connexion (échec / succès / refus) est journalisée
//    dans `admin_security_events` (PostgreSQL) avec IP + empreinte d'agent ;
//  - le compteur d'échecs est lu EN BASE : la limite traverse les instances
//    et les redéploiements ;
//  - toutes les sessions peuvent être révoquées en un clic : le jeton
//    `v1.<exp>.<sig>` est conservé (SESSION_SECRET intact, il sert aussi au
//    chiffrement des codes cadeaux) mais `issuedAt = exp - SESSION_MS` est
//    comparé à `settings['admin:sessions_revoked_before_ms']`.
//
// Toutes les écritures sont « best-effort » : une panne du journal ne doit
// jamais empêcher une connexion légitime ni exposer un message d'erreur.

import { createHash } from "node:crypto";
import { and, eq, gte, sql } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { adminSecurityEvents, settings } from "@/db/schema";
import { upsertSetting } from "@/lib/store";

/** Clé de réglage : instant (ms) avant lequel toutes les sessions admin sont révoquées. */
export const ADMIN_SESSIONS_REVOKED_KEY = "admin:sessions_revoked_before_ms";

/** Fenêtre de comptage des échecs de connexion (15 min, alignée sur LOGIN_LIMIT). */
export const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;

/** Échecs consécutifs tolérés par fenêtre (aligné sur LOGIN_LIMIT.max). */
export const ADMIN_LOGIN_MAX_FAILURES = 10;

export type AdminSecurityEventKind =
  | "admin_login_failed"
  | "admin_login_success"
  | "admin_login_rate_limited"
  | "admin_sessions_revoked";

/** Empreinte courte du User-Agent (la valeur brute n'est jamais stockée). */
export function adminUserAgentHash(userAgent: string | null | undefined): string | null {
  const value = String(userAgent ?? "").trim();
  if (!value) return null;
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

/**
 * Journalise un événement de sécurité admin (best-effort : ne jette jamais).
 * `detail` reste lisible et sans secret — jamais le mot de passe tenté.
 */
export async function recordAdminSecurityEvent(event: {
  kind: AdminSecurityEventKind;
  ip?: string | null;
  userAgent?: string | null;
  detail?: string | null;
}): Promise<void> {
  try {
    await ensureSchema();
    await db.insert(adminSecurityEvents).values({
      kind: event.kind,
      ip: event.ip ?? null,
      userAgentHash: adminUserAgentHash(event.userAgent),
      detail: event.detail ? event.detail.slice(0, 300) : null,
    });
  } catch (error) {
    console.warn(
      "[admin-security] journalisation impossible :",
      error instanceof Error ? error.message : error,
    );
  }
}

/** Nombre d'échecs de connexion enregistrés pour cette IP dans la fenêtre. */
export async function countRecentAdminLoginFailures(
  ip: string | null | undefined,
  windowMs: number = ADMIN_LOGIN_WINDOW_MS,
): Promise<number> {
  if (!ip) return 0;
  await ensureSchema();
  const cutoff = new Date(Date.now() - Math.max(1, windowMs));
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(adminSecurityEvents)
    .where(
      and(
        eq(adminSecurityEvents.kind, "admin_login_failed"),
        eq(adminSecurityEvents.ip, ip),
        gte(adminSecurityEvents.createdAt, cutoff),
      ),
    );
  return Number(row?.total ?? 0);
}

/**
 * Gate de connexion PERSISTANT : refuse la tentative quand cette IP a déjà
 * atteint `ADMIN_LOGIN_MAX_FAILURES` échecs dans la fenêtre, même si le
 * compteur en mémoire de l'instance a été réinitialisé (redéploiement,
 * autre instance serverless). Erreur base → fail-open (comme le reste).
 */
export async function adminLoginDbGate(ip: string | null | undefined): Promise<{
  allow: boolean;
  failures: number;
}> {
  try {
    const failures = await countRecentAdminLoginFailures(ip);
    return { allow: failures < ADMIN_LOGIN_MAX_FAILURES, failures };
  } catch (error) {
    console.warn(
      "[admin-security] gate de connexion indisponible (fail-open) :",
      error instanceof Error ? error.message : error,
    );
    return { allow: true, failures: 0 };
  }
}

/** Instant de révocation des sessions admin (null = aucune révocation active). */
export async function readAdminSessionsRevokedBefore(): Promise<number | null> {
  try {
    const rows = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, ADMIN_SESSIONS_REVOKED_KEY))
      .limit(1);
    const value = rows[0]?.value;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Révoque TOUTES les sessions admin existantes : le réglage mémorise
 * l'instant courant ; tout jeton émis avant (issuedAt = exp - SESSION_MS)
 * devient invalide côté `isAdminAuthenticated`. Le secret SESSION_SECRET
 * n'est PAS tourné : il sert aussi au chiffrement des codes cadeaux et sa
 * rotation invaliderait des données stockées.
 */
export async function revokeAllAdminSessions(): Promise<void> {
  await upsertSetting(ADMIN_SESSIONS_REVOKED_KEY, Date.now());
  await recordAdminSecurityEvent({
    kind: "admin_sessions_revoked",
    detail: "Toutes les sessions admin ont été révoquées manuellement.",
  });
}
