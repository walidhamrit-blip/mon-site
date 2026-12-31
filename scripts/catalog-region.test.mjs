#!/usr/bin/env node
/**
 * Garde-fou du filtre régional de la vitrine `/codes` (audit du 08/12/2026).
 *
 * Trois défauts constatés en production sont figés ici pour ne pas revenir :
 *
 *  1. `GLOBAL` n'était jamais inclus dans une région. Un produit réellement
 *     mondial disparaissait du filtre « Égypte » alors que la règle
 *     commerciale du dépôt (`catalog-labels.ts`, `REGION_NOTES`) dit qu'il
 *     « works in any country, no regional restriction ».
 *
 *  2. La métadonnée `regions` primait sur la vendabilité. Une fiche déclarant
 *     `EG` dont toutes les coupures sont `US` s'affichait sous « Égypte » avec
 *     un badge « États-Unis » : le symptôme exact signalé par le propriétaire.
 *
 *  3. Le compteur d'une région et la liste filtrée ne parlaient pas du même
 *     ensemble (« مصر 4 » pour 8 fiches affichées).
 *
 * Les fiches de test reprennent les données RÉELLES du catalogue audité.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GLOBAL_REGION,
  facetRegions,
  isAggregateRegion,
  matchableZones,
  normalizeRegion,
  productIsGlobal,
  productMatchesRegion,
  regionUniverse,
  regionsOfProduct,
  sellableZonesOf,
  zonesOfProduct,
} from "../src/lib/catalog-region.ts";

/** Coupure : `zone` vendable et chiffrée (par défaut). */
const cut = (zone, price = 10, available = true) => ({
  region: zone,
  priceUsd: price,
  available,
});

/** Fiche de test : métadonnée `regions` + coupures réelles. */
const product = (slug, regions, denominations = []) => ({ slug, regions, denominations });

/* ======================================================================== */
/*  1. Règle GLOBAL « vendable partout » (règle commerciale existante)      */
/* ======================================================================== */

test("un produit réellement GLOBAL apparaît dans toute région pays", () => {
  const worldwide = product("robux-roblox", ["global"], [cut("global"), cut("global", 50)]);
  for (const region of ["EG", "SA", "AE", "US", "FR", "MA", "LY", "TR"]) {
    assert.equal(
      productMatchesRegion(worldwide, region),
      true,
      `un produit mondial doit être proposé sous ${region}`,
    );
  }
});

test("le filtre « Mondial » ne retient que les produits vraiment mondiaux", () => {
  const worldwide = product("spotify-premium", ["global"], [cut("global")]);
  const egyptian = product("eg-only", ["EG"], [cut("EG")]);
  const multiCountry = product("playstation-store", ["US", "SA", "AE", "EG", "global"], [
    cut("US"),
    cut("SA"),
  ]);
  assert.equal(productMatchesRegion(worldwide, GLOBAL_REGION), true);
  assert.equal(productMatchesRegion(egyptian, GLOBAL_REGION), false);
  // Déclarer « global » ne suffit pas : PlayStation n'a AUCUNE coupure mondiale.
  assert.equal(
    productIsGlobal(multiCountry),
    false,
    "une fiche multi-pays n'est pas un produit mondial",
  );
  assert.equal(productIsGlobal(worldwide), true);
});

/* ======================================================================== */
/*  2. La vendabilité prime sur la métadonnée  ← le symptôme signalé        */
/* ======================================================================== */

test("le cas PlayStation : déclaré EG, vendu US/SA, donc PAS proposé sous Égypte", () => {
  // Données réelles : digital-seed.ts:73
  const playstation = product("playstation-store", ["US", "SA", "AE", "EG", "global"], [
    cut("US", 10.8),
    cut("US", 25.9),
    cut("US", 50.5),
    cut("SA", 11.2),
    cut("SA", 27.1),
  ]);
  assert.equal(
    productMatchesRegion(playstation, "EG"),
    false,
    "aucun montant vendable en Égypte : la fiche ne doit pas y figurer",
  );
  assert.equal(productMatchesRegion(playstation, "US"), true);
  assert.equal(productMatchesRegion(playstation, "SA"), true);
  // Et surtout : plus de badge « US » dans une liste filtrée sur l'Égypte.
  assert.deepEqual(sellableZonesOf(playstation).sort(), ["SA", "US"]);
});

test("un produit strictement égyptien n'apparaît qu'en Égypte", () => {
  const egypt = product("eg-card", ["EG"], [cut("EG", 5)]);
  assert.equal(productMatchesRegion(egypt, "EG"), true);
  assert.equal(productMatchesRegion(egypt, "SA"), false);
  assert.equal(productMatchesRegion(egypt, "US"), false);
});

test("un produit multi-régions apparaît dans chacune de ses régions", () => {
  const multi = product("steam-wallet", ["global", "US", "EG"], [cut("global", 5), cut("EG", 6)]);
  for (const region of ["EG", "US", "SA"]) {
    assert.equal(productMatchesRegion(multi, region), true, `doit apparaître sous ${region}`);
  }
});

test("une coupure NON vendable ne rend pas le produit disponible dans son pays", () => {
  const soldOut = product("amazon-gift-card", ["US", "EG"], [
    cut("US", 10, true),
    cut("EG", 10, false), // rupture de stock
  ]);
  assert.equal(
    productMatchesRegion(soldOut, "EG"),
    false,
    "une coupure en rupture n'est pas une disponibilité",
  );
  assert.equal(productMatchesRegion(soldOut, "US"), true);
});

test("une coupure sans prix exploitable ne compte pas non plus", () => {
  const noPrice = product("nvidia-redeem", ["global"], [cut("global", 0), cut("US", -3)]);
  // Aucune coupure vendable ⇒ repli sur les zones déclarées : la fiche reste
  // trouvable (on ne retire pas une fiche annoncée du catalogue).
  assert.deepEqual(zonesOfProduct(noPrice), ["GLOBAL"]);
  assert.equal(productMatchesRegion(noPrice, "EG"), true);
});

test("une fiche annoncée sans montant vendable reste visible via ses régions déclarées", () => {
  const comingSoon = product("xbox-gift-card", ["US", "EU", "global"], []);
  assert.deepEqual(zonesOfProduct(comingSoon).sort(), ["EU", "GLOBAL", "US"]);
  assert.equal(productMatchesRegion(comingSoon, "US"), true);
  assert.equal(productMatchesRegion(comingSoon, "EG"), true, "mondiale ⇒ partout");
});

/* ======================================================================== */
/*  3. Compteurs de facettes = résultats réellement filtrés                  */
/* ======================================================================== */

test("le compteur d'une région égale le nombre de fiches que le clic affiche", () => {
  // Catalogue témoin calqué sur le vrai (métadonnées + coupures réelles).
  const catalog = [
    product("steam-wallet", ["global", "US", "EG"], [cut("global"), cut("EG")]),
    product("steam-account-topup", ["CIS"], [cut("CIS")]),
    product("playstation-store", ["US", "SA", "AE", "EG", "global"], [cut("US"), cut("SA")]),
    product("google-play-gift", ["US", "SA", "EG", "global"], [cut("US")]),
    product("robux-roblox", ["global"], [cut("global")]),
    product("nvidia-redeem", ["US", "EU", "global"], [cut("global")]),
  ];
  // Ensemble des facettes réellement affichées par le rail.
  const counted = facetRegions(catalog);

  const countedFor = (region) =>
    catalog.filter((item) => matchableZones(item, counted).includes(region)).length;
  const displayedFor = (region) =>
    catalog.filter((item) => productMatchesRegion(item, region)).length;

  for (const region of counted) {
    assert.equal(
      countedFor(region),
      displayedFor(region),
      `compteur ≠ résultats pour ${region} : un clic sur la facette mentirait`,
    );
  }

  // Vérification chiffrée sur Égypte :
  // steam-wallet (EG + mondial), robux (mondial), nvidia (mondial) ⇒ 3
  // playstation/google-play ont des coupures US/SA uniquement ⇒ exclues.
  assert.equal(displayedFor("EG"), 3);
  assert.equal(countedFor("EG"), 3, "le compteur du rail doit annoncer 3");
  // CIS : le produit CIS + les 3 produits mondiaux (valables partout, CIS
  // compris) — c'est la règle commerciale, pas un oubli.
  assert.equal(displayedFor("CIS"), 4, "produit CIS + 3 produits mondiaux");
  assert.equal(countedFor("CIS"), 4);

  // Une région proposée par le rail mais déclarée par aucune fiche (TR)…
  const withRail = facetRegions(catalog, ["TR"]);
  assert.equal(
    catalog.filter((item) => matchableZones(item, withRail).includes("TR")).length,
    displayedFor("TR"),
    "les produits mondiaux doivent être comptés dans une région vide du rail",
  );
  assert.equal(displayedFor("TR"), 3, "les 3 produits mondiaux, aucun régional turc");
});

test("un produit mondial est compté une fois dans CHAQUE région de l'univers", () => {
  const catalog = [product("robux", ["global"], [cut("global")]), product("eg", ["EG"], [cut("EG")])];
  const universe = regionUniverse(catalog);
  assert.deepEqual([...universe].sort(), ["EG", "GLOBAL"]);
  const zones = matchableZones(catalog[0], universe);
  assert.ok(zones.includes("EG") && zones.includes("GLOBAL"));
  assert.equal(zones.length, new Set(zones).size, "aucun doublon de comptage");
});

test("matchableZones ne double-compte jamais une zone", () => {
  const catalog = [
    product("multi", ["US", "EG"], [cut("US"), cut("US"), cut("EG"), cut("EG")]),
    product("worldwide", ["global"], [cut("global")]),
  ];
  const universe = regionUniverse(catalog);
  for (const item of catalog) {
    const zones = matchableZones(item, universe);
    assert.equal(zones.length, new Set(zones).size, `${item.slug} : zone comptée deux fois`);
  }
});

/* ======================================================================== */
/*  4. Zones agrégées : pas de dépliage inventé                             */
/* ======================================================================== */

test("MENA/CIS ne sont pas dépliés en pays faute de table commerciale", () => {
  const cis = product("steam-account-topup", ["CIS"], [cut("CIS")]);
  assert.equal(productMatchesRegion(cis, "CIS"), true);
  assert.equal(productMatchesRegion(cis, "EG"), false);
  assert.equal(isAggregateRegion("CIS"), true);
  assert.equal(isAggregateRegion("MENA"), true);
  assert.equal(isAggregateRegion("EG"), false);
  assert.equal(isAggregateRegion("US"), false);
});

/* ======================================================================== */
/*  5. Robustesse des fiches                                                */
/* ======================================================================== */

test("la casse et les espaces n'empêchent pas le filtrage", () => {
  const messy = product("messy", [" eg ", "Us"], [cut(" Us "), cut("global")]);
  assert.equal(productMatchesRegion(messy, "EG"), true, "via la coupure mondiale");
  assert.equal(productMatchesRegion(messy, "US"), true);
  assert.equal(productMatchesRegion(messy, "SA"), true, "mondiale ⇒ partout");
});

test("les helpers tolèrent les fiches incomplètes", () => {
  assert.deepEqual(regionsOfProduct({}), []);
  assert.deepEqual(regionsOfProduct({ regions: null, denominations: null }), []);
  assert.deepEqual(zonesOfProduct({ denominations: [{ region: null, available: true }] }), []);
  assert.deepEqual(
    regionsOfProduct({ regions: ["EG"], denominations: [{ region: null, available: true }] }),
    ["EG"],
  );
  assert.equal(normalizeRegion(" eg "), "EG");
  assert.equal(normalizeRegion(null), "");
  assert.equal(normalizeRegion(undefined), "");
});

test("regionsOfProduct (rail) conserve les zones déclarées, sans doublon", () => {
  // Le rail ne doit pas s'appauvrir : une région déclarée reste proposée même
  // si elle n'est plus vendable (prudence commerciale, pas de réduction).
  const card = product("rail", ["us", "US", " ", "EG"], [cut("us"), cut("global")]);
  assert.deepEqual(regionsOfProduct(card).sort(), ["EG", "GLOBAL", "US"]);
});

test("la région « all » ou vide n'applique aucun filtre", () => {
  const egypt = product("eg", ["EG"], [cut("EG")]);
  assert.equal(productMatchesRegion(egypt, "all"), true);
  assert.equal(productMatchesRegion(egypt, ""), true);
});
