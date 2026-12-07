#!/usr/bin/env node
/**
 * Publie la COPIE PUBLIQUE du catalogue FazerCards.
 *
 *   npm run catalog:publish                 # depuis la vitrine de production
 *   npm run catalog:publish -- --from=FILE  # depuis un export (ex. réponse
 *                                           #   de /api/fazercards/catalog)
 *   npm run catalog:publish -- --dry-run    # vérifie sans écrire
 *
 * Pourquoi ce script existe : la clé FazerCards n'existe QU'EN PRODUCTION.
 * Preview a besoin d'afficher le même catalogue sans cette clé — et sans
 * jamais approcher d'une transaction réelle. Ce script produit l'artefact
 * public versionné (`public/catalog/fazercards-public-catalog.json`) lu par
 * Preview, et utilisable comme filet si la synchronisation live échoue.
 *
 * Garanties :
 *   1. SEULS des champs publics sont écrits (projection en liste blanche via
 *      `toPublicCatalogArtifact` / `artifactFromProductionPayload`) ;
 *   2. le script REFUSE d'écrire un artefact qui contient un champ interne
 *      (coût fournisseur, `offer_id`, clé, jeton…) ;
 *   3. il n'écrit jamais de secret, ne touche à aucune base, ne déclenche
 *      aucun achat ;
 *   4. il imprime un résumé vérifiable (fiches, familles, plateformes, date).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const fromArg = args.find((arg) => arg.startsWith("--from="));
const fromFile = fromArg ? fromArg.slice("--from=".length) : null;
const target = join(root, "public", "catalog", "fazercards-public-catalog.json");
/**
 * Origine par défaut : lue dans la source de vérité du domaine
 * (`src/lib/site-identity.ts`) — le domaine n'est jamais réécrit ailleurs.
 */
async function defaultOrigin() {
  const outdir = join(root, ".scratch", "catalog-publish");
  mkdirSync(outdir, { recursive: true });
  const outfile = join(outdir, "site-identity.cjs");
  await build({
    entryPoints: [join(root, "src", "lib", "site-identity.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "cjs",
    packages: "external",
    logLevel: "error",
  });
  const { createRequire } = await import("node:module");
  return createRequire(import.meta.url)(outfile).resolveSiteOrigin();
}

/**
 * Les modules du noyau sont en TypeScript pur (aucun import Next) : on les
 * bundle avec esbuild, comme les autres tests du dépôt, sans installer de
 * runtime supplémentaire.
 */
async function loadCore() {
  const outdir = join(root, ".scratch", "catalog-publish");
  mkdirSync(outdir, { recursive: true });
  const outfile = join(outdir, "public-catalog-core.cjs");
  await build({
    entryPoints: [join(root, "src", "lib", "public-catalog-core.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "cjs",
    packages: "external",
    logLevel: "error",
  });
  const { createRequire } = await import("node:module");
  return createRequire(import.meta.url)(outfile);
}

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}

/** Refuse tout artefact qui contiendrait un champ interdit. */
function assertNoInternalFields(core, artifact) {
  const serialized = JSON.stringify(artifact);
  const leaks = core.PUBLIC_CATALOG_FORBIDDEN_KEYS.filter((key) =>
    serialized.includes(`"${key}"`),
  );
  if (leaks.length > 0) {
    fail(`artefact refusé : champ(s) interne(s) détecté(s) → ${leaks.join(", ")}`);
  }
}

async function main() {
  const core = await loadCore();
  const sourceUrl =
    process.env.PUBLIC_CATALOG_SOURCE_URL?.trim() ||
    `${await defaultOrigin()}/api/fazercards/catalog`;

  let payload;
  let origin;
  if (fromFile) {
    origin = `fichier ${fromFile}`;
    try {
      payload = JSON.parse(readFileSync(fromFile, "utf8"));
    } catch (error) {
      fail(`lecture impossible de ${fromFile} : ${error.message}`);
    }
  } else {
    if (!/^https:\/\//i.test(sourceUrl)) {
      fail(`source non HTTPS refusée : ${sourceUrl}`);
    }
    origin = sourceUrl;
    console.log(`→ lecture du catalogue public : ${sourceUrl}`);
    let response;
    try {
      response = await fetch(sourceUrl, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      fail(
        `production injoignable (${error.message}). Relancer avec --from=<export.json> si nécessaire.`,
      );
    }
    if (!response.ok) fail(`la vitrine a répondu HTTP ${response.status}`);
    payload = await response.json();
  }

  const artifact = core.artifactFromProductionPayload(payload);
  if (!artifact) {
    fail(
      "réponse inexploitable : champ `ok` absent, aucune fiche vendable, ou champ interne détecté dans la source.",
    );
  }
  assertNoInternalFields(core, artifact);

  const kinds = artifact.products.reduce((acc, product) => {
    acc[product.kind] = (acc[product.kind] ?? 0) + 1;
    return acc;
  }, {});
  const platforms = new Set(artifact.products.map((product) => product.platform)).size;
  const denominations = artifact.products.reduce(
    (sum, product) => sum + product.denominations.length,
    0,
  );

  console.log("");
  console.log(`  source        : ${origin}`);
  console.log(`  généré le     : ${artifact.generatedAt}`);
  console.log(`  fiches        : ${artifact.products.length}`);
  console.log(`  montants      : ${denominations}`);
  console.log(`  plateformes   : ${platforms}`);
  console.log(`  familles      : ${Object.entries(kinds).map(([k, v]) => `${k}=${v}`).join(" ")}`);
  if (artifact.syncErrors?.length) {
    console.log(`  erreurs sync  : ${artifact.syncErrors.length}`);
    for (const error of artifact.syncErrors.slice(0, 10)) console.log(`    • ${error}`);
  }

  if (artifact.products.length < 50) {
    console.warn(
      `\n⚠️  Seulement ${artifact.products.length} fiches : la synchronisation de production est probablement partielle (budget de temps). Relancer plus tard plutôt que publier une copie tronquée.`,
    );
  }

  if (dryRun) {
    console.log("\n(--dry-run : aucun fichier écrit)");
    return;
  }

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
  console.log(`\n✔ copie publique écrite : ${target}`);
  console.log("  Relire le diff avant de committer : il doit ne contenir que des champs publics.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
