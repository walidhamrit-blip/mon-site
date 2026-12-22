import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["src/lib/themes.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const themes = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);

test("all gaming palettes share a white/black neutral canvas", () => {
  // « Noir & Blanc » est la seule palette éditoriale : ses surfaces, bordures et
  // textes secondaires sont neutres par construction (test dédié plus bas).
  for (const theme of themes.THEMES.filter((theme) => theme.id !== "black-white")) {
    assert.equal(theme.light.background, "#FFFFFF");
    assert.equal(theme.dark.background, "#000000");
    assert.equal(theme.light.card, "#FFFFFF");
    assert.equal(theme.dark.card, "#10131B");
    assert.ok(themes.themeCss().includes(`html[data-theme="${theme.id}"]{--background:#FFFFFF;`));
  }
  assert.ok(new Set(themes.THEMES.map((theme) => theme.light.accent)).size > 3);
});

test("carousel uses local assets and exposes pause, keyboard buttons and reduced motion", () => {
  const source = readFileSync("src/components/hero-visual.tsx", "utf8");
  const assets = [...source.matchAll(/src: "([^"]+)"/g)].map((match) => match[1]);
  assert.ok(assets.length >= 3);
  for (const asset of assets) assert.ok(existsSync(`public${asset}`), asset);
  assert.match(source, /useReducedMotion/);
  assert.match(source, /document\.hidden/);
  assert.match(source, /setPaused\(true\)/);
  assert.match(source, /clearInterval/);
  assert.match(source, /onFocusCapture/);
  assert.match(source, /data-playing=\{playing\}/);
  assert.match(readFileSync("src/app/globals.css", "utf8"), /prefers-reduced-motion: reduce/);
});

test("homepage artwork is allowed by the image optimizer and is not an old carousel", () => {
  const config = readFileSync("next.config.ts", "utf8");
  assert.match(config, /pathname: "\/visuals\/\*\*"/);
  assert.ok(existsSync("public/visuals/futuristic-gaming-hero.webp"));
  const hero = readFileSync("src/components/sections/hero.tsx", "utf8");
  const shell = readFileSync("src/components/sections/hero-marquee-shell.tsx", "utf8");
  assert.match(shell, /panoramic-hero/);
  assert.doesNotMatch(hero, /HeroVisual/);
  assert.match(readFileSync("src/app/(site)/layout.tsx", "utf8"), /public-shell/);
  for (const path of ["src/components/website-creation-view.tsx", "src/components/digital-store-view.tsx"]) {
    assert.match(readFileSync(path, "utf8"), /EditorialVisual/);
    assert.doesNotMatch(readFileSync(path, "utf8"), /HeroVisual/);
  }
});

function luminance(hex) {
  const channels = hex.replace("#", "").match(/.{2}/g).map((v) => parseInt(v, 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function wcagContrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("all day and night palettes have readable action and body color pairs", () => {
  for (const theme of themes.THEMES) for (const mode of ["light", "dark"]) {
    const p = theme[mode];
    for (const [foreground, background] of [["foreground", "background"], ["card-foreground", "card"], ["muted-foreground", "background"], ["muted-foreground", "secondary"], ["accent-foreground", "accent"], ["accent-foreground", "accent-hover"], ["accent", "background"], ["accent", "secondary"]]) {
      assert.ok(wcagContrast(p[foreground], p[background]) >= 4.5, `${theme.id}/${mode} ${foreground} on ${background}: ${wcagContrast(p[foreground], p[background]).toFixed(2)}`);
    }
  }
});

test("gaming system scopes public pages and includes day-aware footer and form styling", () => {
  const css = readFileSync("src/app/gaming.css", "utf8");
  assert.ok(readFileSync("src/app/(site)/layout.tsx", "utf8").includes('import "@/app/gaming.css";'));
  assert.match(css, /\.public-shell \.public-footer\.gaming-footer/);
  assert.match(css, /input,textarea,select/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(readFileSync("src/components/footer.tsx", "utf8"), /gaming-footer-grid/);
});


test("new gaming palettes replace the old catalog and migrate saved IDs", () => {
  assert.deepEqual(themes.THEMES.map((theme) => theme.id), ["cyber-violet", "electric-blue", "neon-lime", "plasma-rose", "solar-orange", "arctic-cyan", "royal-gold", "black-white"]);
  assert.equal(themes.DEFAULT_THEME_ID, "cyber-violet");
  for (const old of ["nukhba", "royal", "graphite", "emerald", "violet", "teal", "burgundy", "copper"]) {
    const resolved = themes.resolveThemeId(old);
    assert.ok(themes.THEMES.some((theme) => theme.id === resolved), old);
    assert.equal(themes.getTheme(old).id, resolved);
  }
  assert.match(themes.themeBootScript({palette:"nukhba"}), /cyber-violet/);
});

test("boot script resolves legacy preferences before first paint", async () => {
  const { runInNewContext } = await import("node:vm");
  for (const [oldId, newId] of Object.entries(themes.RETIRED_THEMES)) {
    const attrs = new Map();
    const classes = new Set();
    const stored = new Map([["nukhba-palette-choice", oldId], ["nukhba-mode-choice", "dark"]]);
    runInNewContext(themes.themeBootScript({palette:"nukhba"}), {
      document: {documentElement: {setAttribute: (key, value) => attrs.set(key, value), classList: {add: (value) => classes.add(value)}}},
      localStorage: {getItem: (key) => stored.get(key), removeItem: (key) => stored.delete(key)},
      window: {matchMedia: () => ({matches:false})},
    });
    assert.equal(attrs.get("data-theme"), newId);
    assert.ok(classes.has("dark"));
  }
});


test("Royal Gold is selectable and keeps warm gold accents in both modes", () => {
  const gold = themes.getTheme("royal-gold");
  assert.equal(gold.id, "royal-gold");
  assert.equal(themes.THEME_COUNT, themes.THEMES.length);
  assert.equal(gold.dark.accent, "#F0CE78");
  assert.equal(gold.dark["accent-hover"], "#FFE2A0");
  assert.equal(gold.light.accent, "#8A620C");
  assert.ok(themes.themeBootScript().includes('"royal-gold"'));
});


test("gold lighting is limited to dark Royal Gold and keeps gradient stops readable", () => {
  const css = readFileSync("src/app/gaming.css", "utf8");
  assert.ok(css.includes('html.dark[data-theme="royal-gold"] .public-shell'));
  assert.ok(css.includes('.vivid-button:not(.is-secondary)'));
  const gold = themes.getTheme("royal-gold");
  for (const stop of ["#DDB958", "#F0CE78", "#FFE8AD", "#E5BE60"]) {
    assert.ok(wcagContrast(gold.dark["accent-foreground"], stop) >= 4.5);
  }
});

test("WhatsApp actions use a green dark enough for white text and icons", () => {
  assert.ok(wcagContrast("#FFFFFF", "#0B6B3A") >= 4.5);
  const publicSources = [
    "src/components/whatsapp-float.tsx",
    "src/components/navbar.tsx",
    "src/components/sections/cta-form.tsx",
    "src/components/sections/services.tsx",
    "src/components/reservation-dialog.tsx",
    "src/app/(site)/contact/contact-client.tsx",
    "src/app/(site)/demos/[slug]/demo-details.tsx",
    "src/app/(site)/demos/[slug]/demo-viewer.tsx",
  ];
  for (const path of publicSources) {
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /bg-\[#25D366\]/, path);
  }
});

test("mobile catalog cards keep prices readable and touch targets large", () => {
  const source = readFileSync("src/components/digital-catalog.tsx", "utf8");
  // 1 colonne sous 360 px, 2 colonnes ensuite, 3/4 seulement quand la place utile le permet.
  assert.match(source, /gaming-product-grid grid grid-cols-1 gap-3 min-\[360px\]:grid-cols-2 sm:gap-4 md:grid-cols-3 xl:grid-cols-4/);
  // Le prix ne doit jamais être tronqué et doit pouvoir passer à la ligne.
  assert.doesNotMatch(source, /block truncate text-\[14px\] font-black text-\[var\(--accent\)\]/);
  assert.match(source, /block whitespace-normal break-words text-\[16px\] font-black leading-6 text-\[var\(--accent\)\]/);
  // Cible tactile Détails >= 44 px, pleine largeur en mobile.
  assert.match(source, /min-h-11 w-full shrink-0 items-center justify-center gap-1 rounded-full bg-\[var\(--primary\)\]/);
  // Les badges catégorie/populaire sont en flux et passent à la ligne au lieu de se superposer.
  assert.match(source, /absolute inset-x-2 top-2 flex flex-wrap items-start gap-1/);
});

test("Black & White is a real editorial palette, readable in both modes", () => {
  const bw = themes.getTheme("black-white");
  assert.equal(bw.id, "black-white");
  assert.equal(bw.light.background, "#FFFFFF");
  assert.equal(bw.light.foreground, "#0A0A0A");
  assert.equal(bw.light.primary, "#0A0A0A");
  assert.equal(bw.light["primary-foreground"], "#FFFFFF");
  assert.equal(bw.dark.background, "#000000");
  assert.equal(bw.dark.foreground, "#FAFAFA");
  // Aucun doré ni ambre : les canaux restent neutres (r = g = b) sur les surfaces
  // et les accents ; les images, elles, ne passent pas par ces variables.
  for (const mode of ["light", "dark"]) {
    const palette = bw[mode];
    for (const key of ["background", "foreground", "card", "secondary", "muted", "accent", "border", "ring"]) {
      const value = palette[key].replace("#", "");
      assert.equal(value.slice(0, 2), value.slice(2, 4), `${key} ${palette[key]} non neutre`);
      assert.equal(value.slice(2, 4), value.slice(4, 6), `${key} ${palette[key]} non neutre`);
    }
    assert.ok(wcagContrast(palette.foreground, palette.background) >= 4.5, `${mode} texte sur fond`);
    assert.ok(wcagContrast(palette["muted-foreground"], palette.background) >= 4.5, `${mode} texte secondaire`);
    assert.ok(wcagContrast(palette["primary-foreground"], palette.primary) >= 4.5, `${mode} bouton principal`);
    assert.ok(wcagContrast(palette["secondary-foreground"], palette.secondary) >= 4.5, `${mode} bouton secondaire`);
    assert.ok(wcagContrast(palette["accent"], palette.background) >= 4.5, `${mode} onglet actif`);
  }
  assert.ok(themes.themeCss().includes('html[data-theme="black-white"]'));
  assert.ok(themes.themeCss().includes('html.dark[data-theme="black-white"]'));
  assert.equal(themes.DEFAULT_THEME_ID, "cyber-violet", "le thème par défaut ne change pas");
});
