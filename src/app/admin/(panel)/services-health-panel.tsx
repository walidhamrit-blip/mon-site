"use client";

import { useEffect, useRef, useState } from "react";
import {
  Database,
  CreditCard,
  Wallet,
  Package,
  Mail,
  KeyRound,
  LayoutGrid,
  Gauge,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
  XCircle,
  MinusCircle,
} from "lucide-react";

interface HealthResponse {
  ok?: boolean;
  time?: string;
  siteUrl?: string;
  database?: {
    urlConfigured?: boolean;
    connected?: boolean;
    latencyMs?: number;
    hint?: string | null;
  };
  nowpayments?: {
    apiKeyConfigured?: boolean;
    apiKeyValid?: boolean | null;
    ipnSecretConfigured?: boolean;
    sandbox?: boolean;
    reachable?: boolean;
  };
  paygate?: {
    enabled?: boolean;
    walletConfigured?: boolean;
    antiBlockMode?: string;
  };
  fazercards?: {
    configured?: boolean;
    credentialsValid?: boolean | null;
    catalog?: { products?: number; stale?: boolean } | null;
  };
  mail?: {
    configured?: boolean;
    replyTo?: boolean;
    leadRecipient?: string;
  };
  codes?: {
    keySource?: string;
    rotationPending?: boolean;
    legacyFallbackActive?: boolean;
  };
  catalog?: { degraded?: boolean };
  providerCalls?: {
    throttleReady?: boolean;
    budget?: { used?: number; limit?: number };
  };
  warnings?: string[];
}

type Tone = "ok" | "warn" | "bad" | "info";

const TONE_STYLES: Record<Tone, { box: string; dot: string; label: string }> = {
  ok: {
    box: "bg-emerald-50 border-emerald-200",
    dot: "bg-emerald-500",
    label: "text-emerald-800",
  },
  warn: {
    box: "bg-amber-50 border-amber-200",
    dot: "bg-amber-500",
    label: "text-amber-800",
  },
  bad: {
    box: "bg-red-50 border-red-200",
    dot: "bg-red-500",
    label: "text-red-700",
  },
  info: {
    box: "bg-stone-100 border-stone-200",
    dot: "bg-stone-400",
    label: "text-stone-600",
  },
};

const TONE_ICON: Record<Tone, typeof CheckCircle2> = {
  ok: CheckCircle2,
  warn: AlertTriangle,
  bad: XCircle,
  info: MinusCircle,
};

function Subsystem({
  icon: Icon,
  name,
  detail,
  tone,
}: {
  icon: typeof Database;
  name: string;
  detail: string;
  tone: Tone;
}) {
  const t = TONE_STYLES[tone];
  const Icon2 = TONE_ICON[tone];
  return (
    <div className={`rounded-xl border p-3.5 ${t.box}`}>
      <div className="flex items-start justify-between gap-2">
        <span className="flex items-center gap-2 min-w-0">
          <Icon className="h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
          <span className="text-xs font-bold text-stone-700 truncate">{name}</span>
        </span>
        <span className={`inline-flex items-center gap-1 shrink-0 ${t.label}`}>
          <Icon2 className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
      <p className={`mt-1.5 text-[11px] leading-4 ${t.label}`}>{detail}</p>
    </div>
  );
}

export function ServicesHealthPanel() {
  const [data, setData] = useState<HealthResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);

  async function check() {
    setBusy(true);
    setError("");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch("/api/health", {
        cache: "no-store",
        signal: controller.signal,
      });
      const json: HealthResponse = await response.json();
      if (typeof json.database?.connected !== "boolean") {
        throw new Error("Diagnostic incomplet");
      }
      setData(json);
    } catch {
      setError(
        "Vérification indisponible ou délai dépassé. Aucun rétablissement ne peut être confirmé ; réessayez.",
      );
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void check();
  }, []);

  const db = data?.database;
  const np = data?.nowpayments;
  const pg = data?.paygate;
  const fc = data?.fazercards;
  const mail = data?.mail;
  const codes = data?.codes;
  const pc = data?.providerCalls;

  const subsystems: {
    icon: typeof Database;
    name: string;
    tone: Tone;
    detail: string;
  }[] = [];

  // ── Base de données ──
  if (db?.connected) {
    subsystems.push({
      icon: Database,
      name: "Base de données",
      tone: "ok",
      detail: `Connectée${typeof db.latencyMs === "number" ? ` · ${db.latencyMs} ms` : ""}`,
    });
  } else if (db?.urlConfigured) {
    subsystems.push({
      icon: Database,
      name: "Base de données",
      tone: "bad",
      detail: db.hint ? `Injoignable — ${db.hint}` : "Injoignable",
    });
  } else {
    subsystems.push({
      icon: Database,
      name: "Base de données",
      tone: "warn",
      detail: "URL non configurée (DATABASE_URL absente)",
    });
  }

  // ── NOWPayments ──
  if (np?.apiKeyValid === true) {
    subsystems.push({
      icon: CreditCard,
      name: "Passerelle NOWPayments",
      tone: "ok",
      detail: `Clé valide · ${np.sandbox ? "Mode test" : "Mode réel"}${np.ipnSecretConfigured ? " · IPN OK" : " · IPN absent"}`,
    });
  } else if (np?.apiKeyConfigured) {
    subsystems.push({
      icon: CreditCard,
      name: "Passerelle NOWPayments",
      tone: "bad",
      detail: "Clé refusée / invalide",
    });
  } else if (np && !np.apiKeyConfigured) {
    subsystems.push({
      icon: CreditCard,
      name: "Passerelle NOWPayments",
      tone: "warn",
      detail: "Clé API absente",
    });
  } else {
    subsystems.push({
      icon: CreditCard,
      name: "Passerelle NOWPayments",
      tone: "info",
      detail: "Non vérifié",
    });
  }

  // ── PayGate (USDC) ──
  if (pg?.enabled) {
    subsystems.push({
      icon: Wallet,
      name: "PayGate (USDC / Polygon)",
      tone: pg.walletConfigured ? "ok" : "bad",
      detail: pg.walletConfigured
        ? `Activé · ${pg.antiBlockMode === "direct" ? "mode direct" : "anti-blocage actif"}`
        : "Activé mais wallet invalide",
    });
  } else {
    subsystems.push({
      icon: Wallet,
      name: "PayGate (USDC / Polygon)",
      tone: "info",
      detail: "Désactivé",
    });
  }

  // ── Fournisseur FazerCards ──
  if (fc?.configured && fc.credentialsValid === true) {
    subsystems.push({
      icon: Package,
      name: "Fournisseur FazerCards",
      tone: "ok",
      detail: "Accès valide",
    });
  } else if (fc?.configured) {
    subsystems.push({
      icon: Package,
      name: "Fournisseur FazerCards",
      tone: "bad",
      detail: "Accès refusé / invalide",
    });
  } else {
    subsystems.push({
      icon: Package,
      name: "Fournisseur FazerCards",
      tone: "warn",
      detail: "Non configuré",
    });
  }

  // ── E-mail / SMTP ──
  if (mail?.configured) {
    const warnReply = !mail.replyTo;
    subsystems.push({
      icon: Mail,
      name: "Envoi e-mail (SMTP / Resend)",
      tone: warnReply ? "warn" : "ok",
      detail: warnReply
        ? "Configuré — réponse absente (risque rejet 550)"
        : "Configuré",
    });
  } else {
    subsystems.push({
      icon: Mail,
      name: "Envoi e-mail (SMTP / Resend)",
      tone: "bad",
      detail: "Non configuré — codes non livrables",
    });
  }

  // ── Clés des codes livrés ──
  if (codes?.keySource === "dedicated" && !codes.rotationPending) {
    subsystems.push({
      icon: KeyRound,
      name: "Chiffrement des codes",
      tone: "ok",
      detail: "Clé dédiée active",
    });
  } else if (codes?.keySource === "session") {
    subsystems.push({
      icon: KeyRound,
      name: "Chiffrement des codes",
      tone: "bad",
      detail: "Chiffré par SESSION_SECRET — rotation risquée",
    });
  } else if (codes?.rotationPending) {
    subsystems.push({
      icon: KeyRound,
      name: "Chiffrement des codes",
      tone: "warn",
      detail: "Migration de clé en attente",
    });
  } else {
    subsystems.push({
      icon: KeyRound,
      name: "Chiffrement des codes",
      tone: "info",
      detail: "Non vérifié",
    });
  }

  // ── Catalogue public ──
  subsystems.push({
    icon: LayoutGrid,
    name: "Catalogue public",
    tone: data?.catalog?.degraded ? "bad" : "ok",
    detail: data?.catalog?.degraded ? "Mode dégradé (repli)" : "Opérationnel",
  });

  // ── Budget d'appels fournisseur ──
  const used = pc?.budget?.used ?? 0;
  const limit = pc?.budget?.limit ?? 0;
  if (!pc?.throttleReady) {
    subsystems.push({
      icon: Gauge,
      name: "Garde-fous appels fournisseur",
      tone: "warn",
      detail: "Throttle absent (suivi peu protégé)",
    });
  } else if (limit > 0 && used >= limit) {
    subsystems.push({
      icon: Gauge,
      name: "Garde-fous appels fournisseur",
      tone: "warn",
      detail: `Plafond atteint (${used}/${limit})`,
    });
  } else {
    subsystems.push({
      icon: Gauge,
      name: "Garde-fous appels fournisseur",
      tone: "ok",
      detail: `Protégé${limit > 0 ? ` · ${used}/${limit}` : ""}`,
    });
  }

  const globalTone: Tone = subsystems.some((s) => s.tone === "bad")
    ? "bad"
    : subsystems.some((s) => s.tone === "warn")
      ? "warn"
      : "ok";

  return (
    <section
      className="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs sm:p-5"
      aria-labelledby="services-health-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="services-health-title"
            className="flex items-center gap-2 text-sm font-black text-stone-900"
          >
            <Gauge className="h-4 w-4 shrink-0 text-[#8A6D2F]" aria-hidden="true" />
            Santé des services & intégrations
          </h2>
          <p className="mt-1 text-xs text-stone-500">
            Diagnostic complet en direct (même sonde que /api/health). Contrôle à la
            demande, sans achat ni relance de livraison.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void check()}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-stone-900 px-4 text-xs font-bold text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
          {busy ? "Vérification…" : "Vérifier maintenant"}
        </button>
      </div>

      <div aria-live="polite" aria-busy={busy}>
        {error && (
          <p className="mt-3 text-sm text-amber-800" role="alert">
            {error}
          </p>
        )}

        {!data && busy && (
          <p className="mt-3 text-sm text-stone-500">Vérification en cours…</p>
        )}

        {data && (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${TONE_STYLES[globalTone].box} ${TONE_STYLES[globalTone].label}`}
              >
                {globalTone === "ok"
                  ? "Tous les services opérationnels"
                  : globalTone === "warn"
                    ? "Fonctionnement possible avec réserves"
                    : "Service(s) en défaut"}
              </span>
              {data.time && (
                <span className="text-xs text-stone-400">
                  {new Date(data.time).toLocaleString("fr-FR", {
                    timeZone: "Africa/Tripoli",
                  })}
                </span>
              )}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {subsystems.map((s) => (
                <Subsystem key={s.name} {...s} />
              ))}
            </div>

            {!!data.warnings?.length && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wide text-amber-900">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                  Points d’attention ({data.warnings.length})
                </div>
                <ul className="mt-2 list-disc space-y-1.5 ps-5 text-xs leading-5 text-amber-900">
                  {data.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
