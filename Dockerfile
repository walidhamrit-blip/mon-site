# ─── Hébergement classique (Docker / VPS / Railway / Fly.io…) ───────────────
# Image du serveur Next.js autonome (`output: "standalone"`, activé par
# `STANDALONE_OUTPUT=1` dans next.config.ts) : un seul processus Node,
# aucun service serverless, donc un coût fixe et prévisible.
# Voir docs/hebergement-hors-vercel.md pour le mode d'emploi complet.
#
# Variables `NEXT_PUBLIC_*` : elles sont figées au BUILD. Si vous en utilisez
# (ex. NEXT_PUBLIC_SENTRY_DSN), transmettez-les en arguments de build :
#   docker build --build-arg NEXT_PUBLIC_SENTRY_DSN=… .
# Les autres variables (DATABASE_URL, CRON_SECRET, clés API…) sont lues au
# DÉMARRAGE : passez-les par l'environnement du conteneur, jamais en build.

FROM node:22-alpine AS base
RUN apk add --no-cache libc6-compat

# ─── Dépendances (complètes : le build utilise Tailwind, TypeScript…) ───────
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ─── Build ───────────────────────────────────────────────────────────────────
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# À déclarer seulement si des variables NEXT_PUBLIC_* sont réellement posées
# sur l'hébergeur (voir l'en-tête) ; vides sinon, sans effet.
ARG NEXT_PUBLIC_SITE_URL=
ARG NEXT_PUBLIC_SENTRY_DSN=
RUN STANDALONE_OUTPUT=1 npm run build

# ─── Runtime : uniquement le serveur autonome + les fichiers statiques ──────
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
# `/api/health` répond 200 seulement si la base répond (mode public) :
# le conteneur est « unhealthy » tant que DATABASE_URL est absente/incorrecte.
HEALTHCHECK --interval=60s --timeout=10s --start-period=40s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/api/health" || exit 1
CMD ["node", "server.js"]
