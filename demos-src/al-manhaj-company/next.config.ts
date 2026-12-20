import type { NextConfig } from "next";

// Build stamp : mêmes valeurs pour toutes les pages d'un même build.
const buildStamp = {
  BUILD_SHA: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
  BUILD_ENV: process.env.VERCEL_ENV ?? "dev",
  BUILD_TIME: new Date().toISOString(),
};

const nextConfig: NextConfig = {
  env: buildStamp,
  // Vitrine statique (Cloudflare Pages) : plus de base ni d'API.
  output: "export",
  images: { unoptimized: true },
  poweredByHeader: false,
  // Le dépôt parent (mon-site) contient aussi un lockfile : on épingle la
  // racine Turbopack sur ce dossier pour éviter d'embarquer ses fichiers.
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
