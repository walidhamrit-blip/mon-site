/**
 * Matrice complète : 8 palettes × 2 modes × 4 pages × 3 largeurs × 2 langues = 384.
 * Une exécution axe par combinaison (contraste, noms, ARIA, ids).
 */
// Prérequis : serveur de prévisualisation sur 127.0.0.1:3100 et
// `/home/user/tools/browser.mjs` (seul point d'entrée Playwright du bac à sable).
import { launch } from "/home/user/tools/browser.mjs";
import { readFileSync, writeFileSync } from "node:fs";

const axeSource = readFileSync("/home/user/tools/node_modules/axe-core/axe.min.js", "utf8");
const palettes = ["cyber-violet", "electric-blue", "neon-lime", "plasma-rose", "solar-orange", "arctic-cyan", "royal-gold", "black-white"];
const modes = ["light", "dark"];
const pages = [
  ["/", "accueil", "http://127.0.0.1:3100/services"],
  ["/services", "prestations", null],
  ["/creation-sites", "studio", null],
  ["/codes", "boutique", null],
];
const widths = [390, 768, 1440];
const langs = ["ar", "en"];

const b = await launch();
const rows = [];
for (const [route, label, referer] of pages) {
  for (const lang of langs) {
    for (const width of widths) {
      for (const palette of palettes) {
        for (const mode of modes) {
          const ctx = await b.newContext({
            viewport: { width, height: width < 500 ? 844 : 1000 },
            reducedMotion: "reduce",
            isMobile: width < 900,
            hasTouch: width < 900,
            ...(referer ? { extraHTTPHeaders: { referer } } : {}),
          });
          await ctx.addInitScript(([p, m]) => {
            localStorage.setItem("nukhba-palette-choice", p);
            localStorage.setItem("nukhba-mode-choice", m);
          }, [palette, mode]);
          const page = await ctx.newPage();
          let status = 0;
          try {
            const res = await page.goto(`http://127.0.0.1:3100${route}?lang=${lang}`, { waitUntil: "networkidle", timeout: 45000 });
            status = res ? res.status() : 0;
            await page.waitForTimeout(350);
            await page.addScriptTag({ content: axeSource });
            const found = await page.evaluate(async () => {
              const r = await window.axe.run(document, { runOnly: ["color-contrast", "button-name", "link-name", "aria-valid-attr-value", "duplicate-id"] });
              return r.violations.map((v) => `${v.id}:${v.nodes.length}`);
            });
            rows.push({ page: label, route, lang, width, palette, mode, status, violations: found });
          } catch (error) {
            rows.push({ page: label, route, lang, width, palette, mode, status, violations: [`erreur:${error.message.slice(0, 40)}`] });
          }
          await ctx.close();
        }
      }
    }
  }
}
await b.close();
const failed = rows.filter((r) => r.violations.length);
writeFileSync("/home/user/tools/matrix-report.json", JSON.stringify({ total: rows.length, failed: failed.length, rows }, null, 1));
console.log(`exécutions: ${rows.length}, en échec: ${failed.length}`);
for (const f of failed.slice(0, 20)) console.log(` - ${f.page} ${f.palette}/${f.mode}/${f.width}/${f.lang} → ${f.violations.join(" ")}`);
