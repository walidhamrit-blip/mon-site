import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  poweredByHeader: false,
  // Le dépôt mon-site contient aussi un lockfile à sa racine : sans cette
  // racine explicite, Turbopack remonte au dépôt parent et embarque les
  // fichiers du site principal (src/proxy.ts, instrumentation.ts…).
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
