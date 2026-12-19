import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { OPTIMIZED_IMAGE_HOSTS } from "./src/lib/image-source";
import { TELEGRAM_MINI_APP_PATH, telegramMiniAppCsp } from "./src/lib/telegram-mini-app-core";

// « Production » selon l'hébergeur : sur Vercel, `VERCEL_ENV` fait foi
// (un déploiement Preview a `NODE_ENV=production` mais ne doit PAS recevoir
// les en-têtes stricts, sinon l'aperçu en iframe serait bloqué). Hors
// Vercel (Docker, Railway, VPS…), `VERCEL_ENV` est absent et `NODE_ENV`
// prend le relais : un serveur classique en production reçoit alors les
// mêmes protections anti-clickjacking plutôt que le mode « aperçu ».
const hostedEnv = process.env.VERCEL_ENV?.trim();
const isProduction = hostedEnv
  ? hostedEnv === "production"
  : process.env.NODE_ENV === "production";

/**
 * En-têtes de sécurité — appliqués à toutes les réponses servies par
 * Next.js :
 *
 * - `Strict-Transport-Security` (HSTS) : force HTTPS pendant 1 an.
 * - `X-Content-Type-Options: nosniff` : bloque le MIME sniffing.
 * - `X-Frame-Options: SAMEORIGIN` (production) : interdit l'embarquement
 *   en <iframe> par des sites tiers (anti-clickjacking) tout en autorisant
 *   nos propres démos embarquées en même origine (`/live-demos/...`).
 *   Omis hors production pour permettre l'aperçu temps réel (Vercel Preview
 *   Toolbar / Arena Live Preview).
 * - `Referrer-Policy: strict-origin-when-cross-origin` : limite la fuite
 *   d'URL complètes vers les sites externes.
 * - `Permissions-Policy` : ferme les API navigateur sensibles non utilisées
 *   (caméra, micro, géoloc, USB, MIDI, VR…) et conserve `autoplay=(self)`
 *   ainsi que `fullscreen=*` pour les aperçus interactifs plein écran.
 * - `Content-Security-Policy` :
 *   - `default-src 'self'` ;
 *   - `script-src` : `'self' 'unsafe-inline'` (hydratation Next.js + script
 *     de thème sans clignotement `themeBootScript`) + Vercel scripts / GTM ;
 *   - `style-src` : `'self' 'unsafe-inline'` (Tailwind v4) ;
 *   - `font-src` : `'self' data:` — les polices sont auto-hébergées
 *     (`public/fonts`), plus aucune requête vers Google Fonts ;
 *   - `img-src` : `'self' data: blob: https:` (toutes les miniatures de
 *     projets, y compris celles ajoutées dynamiquement depuis `/admin`) ;
 *   - `frame-src` : `'self' https:` — INDISPENSABLE pour afficher en direct
 *     tous les sites clients réels dans la galerie interactive (`DemosGallery`,
 *     `IdentityStudio`, `FullscreenLiveViewer`, `/demos/[slug]`), y compris
 *     `demo-cabinet-medecin.vercel.app`, tous les `*.vercel.app`, les
 *     domaines clients personnalisés ajoutés depuis `/admin`, et NOWPayments ;
 *   - `frame-ancestors` : `'self'` en production (anti-clickjacking tout en
 *     autorisant `/live-demos/*`), élargi hors production pour les aperçus.
 */
// En développement, React compile son JSX à la volée avec `eval()` : sans
// `'unsafe-eval'` la CSP bloque le runtime, l'hydratation échoue et les
// composants animés restent invisibles (opacité initiale 0 de Framer Motion).
// On l'autorise donc uniquement hors production — la CSP déployée reste stricte.
const isDev = process.env.NODE_ENV !== "production";

const CSP_DIRECTIVES = [
  "default-src 'self'",
  isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://va.vercel-scripts.com https://www.googletagmanager.com"
    : "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com https://www.googletagmanager.com",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://vitals.vercel-insights.com https://va.vercel-scripts.com https://api.nowpayments.io https://api-sandbox.nowpayments.io https://api.openai.com https://*.openai.azure.com https://openrouter.ai https://api.indexnow.org https://www.google-analytics.com https://*.ingest.sentry.io https://*.ingest.de.sentry.io",
  "frame-src 'self' https:",
  isProduction
    ? "frame-ancestors 'self'"
    : "frame-ancestors 'self' https: http:",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "media-src 'self' data: blob: https:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
];

const SECURITY_HEADERS = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  ...(isProduction
    ? [{ key: "X-Frame-Options", value: "SAMEORIGIN" }]
    : []),
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: [
      "accelerometer=()",
      "autoplay=(self)",
      "camera=()",
      "display-capture=()",
      "encrypted-media=(self)",
      "fullscreen=*",
      "geolocation=()",
      "gyroscope=()",
      "magnetometer=()",
      "microphone=()",
      "midi=()",
      "payment=()",
      "picture-in-picture=(self)",
      "publickey-credentials-get=()",
      "screen-wake-lock=()",
      "sync-xhr=()",
      "usb=()",
      "xr-spatial-tracking=()",
    ].join(", "),
  },
  {
    key: "Content-Security-Policy",
    value: CSP_DIRECTIVES.join("; "),
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
];

const nextConfig: NextConfig = {
  // Hébergement classique (Docker/VPS/Railway…) : produire un serveur
  // autonome (`node .next/standalone/server.js`) quand le build est lancé
  // avec `STANDALONE_OUTPUT=1` (voir Dockerfile). Sans cette variable — cas
  // de Vercel et de la CI — la configuration reste exactement celle d'avant.
  ...(process.env.STANDALONE_OUTPUT === "1"
    ? { output: "standalone" as const }
    : {}),
  // Hôtes autorisés à charger les ressources du serveur de développement.
  // `*.e2b.app` couvre l'aperçu Arena, `localhost`/`127.0.0.1` le poste local :
  // sans ces entrées, Next bloque `/_next/hmr` en cross-origin, le runtime
  // client ne démarre pas et les pages restent figées sans hydratation.
  allowedDevOrigins: ["*.e2b.app", "localhost", "127.0.0.1", "*.localhost"],
  poweredByHeader: false,
  images: {
    // Liste fermée : voir src/lib/image-source.ts. Aucun joker global — avec
    // `hostname: "**"`, /_next/image devient un proxy d'images ouvert qui
    // travaille pour le compte de n'importe qui, aux frais du déploiement.
    remotePatterns: OPTIMIZED_IMAGE_HOSTS.map((hostname) => ({
      protocol: "https" as const,
      hostname,
    })),
    // Captures locales servies avec un hash anti-cache (`?v=…`) : autorise
    // l'optimisation Next (srcset retina) malgré la query string.
    localPatterns: [
      // Photos importées depuis /admin/media et servies depuis PostgreSQL.
      { pathname: "/api/media/**" },
      // Full-width hero and shared editorial imagery.
      { pathname: "/visuals/**" },
      { pathname: "/previews/**" },
      { pathname: "/guide-crypto/**" },
      // Avatar Einstein du assistant flottant (src/components/site-chatbot.tsx).
      { pathname: "/chatbot/**" },
      // Visuels locaux des cartes cadeaux et codes du catalogue numérique.
      { pathname: "/digital-products/**" },
      // Jaquettes de jeux de la vitrine `/codes` (portrait 600×900).
      // Sans cette entrée, `next/image` refuse l'optimisation et la carte
      // renvoie une erreur 500 au lieu d'afficher la jaquette.
      { pathname: "/game-covers/**" },
      // Jaquettes générées servies par l'API `/api/covers/[slug]` (repli
      // des fiches sans visuel officiel). Même mécanisme que /api/media :
      // l'image est rasterisée côté serveur puis mise en cache en base.
      { pathname: "/api/covers/**" },
    ],
    // Qualités utilisées par les visuels (bannière, guide crypto, cartes
    // boutique/démos, vignettes Mini App /tg). 85 était demandé par plusieurs
    // `<Image quality={85}>` sans être déclaré : Next servait la qualité par
    // défaut en le signalant à chaque rendu.
    qualities: [70, 75, 80, 85, 88, 90],
    // Les visuels changent rarement (captures de projets, jaquettes) mais
    // étaient ré-optimisés au moins une fois par jour en production
    // (`max-age=14400` par défaut) : temps de génération variable et TTFB
    // d'image instable sur les pages de catalogue. 31 jours est la valeur
    // maximale supportée par Next : chaque image reste immuable tant que le
    // fichier source ne change pas de nom (les uploads passent par
    // `/api/media` avec un hash anti-cache).
    minimumCacheTTL: 2678400,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
      {
        // Mini App Telegram (`/tg`) : la SEULE route qui charge le SDK
        // officiel (`https://telegram.org/js/telegram-web-app.js`) et qui
        // accepte d'être embarquée par le client Telegram Web
        // (web.telegram.org affiche les Mini Apps dans une <iframe>).
        // Déclarée APRÈS la règle globale : Next applique la dernière valeur
        // d'un même en-tête. Quand `frame-ancestors` est présent, les
        // navigateurs ignorent `X-Frame-Options` (CSP niveau 2) — le reste du
        // site garde donc son anti-clickjacking `'self'` inchangé.
        source: TELEGRAM_MINI_APP_PATH,
        headers: [{ key: "Content-Security-Policy", value: telegramMiniAppCsp(CSP_DIRECTIVES) }],
      },
      {
        // Démos HTML autonomes servies depuis `public/live-demos/` : ce sont
        // des aperçus embarqués en iframe même origine (voir
        // `src/components/live-site-frames.tsx`), pas des pages éditoriales.
        // Le document porte déjà `<meta name="robots" content="noindex">` ;
        // cet en-tête le confirme au niveau HTTP (X-Robots-Tag est prioritaire
        // et reste lisible même si le HTML est mis en cache ou transformé).
        // La fiche éditoriale `/demos/<slug>` reste indexable et canonicalisée.
        // Audit SEO/GEO 2026-11-01, point A13.
        source: "/live-demos/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, follow" }],
      },
    ];
  },
  // Webhook du bot Telegram : l'URL canonique demandée par Telegram est
  // `/api/telegram-webhook` (voir installTelegramWebhook) ; le gestionnaire
  // réel vit dans `src/app/api/telegram/webhook/route.ts`. La rewrite
  // préserve aussi les installations existantes déjà pointées sur l'ancien
  // chemin — un seul et même handler, deux URL équivalentes.
  async rewrites() {
    return [
      { source: "/api/telegram-webhook", destination: "/api/telegram/webhook" },
    ];
  },
  async redirects() {
    return [
      // Anciens alias de langue : ils rejoignent une URL explicitement
      // localisée, quelle que soit la langue par défaut choisie dans l'admin.
      // La canonique de la langue par défaut reste le chemin propre.
      { source: "/ar", destination: "/?lang=ar", permanent: false },
      { source: "/ar/:path+", destination: "/:path*?lang=ar", permanent: false },
      { source: "/en", destination: "/?lang=en", permanent: false },
      { source: "/en/:path+", destination: "/:path*?lang=en", permanent: false },
      // Alias conviviaux vers les pages Applications & Produits numériques.
      // Permanents (301) : ces alias sont stables, la consolidation SEO est
      // donc souhaitable.
      { source: "/applications", destination: "/apps", permanent: true },
      { source: "/nos-applications", destination: "/apps", permanent: true },
      { source: "/produits", destination: "/products", permanent: true },
      { source: "/nos-produits", destination: "/products", permanent: true },
      { source: "/logiciels", destination: "/products", permanent: true },
      // Slugs d'articles historiques en français → slugs anglais descriptifs.
      // Le site vise un public arabe/anglais : un slug français n'aide ni la
      // compréhension ni le partage. Redirections 301 pour ne perdre aucun
      // lien ni signal déjà acquis.
      {
        source: "/blog/prix-site-web-libye-2026",
        destination: "/blog/website-cost-libya-2026",
        permanent: true,
      },
      {
        source: "/blog/choisir-agence-web-tripoli",
        destination: "/blog/choose-web-agency-tripoli",
        permanent: true,
      },
      {
        source: "/blog/lancer-boutique-en-ligne-libye",
        destination: "/blog/launch-online-store-libya",
        permanent: true,
      },
      {
        source: "/blog/apparaitre-dans-chatgpt-google-ai-libye",
        destination: "/blog/get-cited-by-chatgpt-google-ai",
        permanent: true,
      },
      {
        source: "/blog/site-web-clinique-tripoli",
        destination: "/blog/clinic-website-booking-tripoli",
        permanent: true,
      },
    ];
  },
};

// Sentry — l'enveloppe de build n'est activée que si Sentry est réellement
// utilisé (DSN présent) ou si l'upload des source maps est configuré.
//
// - Sans DSN : configuration nue, build strictement identique à l'état
//   précédent, aucun paquet Sentry dans le serveur.
// - Avec DSN : `withSentryConfig` active l'instrumentation de build et
//   inclut les fichiers de tracing manquants (`server-runtime-injection`).
// - Upload des source maps seulement si jeton + organisation + projet.
//   (Commentaires en `//` volontairement : les motifs `/**` des globs
//   d'images trompent le nettoyeur de commentaires de certains tests.)
const sentryUploadEnabled = Boolean(
  process.env.SENTRY_AUTH_TOKEN &&
    process.env.SENTRY_ORG &&
    process.env.SENTRY_PROJECT,
);
const sentryBuildEnabled = Boolean(
  process.env.SENTRY_DSN ||
    process.env.NEXT_PUBLIC_SENTRY_DSN ||
    sentryUploadEnabled,
);

export default sentryBuildEnabled
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      silent: true,
      widenClientFileUpload: false,
      sourcemaps: { disable: !sentryUploadEnabled },
    })
  : nextConfig;
