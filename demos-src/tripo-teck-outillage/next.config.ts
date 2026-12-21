import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
