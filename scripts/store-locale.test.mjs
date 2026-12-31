import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { build } from "esbuild";

const root = process.cwd();
mkdirSync(join(root, ".scratch"), { recursive: true });
const outDir = mkdtempSync(join(root, ".scratch/store-locale-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
const outfile = join(outDir, "view.cjs");
await build({
  stdin: { contents: `
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import { I18nProvider } from "@/lib/i18n";
    import { SiteProvider } from "@/components/site-provider";
    import { DigitalStoreView } from "@/components/digital-store-view";
    import { DEFAULT_CATALOG_FILTERS } from "@/lib/catalog-filters";
    const config = { phone: "", whatsapp: "218913442640" };
    const content = { visuals: { webBanner: {src:"/visuals/web-banner.webp",altAr:"",altEn:""}, storeBanner: {src:"/visuals/store-banner.webp",altAr:"",altEn:""} } };
    export function render(locale, degraded) {
      return renderToStaticMarkup(createElement(I18nProvider, {defaultLocale:locale},
        createElement(SiteProvider, {config, content}, createElement(DigitalStoreView, {products:[], degraded, initialFilters:DEFAULT_CATALOG_FILTERS}))));
    }`, resolveDir: root, loader: "tsx" },
  outfile, bundle: true, platform: "node", format: "cjs", packages: "external", jsx: "automatic",
});
const { render } = createRequire(import.meta.url)(outfile);

// Check rendered copy, not just the existence of ternaries in the source.
const textOf = (html) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
for (const degraded of [false, true]) {
  test(`English shop copy renders in English (maintenance=${degraded})`, () => {
    const text = textOf(render("en", degraded));
    assert.match(text, /Game keys, gift cards/);
    assert.match(text, /How buying and delivery work/);
    assert.match(text, /Gift cards/);
    assert.doesNotMatch(text, /[\u0600-\u06FF]/);
    if (degraded) {
      assert.match(text, /temporarily under maintenance/);
      // Panne dégradée : parcours manuel, ni FAQ automatique ni NOWPayments
      // (incident Railway du 2026-12-24).
      assert.doesNotMatch(text, /Questions before you buy/);
      assert.doesNotMatch(text, /NOWPayments/);
      assert.match(text, /send them to us on WhatsApp/);
    } else {
      assert.match(text, /Questions before you buy/);
    }
  });
  test(`Arabic shop copy stays Arabic (maintenance=${degraded})`, () => {
    const text = textOf(render("ar", degraded));
    assert.match(text, /أكواد ألعاب وبرامج وبطاقات هدايا/);
    assert.match(text, /كيف يعمل الشراء والتسليم/);
    assert.doesNotMatch(text, /Questions before you buy/);
    if (degraded) {
      assert.match(text, /المتجر متوقف مؤقتاً للصيانة/);
      assert.doesNotMatch(text, /NOWPayments/);
      assert.match(text, /أرسلها إلينا على واتساب/);
    }
  });
}
