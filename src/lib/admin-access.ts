// Journal d'accès administrateur — logique PURE.
//
// Aucun import Next ni base de données : ce module est exécutable par
// `node --test`, comme `session-token.ts`. Il met en forme ce que la table
// `admin_security_events` contient réellement.
//
// Rappel du modèle, volontairement rappelé ici pour éviter de promettre une
// fonctionnalité inexistante : la session admin est un cookie SIGNÉ SANS
// ÉTAT (`v1.<expiration>.<HMAC>`). Rien en base ne dit « X est connecté
// maintenant ». On peut donc lister des CONNEXIONS horodatées, jamais une
// présence en direct ; et la déconnexion efface le cookie sans écrire de
// ligne, d'où l'absence d'événement `logout` dans le journal.

/** Durée de vie du cookie de session (`SESSION_MS` dans `session-token.ts`). */
export const ADMIN_SESSION_TTL_DAYS = 7;

/** Fenêtre des compteurs affichés dans /admin/acces. */
export const ACCESS_WINDOW_DAYS = 7;

/** Nombre de lignes du journal envoyées au navigateur. */
export const ACCESS_EVENT_LIMIT = 50;

/** Nombre maximal de lignes agrégées pour les compteurs (borne la requête). */
export const ACCESS_COUNTER_LIMIT = 500;

export type AccessTone = "ok" | "warn" | "alert" | "neutral";

export interface AccessEventRow {
  id: number;
  createdAt: Date;
  eventType: string;
  ip: string | null;
  fingerprint: string | null;
  details: string | null;
}

export interface AccessEventMeta {
  label: string;
  tone: AccessTone;
}

const EVENT_META: Record<string, AccessEventMeta> = {
  login_success: { label: "Connexion réussie", tone: "ok" },
  login_failed: { label: "Mot de passe refusé", tone: "alert" },
  login_rate_limited: { label: "Tentatives bloquées", tone: "warn" },
  sessions_revoked: { label: "Sessions révoquées", tone: "warn" },
  revoke_failed: { label: "Révocation refusée", tone: "alert" },
  revoke_rate_limited: { label: "Révocation bloquée", tone: "warn" },
  // La même table sert aussi aux alertes d'exploitation : elles restent
  // visibles ici, mais ne comptent pas comme des connexions.
  supplier_balance_spent: { label: "Achat fournisseur (solde)", tone: "neutral" },
  payment_abuse_blocked: { label: "Blocage anti-abus", tone: "alert" },
};

/**
 * Libellé lisible d'un type d'événement. Un type inconnu (ajouté plus tard
 * côté serveur) ne casse pas la page : il reste affiché, sans couleur forte.
 */
export function accessEventMeta(eventType: string): AccessEventMeta {
  return EVENT_META[eventType] ?? { label: "Événement de sécurité", tone: "neutral" };
}

/**
 * Empreinte tronquée à 10 caractères : assez pour reconnaître deux lignes
 * identiques, pas assez pour en faire un identifiant de personne. Le calcul
 * complet (SHA-256 du user-agent + langue) reste côté serveur.
 */
export function fingerprintBadge(fingerprint: string | null): string {
  if (!fingerprint) return "non calculée";
  return fingerprint.slice(0, 10);
}

export interface AccessCounters {
  successes: number;
  failures: number;
  blocked: number;
  identities: number;
  lastSuccessAt: Date | null;
}

/** Compteurs sur une fenêtre glissante, à partir des lignes déjà chargées. */
export function accessCounters(
  events: readonly AccessEventRow[],
  now: Date,
  days = ACCESS_WINDOW_DAYS,
): AccessCounters {
  const since = now.getTime() - days * 24 * 60 * 60 * 1000;
  let successes = 0;
  let failures = 0;
  let blocked = 0;
  let lastSuccessAt: Date | null = null;
  const identities = new Set<string>();

  for (const event of events) {
    const at = event.createdAt instanceof Date ? event.createdAt : new Date(event.createdAt);
    if (!Number.isFinite(at.getTime()) || at.getTime() < since) continue;

    if (event.eventType === "login_success") {
      successes += 1;
      if (!lastSuccessAt || at.getTime() > lastSuccessAt.getTime()) lastSuccessAt = at;
    } else if (event.eventType === "login_failed") {
      failures += 1;
    } else if (event.eventType === "login_rate_limited") {
      blocked += 1;
    }

    // Une « identité » reste un couple IP + empreinte : deux navigateurs
    // derrière la même IP comptent pour deux.
    if (event.ip || event.fingerprint) {
      identities.add(`${event.ip ?? "-"}|${event.fingerprint ?? "-"}`);
    }
  }

  return { successes, failures, blocked, identities: identities.size, lastSuccessAt };
}

export interface SessionRevocationState {
  revoked: boolean;
  label: string;
}

/**
 * Horodatage UTC explicite : un journal de sécurité ne doit pas dépendre du
 * fuseau du serveur ni de celui du navigateur.
 */
export function utcStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()} à ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

/** État de la révocation globale (`admin_security_state.sessions_revoked_at`). */
export function sessionRevocationState(revokedAt: Date | null): SessionRevocationState {
  if (!revokedAt) return { revoked: false, label: "Aucune révocation globale" };
  const at = revokedAt instanceof Date ? revokedAt : new Date(revokedAt);
  if (!Number.isFinite(at.getTime())) return { revoked: false, label: "Aucune révocation globale" };
  return { revoked: true, label: `Révocation globale le ${utcStamp(at)}` };
}
