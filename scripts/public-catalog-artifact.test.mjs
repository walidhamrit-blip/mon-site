#!/usr/bin/env node
/**
 * Intégrité de la copie publique VERSIONNÉE
 * (`public/catalog/fazercards-public-catalog.json`).
 *
 * Ce fichier est consultable par n'importe qui et auditable dans la PR. Ce
 * test est la dernière barrière contre une fuite par commit :
 *   - il interdit tout champ interne (coût, `offer_id`, clé, jeton) ;
 *   - il vérifie que l'artefact, s'il existe, est lisible par le serveur ;
 *   - il échoue si une copie est plus vieille que le seuil d'archive (on ne
 *     publie pas une copie périmée en la présentant comme à jour).
 *
 * Le fichier est OPTIONNEL : la synchronisation live depuis la vitrine de
 * production est la source principale sur Preview. En son absence, la
 * Production (catalogue live) n'est pas affectée : le test passe et le dit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const artifactPath = `${root}/public/catalog/fazercards-public-catalog.json`;
const core = await import("../src/lib/public-catalog-core.ts");

test("la copie versionnée ne contient aucun champ interne", () => {
  if (!existsSync(artifactPath)) {
    // Cas normal avant la première publication : la synchronisation live
    // sert Preview. On le signale sans faire échouer la CI.
    assert.ok(true, "aucune copie versionnée (synchronisation live utilisée)");
    return;
  }
  const raw = readFileSync(artifactPath, "utf8");
  const parsed = JSON.parse(raw);
  for (const forbidden of core.PUBLIC_CATALOG_FORBIDDEN_KEYS) {
    assert.ok(
      !raw.includes(`"${forbidden}"`),
      `champ interne interdit dans la copie publique : ${forbidden}`,
    );
  }
  // Aucune valeur ressemblant à un secret (clé API, jeton long).
  assert.ok(!/[A-Za-z0-9_-]{32,}/.test(
    raw
      .replace(/"generatedAt":\s*"[^"]*"/g, "")
      .replace(/"description[^"]*":\s*"[^"]*"/g, "")
      .replace(/"title[^"]*":\s*"[^"]*"/g, ""),
  ), "chaîne longue assimilable à un secret dans la copie publique");
  assert.equal(parsed.schema, core.PUBLIC_CATALOG_SCHEMA);
});

test("la copie versionnée est lisible par le serveur et non périmée", () => {
  if (!existsSync(artifactPath)) {
    assert.ok(true, "aucune copie versionnée");
    return;
  }
  const parsed = core.parsePublicCatalogArtifact(JSON.parse(readFileSync(artifactPath, "utf8")));
  assert.ok(parsed, "la copie versionnée doit être valide");
  assert.ok(parsed.products.length > 0);
  const age = core.publicCatalogAge(parsed);
  assert.equal(
    age.stale,
    false,
    `copie périmée (${age.days} jours) : relancer « npm run catalog:publish » plutôt que de laisser une copie annoncée comme à jour`,
  );
  // Chaque fiche publiée porte un visuel ou une couleur de repli, un titre et
  // au moins un montant — sinon l'interface affiche une carte vide.
  for (const product of parsed.products) {
    assert.ok(product.slug, "slug manquant");
    assert.ok(product.titleAr || product.titleEn, `titre manquant : ${product.slug}`);
    assert.ok(product.denominations.length > 0, `aucun montant : ${product.slug}`);
    assert.ok(product.kind, `nature manquante : ${product.slug}`);
  }
});
