import type { Metadata } from "next";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  ExternalLink,
  Fingerprint,
  KeyRound,
  LogIn,
  Radar,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  ACCESS_EVENT_LIMIT,
  ACCESS_WINDOW_DAYS,
  ADMIN_SESSION_TTL_DAYS,
  accessCounters,
  accessEventMeta,
  fingerprintBadge,
  sessionRevocationState,
  utcStamp,
  type AccessTone,
} from "@/lib/admin-access";
import { requireAdmin } from "@/lib/auth";
import {
  adminSessionsRevokedAt,
  listAdminAccessEventsSince,
  listRecentAdminAccessEvents,
} from "@/lib/admin-security";

export const metadata: Metadata = {
  title: "Accès & trafic — Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Miroir de `AnalyticsEvent` (`src/lib/analytics.ts`) : les seuls événements
 * de parcours réellement envoyés. Un test vérifie la parité entre les deux
 * listes, pour que cette page ne décrive jamais une mesure qui n'existe pas.
 */
const MEASURED_FUNNEL_EVENTS = [
  { name: "gateway_click", label: "Clic sur un univers" },
  { name: "service_view", label: "Vue d'un service" },
  { name: "whatsapp_click", label: "Clic WhatsApp" },
  { name: "lead_submit", label: "Envoi d'une demande" },
  { name: "checkout_start", label: "Début de commande" },
  { name: "audit_request", label: "Demande d'audit" },
  { name: "telegram_click", label: "Passage sur Telegram" },
];

const TONE_CLASS: Record<AccessTone, string> = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-900",
  warn: "border-amber-200 bg-amber-50 text-amber-900",
  alert: "border-red-200 bg-red-50 text-red-900",
  neutral: "border-stone-200 bg-stone-100 text-stone-700",
};

/**
 * Lecture seule : journal des connexions administrateur et état de la mesure
 * d'audience. Rien n'est modifié ici — la révocation des sessions reste sur la
 * page de connexion.
 */
export default async function AdminAccessPage() {
  // Le layout protège déjà le panneau, mais ses enfants sont sérialisés avant
  // que son `redirect()` ne se propage : sans ce garde, le journal partirait
  // dans la charge RSC d'un visiteur non authentifié. On vérifie donc ICI
  // aussi, avant la première requête.
  await requireAdmin();

  const now = new Date();
  let events: Awaited<ReturnType<typeof listRecentAdminAccessEvents>> = [];
  let windowEvents: Awaited<ReturnType<typeof listAdminAccessEventsSince>> = [];
  let revokedAt: Date | null = null;
  let dbError: string | null = null;

  try {
    [events, windowEvents, revokedAt] = await Promise.all([
      listRecentAdminAccessEvents(ACCESS_EVENT_LIMIT),
      listAdminAccessEventsSince(ACCESS_WINDOW_DAYS),
      adminSessionsRevokedAt(),
    ]);
  } catch (cause) {
    dbError = cause instanceof Error ? cause.message : String(cause);
  }

  const counters = accessCounters(windowEvents, now);
  const revocation = sessionRevocationState(revokedAt);

  const cards = [
    {
      label: `Connexions réussies · ${ACCESS_WINDOW_DAYS} j`,
      value: dbError ? "—" : String(counters.successes),
      hint: counters.lastSuccessAt
        ? `Dernière : ${utcStamp(counters.lastSuccessAt)}`
        : "Aucune sur la période",
      icon: LogIn,
    },
    {
      label: `Mots de passe refusés · ${ACCESS_WINDOW_DAYS} j`,
      value: dbError ? "—" : String(counters.failures),
      hint: counters.blocked
        ? `dont ${counters.blocked} blocages anti-force-brute`
        : "Aucun blocage anti-force-brute",
      icon: ShieldAlert,
    },
    {
      label: "Identités distinctes · 7 j",
      value: dbError ? "—" : String(counters.identities),
      hint: "Couples IP + empreinte de navigateur",
      icon: Fingerprint,
    },
    {
      label: "Révocation globale",
      value: dbError ? "—" : revocation.revoked ? "Active" : "Aucune",
      hint: dbError ? "État illisible" : revocation.label,
      icon: KeyRound,
    },
  ];

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-[20px] font-black text-stone-900">Accès &amp; trafic</h1>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-6 text-stone-600">
            Qui s&apos;est connecté au back-office, et ce que le site mesure de son
            audience. Page en lecture seule : rien n&apos;est modifié ici, et aucun
            chiffre n&apos;est estimé.
          </p>
        </div>
        <Link
          href="/admin/controle"
          className="inline-flex items-center gap-2 self-start rounded-xl border border-stone-300 bg-white px-3 py-2 text-[12px] font-bold text-stone-800 hover:border-stone-400"
        >
          <Activity className="h-3.5 w-3.5" />
          Contrôle &amp; supervision
        </Link>
      </header>

      <section className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
        <p className="text-[12px] leading-5 text-amber-950">
          <strong>Pas de « session en direct » :</strong> la session administrateur est un
          cookie signé, sans état en base — le serveur vérifie une signature, il ne tient
          aucun registre des appareils connectés. Chaque cookie reste valable{" "}
          {ADMIN_SESSION_TTL_DAYS} jours ; se déconnecter efface le cookie chez le
          navigateur, sans écrire de ligne. Cette page montre donc des{" "}
          <strong>connexions horodatées</strong> (heure UTC), jamais une présence en temps réel.
          Le site public n&apos;expose pas de compte client : il n&apos;y a pas de session
          visiteur à lister.
        </p>
      </section>

      {dbError ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-semibold text-red-800">
          Journal indisponible : {dbError}
        </p>
      ) : (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map((card) => (
            <div key={card.label} className="rounded-2xl border border-stone-200 bg-white p-4">
              <div className="flex items-center gap-2 text-stone-500">
                <card.icon className="h-3.5 w-3.5" />
                <span className="text-[11px] font-bold uppercase tracking-wide">{card.label}</span>
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums text-stone-900">{card.value}</p>
              <p className="mt-1 text-[11.5px] leading-5 text-stone-500">{card.hint}</p>
            </div>
          ))}
        </section>
      )}

      <section className="rounded-2xl border border-stone-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
          <div>
            <h2 className="text-[14px] font-black text-stone-900">Journal des accès</h2>
            <p className="mt-0.5 text-[11.5px] text-stone-500">
              {ACCESS_EVENT_LIMIT} derniers événements de sécurité, du plus récent au plus ancien.
            </p>
          </div>
          <Link
            href="/admin/login"
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-1.5 text-[11.5px] font-bold text-stone-800 hover:border-stone-400"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Révoquer toutes les sessions
          </Link>
        </div>

        {dbError ? null : events.length === 0 ? (
          <p className="px-4 py-6 text-[12.5px] text-stone-600">
            Aucun événement enregistré pour l&apos;instant. La première connexion
            apparaîtra ici.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[12px]">
              <thead className="bg-stone-50 text-[11px] uppercase tracking-wide text-stone-500">
                <tr>
                  <th className="px-4 py-2 font-bold">Date (UTC)</th>
                  <th className="px-4 py-2 font-bold">Événement</th>
                  <th className="px-4 py-2 font-bold">IP</th>
                  <th className="px-4 py-2 font-bold">Empreinte</th>
                  <th className="px-4 py-2 font-bold">Détail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {events.map((event) => {
                  const meta = accessEventMeta(event.eventType);
                  return (
                    <tr key={event.id} className="align-top">
                      <td className="whitespace-nowrap px-4 py-2.5 text-stone-600">
                        {utcStamp(event.createdAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold ${TONE_CLASS[meta.tone]}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-stone-700">
                        {event.ip ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-stone-700">
                        {fingerprintBadge(event.fingerprint)}
                      </td>
                      <td className="px-4 py-2.5 text-stone-600">{event.details ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <p className="border-t border-stone-200 px-4 py-3 text-[11.5px] leading-5 text-stone-500">
          L&apos;empreinte est un SHA-256 tronqué du navigateur (agent + langue) : elle
          permet de reconnaître deux lignes identiques, pas d&apos;identifier une personne.
          Une même IP peut couvrir plusieurs appareils, un téléphone en change d&apos;une
          session à l&apos;autre.
        </p>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
          <div>
            <h2 className="text-[14px] font-black text-stone-900">Trafic du site</h2>
            <p className="mt-0.5 text-[11.5px] text-stone-500">
              Audience mesurée côté navigateur — aucun compteur de pages vues n&apos;est
              stocké dans la base.
            </p>
          </div>
          <Radar className="h-4 w-4 text-stone-400" />
        </div>

        <div className="space-y-3 px-4 py-4">
          <p className="text-[12.5px] leading-6 text-stone-700">
            Le site n&apos;enregistre pas les visites en base. Depuis le détachement
            de la plateforme d&apos;hébergement précédente, <strong>aucun service de
            mesure externe n&apos;est branché</strong> : les événements de parcours sont
            toujours émis par le site (<code className="rounded bg-stone-100 px-1 py-0.5 text-[11.5px]">src/lib/analytics.ts</code>)
            et mis en file côté navigateur, mais rien ne les collecte ni ne les compte.
            Aucune fréquentation n&apos;est donc affichée ici : les chiffres se lisent
            dans <strong>Google Search Console</strong> (impressions et clics réels).
            Cette page ne les duplique pas et ne les estime pas.
          </p>

          <div className="flex flex-wrap gap-2">
            <a
              href="https://search.google.com/search-console"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-1.5 text-[11.5px] font-bold text-stone-800 hover:border-stone-400"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Search Console — fréquentation
            </a>
            <Link
              href="/admin/search-console"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-1.5 text-[11.5px] font-bold text-stone-800 hover:border-stone-400"
            >
              Search Console &amp; SEO
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-stone-500">
              Événements émis par le site (file locale, aucun destinataire)
            </p>
            <ul className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {MEASURED_FUNNEL_EVENTS.map((event) => (
                <li key={event.name} className="flex items-baseline gap-2 text-[12px] text-stone-700">
                  <span className="font-mono text-[11px] text-stone-500">{event.name}</span>
                  <span className="text-stone-600">{event.label}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11.5px] leading-5 text-stone-500">
              Propriétés limitées à <code>path</code>, <code>id</code>, <code>source</code> et{" "}
              <code>kind</code> : jamais d&apos;e-mail, de téléphone, de nom ni de numéro de
              commande.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
