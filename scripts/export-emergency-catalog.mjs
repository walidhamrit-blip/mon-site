#!/usr/bin/env node
/**
 * Régénère le snapshot du catalogue statique de secours
 * (`src/lib/emergency-catalog.json`).
 *
 * Deux sources, jamais de fabrication :
 *
 *  1. Par défaut — l'API PUBLIQUE du site en mode normal
 *     (`GET /api/digital/products`, aucune donnée interne) :
 *       npm run catalog:export-static
 *       BASE_URL=https://nokhba.net.ly npm run catalog:export-static
 *     C'est cette source qui capture le catalogue réel servi aux
 *     visiteurs (fournisseur + surcharges admin + prix alignés), tel
 *     qu'il est publié quand Neon fonctionne. À lancer PENDANT que le
 *     mode normal est sain, avant d'activer le mode secours.
 *
 *  2. `--seed` — les fiches par défaut codées en dur dans le dépôt
 *     (`src/lib/digital-seed.ts`, le repli historique sans base) :
 *       node scripts/export-emergency-catalog.mjs --seed
 *     Utile en CI/locale et pour le snapshot versionné initial.
 *
 * Garde-fou : si le résultat est vide ou inexploitable, le script échoue
 * (code 1) SANS écraser le snapshot existant. Un snapshot vide livré en
 * production afficherait « aucun produit » au lieu de l'ancien catalogue.
 *
 * Options : `--out <chemin>` (défaut : src/lib/emergency-catalog.json).
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const { sanitizeEmergencyCatalog } = await import("../src/lib/emergency-static-core.ts");

const args = process.argv.slice(2);
const useSeed = args.includes("--seed");
const outIndex = args.indexOf("--out");
const outArg = outIndex >= 0 ? args[outIndex + 1] : undefined;
if (outIndex >= 0 && !outArg) {
  console.error("[export-static] --out requiert un chemin.");
  process.exit(2);
}

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const outPath = outArg
  ? resolve(outArg)
  : join(repoRoot, "src/lib/emergency-catalog.json");

const generatedAt = new Date().toISOString();
let products;
let source;

if (useSeed) {
  const { defaultDigitalProducts } = await import("../src/lib/digital-seed.ts");
  products = defaultDigitalProducts;
  source = "seed-defaults";
} else {
  const base = (process.env.BASE_URL || "https://nokhba.net.ly").replace(/\/+$/, "");
  const url = `${base}/api/digital/products`;
  let response;
  try {
    response = await fetch(url, { headers: { accept: "application/json" } });
  } catch (error) {
    console.error(
      `[export-static] API publique injoignable (${url}) : ${error instanceof Error ? error.message : error}`,
    );
    console.error("[export-static] Snapshot existant INCHANGÉ. Relancez avec --seed pour les fiches codées en dur.");
    process.exit(1);
  }
  if (!response.ok) {
    console.error(`[export-static] ${url} a répondu HTTP ${response.status}. Snapshot existant INCHANGÉ.`);
    process.exit(1);
  }
  const payload = await response.json();
  // L'API publique ne renvoie que les montants disponibles
  // (`.filter((d) => d.available)` côté route) SANS répéter le champ
  // `available` dans sa réponse : un montant présent dans la réponse API
  // est donc disponible par contrat. On le matérialise explicitement pour
  // que le snapshot ne les marque pas tous indisponibles, tout en
  // respectant un `available: false` explicite si l'API évolue.
  products = (payload.products ?? []).map((product) => ({
    ...product,
    denominations: (product.denominations ?? []).map((denomination) => ({
      ...denomination,
      available: denomination.available ?? true,
    })),
  }));
  source = "public-api";
}

const snapshot = sanitizeEmergencyCatalog({ version: 1, generatedAt, source, products });

if (snapshot.products.length === 0) {
  console.error("[export-static] Aucune fiche publique exploitable : snapshot existant INCHANGÉ.");
  process.exit(1);
}

writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
console.log(
  `[export-static] ${snapshot.products.length} fiches publiques écrites dans ${outPath} (source: ${source}, généré le ${generatedAt}).`,
);
console.log("[export-static] Pensez à relire le diff puis à committer le snapshot régénéré.");
