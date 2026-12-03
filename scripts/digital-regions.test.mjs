#!/usr/bin/env node
/**
 * Libellés de région et badge de région des cartes — garde-fous du noyau PUR
 * (`src/lib/digital-types.ts` + `src/lib/catalog-labels.ts`).
 *
 * Contexte : la vitrine vend des recharges de jeux déclinées par zone
 * (« Blood Strike » et « Blood Strike (Mena) », Free Fire MENA/EU…). Trois
 * bugs d'étiquetage sont figés ici :
 *   1. le site n'affichait PAS la zone MENA (code brut au lieu d'un libellé) ;
 *   2. deux graphies du « global » coexistaient (« عالمي » site vs
 *      « عالمية » bot/Mini App) ;
 *   3. le badge de carte reprenait `regions[0]` — une métadonnée « GLOBAL »
 *      périmée faisait afficher « عالمية » à la variante MENA, indiscernable
 *      de la variante mondiale.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  displayedRegions,
  primaryRegionOf,
  productDisplayName,
  regionLabel,
} from "../src/lib/digital-types.ts";
import { regionName } from "../src/lib/catalog-labels.ts";

/* ------------------------------ regionLabel ------------------------------ */

test("regionLabel : la zone MENA a un libellé compact (plus jamais le code brut)", () => {
  assert.equal(regionLabel("MENA", "en"), "MENA");
  assert.equal(regionLabel("mena", "ar"), "MENA");
  assert.equal(regionLabel(" ROW ", "ar"), "باقي العالم");
  // Zone CIS (Steam Wallet CIS, fiches maison) : libellé compact en badge.
  assert.equal(regionLabel("CIS", "en"), "CIS");
  assert.equal(regionLabel("cis", "ar"), "روسيا والدول المستقلة");
});

test("regionLabel : « global » unifié avec le bot et la Mini App (« عالمية »)", () => {
  assert.equal(regionLabel("GLOBAL", "ar"), "عالمية");
  assert.equal(regionLabel("global", "en"), "Global");
});

test("regionLabel : les pays gardent leur libellé compact figé par le SEO", () => {
  assert.equal(regionLabel("SA", "ar"), "السعودية");
  assert.equal(regionLabel("SA", "en"), "Saudi Arabia");
  assert.equal(regionLabel("UK", "ar"), "المملكة المتحدة");
  // Figé par digital-seo.test.mjs (« Free Fire (Europe) »).
  assert.equal(regionLabel("EU", "en"), "Europe");
  assert.equal(regionLabel("EU", "ar"), "أوروبا");
});

test("regionLabel : tout code connu de catalog-labels est traduit (FR, LATAM…)", () => {
  assert.equal(regionLabel("FR", "ar"), "فرنسا");
  assert.equal(regionLabel("fr", "en"), "France");
  assert.equal(regionLabel("LATAM", "ar"), "أمريكا اللاتينية");
  assert.equal(regionName("MENA", "ar"), "الشرق الأوسط وشمال إفريقيا");
});

test("regionLabel : code inconnu affiché tel quel, vide → vide", () => {
  assert.equal(regionLabel("xx", "en"), "XX");
  assert.equal(regionLabel("", "en"), "");
});

/* ---------------------------- primaryRegionOf ---------------------------- */

test("primaryRegionOf : la région du montant le moins cher vendable gagne", () => {
  assert.equal(
    primaryRegionOf({
      regions: ["GLOBAL"],
      denominations: [
        { available: true, priceUsd: 3.13, region: "GLOBAL" },
        { available: true, priceUsd: 1.5, region: "MENA" },
      ],
    }),
    "MENA",
  );
  // Égalité de prix : le premier montant du catalogue reste stable.
  assert.equal(
    primaryRegionOf({
      regions: [],
      denominations: [
        { available: true, priceUsd: 1.5, region: "MENA" },
        { available: true, priceUsd: 1.5, region: "GLOBAL" },
      ],
    }),
    "MENA",
  );
});

test("primaryRegionOf : montants indisponibles ou sans région ignorés", () => {
  assert.equal(
    primaryRegionOf({
      regions: ["SA"],
      denominations: [
        { available: false, priceUsd: 0.5, region: "LY" },
        { available: true, priceUsd: 2, region: "" },
        { available: true, priceUsd: 0, region: "GLOBAL" },
      ],
    }),
    "SA",
    "aucun montant vendable exploitable → métadonnée de la fiche",
  );
});

test("primaryRegionOf : repli GLOBAL quand rien n'est renseigné", () => {
  assert.equal(primaryRegionOf({ regions: [], denominations: [] }), "GLOBAL");
  assert.equal(primaryRegionOf({}), "GLOBAL");
  assert.equal(primaryRegionOf({ regions: ["mena"], denominations: [] }), "mena");
});

/* ---------------------------- displayedRegions --------------------------- */

test("displayedRegions : les régions vendables d'abord, la métadonnée périmée ignorée", () => {
  const product = {
    regions: ["GLOBAL"],
    denominations: [
      { available: true, region: "MENA" },
      { available: true, region: "mena" },
      { available: false, region: "GLOBAL" },
    ],
  };
  assert.deepEqual(displayedRegions(product), ["MENA"]);
});

test("displayedRegions : fiche sans montant → régions annoncées (coming_soon)", () => {
  assert.deepEqual(
    displayedRegions({ regions: ["SA", "AE"], denominations: [] }),
    ["SA", "AE"],
  );
  assert.deepEqual(displayedRegions({ regions: [], denominations: [] }), []);
});

/* --------------------------- productDisplayName -------------------------- */

test("productDisplayName : préfixe de famille et qualificatif de région retirés", () => {
  // Graphie fautive réellement présente dans le catalogue (« شدن لعبٍ »).
  assert.equal(
    productDisplayName(
      { titleAr: "شدن لعبٍ — Blood Strike (Mena)", titleEn: "Game Top-Up — Blood Strike (Mena)" },
      "ar",
    ),
    "Blood Strike",
  );
  assert.equal(
    productDisplayName(
      { titleAr: "شحن لعبة — Free Fire (MENA)", titleEn: "Game Top-Up — Free Fire (MENA)" },
      "en",
    ),
    "Free Fire",
  );
  // Qualificatifs arabes aussi.
  assert.equal(
    productDisplayName({ titleAr: "شحن لعبة — PUBG Mobile (تلقائي)", titleEn: "x" }, "ar"),
    "PUBG Mobile",
  );
  // Éditions du nom conservées : pas de parenthèse arbitraire retirée.
  assert.equal(
    productDisplayName({ titleAr: "x", titleEn: "Minecraft: Java & Bedrock Edition" }, "en"),
    "Minecraft: Java & Bedrock Edition",
  );
  // Nom vide → brut (jamais vide).
  assert.equal(productDisplayName({ titleAr: "", titleEn: "" }, "ar"), "");
});
