import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");

test("homepage explains the offer before the visual banner with a visible H1 and two clear CTAs", () => {
  const sections = read("src/components/sections/home-sections.tsx");
  const intro = read("src/components/sections/home-intro.tsx");
  const hero = read("src/components/sections/hero.tsx");
  const gateway = read("src/components/sections/home-gateway.tsx");
  const shell = read("src/components/sections/hero-marquee-shell.tsx");
  const page = read("src/app/(site)/page.tsx");
  const motion = read("src/components/sections/home-motion.tsx");
  const introIndex = page.indexOf("<HomeIntro");
  const heroIndex = sections.indexOf("<Hero locale={locale} visuals={visuals}");
  assert.ok(introIndex > 0 && heroIndex > 0);
  assert.match(sections, /\{homeIntro\}/);
  assert.doesNotMatch(sections, /<HomeIntro\s*\/>/);
  assert.match(intro, /<h1/);
  assert.doesNotMatch(intro, /sr-only/);
  // Refonte 2026-12-21 : le hero oriente vers les deux catégories de
  // création ; la boutique n'y figure plus (lien en tout dernier).
  assert.match(intro, /href="\/creation-sites"/);
  assert.match(intro, /href="\/services"/);
  // Direction visuelle premium : hero en deux colonnes avec collage et
  // compteurs réels ; l'animation vit dans une feuille cliente dédiée,
  // les sections restent rendues côté serveur.
  assert.match(intro, /home-hero-grid/);
  assert.match(intro, /Counter/);
  assert.match(motion, /^"use client";/);
  assert.match(motion, /useReducedMotion/);
  assert.match(gateway, /Reveal/);
  assert.doesNotMatch(intro, /href="\/codes"/);
  assert.match(sections, /href="\/codes"/);
  assert.match(sections, /Nos produits numériques/);
  assert.doesNotMatch(hero, /<h1/);
  assert.doesNotMatch(sections, /^"use client";/);
  assert.doesNotMatch(gateway, /^"use client";/);
  assert.doesNotMatch(hero, /^"use client";/);
  assert.match(shell, /^"use client";/);
});

test("homepage banner is shorter so the offer and gateway appear sooner", () => {
  const globals = read("src/app/globals.css");
  const gaming = read("src/app/gaming.css");
  assert.match(globals, /height: clamp\(240px, 30vw, 520px\)/);
  assert.match(globals, /\.panoramic-hero \{ height: 240px; \}/);
  assert.match(gaming, /height: clamp\(260px, 32vw, 560px\)/);
  assert.match(gaming, /\.public-shell \.panoramic-hero \{ height: 260px; \}/);
});
