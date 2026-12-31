// Révocation individuelle des sessions administrateur — logique PURE.
//
// Le jeton v1 (`v1.<exp>.<HMAC>`, voir `session-token.ts`) reste inchangé :
// aucune migration de format, les sessions en cours survivent au
// déploiement. À la déconnexion, on persiste l'EMPREINTE SHA-256 du jeton
// (jamais le jeton lui-même) avec son expiration comme borne de nettoyage.
//
// La persistance passe par un adaptateur (`AdminSessionRevocationStore`) :
// en production, `admin-security.ts` l'implémente sur les tables Drizzle
// existantes ; les tests locaux utilisent un adaptateur mémoire qui rejoue
// exactement les mêmes opérations, sans Neon ni réseau.

import {
  sessionTokenExpiresAt,
  sessionTokenFingerprint,
  sessionTokenIssuedAt,
  verifySessionToken,
} from "./session-token.ts";

export const REVOKED_SESSION_KEY_PREFIX = "admin:session-revoked:";

export function revokedSessionSettingKey(fingerprint: string): string {
  return `${REVOKED_SESSION_KEY_PREFIX}${fingerprint}`;
}

/** Expiration portée par une ligne de révocation (`null` si illisible). */
export function revokedSessionExpiry(value: unknown): number | null {
  if (!value || typeof value !== "object") return null;
  const expiresAt = (value as { expiresAt?: unknown }).expiresAt;
  return typeof expiresAt === "number" && Number.isFinite(expiresAt) ? expiresAt : null;
}

/**
 * Adaptateur de persistance des révocations de sessions.
 *
 * `load` doit distinguer « aucune ligne » (`hasRevokedRow: false`) d'une
 * ligne illisible (`hasRevokedRow: true` + valeur inexploitable) : la
 * seconde vaut révocation (échec fermé), jamais une réouverture.
 */
export interface AdminSessionRevocationStore {
  load(fingerprint: string): Promise<{
    globalRevokedAt: Date | null;
    hasRevokedRow: boolean;
    revokedValue: unknown;
  }>;
  put(key: string, value: { v: 1; expiresAt: number }): Promise<void>;
  deleteExpired(now: number): Promise<void>;
}

/**
 * Cœur de la vérification, indépendant du support de persistance.
 * Vrai si le jeton est révoqué globalement (émis avant le dernier
 * `revokeAllAdminSessions`) ou individuellement (déconnexion de CETTE
 * session). Une panne de lecture du store propage l'erreur :
 * `isAdminAuthenticated()` échoue alors fermé.
 */
export async function isAdminSessionRevokedWithStore(
  token: string,
  store: AdminSessionRevocationStore,
  now: number = Date.now(),
): Promise<boolean> {
  const issuedAt = sessionTokenIssuedAt(token);
  if (issuedAt === null) return true;
  const fingerprint = await sessionTokenFingerprint(token);
  const state = await store.load(fingerprint);
  if (state.globalRevokedAt && issuedAt <= state.globalRevokedAt.getTime()) return true;
  if (!state.hasRevokedRow) return false;
  const expiresAt = revokedSessionExpiry(state.revokedValue);
  return expiresAt === null || expiresAt > now;
}

/**
 * Résultat détaillé d'une tentative de révocation individuelle.
 *
 * - `revoked` : le jeton était une session vivante et sa révocation a été
 *   persistée ;
 * - `not-a-live-session` : jeton invalide ou déjà expiré — rien à révoquer
 *   côté serveur, et il ne peut de toute façon plus authentifier personne ;
 * - `persistence-failed` : le jeton était une session vivante, mais
 *   l'écriture de révocation n'a pas eu lieu. Une copie de ce jeton peut
 *   donc rester utilisable dès que la base répond de nouveau : l'appelant
 *   ne doit jamais présenter ce cas comme une révocation réussie.
 */
export type AdminSessionRevocationOutcome =
  | "revoked"
  | "not-a-live-session"
  | "persistence-failed";

/**
 * Cœur de la révocation individuelle, indépendant du support de
 * persistance. Idempotent : rappelé avec le même jeton, il réécrit la même
 * ligne. Ne fait rien pour un jeton invalide ou expiré (rien à révoquer, et
 * aucun remplissage par des chaînes forgées).
 *
 * Un échec d'écriture retourne `persistence-failed` (avec un avertissement
 * journal sans donnée sensible) : la déconnexion ne doit jamais être
 * présentée comme une révocation réussie alors que rien n'a été enregistré.
 */
export async function revokeAdminSessionWithStoreResult(
  token: string,
  store: AdminSessionRevocationStore,
): Promise<AdminSessionRevocationOutcome> {
  if (!(await verifySessionToken(token))) return "not-a-live-session";
  const expiresAt = sessionTokenExpiresAt(token);
  if (expiresAt === null || expiresAt <= Date.now()) return "not-a-live-session";
  const fingerprint = await sessionTokenFingerprint(token);
  const key = revokedSessionSettingKey(fingerprint);
  try {
    await store.put(key, { v: 1, expiresAt });
  } catch (error) {
    console.warn(
      "[admin-security] révocation de session non persistée :",
      error instanceof Error ? error.message : error,
    );
    return "persistence-failed";
  }
  // Nettoyage opportuniste des révocations échues : au plus une ligne par
  // déconnexion admin, jamais sur le chemin de lecture. Un échec ici ne
  // doit pas annuler la révocation déjà persistée ci-dessus.
  try {
    await store.deleteExpired(Date.now());
  } catch (error) {
    console.warn(
      "[admin-security] nettoyage des sessions révoquées impossible :",
          error instanceof Error ? error.message : error,
    );
  }
  return "revoked";
}

/**
 * Booléen historique : `true` UNIQUEMENT si la révocation a été persistée.
 * Les appelants qui doivent distinguer « déjà mort » (sans risque) de
 * « session vivante non révoquée » (à signaler) utilisent
 * `revokeAdminSessionWithStoreResult`.
 */
export async function revokeAdminSessionWithStore(
  token: string,
  store: AdminSessionRevocationStore,
): Promise<boolean> {
  return (await revokeAdminSessionWithStoreResult(token, store)) === "revoked";
}
