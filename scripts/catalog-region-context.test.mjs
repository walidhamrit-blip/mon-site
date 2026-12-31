#!/usr/bin/env node
/**
 * Cartes produits et filtres CONTEXTUALISÉS à la région (08/12/2026).
 *
 * Reproduit exactement le scénario signalé par le propriétaire :
 *
 *   Région « السعودية » + catégorie « بطاقة هدايا » montrait :
 *     - PlayStation avec badge « الولايات المتحدة » et 10,80 USDT
 *       → c'était la coupure US, la moins chère du CATALOGUE, alors que la
 *         seule offre vendable sur place est « SAR 70 » = 19,10 USDT.
 *     - Steam et Xbox « عالمية » → légitime (coupures GLOBAL uniquement).
 *
 * Les montants ci-dessous sont ceux du catalogue réel (`digital-seed.ts`).
 * Aucune donnée n'est modifiée : ces tests portent sur la DÉCISION d'affichage.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  denominationsForRegion,
  hasNoOfferInRegion,
  lowestPriceInRegion,
  primaryRegionInContext,
} from "../src/lib/catalog-region.ts";

/* ------------------------- fiches du catalogue réel ----------------------- */

const cut = (id, region, priceUsd, available = true) => ({
  id,
  region,
  priceUsd,
  available,
});

/** PlayStation : coupures US (10/25/50 $) ET saoudiennes (SAR 70/100). */
const playstation = {
  slug: "playstation-store",
  regions: ["US", "SA", "AE", "EG", "global"],
  denominations: [
    cut("ps-10-us", "US", 10.8),
    cut("ps-25-us", "US", 25.9),
    cut("ps-50-us", "US", 50.5),
    cut("ps-70-sa", "SA", 19.1),
    cut("ps-100-sa", "SA", 27.2),
  ],
};

/** Google Play et Amazon : coupures US uniquement. */
const googlePlay = {
  slug: "google-play-gift",
  regions: ["US", "SA", "AE", "EG", "TR", "global"],
  denominations: [cut("gp-10", "US", 10.7), cut("gp-25", "US", 25.8), cut("gp-50", "US", 50.5)],
};
const amazon = {
  slug: "amazon-gift-card",
  regions: ["US", "AE", "SA", "EG", "global"],
  denominations: [cut("az-10", "US", 10.6), cut("az-25", "US", 25.7)],
};

/** Steam et Xbox : coupures GLOBAL uniquement (portée mondiale fournisseur). */
const steam = {
  slug: "steam-wallet",
  regions: ["global", "US", "EU", "TR", "SA", "AE", "EG"],
  denominations: [
    cut("sw-5", "global", 5.4),
    cut("sw-10", "global", 10.6),
    cut("sw-25", "global", 25.9),
  ],
};
const xbox = {
  slug: "xbox-gift-card",
  regions: ["US", "EU", "SA", "AE", "global"],
  denominations: [cut("xb-10", "global", 10.8), cut("xb-25", "global", 25.9)],
};

/* ======================================================================== */
/*  1. LE SCÉNARIO DE LA CAPTURE : Arabie saoudite                        */
/* ======================================================================== */

test("SA + PlayStation : badge السعودية, jamais الولايات المتحدة", () => {
  assert.equal(
    primaryRegionInContext(playstation, "SA"),
    "SA",
    "la coupure la moins chère proposable en SA est SAR 70",
  );
  assert.notEqual(primaryRegionInContext(playstation, "SA"), "US");
});

test("SA + PlayStation : prix = SAR 70 (19,10), jamais le minimum US (10,80)", () => {
  assert.equal(lowestPriceInRegion(playstation, "SA"), 19.1);
  // Le défaut d'origine : 10.80 était le minimum TOUTES régions.
  assert.notEqual(lowestPriceInRegion(playstation, "SA"), 10.8);
  assert.equal(Math.min(...playstation.denominations.map((d) => d.priceUsd)), 10.8);
});

test("SA + PlayStation : aucune coupure US n'est proposée", () => {
  const offered = denominationsForRegion(playstation.denominations, "SA");
  assert.deepEqual(
    offered.map((d) => d.id),
    ["ps-70-sa", "ps-100-sa"],
    "seules les coupures saoudiennes restent sélectionnables",
  );
  assert.equal(
    offered.some((d) => d.region === "US"),
    false,
    "une coupure US ne doit pas rester sélectionnable depuis l'Arabie saoudite",
  );
});

test("SA + Google Play et Amazon : aucune offre vendable sur place", () => {
  for (const product of [googlePlay, amazon]) {
    assert.equal(
      hasNoOfferInRegion(product, "SA"),
      true,
      `${product.slug} n'a aucune coupure saoudienne`,
    );
    assert.deepEqual(denominationsForRegion(product.denominations, "SA"), []);
    assert.equal(lowestPriceInRegion(product, "SA"), null, "aucun prix ne doit être fabriqué");
  }
});

test("SA + Steam et Xbox : badge mondial conservé (coupures GLOBAL confirmées)", () => {
  for (const product of [steam, xbox]) {
    assert.equal(primaryRegionInContext(product, "SA"), "GLOBAL");
    assert.ok(lowestPriceInRegion(product, "SA") != null);
    assert.equal(
      denominationsForRegion(product.denominations, "SA").length,
      product.denominations.length,
      "les coupures mondiales restent proposables partout",
    );
  }
});

/* ======================================================================== */
/*  2. AUTRES RÉGIONS EXIGÉES PAR LE CAHIER DES CHARGES                    */
/* ======================================================================== */

test("EG : PlayStation absent — aucune coupure égyptienne", () => {
  assert.equal(hasNoOfferInRegion(playstation, "EG"), true);
  assert.deepEqual(denominationsForRegion(playstation.denominations, "EG"), []);
  assert.equal(lowestPriceInRegion(playstation, "EG"), null);
});

test("AE : Google Play et Amazon absents — aucune coupure émiratie", () => {
  for (const product of [googlePlay, amazon]) {
    assert.equal(hasNoOfferInRegion(product, "AE"), true);
    assert.deepEqual(denominationsForRegion(product.denominations, "AE"), []);
  }
});

test("US : PlayStation retrouve ses coupures américaines et le prix 10,80", () => {
  const offered = denominationsForRegion(playstation.denominations, "US");
  assert.deepEqual(offered.map((d) => d.id), ["ps-10-us", "ps-25-us", "ps-50-us"]);
  assert.equal(primaryRegionInContext(playstation, "US"), "US");
  assert.equal(lowestPriceInRegion(playstation, "US"), 10.8);
});

test("les coupures masquées en SA restent disponibles dans LEUR région", () => {
  // Rien n'est supprimé du catalogue : la fiche garde ses 5 coupures.
  assert.equal(playstation.denominations.length, 5);
  // Et elles réapparaissent dès qu'on change de contexte.
  assert.equal(denominationsForRegion(playstation.denominations, "US").length, 3);
  assert.equal(denominationsForRegion(playstation.denominations, "SA").length, 2);
  assert.equal(denominationsForRegion(playstation.denominations, "all").length, 5);
});

test("multi-régions : PlayStation propose SA et US selon le contexte, sans mélange", () => {
  const sa = denominationsForRegion(playstation.denominations, "SA").map((d) => d.region);
  const us = denominationsForRegion(playstation.denominations, "US").map((d) => d.region);
  assert.deepEqual([...new Set(sa)], ["SA"]);
  assert.deepEqual([...new Set(us)], ["US"]);
});

/* ======================================================================== */
/*  3. Coupures non vendables et contexte global                          */
/* ======================================================================== */

test("une coupure en rupture n'est jamais proposée, même dans sa région", () => {
  const product = {
    regions: ["SA"],
    denominations: [cut("ok", "SA", 19.1, true), cut("out", "SA", 9.9, false)],
  };
  const offered = denominationsForRegion(product.denominations, "SA");
  assert.deepEqual(offered.map((d) => d.id), ["ok"]);
  assert.equal(lowestPriceInRegion(product, "SA"), 19.1, "le prix ignore la rupture");
});

test("contexte « all » : la vitrine non filtrée garde tout le catalogue", () => {
  assert.equal(denominationsForRegion(playstation.denominations, "all").length, 5);
  assert.equal(lowestPriceInRegion(playstation, "all"), 10.8);
});

test("une coupure mondiale et une coupure locale : la moins chère décide du badge", () => {
  const mixed = {
    regions: ["SA", "global"],
    denominations: [cut("local", "SA", 19.1), cut("world", "global", 12.0)],
  };
  assert.equal(primaryRegionInContext(mixed, "SA"), "GLOBAL", "la mondiale est moins chère");
  assert.equal(lowestPriceInRegion(mixed, "SA"), 12.0);
  // Les deux restent proposables : la locale n'est pas masquée par la mondiale.
  assert.equal(denominationsForRegion(mixed.denominations, "SA").length, 2);
});

test("déterminisme : le badge ne dépend pas de l'ordre du tableau", () => {
  const reversed = {
    regions: ["SA"],
    denominations: [...playstation.denominations].reverse(),
  };
  assert.equal(primaryRegionInContext(reversed, "SA"), "SA");
  assert.equal(lowestPriceInRegion(reversed, "SA"), 19.1);
});

test("fiche sans aucune coupure vendable : aucun prix inventé", () => {
  const comingSoon = { regions: ["US", "EG"], denominations: [] };
  assert.equal(lowestPriceInRegion(comingSoon, "EG"), null);
  assert.equal(hasNoOfferInRegion(comingSoon, "EG"), true);
  // Le repli du badge suit les zones déclarées (fiche annoncée, pas chiffrée).
  assert.equal(primaryRegionInContext(comingSoon, "EG"), "US");
});
