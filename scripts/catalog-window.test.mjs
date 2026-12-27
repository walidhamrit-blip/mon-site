import test from "node:test";
import assert from "node:assert/strict";
import {
  PUBLIC_CATALOG_MAX,
  PUBLIC_CATALOG_MAX_MAX,
  PUBLIC_CATALOG_MAX_MIN,
  PUBLIC_CATALOG_PINNED_MAX,
  publicCatalogMax,
  publicCatalogPinnedIds,
  windowCatalogByDemand,
} from "../src/lib/catalog-window-core.ts";

const product = (id) => ({ id, slug: id, titleAr: "", titleEn: "" });
const catalogue = (n) => Array.from({ length: n }, (_, i) => product(`p${i}`));

test("sous la fenêtre, le catalogue est renvoyé tel quel (aucun effet)", () => {
  const products = catalogue(50);
  const result = windowCatalogByDemand(products, {}, 600);
  assert.equal(result, products, "même référence : aucun travail inutile");
});

test("au-dessus de la fenêtre, on garde les plus demandés", () => {
  const products = catalogue(10);
  const demand = { p8: 40, p3: 12, p9: 7 };
  // Les 3 plus demandés + la première fiche sans commande (ordre fournisseur),
  // restituées dans l'ordre d'affichage d'origine.
  const kept = windowCatalogByDemand(products, demand, 4).map((p) => p.id);
  assert.deepEqual(kept, ["p0", "p3", "p8", "p9"]);
});

test("l'ordre d'affichage d'origine est préservé, pas l'ordre de popularité", () => {
  const products = [product("a"), product("b"), product("c"), product("d")];
  const kept = windowCatalogByDemand(products, { d: 100, b: 50 }, 2).map((p) => p.id);
  assert.deepEqual(kept, ["b", "d"], "sélection par demande, rendu dans l'ordre fournisseur");
});

test("sans aucune commande, on garde l'ordre du fournisseur (les N premiers)", () => {
  const kept = windowCatalogByDemand(catalogue(10), {}, 3).map((p) => p.id);
  assert.deepEqual(kept, ["p0", "p1", "p2"]);
});

test("une table de demande en Map est acceptée (lecture base)", () => {
  const demand = new Map([["p5", 9]]);
  const kept = windowCatalogByDemand(catalogue(10), demand, 2).map((p) => p.id);
  assert.deepEqual(kept, ["p0", "p5"]);
});

test("la fenêtre ne renvoie jamais une liste vide", () => {
  const products = catalogue(5);
  assert.equal(windowCatalogByDemand(products, {}, 0).length, 5);
  assert.equal(windowCatalogByDemand(products, {}, 2).length, 2);
  assert.equal(windowCatalogByDemand(products, {}, Number.NaN).length, 5);
});

test("la taille par défaut est 600 fiches", () => {
  assert.equal(PUBLIC_CATALOG_MAX, 600);
  assert.equal(windowCatalogByDemand(catalogue(1238), {}, PUBLIC_CATALOG_MAX).length, 600);
});

test("le réglage par variable d'environnement est borné", () => {
  assert.equal(publicCatalogMax({}), 600);
  assert.equal(publicCatalogMax({ CATALOG_PUBLIC_MAX: "350" }), 350);
  assert.equal(publicCatalogMax({ CATALOG_PUBLIC_MAX: " 800 " }), 800);
  // Valeurs fautives : on retombe sur le défaut, jamais sur une boutique vide.
  assert.equal(publicCatalogMax({ CATALOG_PUBLIC_MAX: "abc" }), 600);
  assert.equal(publicCatalogMax({ CATALOG_PUBLIC_MAX: "0" }), 600);
  assert.equal(publicCatalogMax({ CATALOG_PUBLIC_MAX: "-10" }), 600);
  assert.equal(publicCatalogMax({ CATALOG_PUBLIC_MAX: String(PUBLIC_CATALOG_MAX_MAX + 1) }), 600);
  assert.equal(publicCatalogMax({ CATALOG_PUBLIC_MAX: String(PUBLIC_CATALOG_MAX_MIN - 1) }), 600);
});

/* --------------------------- Fiches épinglées --------------------------- */

test("une fiche épinglée entre dans la fenêtre même sans aucune commande", () => {
  const demand = {};
  for (let i = 0; i < 10; i += 1) demand[`p${i}`] = 100 - i;
  const kept = windowCatalogByDemand(catalogue(10), demand, 3, ["p9"]).map((p) => p.id);
  assert.deepEqual(kept, ["p0", "p1", "p9"], "p9 épinglée passe devant p2");
});

test("un épinglé absent du catalogue est simplement ignoré", () => {
  const kept = windowCatalogByDemand(catalogue(5), {}, 2, ["inconnu"]).map((p) => p.id);
  assert.deepEqual(kept, ["p0", "p1"]);
});

test("les épinglés occupent une place : la fenêtre ne grossit pas", () => {
  const kept = windowCatalogByDemand(catalogue(10), {}, 4, ["p7", "p8"]).map((p) => p.id);
  assert.deepEqual(kept, ["p0", "p1", "p7", "p8"]);
  assert.equal(kept.length, 4);
});

test("plus d'épinglés que la fenêtre : aucun n'est perdu", () => {
  const kept = windowCatalogByDemand(catalogue(10), {}, 2, ["p5", "p6", "p7"]).map((p) => p.id);
  assert.deepEqual(kept, ["p5", "p6", "p7"]);
});

test("la liste d'épinglés est tolérante et bornée", () => {
  assert.deepEqual(publicCatalogPinnedIds({}), []);
  assert.deepEqual(
    publicCatalogPinnedIds({ CATALOG_PINNED_IDS: " fzr-a, FZR-B\n fzr-a ;fzr-c " }),
    ["fzr-a", "fzr-b", "fzr-c"],
    "casse normalisée, doublons ignorés, séparateurs multiples acceptés",
  );
  const many = Array.from({ length: PUBLIC_CATALOG_PINNED_MAX + 50 }, (_, i) => `p${i}`).join(",");
  assert.equal(publicCatalogPinnedIds({ CATALOG_PINNED_IDS: many }).length, PUBLIC_CATALOG_PINNED_MAX);
});

/* ------------------ Épinglés : id fournisseur vs slug d'URL ------------------ */

test("un épinglé collé depuis l'URL (tirets) matche l'id fournisseur (soulignés)", () => {
  const products = [
    { id: "fzr-topup-free_fire_bd", slug: "fzr-topup-free-fire-bd" },
    { id: "fzr-giftcard-amazon_sa", slug: "fzr-giftcard-amazon-sa" },
    { id: "fzr-generic-a", slug: "fzr-generic-a" },
  ];
  // Forme URL
  assert.deepEqual(
    windowCatalogByDemand(products, {}, 1, ["fzr-topup-free-fire-bd"]).map((p) => p.id),
    ["fzr-topup-free_fire_bd"],
  );
  // Forme identifiant fournisseur
  assert.deepEqual(
    windowCatalogByDemand(products, {}, 1, ["fzr-giftcard-amazon_sa"]).map((p) => p.id),
    ["fzr-giftcard-amazon_sa"],
  );
});
