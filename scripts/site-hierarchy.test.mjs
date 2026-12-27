import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["src/lib/site-hierarchy.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const hierarchy = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);
const read = (path) => readFileSync(path, "utf8");

test("primary destinations in reading order: websites & apps, creation services, digital products, contact", () => {
  // Refonte 2026-12-21 : deux catégories non chevauchantes. Les
  // applications sont une sous-offre de /creation-sites (page /apps
  // conservée, liée depuis la carte création), plus une porte à part.
  assert.deepEqual(hierarchy.primaryNavigation.map((link) => link.href), ["/", "/creation-sites", "/services", "/codes", "/contact"]);
  for (const link of hierarchy.primaryNavigation) { assert.ok(link.ar); assert.ok(link.en); }
  assert.equal(hierarchy.primaryNavigation.find((link) => link.href === "/apps"), undefined);
  assert.match(read("src/components/sections/home-gateway.tsx"), /href: "\/apps"/);
  // Les produits numériques sont UNE catégorie : ses sous-catégories sont
  // les rayons indexés /codes/category/[kind], dans l'ordre des facettes.
  const products = hierarchy.primaryNavigation.find((link) => link.href === "/codes");
  assert.deepEqual(
    products.children.map((child) => child.href),
    hierarchy.storeCategories.filter((category) => category.kind !== "all").map((category) => `/codes/category/${category.kind}`),
  );
  assert.match(read("src/components/navbar.tsx"), /primaryNavigation\.map/);
});

test("mobile menu puts commercial actions first and behaves as a modal dialog", () => {
  const navbar = read("src/components/navbar.tsx");
  const css = read("src/app/globals.css");
  // Dialogue modal + focus piégé + retour au bouton d'ouverture.
  assert.match(navbar, /role="dialog"/);
  assert.match(navbar, /aria-modal="true"/);
  assert.match(navbar, /aria-labelledby="mobile-menu-title"/);
  assert.match(navbar, /event\.key !== "Tab"/);
  assert.match(navbar, /previousFocus\?\.focus\(\)/);
  // Les réglages sont repliés dans un accordéon, après les CTA.
  const actions = navbar.indexOf("Actions commerciales avant les préférences secondaires");
  const settings = navbar.indexOf('<details className="group mt-5');
  assert.ok(actions > 0 && settings > actions);
  assert.match(navbar, /<summary/);
  assert.match(navbar, /LocaleSwitcher variant="list"/);
  assert.match(navbar, /ThemeList \/>/);
  assert.match(navbar, /CurrencySwitcher variant="list"/);
  // Les flotteurs ne doivent pas recouvrir le menu ouvert.
  assert.match(navbar, /data-mobile-menu/);
  assert.match(css, /html\[data-mobile-menu="open"\] \.whatsapp-float/);
  assert.match(css, /html\[data-mobile-menu="open"\] \.site-chatbot/);
  assert.match(read("src/components/whatsapp-float.tsx"), /whatsapp-float/);
  assert.match(read("src/components/site-chatbot.tsx"), /site-chatbot/);
});

test("only supported supplier kinds are exposed as store facets", () => {
  assert.deepEqual(hierarchy.storeCategories.map((item) => item.kind), ["all", "gift_card", "software_key", "game_topup", "subscription_code"]);
  // La validation de `?kind=` vit dans le module partagé des filtres (même
  // lecture côté serveur et client) ; la page l'applique à la requête.
  assert.match(read("src/app/(site)/codes/page.tsx"), /parseCatalogFilters\(params, \{/);
  assert.match(read("src/lib/catalog-filters.ts"), /DIGITAL_KINDS/);
});

test("la FAQ balisée correspond à une FAQ réellement affichée", () => {
  const page = read("src/app/(site)/page.tsx");
  const services = read("src/app/(site)/services/page.tsx");
  const experience = read("src/components/services-experience/services-experience.tsx");
  // L'accueil n'affiche aucune FAQ : il ne doit donc porter aucun `FAQPage`
  // (un balisage sans contenu visible est un faux signal pour les moteurs).
  assert.doesNotMatch(page, /FAQPage/);
  assert.doesNotMatch(page, /homeFaqs/);
  assert.doesNotMatch(page, /faqJsonLd/);
  // /services affiche la FAQ et la balise depuis la même source.
  assert.match(services, /variant="services"/);
  assert.match(services, /faqJsonLd\(servicesHubFaqs/);
  assert.match(experience, /<section id="faq"/);
  assert.match(experience, /\{!isHome \? \(/);
  // Refonte 2026-12-21 : plus de vitrine boutique sur l'accueil.
  assert.doesNotMatch(page, /DigitalShowcase/);
  assert.doesNotMatch(page, /getPublicCatalogCached/);
  // Le garde-fou SEO doit exiger une FAQ là où elle est visible, et seulement là.
  const audit = read("scripts/seo-check.mjs");
  const expected = audit.match(/const isFaqExpected =([\s\S]*?);\n  if \(isFaqExpected\)/);
  assert.ok(expected, "liste des pages à FAQ attendue");
  assert.doesNotMatch(expected[1], /pathname === "\/"/);
  assert.match(expected[1], /pathname === "\/services"/);
  for (const faq of hierarchy.homeFaqs) for (const key of ["qAr", "qEn", "aAr", "aEn"]) assert.ok(faq[key]);
});

test("website hub is canonical, discoverable, and displays the declared steps", () => {
  const page = read("src/app/(site)/creation-sites/page.tsx");
  assert.match(page, /path: "\/creation-sites"/);
  assert.match(page, /breadcrumbJsonLd/);
  assert.match(read("src/app/sitemap.ts"), /\$\{base\}\/creation-sites/);
  const view = read("src/components/website-creation-view.tsx");
  assert.match(view, /<Pricing(?:\s+includeGuide=\{false\})?\s*\/>/);
  for (const component of ["DemosGallery", "Process", "CTAForm", "FAQ"]) assert.match(view, new RegExp(`<${component} />`));
  assert.match(read("src/components/home-legacy-anchors.tsx"), /#lead-form/);
});
