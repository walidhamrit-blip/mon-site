#!/usr/bin/env node
/**
 * Garde-fous de l'intégration FazerCards :
 *   1. catalogue mis en cache (fraîcheur bornée, synchro à vol unique,
 *      repli sur le dernier catalogue connu, jamais écrasé par une
 *      synchronisation vide) ;
 *   2. routage de la livraison : une commande du catalogue FazerCards
 *      (`fzr-…`) est achetée chez FazerCards, une commande historique
 *      reste livrée chez Reloadly ;
 *   3. la caisse FazerCards transmet le vrai `category_id` et les champs
 *      acheteur (player_id…) au lieu de les perdre.
 *
 * Ces tests lisent la source : ils vérifient le câblage, pas le réseau.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

function read(relativePath) {
  return readFileSync(`${root}/${relativePath}`, "utf8");
}

/** Retire commentaires et espaces pour ne comparer que le code exécuté. */
function code(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");
}

function bodyOf(source, functionName) {
  const flat = code(source);
  const start = flat.indexOf(`export async function ${functionName}`);
  const fallback =
    start === -1 ? flat.indexOf(`export function ${functionName}`) : start;
  assert.notEqual(fallback, -1, `fonction ${functionName} introuvable`);
  const nextExport = flat.indexOf("export ", fallback + 1);
  return flat.slice(fallback, nextExport === -1 ? flat.length : nextExport);
}

const catalog = read("src/lib/fazercards-catalog.ts");
const orders = read("src/lib/fazercards-orders.ts");
const digitalOrders = read("src/lib/digital-orders.ts");
const ipn = read("src/app/api/payments/ipn/route.ts");
const checkout = read("src/app/api/fazercards/checkout/route.ts");
const digitalStore = read("src/lib/digital-store.ts");
const envExample = read(".env.example");

/* ----------------------------- Cache catalogue --------------------------- */

test("le catalogue expose un cache avec TTL et repli périmé", () => {
  assert.match(catalog, /export async function getFazercardsCatalog\(/);
  assert.match(catalog, /FAZERCARDS_CATALOG_TTL_SECONDS/);
  assert.match(catalog, /FAZERCARDS_CATALOG_MAX_STALE_MINUTES/);
  assert.match(catalog, /export function invalidateFazercardsCatalogCache\(/);
  assert.match(catalog, /export function fazercardsCatalogCacheStatus\(/);
});

test("une seule synchronisation à la fois (vol unique)", () => {
  const body = bodyOf(catalog, "getFazercardsCatalog");
  assert.match(catalog, /let catalogInflight: Promise<FazercardsSyncResult> \| null = null/);
  const refresh = code(catalog).slice(
    code(catalog).indexOf("function refreshFazercardsCatalog"),
    code(catalog).indexOf("function snapshot"),
  );
  assert.match(refresh, /if \(catalogInflight\) return catalogInflight;/);
  assert.match(refresh, /catalogInflight = null;/);
  // Le cache est servi sans appel réseau tant que le TTL n'est pas dépassé.
  assert.match(body, /ageMs < ttlMs/);
  // Repli : un catalogue périmé reste utilisable si le rafraîchissement échoue.
  assert.match(body, /usableStale/);
});

test("une synchronisation vide n'écrase jamais un catalogue valide", () => {
  const flat = code(catalog);
  assert.match(
    flat,
    /if \(result\.products\.length > 0\) \{ const fetchedAt = Date\.now\(\); catalogCache = \{ result, fetchedAt \};/,
  );
});

test("la caisse utilise le catalogue en cache, pas une synchro par requête", () => {
  const flat = code(checkout);
  assert.match(flat, /getFazercardsCatalog\(\)/);
  assert.doesNotMatch(flat, /syncFazercardsCatalog\(\)/);
});

test("les variables de cache sont documentées dans .env.example", () => {
  assert.match(envExample, /FAZERCARDS_CATALOG_TTL_SECONDS=600/);
  assert.match(envExample, /FAZERCARDS_CATALOG_MAX_STALE_MINUTES=60/);
});

/* ------------------------------ Routage IPN ------------------------------ */

test("le chemin « fournisseur actif » n'efface plus les fiches créées dans l'admin", () => {
  // Panne du 30/11/2026 : tant que FazerCards était configuré, la vitrine
  // passait `customProducts: []` aux surcharges — les fiches créées dans
  // /admin (abonnements, licences sans équivalent fournisseur) n'apparaissaient
  // JAMAIS sur /codes, alors que la caisse savait les vendre. Le fournisseur
  // n'a pas de famille « abonnements » : ces fiches sont la seule source.
  const liveBranch = code(digitalStore).slice(
    code(digitalStore).indexOf("if (live) {"),
    code(digitalStore).indexOf("const storedBase"),
  );
  assert.ok(liveBranch.includes("if (live) {"), "branche « live » introuvable");
  assert.doesNotMatch(
    liveBranch,
    /customProducts:\s*\[\s*\]/,
    "les fiches admin (customProducts) ne doivent pas être vidées dans le chemin live",
  );
  // La caisse et la vitrine lisent le même catalogue : `getDigitalProductBySlug`
  // passe par `getDigitalCatalog({ publicOnly: true })`.
  const flat = code(digitalStore);
  assert.match(flat, /getDigitalProductBySlug/);
});

test("les préfixes de slug identifient le fournisseur", () => {
  const flat = code(catalog);
  assert.match(flat, /FAZERCARDS_SLUG_PREFIXES = \[ "fzr-topup-", "fzr-giftcard-", "fzr-gamekey-", \]/);
  assert.match(flat, /export function isFazercardsProductSlug\(/);
});

test("la livraison route les commandes fzr-… vers FazerCards", () => {
  const body = bodyOf(digitalOrders, "deliverPaidDigitalOrder");
  assert.match(body, /digitalOrderSupplier\(loaded\) === "fazercards"/);
  // Le drapeau `phoneCardApproved` (action admin) doit être transmis tel quel :
  // c'est lui, et lui seul, qui autorise un achat pour une carte téléphonique.
  assert.match(
    body,
    /deliverPaidFazercardsOrder\(\s*loaded\.id,\s*\{\s*adminOverride:\s*options\.adminOverride === true,\s*phoneCardApproved:\s*options\.phoneCardApproved === true,\s*manualPaymentApproved:\s*options\.manualPaymentApproved === true,?\s*\}/,
  );
  // Le routage doit précéder les contrôles Reloadly (config, produit relié).
  assert.ok(
    body.indexOf("deliverPaidFazercardsOrder") < body.indexOf("reloadlyConfigured"),
    "le fournisseur doit être choisi AVANT les contrôles Reloadly",
  );
});

test("le fournisseur par défaut reste Reloadly (commandes historiques)", () => {
  const flat = code(digitalOrders);
  assert.match(
    flat,
    /export function digitalOrderSupplier\(order: \{ productSlug\?: string \| null; productId\?: string \| null; \}\): DigitalSupplier \{ return isFazercardsProductRef\(order\.productSlug, order\.productId\) \? "fazercards" : "reloadly"; \}/,
  );
});

test("l'IPN NOWPayments met la livraison en file, quel que soit le fournisseur", () => {
  const flat = code(ipn);
  // La commande digitale n'est plus livrée en série dans le webhook : elle
  // entre dans la file (idempotence stricte) et le job est traité APRÈS la
  // réponse HTTP, pour que NOWPayments ne rejoue pas un webhook trop lent.
  assert.match(flat, /if \(order\.digitalOrderId\) \{/);
  assert.match(flat, /enqueueDelivery\(\{/);
  assert.match(flat, /after\(async \(\) => \{/);
  assert.match(flat, /runDeliveryQueue\(\{ limit: 3 \}\)/);
  // Le routage fournisseur reste dans le module de livraison (file → routage).
  assert.match(flat, /reserveWebhookEvent\(\{/);
});

/* ----------------------------- Caisse FazerCards ------------------------- */

test("la caisse mémorise le vrai category_id et les champs acheteur", () => {
  const body = bodyOf(orders, "createFazercardsCheckout");
  assert.match(body, /productId: product\.categoryId/);
  assert.match(body, /productSlug: input\.productId/);
  assert.match(body, /buyerFields/);
  assert.match(body, /buyer_fields_required/);
});

test("l'achat différé relit le category_id et les champs stockés", () => {
  const flat = code(orders);
  assert.match(flat, /const categoryId = order\.productId;/);
  assert.match(flat, /fields: storedBuyerFields\(order\)/);
  // Plus de reconstruction du category_id à partir du slug.
  assert.doesNotMatch(flat, /categoryId\.replace\("fzr-topup-", ""\)/);
});

test("le checkout expose categoryId à l'adaptateur", () => {
  assert.match(code(checkout), /categoryId: p\.categoryId/);
});

/* ------------------------- Suivi public (sécurité) ----------------------- */

test("la route de suivi FazerCards exige le jeton (jamais le seul ref)", () => {
  const route = read("src/app/api/fazercards/orders/[ref]/route.ts");
  const flat = code(route);
  assert.match(flat, /trackingTokenFromRequest\(req\)/);
  assert.match(flat, /getPublicDigitalOrder\(/);
  // Aucun déchiffrement direct : les codes ne sortent que par la couche
  // publique, qui vérifie l'empreinte du jeton.
  assert.doesNotMatch(flat, /decryptDigitalCodes\(/);
  assert.match(flat, /Cache-Control": "no-store"/);
});

/* ------------------- Compatibilité Next 16 (build Vercel) --------------- */

test("les routes dynamiques attendent params : Promise (Next 16)", () => {
  const files = [
    "src/app/api/fazercards/orders/[ref]/route.ts",
    "src/app/api/digital/orders/[ref]/route.ts",
  ];
  for (const file of files) {
    const flat = code(read(file));
    assert.match(
      flat,
      /params: Promise<\{/,
      `${file} : params doit être un Promise (sinon le build Next échoue)`,
    );
    assert.doesNotMatch(
      flat,
      /params: \{ ref: string \} \}/,
      `${file} : signature de params obsolète (Next 15/16)`,
    );
  }
});

/* ------------------------------ Sonde santé ----------------------------- */

test("/api/health expose l'état FazerCards sans le solde", () => {
  const flat = code(read("src/app/api/health/route.ts"));
  assert.match(flat, /checkFazercardsCredentials\(\{ timeoutMs: 6000 \}\)/);
  assert.match(flat, /fazercards,/);
  // Statut hydraté depuis la copie partagée (une instance neuve n'a pas de
  // cache mémoire : elle annoncerait « 0 produit » alors que la boutique
  // est pleine).
  assert.match(flat, /catalog: await fazercardsCatalogStatusLive\(\)/);
  assert.doesNotMatch(flat, /catalog: fazercardsCatalogCacheStatus\(\)/);
  // Le solde est une donnée financière : jamais dans l'objet renvoyé.
  const block = flat.slice(
    flat.indexOf("const fazercards = {"),
    flat.indexOf("const ok ="),
  );
  assert.ok(block.length > 0, "bloc fazercards introuvable");
  assert.doesNotMatch(block, /balance/, "le solde ne doit pas être exposé");
});

/* ------------- Garde-fou sandbox/live (codes de test vendus) ------------- */

test("aucune vente automatique quand Reloadly est en sandbox et le paiement réel", () => {
  const flat = code(digitalOrders);
  assert.match(flat, /export function reloadlyEnvironmentMismatch\(\): boolean/);
  assert.match(flat, /if \(nowPaymentsSandbox\(\)\) return false;/);
  assert.match(flat, /return reloadlyMode\(\) === "sandbox";/);
  // Caisse : refus AVANT encaissement.
  assert.match(flat, /reloadlyEnvironmentMismatch\(\)\) \{ console\.error\(/);
  assert.match(flat, /"supplier_mode_mismatch"/);
  // Livraison : bascule manuelle, jamais d'achat de code de test.
  assert.match(flat, /aucun code de test n'a été acheté/);
});

/* --------------------- Vitrine branchée sur FazerCards ------------------ */

const store = read("src/lib/digital-store.ts");
const types = read("src/lib/digital-types.ts");
const dialog = read("src/components/digital-buy-dialog.tsx");
const detailsPage = read("src/app/(site)/codes/[slug]/page.tsx");

test("le catalogue public vient du fournisseur quand la clé est configurée", () => {
  const flat = code(store);
  assert.match(flat, /async function getLiveCatalog\(\): Promise<DigitalProduct\[\] \| null>/);
  assert.match(flat, /if \(!fazercardsConfigured\(\)\) return null;/);
  assert.match(flat, /getFazercardsDigitalCatalog\(\{ noSync: true \}\)/);
  // L'admin reste sur la base : une fiche fournisseur n'est pas éditable.
  assert.match(flat, /if \(!publicOnly\) return getStoredCatalog\(\{ publicOnly: false \}\);/);
  // Le build ne dépend jamais de l'API tierce.
  assert.match(flat, /NEXT_PHASE === "phase-production-build"/);
});

test("la vitrine n'est jamais pré-générée avec le catalogue de repli", () => {
  // Panne vécue : pré-rendue au build (où le fournisseur est volontairement
  // ignoré), `/codes` servait 10 fiches de repli au lieu des 280 du
  // fournisseur jusqu'à la prochaine revalidation.
  const page = read("src/app/(site)/codes/page.tsx");
  assert.match(page, /export const dynamic = "force-dynamic";/);
  assert.doesNotMatch(page, /export const revalidate = 60;/);
  // Le rendu reste sans appel réseau : `noSync` sert la copie persistée.
  assert.match(code(store), /getFazercardsDigitalCatalog\(\{ noSync: true \}\)/);
});

test("les fiches converties portent leur fournisseur", () => {
  assert.match(code(types), /export type DigitalSupplier = "fazercards" \| "reloadly";/);
  assert.match(code(types), /supplier\?: DigitalSupplier;/);
  // Les fiches de la base sont explicitement Reloadly.
  assert.match(code(store), /supplier: "reloadly"/);
  assert.match(code(catalog), /supplier: "fazercards"/);
});

test("le dialogue d'achat route vers la caisse du bon fournisseur", () => {
  const flat = code(dialog);
  assert.match(flat, /const isFazercards = product\.supplier === "fazercards";/);
  assert.match(flat, /isFazercards \? "\/api\/fazercards\/checkout" : "\/api\/digital\/checkout"/);
  // Champs acheteur (player_id…) saisis avant l'encaissement.
  assert.match(flat, /requiredFields/);
  assert.match(flat, /fields: buyerFields/);
});

test("les fiches produit ne sont plus pré-générées au build", () => {
  // A08 : rendu par requête pour servir AR/EN depuis la même URL selon ?lang.
  assert.match(code(detailsPage), /export const dynamic = "force-dynamic";/);
  assert.doesNotMatch(code(detailsPage), /export const revalidate = 60;/);
  assert.doesNotMatch(code(detailsPage), /export async function generateStaticParams/);
});

test("l'API catalogue public n'expose jamais le coût d'achat", () => {
  const route = read("src/app/api/fazercards/catalog/route.ts");
  const flat = code(route);
  assert.match(flat, /getFazercardsDigitalCatalog\(\{[\s\S]*?force,[\s\S]*?timeBudgetMs:[\s\S]*?\}\)/,
    "le refresh admin doit passer le budget LONG aux synchros forcées");
  assert.doesNotMatch(flat, /supplierCostUsd/, "le coût fournisseur reste interne");
  assert.match(flat, /supplier_not_configured/);
});

test("la synchro du catalogue est bornée (parallélisme, plafond, budget de temps)", () => {
  const flat = code(catalog);
  assert.match(flat, /FAZERCARDS_CATALOG_CONCURRENCY/);
  assert.match(flat, /FAZERCARDS_CATALOG_MAX_CATEGORIES/);
  assert.match(flat, /FAZERCARDS_CATALOG_TIME_BUDGET_MS/);
  assert.match(flat, /async function mapWithConcurrency<T>/);
  // Le budget de temps est respecté avant chaque appel de détail…
  assert.match(flat, /if \(Date\.now\(\) > deadline\)/);
  // …et le détail est UNE SEULE passe ENTRELACÉE : les trois familles
  // avancent dans la même file, proportionnellement à leur taille.
  // (Synchro longue du 30/11/2026 : 120 s pour 1 237 catégories à
  // ~5,6–12 appels/s — les deux premières familles séquentielles ont
  // tout consommé, clés de jeux : 0/353 traitées.) Un appel lent ne
  // peut plus priver une famille de tout son travail.
  assert.match(flat, /interleaveOrder\(/);
  assert.match(flat, /processedByFamily/);
  assert.match(flat, /skippedByFamily/);
  // La rotation du reste n'avance que sur les catégories RÉELLEMENT
  // traitées (fenêtre reportée = retentée), et une fenêtre plancher reste
  // réservée à la longue traîne quand les prioritaires saturent le plafond.
  assert.match(flat, /nextRestOffset\(/);
  // Le plancher de fenêtre vit dans le module pur de sélection.
  assert.match(code(read("src/lib/fazercards-catalog-select.ts")), /REST_WINDOW_FLOOR = 40/);
});

test("les routes longues exploitent Vercel Pro (300 s) et le budget dédié", () => {
  // 30/11/2026 : le fournisseur liste ~1 100–1 300 catégories (291 top-ups,
  // 400 cartes, 351 clés reportées en UNE passe de 25 s). Le plan Pro autorise
  // 300 s par fonction : le cron quotidien et le refresh admin doivent en
  // profiter, sinon le catalogue reste à ~la moitié du catalogue fournisseur.
  const cron = code(read("src/app/api/cron/fazercards-catalog/route.ts"));
  assert.match(cron, /maxDuration = 300/, "le cron doit demander 300 s (Pro)");
  assert.match(cron, /fazercardsSyncTimeBudgetMs\(\)/,
    "le cron doit passer le budget LONG à la synchro");
  assert.match(cron, /force: true/);

  const route = code(read("src/app/api/fazercards/catalog/route.ts"));
  assert.match(route, /maxDuration = 300/, "le refresh admin doit demander 300 s (Pro)");
  assert.match(route, /categoriesListed/,
    "la réponse doit exposer les familles listées (diagnostic des familles reportées)");

  const lib = code(catalog);
  assert.match(lib, /FAZERCARDS_CATALOG_SYNC_TIME_BUDGET_MS/);
  // Le budget LONG est transmis jusqu'à syncFazercardsCatalog (parts par famille).
  assert.match(lib, /function refreshFazercardsCatalog\(\s*timeBudgetMs\?: number/);
  assert.match(lib, /timeBudgetMs,\s*\}\);/);
});

test("les listes du fournisseur sont lues page par page (curseur suivi)", () => {
  const client = code(read("src/lib/fazercards.ts"));
  // Les listes acceptent un curseur et le transmettent.
  assert.match(client, /function listQuery\(limit: number, cursor\?: string \| null\)/);
  assert.match(client, /params\.set\("cursor", token\)/);
  const flat = code(catalog);
  assert.match(flat, /fazercardsTopups\(limit, cursor\)/);
  assert.match(flat, /meta\?\.next_cursor/);
  assert.match(flat, /async function collectCategories<T>/);
  // Le plafond ne tronque plus la LISTE : il borne les DÉTAILS.
  assert.doesNotMatch(flat, /items\.slice\(0, limit\)/);
});

test("les marques demandées passent devant le reste (PlayStation, Steam, Xbox, Google Play…)", () => {
  // La sélection vit dans un module pur, testé comportementalement
  // (scripts/fazercards-catalog-select.test.mjs) ; ici on vérifie le câblage.
  const select = code(read("src/lib/fazercards-catalog-select.ts"));
  assert.match(select, /export const PRIORITY_BRANDS = \[/);
  for (const brand of ["playstation", "steam", "xbox", "roblox", "google play"]) {
    assert.ok(select.includes(`"${brand}"`), `marque prioritaire absente : ${brand}`);
  }
  assert.match(select, /export function brandPriority\(name: string\): number/);
  assert.match(select, /export function selectCategories<T>/);
  // Contrat : TOUTES les marques prioritaires sont sélectionnées (le plafond
  // ne borne que la fenêtre glissante sur le reste) — sinon les variantes
  // régionales classées en dernier, ex. « Google Play (US) », sont perdues.
  assert.match(select, /const selected: T\[\] = \[...priority\]/);
  assert.match(select, /priority\.sort\(\(a, b\) => brandPriority\(nameOf\(a\)\) - brandPriority\(nameOf\(b\)\)\)/);

  const flat = code(catalog);
  assert.match(flat, /from "@\/lib\/fazercards-catalog-select"/);
  assert.match(flat, /selectCategories\(page\.items, \(cat\) => cat\.name, cap, rotation\.giftcards\)/);
});

test("la rotation est persistée et le catalogue fusionné (aucune fiche perdue)", () => {
  const flat = code(catalog);
  assert.match(flat, /export interface FazercardsRotation/);
  assert.match(flat, /export function mergeFazercardsCatalog\(/);
  assert.match(flat, /const merged = mergeFazercardsCatalog\(stored\?\.result\.products \?\? \[\], fresh\.products/);
  assert.match(flat, /writeStoredFazercardsCatalog\(result, fetchedAt, result\.rotation\)/);

  const persisted = code(read("src/lib/fazercards-catalog-store.ts"));
  assert.match(persisted, /rotation: FazercardsRotation;/);
});

test("les slugs restent uniques (clés en plusieurs régions)", () => {
  const flat = code(catalog);
  assert.match(flat, /export function dedupeProductSlugs\(/);
  assert.match(flat, /dedupeProductSlugs\(products\)/);
});

test("une carte cadeau garde sa région réelle (pas « GLOBAL » par défaut)", () => {
  const flat = code(catalog);
  // La dérivation vit dans le module pur `fazercards-catalog-select.ts`
  // (tests comportementaux : fazercards-catalog-select.test.mjs) ; les deux
  // mappeurs (cartes cadeaux ET recharges) l'utilisent.
  assert.match(flat, /regionFromCategoryName,/);
  assert.match(flat, /const region = regionFromCategoryName\(cat\.name\) \?\? "GLOBAL"/);
  assert.match(flat, /regions: \[region\]/);
});

test("une recharge garde sa région réelle (« Blood Strike (Mena) » ≠ mondiale)", () => {
  // Panne vécue : `mapTopupCategory` forçait « GLOBAL » partout — les deux
  // variantes « Blood Strike » et « Blood Strike (Mena) » affichaient le
  // même badge « عالمية » et la caisse vendait une recharge MENA comme
  // mondiale. Le mappeur topup dérive la région du nom comme les cartes.
  const start = code(catalog).indexOf("function mapTopupCategory");
  assert.notEqual(start, -1, "mapTopupCategory introuvable");
  const end = code(catalog).indexOf("function mapGiftCardCategory");
  const body = code(catalog).slice(start, end);
  assert.match(body, /const region = regionFromCategoryName\(cat\.name\) \?\? "GLOBAL"/);
  assert.match(body, /region,/);
  assert.match(body, /countryCode: region/);
  assert.match(body, /regions: \[region\]/);
  assert.doesNotMatch(body, /region: "GLOBAL"/);
});

/* -------------------- Catalogue réel : défauts observés --------------- */

test("les titres utilisent les types du domaine (pas les clés fournisseur)", () => {
  const flat = code(catalog);
  // Chaque famille du domaine doit produire un titre dédié. Les cartes-cadeaux
  // et les clés de jeu sont titrées en dur ; les topups reçoivent leur type
  // calculé (`titleFor(kind, …)`, voir le test suivant), donc on vérifie la
  // présence de `game_topup` dans la table des libellés plutôt qu'un appel
  // littéral devenu faux.
  assert.match(flat, /game_topup: \{ ar: "شحن لعبة"/);
  assert.match(flat, /titleFor\("software_key"/);
  assert.match(flat, /game_topup:? \{ ar:/);
  assert.match(flat, /software_key:? \{ ar:/);
  // Les anciennes clés (`topup`, `game_key`) donnaient « Digital Product ».
  assert.doesNotMatch(flat, /(?<![_a-z])topup: \{ ar:/);
});

test("les topups sont classés À LA SOURCE avant d'être titrés (CapCut, 09/12)", () => {
  // Le flux fournisseur « topups » ne contient pas que des jeux : CapCut y
  // figure et doit devenir une licence/un abonnement, pas une « recharge de
  // jeu ». Le classement est calculé une fois, puis utilisé partout (titre,
  // descriptions, famille, compteurs) — aucune fiche n'est supprimée.
  const flat = code(catalog);
  assert.match(flat, /const kind = classifyTopUpCategory\(cat\.name\)/);
  assert.match(flat, /titleFor\(kind, cat\.name/);
  assert.doesNotMatch(
    flat,
    /kind: "game_topup",\s*platform: cat\.name/,
    "le type du topup est encore codé en dur",
  );
  // La description « recharge de jeu » est conditionnée au vrai type.
  assert.match(flat, /kind === "game_topup" \? `شحن رصيد لعبة/);
});

test("aucun nom de fournisseur dans les textes publics", () => {
  // Uniquement les descriptions RÉELLES (gabarits `...`), pas les types.
  const texts = catalog.match(/description(?:Ar|En): `[^`]*`/g) ?? [];
  assert.ok(texts.length > 0, "descriptions introuvables");
  for (const text of texts) {
    assert.doesNotMatch(text, /FazerCards/i, `fuite de marque fournisseur : ${text}`);
  }
});

test("la caisse refuse une facture sous le minimum crypto", () => {
  const flat = code(orders);
  assert.match(flat, /const minOrderUsd = fazercardsMinOrderUsd\(\);/);
  assert.match(flat, /"below_minimum"/);
  const dialogFlat = code(dialog);
  assert.match(dialogFlat, /MIN_CRYPTO_INVOICE_USD/);
  assert.match(dialogFlat, /belowMinimum/);
  // Le bouton reste bloqué pendant le contrôle d'identifiant, sous le minimum
  // (crypto, quantité minimale d'achat ≥ 1,50 USDT ou carte bancaire PayGate), tant que le devis LYD carte n'est pas
  // disponible, et au-delà du plafond carte téléphonique (20 USDT).
  assert.match(
    dialogFlat,
    /disabled=\{\s*busy \|\| !selected \|\| belowMinimum \|\| minExceedsMax \|\| quantity < orderMinQuantity \|\| belowCardMinimum \|\| aboveLimit \|\| manualPaymentOverLimit \|\| idGate === "pending" \|\| \(paymentMethod === "phone_card" && \(phoneQuotePending \|\| phoneCardOverLimit\)\)\s*\}/,
  );
});

test("le plafond d'achat est refusé AVANT l'encaissement", () => {
  const flat = code(orders);
  assert.match(flat, /const maxOrderUsd = await resolveFazercardsMaxOrderUsd\(\);/);
  assert.match(flat, /"above_limit"/);
  // La caisse doit refuser, pas laisser livrer en manuel après paiement.
  assert.ok(
    flat.indexOf('"above_limit"') < flat.indexOf("createInvoice("),
    "le plafond doit être vérifié avant la création de la facture",
  );
  const dialogFlat = code(dialog);
  assert.match(dialogFlat, /aboveLimit/);
  assert.match(dialogFlat, /!selected \|\| belowMinimum \|\| minExceedsMax \|\| quantity < orderMinQuantity \|\| belowCardMinimum \|\| aboveLimit/);
});

/* ------------- Catalogue persisté (rendu de page sans synchro) ---------- */

const cronRoute = read("src/app/api/cron/fazercards-catalog/route.ts");
const storeFile = read("src/lib/fazercards-catalog-store.ts");
const vercelJson = read("vercel.json");

test("le catalogue est persisté en base (copie partagée)", () => {
  const flat = code(storeFile);
  assert.match(flat, /FAZERCARDS_CATALOG_SETTING_KEY = "fazercards:catalog"/);
  assert.match(flat, /export async function readStoredFazercardsCatalog\(/);
  assert.match(flat, /export async function writeStoredFazercardsCatalog\(/);
  assert.match(flat, /onConflictDoUpdate/);
  // Une synchro vide ne doit jamais écraser la copie valide.
  assert.match(flat, /if \(result\.products\.length === 0\) return false;/);
});

test("une instance neuve lit la base avant de synchroniser", () => {
  const flat = code(catalog);
  assert.match(flat, /const stored = await readStoredFazercardsCatalog\(\);/);
  assert.match(
    flat,
    /\(\) => writeStoredFazercardsCatalog\(result, fetchedAt, result\.rotation\)/,
  );
});

test("le rendu des pages ne synchronise jamais (sinon timeout -> 500)", () => {
  assert.match(
    code(store),
    /getFazercardsDigitalCatalog\(\{ noSync: true \}\)/,
    "la vitrine doit lire la copie persistée",
  );
  const flat = code(catalog);
  // noSync sert la copie périmée immédiatement, en planifiant le
  // rafraîchissement APRÈS la réponse (jamais pendant).
  assert.match(flat, /if \(options\.noSync\) \{ scheduleBackgroundRefresh\(ttlMs\); return snapshot\(cache, \{ cached: true, stale: true \}\); \}/);
  // …et échoue proprement s'il n'y a aucune copie (repli catalogue historique).
  assert.match(flat, /Catalogue FazerCards indisponible \(aucune copie en cache\)/);
});

test("le cron catalogue reste quotidien, même sur le plan Pro", () => {
  // Pro est exploité pour la DURÉE (maxDuration 300 + budget LONG), pas pour
  // la fréquence : multiplier les synchros complètes empilerait des synchros
  // concurrentes ; le rafraîchissement utile passe par `after()` au rendu.
  assert.match(code(cronRoute), /export const maxDuration = 300;/);
  assert.match(code(cronRoute), /getFazercardsCatalog\(\{[\s\S]*?force: true[\s\S]*?timeBudgetMs/);
  assert.match(code(cronRoute), /CRON_SECRET/);
  assert.match(vercelJson, /"path": "\/api\/cron\/fazercards-catalog"/);
  // Pro autorise la minute, mais une synchro complète coûte un appel HTTP par
  // catégorie (~123) et plusieurs dizaines de secondes : la multiplier
  // empilerait des synchros concurrentes. Le rafraîchissement utile passe par
  // `after()` dans le rendu, pas par un cron plus fréquent.
  assert.match(vercelJson, /"0 4 \* \* \*"/);
  assert.doesNotMatch(vercelJson, /"\*\/10 /);
  assert.doesNotMatch(vercelJson, /fazercards-catalog",\s*"schedule": "\*/);
});

test("le catalogue se rafraîchit après la réponse (after), jamais dedans", () => {
  const flat = code(catalog);
  assert.match(flat, /import \{ after \} from "next\/server"/);
  assert.match(flat, /function scheduleBackgroundRefresh\(ttlMs: number\): void/);
  assert.match(flat, /after\(async \(\) => \{/);
  // Le rendu planifie le rafraîchissement ET sert la copie immédiatement.
  assert.match(flat, /scheduleBackgroundRefresh\(ttlMs\); return snapshot\(cache, \{ cached: true, stale: true \}\);/);
});

test("une synchro persistée invalide le cache partagé et les pages du catalogue", () => {
  const flat = code(catalog);
  assert.match(flat, /import \{ revalidatePath \} from "next\/cache"/);
  assert.match(flat, /import \{ invalidateCatalogCaches \} from "@\/lib\/cache-invalidate"/);
  assert.match(flat, /import \{ persistFazercardsCatalogAndInvalidate \} from "@\/lib\/fazercards-catalog-invalidation"/);
  assert.match(flat, /function revalidateCatalogPages\(\): void/);
  assert.match(flat, /revalidatePath\("\/codes", "layout"\)/);
  // Le helper choisit l'invalidation complète seulement si l'écriture renvoie true.
  assert.match(
    flat,
    /await persistFazercardsCatalogAndInvalidate\(\s*result,\s*\(\) => writeStoredFazercardsCatalog\(result, fetchedAt, result\.rotation\),\s*invalidateCatalogCaches,\s*revalidateCatalogPages,\s*\);/,
  );
});

test("le catalogue applique le barème dégressif, plus une marge unique", () => {
  const flat = code(catalog);
  assert.match(flat, /import \{ marginTierFor, retailPriceForCost \} from "@\/lib\/fazercards-pricing"/);
  // Les trois familles (top-up, carte cadeau, clé) passent par le barème.
  assert.equal(
    (flat.match(/priceUsd: retailPriceForCost\(cost\)\.priceUsd,/g) ?? []).length,
    3,
  );
  assert.doesNotMatch(flat, /DEFAULT_MARGIN/);
});

test("un paiement sur une chaîne coûteuse est signalé sans être refusé", () => {
  const flat = code(read("src/app/api/payments/ipn/route.ts"));
  assert.match(flat, /import \{ isHighCostNetwork \} from "@\/lib\/payment-networks"/);
  assert.match(flat, /if \(isHighCostNetwork\(payCurrency\)\) \{/);
  // Le client a payé : on ne refuse jamais, on avertit l'exploitant.
  const block = flat.slice(
    flat.indexOf("if (isHighCostNetwork(payCurrency))"),
    flat.indexOf("const claimed"),
  );
  assert.match(block, /console\.warn/);
  assert.doesNotMatch(block, /NextResponse\.json/);
});

test("le tunnel d'achat oriente vers les réseaux à frais minimes", () => {
  const flat = code(read("src/components/digital-buy-dialog.tsx"));
  assert.match(flat, /recommendedNetworksLabel\(\)/);
  assert.match(flat, /import \{ recommendedNetworksLabel \} from "@\/lib\/payment-networks"/);
});

test("la livraison lit l'extracteur partagé et distingue une recharge", () => {
  const flat = code(read("src/lib/fazercards-orders.ts"));
  assert.match(
    flat,
    /import \{\s*classifyFazercardsDelivery,\s*describeFazercardsPayload,\s*extractFazercardsCodesFromOrder,\s*redactFazercardsPayload,\s*\} from "@\/lib\/fazercards-extract"/,
  );
  // L'extraction travaille sur la COMMANDE entière : la carte cadeau ne met
  // pas ses codes dans `payload` (incident ord-2540591).
  assert.match(flat, /extractFazercardsCodesFromOrder\(raw\)/);
  // Plus d'ancien extracteur local (il ignorait `payload.keys`).
  assert.doesNotMatch(flat, /function extractFazercardsCodes/);
  assert.match(flat, /if \(verdict === "topup_completed"\) \{/);
  assert.match(flat, /sendDigitalTopupDeliveredEmail\(/);
});

test("une commande completed sans code ne boucle pas : elle passe en manuel", () => {
  const flat = code(read("src/lib/fazercards-orders.ts"));
  // Sortie de secours après N tentatives au lieu d'un « en cours » éternel.
  assert.match(flat, /const FAZERCARDS_NO_CODE_ESCALATE_ATTEMPTS/);
  assert.match(flat, /supplierStatus === "completed"/);
  assert.match(flat, /attemptNumber >= FAZERCARDS_NO_CODE_ESCALATE_ATTEMPTS/);
  // Le motif porte la structure (noms de champs), jamais les valeurs.
  assert.match(flat, /describeFazercardsPayload\(orderDetail\.raw \?\? \{\}\)/);
});

test("le statut fournisseur est relu plusieurs fois avant d'abandonner", () => {
  const flat = code(read("src/lib/fazercards-orders.ts"));
  assert.match(flat, /const FAZERCARDS_CODE_POLL_ATTEMPTS = 4;/);
  assert.match(flat, /await sleep\(FAZERCARDS_CODE_POLL_DELAY_MS\)/);
});

test("le client reçoit un e-mail « code en cours » pendant l'attente", () => {
  const flat = code(read("src/lib/fazercards-orders.ts"));
  assert.match(flat, /sendDigitalCodePendingEmail\(/);
  const emails = code(read("src/lib/digital-emails.ts"));
  assert.match(emails, /export async function sendDigitalCodePendingEmail\(/);
});

test("un échec d'extraction journalise une réponse masquée", () => {
  const flat = code(read("src/lib/fazercards-orders.ts"));
  assert.match(flat, /redactFazercardsPayload\(orderDetail\.raw \?\? \{\}\)/);
  // La clé ne doit jamais être écrite en clair dans les logs.
  assert.doesNotMatch(flat, /console\.warn\([^)]*orderDetail\.order\.payload\)/);
});

test("l'admin peut clôturer une recharge sans inventer de code", () => {
  const orders = code(read("src/lib/digital-orders.ts"));
  assert.match(orders, /options: \{ withoutCodes\?: boolean \} = \{\}/);
  assert.match(orders, /if \(order\.kind !== "game_topup"\) \{/);
  const actions = code(read("src/app/admin/actions.ts"));
  assert.match(actions, /export async function closeDigitalOrderWithoutCodeAction/);
  const table = code(read("src/app/admin/(panel)/digital/orders/digital-orders-table.tsx"));
  assert.match(table, /closeDigitalOrderWithoutCodeAction/);
});

test("l'admin affiche le catalogue FazerCards, pas seulement les fiches de la base", () => {
  const adminPage = code(read("src/app/admin/(panel)/digital/page.tsx"));
  // Le panneau lit la MÊME source que la boutique publique…
  assert.match(adminPage, /getFazercardsDigitalCatalog\(\{ noSync: true \}\)/);
  assert.match(adminPage, /<FazercardsCatalogPanel/);
  // L'ancien éditeur et la synchronisation ne font plus partie du parcours actif.
  assert.doesNotMatch(adminPage, /DigitalEditor|ReloadlySync|reloadlyMode/);
  // L'ancienne consigne « passer Reloadly en LIVE » n'a plus de sens.
  assert.doesNotMatch(adminPage, /RELOADLY_SANDBOX=false/);

  const panel = code(read("src/app/admin/(panel)/digital/fazercards-catalog-panel.tsx"));
  assert.match(panel, /import \{ MARGIN_TIERS, MIN_RETAIL_USD \} from "@\/lib\/fazercards-pricing"/);
  assert.match(panel, /Catalogue réellement vendu/);
});

test("le statut du catalogue est hydraté depuis la copie partagée", () => {
  const flat = code(read("src/lib/fazercards-catalog.ts"));
  assert.match(flat, /export async function fazercardsCatalogStatusLive\(/);
  assert.match(flat, /const stored = await readStoredFazercardsCatalog\(\);/);
  // Il lit la base, il ne resynchronise JAMAIS avec le fournisseur.
  const live = flat.slice(flat.indexOf("export async function fazercardsCatalogStatusLive"));
  assert.doesNotMatch(live.slice(0, 900), /refreshFazercardsCatalog\(|syncFazercardsCatalog\(/);
});
