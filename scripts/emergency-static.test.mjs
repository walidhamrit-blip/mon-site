#!/usr/bin/env node
/**
 * Mode statique de secours — isolation des deux modes.
 *
 * Deux familles d'assertions, sans base ni réseau :
 *  1. le noyau PUR (`emergency-static-core.ts`) : activation explicite,
 *     nettoyage du snapshot par liste blanche (aucun champ interne),
 *     quantités validées, totaux en centimes, message WhatsApp honnête
 *     (demande manuelle, jamais « commande confirmée »), numéro officiel ;
 *  2. le CÂBLAGE (lecture de source) : le court-circuit statique ne vit que
 *     sur la lecture publique, avant la base ; le chemin administration et
 *     les écritures restent intacts ; la fiche remplace la caisse par le
 *     panneau manuel uniquement en mode secours.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const {
  EMERGENCY_STATIC_MODE_ENV,
  isEmergencyStaticMode,
  emergencyCacheModeKey,
  isEmergencyProductionEnv,
  evaluateEmergencySnapshotActivation,
  emergencyOrderableDenominations,
  isEmergencyOrderableDenomination,
  sanitizeEmergencyCatalog,
  roundUsd,
  clampEmergencyQuantity,
  validateEmergencyQuantity,
  emergencyLineTotalUsd,
  emergencyOrderTotalUsd,
  buildEmergencyWhatsAppMessage,
  buildEmergencyWhatsAppUrl,
} = await import("../src/lib/emergency-static-core.ts");

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (relativePath) => readFileSync(`${root}/${relativePath}`, "utf8");
/** Retire commentaires et espaces pour ne comparer que le code exécuté. */
function code(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");
}

const digitalStore = read("src/lib/digital-store.ts");
const catalogCache = read("src/lib/catalog-cache.ts");
const siteStore = read("src/lib/store.ts");
const codesPage = read("src/app/(site)/codes/page.tsx");
const productPage = read("src/app/(site)/codes/[slug]/page.tsx");
const details = read("src/app/(site)/codes/[slug]/digital-product-details.tsx");
const panel = read("src/app/(site)/codes/[slug]/emergency-order-panel.tsx");
const storeView = read("src/components/digital-store-view.tsx");
const categoryPage = read("src/app/(site)/codes/category/[kind]/page.tsx");
const snapshotRaw = read("src/lib/emergency-catalog.json");
const configSource = read("src/lib/config.ts");

/** Numéro WhatsApp officiel déjà configuré dans le projet (jamais un nouveau numéro inventé). */
const whatsappMatch = configSource.match(/whatsapp:\s*"(\d+)"/);
assert.ok(whatsappMatch, "config.ts doit déclarer le numéro WhatsApp officiel");
const OFFICIAL_WHATSAPP = whatsappMatch[1];

/* ------------------------- Activation explicite ------------------------ */

test("le mode secours est désactivé par défaut (mode normal inchangé)", () => {
  assert.equal(EMERGENCY_STATIC_MODE_ENV, "NOKHBA_EMERGENCY_STATIC_MODE");
  assert.equal(isEmergencyStaticMode({}), false);
  assert.equal(isEmergencyStaticMode({ NOKHBA_EMERGENCY_STATIC_MODE: "" }), false);
  assert.equal(isEmergencyStaticMode({ NOKHBA_EMERGENCY_STATIC_MODE: "0" }), false);
  assert.equal(isEmergencyStaticMode({ NOKHBA_EMERGENCY_STATIC_MODE: "yes" }), false);
  assert.equal(isEmergencyStaticMode(), false, "sans variable positionnée, le site suit le mode normal");
});

test("seules les valeurs explicites 1/true activent le mode secours", () => {
  for (const value of ["1", "true", "TRUE", " True ", " 1 "]) {
    assert.equal(isEmergencyStaticMode({ NOKHBA_EMERGENCY_STATIC_MODE: value }), true, value);
  }
});

/* --------------------------- Nettoyage snapshot ------------------------ */

const INTERNAL_KEYS = [
  "supplierCostUsd",
  "supplierOfferId",
  "supplierCategoryId",
  "reloadlyProductId",
  "reloadlyCountryCode",
  "reloadlyUnitPrice",
  "marginPercent",
  "supplierFeePercent",
  "supplierDiscountPercent",
  "supplier",
];

function collectKeys(value, into = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, into);
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      into.add(key);
      collectKeys(child, into);
    }
  }
  return into;
}

test("le snapshot versionné ne contient aucun champ interne, à aucun niveau", () => {
  const keys = collectKeys(JSON.parse(snapshotRaw));
  for (const key of INTERNAL_KEYS) {
    assert.equal(keys.has(key), false, `champ interne interdit dans le snapshot : ${key}`);
  }
});

test("le snapshot versionné est exploitable et ne contient que des fiches publiques", () => {
  const snapshot = sanitizeEmergencyCatalog(JSON.parse(snapshotRaw));
  assert.ok(snapshot.products.length > 0, "le snapshot livré doit contenir des fiches");
  assert.ok(snapshot.generatedAt && !Number.isNaN(Date.parse(snapshot.generatedAt)));
  for (const product of snapshot.products) {
    assert.ok(["available", "coming_soon"].includes(product.status), product.slug);
    assert.equal(product.fulfillment, "manual", "livraison toujours manuelle en mode secours");
    for (const denomination of product.denominations) {
      assert.ok(Number.isFinite(denomination.priceUsd) && denomination.priceUsd > 0);
    }
  }
});

test("le snapshot livré est le catalogue réel régénéré (public-api), activable en production", () => {
  const raw = JSON.parse(snapshotRaw);
  // Exigence de la revue #401 : un snapshot destiné à la production ne peut
  // pas être le repli seed. Le garde-fou bloquerait l'activation sinon —
  // ce test rend le blocage visible dès la CI plutôt qu'au déploiement.
  assert.equal(raw.source, "public-api");
  const snapshot = sanitizeEmergencyCatalog(raw);
  assert.ok(
    snapshot.products.length >= 100,
    `catalogue réel attendu (centaines de fiches), reçu ${snapshot.products.length}`,
  );
  assert.deepEqual(
    evaluateEmergencySnapshotActivation(snapshot, { NODE_ENV: "production" }),
    { ok: true },
  );
  // Tous les montants publiés par l'API publique sont disponibles et tarifés.
  let denominations = 0;
  let available = 0;
  for (const product of snapshot.products) {
    for (const denomination of product.denominations) {
      denominations++;
      if (denomination.available) available++;
      assert.ok(denomination.priceUsd > 0, `${product.slug}/${denomination.id}`);
    }
  }
  assert.ok(denominations > 0);
  assert.equal(available, denominations, "l'API publique ne liste que des montants disponibles");
});

test("dans le snapshot réel, une fiche coming_soon à montants disponibles n'est jamais commandable", () => {
  const snapshot = sanitizeEmergencyCatalog(JSON.parse(snapshotRaw));
  const comingSoonWithAvailable = snapshot.products.filter(
    (product) =>
      product.status === "coming_soon" &&
      product.denominations.some((denomination) => denomination.available),
  );
  assert.ok(
    comingSoonWithAvailable.length >= 1,
    "le catalogue réel doit contenir au moins une fiche coming_soon documentant ce cas",
  );
  for (const product of comingSoonWithAvailable) {
    assert.deepEqual(emergencyOrderableDenominations(product), [], product.slug);
  }
  // Et au moins une fiche available réellement commandable existe.
  assert.ok(
    snapshot.products.some((product) => emergencyOrderableDenominations(product).length > 0),
    "le snapshot doit aussi contenir des fiches commandables manuellement",
  );
});

test("le nettoyage applique une liste blanche et rejette brouillons, archivés et prix invalides", () => {
  const snapshot = sanitizeEmergencyCatalog({
    version: 1,
    generatedAt: "2026-12-24T00:00:00.000Z",
    source: "public-api",
    products: [
      {
        id: "ok-1",
        slug: "ok-one",
        kind: "gift_card",
        status: "available",
        platform: "Steam",
        color: "#000000",
        titleAr: "بطاقة",
        titleEn: "Card",
        descriptionAr: "",
        descriptionEn: "",
        image: "/x.jpg",
        regions: ["global"],
        featuresAr: [],
        featuresEn: [],
        deliveryNoteAr: "",
        deliveryNoteEn: "",
        fulfillment: "auto",
        supplierCostUsd: 4.2,
        reloadlyProductId: 123,
        denominations: [
          { id: "d1", label: "$10", faceValue: "10 USD", region: "US", priceUsd: 10.6, available: true, supplierCostUsd: 9 },
          { id: "d2", label: "$0", faceValue: "0 USD", region: "US", priceUsd: 0, available: true },
          { id: "d3", label: "NaN", faceValue: "?", region: "US", priceUsd: "abc", available: true },
          { id: "d4", label: "$5", faceValue: "5 USD", region: "US", priceUsd: 5.005, available: false },
        ],
        sortOrder: 3,
      },
      { id: "draft-1", slug: "draft", kind: "gift_card", status: "draft", titleAr: "x", titleEn: "x", denominations: [] },
      { id: "arch-1", slug: "archived", kind: "gift_card", status: "archived", titleAr: "x", titleEn: "x", denominations: [] },
      { id: "ok-1", slug: "duplicate", kind: "gift_card", status: "available", titleAr: "x", titleEn: "x", denominations: [] },
      { id: "other", slug: "ok-one", kind: "gift_card", status: "available", titleAr: "x", titleEn: "x", denominations: [] },
      { id: "notitle", slug: "no-title", kind: "gift_card", status: "available", titleAr: "", titleEn: "", denominations: [] },
    ],
  });
  assert.equal(snapshot.products.length, 1);
  const [product] = snapshot.products;
  assert.equal(product.fulfillment, "manual", "le mode auto ne survit jamais dans le snapshot");
  assert.deepEqual(product.denominations.map((d) => d.id), ["d1", "d4"]);
  assert.equal(product.denominations[1].priceUsd, 5.01, "prix arrondis en centimes");
  assert.equal(product.denominations[1].available, false, "la disponibilité source est conservée telle quelle");
  const keys = collectKeys(snapshot);
  for (const key of INTERNAL_KEYS) assert.equal(keys.has(key), false, key);
});

test("une source inexploitable donne un catalogue vide explicite, jamais un repli inventé", () => {
  for (const raw of [null, undefined, {}, { products: "nope" }, { products: [null, 42, "x"] }]) {
    const snapshot = sanitizeEmergencyCatalog(raw);
    assert.equal(snapshot.products.length, 0);
  }
});

/* ------------------------- Quantités et totaux ------------------------- */

test("les quantités sont validées sans correction silencieuse", () => {
  const denomination = { priceUsd: 10, minQuantity: 2, maxQuantity: 5 };
  assert.deepEqual(validateEmergencyQuantity(3, denomination), { ok: true, quantity: 3 });
  assert.deepEqual(validateEmergencyQuantity(0, denomination), { ok: false, reason: "below_minimum" });
  assert.deepEqual(validateEmergencyQuantity(1, denomination), { ok: false, reason: "below_minimum" });
  assert.deepEqual(validateEmergencyQuantity(6, denomination), { ok: false, reason: "above_maximum" });
  assert.deepEqual(validateEmergencyQuantity(2.5, denomination), { ok: false, reason: "not_an_integer" });
  assert.deepEqual(validateEmergencyQuantity(Number.NaN, denomination), { ok: false, reason: "not_an_integer" });
  assert.deepEqual(validateEmergencyQuantity(-3, denomination), { ok: false, reason: "below_minimum" });
});

test("le clamp du panneau respecte les bornes du montant et le plafond secours", () => {
  assert.equal(clampEmergencyQuantity(0, { priceUsd: 10 }), 1);
  assert.equal(clampEmergencyQuantity(500, { priceUsd: 10 }), 99);
  assert.equal(clampEmergencyQuantity(500, { priceUsd: 10, maxQuantity: 4 }), 4);
  assert.equal(clampEmergencyQuantity(Number.NaN, { priceUsd: 10, minQuantity: 3 }), 3);
  assert.equal(clampEmergencyQuantity(2.9, { priceUsd: 10 }), 2);
});

test("les totaux sont calculés en centimes, sans dérive flottante", () => {
  assert.equal(roundUsd(0.1 + 0.2), 0.3);
  const lines = [
    { productTitle: "Steam", denominationLabel: "$10", unitPriceUsd: 10.6, quantity: 3 },
    { productTitle: "Robux", denominationLabel: "80", unitPriceUsd: 0.1, quantity: 2 },
  ];
  assert.equal(emergencyLineTotalUsd(lines[0]), 31.8);
  assert.equal(emergencyOrderTotalUsd(lines), 32);
  assert.equal(emergencyOrderTotalUsd([]), 0);
});

/* ------------------------- Message WhatsApp ---------------------------- */

test("le message WhatsApp contient produits, quantités, prix et total — et dit qu'il n'est PAS confirmé", () => {
  const message = buildEmergencyWhatsAppMessage({
    locale: "en",
    lines: [
      { productTitle: "Steam Wallet Code", denominationLabel: "$10", faceValue: "10 USD", region: "US", unitPriceUsd: 10.6, quantity: 2 },
    ],
    note: "Player ID 12345",
  });
  assert.match(message, /Steam Wallet Code/);
  assert.match(message, /Quantity: 2/);
  assert.match(message, /Unit price: 10\.60 USD/);
  assert.match(message, /Total: 21\.20 USD/);
  assert.match(message, /Player ID 12345/);
  assert.match(message, /NOT automatically registered or confirmed/);
  assert.match(message, /manual payment/);
  assert.doesNotMatch(message, /order confirmed/i, "jamais une fausse confirmation");
  assert.doesNotMatch(message, /payment successful/i);
});

test("la version arabe du message dit aussi que le paiement est manuel et non confirmé automatiquement", () => {
  const message = buildEmergencyWhatsAppMessage({
    locale: "ar",
    lines: [{ productTitle: "بطاقة Steam", denominationLabel: "$10", unitPriceUsd: 10.6, quantity: 1 }],
  });
  assert.match(message, /المجموع: 10\.60 USD/);
  assert.match(message, /ليس طلباً مسجلاً أو مؤكداً تلقائياً/);
  assert.match(message, /يدوياً/);
});

test("la demande de disponibilité ne fabrique ni prix ni total", () => {
  const message = buildEmergencyWhatsAppMessage({
    locale: "en",
    lines: [],
    enquiryProductTitle: "Steam Wallet Code",
  });
  assert.match(message, /check availability of: Steam Wallet Code/);
  assert.doesNotMatch(message, /Total:/);
});

test("le lien WhatsApp utilise le numéro officiel configuré ; numéro inexploitable => null explicite", () => {
  const url = buildEmergencyWhatsAppUrl(OFFICIAL_WHATSAPP, "Bonjour Nokhba");
  assert.ok(url);
  assert.ok(url.startsWith(`https://wa.me/${OFFICIAL_WHATSAPP}?text=`));
  assert.ok(buildEmergencyWhatsAppUrl("+218 91 344 2640", "x").startsWith("https://wa.me/218913442640"));
  for (const bad of ["", "abc", "123", "1234567890123456"]) {
    assert.equal(buildEmergencyWhatsAppUrl(bad, "x"), null, JSON.stringify(bad));
  }
});

/* ------------------------------ Câblage -------------------------------- */

test("la lecture publique du catalogue court-circuite AVANT le fournisseur et la base", () => {
  const flat = code(digitalStore);
  assert.match(flat, /if \(isEmergencyStaticMode\(\)\) \{ const snapshot = getEmergencyCatalogSnapshot\(\);/);
  const staticIndex = flat.indexOf("getEmergencyCatalogSnapshot()");
  const memoIndex = flat.indexOf("publicCatalogCache && now - publicCatalogCache.at");
  const liveIndex = flat.indexOf("const live = await getLiveCatalog();");
  assert.ok(staticIndex > 0 && staticIndex < memoIndex, "le snapshot précède le mémo");
  assert.ok(staticIndex < liveIndex, "le snapshot précède le catalogue fournisseur");
});

test("le chemin administration et les écritures du catalogue restent intacts", () => {
  const flat = code(digitalStore);
  // La lecture non publique (administration) part AVANT la garde statique.
  assert.match(
    flat,
    /if \(!publicOnly\) return getStoredCatalog\(\{ publicOnly: false \}\);\s*if \(isEmergencyStaticMode\(\)\)/,
  );
  // Aucune écriture n'est court-circuitée par le mode secours.
  assert.match(flat, /export async function upsertDigitalProduct[\s\S]*?await ensureSchema\(\)/);
  assert.match(flat, /export async function deleteDigitalProduct[\s\S]*?await ensureSchema\(\)/);
  assert.match(flat, /export async function getAdminBoutiqueCatalog/);
});

test("les réglages publics partagés sautent Neon en mode secours — sans toucher getSiteData", () => {
  const flat = code(catalogCache);
  assert.match(flat, /if \(isEmergencyStaticMode\(\)\) \{ return getDefaultSiteData\(\); \}/);
  assert.match(flat, /return getSiteData\(\);/);
  // getSiteData lui-même n'est jamais court-circuité : l'admin lit toujours la base.
  const storeFlat = code(siteStore);
  assert.doesNotMatch(storeFlat, /isEmergencyStaticMode/);
  assert.match(storeFlat, /export function getDefaultSiteData\(\): SiteData/);
  assert.match(storeFlat, /return getDefaultSiteData\(\);/);
});

test("les pages boutique transmettent le mode et la date du snapshot (URLs inchangées)", () => {
  assert.match(code(codesPage), /staticMode=\{isEmergencyStaticMode\(\)\}/);
  assert.match(code(codesPage), /catalogGeneratedAt=\{getEmergencyCatalogGeneratedAt\(\)\}/);
  assert.match(code(productPage), /staticMode=\{isEmergencyStaticMode\(\)\}/);
  assert.match(code(categoryPage), /isEmergencyStaticMode\(\) && !degraded/);
  // Le sitemap (rendu par crawl, donc par requête) lit les réglages par le
  // cache partagé : en mode secours il ne tente plus Neon pour la config,
  // et ses URLs produits viennent du snapshot via la lecture publique.
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /getSiteDataCachedShared as getSiteDataCached/);
  assert.match(sitemap, /const catalog = await getDigitalCatalog\(\{ publicOnly: true \}\);/);
  // Les URLs publiques et le rendu dynamique restent ceux du mode normal.
  for (const source of [codesPage, productPage, categoryPage]) {
    assert.match(source, /export const dynamic = "force-dynamic";/);
  }
});

test("la fiche remplace la caisse automatique par le panneau manuel uniquement en mode secours", () => {
  const flat = code(details);
  assert.match(flat, /staticMode = false/);
  assert.match(flat, /sellable && !staticMode/);
  assert.match(flat, /\{staticMode \? \( <EmergencyOrderPanel/);
  assert.match(flat, /buyDenomination && !staticMode/);
  // Hors mode secours, la caisse normale est toujours là.
  assert.match(details, /<DigitalBuyDialog/);
});

test("la vitrine affiche le bandeau secours et masque les raccourcis Telegram dépendants de la base", () => {
  const flat = code(storeView);
  assert.match(flat, /staticMode && !degraded/);
  assert.match(flat, /<EmergencyStaticNotice ar=\{ar\} generatedAt=\{catalogGeneratedAt\}/);
  assert.match(flat, /!staticMode && \( <div className="site-container px-4 pb-4/);
  assert.match(flat, /!staticMode && \( <TelegramShopPanel/);
});

test("en panne dégradée (mode normal), la vitrine ne promet ni paiement automatique ni livraison instantanée", () => {
  // Incident Railway 2026-12-24 : base configured mais lectures en échec →
  // état dégradé → avis de maintenance, mais les sections décrivaient encore
  // le parcours automatique (NOWPayments, code après confirmation, FAQ).
  const flat = code(storeView);
  // Hero : variante maintenance manuelle quand dégradé hors mode secours.
  assert.match(flat, /ordering on the site is currently paused for technical maintenance/);
  // Étapes d'achat manuelles aussi quand dégradé (WhatsApp, pas de caisse).
  assert.match(flat, /\(staticMode \|\| degraded \?/);
  // Chip « livraison instantanée » masqué en panne comme en secours.
  assert.match(flat, /!\(degraded \|\| staticMode\) && \( <span className="chip"> \{ar \? "تسليم رقمي فوري"/);
  // FAQ automatique masquée quand dégradé…
  assert.match(flat, /!\(degraded \|\| staticMode\) && \( <div> <h2[^>]*> \{ar \? "أسئلة شائعة قبل الشراء"/);
  // …et son JSON-LD n'est émis que si la FAQ est visible.
  assert.match(code(codesPage), /\.\.\.\(degraded \|\| isEmergencyStaticMode\(\) \? \[\] : \[faqSchema\]\)/);
});

/* ------------- Disponibilité des commandes (revue #401) ---------------- */

test("une fiche coming_soon n'ouvre AUCUNE commande, même avec des montants marqués disponibles", () => {
  const comingSoon = {
    status: "coming_soon",
    denominations: [
      { id: "d1", label: "$10", faceValue: "10 USD", region: "US", priceUsd: 10.6, available: true },
      { id: "d2", label: "$25", faceValue: "25 USD", region: "US", priceUsd: 25, available: true },
    ],
  };
  assert.deepEqual(emergencyOrderableDenominations(comingSoon), []);
  for (const denomination of comingSoon.denominations) {
    assert.equal(isEmergencyOrderableDenomination(comingSoon, denomination), false);
  }
});

test("seule une fiche available avec des montants disponibles est commandable", () => {
  const available = {
    status: "available",
    denominations: [
      { id: "d1", label: "$10", faceValue: "10 USD", region: "US", priceUsd: 10.6, available: true },
      { id: "d2", label: "$25", faceValue: "25 USD", region: "US", priceUsd: 25, available: false },
      { id: "d3", label: "$0", faceValue: "0 USD", region: "US", priceUsd: 0, available: true },
    ],
  };
  assert.deepEqual(
    emergencyOrderableDenominations(available).map((d) => d.id),
    ["d1"],
  );
  assert.equal(isEmergencyOrderableDenomination(available, available.denominations[0]), true);
  assert.equal(isEmergencyOrderableDenomination(available, available.denominations[1]), false);
  // Draft/archived : jamais commandables (défense en profondeur, le nettoyage les retire déjà).
  for (const status of ["draft", "archived"]) {
    assert.deepEqual(emergencyOrderableDenominations({ status, denominations: available.denominations }), []);
  }
});

test("le panneau délègue la décision au noyau pur et ne commande jamais une fiche coming_soon", () => {
  assert.match(panel, /emergencyOrderableDenominations\(product\)/);
  assert.doesNotMatch(panel, /denomination\.available\)\.map|\.filter\(\(denomination\) => denomination\.available\)/);
  assert.match(panel, /product\.status === "coming_soon"/);
  assert.match(panel, /no amount is presented as orderable|لا يُعرض أي مبلغ كقابل للطلب/);
});

/* ------------------- Séparation des caches par mode -------------------- */

test("la clé de cache distingue normal et secours, dans les deux sens", () => {
  assert.equal(emergencyCacheModeKey({}), "normal");
  assert.equal(emergencyCacheModeKey({ NOKHBA_EMERGENCY_STATIC_MODE: "0" }), "normal");
  assert.equal(emergencyCacheModeKey({ NOKHBA_EMERGENCY_STATIC_MODE: "1" }), "emergency-static");
  assert.equal(emergencyCacheModeKey({ NOKHBA_EMERGENCY_STATIC_MODE: "true" }), "emergency-static");
  assert.notEqual(
    emergencyCacheModeKey({ NOKHBA_EMERGENCY_STATIC_MODE: "1" }),
    emergencyCacheModeKey({}),
    "les deux modes n'ont jamais la même clé : aucun cache ne peut être relu pour l'autre mode",
  );
});

test("les deux caches partagés incluent la clé de mode et conservent tags et TTL", () => {
  const flat = code(catalogCache);
  assert.match(flat, /const CACHE_MODE_KEY = emergencyCacheModeKey\(\);/);
  assert.match(flat, /\["site-data", CACHE_MODE_KEY, "website-offer-35-v3-closing-22"\]/);
  assert.match(flat, /\["public-catalog", CACHE_MODE_KEY\]/);
  // TTL et invalidation existants préservés.
  assert.match(flat, /revalidate: SITE_DATA_REVALIDATE_SECONDS, tags: \[CACHE_TAGS\.site\]/);
  assert.match(flat, /revalidate: DIGITAL_CATALOG_REVALIDATE_SECONDS, tags: \[CACHE_TAGS\.catalog\]/);
});

test("bascule avec cache déjà rempli : la clé change avec le mode figé au démarrage", () => {
  // Le mode est lu au chargement du module (redéploiement = nouvel env) :
  // simuler les deux démarrages donne deux clés distinctes pour chaque cache,
  // donc le remplissage « normal » n'est jamais servi en secours et inversement.
  const normalKeys = [
    `site-data:${emergencyCacheModeKey({})}`,
    `public-catalog:${emergencyCacheModeKey({})}`,
  ];
  const emergencyKeys = [
    `site-data:${emergencyCacheModeKey({ NOKHBA_EMERGENCY_STATIC_MODE: "1" })}`,
    `public-catalog:${emergencyCacheModeKey({ NOKHBA_EMERGENCY_STATIC_MODE: "1" })}`,
  ];
  for (const key of emergencyKeys) assert.equal(normalKeys.includes(key), false, key);
  for (const key of normalKeys) assert.equal(emergencyKeys.includes(key), false, key);
});

/* --------------------- Garde-fou production/snapshot ------------------- */

test("en production, seul un snapshot public-api peut être activé", () => {
  const prod = { NODE_ENV: "production" };
  const vercelProd = { NODE_ENV: "production", VERCEL_ENV: "production" };
  const vercelPreview = { NODE_ENV: "production", VERCEL_ENV: "preview" };
  assert.deepEqual(evaluateEmergencySnapshotActivation({ source: "public-api" }, prod), { ok: true });
  assert.deepEqual(
    evaluateEmergencySnapshotActivation({ source: "seed-defaults" }, prod),
    { ok: false, reason: "seed_defaults_in_production" },
  );
  assert.deepEqual(
    evaluateEmergencySnapshotActivation({ source: "unknown" }, vercelProd),
    { ok: false, reason: "unknown_source_in_production" },
  );
  // Hors production : démo/CI/dev peuvent utiliser le snapshot seed.
  assert.deepEqual(evaluateEmergencySnapshotActivation({ source: "seed-defaults" }, { NODE_ENV: "development" }), { ok: true });
  assert.deepEqual(evaluateEmergencySnapshotActivation({ source: "seed-defaults" }, {}), { ok: true });
  assert.deepEqual(evaluateEmergencySnapshotActivation({ source: "seed-defaults" }, vercelPreview), { ok: true });
  assert.equal(isEmergencyProductionEnv(vercelProd), true);
  assert.equal(isEmergencyProductionEnv(vercelPreview), false);
  assert.equal(isEmergencyProductionEnv({ NODE_ENV: "production" }), true);
});

test("le garde-fou est appliqué sur la lecture publique du catalogue", () => {
  const flat = code(digitalStore);
  assert.match(flat, /const activation = evaluateEmergencySnapshotActivation\(snapshot\);/);
  assert.match(flat, /if \(!activation\.ok\) \{ throw new Error\(/);
  assert.match(flat, /catalog:export-static/);
  // Et dans le chargeur, point de passage du chemin direct sans Data Cache.
  const loader = code(read("src/lib/emergency-catalog.ts"));
  assert.match(loader, /const activation = evaluateEmergencySnapshotActivation\(snapshot\);/);
  assert.match(loader, /if \(!activation\.ok\) \{ throw new Error\(/);
});

test("aucune page publique ne lit les réglages via le wrapper store (accès Neon direct)", () => {
  // Revue finale Railway (#401) : les pages publiques — éditoriales comme
  // boutique — lisent les réglages via `getSiteDataCachedShared`, court-
  // circuité en mode secours. L'ancien wrapper `getSiteDataCached`
  // (store.ts, lecture Neon par requête) ne doit plus être importé côté
  // public ; il reste disponible pour les lecteurs non publics inchangés.
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = `${dir}/${entry.name}`;
      return entry.isDirectory() ? walk(full) : [full];
    });
  const publicFiles = [
    ...walk(`${root}/src/app/(site)`),
    `${root}/src/app/api/digital/products/[slug]/route.ts`,
    // Données de la section d'accueil (composant serveur de la home).
    `${root}/src/lib/services-experience-page.ts`,
  ].filter((f) => /\.tsx?$/.test(f));
  assert.ok(publicFiles.length > 20, "inventaire des pages publiques incomplet");
  for (const file of publicFiles) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(
      source,
      /import \{[^}]*\bgetSiteDataCached\b(?!\w)[^}]*\} from "@\/lib\/store"/,
      `${file} importe encore le wrapper store des réglages (Neon)`,
    );
  }
});

test("le snapshot réel n'entre jamais dans unstable_cache en mode secours (limite 2 Mo)", () => {
  const flat = code(catalogCache);
  // Le wrapper intercepte AVANT l'entrée cachée du mode normal.
  assert.match(flat, /export async function getPublicCatalogCached\(\): Promise<SharedCatalogSnapshot> \{ if \(isEmergencyStaticMode\(\)\) \{ return \{ products: getEmergencyStaticCatalog\(\), degraded: false \}; \} return getPublicCatalogCachedNormal\(\); \}/);
  // L'entrée unstable_cache du mode normal conserve tag catalogue, TTL et clé de mode.
  assert.match(flat, /const getPublicCatalogCachedNormal = unstable_cache\(/);
  assert.match(flat, /\["public-catalog", CACHE_MODE_KEY\]/);
  assert.match(flat, /revalidate: DIGITAL_CATALOG_REVALIDATE_SECONDS, tags: \[CACHE_TAGS\.catalog\]/);
});

/* -------------------- Numéro WhatsApp en mode secours ------------------ */

test("en mode secours, le numéro WhatsApp vient de la configuration par défaut codée en dur", () => {
  // getDefaultSiteData sert `siteConfig` tel quel : le numéro officiel
  // configuré dans config.ts reste donc correct sans aucune lecture Neon.
  const defaultsStart = siteStore.indexOf("export function getDefaultSiteData()");
  assert.ok(defaultsStart > 0);
  const defaultsBody = siteStore.slice(defaultsStart, defaultsStart + 800);
  assert.match(defaultsBody, /config: siteConfig,/);
  // Le numéro officiel est un E.164 plausible accepté par le constructeur de liens.
  assert.ok(OFFICIAL_WHATSAPP.length >= 7 && OFFICIAL_WHATSAPP.length <= 15);
  assert.ok(buildEmergencyWhatsAppUrl(OFFICIAL_WHATSAPP, "test")?.startsWith(`https://wa.me/${OFFICIAL_WHATSAPP}`));
});

test("le panneau manuel ne fait aucun appel API/base et construit son message par le noyau pur", () => {
  assert.doesNotMatch(panel, /fetch\(/);
  assert.doesNotMatch(panel, /\/api\//);
  assert.doesNotMatch(panel, /from "@\/db"|from "pg"|drizzle/);
  assert.match(panel, /buildEmergencyWhatsAppMessage/);
  assert.match(panel, /buildEmergencyWhatsAppUrl\(siteConfig\.whatsapp, message\)/);
  assert.match(panel, /validateEmergencyQuantity/);
  assert.match(panel, /data-testid="emergency-whatsapp-link"/);
  assert.match(panel, /testId="emergency-fallback-summary"/);
  assert.match(panel, /data-testid=\{testId\}/);
  assert.match(panel, /does not confirm|لا يعني تأكيد/);
});
