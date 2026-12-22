import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");

test("l'accueil porte l'identité du Studio, quatre familles d'offres et la boutique", () => {
  const page = read("src/app/(site)/page.tsx");
  const experience = read("src/components/services-experience/services-experience.tsx");
  const loader = read("src/lib/services-experience-page.ts");
  const tabs = read("src/components/services-experience/service-tabs.tsx");
  const shop = read("src/components/services-experience/shop-block.tsx");
  const offers = read("src/lib/services-experience.ts");

  // Une seule expérience partagée : l'accueil et /services lisent les mêmes
  // données via `loadStudioExperience`, plus de duplication de sections.
  assert.match(page, /<ServicesExperience \{\.\.\.experience\} variant="home" \/>/);
  assert.match(page, /loadStudioExperience\(locale\)/);
  assert.match(loader, /export async function loadStudioExperience/);
  assert.match(experience, /variant\?: "home" \| "services"/);
  assert.match(experience, /const isHome = variant === "home"/);
  assert.doesNotMatch(page, /<HomeSections/);

  // Identité : le h1 vient du titre d'ouverture, visible et unique.
  const ui = read("src/components/services-experience/ui.tsx");
  assert.match(ui, /<h1 className="svx-title">/);
  assert.match(experience, /<HeroTitle\s/);
  assert.equal((experience.match(/<h1/g) || []).length, 0, "le h1 reste dans ui.tsx");

  // Les quatre familles d'offres et leur source de données.
  for (const id of ["sites-apps", "quick", "maintenance", "sectors"]) {
    assert.ok(offers.includes(`id: "${id}"`), `famille ${id}`);
  }
  assert.match(offers, /services\.map\(\(service\) => \(\{/);
  assert.match(offers, /\/services\/\$\{service\.id\}/);

  // Onglets accessibles : tablist, aria-selected, panneaux reliés, clavier, RTL.
  assert.match(tabs, /^"use client";/);
  assert.match(tabs, /role="tablist"/);
  assert.match(tabs, /role="tab"/);
  assert.match(tabs, /role="tabpanel"/);
  assert.match(tabs, /aria-selected=\{selected\}/);
  assert.match(tabs, /aria-controls=\{panelId\}/);
  assert.match(tabs, /tabIndex=\{selected \? 0 : -1\}/);
  assert.match(tabs, /case "ArrowRight"/);
  assert.match(tabs, /case "Home"/);
  assert.match(tabs, /const ar = locale === "ar"/);
  assert.match(tabs, /hidden=\{index !== active\}/);

  // Le CTA d'exploration pointe sur une section qui existe réellement :
  // `#studio` sur l'accueil, `#services` sur /services. Verrou anti-régression.
  assert.match(experience, /exploreHref: "#studio"/);
  assert.match(experience, /exploreHref: "#services"/);
  assert.match(experience, /<Pill href=\{opening\.exploreHref\}/);
  assert.doesNotMatch(experience, /href="#services"/);
  assert.match(experience, /<section id="studio"/);
  assert.match(experience, /<section id="services"/);
  assert.match(experience, /<section id="offers"/);

  // Bloc boutique : attractif, deux accès directs, aucune donnée commerciale.
  assert.match(shop, /href="\/codes"/);
  assert.match(shop, /href="\/codes\/category\/gift_card"/);
  assert.doesNotMatch(shop, /price|products\.map/);
});

test("homepage banner is shorter so the offer and gateway appear sooner", () => {
  const globals = read("src/app/globals.css");
  const gaming = read("src/app/gaming.css");
  assert.match(globals, /height: clamp\(240px, 30vw, 520px\)/);
  assert.match(globals, /\.panoramic-hero \{ height: 240px; \}/);
  assert.match(gaming, /height: clamp\(260px, 32vw, 560px\)/);
  assert.match(gaming, /\.public-shell \.panoramic-hero \{ height: 260px; \}/);
});
