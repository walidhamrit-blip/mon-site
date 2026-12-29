import { test, after } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const temp = mkdtempSync(join(tmpdir(), "digital-categories-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const outfile = join(temp, "test.cjs");
await build({
  stdin: {
    contents: `export * from "./src/lib/digital-categories";
      export { generateMetadata, default as Page } from "./src/app/(site)/codes/category/[kind]/page";
      import { renderToStaticMarkup as render } from "react-dom/server";
      import { createElement } from "react";
      import { I18nProvider } from "./src/lib/i18n";
      import { SiteProvider } from "./src/components/site-provider";
      export function renderToStaticMarkup(node) {
        const config = globalThis.__categoryConfig || {url:"https://store.example", market:null, appearance:{primaryLocale:globalThis.__categoryLocale || "en"}, phone:"", whatsapp:"218913442640"};
        return render(createElement(I18nProvider, {defaultLocale: globalThis.__renderLocale || globalThis.__categoryLocale || "en"},
          createElement(SiteProvider, {config, content:{}}, node)));
      }`,
    resolveDir: process.cwd(),
  },
  outfile, bundle: true, platform: "node", format: "cjs", jsx: "automatic",
  plugins: [{ name: "category-fixtures", setup(builder) {
    builder.onResolve({ filter: /^(next\/link|next\/navigation|@\/lib\/store|@\/lib\/digital-store|@\/lib\/catalog-cache|@\/components\/store-status-notice|@\/components\/localized-link)$/ }, (args) => ({ path: args.path, namespace: "fixtures" }));
    builder.onLoad({ filter: /.*/, namespace: "fixtures" }, ({ path }) => {
      const fixtures = {
        "next/link": `import {createElement} from 'react'; export default function Link({children,...props}) { return createElement('a',props,children); }`,
        "@/components/localized-link": `import {createElement} from 'react'; export function LocalizedLink({children,...props}) { return createElement('a',props,children); }`,
        "next/navigation": `export function notFound() { throw new Error('NOT_FOUND'); } export function permanentRedirect(url) { throw new Error('REDIRECT:' + url); } export function useRouter() { return { push() {} }; }`,
        "@/lib/store": `export async function getSiteDataCached() { const config={url:"https://store.example",market:null,appearance:{primaryLocale:globalThis.__categoryLocale || "en"},phone:"",whatsapp:"218913442640"}; globalThis.__categoryConfig=config; return {config}; }`,
        "@/lib/digital-store": `export async function getDigitalCatalog() { return globalThis.__categoryProducts; } export function digitalCatalogStatus() { return {degraded:!!globalThis.__categoryDegraded}; }`,
        // Cache de données partagé (Next `unstable_cache`) : le test rend la
        // page sans serveur Next, on sert donc le même snapshot que la base.
        "@/lib/catalog-cache": `export async function getPublicCatalogCached() { return { products: globalThis.__categoryProducts, degraded: !!globalThis.__categoryDegraded }; } export async function getSiteDataCachedShared() { const config={url:"https://store.example",market:null,appearance:{primaryLocale:globalThis.__categoryLocale || "en"},phone:"",whatsapp:"218913442640"}; globalThis.__categoryConfig=config; return {config}; }`,
        "@/components/store-status-notice": `import {createElement} from 'react'; export function StoreUnavailableNotice() {return createElement('p',null,'Maintenance');}`,
      };
      return { contents: fixtures[path], loader: "js", resolveDir: process.cwd() };
    });
  } }],
  logLevel: "silent",
});
const category = createRequire(import.meta.url)(outfile);
const products = Array.from({ length: 55 }, (_, index) => ({
  id: `gift-${index}`, slug: `gift-${index}`, kind: "gift_card", platform: "Steam",
  titleEn: `Gift ${index}`, titleAr: `هدية ${index}`, regions: ["GLOBAL"],
  status: "available", image: "/digital-products/steam-wallet.jpg", color: "#334455", featuresAr: [], featuresEn: [],
  denominations: [{ id: `denom-${index}`, label: "$5", faceValue: "5 USD", priceUsd: 5, available: true, region: "GLOBAL" }],
}));
const props = (kind = "gift_card", page) => ({ params: Promise.resolve({ kind }), searchParams: Promise.resolve({ page }) });
const read = (path) => readFileSync(path, "utf8");

test("A07: four distinct bilingual categories and collision-free URLs", () => {
  assert.deepEqual(category.digitalCategories.map(({ kind }) => kind), ["gift_card", "game_topup", "software_key", "subscription_code"]);
  assert.equal(category.getDigitalCategory("unknown"), undefined);
  for (const item of category.digitalCategories) {
    for (const key of ["en", "ar", "descriptionEn", "descriptionAr"]) assert.ok(item[key]);
    assert.equal(category.categoryHref(item.kind), `/codes/category/${item.kind}`);
  }
  assert.equal(new Set(category.digitalCategories.map((item) => item.descriptionEn)).size, 4);
});

test("legacy page validation stays strict; sitemap only lists complete categories", () => {
  for (const value of ["0", "-1", "1.5", "abc", "01", "", ["1", "2"], "9007199254740992"]) assert.equal(category.parseCategoryPage(value), null);
  assert.equal(category.parseCategoryPage(undefined), 1);
  assert.equal(category.parseCategoryPage("2"), 2);
  const paths = category.categorySitemapPaths();
  assert.equal(paths.length, 4);
  assert.ok(paths.includes("/codes/category/gift_card"));
  assert.ok(paths.every((path) => !path.includes("?page=")));
});

test("category renders ALL illustrated cards, filters and product anchors immediately", async () => {
  globalThis.__categoryProducts = [...products, { ...products[0], id: "other", slug: "other-topup", kind: "game_topup" }];
  const html = category.renderToStaticMarkup(await category.Page(props()));
  assert.match(html, /<h1[^>]*>Gift cards<\/h1>/);
  // Two product anchors per card: cover and details. All 55, not just 24.
  assert.equal((html.match(/href="\/codes\/gift-/g) || []).length, 110);
  assert.doesNotMatch(html, /href="\/codes\/other-topup"/);
  assert.match(html, /<img[^>]+steam-wallet/);
  assert.match(html, /Search the catalogue/);
  assert.match(html, /id="catalog-filters"/);
  assert.match(html, /Any price/);
  assert.match(html, /Price ↑/);
  assert.doesNotMatch(html, /Category pagination/);
  assert.match(html, /"numberOfItems":55/);
  assert.match(html, /"position":55/);
  assert.ok(html.indexOf('id="catalog-filters"') < html.indexOf('<section class="site-container border-t'));
  const meta = await category.generateMetadata(props());
  assert.equal(meta.alternates.canonical, "https://store.example/codes/category/gift_card");
});

test("old numbered URLs redirect to the complete catalogue, preserving locale and filters", async () => {
  for (const page of ["1", "2", "99"]) {
    const input = { params: Promise.resolve({ kind: "gift_card" }), searchParams: Promise.resolve({ page, lang: "en", q: "Steam", region: "US" }) };
    await assert.rejects(category.Page(input), /REDIRECT:\/codes\/category\/gift_card\?lang=en&q=Steam&region=US/);
  }
});

test("unknown/malformed URLs 404; empty categories are useful; outages never show demo cards", async () => {
  globalThis.__categoryProducts = products;
  for (const input of [props("unknown"), props("gift_card", "0")]) await assert.rejects(category.Page(input), /NOT_FOUND/);
  const empty = category.renderToStaticMarkup(await category.Page(props("software_key")));
  assert.match(empty, /Does not exist — no matching product/);
  assert.match(empty, /Search the catalogue/);
  assert.doesNotMatch(empty, /Category pagination/);
  globalThis.__categoryDegraded = true;
  try {
    const html = category.renderToStaticMarkup(await category.Page(props()));
    assert.match(html, /Maintenance/);
    assert.doesNotMatch(html, /href="\/codes\/gift-|"ItemList"|id="catalog-filters"/);
    const meta = await category.generateMetadata(props());
    assert.equal(meta.robots.index, false);
  } finally { globalThis.__categoryDegraded = false; }
});

test("category search stays strict and respects URL filters from the first render", async () => {
  globalThis.__categoryProducts = products.map((product) => ({ ...product, descriptionEn: "Pay with Binance" }));
  const input = { params: Promise.resolve({kind: "gift_card"}), searchParams: Promise.resolve({q: "binance", kind: "game_topup"}) };
  const html = category.renderToStaticMarkup(await category.Page(input));
  assert.match(html, /Does not exist — no matching product/);
  assert.doesNotMatch(html, /href="\/codes\/gift-/);
});

test("shared category links apply search, platform, region and price before hydration", async () => {
  globalThis.__categoryProducts = products.map((product, index) => index === 54 ? {
    ...product, platform: "Xbox", regions: ["US"],
    denominations: [{ ...product.denominations[0], region: "US", priceUsd: 20 }],
  } : product);
  const input = {
    params: Promise.resolve({kind: "gift_card"}),
    searchParams: Promise.resolve({q: "Gift 54", platform: "xbox", region: "us", price: "10-30"}),
  };
  const html = category.renderToStaticMarkup(await category.Page(input));
  // Le lien de la fiche porte désormais le contexte régional (`?region=us`) :
  // ouvrir la fiche sans région reproposerait les coupures d'autres pays,
  // exactement ce que le filtre venait de masquer. L'intention du test —
  // « le lien partagé applique les filtres avant hydratation » — reste la
  // même ; seule la forme attendue du href change.
  assert.equal((html.match(/href="\/codes\/gift-[^"]*"/g) || []).length, 2);
  // La région est normalisée en MAJUSCULES par `parseCatalogFilters`.
  assert.match(html, /href="\/codes\/gift-54\?region=US"/);
  assert.match(html, /value="Gift 54"/);
  assert.match(html, /1 of 55 products/);
});

test("Arabic category title, illustrated grid and filters stay aligned with metadata", async () => {
  globalThis.__categoryProducts = products;
  globalThis.__categoryLocale = "ar";
  try {
    const html = category.renderToStaticMarkup(await category.Page(props()));
    assert.match(html, /<h1[^>]*>بطاقات هدايا<\/h1>/);
    assert.match(html, /بحث في الكتالوج/);
    assert.match(html, /<img[^>]+steam-wallet/);
    const meta = await category.generateMetadata(props());
    assert.match(meta.title, /بطاقات هدايا/);
  } finally { globalThis.__categoryLocale = "en"; delete globalThis.__renderLocale; }
});

test("A07: discovery is wired into the store, product breadcrumbs and sitemap without removing legacy kind filters", () => {
  // Une seule barre de catégories sur /codes : les pastilles `?kind=` qui
  // filtrent le catalogue en place. La rangée de liens vers les rayons
  // `/codes/category/<kind>` n'y est plus dupliquée ; les rayons utilisent
  // désormais les mêmes filtres et cartes illustrées que le catalogue.
  // Les fiches produit gardent le lien vers leur catégorie.
  const storeView = read("src/components/digital-store-view.tsx");
  assert.doesNotMatch(storeView, /<DigitalCategoryNavigation ar=/);
  assert.match(storeView, /codes\?kind=/);
  assert.match(read("src/app/(site)/codes/category/[kind]/page.tsx"), /<DigitalCategoryCatalog products=\{products\} initialFilters=\{initialFilters\} \/>/);
  assert.match(read("src/app/(site)/codes/page.tsx"), /parseCatalogFilters\(params, \{/);
  assert.match(read("src/lib/catalog-filters.ts"), /DIGITAL_KINDS/);
  assert.match(read("src/app/(site)/codes/[slug]/page.tsx"), /path: categoryHref\(category.kind\)/);
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /categorySitemapPaths\(\)/);
  assert.match(sitemap, /\.\.\.digitalRoutes/);
  assert.match(sitemap, /\.\.\.categoryRoutes/);
  const audit = read("scripts/seo-check.mjs");
  assert.match(audit, /if \(isCodeCategory\)/);
  assert.match(audit, /if \(isCodeProduct\)/);
  assert.match(audit, /return \(url.pathname \|\| "\/"\) \+ url.search/);
});

test("A08: category ?lang=en overrides the default locale with self canonical and reciprocal hreflang", async () => {
  globalThis.__categoryProducts = products;
  globalThis.__categoryLocale = "ar";
  try {
    const props = { params: Promise.resolve({ kind: "gift_card" }), searchParams: Promise.resolve({ lang: "en" }) };
    globalThis.__renderLocale = "en";
    const html = category.renderToStaticMarkup(await category.Page(props));
    assert.match(html, /<h1[^>]*>Gift cards<\/h1>/);
    const meta = await category.generateMetadata(props);
    assert.equal(meta.alternates.canonical, "https://store.example/codes/category/gift_card?lang=en");
    assert.deepEqual(meta.alternates.languages, {
      ar: "https://store.example/codes/category/gift_card",
      en: "https://store.example/codes/category/gift_card?lang=en",
      "x-default": "https://store.example/codes/category/gift_card",
    });
  } finally { globalThis.__categoryLocale = "en"; delete globalThis.__renderLocale; }
});

test("rayon vide : page utile mais noindex, jamais une page morte indexée", async () => {
  // Catalogue ne contenant QUE des fiches `gift_card` : `software_key` et
  // `subscription_code` sont donc vides (cas réel constaté dans Search Console
  // le 29/12/2026 : `/codes/category/subscription_code` indexable avec 0 produit).
  globalThis.__categoryProducts = products;

  for (const kind of ["software_key", "subscription_code"]) {
    const meta = await category.generateMetadata(props(kind));
    assert.equal(meta.robots.index, false, `${kind} doit être en noindex`);
    assert.equal(meta.robots.follow, false);
    // Pas de cluster hreflang pour une page non indexable (pas de signal contradictoire).
    assert.equal(meta.alternates.languages, undefined);
    // La page reste servie et utile : message clair + recherche du catalogue.
    const html = category.renderToStaticMarkup(await category.Page(props(kind)));
    assert.match(html, /Does not exist — no matching product/);
    assert.match(html, /Search the catalogue/);
    // Aucune liste structurée vide déclarée.
    assert.doesNotMatch(html, /"ItemList"|"numberOfItems"/);
  }

  // Un rayon alimenté reste indexable, avec son ItemList et son cluster hreflang.
  const full = await category.generateMetadata(props("gift_card"));
  assert.equal(full.robots.index, true);
  // Locale par défaut du fixture = EN : l'URL AR porte donc `?lang=ar`.
  assert.deepEqual(full.alternates.languages, {
    ar: "https://store.example/codes/category/gift_card?lang=ar",
    en: "https://store.example/codes/category/gift_card",
    "x-default": "https://store.example/codes/category/gift_card",
  });
  const fullHtml = category.renderToStaticMarkup(await category.Page(props("gift_card")));
  assert.match(fullHtml, /"numberOfItems":55/);
});
