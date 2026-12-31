import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import {
  Activity,
  Inbox,
  Clock,
  CheckCircle2,
  TrendingUp,
  Wallet,
  AlertTriangle,
  Package,
  ShoppingBag,
  Send,
  Repeat,
  ShieldAlert,
  ClipboardCheck,
  FileText,
  Globe,
  AppWindow,
  Gift,
  Sparkles,
  Gauge,
  ArrowRight,
  ExternalLink,
  Layers,
} from "lucide-react";
import { db, ensureSchema } from "@/db";
import {
  leads,
  orders,
  digitalOrders,
  subscriptions,
  paymentFailureBlocks,
  phoneCardPayments,
  siteDeliveries,
  deliveryJobs,
} from "@/db/schema";
import { getSiteData } from "@/lib/store";
import { collectAllDemos } from "@/lib/site-types";
import { ServicesHealthPanel } from "../services-health-panel";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

function frDate(value: Date | string): string {
  const d = typeof value === "string" ? new Date(value) : value;
  try {
    return d.toLocaleString("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Africa/Tripoli",
    });
  } catch {
    return d.toLocaleString("fr-FR");
  }
}

type Tone = "amber" | "sky" | "emerald" | "stone" | "gold" | "red" | "violet";

const TONE: Record<Tone, string> = {
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  sky: "bg-sky-50 text-sky-800 border-sky-200",
  emerald: "bg-emerald-50 text-emerald-800 border-emerald-200",
  stone: "bg-stone-100 text-stone-800 border-stone-200",
  gold: "bg-[#C6A664]/15 text-[#7C5E22] border-[#C6A664]/35",
  red: "bg-red-50 text-red-700 border-red-200",
  violet: "bg-violet-50 text-violet-800 border-violet-200",
};

interface StatDef {
  label: string;
  value: number | string;
  hint: string;
  icon: typeof Inbox;
  tone: Tone;
  href?: string;
}

function Stat({ stat, muted }: { stat: StatDef; muted?: boolean }) {
  const Icon = stat.icon;
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-stone-500">{stat.label}</span>
        <span
          className={`h-8 w-8 rounded-xl border grid place-items-center shrink-0 ${TONE[stat.tone]}`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-3 text-3xl font-black tracking-tight tabular-nums text-stone-900">
        {muted ? "—" : stat.value}
      </div>
      <div className="mt-1 text-xs text-stone-500">
        {muted ? "Données indisponibles" : stat.hint}
      </div>
    </>
  );

  if (stat.href) {
    return (
      <Link
        href={stat.href}
        className="group rounded-2xl border border-stone-200/90 bg-white p-4 hover:border-[#C6A664] hover:shadow-md transition-[border-color,box-shadow] shadow-2xs"
      >
        {body}
      </Link>
    );
  }
  return (
    <div className="rounded-2xl border border-stone-200/90 bg-white p-4 shadow-2xs">
      {body}
    </div>
  );
}

function Section({
  title,
  subtitle,
  stats,
  muted,
}: {
  title: string;
  subtitle?: string;
  stats: StatDef[];
  muted?: boolean;
}) {
  return (
    <section>
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-stone-500">
          {title}
        </h2>
        {subtitle && <span className="text-xs text-stone-400">{subtitle}</span>}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5">
        {stats.map((s) => (
          <Stat key={s.label} stat={s} muted={muted} />
        ))}
      </div>
    </section>
  );
}

export default async function AdminControlPage() {
  await requireAdmin();
  const { config, content } = await getSiteData();

  let dbError: string | null = null;
  let newLeads = 0;
  let wipLeads = 0;
  let doneLeads = 0;
  let weekLeads = 0;
  let totalLeads = 0;
  let paidOrders = 0;
  let pendingOrders = 0;
  let failedOrders = 0;
  let expiredOrders = 0;
  let orderPaidUsd = 0;
  let digitalPendingPayment = 0;
  let digitalFulfilling = 0;
  let digitalDelivered = 0;
  let digitalManualReview = 0;
  let digitalFailed = 0;
  let digitalPaidUsd = 0;
  let subActive = 0;
  let subExpiring = 0;
  let subTotal = 0;
  let activeBlocks = 0;
  let phonePending = 0;
  let jobQueued = 0;
  let jobProcessing = 0;
  let jobFailed = 0;
  let jobDead = 0;
  let sitePendingValidation = 0;
  let siteAccepted = 0;
  let blockedDigital: {
    ref: string;
    productTitle: string;
    createdAt: Date | string;
    lastError: string | null;
  }[] = [];

  try {
    await ensureSchema();
    const [
      leadRows,
      orderRows,
      digitalRows,
      subRows,
      blockRows,
      phoneRows,
      jobRows,
      siteRows,
      blockedDigitalRows,
    ] = await Promise.all([
      db
        .select({
          total: sql<number>`count(*)::int`,
          neu: sql<number>`count(*) filter (where ${leads.status} = 'new')::int`,
          wip: sql<number>`count(*) filter (where ${leads.status} = 'in_progress')::int`,
          done: sql<number>`count(*) filter (where ${leads.status} = 'done')::int`,
          week: sql<number>`count(*) filter (where ${leads.createdAt} >= now() - interval '7 days')::int`,
        })
        .from(leads),
      db
        .select({
          paid: sql<number>`count(*) filter (where ${orders.status} = 'paid')::int`,
          pending: sql<number>`count(*) filter (where ${orders.status} = 'pending')::int`,
          failed: sql<number>`count(*) filter (where ${orders.status} = 'failed')::int`,
          expired: sql<number>`count(*) filter (where ${orders.status} = 'expired')::int`,
          paidUsd: sql<number>`coalesce(sum(nullif(${orders.amountUsd}, '')::numeric) filter (where ${orders.status} = 'paid'), 0)::float`,
        })
        .from(orders),
      db
        .select({
          pendingPayment: sql<number>`count(*) filter (where ${digitalOrders.fulfillmentStatus} = 'pending_payment')::int`,
          fulfilling: sql<number>`count(*) filter (where ${digitalOrders.fulfillmentStatus} = 'paid_fulfilling')::int`,
          delivered: sql<number>`count(*) filter (where ${digitalOrders.fulfillmentStatus} = 'delivered')::int`,
          manualReview: sql<number>`count(*) filter (where ${digitalOrders.fulfillmentStatus} = 'manual_review')::int`,
          failedD: sql<number>`count(*) filter (where ${digitalOrders.status} = 'failed')::int`,
          paidUsd: sql<number>`coalesce(sum(nullif(${digitalOrders.totalUsd}, '')::numeric) filter (where ${digitalOrders.fulfillmentStatus} <> 'pending_payment'), 0)::float`,
        })
        .from(digitalOrders),
      db
        .select({
          active: sql<number>`count(*) filter (where ${subscriptions.status} = 'active')::int`,
          expiring: sql<number>`count(*) filter (where ${subscriptions.status} = 'active' and ${subscriptions.currentPeriodEnd} <= now() + interval '7 days')::int`,
          total: sql<number>`count(*)::int`,
        })
        .from(subscriptions),
      db
        .select({
          activeBlocks: sql<number>`count(*) filter (where ${paymentFailureBlocks.blocked} = true)::int`,
        })
        .from(paymentFailureBlocks),
      db
        .select({
          pending: sql<number>`count(*) filter (where ${phoneCardPayments.status} = 'pending')::int`,
        })
        .from(phoneCardPayments),
      db
        .select({
          queued: sql<number>`count(*) filter (where ${deliveryJobs.status} = 'queued')::int`,
          processing: sql<number>`count(*) filter (where ${deliveryJobs.status} = 'processing')::int`,
          failed: sql<number>`count(*) filter (where ${deliveryJobs.status} = 'failed')::int`,
          dead: sql<number>`count(*) filter (where ${deliveryJobs.status} = 'dead_letter')::int`,
        })
        .from(deliveryJobs),
      db
        .select({
          pendingValidation: sql<number>`count(*) filter (where ${siteDeliveries.status} = 'delivered')::int`,
          accepted: sql<number>`count(*) filter (where ${siteDeliveries.status} = 'accepted')::int`,
        })
        .from(siteDeliveries),
      db
        .select({
          ref: digitalOrders.ref,
          productTitle: digitalOrders.productTitle,
          createdAt: digitalOrders.createdAt,
          lastError: digitalOrders.lastError,
        })
        .from(digitalOrders)
        .where(eq(digitalOrders.fulfillmentStatus, "manual_review"))
        .orderBy(desc(digitalOrders.createdAt))
        .limit(8),
    ]);

    const leadAgg = leadRows[0] ?? {};
    const orderAgg = orderRows[0] ?? {};
    const digitalAgg = digitalRows[0] ?? {};
    const subAgg = subRows[0] ?? {};
    const blockAgg = blockRows[0] ?? {};
    const phoneAgg = phoneRows[0] ?? {};
    const jobAgg = jobRows[0] ?? {};
    const siteAgg = siteRows[0] ?? {};

    totalLeads = Number(leadAgg.total ?? 0);
    newLeads = Number(leadAgg.neu ?? 0);
    wipLeads = Number(leadAgg.wip ?? 0);
    doneLeads = Number(leadAgg.done ?? 0);
    weekLeads = Number(leadAgg.week ?? 0);
    paidOrders = Number(orderAgg.paid ?? 0);
    pendingOrders = Number(orderAgg.pending ?? 0);
    failedOrders = Number(orderAgg.failed ?? 0);
    expiredOrders = Number(orderAgg.expired ?? 0);
    orderPaidUsd = Number(orderAgg.paidUsd ?? 0);
    digitalPendingPayment = Number(digitalAgg.pendingPayment ?? 0);
    digitalFulfilling = Number(digitalAgg.fulfilling ?? 0);
    digitalDelivered = Number(digitalAgg.delivered ?? 0);
    digitalManualReview = Number(digitalAgg.manualReview ?? 0);
    digitalFailed = Number(digitalAgg.failedD ?? 0);
    digitalPaidUsd = Number(digitalAgg.paidUsd ?? 0);
    subActive = Number(subAgg.active ?? 0);
    subExpiring = Number(subAgg.expiring ?? 0);
    subTotal = Number(subAgg.total ?? 0);
    activeBlocks = Number(blockAgg.activeBlocks ?? 0);
    phonePending = Number(phoneAgg.pending ?? 0);
    jobQueued = Number(jobAgg.queued ?? 0);
    jobProcessing = Number(jobAgg.processing ?? 0);
    jobFailed = Number(jobAgg.failed ?? 0);
    jobDead = Number(jobAgg.dead ?? 0);
    sitePendingValidation = Number(siteAgg.pendingValidation ?? 0);
    siteAccepted = Number(siteAgg.accepted ?? 0);
    blockedDigital = blockedDigitalRows as typeof blockedDigital;
  } catch (error) {
    dbError = error instanceof Error ? error.message.slice(0, 180) : String(error);
  }

  const usd = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} $`;
  const jobStuck = jobFailed + jobDead;
  const digitalBlockedTotal = digitalManualReview + digitalFailed;

  const activeSectionsCount = content.layout.entries.filter((e) => e.enabled).length;
  const customSectionsCount = content.layout.customSections.length;
  const totalSitesCount = collectAllDemos(content).length;
  const totalAppsCount = content.appsPage.items.length;
  const totalProductsCount = content.productsPage.items.length;

  const alerts: { label: string; href: string; tone: "bad" | "warn" }[] = [];
  if (dbError)
    alerts.push({
      label: "Base de données injoignable : les indicateurs chiffrés sont indisponibles. La boutique peut être en maintenance.",
      href: "/admin/controle",
      tone: "bad",
    });
  if (digitalBlockedTotal > 0)
    alerts.push({
      label: `${digitalBlockedTotal} commande(s) digitale(s) bloquée(s) en relecture manuelle ou en échec — intervention requise.`,
      href: "/admin/digital/orders",
      tone: "bad",
    });
  if (activeBlocks > 0)
    alerts.push({
      label: `${activeBlocks} identité(s) avec paiement bloqué après échecs répétés — déblocage support.`,
      href: "/admin/blocages-paiement",
      tone: "bad",
    });
  if (jobStuck > 0)
    alerts.push({
      label: `${jobStuck} job(s) de livraison numérique en échec ou lettre morte.`,
      href: "/admin/digital/orders",
      tone: "bad",
    });
  if (phonePending > 0)
    alerts.push({
      label: `${phonePending} preuve(s) de carte téléphonique en attente de vérification.`,
      href: "/admin/paiements-manuels",
      tone: "warn",
    });
  if (sitePendingValidation > 0)
    alerts.push({
      label: `${sitePendingValidation} livraison(s) de site en attente de validation client.`,
      href: "/admin/livraisons",
      tone: "warn",
    });
  if (subExpiring > 0)
    alerts.push({
      label: `${subExpiring} abonnement(s) expirent sous 7 jours.`,
      href: "/admin/subscriptions",
      tone: "warn",
    });
  if (newLeads > 0)
    alerts.push({
      label: `${newLeads} nouvelle(s) demande(s) client à contacter en priorité.`,
      href: "/admin/leads?status=new",
      tone: "warn",
    });

  const activityStats: StatDef[] = [
    { label: "Nouvelles demandes", value: newLeads, hint: "À contacter en priorité", icon: Inbox, tone: "amber", href: "/admin/leads?status=new" },
    { label: "En cours de suivi", value: wipLeads, hint: "Devis ou production", icon: Clock, tone: "sky", href: "/admin/leads?status=in_progress" },
    { label: "Projets traités", value: doneLeads, hint: `${totalLeads} demandes au total`, icon: CheckCircle2, tone: "emerald", href: "/admin/leads?status=done" },
    { label: "Activité 7 jours", value: weekLeads, hint: "Demandes reçues", icon: TrendingUp, tone: "gold", href: "/admin/leads" },
  ];

  const paymentStats: StatDef[] = [
    { label: "Paiements encaissés", value: paidOrders, hint: `${usd(orderPaidUsd)} de CA`, icon: Wallet, tone: "emerald", href: "/admin/orders?status=paid" },
    { label: "En attente", value: pendingOrders, hint: "Paiement en cours", icon: Clock, tone: "amber", href: "/admin/orders?status=pending" },
    { label: "Échoués", value: failedOrders, hint: "À analyser", icon: AlertTriangle, tone: "red", href: "/admin/orders?status=failed" },
    { label: "Expirés", value: expiredOrders, hint: "Session close", icon: ShieldAlert, tone: "stone", href: "/admin/orders?status=expired" },
  ];

  const digitalStats: StatDef[] = [
    { label: "Commandes payées", value: digitalFulfilling + digitalDelivered + digitalManualReview, hint: `${usd(digitalPaidUsd)} de CA`, icon: ShoppingBag, tone: "emerald", href: "/admin/digital/orders" },
    { label: "En livraison", value: digitalFulfilling, hint: "Achat fournisseur en cours", icon: Package, tone: "sky", href: "/admin/digital/orders" },
    { label: "Livrées", value: digitalDelivered, hint: "Codes remis", icon: CheckCircle2, tone: "violet", href: "/admin/digital/orders" },
    { label: "Bloquées / échec", value: digitalBlockedTotal, hint: digitalManualReview > 0 ? `${digitalManualReview} en relecture` : "Aucune", icon: AlertTriangle, tone: "red", href: "/admin/digital/orders" },
  ];

  const opsStats: StatDef[] = [
    { label: "Preuves carte tél.", value: phonePending, hint: "À vérifier", icon: Send, tone: "amber", href: "/admin/paiements-manuels" },
    { label: "Paiements bloqués", value: activeBlocks, hint: "Après échecs", icon: ShieldAlert, tone: "red", href: "/admin/blocages-paiement" },
    { label: "File livraison num.", value: jobQueued + jobProcessing, hint: jobStuck > 0 ? `${jobStuck} bloqués` : "Fluide", icon: Gauge, tone: jobStuck > 0 ? "red" : "sky", href: "/admin/digital/orders" },
    { label: "Livraisons sites", value: sitePendingValidation, hint: `${siteAccepted} validées`, icon: ClipboardCheck, tone: "violet", href: "/admin/livraisons" },
    { label: "Abonnements actifs", value: subActive, hint: subExpiring > 0 ? `${subExpiring} expirent < 7j` : `${subTotal} au total`, icon: Repeat, tone: "emerald", href: "/admin/subscriptions" },
  ];

  const contentStats: StatDef[] = [
    { label: "Sections actives", value: activeSectionsCount, hint: `${customSectionsCount} personnalisées`, icon: Layers, tone: "gold", href: "/admin/sections" },
    { label: "Sites publiés", value: totalSitesCount, hint: "Galerie réalisations", icon: Globe, tone: "sky", href: "/admin/sites" },
    { label: "Apps & logiciels", value: totalAppsCount, hint: `${totalProductsCount} produits`, icon: AppWindow, tone: "violet", href: "/admin/catalog" },
    { label: "Catalogue digital", value: totalProductsCount, hint: "Produits /codes", icon: Gift, tone: "emerald", href: "/admin/digital/products" },
    { label: "FAQ & avis", value: content.faqs.length, hint: `${content.testimonials.length} témoignages`, icon: FileText, tone: "stone", href: "/admin/content" },
  ];

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#8C6D2F]">
            Supervision du site
          </span>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-stone-900 mt-0.5">
            Tableau de bord de contrôle
          </h1>
          <p className="text-sm text-stone-500 mt-1">
            Tous les indices nécessaires au fonctionnement du site : services, paiements,
            livraisons et contenu, réunis en un coup d’œil.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin"
            className="h-10 px-4 rounded-xl border border-stone-300 bg-white text-stone-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-stone-50"
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" /> Vue d’ensemble
          </Link>
          <Link
            href="/"
            target="_blank"
            className="h-10 px-4 rounded-xl border border-stone-300 bg-white text-stone-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-stone-50"
          >
            Voir le site <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <ServicesHealthPanel />

      {dbError && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex gap-3 shadow-2xs">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-sm space-y-1">
            <div className="font-bold text-amber-900">
              Base de données non connectée sur cet environnement
            </div>
            <p className="text-amber-800/90 text-xs leading-relaxed">
              Les indicateurs chiffrés (commandes, abonnements, livraisons) sont
              indisponibles, pas forcément nuls. Vérifiez la connexion et le quota Neon.
              Le panneau de santé des services ci-dessus fonctionne indépendamment.
            </p>
          </div>
        </div>
      )}

      {/* Points d'attention */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <AlertTriangle className="h-4 w-4 text-[#8A6D2F]" aria-hidden="true" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-stone-500">
            Points d’attention
          </h2>
        </div>
        {alerts.length === 0 ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 flex items-center gap-2 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            Aucun point d’attention : toutes les files et indicateurs sont au vert.
          </div>
        ) : (
          <ul className="grid sm:grid-cols-2 gap-3">
            {alerts.map((a) => (
              <li key={a.label}>
                <Link
                  href={a.href}
                  className={`group flex items-start gap-3 rounded-2xl border p-4 shadow-2xs transition-[border-color,box-shadow] ${
                    a.tone === "bad"
                      ? "border-red-200 bg-red-50 hover:border-red-300"
                      : "border-amber-200 bg-amber-50 hover:border-amber-300"
                  }`}
                >
                  <span
                    className={`mt-0.5 h-5 w-5 rounded-full grid place-items-center shrink-0 ${
                      a.tone === "bad"
                        ? "bg-red-600 text-white"
                        : "bg-amber-500 text-white"
                    }`}
                  >
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-medium leading-5 text-stone-800 group-hover:underline">
                    {a.label}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 self-center text-stone-400 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Section title="Activité & demandes clients" stats={activityStats} muted={!!dbError} />
      <Section title="Paiements & projets web" stats={paymentStats} muted={!!dbError} />
      <Section title="Boutique digitale" stats={digitalStats} muted={!!dbError} />
      <Section title="Support, livraisons & abonnements" stats={opsStats} muted={!!dbError} />
      <Section title="Contenu & catalogue" stats={contentStats} muted={!!dbError} />

      {/* Commandes digitales bloquées */}
      {!dbError && blockedDigital.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-stone-500">
              Commandes digitales en relecture manuelle
            </h2>
            <Link
              href="/admin/digital/orders"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#8A6D2F] hover:underline"
            >
              Tout voir <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="rounded-2xl border border-stone-200/90 bg-white overflow-hidden shadow-2xs">
            <ul className="divide-y divide-stone-100">
              {blockedDigital.map((row) => (
                <li
                  key={row.ref}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm hover:bg-stone-50/80"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-stone-900 truncate">
                      {row.ref}{" "}
                      <span className="text-stone-500 font-normal">— {row.productTitle}</span>
                    </div>
                    <div className="text-xs text-stone-500 truncate mt-0.5">
                      {row.lastError ? `Dernier échec : ${row.lastError}` : "En attente d'un humain"}
                    </div>
                  </div>
                  <span className="text-xs text-stone-400 tabular-nums shrink-0">
                    {frDate(row.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <p className="text-xs text-stone-500">
        Indicateurs recalculés à chaque chargement. Le panneau « Santé des services »
        interroge en direct la base, les passerelles de paiement, le fournisseur et
        l’e-mail. Les ventes digitales et projets web sont consolidés depuis la base.
      </p>
    </div>
  );
}
