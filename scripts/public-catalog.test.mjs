#!/usr/bin/env node
/**
 * Catalogue public sur Preview — garde-fous.
 *
 * Le problème corrigé : `FAZERCARDS_API_KEY` n'existe qu'en Production, donc
 * Preview affichait 9 fiches de démonstration comme si c'était le catalogue.
 *
 * Ces tests verrouillent :
 *   1. la projection en LISTE BLANCHE (aucun coût, aucun `offer_id`, aucune
 *      clé ne peut sortir dans une copie publique) ;
 *   2. le refus d'un artefact qui contient un champ interne ;
 *   3. la fraîcheur (une copie ancienne n'est pas « à jour ») ;
 *   4. les fiches d'aperçu en `coming_soon` (jamais vendables) ;
 *   5. la politique de service (jamais en production, jamais pour l'admin) ;
 *   6. les champs publics conservés (titre, description, catégories,
 *      plateformes, régions, images, prix).
 *
 * Aucune base, aucun réseau : le noyau est pur.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, "utf8");

const core = await import("../src/lib/public-catalog-core.ts");
const { isSellable } = await import("../src/lib/digital-types.ts");

/** Fiche type du catalogue de production, AVEC tous ses champs internes. */
function sourceProduct(overrides = {}) {
  return {
    id: "fzr-giftcard-steam-wallet-us",
    slug: "fzr-giftcard-steam-wallet-us",
    kind: "gift_card",
    status: "available",
    platform: "Steam",
    color: "#1B2838",
    titleAr: "بطاقة هدايا — Steam (US)",
    titleEn: "Gift Card — Steam (US)",
    descriptionAr: "بطاقة Steam american",
    descriptionEn: "Steam US gift card",
    image: "/digital-products/steam-wallet.jpg",
    regions: ["US"],
    featuresAr: ["تسليم فوري"],
    featuresEn: ["Instant delivery"],
    deliveryNoteAr: "بعد الدفع",
    deliveryNoteEn: "After payment",
    sortOrder: 3,
    fulfillment: "auto",
    supplier: "fazercards",
    supplierCategoryId: "cat_9931",
    denominations: [
      {
        id: "card_11",
        label: "$10",
        faceValue: "10 USD",
        region: "US",
        priceUsd: 10.9,
        available: true,
        maxQuantity: 3,
        minQuantity: 1,
        supplierCostUsd: 9.42,
        supplierOfferId: "offer_secret_11",
        fields: [],
      },
    ],
    ...overrides,
  };
}

/* --------------------------- 1. Liste blanche --------------------------- */

test("la copie publique ne contient QUE des champs publics", () => {
  const artifact = core.toPublicCatalogArtifact([sourceProduct()], {
    fetchedAt: "2026-12-04T04:00:00.000Z",
  });
  assert.equal(artifact.products.length, 1);
  const serialized = JSON.stringify(artifact);
  for (const forbidden of [
    "supplierCostUsd",
    "supplierOfferId",
    "supplierCategoryId",
    "9.42",
    "offer_secret_11",
    "cat_9931",
  ]) {
    assert.ok(!serialized.includes(forbidden), `fuite détectée : ${forbidden}`);
  }
});

test("le prix de VENTE public est conservé, la valeur faciale aussi", () => {
  const artifact = core.toPublicCatalogArtifact([sourceProduct()], {
    fetchedAt: "2026-12-04T04:00:00.000Z",
  });
  const [product] = artifact.products;
  assert.equal(product.denominations[0].priceUsd, 10.9);
  assert.equal(product.denominations[0].faceValue, "10 USD");
  // Champs d'affichage demandés : catégorie, plateforme, régions, visuel.
  assert.equal(product.kind, "gift_card");
  assert.equal(product.platform, "Steam");
  assert.deepEqual(product.regions, ["US"]);
  assert.equal(product.image, "/digital-products/steam-wallet.jpg");
  assert.equal(product.titleEn, "Gift Card — Steam (US)");
});

test("une fiche sans montant vendable n'est pas publiée", () => {
  const artifact = core.toPublicCatalogArtifact(
    [sourceProduct({ denominations: [] }), sourceProduct({ slug: "ok", id: "ok" })],
    { fetchedAt: "2026-12-04T04:00:00.000Z" },
  );
  assert.deepEqual(
    artifact.products.map((product) => product.slug),
    ["ok"],
  );
});

test("les doublons de slug sont écartés (une URL = une fiche)", () => {
  const artifact = core.toPublicCatalogArtifact(
    [sourceProduct(), sourceProduct({ titleEn: "doublon" })],
    { fetchedAt: "2026-12-04T04:00:00.000Z" },
  );
  assert.equal(artifact.products.length, 1);
  assert.equal(artifact.products[0].titleEn, "Gift Card — Steam (US)");
});

/* --------------------- 2. Refus d'un artefact fuité --------------------- */

test("un artefact contenant un champ interne est REFUSÉ entier", () => {
  const poisoned = {
    schema: 1,
    source: "fazercards-public",
    generatedAt: "2026-12-04T04:00:00.000Z",
    total: 1,
    products: [
      {
        slug: "leak",
        kind: "gift_card",
        status: "available",
        platform: "Steam",
        regions: [],
        denominations: [
          { id: "x", label: "$10", faceValue: "10 USD", region: "US", priceUsd: 10, available: true, supplierCostUsd: 9.4 },
        ],
      },
    ],
  };
  assert.equal(core.parsePublicCatalogArtifact(poisoned), null);
});

test("un artefact mal formé dégrade proprement (jamais d'exception)", () => {
  for (const bad of [null, 42, "texte", {}, { schema: 2 }, { schema: 1, source: "x" }]) {
    assert.equal(core.parsePublicCatalogArtifact(bad), null);
  }
});

test("l'artefact valide est relu et normalisé", () => {
  const artifact = core.toPublicCatalogArtifact([sourceProduct()], {
    fetchedAt: "2026-12-04T04:00:00.000Z",
  });
  const reread = core.parsePublicCatalogArtifact(JSON.parse(JSON.stringify(artifact)));
  assert.ok(reread);
  assert.equal(reread.products.length, 1);
  assert.equal(reread.generatedAt, "2026-12-04T04:00:00.000Z");
});

/* ---------------------------- 3. Fraîcheur ---------------------------- */

test("l'âge de la copie est calculé et qualifié", () => {
  const fresh = core.publicCatalogAge(
    { generatedAt: "2026-12-04T00:00:00.000Z" },
    Date.parse("2026-12-05T00:00:00.000Z"),
  );
  assert.equal(fresh.days, 1);
  assert.equal(fresh.aging, false);
  assert.equal(fresh.stale, false);

  const old = core.publicCatalogAge(
    { generatedAt: "2026-10-01T00:00:00.000Z" },
    Date.parse("2026-12-05T00:00:00.000Z"),
  );
  assert.equal(old.aging, true, "45 jours : signalée comme ancienne");
  assert.equal(old.stale, true, "45 jours : plus présentée comme à jour");
});

test("une copie absente ou non datée n'est jamais « fraîche »", () => {
  const none = core.publicCatalogAge(null);
  assert.equal(none.stale, true);
  assert.equal(none.generatedAt, null);
  const broken = core.publicCatalogAge({ generatedAt: "pas une date" });
  assert.equal(broken.stale, true);
});

/* --------------------- 4. Fiches d'aperçu non vendables --------------------- */

test("une fiche servie depuis la copie n'est jamais vendable", () => {
  const artifact = core.toPublicCatalogArtifact([sourceProduct()], {
    fetchedAt: "2026-12-04T04:00:00.000Z",
  });
  const products = core.publicArtifactToDigital(artifact);
  assert.equal(products.length, 1);
  const product = products[0];
  assert.equal(product.status, "coming_soon");
  // `isSellable` exige le statut `available` : la caisse est impossible.
  assert.equal(isSellable(product), false);
  // Les prix restent affichables (grille, « à partir de », Mini App) : c'est
  // le STATUT de la fiche qui interdit la vente, pas un prix masqué.
  assert.equal(product.denominations[0].available, true);
  assert.ok(product.denominations[0].priceUsd > 0);
  // Aucun routeur de commande ne peut rapprocher cette fiche du fournisseur.
  assert.equal(product.supplier, undefined);
  assert.ok(!JSON.stringify(product).includes("offer_secret_11"));
});

/* ----------------------- 5. Politique de service ----------------------- */

test("la copie n'est jamais prioritaire sur le catalogue live", () => {
  assert.equal(
    core.shouldUsePublicArtifact({ supplierConfigured: true, hasArtifact: true, publicOnly: true }),
    false,
  );
  assert.equal(
    core.shouldUsePublicArtifact({ supplierConfigured: false, hasArtifact: true, publicOnly: true }),
    true,
  );
  assert.equal(
    core.shouldUsePublicArtifact({ supplierConfigured: false, hasArtifact: true, publicOnly: false }),
    false,
    "l'administration n'édite jamais la copie en lecture seule",
  );
  assert.equal(
    core.shouldUsePublicArtifact({ supplierConfigured: false, hasArtifact: false, publicOnly: true }),
    false,
  );
});

test("Preview ne s'appelle jamais elle-même en production", () => {
  assert.equal(
    core.shouldSyncFromProduction({ supplierConfigured: false, vercelEnv: "production" }),
    false,
  );
  assert.equal(
    core.shouldSyncFromProduction({ supplierConfigured: false, vercelEnv: "preview" }),
    true,
  );
  assert.equal(
    core.shouldSyncFromProduction({ supplierConfigured: true, vercelEnv: "preview" }),
    false,
    "une clé fournisseur présente : le live est la source",
  );
  assert.equal(
    core.shouldSyncFromProduction({ supplierConfigured: false, vercelEnv: "preview", disabled: true }),
    false,
  );
});

/* ---------------- 6. Payload public de production accepté ---------------- */

test("la réponse de /api/fazercards/catalog est acceptée telle quelle", () => {
  const payload = JSON.parse(read("scripts/fixtures/fazercards-public-export-sample.json"));
  const artifact = core.artifactFromProductionPayload(payload);
  assert.ok(artifact, "l'export public de production doit être exploitable");
  assert.equal(artifact.products.length, 3);
  assert.equal(artifact.generatedAt, "2026-12-04T04:12:31.000Z");
  assert.ok(artifact.products.some((product) => product.kind === "game_topup"));
  assert.ok(!JSON.stringify(artifact).includes("supplierCostUsd"));
});

test("un payload public qui divulgue un champ interne est refusé", () => {
  const payload = JSON.parse(read("scripts/fixtures/fazercards-public-export-sample.json"));
  payload.products[0].denominations[0].supplierCostUsd = 9.4;
  assert.equal(core.artifactFromProductionPayload(payload), null);
});

test("un payload vide ou en erreur est refusé", () => {
  assert.equal(core.artifactFromProductionPayload({ ok: false }), null);
  assert.equal(core.artifactFromProductionPayload({ ok: true, products: [] }), null);
  assert.equal(core.artifactFromProductionPayload({ ok: true, products: "x" }), null);
});

/* ---------------------- 7. Câblage du catalogue public ---------------------- */

test("la vitrine lit la copie publique quand le fournisseur n'est pas configuré", () => {
  const store = read("src/lib/digital-store.ts")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");
  assert.match(store, /getEffectivePublicCatalog\(\)/);
  assert.match(store, /shouldUsePublicArtifact\(/);
  assert.match(store, /publicPreviewCatalog\(/);
  // La copie s'insère dans la branche « pas de catalogue live ».
  assert.match(store, /snapshotProducts \?\? \(await getStoredCatalog/);
});

test("la route catalogue sert la copie publique sans clé fournisseur", () => {
  const route = read("src/app/api/fazercards/catalog/route.ts");
  assert.match(route, /getEffectivePublicCatalog/);
  assert.match(route, /source: "public-artifact"/);
});

test("le cron fournisseur refuse tout environnement non-production", () => {
  const cron = read("src/app/api/cron/fazercards-catalog/route.ts");
  assert.match(cron, /productionPaymentsEnabled\(\)/);
  assert.match(cron, /error: "not_production"/);
});

test("les événements de synchronisation restent bornés (pas de payload géant)", () => {
  // Un fournisseur en panne produit un message par catégorie : la copie doit
  // rester lisible et auditable.
  const errors = Array.from({ length: 200 }, (_, i) => `cat ${i} : échec`);
  const artifact = core.toPublicCatalogArtifact([sourceProduct()], {
    fetchedAt: "2026-12-04T04:00:00.000Z",
    syncErrors: errors,
  });
  assert.equal(artifact.syncErrors.length, 20);
});

/* ------------------------ 8. Bandeau de fraîcheur ------------------------ */

const notices = await import("../src/lib/catalog-notice.ts");

test("le catalogue live n'affiche aucun bandeau", () => {
  assert.equal(notices.catalogNoticeFromSource({ source: "fazercards-live" }), null);
});

test("une copie publique affiche sa date, et devient « archive » si périmée", () => {
  const preview = notices.catalogNoticeFromSource({
    source: "public-artifact",
    generatedAt: "2026-12-04T04:12:31.000Z",
    ageDays: 3,
    stale: false,
  });
  assert.deepEqual(preview, {
    kind: "preview",
    generatedAt: "2026-12-04T04:12:31.000Z",
    ageDays: 3,
    stale: false,
  });

  const archived = notices.catalogNoticeFromSource({
    source: "public-artifact",
    generatedAt: "2026-10-01T00:00:00.000Z",
    ageDays: 65,
    stale: true,
  });
  assert.equal(archived.kind, "archived");
  assert.equal(archived.stale, true);
});

test("sans copie du fournisseur, le bandeau signale une archive", () => {
  assert.equal(notices.catalogNoticeFromSource({ source: "seed" }).kind, "archived");
  assert.equal(notices.catalogNoticeFromSource(null), null);
});

test("la vitrine et la fiche produit reçoivent le bandeau", () => {
  // La fraîcheur est lue DANS l'instantané servi (voir `SharedCatalogSnapshot.source`) :
  // la relire après coup faisait annoncer la date du fichier versionné sur une
  // page rendue depuis la synchronisation du jour.
  assert.match(read("src/app/(site)/codes/page.tsx"), /catalogNoticeFromSource\(snapshot\.source\)/);
  assert.match(read("src/app/(site)/codes/[slug]/page.tsx"), /catalogNoticeFromSource\(source\)/);
  assert.match(read("src/components/digital-store-view.tsx"), /<PreviewCatalogNotice/);
});

/* --------------------- 9. Parité d'affichage avec la vitrine --------------------- */

test("une fiche importée sans visuel garde une carte lisible", () => {
  // Les copies produites par la production ne portent ni couleur, ni
  // caractéristiques, ni note de livraison : sans replis, la carte serait
  // grise et vide alors que la production affiche du contenu.
  const artifact = core.toPublicCatalogArtifact([sourceProduct()], {
    fetchedAt: "2026-12-04T04:00:00.000Z",
  });
  const [product] = artifact.products;
  assert.match(product.color, /^#[0-9A-Fa-f]{6}$/);
  assert.ok(product.featuresAr.length > 0);
  assert.ok(product.featuresEn.length > 0);
  assert.ok(product.deliveryNoteAr.length > 0);
  assert.ok(product.deliveryNoteEn.length > 0);
  // La couleur de repli est déterministe : même slug = même couleur, y
  // compris pour une copie relue sans couleur (export/artefact ancien).
  assert.equal(core.publicCatalogColor("fzr-topup-pubg-mobile"), core.publicCatalogColor("fzr-topup-pubg-mobile"));
  const reloaded = core.parsePublicCatalogArtifact({
    schema: core.PUBLIC_CATALOG_SCHEMA,
    source: "fazercards-public",
    generatedAt: "2026-12-04T04:00:00.000Z",
    products: [
      {
        slug: "fzr-topup-pubg-mobile",
        kind: "game_topup",
        status: "available",
        platform: "PUBG Mobile",
        denominations: [{ id: "x", label: "60 UC", faceValue: "60 UC", region: "MENA", priceUsd: 1.25, available: true }],
      },
    ],
  });
  assert.equal(reloaded.products[0].color, core.publicCatalogColor("fzr-topup-pubg-mobile"));
  assert.ok(reloaded.products[0].featuresEn.length > 0);
});

test("les valeurs fournies par la production sont conservées telles quelles", () => {
  const artifact = core.toPublicCatalogArtifact(
    [
      sourceProduct({
        color: "#123456",
        featuresEn: ["Feature A"],
        deliveryNoteEn: "Note B",
      }),
    ],
    { fetchedAt: "2026-12-04T04:00:00.000Z" },
  );
  const [product] = artifact.products;
  assert.equal(product.color, "#123456");
  assert.deepEqual(product.featuresEn, ["Feature A"]);
  assert.equal(product.deliveryNoteEn, "Note B");
});
