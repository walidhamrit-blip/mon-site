#!/usr/bin/env node
/**
 * Échappement CSV — logique PURE.
 *
 * L'export des leads (`src/app/admin/(panel)/leads/export/route.ts`) assemble
 * un CSV à partir de données saisies par n'importe quel visiteur (nom, e-mail,
 * message…). Deux protections sont couvertes ici :
 *   - l'échappement RFC 4180 (guillemets doublés, champ entouré) ;
 *   - la neutralisation de l'injection de formules : une valeur commençant
 *     par `=`, `+`, `-`, `@`, tab ou CR est évaluée comme une formule par
 *     Excel / LibreOffice à l'ouverture du fichier.
 *
 * Exécution : npm run test:admin
 */
import test from "node:test";
import assert from "node:assert/strict";

const { csvCell } = await import("../src/lib/csv-cell.ts");

/* ===================== échappement RFC 4180 ===================== */

test("double les guillemets et entoure le champ", () => {
  assert.equal(csvCell('il "a" dit'), '"il ""a"" dit"');
});

test("entoure les retours à la ligne et le séparateur", () => {
  assert.equal(csvCell("ligne1\nligne2"), '"ligne1\nligne2"');
  assert.equal(csvCell("a;b"), '"a;b"');
});

test("les valeurs vides et non textuelles restent des champs", () => {
  assert.equal(csvCell(""), '""');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell(undefined), '""');
  assert.equal(csvCell(42), '"42"');
  assert.equal(csvCell(0), '"0"');
});

/* ===================== injection de formules ===================== */

test("neutralise une formule commençant par =", () => {
  assert.equal(csvCell("=1+1"), "\"'=1+1\"");
  assert.equal(
    csvCell('=HYPERLINK("http://exemple.test","cliquez")'),
    `"'=HYPERLINK(""http://exemple.test"",""cliquez"")"`,
  );
});

test("neutralise +, -, @, tab et CR en début de valeur", () => {
  assert.equal(csvCell("+1"), "\"'+1\"");
  assert.equal(csvCell("-2"), "\"'-2\"");
  assert.equal(csvCell("@SUM(A1)"), "\"'@SUM(A1)\"");
  assert.equal(csvCell("\t=1"), "\"'\t=1\"");
  assert.equal(csvCell("\r=1"), "\"'\r=1\"");
});

test("une apostrophe préfixe n'est jamais évaluée comme formule", () => {
  // La valeur neutralisée commence par `'` : aucun tableur ne l'évalue.
  assert.equal(csvCell("=1+1").startsWith("\"'="), true);
});

test("laisse passer le texte ordinaire", () => {
  assert.equal(csvCell("Nokhba"), '"Nokhba"');
  assert.equal(csvCell("contact@exemple.test"), '"contact@exemple.test"');
  assert.equal(csvCell("2 + 2 = 4"), '"2 + 2 = 4"');
});

test("un guillemet en tête n'est pas un caractère de formule", () => {
  // Le champ reste échappé normalement ; Excel le lit comme du texte.
  assert.equal(csvCell('"=1'), "\"\"\"=1\"");
});
