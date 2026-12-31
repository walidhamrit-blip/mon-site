/**
 * Contrôles de `/` et `/services` : débordements (320 → 2560 px, clair et sombre),
 * liens et ancres, console, clavier des onglets, thème conservé, FAQ = JSON-LD.
 */
// Prérequis : ceux de `../2026-12-22-refonte/matrice-axe.mjs` (serveur sur
// 127.0.0.1:3100, tools/browser.mjs).
import { launch } from "/home/user/tools/browser.mjs";

const base = "http://127.0.0.1:3100";
const routes = ["/", "/services"];
const langs = ["ar", "en"];
const widths = [320, 360, 390, 480, 600, 768, 900, 1024, 1280, 1440, 1920, 2560];
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const b = await launch();

let layouts = 0;
let messages = 0;
// Avertissement antérieur, présent à l'identique sur 7f3be12 : compté à part.
const knownWarning = /cairo-(arabic|latin)-var\.woff2 was preloaded using link preload but not used/;
let known = 0;
const targets = new Map();
for (const mode of ["light", "dark"]) for (const route of routes) for (const lang of langs) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((m) => localStorage.setItem("nukhba-mode-choice", m), mode);
  const page = await ctx.newPage();
  const where = `${route} ${lang} ${mode}`;
  page.on("console", (m) => { if (knownWarning.test(m.text())) known += 1; else if (["error", "warning"].includes(m.type())) { messages += 1; failures.push(`${where} console ${m.type()} : ${m.text()}`); } });
  page.on("pageerror", (e) => { messages += 1; failures.push(`${where} exception : ${e.message}`); });
  page.on("response", (r) => check(r.status() < 400, `${where} : ${r.status()} ${r.url()}`));
  await page.goto(`${base}${route}?lang=${lang}`, { waitUntil: "networkidle" });
  check((await page.getAttribute("html", "dir")) === (lang === "ar" ? "rtl" : "ltr"), `${where} : sens de lecture`);
  check((await page.locator("h1").count()) === 1, `${where} : un seul h1 attendu`);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(120);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    layouts += 1;
    check(extra <= 0, `${where} ${width}px : débordement de ${extra}px`);
  }
  for (const href of await page.$$eval("a[href]", (links) => links.map((a) => a.href))) {
    if (href.startsWith(base)) targets.set(`${lang} ${href}`, { href, where });
  }
  await ctx.close();
}

const pages = new Map();
for (const { href, where } of targets.values()) {
  const url = new URL(href);
  const key = url.pathname + url.search;
  if (!pages.has(key)) {
    const res = await fetch(base + key);
    pages.set(key, { status: res.status, html: await res.text() });
  }
  const target = pages.get(key);
  check(target.status < 400, `${where} : ${target.status} ${key}`);
  if (url.hash.length > 1) check(target.html.includes(`id="${url.hash.slice(1)}"`), `${where} : ancre absente ${key}${url.hash}`);
}

let tabs = 0;
for (const lang of langs) {
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/?lang=${lang}`, { waitUntil: "networkidle" });
  const state = () => page.evaluate(() => {
    const all = [...document.querySelectorAll("#offers [role=tab]")];
    return {
      focus: all.indexOf(document.activeElement),
      selected: all.map((t) => t.getAttribute("aria-selected")).indexOf("true"),
      visible: [...document.querySelectorAll("#offers [role=tabpanel]")].map((p) => p.checkVisibility()).join(),
    };
  });
  const next = lang === "ar" ? "ArrowLeft" : "ArrowRight";
  const previous = lang === "ar" ? "ArrowRight" : "ArrowLeft";
  await page.locator("#offers [role=tab]").first().focus();
  for (const [key, expected] of [[next, 1], [next, 2], [previous, 1], ["End", 3], ["Home", 0]]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(80);
    const s = await state();
    tabs += 1;
    check(s.focus === expected && s.selected === expected && s.visible === [0, 1, 2, 3].map((i) => i === expected).join(), `onglets ${lang} ${key} : ${JSON.stringify(s)}`);
  }
  await page.close();
}

for (const lang of langs) {
  const page = await b.newPage();
  const ld = () => page.$$eval('script[type="application/ld+json"]', (all) => all.flatMap((s) => { const d = JSON.parse(s.textContent); return d["@graph"] ?? d; }));
  await page.goto(`${base}/services?lang=${lang}`, { waitUntil: "networkidle" });
  const clean = (t) => t.replace(/\s+/g, " ").trim();
  const faq = (await ld()).filter((d) => d["@type"] === "FAQPage");
  check(faq.length === 1, `/services ${lang} : ${faq.length} FAQPage`);
  const shown = clean(await page.locator("#faq").evaluate((e) => e.textContent));
  for (const q of faq[0]?.mainEntity ?? []) check(shown.includes(clean(q.name)) && shown.includes(clean(q.acceptedAnswer.text)), `/services ${lang} : question balisée non affichée « ${q.name} »`);
  check((faq[0]?.mainEntity.length ?? 0) === (await page.locator("#faq .svx-faq-item").count()), `/services ${lang} : nombre de questions`);
  await page.goto(`${base}/?lang=${lang}`, { waitUntil: "networkidle" });
  check(!(await ld()).some((d) => d["@type"] === "FAQPage"), `/ ${lang} : FAQPage sans FAQ visible`);
  await page.close();
}

const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const palette = () => page.evaluate(() => document.documentElement.getAttribute("data-theme"));
await page.goto(`${base}/`, { waitUntil: "networkidle" });
const initial = await palette();
await page.evaluate(() => localStorage.setItem("nukhba-palette-choice", "black-white"));
await page.reload({ waitUntil: "networkidle" });
const chosen = await palette();
await page.locator('a[href^="/services"]:visible').first().click();
await page.waitForLoadState("networkidle");
const kept = [await palette()];
await page.goto(`${base}/services`, { waitUntil: "networkidle" });
await page.reload({ waitUntil: "networkidle" });
kept.push(await palette());
check(chosen === "black-white" && kept.every((p) => p === "black-white"), `thème : ${initial} → ${chosen} → ${kept}`);
await b.close();

console.log(`mises en page : ${layouts} · messages console : ${messages} (+ ${known} avertissements de police déjà connus) · liens internes : ${targets.size} (${pages.size} pages) · touches d'onglets : ${tabs} · thème : ${initial} → ${chosen} → ${kept}`);
console.log(failures.length ? `ÉCHECS (${failures.length})\n - ${[...new Set(failures)].join("\n - ")}` : "aucun échec");
process.exit(failures.length ? 1 : 0);
