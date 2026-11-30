#!/usr/bin/env node
/**
 * Tests comportementaux de la sélection des catégories FazerCards —
 * `node --test scripts/fazercards-catalog-select.test.mjs`
 *
 * Le module testé est PUR (aucun import) : Node ≥ 22.18 lit directement le
 * TypeScript à syntaxe effaçable, donc on teste le VRAI code exécuté.
 *
 * Pannes couvertes :
 *   - 03/11/2026 : « GooglePlay » (sans espace) n'était pas reconnue comme
 *     marque prioritaire « google play » → jamais synchronisée ;
 *   - 03/11/2026 : le plafond tronquait les marques prioritaires → non
 *     seulement les marques tardives, mais aussi les variantes régionales
 *     classées en dernier dans une marque (ex. « Google Play (US) » en ordre
 *     alphabétique) n'étaient jamais synchronisées.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  brandPriority,
  familyBudgetSliceMs,
  nextRestOffset,
  normalizeBrandText,
  PRIORITY_BRANDS,
  REST_WINDOW_FLOOR,
  selectCategories,
} from "../src/lib/fazercards-catalog-select.ts";

const GOOGLE_PLAY = PRIORITY_BRANDS.indexOf("google play");
const NOT_PRIORITY = PRIORITY_BRANDS.length;

test("normalizeBrandText : casse, accents et séparateurs supprimés", () => {
  assert.equal(normalizeBrandText("Google Play (US)"), "googleplayus");
  assert.equal(normalizeBrandText("GooglePlay"), "googleplay");
  assert.equal(normalizeBrandText("google-play"), "googleplay");
  assert.equal(normalizeBrandText("  ÉPIC   Games "), "epicgames");
  assert.equal(normalizeBrandText(""), "");
});

test("brandPriority reconnaît les variantes de nommage de Google Play", () => {
  assert.equal(brandPriority("Google Play (US)"), GOOGLE_PLAY);
  assert.equal(brandPriority("GooglePlay"), GOOGLE_PLAY);
  assert.equal(brandPriority("GOOGLE-PLAY GIFT CARD"), GOOGLE_PLAY);
  assert.equal(brandPriority("google play saudi arabia"), GOOGLE_PLAY);
  assert.ok(brandPriority("PlayStation (SA)") < GOOGLE_PLAY, "PlayStation avant Google Play");
  assert.equal(brandPriority("Steam Wallet (EU)"), PRIORITY_BRANDS.indexOf("steam"));
});

test("brandPriority : une catégorie inconnue n'est pas prioritaire", () => {
  assert.equal(brandPriority("Apex Legends Mobile"), NOT_PRIORITY);
  assert.equal(brandPriority(""), NOT_PRIORITY);
  assert.equal(brandPriority("Some Random Brand"), NOT_PRIORITY);
});

test("selectCategories : TOUTES les variantes prioritaires sont retenues, même au-delà du plafond", () => {
  // 50 PlayStation + 5 GooglePlay (US en dernier, ordre alphabétique API) + 100 autres.
  const items = [
    ...Array.from({ length: 50 }, (_, i) => `PlayStation (R${i})`),
    ...["GooglePlay (AE)", "GooglePlay (EG)", "GooglePlay (SA)", "GooglePlay (TR)", "GooglePlay (US)"],
    ...Array.from({ length: 100 }, (_, i) => `Marque diverse ${i}`),
  ];
  const { selected, nextOffset } = selectCategories(items, (x) => x, 20, 0);
  const google = selected.filter((x) => brandPriority(x) === GOOGLE_PLAY);
  // Avant le correctif, le plafond de 20 ne retenait que des PlayStation :
  // Google Play (US) n'avait aucun slot.
  assert.equal(google.length, 5, `les 5 variantes Google Play doivent être retenues, reçu ${google.length}`);
  assert.ok(selected.includes("GooglePlay (US)"), "la variante US (classée en dernier) est retenue");
  // 55 prioritaires + la fenêtre plancher du reste (prioritaires ≥ plafond 20) :
  // la longue traîne est désormais tentée aussi, après les prioritaires.
  assert.equal(selected.length, 55 + REST_WINDOW_FLOOR,
    "toutes les prioritaires d'abord, puis la fenêtre plancher du reste");
  assert.equal(selected[54], "GooglePlay (US)",
    "les prioritaires occupent les 55 premières places (PlayStation puis Google Play)");
  assert.equal(selected[55], "Marque diverse 0", "la fenêtre du reste arrive après");
  assert.equal(nextOffset, REST_WINDOW_FLOOR, "la fenêtre démarre au début du reste");
});

test("selectCategories : le plafond ne s'applique qu'à la fenêtre glissante sur le reste", () => {
  const items = [
    "Steam (EU)",
    "Google Play (US)",
    ...Array.from({ length: 25 }, (_, i) => `Autre ${i}`),
  ];
  const first = selectCategories(items, (x) => x, 10, 0);
  assert.equal(first.selected.length, 10, "2 prioritaires + 8 du reste");
  assert.deepEqual(first.selected.slice(0, 2).sort(), ["Google Play (US)", "Steam (EU)"]);
  assert.deepEqual(first.selected.slice(2), Array.from({ length: 8 }, (_, i) => `Autre ${i}`));
  assert.equal(first.nextOffset, 8);

  const second = selectCategories(items, (x) => x, 10, first.nextOffset);
  assert.deepEqual(second.selected.slice(2), Array.from({ length: 8 }, (_, i) => `Autre ${8 + i}`));
  assert.equal(second.nextOffset, 16);

  // Bouclage de la rotation : offset 24 → Autre 24 puis enveloppe 0..6.
  const third = selectCategories(items, (x) => x, 10, 24);
  assert.deepEqual(third.selected.slice(2), [
    "Autre 24",
    ...Array.from({ length: 7 }, (_, i) => `Autre ${i}`),
  ]);
  assert.equal(third.nextOffset, 7);
});

test("selectCategories : sans reste, nextOffset vaut 0", () => {
  const items = ["Google Play (US)", "Steam (EU)"];
  const { selected, nextOffset } = selectCategories(items, (x) => x, 80, 0);
  assert.equal(selected.length, 2);
  assert.equal(nextOffset, 0);
});

test("selectCategories : plafond supérieur au nombre d'items retourne tout", () => {
  const items = ["Google Play (US)", "PlayStation (SA)", "Autre chose"];
  const { selected } = selectCategories(items, (x) => x, 80, 0);
  assert.equal(selected.length, 3);
});

test("selectCategories : les prioritaires restent prioritaires même avec un plafond de 1", () => {
  const items = ["Google Play (US)", "PlayStation (SA)", "Autre 1", "Autre 2"];
  const { selected, priorityCount } = selectCategories(items, (x) => x, 1, 0);
  // TOUTES les prioritaires sont retenues, quel que soit le plafond…
  assert.ok(selected.includes("Google Play (US)"));
  assert.ok(selected.includes("PlayStation (SA)"));
  assert.equal(priorityCount, 2);
  // …et le reste n'entre QU'APRÈS elles (fenêtre plancher, voir plus bas).
  assert.ok(selected.indexOf("Google Play (US)") < selected.indexOf("Autre 1"));
});

test("selectCategories : les prioritaires sous le plafond laissent la fenêtre au reste", () => {
  const items = ["Google Play (US)", "PlayStation (SA)", ...Array.from({ length: 25 }, (_, i) => `Autre ${i}`)];
  const { selected, restTaken, restLength } = selectCategories(items, (x) => x, 10, 0);
  // 2 prioritaires + 8 restes (plafond 10) : comportement historique conservé.
  assert.equal(selected.length, 10);
  assert.equal(restTaken, 8);
  assert.equal(restLength, 25);
});

test("selectCategories : prioritaires ≥ plafond → fenêtre plancher pour la longue traîne", () => {
  // Panne du 30/11/2026 : 400 cartes prioritaires pour un plafond de 80 →
  // remaining = 0 → la longue traîne n'entrait JAMAIS. Désormais un lot du
  // reste est au moins tenté à chaque passe.
  const items = [
    ...Array.from({ length: 400 }, (_, i) => `PlayStation (${i})`),
    ...Array.from({ length: 60 }, (_, i) => `Autre ${i}`),
  ];
  const { selected, priorityCount, restTaken, restLength } = selectCategories(items, (x) => x, 80, 0);
  assert.equal(priorityCount, 400, "toutes les prioritaires, plafond ou pas");
  assert.equal(restTaken, REST_WINDOW_FLOOR);
  assert.equal(restLength, 60);
  assert.equal(selected.length, 400 + REST_WINDOW_FLOOR);
  // Les prioritaires passent toujours avant la fenêtre du reste.
  assert.equal(selected[0], "PlayStation (0)");
  assert.equal(selected[400], "Autre 0");
});

test("nextRestOffset : la rotation n'avance que sur le réellement traité", () => {
  // Fenêtre reportée (0 traité) → on retentera LA MÊME fenêtre.
  assert.equal(nextRestOffset(40, 0, 60), 40);
  // 25 catégories du reste traitées → on repart à 65 % 60.
  assert.equal(nextRestOffset(40, 25, 60), 5);
  // Tour complet traité depuis 40 → on repart de 40 (cycle complet).
  assert.equal(nextRestOffset(40, 60, 60), 40);
  // Aucun reste → 0.
  assert.equal(nextRestOffset(0, 0, 0), 0);
  // Entrées invalides sans exception.
  assert.ok(Number.isFinite(nextRestOffset(Number.NaN, Number.NaN, 60)));
});

/* -------------------- Part garantie par famille -------------------- */

test("familyBudgetSliceMs : le budget par défaut donne ~1/3 par famille", () => {
  // Défaut : 25 000 ms pour 3 familles (top-ups, cartes, clés de jeux).
  const slice = familyBudgetSliceMs(25_000, 3);
  assert.equal(slice, 8_333);
});

test("familyBudgetSliceMs : chaque famille reçoit au moins 3 secondes", () => {
  assert.ok(familyBudgetSliceMs(25_000, 3) >= 3_000);
  assert.ok(familyBudgetSliceMs(9_000, 3) >= 3_000);
  assert.ok(familyBudgetSliceMs(3_000, 3) >= 3_000, "même le budget minimal garde un plancher utile");
});

test("familyBudgetSliceMs : entrées invalides sans exception", () => {
  assert.ok(Number.isFinite(familyBudgetSliceMs(Number.NaN, 3)));
  assert.ok(Number.isFinite(familyBudgetSliceMs(25_000, Number.NaN)));
  assert.ok(Number.isFinite(familyBudgetSliceMs(-5, 0)));
  assert.equal(familyBudgetSliceMs(0, 3), 3_000, "le plancher protège même un budget nul");
});
