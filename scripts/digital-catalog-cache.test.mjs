#!/usr/bin/env node
/**
 * Garde-fou de cache : le catalogue digital est pré-généré au build.
 *
 * Incident réel (24/10/2026) : une fiche passée en « disponible » dans
 * l'admin restait affichée « bientôt disponible », sans bouton d'achat,
 * parce que `saveDigitalProduct` ne revalidait que `/codes` — jamais
 * `/codes/<slug>`. Ces tests vérifient le câblage de la revalidation et la
 * fenêtre de revalidation des pages publiques, sans dépendre de Next.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findDigitalProductBySlug } from "../src/lib/digital-product-identity.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

function read(relativePath) {
  return readFileSync(`${root}/${relativePath}`, "utf8");
}

/** Retire commentaires et espaces pour ne comparer que le code exécuté. */
function code(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");
}

/** Extrait le corps d'une fonction exportée async, quel que soit son style. */
function bodyOf(source, functionName) {
  const flat = code(source);
  const start = flat.indexOf(`export async function ${functionName}`);
  assert.notEqual(start, -1, `fonction ${functionName} introuvable`);
  const nextExport = flat.indexOf("export ", start + 1);
  return flat.slice(start, nextExport === -1 ? flat.length : nextExport);
}

const actions = read("src/app/admin/actions.ts");
const productPage = read("src/app/(site)/codes/[slug]/page.tsx");
const catalogPage = read("src/app/(site)/codes/page.tsx");

test("enregistrer une fiche revalide /codes ET les fiches /codes/<slug>", () => {
  const body = bodyOf(actions, "saveDigitalProduct");
  assert.match(
    body,
    /revalidatePath\("\/codes", "layout"\)/,
    "/codes doit être revalidé en « layout » pour couvrir /codes/<slug>",
  );
  assert.match(
    body,
    /revalidatePath\(`\/codes\/\$\{parsed\.data\.slug\}`\)/,
    "la fiche modifiée doit être revalidée explicitement",
  );
});

test("supprimer une fiche revalide aussi les fiches /codes/<slug>", () => {
  const body = bodyOf(actions, "deleteDigitalProductAction");
  assert.match(body, /revalidatePath\("\/codes", "layout"\)/);
});

test("la fiche produit est rendue par requête (langue d'URL + fraîcheur)", () => {
  // A08 : la fiche lit la langue de l'URL via le layout/proxy ; elle ne peut
  // plus être SSG/ISR. Le rendu dynamique garde aussi le catalogue à jour.
  assert.match(code(productPage), /export const dynamic = "force-dynamic";/);
  assert.doesNotMatch(code(productPage), /export const revalidate = 60;/);
  assert.doesNotMatch(code(productPage), /export async function generateStaticParams/);
});

test("la liste n'est jamais pré-générée avec le catalogue de repli", () => {
  // Panne vécue : pré-rendue au build (où le fournisseur est volontairement
  // ignoré), `/codes` servait 10 fiches de repli au lieu des 280 du
  // fournisseur jusqu'à la prochaine revalidation. Rendu par requête désormais.
  assert.match(code(catalogPage), /export const dynamic = "force-dynamic";/);
  assert.doesNotMatch(code(catalogPage), /export const revalidate = 60;/);
});

const scratchRoot = join(root, ".scratch");
mkdirSync(scratchRoot, { recursive: true });
const identityOutDir = mkdtempSync(join(scratchRoot, "digital-catalog-identity-"));
test.after(() => rmSync(identityOutDir, { recursive: true, force: true }));

const aliasPlugin = {
  name: "alias-at-src",
  setup(builder) {
    builder.onResolve({ filter: /^@\// }, (args) => {
      const base = join(root, "src", args.path.slice(2));
      const found = [base, `${base}.ts`, `${base}.tsx`].find(
        (path) => existsSync(path) && statSync(path).isFile(),
      );
      return { path: found ?? base };
    });
  },
};

const overridesBundle = join(identityOutDir, "digital-overrides-core.mjs");
await build({
  entryPoints: [join(root, "src/lib/digital-overrides-core.ts")],
  outfile: overridesBundle,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  packages: "external",
  plugins: [aliasPlugin],
  logLevel: "silent",
});
const { applyDigitalOverrides, EMPTY_DIGITAL_OVERRIDES_STATE } = await import(
  pathToFileURL(overridesBundle).href
);

const duplicateIdProducts = [
  {
    id: "fzr-gamekey-prey_latam_instant_use",
    slug: "fzr-gamekey-prey-instant-use",
    status: "available",
    sortOrder: 0,
    denominations: [],
  },
  {
    id: "fzr-gamekey-prey_latam_instant_use",
    slug: "fzr-gamekey-prey-instant-use-latam",
    status: "available",
    sortOrder: 1,
    denominations: [],
  },
];

test("deux fiches ayant le même ID restent distinctes en grille et résolubles par slug", () => {
  const publicProducts = applyDigitalOverrides(
    duplicateIdProducts,
    EMPTY_DIGITAL_OVERRIDES_STATE,
  );

  assert.equal(publicProducts.length, 2);
  assert.deepEqual(publicProducts.map((product) => product.id), [
    "fzr-gamekey-prey_latam_instant_use",
    "fzr-gamekey-prey_latam_instant_use",
  ]);
  assert.deepEqual(publicProducts.map((product) => product.slug), [
    "fzr-gamekey-prey-instant-use",
    "fzr-gamekey-prey-instant-use-latam",
  ]);
  assert.equal(new Set(publicProducts.map((product) => product.slug)).size, 2);

  assert.match(read("src/components/digital-catalog.tsx"), /<CardShell key=\{product\.slug\}/);
  assert.equal(
    findDigitalProductBySlug(publicProducts, "fzr-gamekey-prey-instant-use"),
    publicProducts[0],
  );
  assert.equal(
    findDigitalProductBySlug(publicProducts, "fzr-gamekey-prey-instant-use-latam"),
    publicProducts[1],
  );
  assert.equal(
    findDigitalProductBySlug(publicProducts, "fzr-gamekey-prey_latam_instant_use"),
    null,
  );

  assert.match(read("src/lib/digital-store.ts"), /findDigitalProductBySlug\(catalog, slug\)/);
  assert.match(productPage, /findDigitalProductBySlug\(products, slug\)/);
});
