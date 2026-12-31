import { db } from "@/db";
import { sql } from "drizzle-orm";
import { siteConfig } from "@/lib/config";
import {
  configuredLeadRecipient,
  mailDiagnostics,
  mailLeadRecipient,
} from "@/lib/mailer";
import {
  checkFazercardsCredentials,
  fazercardsApiBase,
  fazercardsAutoDeliveryEnabled,
  fazercardsConfigured,
} from "@/lib/fazercards";
import { fazercardsCatalogStatusLive } from "@/lib/fazercards-catalog";
import { readStoredFazercardsCatalogStatus } from "@/lib/fazercards-catalog-store";
import { databaseConfigured } from "@/lib/digital-store";
import { resolveFazercardsMaxOrderUsd } from "@/lib/store";
import { resolveLivePayGateConfig } from "@/lib/paygate";
import {
  isValidPayGateApiDomain,
  isValidPayGateCheckoutDomain,
  isValidPayGateWallet,
  payGateReady,
  resolveEffectiveCloakMode,
} from "@/lib/paygate-core";
import { digitalCodesKeyStatus } from "@/lib/digital-codes";
import { healthAccess } from "@/lib/health-access";
import {
  PROVIDER_BUDGET_DEFAULTS,
} from "@/lib/provider-budget-core";
import {
  providerBudgetStatus,
  providerThrottleReady,
} from "@/lib/provider-budget";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  checkNowPaymentsApiKey,
  nowPaymentsApiBase,
  nowPaymentsApiKey,
  nowPaymentsFiatCurrency,
  nowPaymentsIpnSecret,
  nowPaymentsSandbox,
} from "@/lib/nowpayments";

export const dynamic = "force-dynamic";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Décrit une erreur de base de données **exploitable**.
 *
 * Constat du 29/10/2026 : `/api/health` affichait `Failed query: select 1`,
 * message de Drizzle qui masque la cause réelle (« terminate connection »,
 * « password authentication failed », « remaining connection slots »…).
 * On remonte donc la chaîne `cause` de Node (message + code Postgres), en
 * retirant toute chaîne de connexion — la route est publique.
 */
function describeError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    const node = current as {
      message?: string;
      code?: string;
      detail?: string;
      cause?: unknown;
    };
    if (node.message) parts.push(node.message.trim());
    if (node.code) parts.push(`code=${node.code}`);
    if (node.detail) parts.push(`detail=${node.detail.trim()}`);
    current = node.cause;
  }
  const single = [...new Set(parts.filter(Boolean))].join(" | ");
  return redact(single) || "Erreur inconnue";
}

/** Retire toute chaîne de connexion ou secret d'un message d'erreur. */
function redact(text: string): string {
  return text
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "postgresql://***")
    .replace(/(password|pass|pwd)=[^\s&"']+/gi, "$1=***");
}

/**
 * Traduction en une phrase actionnable. C'est ce qui manquait : un `false`
 * sans explication a coûté plusieurs jours de boutique fermée.
 */
function databaseHint(message: string): string {
  const text = message.toLowerCase();
  if (/terminat|suspend|quota|compute time|project has/i.test(text)) {
    return "Base suspendue (quota de calcul épuisé ?) — voir console.neon.tech → Billing, puis Restart compute.";
  }
  if (/too many|remaining connection slots|53300/.test(text)) {
    return "Trop de connexions ouvertes — redémarrer la base et vérifier le pool.";
  }
  if (/password|authentication|28p01|role .* does not exist/.test(text)) {
    return "Identifiants refusés — DATABASE_URL ne correspond plus au mot de passe de la base.";
  }
  if (/does not exist|3d000/.test(text)) {
    return "La base nommée dans DATABASE_URL n'existe plus (projet supprimé ou renommé ?).";
  }
  if (/enotfound|econnrefused|etimedout|timeout|getaddrinfo/.test(text)) {
    return "Hôte injoignable — DATABASE_URL pointe vers un serveur arrêté, ou le réseau de sortie est bloqué.";
  }
  if (/ssl|self.signed|certificate/.test(text)) {
    return "Problème TLS — ajouter ?sslmode=require à la fin de DATABASE_URL.";
  }
  return "Voir le message exact ci-dessus ; la cause est presque toujours côté hébergeur de la base.";
}

/**
 * Sonde de diagnostic complète — publique, sans aucun secret
 * (booléens et messages d'erreur uniquement, jamais de clés).
 *
 * Utilisée pour localiser la cause d'un échec de création de paiement :
 *  - `database.connected:false` → `DATABASE_URL` absente ou base injoignable ;
 *  - `nowpayments.apiKeyConfigured:false` → `NOWPAYMENTS_API_KEY` absente
 *    de l'environnement qui sert cette route (Railway : vérifier
 *    l'environnement « production » puis redéployer le service) ;
 *  - `nowpayments.reachable:false` → sortie réseau vers NOWPayments bloquée ;
 *  - `nowpayments.apiKeyValid:false` → la clé est refusée par
 *    l'environnement visé (`apiKeyError` = corps exact du refus) : clé
 *    sandbox contre API production ou inversement (les deux environnements
 *    sont séparés), secret IPN collé à la place de la clé API, ou clé
 *    tronquée/régénérée. `apiKeyValid:true` = paiements réellement possibles ;
 *  - `host.env` / `host.deploymentUrl` → quel déploiement sert la réponse.
 */
/** Limite le mode public : la sonde reste ouverte, mais pas martelable. */
const PUBLIC_LIMIT = {
  windowMs: 60_000,
  max: 30,
  prefix: "health-public",
} as const;

export async function GET(req: Request) {
  const startedAt = Date.now();
  const access = await healthAccess(req);

  // ── Mode public : un `select 1`, rien d'autre ──
  // Aucun appel NOWPayments / FazerCards (coût et quota fournisseur), aucun
  // nom de variable d'environnement, aucune erreur brute. C'est la réponse
  // reçue par un visiteur qui suit le lien de secours du dialogue de
  // paiement, et par un moniteur de disponibilité (200 / 503).
  if (access === "public") {
    const decision = checkRateLimit(PUBLIC_LIMIT, req);
    if (!decision.allow) {
      return Response.json(
        { ok: false, error: "rate_limited" },
        {
          status: 429,
          headers: { "Retry-After": String(Math.max(1, decision.retryAfterSec)) },
        },
      );
    }

    let connected = false;
    try {
      await db.execute(sql`select 1`);
      connected = true;
    } catch {
      connected = false;
    }

    return Response.json(
      {
        ok: connected,
        mode: "public",
        time: new Date().toISOString(),
        database: { connected },
        catalog: { degraded: databaseConfigured() && !connected },
        message: connected
          ? null
          : "Service momentanément indisponible. Merci de réessayer dans quelques minutes.",
      },
      { status: connected ? 200 : 503 },
    );
  }

  // ── Mode complet : diagnostic détaillé (admin ou CRON_SECRET) ──

  // ── Base de données ──
  const urlConfigured = databaseConfigured();
  let database: {
    urlConfigured: boolean;
    connected: boolean;
    latencyMs: number;
    error: string | null;
    hint: string | null;
  };
  try {
    await db.execute(sql`select 1`);
    database = {
      urlConfigured,
      connected: true,
      latencyMs: Date.now() - startedAt,
      error: null,
      hint: null,
    };
  } catch (error) {
    const detail = describeError(error);
    database = {
      urlConfigured,
      connected: false,
      latencyMs: Date.now() - startedAt,
      error: detail,
      hint: databaseHint(detail),
    };
  }

  // ── Passerelle NOWPayments ──
  // Deux sondes en parallèle : `GET /status` (public — dit seulement si la
  // passerelle répond) et `GET /currencies` avec la clé (dit si la clé est
  // acceptée par l'environnement visé). La première seule a déjà fait
  // croire à tort que « tout allait bien » alors que la clé était refusée.
  const apiBase = nowPaymentsApiBase();
  const [statusProbe, apiKeyCheck] = await Promise.all([
    (async () => {
      try {
        const response = await fetch(`${apiBase}/status`, {
          method: "GET",
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        return {
          reachable: response.ok,
          error: response.ok ? null : `HTTP ${response.status}`,
        };
      } catch (error) {
        return { reachable: false, error: errorMessage(error) };
      }
    })(),
    checkNowPaymentsApiKey(),
  ]);

  const nowpayments = {
    apiKeyConfigured: nowPaymentsApiKey().length > 0,
    apiKeyValid: apiKeyCheck.valid,
    apiKeyStatus: apiKeyCheck.status,
    apiKeyError: apiKeyCheck.error,
    ipnSecretConfigured: Boolean(nowPaymentsIpnSecret()),
    sandbox: nowPaymentsSandbox(),
    apiBase,
    currency: nowPaymentsFiatCurrency(),
    reachable: statusProbe.reachable,
    error: statusProbe.error,
  };

  // ── Fournisseur de codes (FazerCards) ──
  // Diagnostic : « configuré ou non », validité de la clé et état
  // du cache catalogue. Le SOLDE n'est jamais exposé (donnée financière sur
  // une route publique) — il reste consultable dans le hub revendeur.
  const fazercardsCheck = fazercardsConfigured()
    ? await checkFazercardsCredentials({ timeoutMs: 6000 }).catch((error) => ({
        configured: true,
        valid: null as boolean | null,
        balance: null,
        error: errorMessage(error),
      }))
    : {
        configured: false,
        valid: false as boolean | null,
        balance: null,
        error: "FAZERCARDS_API_KEY manquant",
      };

  const fazercards = {
    configured: fazercardsCheck.configured,
    credentialsValid: fazercardsCheck.valid,
    apiBase: fazercardsApiBase(),
    maxOrderUsd: await resolveFazercardsMaxOrderUsd(),
    // Coupe-circuit de livraison automatique (FAZERCARDS_AUTO_DELIVERY).
    // `false` = aucun achat fournisseur automatique, livraison manuelle seule.
    autoDeliveryEnabled: fazercardsAutoDeliveryEnabled(
      process.env.FAZERCARDS_AUTO_DELIVERY,
    ),
    // Cache du catalogue : évite de deviner si la boutique affiche des
    // données fraîches (TTL 10 min par défaut).
    // Hydraté depuis la copie partagée : une instance neuve n'a pas de
    // cache mémoire, et un `products: 0` mensonger fausse tout diagnostic.
    catalog: await fazercardsCatalogStatusLive(),
    // Copie persistée en base : c'est elle qui permet à une instance froide
    // de servir le catalogue sans resynchroniser. `missing`/`error` ici +
    // `catalog.products: 0` sur une autre route = exactement le scénario du
    // 05/12/2026 (vitrine rendant les fiches de démonstration).
    // Diagnostic public : lecture seule, aucun DDL.
    storedCatalog: await readStoredFazercardsCatalogStatus({ readOnly: true }),
    error: fazercardsCheck.error,
  };

  // État de la vitrine : quand la base est configurée mais muette, le
  // catalogue public retombe sur des fiches de démonstration. Cette ligne
  // évite d'avoir à le déduire d'un `products: 0` ambigu.
  /*
   * L'état du catalogue se déduit de la sonde ci-dessus, pas d'un état
   * mémorisé : chaque route Next est un bundle séparé, donc la mémoire du
   * module `digital-store` vue par `/codes` n'est pas celle de cette route.
   * La sonde `select 1`, elle, est fiable partout.
   */
  const catalog = {
    degraded: database.urlConfigured && !database.connected,
    reason: database.urlConfigured && !database.connected ? "database_unreachable" : null,
    message: database.connected ? null : database.error,
    since: null,
  };
  const diagnostics = mailDiagnostics();
  const leadRecipient = mailLeadRecipient(siteConfig.email);

  /**
   * Ce qui empêche le site de fonctionner **aujourd'hui**, en clair.
   * C'est la partie que le propriétaire peut lire sans être développeur.
   */
  const warnings: string[] = [];
  if (database.urlConfigured && !database.connected) {
    warnings.push(
      `Base de données injoignable : la boutique affiche un bandeau de maintenance et aucune commande ne peut être enregistrée. ${database.hint ?? ""}`.trim(),
    );
  }
  if (catalog.degraded) {
    warnings.push(
      "Catalogue public en mode dégradé (repli) : les fiches du sitemap sont retirées tant que la base ne répond pas.",
    );
  }
  if (fazercardsCheck.configured && fazercards.storedCatalog.status !== "ok") {
    warnings.push(
      fazercards.storedCatalog.status === "missing"
        ? "Copie du catalogue fournisseur introuvable en base. La lecture publique ne déclenche aucun rattrapage : la vitrine retombe sur les fiches de démonstration jusqu'à la prochaine synchronisation. Lancez « Synchroniser maintenant » dans Admin → Digital → FazerCards, ou attendez le cron autorisé."
        : `Copie du catalogue fournisseur illisible (base) : ${fazercards.storedCatalog.message ?? "erreur inconnue"}`,
    );
  }
  if (!diagnostics.configured) {
    warnings.push(
      "Aucun fournisseur d'e-mail configuré : les codes achetés ne peuvent pas être livrés.",
    );
  }
  if (!diagnostics.replyTo) {
    warnings.push(
      `Les e-mails partent de ${diagnostics.from} : sans EMAIL_REPLY_TO, un client qui répond à sa confirmation écrit à une boîte qui n'existe pas (rejet 550).`,
    );
  }
  if (fazercards.autoDeliveryEnabled === false) {
    warnings.push(
      "Livraison automatique FazerCards COUPÉE (FAZERCARDS_AUTO_DELIVERY=0) : aucun code acheté automatiquement, traitement manuel uniquement — vérifier chaque paiement avant livraison.",
    );
  }
  /*
   * Variable présente mais inutilisable : cas réel du 29/10/2026, où
   * `LEAD_NOTIFICATION_EMAIL` valait littéralement « LEAD_NOTIFICATION_EMAIL ».
   * Sans cette alerte, les notifications partaient dans le vide en silence.
   */
  if (process.env.LEAD_NOTIFICATION_EMAIL?.trim() && !configuredLeadRecipient()) {
    warnings.push(
      `LEAD_NOTIFICATION_EMAIL ne contient pas une adresse e-mail valide (valeur actuelle ignorée) : les demandes partent vers ${siteConfig.email}. Corriger la variable Railway.`,
    );
  }
  if (leadRecipient === siteConfig.email) {
    warnings.push(
      `Les demandes du formulaire sont envoyées à ${leadRecipient}. Si cette boîte n'existe pas, définir LEAD_NOTIFICATION_EMAIL avec une adresse qui reçoit réellement.`,
    );
  }

  /*
   * Séparation des clés : tant que les codes livrés (cartes cadeaux, recharges
   * téléphoniques, jetons de livraison) sont chiffrés par la clé de session, le
   * geste d'incident « renouveler SESSION_SECRET » les rend illisibles — et
   * silencieusement, puisque le déchiffrement échoue en renvoyant `[]`.
   */
  const codesKey = digitalCodesKeyStatus();
  if (codesKey.source === "session") {
    warnings.push(
      "Les codes livrés (cartes cadeaux, recharges) sont encore chiffrés par la clé de session : renouveler SESSION_SECRET les rendrait illisibles. Définir DIGITAL_CODES_SECRET, lancer `npm run codes:rotate`, puis retirer l'ancienne clé.",
    );
  } else if (codesKey.source === "dedicated" && codesKey.rotationPending) {
    /*
     * Cas fréquent : la variable existe déjà — mais elle a pu être ajoutée
     * APRÈS des ventes. Les lignes antérieures restent alors chiffrées par
     * l'ancienne clé (lisibles, mais pas protégées d'une rotation de session).
     * Seule la migration permet de trancher : on demande la vérification.
     */
    warnings.push(
      "La clé dédiée des codes est active, mais une ancienne clé reste acceptée en lecture : vérifier qu'il ne reste aucune ligne à migrer avec `npm run codes:rotate` (simulation). Quand il annonce 0 ligne à migrer, définir DIGITAL_CODES_DROP_LEGACY_FALLBACK=true et redéployer.",
    );
  }

  // ── Garde-fous des appels sortants ──
  // Depuis le durcissement, les routes de suivi n'interrogent plus NOWPayments
  // qu'à intervalle croissant, avec un plafond global d'instance. On expose
  // l'état pour que l'admin puisse distinguer « plus personne ne suit » de
  // « le plafond est atteint et le suivi est servi depuis la base ».
  const throttleReady = database.connected ? await providerThrottleReady() : false;
  const providerBudget = providerBudgetStatus();
  if (database.connected && !throttleReady) {
    warnings.push(
      "La colonne de throttle (orders.last_provider_sync_at) est absente : les pages de suivi peuvent appeler NOWPayments à chaque requête. Redémarrer l'application pour appliquer la migration automatique.",
    );
  }
  if (providerBudget.used >= PROVIDER_BUDGET_DEFAULTS.limit) {
    warnings.push(
      `Plafond d'appels NOWPayments atteint sur cette instance (${providerBudget.used}/${PROVIDER_BUDGET_DEFAULTS.limit} sur ${Math.round(PROVIDER_BUDGET_DEFAULTS.windowMs / 60000)} min) : le suivi est servi depuis la base jusqu'à la prochaine fenêtre. Vérifier s'il s'agit d'un pic légitime ou d'un lien de suivi martelé.`,
    );
  }

  const paygateCfg = await resolveLivePayGateConfig();
  const paygateReady = payGateReady(paygateCfg);
  const paygateDomainsValid =
    isValidPayGateApiDomain(paygateCfg.apiDomain) &&
    isValidPayGateCheckoutDomain(paygateCfg.checkoutDomain);
  const effectiveCloakMode = paygateDomainsValid
    ? resolveEffectiveCloakMode(paygateCfg)
    : null;
  const paygate = {
    enabled: paygateReady,
    walletConfigured: isValidPayGateWallet(paygateCfg.usdcPolygonWallet),
    antiBlockMode: effectiveCloakMode ?? "unavailable",
    antivirusSafe: effectiveCloakMode !== null && effectiveCloakMode !== "direct",
    minOrderUsd: paygateCfg.minOrderUsd,
    feePercent: paygateCfg.feePercent,
  };

  // `ok` n'est vrai que si un paiement peut réellement être créé :
  // base connectée ET au moins une passerelle (NOWPayments ou PayGate) prête.
  const ok = database.connected && (nowpayments.apiKeyValid === true || paygateReady);

  return Response.json(
    {
      ok,
      time: new Date().toISOString(),
      siteUrl: (process.env.SITE_URL?.trim() || siteConfig.url).replace(/\/+$/, ""),
      /**
       * Environnement réel du processus Railway uniquement
       * (`RAILWAY_ENVIRONMENT`, `RAILWAY_PUBLIC_DOMAIN`). Aucune variable
       * d'un ancien hébergeur n'est lue.
       */
      host: {
        env:
          process.env.RAILWAY_ENVIRONMENT ??
          process.env.NODE_ENV ??
          null,
        // Le SHA du commit est volontairement omis : sur une route publique
        // il pourrait aider un attaquant à corréler des CVE framework avec
        // une version précise. On garde `deploymentUrl` (utile au debug
        // pour savoir si l'utilisateur parle au bon environnement) et
        // `env` (environnement Railway du processus).
        deploymentUrl: process.env.RAILWAY_PUBLIC_DOMAIN
          ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
          : null,
      },
      database,
      nowpayments,
      paygate,
      /*
       * État du trousseau qui chiffre les codes livrés :
       *   keySource           « dedicated » | « session » | « none »
       *   rotationPending     il peut rester des lignes hors clé courante
       *   legacyFallbackActive le repli de session est encore autorisé
       * La présence de DIGITAL_CODES_SECRET ne prouve pas que la migration
       * est faite : `rotationPending` est le seul signal fiable.
       */
      codes: {
        keySource: codesKey.source,
        keyCount: codesKey.keyCount,
        rotationPending: codesKey.rotationPending,
        legacyFallbackActive: codesKey.legacyFallbackActive,
      },
      fazercards,
      /**
       * Garde-fous des appels sortants vers le fournisseur de paiement :
       * throttle durable actif (colonne présente) et consommation du plafond
       * d'instance sur la fenêtre courante.
       */
      providerCalls: {
        throttleReady,
        budget: providerBudget,
      },
      /** Panne du catalogue public (bandeau de maintenance affiché). */
      catalog,
      // Diagnostic d'envoi : savoir par quel canal et depuis quelle adresse
      // partent les codes (aucune clé exposée).
      mail: {
        ...diagnostics,
        /** Destinataire réel des demandes du formulaire. */
        leadRecipient,
      },
      warnings,
    },
    { status: ok ? 200 : 500 },
  );
}
