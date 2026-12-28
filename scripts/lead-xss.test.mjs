#!/usr/bin/env node
/**
 * Sondes XSS stockées dans le formulaire de demande (`/api/lead`).
 *
 * Le 20/12/2026, l'administration a reçu une salve de sondes (marqueur
 * `ZQ272009`, une variable `window.__zqN` par champ/contexte) : `<img
 * onerror>`, `"><svg onload>`, `</td><script>`, `</script><script>`,
 * `{{7*7}}`… Elles s'affichaient en texte brut — l'encodage à la sortie
 * (React, `escapeHtml`, `escapeTelegramHtml`, `csvCell`) a tenu — mais
 * elles étaient *stockées*, car les champs à choix acceptaient n'importe
 * quelle chaîne (un POST direct contourne les `<select>` du formulaire).
 *
 * Ce test verrouille le durcissement de `leadInputSchema`
 * (`src/lib/validation.ts`) : listes fermées pour secteur/besoin/budget/
 * délai (sentinelles du formulaire d'audit comprises), rejet des chevrons
 * et caractères de contrôle sur les champs libres, téléphone limité aux
 * chiffres, `locale` limité à `ar`/`en`. Il vérifie aussi que des demandes
 * légitimes (CTA + formulaire d'audit, arabe, « budget < 300 $ ») passent.
 *
 * Exécution : npm run test:security
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const srcRoot = join(root, "src");
const outDir = mkdtempSync(join(tmpdir(), "lead-xss-"));

const aliasPlugin = {
  name: "alias-at-src",
  setup(builder) {
    builder.onResolve({ filter: /^@\// }, (args) => {
      const base = join(srcRoot, args.path.slice(2));
      const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")];
      const found = candidates.find(
        (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
      );
      return { path: found ?? base };
    });
  },
};

const outfile = join(outDir, "validation.mjs");
await build({
  entryPoints: [join(srcRoot, "lib/validation.ts")],
  outfile,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  plugins: [aliasPlugin],
  logLevel: "silent",
});
const { leadInputSchema, LEAD_SECTORS, LEAD_NEEDS, LEAD_BUDGETS, LEAD_DEADLINES } =
  await import(pathToFileURL(outfile).href);

test.after(() => {
  rmSync(outDir, { recursive: true, force: true });
});

/** Demande légitime telle qu'envoyée par le formulaire CTA (arabe). */
const base = {
  business: "Saraya Restaurant",
  sector: "restaurant",
  need: "static-site",
  budget: "35-50",
  deadline: "flexible",
  name: "أحمد بن علي",
  phone: "+218 91 234 567",
  email: "ahmed@example.com",
  message: "أريد موقعاً لمتجري\nMon budget est inférieur à 300 $, merci.",
  utm: "?utm_source=google&utm_medium=cpc",
  locale: "ar",
};

/** Demande telle qu'envoyée par `AuditRequestForm` (sentinelles « audit »). */
const auditBase = {
  ...base,
  business: "Audit de site",
  sector: "audit",
  need: "audit",
  budget: "à définir",
  deadline: "24-48h",
  message: "Site à auditer : https://exemple.com\n\nLe site met 9 s à charger.",
  utm: "source=audit-form",
  locale: "en",
};

test("une demande légitime du formulaire CTA est acceptée", () => {
  const res = leadInputSchema.safeParse(base);
  assert.equal(res.success, true, JSON.stringify(res.error?.issues));
});

test("une demande du formulaire d'audit est acceptée (sentinelles)", () => {
  const res = leadInputSchema.safeParse(auditBase);
  assert.equal(res.success, true, JSON.stringify(res.error?.issues));
});

test("chaque valeur des listes fermées reste acceptée", () => {
  for (const sector of LEAD_SECTORS) {
    assert.equal(
      leadInputSchema.safeParse({ ...base, sector }).success,
      true,
      `sector=${sector}`,
    );
  }
  for (const need of LEAD_NEEDS) {
    assert.equal(
      leadInputSchema.safeParse({ ...base, need }).success,
      true,
      `need=${need}`,
    );
  }
  for (const budget of LEAD_BUDGETS) {
    assert.equal(
      leadInputSchema.safeParse({ ...base, budget }).success,
      true,
      `budget=${budget}`,
    );
  }
  for (const deadline of LEAD_DEADLINES) {
    assert.equal(
      leadInputSchema.safeParse({ ...base, deadline }).success,
      true,
      `deadline=${deadline}`,
    );
  }
});

test("les formulations légitimes avec < ou des guillemets passent", () => {
  assert.equal(
    leadInputSchema.safeParse({ ...base, message: "Mon budget est < 300 $, plutôt a < b que l'inverse." })
      .success,
    true,
  );
  assert.equal(
    leadInputSchema.safeParse({ ...base, business: `Restaurant "Le Palmier" chez l'Ali` }).success,
    true,
  );
  assert.equal(
    leadInputSchema.safeParse({ ...base, message: "Voir https://exemple.com/page?a=1&b=2" }).success,
    true,
  );
});

/* ------------------------------------------------------------------ */
/* Sondes `ZQ272009` reçues le 20/12/2026, champ par champ              */
/* ------------------------------------------------------------------ */

const payloads = [
  ["name", "ZQ272009<img src=x onerror=window.__zq1=1>"],
  ["business", 'ZQ272009"><svg onload=window.__zq2=2>'],
  ["sector", "ZQ272009</td><script>window.__zq3=3</script>"],
  ["need", "ZQ272009<img src=x onerror=window.__zq4=4>"],
  ["budget", 'ZQ272009"><svg onload=window.__zq5=5>'],
  ["deadline", "ZQ272009</script><script>window.__zq6=6</script>"],
  ["phone", "ZQ272009<img src=x onerror=window.__zq7=7>"],
  [
    "message",
    'ZQ272009 <img src=x onerror=window.__zq8=8> "><svg onload=window.__zq9=9> </td><script>window.__zq10=10</script> </script><script>window.__zq11=11</script> {{7*7}} ${7*7}',
  ],
  ["utm", 'ZQ272009"><img src=x onerror=window.__zq12=12>'],
];

for (const [field, payload] of payloads) {
  test(`la sonde du champ ${field} est rejetée`, () => {
    const res = leadInputSchema.safeParse({ ...base, [field]: payload });
    assert.equal(res.success, false, `${field} accepté : ${payload}`);
    assert.ok(
      res.error.issues.some((issue) => issue.path?.[0] === field),
      `aucune erreur sur ${field} : ${JSON.stringify(res.error.issues)}`,
    );
  });
}

test("la salve complète (tous les champs injectés) est rejetée", () => {
  const attacked = { ...base };
  for (const [field, payload] of payloads) attacked[field] = payload;
  assert.equal(leadInputSchema.safeParse(attacked).success, false);
});

/* ------------------------------------------------------------------ */
/* Autres formes d'injection sur les champs libres                      */
/* ------------------------------------------------------------------ */

test("les schémas dangereux et balises du message sont rejetés", () => {
  for (const message of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "<iframe src=x onload=alert(1)>",
    "<svg onload=alert(1)>",
    "cliquez <a href=\"javascript:alert(1)\">ici</a>",
    "data:text/html,<script>alert(1)</script>",
  ]) {
    assert.equal(
      leadInputSchema.safeParse({ ...base, message }).success,
      false,
      message,
    );
  }
});

test("les retours à la ligne dans les champs sur une ligne sont rejetés", () => {
  // Le nom part dans l'objet de l'e-mail de notification : un CRLF
  // permettrait une injection d'en-têtes (Bcc:).
  assert.equal(
    leadInputSchema.safeParse({ ...base, name: "Ahmad\r\nBcc: victime@exemple.com" }).success,
    false,
  );
  assert.equal(
    leadInputSchema.safeParse({ ...base, business: "Shop\n<script>alert(1)</script>" }).success,
    false,
  );
});

test("le téléphone n'accepte que chiffres et séparateurs", () => {
  for (const phone of ["call-me-maybe", "+218 abc 123", "onerror=alert(1)"]) {
    assert.equal(
      leadInputSchema.safeParse({ ...base, phone }).success,
      false,
      phone,
    );
  }
  // Assez long en caractères, mais moins de 6 chiffres.
  assert.equal(leadInputSchema.safeParse({ ...base, phone: "+218 9" }).success, false);
  assert.equal(
    leadInputSchema.safeParse({ ...base, phone: "(+218) 91-234-567" }).success,
    true,
  );
});

test("locale est limité à ar|en et utm sans chevrons ni guillemets", () => {
  assert.equal(leadInputSchema.safeParse({ ...base, locale: "fr" }).success, false);
  assert.equal(
    leadInputSchema.safeParse({ ...base, locale: 'en"><script>alert(1)</script>' }).success,
    false,
  );
  assert.equal(
    leadInputSchema.safeParse({ ...base, utm: "?x=<script>alert(1)</script>" }).success,
    false,
  );
  assert.equal(
    leadInputSchema.safeParse({ ...base, utm: '?utm_source=l\'agence&utm_medium="cpc"' }).success,
    false,
  );
});

test("les champs à choix sont sensibles à la casse (le formulaire envoie les clés minuscules)", () => {
  assert.equal(leadInputSchema.safeParse({ ...base, sector: "Restaurant" }).success, false);
  assert.equal(leadInputSchema.safeParse({ ...base, sector: "restaurant " }).success, false);
});
