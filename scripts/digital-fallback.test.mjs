#!/usr/bin/env node
/**
 * A05 (audit SEO/GEO 2026-11-01) & redirections SEO des anciennes URLs `/codes/[slug]` :
 *  - panne déclarée → page temporaire 200 + noindex (jamais de 404) ;
 *  - aucune panne → redirection 308 si le slug est une ancienne fiche indexée
 *    ET qu'une destination réellement équivalente est publiée ; sinon 404.
 *
 * Garde-fous couverts ici (audit SEO du 2026-12-28) :
 *  - `steam-wallet` ne peut cibler que la carte Steam Wallet
 *    (`fzr-giftcard-steam-wallet-global`), jamais un jeu Steam ;
 *  - `spotify-premium` ne redirige plus vers le rayon vide
 *    `subscription_code` ni vers une page générique.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const {
  productPageFallback,
  isLegacySeedSlug,
  resolveLegacyDigitalSlugRedirect,
} = await import("../src/lib/digital-fallback.ts");

const STEAM_WALLET = "fzr-giftcard-steam-wallet-global";

const product = (slug, platform, status = "available", titleEn = "") => ({
  slug,
  platform,
  titleEn,
  status,
});

/** Catalogue témoin : la vraie carte Steam Wallet + des jeux Steam. */
const mixedCatalog = [
  product("fzr-gamekey-steamworld-heist-ii-instant-use", "Steam", "available", "SteamWorld Heist II"),
  product("fzr-gamekey-wolfenstein-youngblood", "Steam", "available", "Wolfenstein: Youngblood"),
  product(STEAM_WALLET, "Steam Wallet (Global)", "available", "Gift Card — Steam Wallet (Global)"),
  product("fzr-giftcard-playstation-us", "PlayStation Network", "available"),
];

const steamGamesOnly = [
  product("fzr-gamekey-steamworld-heist-ii-instant-use", "Steam", "available", "SteamWorld Heist II"),
  product("fzr-gamekey-wolfenstein-youngblood", "Steam", "available", "Wolfenstein: Youngblood"),
];

test("panne déclarée → « unavailable » (page temporaire, pas de 404)", () => {
  assert.equal(productPageFallback(true), "unavailable");
});

test("aucune panne → « not_found » (404 classique)", () => {
  assert.equal(productPageFallback(false), "not_found");
});

/* ------------------------------- Steam Wallet ------------------------------ */

test("steam-wallet redirige vers la fiche exacte fzr-giftcard-steam-wallet-global", () => {
  assert.equal(
    resolveLegacyDigitalSlugRedirect("steam-wallet", mixedCatalog),
    `/codes/${STEAM_WALLET}`,
  );
});

test("steam-wallet ne cible jamais un jeu Steam (SteamWorld Heist II inclus)", () => {
  const target = resolveLegacyDigitalSlugRedirect("steam-wallet", steamGamesOnly);
  assert.equal(target, null);
  for (const catalog of [mixedCatalog, steamGamesOnly]) {
    const resolved = resolveLegacyDigitalSlugRedirect("steam-wallet", catalog);
    assert.notEqual(resolved, "/codes/fzr-gamekey-steamworld-heist-ii-instant-use");
    assert.notEqual(resolved, "/codes/fzr-gamekey-wolfenstein-youngblood");
    assert.ok(!resolved || !resolved.includes("fzr-gamekey"), `cible interdite : ${resolved}`);
  }
});

test("steam-wallet exige une fiche exacte réellement disponible", () => {
  assert.equal(resolveLegacyDigitalSlugRedirect("steam-wallet", []), null);
  for (const status of ["coming_soon", "draft", "archived"]) {
    assert.equal(
      resolveLegacyDigitalSlugRedirect("steam-wallet", [product(STEAM_WALLET, "Steam Wallet (Global)", status)]),
      null,
      `statut ${status} ne doit pas rediriger`,
    );
  }
  // Aucun autre rayon n'est utilisé en repli : pas de `/codes/category/...`.
  const fallback = resolveLegacyDigitalSlugRedirect("steam-wallet", []);
  assert.ok(!fallback || !fallback.startsWith("/codes/category/"));
});

/* ----------------------------- Spotify Premium ----------------------------- */

test("spotify-premium ne redirige plus vers le rayon vide subscription_code", () => {
  const catalogs = [
    [],
    mixedCatalog,
    [product("fzr-giftcard-spotify-us", "Spotify", "available")],
  ];
  for (const catalog of catalogs) {
    assert.notEqual(
      resolveLegacyDigitalSlugRedirect("spotify-premium", catalog),
      "/codes/category/subscription_code",
    );
  }
});

test("spotify-premium ne redirige pas vers une page générique ni un produit inventé", () => {
  const catalogs = [
    [],
    mixedCatalog,
    [product("fzr-giftcard-spotify-us", "Spotify", "available")],
  ];
  for (const catalog of catalogs) {
    const resolved = resolveLegacyDigitalSlugRedirect("spotify-premium", catalog);
    assert.equal(resolved, null, `aucune redirection attendue, reçu : ${resolved}`);
    assert.ok(resolved === null || (resolved !== "/codes" && !resolved.startsWith("/codes/category/")));
  }
});

test("spotify-premium reste un slug historique connu (404 franche, pas de 500)", () => {
  assert.equal(isLegacySeedSlug("spotify-premium"), true);
});

/* ------------------------- Slug inconnu et non-régression ------------------ */

test("un slug legacy inconnu conserve la 404 prévue par l'architecture", () => {
  assert.equal(resolveLegacyDigitalSlugRedirect("unknown-random-slug", mixedCatalog), null);
  assert.equal(resolveLegacyDigitalSlugRedirect("fzr-topup-destiny-rising", mixedCatalog), null);
  assert.equal(isLegacySeedSlug("unknown-random-slug"), false);
});

test("les autres redirections legacy ne régressent pas", () => {
  const catalog = [
    product("fzr-giftcard-playstation-us", "PlayStation Network", "available"),
    product("fzr-giftcard-xbox-eu", "Xbox", "available"),
    product("fzr-giftcard-robux-global", "Roblox", "available"),
    product("fzr-giftcard-google-play-us", "Google Play", "available"),
    product("fzr-giftcard-amazon-us", "Amazon", "available"),
    product("fzr-software-nvidia-redeem", "NVIDIA", "available"),
  ];
  assert.equal(resolveLegacyDigitalSlugRedirect("playstation-store", catalog), "/codes/fzr-giftcard-playstation-us");
  assert.equal(resolveLegacyDigitalSlugRedirect("xbox-gift-card", catalog), "/codes/fzr-giftcard-xbox-eu");
  assert.equal(resolveLegacyDigitalSlugRedirect("robux-roblox", catalog), "/codes/fzr-giftcard-robux-global");
  assert.equal(resolveLegacyDigitalSlugRedirect("google-play-gift", catalog), "/codes/fzr-giftcard-google-play-us");
  assert.equal(resolveLegacyDigitalSlugRedirect("amazon-gift-card", catalog), "/codes/fzr-giftcard-amazon-us");
  assert.equal(resolveLegacyDigitalSlugRedirect("nvidia-redeem", catalog), "/codes/fzr-software-nvidia-redeem");
  for (const slug of [
    "playstation-store",
    "xbox-gift-card",
    "robux-roblox",
    "google-play-gift",
    "amazon-gift-card",
    "nvidia-redeem",
  ]) {
    assert.equal(isLegacySeedSlug(slug), true, `${slug} doit rester un slug historique`);
  }
});

test("les règles thématiques conservent leur rayon de repli quand rien n'est publié", () => {
  assert.equal(resolveLegacyDigitalSlugRedirect("playstation-store", []), "/codes/category/gift_card");
  assert.equal(resolveLegacyDigitalSlugRedirect("xbox-gift-card", []), "/codes/category/gift_card");
  assert.equal(resolveLegacyDigitalSlugRedirect("nvidia-redeem", []), "/codes/category/software_key");
});

test("une règle thématique préfère une fiche publiée à une fiche non publiée", () => {
  const catalog = [
    product("fzr-giftcard-xbox-draft", "Xbox", "coming_soon"),
    product("fzr-giftcard-xbox-eu", "Xbox", "available"),
  ];
  assert.equal(resolveLegacyDigitalSlugRedirect("xbox-gift-card", catalog), "/codes/fzr-giftcard-xbox-eu");
});
