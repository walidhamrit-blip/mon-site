#!/usr/bin/env node
/**
 * Page /services — `node:test`.
 *
 * Verrouille ce qui se casse sans bruit : textes bilingues complets, aucun prix
 * ni délai recopié, titre de référence inchangé, styles limités à la page,
 * polices présentes, un seul en-tête et un seul pied de page.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");
const outDir = mkdtempSync(join(tmpdir(), "services-experience-"));
test.after(() => rmSync(outDir, { recursive: true, force: true }));

async function load(entry, name) {
  const outfile = join(outDir, `${name}.mjs`);
  await build({
    entryPoints: [join(root, entry)],
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    alias: { "@": join(root, "src") },
    logLevel: "silent",
  });
  return import(pathToFileURL(outfile).href);
}

const experience = await load("src/lib/services-experience.ts", "experience");
const { servicesHubLabels } = await load("src/lib/services-hub-labels.ts", "labels");
const { siteConfig } = await load("src/lib/config.ts", "config");
const { demos } = await load("src/lib/content.ts", "content");

const ARABIC = /[\u0600-\u06FF]/;
const page = read("src/app/(site)/services/page.tsx");
const css = read("src/app/services-experience.css").replace(/\/\*[\s\S]*?\*\//g, "");

test("chaque libellé existe en arabe et en anglais, dans la bonne langue", () => {
  const copy = experience.servicesExperienceCopy;
  for (const [key, value] of Object.entries(copy)) {
    const base = key.slice(0, -2);
    assert.ok(/(Ar|En)$/.test(key), `${key} se termine par Ar ou En`);
    assert.ok(`${base}Ar` in copy && `${base}En` in copy, `${base} existe dans les deux langues`);
    assert.ok(value.trim().length > 0, `${key} n'est pas vide`);
    assert.equal(ARABIC.test(value), key.endsWith("Ar"), `${key} est dans sa langue`);
    const tokens = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();
    assert.equal(tokens(copy[`${base}Ar`]), tokens(copy[`${base}En`]), `${base} : mêmes jetons dans les deux langues`);
  }
});

test("aucun prix ni délai n'est écrit en dur dans les textes de la page", () => {
  for (const [key, value] of Object.entries(experience.servicesExperienceCopy)) {
    const text = value.replace(/1 (دولار|USD) = 1 USDT/g, ""); // parité, pas un prix
    assert.doesNotMatch(text, /\$\s?\d|\d+\s*(USDT|USD|دولار|ساعة|أيام|hours?|days?)/, key);
  }
});

test("experienceText remplit les jetons connus et laisse les autres visibles", () => {
  assert.equal(experience.experienceText("navWhy", "en", { brand: "Nokhba" }), "Why Nokhba");
  assert.equal(experience.experienceText("contactSelected", "ar"), "عدد الخدمات المختارة: {count}");
  assert.match(experience.experienceText("askService", "en", { brand: "N", service: "A & $1" }), /A & \$1/);
});

test("le nombre de services s'accorde dans les deux langues", () => {
  const { countedServices, theServices } = experience;
  assert.deepEqual([1, 2, 3, 6, 10, 12].map((n) => countedServices(n, "ar")), [
    "خدمة واحدة", "خدمتين", "ثلاث خدمات", "ست خدمات", "عشر خدمات", "12 خدمة",
  ]);
  assert.deepEqual([1, 6, 12].map((n) => countedServices(n, "en")), ["one service", "six services", "12 services"]);
  assert.equal(theServices(6, "ar"), "الخدمات الست");
  assert.equal(theServices(6, "en"), "the six services");
  assert.equal(theServices(12, "ar"), "كل الخدمات");
  assert.equal(theServices(1, "en"), "all services");
});

test("les délais affichés viennent des services publiés", () => {
  const { parseDeliveryWindow, deliveryRange, formatDuration } = experience;
  assert.deepEqual(parseDeliveryWindow("48 – 72 hours after receiving content"), { minHours: 48, maxHours: 72 });
  assert.deepEqual(parseDeliveryWindow("3 – 5 days"), { minHours: 72, maxHours: 120 });
  assert.equal(parseDeliveryWindow("On request"), null);
  assert.deepEqual(deliveryRange(siteConfig.standaloneServices), { minHours: 24, maxHours: 120 });
  const slides = siteConfig.standaloneServices.filter((service) => service.id === "slides");
  assert.deepEqual(deliveryRange(slides), { minHours: 48, maxHours: 96 });
  assert.equal(deliveryRange([]), null);
  assert.deepEqual([24, 48, 120].map((h) => formatDuration(h, "en")), ["24 hours", "48 hours", "5 days"]);
  assert.deepEqual([24, 48, 120].map((h) => formatDuration(h, "ar")), ["24 ساعة", "48 ساعة", "5 أيام"]);
});

test("le titre est composé en lignes sans changer un mot", () => {
  for (const [title, accent] of [
    [servicesHubLabels.heroTitleAr, experience.servicesExperienceCopy.heroAccentAr],
    [servicesHubLabels.heroTitleEn, experience.servicesExperienceCopy.heroAccentEn],
  ]) {
    const lines = experience.titleLines(title, accent);
    assert.equal(lines.map((line) => line.text).join(" "), title);
    assert.equal(lines.filter((line) => line.accent).length, 1);
  }
  assert.deepEqual(experience.titleLines("Autre titre", "absent"), [{ text: "Autre titre" }]);
});

test("le nom arabe s'étire sans casser les liaisons", () => {
  assert.equal(experience.stretchArabicName("نخبة"), "نخــــبــــة");
  assert.equal(experience.stretchArabicName("نخبة").replaceAll("ـ", ""), "نخبة");
  assert.equal(experience.stretchArabicName("دار"), "دار");
  assert.equal(experience.stretchArabicName("استوديو نخبة"), "استوديو نخبة");
});

test("les réalisations sont des démos publiées, sans doublon", () => {
  const picked = experience.showcaseDemos(demos).map((demo) => demo.slug);
  assert.equal(picked.length, 6);
  assert.equal(new Set(picked).size, 6);
  const without = experience.showcaseDemos(demos.filter((demo) => demo.slug !== picked[0])).map((demo) => demo.slug);
  assert.equal(without.length, 6);
  assert.ok(!without.includes(picked[0]));
  assert.equal(experience.demoName("Maison Tripoli — Luxury Furniture"), "Maison Tripoli");
  assert.equal(experience.demoName("HALA Perfumes"), "HALA Perfumes");
});

test("chaque service a une teinte, même ajouté depuis /admin", () => {
  for (const [index, service] of [...siteConfig.standaloneServices, { id: "nouveau" }].entries()) {
    assert.match(experience.serviceTint(service.id, index), /^#[0-9a-f]{6}$/);
  }
});

test("la feuille de style reste limitée à la page", () => {
  const body = css
    .replace(/@font-face\s*\{[^}]*\}/g, "")
    .replace(/@property[^{]+\{[^}]*\}/g, "")
    .replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "")
    .replace(/@(media|supports)[^{]+\{/g, "");
  const selectors = [...body.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((match) => match[1].trim()).filter(Boolean);
  assert.ok(selectors.length > 200, `${selectors.length} règles lues`);
  for (const selector of selectors) assert.match(selector, /svx/, `sélecteur hors page : ${selector}`);
  assert.doesNotMatch(css, /body:has|\.public-(header|footer)|\.whatsapp-float|\.site-chatbot/, "aucun élément du site masqué en CSS");
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test("les bulles du site ne recouvrent pas la page sur petit écran", () => {
  // Les widgets flottants appartiennent au site : c'est `globals.css` qui les
  // masque, et seulement quand la page /services est affichée (`:has(.svx)`).
  const globals = read("src/app/globals.css");
  assert.match(globals, /@media \(max-width: 899px\) \{[\s\S]{0,300}html:has\(\.svx\) \.whatsapp-float/);
  assert.match(globals, /html:has\(\.svx\) \.back-to-top/);
  // Le pied de page fournit alors le retour en haut, sur 44 px de haut.
  assert.match(css, /\.svx-footer-end \.svx-top-link \{[^}]*display: none/);
  assert.match(css, /@media \(max-width: 899px\) \{\s*\.svx-footer-end \.svx-top-link \{[^}]*min-height: 44px/);
  assert.match(read("src/components/services-experience/footer.tsx"), /data-top-link/);
});

test("sans JavaScript, le contenu reste accessible", () => {
  assert.match(css, /@layer base \{\s*@media \(scripting: none\)/);
  assert.match(css, /html:has\(\.svx\) div\[hidden\]\[id\^="S:"\] \{ display: block !important; \}/);
  assert.match(css, /html:has\(\.svx\) \[role="status"\] \{ display: none !important; \}/);
});

test("les polices déclarées et préchargées existent, avec leur licence", () => {
  const declared = [...css.matchAll(/url\("(\/fonts\/[^"]+)"\)/g)].map((match) => match[1]);
  const preloaded = [...page.matchAll(/"([a-z0-9-]+)"(?=[,\]])/g)]
    .map((match) => `/fonts/${match[1]}.woff2`)
    .filter((path) => /(kufi|naskh|plex|inter-tight|instrument)/.test(path));
  assert.ok(declared.length >= 7 && preloaded.length === 5);
  for (const path of [...declared, ...preloaded]) assert.ok(existsSync(join(root, "public", path)), path);
  for (const path of preloaded) assert.ok(declared.includes(path), `${path} préchargée mais pas déclarée`);
  for (const name of ["Inter-Tight", "Instrument-Serif", "JetBrains-Mono", "Noto-Kufi-Arabic", "Noto-Naskh-Arabic"]) {
    assert.match(read(`public/fonts/OFL-${name}.txt`), /SIL Open Font License/i);
  }
});

test("un seul en-tête et un seul pied de page sur /services", () => {
  const chrome = read("src/components/site-chrome.tsx");
  assert.match(chrome, /new Set\(\["\/services"\]\)/);
  const layout = read("src/app/(site)/layout.tsx").replace(/\s+/g, " ");
  assert.match(layout, /<SiteChrome> <Navbar [^>]*\/> <\/SiteChrome>/);
  assert.match(layout, /<SiteChrome> <PaymentMethodsRibbon.*<Footer [^>]*\/> <\/SiteChrome>/);
  const view = read("src/components/services-experience/services-experience.tsx");
  assert.match(view, /<ExperienceHeader/);
  assert.match(view, /<ExperienceFooter/);
  assert.match(view, /id="services-answer"/, "réponse directe citée par le balisage speakable");
});

test("les liens du pied de page studio du site restent sur /services", () => {
  const footer = read("src/components/services-experience/footer.tsx");
  for (const path of ["/creation-sites", "/apps", "/demos", "/pricing", "/abonnements", "/sectors", "/blog", "/compare", "/products", "/badge", "/conditions", "/remboursement", "/avis", "/mentions-legales", "/contact", "/codes"]) {
    assert.ok(footer.includes(`"${path}"`), path);
  }
  assert.match(footer, /<PaymentMethodsRibbon/);
});

test("la page suit la palette choisie, la signature garde son identité", () => {
  // Les palettes du site sont publiées en `--theme-*` : `universes.css` écrase
  // `--background`/`--accent` dans la coque publique, jamais ces variables.
  assert.match(css, /--svx-signal: var\(--theme-accent\)/);
  assert.match(css, /--svx-paper: var\(--theme-background\)/);
  assert.match(css, /html\[data-theme\]:not\(\[data-theme="cyber-violet"\]\) \.svx/);
  assert.match(css, /html\[data-theme="black-white"\] \.svx :is\(\.svx-stage/);
  const themes = read("src/lib/themes.ts");
  assert.match(themes, /--theme-\$\{v\}/);
  assert.match(themes, /id: "black-white"/);
});

test("la trame du nom de marque balaie une lumière, sans mouvement imposé", () => {
  const halftone = read("src/components/services-experience/halftone.tsx");
  // Le balayage est périodique et borné : une fonction pure, pas un minuteur caché.
  assert.match(halftone, /const SWEEP_PERIOD_MS = 7000;/);
  assert.match(halftone, /const SWEEP_TRAVEL = 0\.68;/);
  assert.match(halftone, /export function sweepAt\(elapsed: number, style: SweepStyle = "tide"\): Sweep \| null \{/);
  // La lumière ne déborde jamais du mot : elle est découpée par le chemin des points.
  assert.match(halftone, /ctx\.clip\(shape\);/);
  assert.match(halftone, /ctx\.globalCompositeOperation = glowMode === "fade" \? "destination-out" : "lighter";/);
  // Elle se lit dans la palette courante, jamais dans une couleur écrite en dur.
  assert.match(halftone, /resolveColor\(canvas, "var\(--svx-signal, currentColor\)"\)/);
  assert.doesNotMatch(halftone, /#ffb800|#1b2b48/);
  // Mouvement réduit : aucun balayage, la trame reste une image fixe.
  assert.match(halftone, /const sweep = reduced \? null : sweepAt\(elapsed, style\);/);
  // Styles d'essai : une liste fermée, lue dans l'URL, et un défaut linéaire.
  assert.match(halftone, /export const SWEEP_STYLES = \["linear", "ease", "comet", "diagonal", "tide", "pingpong"\] as const;/);
  assert.match(halftone, /return \(SWEEP_STYLES as readonly string\[\]\)\.includes\(value\) \? \(value as SweepStyle\) : DEFAULT_SWEEP_STYLE;/);
  // Défaut livré : l'onde (validée par le client), les autres restent des essais.
  assert.match(halftone, /export const DEFAULT_SWEEP_STYLE: SweepStyle = "tide";/);
  assert.match(halftone, /if \(style === "pingpong"\)/);
  assert.match(halftone, /case "tide":/);
  assert.match(halftone, /const angle = \(18 \* Math\.PI\) \/ 180;/);
  // L'onde est verticale et inclinée : pas de rayon qui ne laisse que deux taches.
  assert.match(halftone, /const cy = height \* 1\.15 - progress \* height \* 1\.3;/);
  assert.match(halftone, /const tilt = Math\.sin\(progress \* Math\.PI\) \* height \* 0\.3;/);
  // Aucune valeur non finie ne doit atteindre le canvas : un `NaN` faisait
  // échouer `addColorStop` et coupait la boucle d'animation.
  assert.match(halftone, /const clamp01 = \(value: number\) => \(Number\.isFinite\(value\) \? Math\.min\(1, Math\.max\(0, value\)\) : 0\);/);
  assert.match(halftone, /intensity: clamp01\(Math\.sin\(Math\.PI \* linear\)\) \*\* 0\.7/);
  assert.match(halftone, /const progress = clamp01\(sweep\.progress\);/);;
  // La boucle s'arrête hors écran et se libère au démontage.
  assert.match(halftone, /IntersectionObserver/);
  assert.match(halftone, /cancelAnimationFrame\(request\)/);
});
