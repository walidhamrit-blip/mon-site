#!/usr/bin/env node
/**
 * Jaquettes générées — repli des fiches sans visuel officiel.
 *
 * Le catalogue FazerCards ne fournit aucune image. Ces tests verrouillent
 * le comportement du repli :
 *   1. le titre est nettoyé (préfixe de famille + région retirés) ;
 *   2. la palette est déterministe par slug ;
 *   3. le SVG est valide et le texte est échappé ;
 *   4. la clé de cache est stable ;
 *   5. `productVisual` renvoie la jaquette générée quand aucune jaquette
 *      locale ne correspond, et garde la priorité : image admin > jaquette
 *      locale > jaquette générée ;
 *   6. un SVG se rasterise en JPEG 600×900 (sharp, côté serveur).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const root = fileURLToPath(new URL("..", import.meta.url));

const coverArt = await import("../src/lib/cover-art.ts");
const { buildCoverSvg, coverCacheId, coverPaletteFor, cleanCoverTitle } = coverArt;
const { productVisual, generatedCoverUrl } = await import("../src/lib/game-covers.ts");

/* ------------------------------ Nettoyage ------------------------------ */

test("le titre de couverture retire le prefixed famille et la region", () => {
  assert.equal(
    cleanCoverTitle("Game Key — 7 Days to Die", "7 Days to Die"),
    "7 Days to Die",
  );
  assert.equal(
    cleanCoverTitle("Gift Card — Steam Wallet (US)", "Steam"),
    "Steam Wallet",
  );
  assert.equal(
    cleanCoverTitle("Game Top-Up — Free Fire (MENA)", "Free Fire"),
    "Free Fire",
  );
  // Pas de préfixe : on garde le titre brut.
  assert.equal(cleanCoverTitle("Legends of Runeterra", "LoR"), "Legends of Runeterra");
});

/* ------------------------------ Palette ------------------------------ */

test("la palette est deterministe pour un slug", () => {
  const slug = "fzr-topup-legends-of-runeterra-id";
  const first = coverPaletteFor(slug);
  const second = coverPaletteFor(slug);
  assert.deepEqual(first, second);
  assert.match(first.base, /^#[0-9a-f]{6}$/i);
  assert.match(first.accent, /^#[0-9a-f]{6}$/i);
  // Un autre slug peut (mais n'a pas à) changer de palette.
  assert.notDeepEqual(coverPaletteFor("fzr-giftcard-steam-wallet-us"), first);
});

/* ------------------------------ SVG ------------------------------ */

test("le SVG est valide et le titre est échappé", () => {
  const svg = buildCoverSvg({
    title: "Game Key — A<B> & C",
    platform: "A<B>",
    color: "#1e3a8a",
    slug: "fzr-gamekey-a",
  });
  assert.match(svg, /^<svg/);
  assert.match(svg, /width="600"/);
  assert.match(svg, /height="900"/);
  // Les caractères XML sont échappés : pas de balise injectée.
  assert.ok(!svg.includes("A<B> & C"));
  assert.ok(svg.includes("A&lt;B&gt; &amp; C"));
});

test("le SVG rasterise en JPEG 600×900 (sharp)", async () => {
  const sharp = (await import("sharp")).default;
  const svg = buildCoverSvg({
    title: "Game Key — Elden Ring",
    platform: "Elden Ring",
    color: "#6d28d9",
    slug: "fzr-gamekey-elden-ring",
  });
  const jpg = await sharp(Buffer.from(svg)).jpeg({ quality: 84 }).toBuffer();
  const meta = await sharp(jpg).metadata();
  assert.equal(meta.width, 600);
  assert.equal(meta.height, 900);
  assert.equal(meta.format, "jpeg");
});

/* ------------------------------ Cache ------------------------------ */

test("la clé de cache est stable et préfixée", () => {
  const id = coverCacheId("fzr-topup-free-fire-mena");
  assert.equal(id, coverCacheId("fzr-topup-free-fire-mena"));
  assert.match(id, /^cover-[0-9a-f]+$/);
});

/* ------------------------------ Priorité ------------------------------ */

test("productVisual : jaquette générée quand aucune jaquette locale", () => {
  const visual = productVisual({
    slug: "fzr-topup-legends-of-runeterra-id",
    titleEn: "Game Top-Up — Legends of Runeterra (Indonesia)",
    platform: "Legends of Runeterra",
    color: "#0f766e",
  });
  assert.match(visual, /^\/api\/covers\/fzr-topup-legends-of-runeterra-id\?/);
});

test("productVisual : priorité image admin > jaquette locale > générée", () => {
  // Image admin : prioritaire même si une jaquette locale existe.
  assert.equal(
    productVisual({ image: "/api/media/abc", slug: "fzr-gamekey-elden-ring" }),
    "/api/media/abc",
  );
  // Jaquette locale : utilisée quand elle correspond.
  assert.equal(
    productVisual({ slug: "fzr-gamekey-elden-ring", titleEn: "Game Key — Elden Ring" }),
    "/game-covers/elden-ring.jpg",
  );
  // Jaquette générée : repli quand rien d'autre.
  assert.match(
    productVisual({ slug: "fzr-topup-unknown-game", titleEn: "Game Top-Up — Unknown Game" }),
    /^\/api\/covers\//,
  );
});

test("generatedCoverUrl : encode le slug et les paramètres", () => {
  const url = generatedCoverUrl({
    slug: "fzr-topup-free-fire-mena",
    titleEn: "Game Top-Up — Free Fire (MENA)",
    platform: "Free Fire",
    color: "#9a3412",
  });
  assert.match(url, /^\/api\/covers\/fzr-topup-free-fire-mena\?/);
  assert.match(url, /title=/);
  assert.match(url, /platform=/);
  assert.match(url, /color=/);
});

/* ------------------------------ Route API ------------------------------ */

test("la route de jaquette lit le cache avant sharp et renvoie le SVG si sharp échoue", () => {
  const route = readFileSync(new URL("../src/app/api/covers/[slug]/route.ts", import.meta.url), "utf8");
  const cacheLookup = route.indexOf(".select({");
  const rasterize = route.indexOf("sharp(Buffer.from(svg)");
  assert.ok(cacheLookup >= 0 && rasterize > cacheLookup, "le cache doit être consulté avant la rasterisation");
  assert.match(route, /const FALLBACK_COVER_SVG =/);
  assert.match(route, /function serveSvgCover\(\)/);
  assert.match(route, /return serveSvgCover\(\)/);
  assert.doesNotMatch(route, /serveSvgCover\(svg\)/);
  assert.match(route, /Content-Type": "image\/svg\+xml; charset=utf-8"/);
});
