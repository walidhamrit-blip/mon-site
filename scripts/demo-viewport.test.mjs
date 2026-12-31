import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(repoRoot, file), "utf8");
const viewer = read("src/components/live-site-frames.tsx");

const viewportModule = buildSync({
  entryPoints: [path.join(repoRoot, "src/lib/demo-viewport.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const {
  DEMO_VIEWPORT,
  DEMO_MOBILE_LANDSCAPE,
  getDesktopViewportLayout,
  getMobileViewport,
} = await import(
  `data:text/javascript;base64,${Buffer.from(viewportModule.outputFiles[0].text).toString("base64")}`
);

test("le mode Desktop demandé n'est pas remplacé par la largeur de l'appareil", () => {
  assert.match(viewer, /useState<"desktop" \| "mobile">\(initialMode\)/);
  assert.doesNotMatch(viewer, /window\.innerWidth\s*<\s*768/);
  assert.doesNotMatch(viewer, /matchMedia\(/);
});

test("Desktop tient dans la zone disponible sans modifier le viewport Mobile par défaut", () => {
  assert.deepEqual(DEMO_VIEWPORT, {
    desktop: { minWidth: 1280, minHeight: 800 },
    mobile: { width: 390, height: 844 },
  });
  assert.match(viewer, /data-viewport=\{mode\}/);
  assert.match(viewer, /getDesktopViewportLayout\(availableWidth, availableHeight\)/);
  assert.match(viewer, /width:\s*desktopLayout\.width \* desktopLayout\.scale/);
  assert.match(viewer, /height:\s*desktopLayout\.height \* desktopLayout\.scale/);
  assert.match(viewer, /transform:\s*`scale\(\$\{desktopLayout\.scale\}\)`/);
  assert.match(viewer, /width:\s*mobileViewport\.width/);
  assert.match(viewer, /height:\s*mobileViewport\.height/);

  for (const [availableWidth, availableHeight] of [
    [1280, 609],
    [1366, 657],
    [1440, 789],
    [390, 733],
    [1920, 1017],
  ]) {
    const layout = getDesktopViewportLayout(availableWidth, availableHeight);
    assert.ok(layout.width >= DEMO_VIEWPORT.desktop.minWidth);
    assert.ok(layout.height >= DEMO_VIEWPORT.desktop.minHeight);
    assert.ok(layout.scale <= 1);
    assert.ok(layout.width * layout.scale <= availableWidth + 1e-9);
    assert.ok(layout.height * layout.scale <= availableHeight + 1e-9);
  }

  const clippedDesktop = getDesktopViewportLayout(1280, 609);
  assert.equal(clippedDesktop.width, 1280);
  assert.equal(clippedDesktop.height, 800);
  assert.equal(clippedDesktop.scale, 609 / 800);
  assert.equal(clippedDesktop.height * clippedDesktop.scale, 609);
});

test("le mode Mobile propose un bouton Paysage et une consigne visible sur PC", () => {
  assert.deepEqual(DEMO_MOBILE_LANDSCAPE, { width: 844, height: 390 });
  assert.deepEqual(getMobileViewport("portrait"), DEMO_VIEWPORT.mobile);
  assert.deepEqual(getMobileViewport("landscape"), DEMO_MOBILE_LANDSCAPE);
  assert.match(viewer, /useState<MobileOrientation>\("portrait"\)/);
  assert.match(viewer, /getMobileViewport\(mobileOrientation\)/);
  assert.match(viewer, /mode === "mobile" &&/);
  assert.match(viewer, /data-mobile-orientation-controls/);
  assert.match(viewer, /aria-pressed=\{isMobileLandscape\}/);
  assert.match(viewer, /Rotate your phone to view the site in landscape/);
  assert.match(viewer, /data-mobile-orientation-controls[\s\S]*?hidden lg:flex/);
});

test("le Desktop du téléphone en paysage utilise toute la largeur avec défilement vertical", () => {
  const layout = getDesktopViewportLayout(844, 277, false);
  assert.equal(layout.width, 1280);
  assert.equal(layout.height, 800);
  assert.equal(layout.scale, 844 / 1280);
  assert.equal(layout.width * layout.scale, 844);
  assert.ok(layout.height * layout.scale > 277);
  assert.match(viewer, /orientationchange/);
  assert.match(viewer, /data-rotate-phone-prompt/);
  assert.match(viewer, /mode === "desktop"\s*&&\s*phoneViewport\.isPhone\s*&&\s*!phoneViewport\.isLandscape/);
  assert.match(viewer, /!siteFullscreen/);
  assert.match(viewer, /getDesktopViewportLayout\(availableWidth, availableHeight, false\)/);
});

test("le conteneur adapte le cadre sans créer de débordement de page", () => {
  assert.match(viewer, /min-h-0 overflow-auto overscroll-contain/);
  assert.match(viewer, /role="region"/);
  assert.match(viewer, /tabIndex=\{0\}/);
  assert.match(viewer, /aria-label=\{locale === "ar" \? "zone de démonstration" : "Demonstration viewport"\}/);
});

test("changer de mode conserve la même iframe et la même URL", () => {
  assert.equal((viewer.match(/<iframe/g) || []).length, 1);
  assert.match(viewer, /data-viewport-frame=\{mode\}/);
  assert.match(viewer, /key=\{`\$\{demo\.slug\}-\$\{reloadKey\}`\}/);
  assert.match(viewer, /src=\{getIframeSrc\(demo\.previewUrl\)\}/);
  assert.doesNotMatch(viewer, /key=\{`\$\{demo\.slug\}-\$\{mode\}/);
});

test("les deux points d'entrée demandent bien la vue Desktop", () => {
  for (const file of [
    "src/app/(site)/demos/[slug]/demo-viewer.tsx",
    "src/components/sections/identity-studio.tsx",
  ]) {
    assert.match(read(file), /initialMode="desktop"/, file);
  }
});

test("le plein écran du site masque les barres et conserve les deux sorties", () => {
  assert.match(viewer, /data-enter-site-fullscreen/);
  assert.match(viewer, /viewer\.requestFullscreen\(\)/);
  assert.match(viewer, /siteFullscreen \? "hidden" : "flex"/);
  assert.match(viewer, /data-open-site-new-tab/);
  assert.match(viewer, /data-exit-site-fullscreen/);
  assert.match(viewer, /event\.key === "Escape"/);
  assert.match(viewer, /siteFullscreen\s*\?\s*\{ width: "100%", height: "100%", flex: "1 1 0%" \}/);
  assert.match(viewer, /!siteFullscreen && \(config\.reservation/);
});
