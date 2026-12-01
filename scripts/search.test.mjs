import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchesDigitalSearch, matchesSearch, normalizeSearch } from "../src/lib/search.ts";

const game = {
  titleEn: "Game Key — Minecraft",
  titleAr: "مفتاح لعبة — ماينكرافت",
  platform: "Xbox",
  slug: "binance-payment-game",
  descriptionEn: "Pay with Binance or USDT",
  descriptionAr: "الدفع عبر Binance",
  featuresEn: ["Binance accepted"],
};

test("Binance in payment instructions, features or slug never matches a game", () => {
  assert.equal(matchesDigitalSearch(game, "binance"), false);
  assert.equal(matchesDigitalSearch(game, "USDT"), false);
  assert.equal(matchesDigitalSearch(game, "payment"), false);
});

test("literal names and platforms match regardless of casing and outer spaces", () => {
  for (const query of ["minecraft", "MINECRAFT", "  MineCraft  ", "mine", "xbox", "ماينكرافت"]) {
    assert.equal(matchesDigitalSearch(game, query), true, query);
  }
  assert.equal(matchesDigitalSearch({ ...game, titleEn: "Binance Gift Card" }, "binance"), true);
});

test("unknown and misspelled names produce zero products, never recommendations", () => {
  for (const query of ["binance", "minecrafz", "xyznotfound", "[.*]", "<script>"]) {
    assert.deepEqual([game].filter((product) => matchesDigitalSearch(product, query)), []);
  }
});

test("empty queries restore products; words cannot match across unrelated fields", () => {
  assert.equal(matchesDigitalSearch(game, "   "), true);
  assert.equal(matchesDigitalSearch(game, "Minecraft Xbox"), false);
  assert.equal(normalizeSearch("  PUBG   MOBILE  "), "pubg mobile");
  assert.equal(matchesSearch("PUBG MOBILE", ["PUBG   Mobile"]), true);
  assert.equal(matchesSearch("unknown", [undefined, ""]), false);
});

test("global search is in the shared header and preserves the selected language", () => {
  const navbar = readFileSync("src/components/navbar.tsx", "utf8");
  const form = readFileSync("src/components/site-search.tsx", "utf8");
  assert.match(navbar, /<SiteSearch \/>[\s\S]*?<\/header>/);
  assert.match(form, /action="\/search" method="get" role="search"/);
  assert.match(form, /name="lang" value=\{locale\}/);
  assert.match(form, /type="search"[\s\S]*?name="q"/);
});

test("global and digital searches share strict matching and explicit empty states", () => {
  const catalog = readFileSync("src/components/digital-catalog.tsx", "utf8");
  const page = readFileSync("src/app/(site)/search/page.tsx", "utf8");
  assert.match(catalog, /matchesDigitalSearch\(product, query\)/);
  assert.doesNotMatch(catalog, /useDeferredValue|haystack/);
  assert.match(catalog, /Does not exist — no matching product/);
  assert.match(page, /matchesDigitalSearch\(product, query\)/);
  assert.match(page, /snapshot && !snapshot.degraded/);
  assert.match(page, /index: false/);
  assert.match(page, /Does not exist — no matching results/);
});
