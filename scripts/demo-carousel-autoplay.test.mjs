import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");

/**
 * Régression 2026-12-27 : le défilement automatique des bannières de sites
 * ne fonctionnait plus. Le `useInView` de framer-motion ne signalait jamais
 * l'entrée dans la vue (reproduit en DOM simulé : observer natif → true,
 * observer framer-motion → false), donc `playing` restait faux. Les deux
 * bannières visibles passent par le hook natif partagé, et une navigation
 * manuelle ne coupe plus le défilement définitivement (reprise après
 * 12 s d'inactivité ; seul le bouton Pause est définitif).
 */
test("le hook de visibilité repose sur IntersectionObserver natif", () => {
  assert.ok(existsSync("src/lib/use-element-in-view.ts"));
  const hook = read("src/lib/use-element-in-view.ts");
  assert.match(hook, /new IntersectionObserver\(/);
  assert.match(hook, /entry\.intersectionRatio >= threshold/);
  assert.match(hook, /observer\.disconnect\(\)/);
  // Sans IntersectionObserver, on dégrade en « visible » plutôt que figé.
  assert.match(hook, /typeof IntersectionObserver === "undefined"[\s\S]*setInView\(true\)/);
});

for (const [label, path] of [
  ["DemoCarousel", "src/components/demo-carousel.tsx"],
  ["HeroVisual", "src/components/hero-visual.tsx"],
]) {
  test(`${label} défile automatiquement et reprend après une navigation manuelle`, () => {
    const source = read(path);
    assert.match(source, /useElementInView/, label);
    assert.doesNotMatch(source, /useInView\(ref/, `${label} ne doit plus dépendre du useInView framer-motion`);
    assert.match(source, /autoPaused/, label);
    assert.match(source, /pauseBriefly/, label);
    assert.match(source, /12000/, `${label} : reprise automatique après 12 s`);
    // Le bouton Pause explicite reste définitif jusqu'au prochain appui.
    assert.match(source, /setPaused\(true\)/, label);
    assert.match(source, /setAutoPaused\(false\)/, label);
  });
}

test("la bannière défilante présente six sites", () => {
  assert.match(read("src/lib/demo-carousel-data.ts"), /DEMO_CAROUSEL_LIMIT = 6/);
});

test("DemoCarousel avance par minuteur quand la lecture est active", () => {
  const source = read("src/components/demo-carousel.tsx");
  assert.match(source, /SLIDE_DURATION_MS = 6500/);
  assert.match(source, /setTimeout\(\(\) => \{\s*setIndex\(\(value\) => \(value \+ 1\) % count\);/);
  assert.match(source, /!autoPaused/);
  assert.match(source, /inView/);
});

test("la capture remplit sa scène et s'ouvre en plein écran", () => {
  const css = read("src/components/demo-carousel.module.css");
  const source = read("src/components/demo-carousel.tsx");
  // 16/10 = le format des captures : la scène ne se déforme plus, sinon `cover`
  // rognait l'aperçu (une `max-height` bloquait la hauteur sous la largeur).
  assert.match(css, /aspect-ratio: 16 \/ 10;/);
  const stage = css.match(/\.stage \{[^}]*\}/);
  assert.ok(stage, "règle .stage attendue");
  const declarations = stage[0].replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(declarations, /max-height|min-height/);
  assert.match(declarations, /width: 100%;/);
  assert.match(declarations, /aspect-ratio: 16 \/ 10;/);
  // L'image couvre toujours la scène, quelle que soit la taille servie.
  assert.match(css, /\.image \{[\s\S]*?position: absolute;[\s\S]*?inset: 0;[\s\S]*?width: 100%;[\s\S]*?height: 100%;[\s\S]*?object-fit: cover;/);
  // Plein écran : portail sur `body`, fermeture par Échap, lecture suspendue.
  assert.match(source, /createPortal\(/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /document\.body\.style\.overflow = "hidden"/);
  assert.match(source, /pageVisible &&\s*!fullscreen/);
  assert.match(css, /\.fullscreen \{[\s\S]*?position: fixed;[\s\S]*?inset: 0;/);
  assert.match(css, /\.fullscreenImage \{[\s\S]*?object-fit: contain;/);
});

test("sur mobile, la bannière montre la capture entière (aucun recadrage)", () => {
  const css = read("src/components/demo-carousel.module.css");
  // Régression 2026-12-30 : la scène mobile passait en 4/5 avec une hauteur
  // minimale, alors que les captures sont en 16/10 et que l'image était en
  // `cover`. L'aperçu était agrandi pour remplir la hauteur du cadre : on n'en
  // voyait que la moitié en largeur sur téléphone (et il était flou).
  const stageRules = [...css.matchAll(/\.stage\s*\{[^}]*\}/g)];
  assert.ok(stageRules.length >= 2, "la scène doit aussi être redéclarée sur mobile");
  for (const rule of stageRules) {
    const declarations = rule[0].replace(/\/\*[\s\S]*?\*\//g, "");
    // Aucune hauteur imposée : c'est elle qui cassait le rapport de la scène.
    assert.doesNotMatch(declarations, /min-height|max-height/, "aucune hauteur imposée");
  }

  const mobile = css.match(/@media \(max-width: 700px\)\s*\{[\s\S]*?\n\}/);
  assert.ok(mobile, "bloc mobile attendu");
  // L'aperçu est affiché en entier, calé en haut de la scène : plus de `cover`
  // qui rognait la capture pour remplir un cadre plus haut que large.
  const image = mobile[0].match(/\.image\s*\{[^}]*\}/);
  assert.ok(image, "règle .image mobile attendue");
  assert.match(image[0], /object-fit: contain;/);
  assert.match(image[0], /object-position: 50% 0;/);
  // La légende tient sous la capture : pas de détail, pas de titre à rallonge.
  assert.match(mobile[0], /\.detail\s*\{\s*display: none;/);
  assert.match(mobile[0], /-webkit-line-clamp: 2;/);
  assert.match(css, /\.fullscreenImage \{[\s\S]*?object-fit: contain;/);
});
