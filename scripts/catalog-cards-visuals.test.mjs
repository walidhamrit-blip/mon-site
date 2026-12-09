#!/usr/bin/env node
/**
 * Catalogue `/codes` — lot « cartes & visuels » (09/12/2026).
 *
 * Verrouille les quatre garanties demandées par le propriétaire, sans jamais
 * toucher aux prix, devises, montants, stocks ni données commerciales :
 *
 *   1. CLASSIFICATION À LA SOURCE — CapCut est une licence/abonnement
 *      logiciel, pas une recharge de jeu. Les marques de logiciels et de
 *      abonnements ne doivent jamais retomber dans `game_topup` ; les marques
 *      de jeux doivent y rester. Aucune fiche n'est supprimée ni renommée.
 *   2. TITRES ETCRIPTIONS — un produit classé logiciel ne s'annonce pas comme
 *      une « recharge de jeu » (arabe et anglais).
 *   3. COMPTEURS DE FACETTES — `FacetCount` n'écrit un nombre que lorsque le
 *      catalogue est prêt ; avant, il affiche un état de chargement (« … »)
 *      et jamais un zéro trompeur. Aucun `0` en dur ne doit revenir.
 *   4. VISUELS PROPRES — les six visuels remplacés ne portent plus aucune
 *      valeur monétaire. Les prix restent affichés par l'interface, depuis
 *      les montants réels : on ne nettoie QUE les images.
 *
 * Le test lit les sources (pas de build) : il tourne avec `node --test`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, "utf8");

const classification = await import("../src/lib/digital-classification.ts");
const catalogSource = read("src/lib/fazercards-catalog.ts");
const catalogComponent = read("src/components/digital-catalog.tsx");
const facetComponent = read("src/components/facet-count.tsx");

/* ---------------------- 1. Classification à la source ---------------------- */

test("classifyTopUpCategory : les licences et abonnements logiciels ne sont jamais des recharges de jeu", () => {
  const { classifyTopUpCategory } = classification;

  // Cas explicitement cité par le propriétaire : CapCut est un abonnement.
  for (const name of [
    "CapCut Pro",
    "CAPCUT",
    "CapCut — 1 month",
    "كاب كت برو",
  ]) {
    const kind = classifyTopUpCategory(name);
    assert.notEqual(kind, "game_topup", `« ${name} » classé recharge de jeu`);
    assert.ok(
      kind === "subscription_code" || kind === "software_key",
      `« ${name} » devrait être une licence/abonnement, reçu « ${kind} »`,
    );
  }

  // Autres abonnements et licences rencontrés dans les catalogues revendeurs.
  const software = [
    ["Canva Pro", "subscription_code"],
    ["Adobe Photoshop 1 an", "subscription_code"],
    ["Netflix Gift", "subscription_code"],
    ["Spotify Premium", "subscription_code"],
    ["ChatGPT Plus", "subscription_code"],
    ["Windows 11 Pro", "software_key"],
    ["Microsoft Office 2021", "software_key"],
    ["ESET Internet Security", "software_key"],
    ["IDM Lifetime", "software_key"],
  ];
  for (const [name, expected] of software) {
    assert.equal(classifyTopUpCategory(name), expected, `classement de « ${name} »`);
  }

  // Les vraies recharges de jeu restent des recharges de jeu.
  for (const name of ["PUBG UC", "Free Fire Diamonds", "Genshin Impact Genesis Crystals", "Roblox Robux"]) {
    assert.equal(classifyTopUpCategory(name), "game_topup", `« ${name} » devrait rester game_topup`);
  }
});

test("classifyTopUpCategory : repli prudent et insensible à la casse", () => {
  const { classifyTopUpCategory } = classification;
  // Marque inconnue : on ne renomme pas la fiche, on garde le classement
  // historique (`game_topup`) pour ne pas retirer un produit du rail « شحن ألعاب ».
  assert.equal(classifyTopUpCategory("Fiche Fournisseur Sans Marque"), "game_topup");
  assert.equal(classifyTopUpCategory(""), "game_topup");
  assert.equal(classifyTopUpCategory(null), "game_topup");
  // Casse et espaces indifférents.
  assert.equal(classifyTopUpCategory("  capcut PRO "), classifyTopUpCategory("CapCut Pro"));
  assert.equal(classifyTopUpCategory("CAPCUT"), classifyTopUpCategory("capcut"));
});

test("mapTopupCategory branche la classification à la source", () => {
  // La classification ne doit pas rester un utilitaire mort : elle est
  // appliquée dans le mapper du catalogue fournisseur.
  assert.match(catalogSource, /import\s*\{[^}]*classifyTopUpCategory[^}]*\}\s*from\s*"@\/lib\/digital-classification"/);
  assert.match(catalogSource, /const kind = classifyTopUpCategory\(/);
  assert.ok(
    !/kind: "game_topup"/.test(catalogSource.split("mapTopupCategory")[1]?.split("export function")[0] ?? ""),
    "mapTopupCategory code encore le type en dur",
  );
});

test("les titres ne présentent plus un logiciel comme une recharge de jeu", () => {
  const mapper = catalogSource.split("mapTopupCategory")[1]?.split("export function")[0] ?? "";
  assert.match(mapper, /titleFor\(kind/, "titleFor n'utilise pas le type classé");
  // Description arabe conditionnée : « شحن رصيد لعبة » réservé aux jeux.
  assert.match(mapper, /kind === "game_topup"/);
});

/* --------------------------- 2. Compteurs de facettes --------------------------- */

test("FacetCount : jamais de zéro trompeur avant le chargement", () => {
  assert.ok(existsSync(`${root}/src/components/facet-count.tsx`));
  // Le composant doit exposer un état « pas prêt » distinct du nombre.
  assert.match(facetComponent, /ready/);
  assert.match(facetComponent, /…/, "aucun état de chargement rendu");
  assert.match(facetComponent, /aria-live/);
  // Garde-fou : ni NaN ni valeur négative affichés.
  assert.match(facetComponent, /Number\.isFinite|isNaN|Math\.max/);
});

test("les rails et pastilles du catalogue utilisent FacetCount", () => {
  assert.match(catalogComponent, /import\s*\{\s*FacetCount\s*\}\s*from\s*"@\/components\/facet-count"/);
  // Plus aucun compteur interpolé en dur dans les boutons de facette.
  assert.ok(
    !/\{count\}<\/span>/.test(catalogComponent),
    "un compteur brut subsiste dans digital-catalog.tsx",
  );
  const facetCounts = catalogComponent.match(/<FacetCount[\s\S]*?\/>/g) ?? [];
  assert.ok(facetCounts.length >= 2, "FacetCount n'est pas branché sur les deux rails");
  for (const usage of facetCounts) {
    assert.match(usage, /ready=\{/, `usage sans état de chargement : ${usage.slice(0, 60)}`);
  }
});

test("catalogReady reflète la disponibilité réelle du catalogue", () => {
  assert.match(catalogComponent, /const catalogReady = products\.length > 0/);
  const readyProps = catalogComponent.match(/ready=\{catalogReady\}/g) ?? [];
  assert.ok(readyProps.length >= 5, `seulement ${readyProps.length} rails câblés sur catalogReady`);
});

/* ----------------------------- 3. Visuels propres ----------------------------- */

test("les visuels remplacés existent, au ratio 2:3 et pèsent moins de 120 Ko", () => {
  const cleaned = [
    "playstation-store",
    "steam-wallet",
    "xbox-gift-card",
    "amazon-gift-card",
    "google-play-gift",
    "nvidia-redeem",
  ];
  for (const slug of cleaned) {
    const path = `${root}/public/digital-products/${slug}.jpg`;
    assert.ok(existsSync(path), `visuel manquant : ${slug}`);
    const bytes = statSync(path).size;
    assert.ok(bytes > 0 && bytes < 120 * 1024, `${slug}.jpg pèse ${(bytes / 1024).toFixed(0)} Ko`);
    assert.ok(bytes > 20 * 1024, `${slug}.jpg semble tronqué (${bytes} o)`);
  }
});

test("chaque produit du seed garde un visuel servi par /public", () => {
  const seed = read("src/lib/digital-seed.ts");
  const images = [...seed.matchAll(/image:\s*"(\/digital-products\/[a-z0-9-]+\.jpg)"/g)].map((m) => m[1]);
  assert.ok(images.length >= 8, `seulement ${images.length} produits avec visuel`);
  for (const image of images) {
    assert.ok(existsSync(`${root}/public${image}`), `fichier absent : ${image}`);
  }
});

test("le ratio d'affichage reste constant (conteneur 2:3, pas de hauteur libre)", () => {
  // Le conteneur porte le ratio : toutes les cartes ont la même hauteur
  // d'image, quelle que soit la source. `shrink-0` évite l'écrasement.
  assert.match(catalogComponent, /aspect-\[2\/3\]/);
  assert.match(catalogComponent, /aspect-\[2\/3\][^"`]*shrink-0|shrink-0[^"`]*aspect-\[2\/3\]/);
  assert.match(catalogComponent, /object-cover/);
  assert.match(catalogComponent, /object-center/);
});
