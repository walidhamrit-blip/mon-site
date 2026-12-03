import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildMiniAppBrands,
  buildMiniAppCategories,
  buildMiniAppFamilyChips,
  buildMiniAppProducts,
  buildMiniAppPriceChips,
  buildMiniAppRegionChips,
  filterMiniAppProducts,
  formatMiniAppPriceShort,
  formatMiniAppUsd,
  isTelegramMiniAppPath,
  MINI_APP_CATEGORY_IMAGES,
  miniAppBrandHeading,
  miniAppBrandLabel,
  miniAppBrandBase,
  miniAppInitials,
  miniAppOpensExternally,
  miniAppProductHref,
  miniAppRegionLabel,
  miniAppRegionNote,
  resolveMiniAppLocale,
  telegramMiniAppCsp,
  topMiniAppBrands,
} from "../src/lib/telegram-mini-app-core.ts";
import { PUBLIC_DIGITAL_STATUSES } from "../src/lib/digital-types.ts";
import {
  mainMenuKeyboard,
  telegramMenuButton,
  telegramMiniAppUrl,
  withMiniAppLocale,
} from "../src/lib/telegram-core.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");

const product = (overrides = {}) => ({
  slug: "steam-wallet-global",
  kind: "gift_card",
  status: "available",
  platform: "Steam",
  color: "#1b2838",
  titleAr: "محفظة ستيم",
  titleEn: "Steam Wallet (Global)",
  regions: ["GLOBAL"],
  denominations: [
    { available: true, priceUsd: 11.5 },
    { available: true, priceUsd: 6.31 },
    { available: false, priceUsd: 1 },
  ],
  ...overrides,
});

const CATEGORIES = [
  { kind: "gift_card", ar: "بطاقات هدايا", en: "Gift cards" },
  { kind: "game_topup", ar: "شحن الألعاب", en: "Game top-ups" },
  { kind: "software_key", ar: "مفاتيح البرامج", en: "Software keys" },
  { kind: "subscription_code", ar: "أكواد الاشتراك", en: "Subscriptions" },
];

const visual = () => ({ src: "/game-covers/x.jpg", fit: "cover" });

/* ------------------------------ Catalogue ------------------------------ */

test("les statuts publics (coming_soon + available) avec un montant vendable sont affichés", () => {
  const items = buildMiniAppProducts(
    [
      product(),
      product({ slug: "soon", status: "coming_soon" }),
      product({ slug: "empty", denominations: [] }),
      product({ slug: "sold-out", denominations: [{ available: false, priceUsd: 5 }] }),
      product({ slug: "free", denominations: [{ available: true, priceUsd: 0 }] }),
    ],
    visual,
  );
  // `coming_soon` est public (comme sur le site et le bot) : accepté ; `available` accepté.
  assert.deepEqual(items.map((item) => item.slug), ["steam-wallet-global", "soon"]);
  // Prix « à partir de » = plus petit montant DISPONIBLE (1 $ indisponible ignoré).
  assert.equal(items[0].fromUsd, 6.31);
});

test("les statuts non publics (draft, archived) restent exclus de la Mini App", () => {
  const items = buildMiniAppProducts(
    [
      product({ slug: "avail", status: "available" }),
      product({ slug: "draft", status: "draft" }),
      product({ slug: "archived", status: "archived" }),
    ],
    visual,
  );
  // Seul le statut public `available` passe ; draft et archived sont rejetés.
  assert.deepEqual(items.map((item) => item.slug), ["avail"]);
});

test("catalogue synthétique de 993 produits : filtre, pagination, compteurs, coming_soon", () => {
  // Catalogue représentatif : 735 coming_soon + 258 available = 993 publics,
  // + 5 draft + 4 archived (doit rester exclus). Reproduit le volume réel.
  const PAGE = 24; // miroir de PAGE_SIZE du composant client Mini App
  const KINDS = ["gift_card", "game_topup", "software_key", "subscription_code"];
  const mk = (slug, status, kind) => product({ slug, status, kind });
  const soon = Array.from({ length: 735 }, (_, i) => mk(`soon-${i}`, "coming_soon", KINDS[i % KINDS.length]));
  const avail = Array.from({ length: 258 }, (_, i) => mk(`avail-${i}`, "available", KINDS[i % KINDS.length]));
  const drafts = Array.from({ length: 5 }, (_, i) => mk(`draft-${i}`, "draft", KINDS[i % KINDS.length]));
  const arch = Array.from({ length: 4 }, (_, i) => mk(`arch-${i}`, "archived", KINDS[i % KINDS.length]));

  const items = buildMiniAppProducts([...soon, ...avail, ...drafts, ...arch], visual);

  // 1 + 4 : 993 retenus ; composition exacte ; coming_soon inclus ; non-publics exclus.
  assert.equal(items.length, 993);
  const byPrefix = items.reduce((a, p) => {
    const s = p.slug.split("-")[0];
    a[s] = (a[s] ?? 0) + 1;
    return a;
  }, {});
  assert.equal(byPrefix.soon, 735);
  assert.equal(byPrefix.avail, 258);
  assert.equal(byPrefix.draft, undefined);
  assert.equal(byPrefix.arch, undefined);

  // 2 : pagination par tranches = 993, sans doublon ni perte.
  const pages = [];
  for (let i = 0; i < items.length; i += PAGE) pages.push(items.slice(i, i + PAGE));
  const paginated = pages.flat();
  assert.equal(paginated.length, 993);
  const seen = new Set(paginated.map((p) => p.slug));
  assert.equal(seen.size, 993, "aucun doublon dans la pagination");
  for (const p of items) assert.ok(seen.has(p.slug), `aucune perte : ${p.slug}`);

  // 3 : compteurs de catégories = nombre réel de produits publics par kind.
  const cats = buildMiniAppCategories(CATEGORIES, items);
  const byKind = items.reduce((a, p) => {
    a[p.kind] = (a[p.kind] ?? 0) + 1;
    return a;
  }, {});
  for (const c of cats) assert.equal(c.count, byKind[c.kind], `compteur ${c.kind}`);
  assert.equal(cats.reduce((a, c) => a + c.count, 0), 993, "somme des compteurs = 993");
});

test("aucune régression du catalogue principal : filtre public partagé et complet", () => {
  // Le catalogue principal filtre par PUBLIC_DIGITAL_STATUSES (coming_soon + available) :
  // la correction ne resserre pas cet ensemble.
  assert.deepEqual([...PUBLIC_DIGITAL_STATUSES].sort(), ["available", "coming_soon"]);
  // La Mini App applique le même ensemble : tous les statuts publics sont retenus.
  const items = buildMiniAppProducts(
    [
      product({ slug: "s", status: "coming_soon" }),
      product({ slug: "a", status: "available" }),
    ],
    visual,
  );
  assert.equal(items.length, 2);
});

test("la charge utile ne transporte que les champs affichés", () => {
  const [item] = buildMiniAppProducts(
    [product({ descriptionEn: "long text", supplier: "fazercards", regions: ["US", "CA", "MX"] })],
    visual,
  );
  assert.deepEqual(Object.keys(item).sort(), [
    "color",
    "fit",
    "fromUsd",
    "image",
    "kind",
    "platform",
    "region",
    "regions",
    "slug",
    "titleAr",
    "titleEn",
  ]);
  assert.deepEqual(item.regions, ["US", "CA", "MX"]);
});

test("couleur invalide → couleur de repli ; pas de visuel → fit cover", () => {
  const [item] = buildMiniAppProducts([product({ color: "red; background:url(x)" })], () => ({
    src: null,
    fit: "contain",
  }));
  assert.equal(item.color, "#6d5ae6");
  assert.equal(item.image, null);
  assert.equal(item.fit, "cover");
});

test("chaque famille a sa photo et une famille vide est masquée", () => {
  const items = buildMiniAppProducts(
    [product(), product({ slug: "pubg", kind: "game_topup", platform: "PUBG Mobile" })],
    visual,
  );
  const categories = buildMiniAppCategories(CATEGORIES, items);
  assert.deepEqual(categories.map((c) => c.kind), ["gift_card", "game_topup"]);
  assert.deepEqual(categories.map((c) => c.count), [1, 1]);
  for (const kind of CATEGORIES.map((c) => c.kind)) {
    const image = MINI_APP_CATEGORY_IMAGES[kind];
    assert.ok(image, `photo manquante pour ${kind}`);
    assert.ok(existsSync(join(root, "public", image)), `${image} absent de public/`);
  }
});

test("les marques les plus représentées passent en premier", () => {
  const items = buildMiniAppProducts(
    [
      product({ slug: "a", platform: "Steam" }),
      product({ slug: "b", platform: "Steam" }),
      product({ slug: "c", platform: "Amazon" }),
      product({ slug: "d", platform: "" }),
    ],
    visual,
  );
  assert.deepEqual(topMiniAppBrands(items), ["Steam", "Amazon"]);
  assert.deepEqual(topMiniAppBrands(items, 1), ["Steam"]);
});

test("les variantes régionales d'une marque sont regroupées en une seule marque", () => {
  assert.equal(miniAppBrandBase("Amazon (AE)"), "Amazon");
  assert.equal(miniAppBrandBase("App Store (IN)"), "App Store");
  assert.equal(miniAppBrandBase("Apex Legends™ (Xbox)"), "Apex Legends™");
  assert.equal(miniAppBrandBase("Steam"), "Steam");
  assert.equal(miniAppBrandBase(""), "");

  const items = buildMiniAppProducts(
    [
      product({ slug: "amazon-ae", platform: "Amazon (AE)" }),
      product({ slug: "amazon-au", platform: "Amazon (AU)" }),
      product({ slug: "amazon-us", platform: "Amazon (US)" }),
      product({ slug: "steam-global", platform: "Steam" }),
    ],
    visual,
  );

  const brands = buildMiniAppBrands(items);
  assert.deepEqual(brands.map((entry) => entry.name), ["Amazon", "Steam"]);
  assert.equal(brands[0].count, 3, "Amazon regroupe les 3 régions");

  assert.deepEqual(topMiniAppBrands(items), ["Amazon", "Steam"]);

  // Le filtre par marque agit sur la base : tous les Amazon sont sélectionnés.
  const amazon = filterMiniAppProducts(items, { kind: null, brand: "Amazon", region: null });
  assert.equal(amazon.length, 3);
  assert.deepEqual(amazon.map((entry) => entry.slug), ["amazon-ae", "amazon-au", "amazon-us"]);
});

/* ------------------- Navigation catégorie → marque → région ------------------- */

test("navigation : les marques d'une famille, avec le visuel du produit le plus demandé", () => {
  const items = buildMiniAppProducts(
    [
      product({ slug: "psn-sa", platform: "PlayStation", titleEn: "PlayStation (SA)", regions: ["SA"] }),
      product({ slug: "psn-jp", platform: "PlayStation", titleEn: "PlayStation (JP)", regions: ["JP"] }),
      product({ slug: "psn-us", platform: "PlayStation", titleEn: "PlayStation (US)", regions: ["US"] }),
      product({ slug: "steam", platform: "Steam", regions: ["GLOBAL"] }),
      product({ slug: "no-brand", platform: "" }),
    ],
    ({ slug }) => ({ src: `/covers/${slug}.jpg`, fit: "cover" }),
  );
  const brands = buildMiniAppBrands(items);
  assert.deepEqual(
    brands.map((b) => [b.name, b.count, b.image]),
    [
      ["PlayStation", 3, "/covers/psn-sa.jpg"],
      ["Steam", 1, "/covers/steam.jpg"],
    ],
  );
});

test("libellés de marques : arabe reconnaissable, anglais d'origine", () => {
  assert.equal(miniAppBrandLabel("PlayStation", "ar"), "بلايستيشن");
  assert.equal(miniAppBrandLabel("Steam Wallet", "ar"), "Steam Wallet");
  assert.equal(miniAppBrandLabel("PlayStation", "en"), "PlayStation");
  assert.equal(miniAppBrandHeading("PlayStation", "ar"), "بلايستيشن (PlayStation)");
  assert.equal(miniAppBrandHeading("PlayStation", "en"), "PlayStation");
});

test("régions : libellés compacts bilingues, code inconnu affiché tel quel", () => {
  assert.equal(miniAppRegionLabel("sa", "ar"), "السعودية");
  assert.equal(miniAppRegionLabel("SA", "en"), "Saudi Arabia");
  assert.equal(miniAppRegionLabel("jp", "ar"), "اليابان");
  assert.equal(miniAppRegionLabel("jp", "en"), "Japan");
  // Zone MENA : compacte (badge/puce) — « MENA » est le libellé attendu,
  // même en arabe ; le nom complet reste dans la légende (regionNote).
  assert.equal(miniAppRegionLabel("mena", "en"), "MENA");
  assert.equal(miniAppRegionLabel("MENA", "ar"), "MENA");
  // Global : graphie unifiée avec le bot (« عالمية », pas « عالمي »).
  assert.equal(miniAppRegionLabel("global", "ar"), "عالمية");
  assert.equal(miniAppRegionLabel("GLOBAL", "en"), "Global");
  assert.equal(miniAppRegionLabel("xx", "en"), "XX");
  assert.equal(miniAppRegionLabel("", "en"), "");
});

test("MENA et les codes non-pays listent l'ensemble des pays couverts", () => {
  const menaAr = miniAppRegionNote("MENA", "ar");
  const menaEn = miniAppRegionNote("mena", "en");
  for (const country of ["السعودية", "الإمارات", "قطر", "الكويت", "عُمان", "البحرين", "العراق", "مصر", "الأردن", "لبنان", "المغرب", "الجزائر", "تونس", "ليبيا"]) {
    assert.ok(menaAr.includes(country), `MENA (ar) manque ${country}`);
  }
  for (const country of ["Saudi Arabia", "UAE", "Qatar", "Kuwait", "Oman", "Bahrain", "Iraq", "Yemen", "Egypt", "Jordan", "Lebanon", "Morocco", "Algeria", "Tunisia", "Libya", "Mauritania"]) {
    assert.ok(menaEn.includes(country), `MENA (en) manque ${country}`);
  }
  assert.match(miniAppRegionNote("GLOBAL", "en"), /any country/);
  assert.match(miniAppRegionNote("EU", "ar"), /دولة أوروبية/);
  assert.equal(miniAppRegionNote("SA", "en"), null, "un pays simple n'a pas de légende");
});

test("puces de région d'une sélection : triées par nombre de produits", () => {
  const items = buildMiniAppProducts(
    [
      product({ slug: "a", regions: ["GLOBAL"] }),
      product({ slug: "b", regions: ["SA"] }),
      product({ slug: "c", regions: ["SA", "AE"] }),
      product({ slug: "d", regions: ["MENA"] }),
      product({ slug: "e", regions: ["SA"] }),
    ],
    visual,
  );
  assert.deepEqual(buildMiniAppRegionChips(items), ["SA", "AE", "GLOBAL", "MENA"]);
});

test("badge de région = région du montant le moins cher vendable (variante MENA ≠ mondiale)", () => {
  // Scénario réel : deux fiches Blood Strike importées, métadonnées
  // « GLOBAL » périmées sur la variante MENA — les deux badges ne doivent
  // PAS afficher « عالمية » à l'identique.
  const items = buildMiniAppProducts(
    [
      product({
        slug: "bs-global",
        titleAr: "شدن لعبٍ — Blood Strike",
        titleEn: "Game Top-Up — Blood Strike (Global)",
        regions: ["GLOBAL"],
        denominations: [{ available: true, priceUsd: 1.5, region: "GLOBAL" }],
      }),
      product({
        slug: "bs-mena",
        titleAr: "شدن لعبٍ — Blood Strike (Mena)",
        titleEn: "Game Top-Up — Blood Strike (Mena)",
        regions: ["GLOBAL"],
        denominations: [
          { available: true, priceUsd: 1.5, region: "MENA" },
          { available: true, priceUsd: 3.13, region: "MENA" },
        ],
      }),
    ],
    visual,
  );
  assert.equal(items[0].region, "GLOBAL");
  assert.equal(items[1].region, "MENA", "le badge suit le montant vendu, pas la métadonnée");
  // Régions fusionnées (métadonnées + montants vendables) pour les filtres :
  assert.deepEqual(items[1].regions, ["GLOBAL", "MENA"]);
  // Et le badge reste cohérent avec le prix affiché (le moins cher).
  const mixed = buildMiniAppProducts(
    [
      product({
        slug: "mixed",
        regions: ["US"],
        denominations: [
          { available: true, priceUsd: 2, region: "US" },
          { available: true, priceUsd: 1, region: "MENA" },
        ],
      }),
    ],
    visual,
  );
  assert.equal(mixed[0].region, "MENA");
  assert.equal(mixed[0].fromUsd, 1);
});

test("titres de cartes : préfixe de famille et qualificatif de région retirés", () => {
  const [item] = buildMiniAppProducts(
    [
      product({
        slug: "bs-mena",
        titleAr: "شدن لعبٍ — Blood Strike (Mena)",
        titleEn: "Game Top-Up — Blood Strike (Mena)",
        regions: ["MENA"],
      }),
    ],
    visual,
  );
  // Même nom nettoyé que le site ; la région reste portée par le badge.
  assert.equal(item.titleAr, "Blood Strike");
  assert.equal(item.titleEn, "Blood Strike");
});

test("filtre par région et recherche par nom de région en clair (AR et EN)", () => {
  const items = buildMiniAppProducts(
    [
      product({ slug: "psn-sa", platform: "PlayStation", regions: ["SA"] }),
      product({ slug: "psn-jp", platform: "PlayStation", regions: ["JP"] }),
      product({ slug: "psn-mena", platform: "PlayStation", regions: ["MENA"] }),
    ],
    visual,
  );
  const slugs = (filter) =>
    filterMiniAppProducts(items, { kind: null, brand: null, region: null, query: "", ...filter }).map((p) => p.slug);
  assert.deepEqual(slugs({ brand: "PlayStation", region: "SA" }), ["psn-sa"]);
  assert.deepEqual(slugs({ region: "JP" }), ["psn-jp"]);
  assert.deepEqual(slugs({ query: "اليابان" }), ["psn-jp"]);
  assert.deepEqual(slugs({ query: "japan" }), ["psn-jp"]);
  assert.deepEqual(slugs({ query: "saudi arabia" }), ["psn-sa"]);
});

test("recherche AR/EN insensible aux accents, combinée famille + marque", () => {
  const items = buildMiniAppProducts(
    [
      product(),
      product({ slug: "psn-sa", platform: "PlayStation", titleEn: "PlayStation (SA)", titleAr: "بلايستيشن السعودية", regions: ["SA"] }),
      product({ slug: "pubg", kind: "game_topup", platform: "PUBG Mobile", titleEn: "PUBG Mobile UC", titleAr: "شدات ببجي" }),
    ],
    visual,
  );
  const slugs = (filter) => filterMiniAppProducts(items, { kind: null, brand: null, query: "", ...filter }).map((p) => p.slug);
  assert.deepEqual(slugs({ query: "STÉAM" }), ["steam-wallet-global"]);
  assert.deepEqual(slugs({ query: "ببجي" }), ["pubg"]);
  assert.deepEqual(slugs({ query: "playstation sa" }), ["psn-sa"]);
  assert.deepEqual(slugs({ kind: "gift_card" }), ["steam-wallet-global", "psn-sa"]);
  assert.deepEqual(slugs({ kind: "gift_card", brand: "PlayStation" }), ["psn-sa"]);
  assert.deepEqual(slugs({ kind: "game_topup", query: "steam" }), []);
});

/* ------------------------------ Affichage ------------------------------ */

test("langue : ?lang explicite > langue Telegram > langue du site", () => {
  assert.equal(resolveMiniAppLocale("en", "ar", "ar"), "en");
  assert.equal(resolveMiniAppLocale(null, "ar-LY", "en"), "ar");
  assert.equal(resolveMiniAppLocale(null, "fr", "ar"), "en");
  assert.equal(resolveMiniAppLocale(null, null, "ar"), "ar");
  assert.equal(resolveMiniAppLocale("xx", undefined, "en"), "en");
});

test("prix, initiales et lien produit", () => {
  assert.equal(formatMiniAppUsd(6.306, "en"), "$6.31");
  assert.equal(formatMiniAppUsd(15, "ar"), "15.00 $");
  assert.equal(miniAppInitials("Steam Wallet"), "SW");
  assert.equal(miniAppInitials("roblox"), "R");
  assert.equal(miniAppInitials(""), "?");
  assert.equal(
    miniAppProductHref("steam wallet", "ar", "ar"),
    "/codes/steam%20wallet?utm_source=telegram&utm_medium=mini_app",
  );
  assert.equal(
    miniAppProductHref("psn", "en", "ar"),
    "/codes/psn?utm_source=telegram&utm_medium=mini_app&lang=en",
  );
});

test("Telegram Web ouvre la fiche dans un onglet, les apps natives dans la même vue", () => {
  for (const platform of ["weba", "webk", "web"]) assert.equal(miniAppOpensExternally(platform), true);
  for (const platform of ["android", "ios", "tdesktop", "macos", null]) {
    assert.equal(miniAppOpensExternally(platform), false);
  }
});

/* -------------------- Bandeau marques & filtre prix -------------------- */

test("formatMiniAppPriceShort : court, sans décimales inutiles", () => {
  assert.equal(formatMiniAppPriceShort(10, "en"), "$10");
  assert.equal(formatMiniAppPriceShort(50, "ar"), "50 $");
  assert.equal(formatMiniAppPriceShort(12.5, "en"), "$12.5");
});

test("puces de prix : Tout + tranches <10/<20/<50/<100, localisées", () => {
  const en = buildMiniAppPriceChips("en");
  assert.deepEqual(en.map((c) => c.max), [null, 10, 20, 50, 100]);
  assert.equal(en[0].label, "All");
  assert.equal(en[1].label, "< $10");
  assert.equal(en[4].label, "< $100");
  const ar = buildMiniAppPriceChips("ar");
  assert.equal(ar[0].label, "الكل");
  assert.equal(ar[1].label, "أقل من 10 $");
});

test("puces de famille : Tout (total) + chaque famille non vide, localisées", () => {
  const items = buildMiniAppProducts(
    [product(), product({ slug: "pubg", kind: "game_topup", platform: "PUBG Mobile" })],
    visual,
  );
  const categories = buildMiniAppCategories(CATEGORIES, items);
  const en = buildMiniAppFamilyChips(categories, "en");
  assert.deepEqual(en.map((c) => c.kind), [null, "gift_card", "game_topup"]);
  assert.deepEqual(en.map((c) => c.count), [2, 1, 1]);
  assert.equal(en[0].label, "All");
  assert.equal(en[1].label, "Gift cards");
  assert.equal(en[0].image, null);
  assert.equal(en[1].image, "/telegram-mini-app/gift-card.webp");
  assert.equal(en[2].image, "/telegram-mini-app/game-topup.webp");
  const ar = buildMiniAppFamilyChips(categories, "ar");
  assert.equal(ar[1].label, "بطاقات هدايا");
});

test("cartes familles : quatre images existantes, comptes et filtrage préservés en arabe et anglais", () => {
  const kinds = ["gift_card", "game_topup", "software_key", "subscription_code"];
  const images = [
    "/telegram-mini-app/gift-card.webp",
    "/telegram-mini-app/game-topup.webp",
    "/telegram-mini-app/software-key.webp",
    "/telegram-mini-app/subscription-code.webp",
  ];
  const items = buildMiniAppProducts(
    kinds.flatMap((kind, index) => Array.from({ length: index + 1 }, (_, n) =>
      product({ slug: `${kind}-${n}`, kind, platform: kind }),
    )),
    visual,
  );
  const categories = buildMiniAppCategories(CATEGORIES, items);
  for (const locale of ["en", "ar"]) {
    const chips = buildMiniAppFamilyChips(categories, locale);
    assert.deepEqual(chips.map((chip) => chip.kind), [null, ...kinds]);
    assert.deepEqual(chips.map((chip) => chip.image), [null, ...images]);
    assert.deepEqual(chips.map((chip) => chip.count), [10, 1, 2, 3, 4]);
    assert.deepEqual(chips.slice(1).map((chip) => chip.label), CATEGORIES.map((c) => c[locale]));
    for (const chip of chips) {
      const filtered = filterMiniAppProducts(items, {
        kind: chip.kind, brand: null, region: null, query: "", priceMax: null,
      });
      assert.equal(filtered.length, chip.count);
      if (chip.kind) assert.ok(filtered.every((item) => item.kind === chip.kind));
    }
  }
  for (const image of images) assert.ok(existsSync(join(root, "public", image.slice(1))), image);
});

test("filtre prix : tranche < max garde uniquement les produits sous le seuil", () => {
  const items = buildMiniAppProducts(
    [
      product({ slug: "cheap", denominations: [{ available: true, priceUsd: 5 }] }),
      product({ slug: "mid", denominations: [{ available: true, priceUsd: 15 }] }),
      product({ slug: "pricey", denominations: [{ available: true, priceUsd: 80 }] }),
    ],
    visual,
  );
  const slugs = (priceMax) =>
    filterMiniAppProducts(items, { kind: null, brand: null, region: null, query: "", priceMax }).map((p) => p.slug);
  assert.deepEqual(slugs(null), ["cheap", "mid", "pricey"]);
  assert.deepEqual(slugs(10), ["cheap"]);
  assert.deepEqual(slugs(20), ["cheap", "mid"]);
  assert.deepEqual(slugs(100), ["cheap", "mid", "pricey"]);
});

test("filtre prix combiné marque + région + prix", () => {
  const items = buildMiniAppProducts(
    [
      product({ slug: "psn-sa-cheap", platform: "PlayStation", regions: ["SA"], denominations: [{ available: true, priceUsd: 5 }] }),
      product({ slug: "psn-sa-pricey", platform: "PlayStation", regions: ["SA"], denominations: [{ available: true, priceUsd: 60 }] }),
      product({ slug: "psn-jp-cheap", platform: "PlayStation", regions: ["JP"], denominations: [{ available: true, priceUsd: 8 }] }),
      product({ slug: "steam-cheap", platform: "Steam", regions: ["GLOBAL"], denominations: [{ available: true, priceUsd: 6 }] }),
    ],
    visual,
  );
  const slugs = (filter) =>
    filterMiniAppProducts(items, { kind: null, brand: null, region: null, query: "", ...filter }).map((p) => p.slug);
  assert.deepEqual(slugs({ brand: "PlayStation", region: "SA", priceMax: 10 }), ["psn-sa-cheap"]);
  assert.deepEqual(slugs({ brand: "PlayStation", priceMax: 10 }), ["psn-sa-cheap", "psn-jp-cheap"]);
  assert.deepEqual(slugs({ brand: "PlayStation", region: "SA" }), ["psn-sa-cheap", "psn-sa-pricey"]);
});

/* ------------------------------ Sécurité ------------------------------- */

test("CSP de /tg : SDK Telegram + Telegram Web, le reste inchangé", () => {
  const base = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "frame-ancestors 'self'",
    "object-src 'none'",
  ];
  const csp = telegramMiniAppCsp(base);
  assert.match(csp, /script-src 'self' 'unsafe-inline' https:\/\/telegram\.org/);
  assert.match(csp, /frame-ancestors 'self' https:\/\/web\.telegram\.org https:\/\/\*\.telegram\.org/);
  assert.match(csp, /object-src 'none'/);
  assert.doesNotMatch(csp, /frame-ancestors[^;]*https: /, "jamais de joker https: global");
  assert.equal(isTelegramMiniAppPath("/tg"), true);
  assert.equal(isTelegramMiniAppPath("/tg/x"), true);
  assert.equal(isTelegramMiniAppPath("/tgx"), false);
  assert.equal(isTelegramMiniAppPath("/codes"), false);
});

test("next.config et proxy n'assouplissent l'embarquement QUE pour /tg", () => {
  const nextConfig = read("next.config.ts");
  assert.match(nextConfig, /source:\s*TELEGRAM_MINI_APP_PATH/);
  assert.match(nextConfig, /"frame-ancestors 'self'"/, "la règle globale reste 'self' en production");
  const proxy = read("src/proxy.ts");
  assert.match(proxy, /!isTelegramMiniAppPath\(pathname\)/);
  assert.match(proxy, /"X-Frame-Options", "SAMEORIGIN"/);
});

/* --------------------------------- Bot --------------------------------- */

test("le menu du bot ouvre la Mini App dans la langue du chat", () => {
  const links = {
    site: "https://nokhba.net.ly",
    store: "https://nokhba.net.ly/codes",
    whatsapp: "https://wa.me/218913442640",
    miniApp: telegramMiniAppUrl("https://nokhba.net.ly/"),
  };
  assert.equal(links.miniApp, "https://nokhba.net.ly/tg");
  for (const [lang, expected] of [["ar", "ar"], ["en", "en"], ["fr", "ar"]]) {
    const keyboard = mainMenuKeyboard(lang, links);
    assert.deepEqual(keyboard[0], [
      { text: keyboard[0][0].text, web_app: { url: `https://nokhba.net.ly/tg?lang=${expected}` } },
    ]);
    assert.match(keyboard[0][0].text, /🛍️/);
    // La boutique inline et le catalogue restent juste en dessous.
    assert.equal(keyboard[1][0].callback_data, "shop");
    assert.equal(keyboard[1][1].url, links.store);
  }
  assert.equal(withMiniAppLocale("https://x.ly/tg?a=1", "en"), "https://x.ly/tg?a=1&lang=en");
});

test("sans HTTPS, ni bouton Mini App ni bouton menu (Telegram refuserait)", () => {
  assert.equal(telegramMiniAppUrl("http://localhost:3000"), null);
  assert.equal(telegramMenuButton("http://localhost:3000"), null);
  const keyboard = mainMenuKeyboard("ar", {
    site: "http://localhost:3000",
    store: "http://localhost:3000/codes",
    whatsapp: "https://wa.me/1",
    miniApp: "http://localhost:3000/tg",
  });
  assert.equal(keyboard[0][0].callback_data, "shop");
  assert.ok(keyboard.flat().every((button) => !button.web_app));
  assert.deepEqual(telegramMenuButton("https://nokhba.net.ly"), {
    type: "web_app",
    text: "🛍️ المتجر · Store",
    web_app: { url: "https://nokhba.net.ly/tg" },
  });
});

// Le raccourci « parcourir avec photos » de /shop est testé dans
// telegram-shop.test.mjs (le noyau boutique s'importe via esbuild + alias @/).
