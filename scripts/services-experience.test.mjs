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
    [experience.servicesExperienceCopy.homeTitleAr, experience.servicesExperienceCopy.homeAccentAr],
    [experience.servicesExperienceCopy.homeTitleEn, experience.servicesExperienceCopy.homeAccentEn],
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
  assert.match(chrome, /new Set\(\[[^\]]*"\/services"[^\]]*\]\)/);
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

test("la trame du nom de marque balaie un soleil doré, sans mouvement imposé", () => {
  const halftone = read("src/components/services-experience/halftone.tsx");
  // Le balayage est périodique et borné : une fonction pure, pas un minuteur caché.
  assert.match(halftone, /const SWEEP_PERIOD_MS = 7000;/);
  assert.match(halftone, /const SWEEP_TRAVEL = 0\.68;/);
  assert.match(
    halftone,
    /export function sweepAt\(elapsed: number, style: SweepStyle = DEFAULT_SWEEP_STYLE\): Sweep \| null \{/,
  );
  // La lumière ne déborde jamais du mot : elle est découpée par le chemin des points.
  assert.match(halftone, /context\.clip\(shape\);/);
  // L'or se pose sur l'encre des points : lisible sur trame sombre comme sur trame claire.
  assert.match(halftone, /context\.globalCompositeOperation = "source-atop";/);
  assert.match(halftone, /const SUN_STOPS: readonly SunStop\[\] = \[/);
  assert.match(halftone, /const SUN_BLOOM: readonly SunStop\[\] = \[/);
  assert.doesNotMatch(halftone, /#ffb800|#1b2b48/);
  // Mouvement réduit : aucun balayage, la trame reste une image fixe.
  assert.match(halftone, /const sweep = reduced \? null : sweepAt\(elapsed, style\);/);
  // Styles d'essai : une liste fermée, lue dans l'URL, et un défaut qui traverse la zone.
  assert.match(halftone, /export const SWEEP_STYLES = \["linear", "ease", "comet", "diagonal", "tide", "pingpong"\] as const;/);
  assert.match(halftone, /return \(SWEEP_STYLES as readonly string\[\]\)\.includes\(value\) \? \(value as SweepStyle\) : DEFAULT_SWEEP_STYLE;/);
  // Défaut livré : la bande entre par le début du mot et ressort par la fin.
  assert.match(halftone, /export const DEFAULT_SWEEP_STYLE: SweepStyle = "linear";/);
  // Bande large : jamais un filet au centre du mot, et le trajet couvre toute la zone.
  assert.match(halftone, /const band = Math\.max\(90, width \* 0\.36\) \* \(style === "comet" \? 1\.3 : 1\);/);
  assert.match(halftone, /const travel = width \+ band \* 2;/);
  assert.match(halftone, /const head = -band \+ progress \* travel;/);
  // L'onde reste disponible en essai : verticale et inclinée.
  assert.match(halftone, /if \(style === "tide"\)/);
  assert.match(halftone, /const cy = height \* 1\.15 - progress \* height \* 1\.3;/);
  assert.match(halftone, /const tilt = Math\.sin\(progress \* Math\.PI\) \* height \* 0\.3;/);
  // La vague du contact reçoit le même soleil, avec un halo qui éclaire le fond.
  assert.match(halftone, /const SUN_HALO: readonly SunStop\[\] = \[/);
  assert.match(halftone, /paintSweep\(context, path, sweep, \{ width, height, style, rtl: false, halo: true \}\);/);
  // Aucune valeur non finie ne doit atteindre le canvas : un `NaN` faisait
  // échouer `addColorStop` et coupait la boucle d'animation.
  assert.match(halftone, /const clamp01 = \(value: number\) => \(Number\.isFinite\(value\) \? Math\.min\(1, Math\.max\(0, value\)\) : 0\);/);
  assert.match(halftone, /intensity: clamp01\(Math\.sin\(Math\.PI \* linear\)\) \*\* 0\.7/);
  // La boucle s'arrête hors écran et se libère au démontage.
  assert.match(halftone, /IntersectionObserver/);
  assert.match(halftone, /cancelAnimationFrame\(request\)/);
});

test("les titres reçoivent une lumière dorée, sans or figé au repos", () => {
  const css = read("src/app/services-experience.css");
  // Or solaire en jetons, jamais une valeur écrite en dur dans le dégradé.
  assert.match(css, /--svx-sun: #ffb31c;/);
  assert.match(css, /--svx-sun-hot: #ffe09a;/);
  // L'or est peint dans les lettres, sur les blocs qui portent déjà l'apparition.
  // Le garde-fou couvre aussi `color-mix` : sans lui, un titre transparent
  // resterait invisible sur un navigateur qui ne sait pas mélanger les couleurs.
  assert.match(css, /@supports \(\(background-clip: text\) or \(-webkit-background-clip: text\)\) and \(background: color-mix/);
  assert.match(css, /\.svx-title \.svx-line-in,\s*\n\s*\.svx-t-hero \.svx-word \{/);
  // Le héros garde son entrée mot à mot en plus de la lumière.
  assert.match(css, /animation: svx-word 1\.1s var\(--svx-ease\) both, svx-title-sun 9s linear infinite;/);
  assert.match(css, /background-clip: text;/);
  assert.match(css, /-webkit-text-fill-color: transparent;/);
  assert.match(css, /animation: svx-title-sun 9s linear infinite;/);
  // Au repos (et sans mouvement), la position ne montre que l'encre.
  assert.match(css, /background-position: 100% 0;/);
  assert.match(css, /@keyframes svx-title-sun \{\s*\n\s*0%, 10% \{ background-position: 100% 0; \}/);
  // Les titres encore en attente de révélation restent en encre pleine.
  assert.match(css, /\.svx \[data-reveal-state="wait"\]\.svx-line-in/);
});

test("les captures de réalisations sont montrées entières, sans rognage", () => {
  const css = read("src/app/services-experience.css");
  // `cover` rognait la capture dès que son ratio s'écartait du cadre 16/10.
  assert.match(css, /\.svx-shot img \{ object-fit: contain;/);
  assert.doesNotMatch(css, /\.svx-shot img \{ object-fit: cover;/);
  // Le cadre garde son ratio : la marge éventuelle est un passe-partout, pas un trou.
  assert.match(css, /\.svx-shot > div \{[^}]*aspect-ratio: 16 \/ 10;/);
});

/* ── Une information, un emplacement (passe éditoriale du 22/12/2026) ────── */

const view = read("src/components/services-experience/services-experience.tsx");
const interactions = read("src/components/services-experience/interactions.tsx");
const groupsIn = (locale) =>
  experience.studioOfferGroups(locale, siteConfig.standaloneServices, [
    { id: "medical", labelAr: "عيادات", labelEn: "Clinics" },
    { id: "restaurant", labelAr: "مطاعم", labelEn: "Restaurants" },
  ]);

test("les prestations ne sont énumérées que dans le catalogue et les cartes", () => {
  // Mots propres à chacune des six prestations : une phrase qui en réunit trois
  // recopie le catalogue.
  const words = {
    En: [/restyle|redesign|refresh|fresh face/i, /section/i, /slides|decks?\b|presentation/i, /branding|identit/i, /landing/i, /\bfix|repair/i],
    Ar: [/إعادة تصميم|تجديد|وجه جديد/, /قسم/, /عرض تقديمي|عروض تقديمية|عرض يُقنع|شرائح/, /هوية/, /هبوط/, /إصلاح/],
  };
  const hits = (key, value) => words[key.slice(-2)].filter((word) => word.test(value)).length;
  for (const [key, value] of Object.entries({ ...experience.servicesExperienceCopy, ...servicesHubLabels })) {
    assert.ok(hits(key, value) < 3, `${key} énumère les prestations : ${value}`);
  }
  // Le détecteur reconnaît bien les anciennes formulations.
  assert.ok(hits("xEn", "a fresh face for an old site, a missing section, a deck that persuades, an identity") >= 3);
  assert.ok(hits("xAr", "تجديد موقعك، إضافة قسم، عرض تقديمي، هوية بصرية") >= 3);
  assert.doesNotMatch(view + interactions, /NamesMarquee/);
  // Le sélecteur de prestations n'existe que sur /services, sans reprendre les prix.
  assert.match(view, /\{!isHome \? \(\s*<QuoteBuilder/);
  assert.doesNotMatch(interactions, /priceUsd|PriceFigure/);
  // Chiffres et réponse directe : sur la page des tarifs seulement.
  assert.match(view, /\{!isHome \? \(\s*<>\s*<dl className="svx-facts">[\s\S]*?id="services-answer"/);
});

test("aucune carte du catalogue ne répète une autre, dans un onglet ou entre deux", () => {
  for (const locale of ["ar", "en"]) {
    const groups = groupsIn(locale);
    assert.deepEqual(groups.map((group) => group.id), ["sites-apps", "quick", "maintenance", "sectors"]);
    const items = groups.flatMap((group) => group.items);
    const texts = items.map((item) => item.text).filter(Boolean);
    assert.equal(new Set(texts).size, texts.length, `${locale} : texte de carte répété`);
    const titles = items.map((item) => item.title);
    assert.equal(new Set(titles).size, titles.length, `${locale} : titre de carte répété`);
    const services = items.filter((item) => item.href.startsWith("/services/")).map((item) => item.href);
    assert.deepEqual(services, siteConfig.standaloneServices.map((service) => `/services/${service.id}`));
    // Prix vivants : chaque montant affiché vient de la configuration.
    for (const [index, item] of groups[1].items.entries()) {
      assert.ok(item.meta.includes(String(siteConfig.standaloneServices[index].priceFromUsd)), item.title);
    }
  }
});

test("chaque comparaison de l'accueil montre une différence distincte, publiée sur /compare", async () => {
  const { comparisonIds, getComparison } = await load("src/lib/comparisons.ts", "comparisons");
  assert.deepEqual(Object.keys(experience.COMPARISON_HIGHLIGHTS).sort(), [...comparisonIds].sort());
  const picked = comparisonIds.map((id) => {
    const highlight = experience.comparisonHighlight(id, getComparison(id).criteria);
    assert.equal(highlight?.labelEn, experience.COMPARISON_HIGHLIGHTS[id], `${id} : critère introuvable`);
    return highlight;
  });
  for (const key of ["labelAr", "labelEn", "usAr", "usEn"]) {
    assert.equal(new Set(picked.map((item) => item[key])).size, picked.length, `${key} répété`);
  }
  assert.equal(experience.comparisonHighlight("inconnu", [{ labelEn: "a", winner: "them" }, { labelEn: "b", winner: "us" }]).labelEn, "b");
});

test("les titres du catalogue et de la boutique ont une taille propre en arabe", () => {
  // En RTL, `.svx-display` lit `--size-ar` : un simple `font-size` retombait à 16 px.
  const css = read("src/app/services-experience.css");
  for (const name of ["offers-title", "tab-title", "shop-title", "shop-word"]) {
    assert.match(css, new RegExp(`\\n\\.svx-${name} \\{ --size: clamp\\([^)]*\\); --size-ar: clamp\\(`), name);
  }
});
