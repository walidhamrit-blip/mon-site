import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, "utf8");
const code = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/* ───────────────── A. Fuites PayGate (point 19) ───────────────── */
/*
 * Contre-audit : les messages bruts du fournisseur PayGate.to
 * (`payload.message`, `rawText`, statut HTTP) ne doivent JAMAIS atteindre
 * les réponses HTTP publiques. On vérifie statiquement que les erreurs
 * `PayGateError` consommées par le client portent un message générique.
 */

test("PayGate : l'erreur `paygate_wallet_failed` n'expose ni payload.message ni rawText (client ni logs)", () => {
  const source = code(read("/src/lib/paygate.ts"));
  const idx = source.indexOf('"paygate_wallet_failed"');
  const block = source.slice(Math.max(0, idx - 600), idx + 300);
  // Journalisation structurée expurgée côté serveur (logPaymentError).
  assert.match(block, /logPaymentError/, "le log structuré doit être appelé côté serveur");
  // Le corps brut (payload.message / rawText) n'est JAMAIS journalisé.
  assert.doesNotMatch(block, /logPaymentError\([^)]*payload\?\.message/, "le corps brut payload.message ne doit pas être journalisé");
  assert.doesNotMatch(block, /logPaymentError\([^)]*rawText/, "le corps brut rawText ne doit pas être journalisé");
  assert.doesNotMatch(
    block,
    /throw new PayGateError\(\s*"paygate_wallet_failed"[\s\S]{0,80}(payload\?\.message|rawText\.slice)/,
    "le message client doit être générique",
  );
  assert.match(block, /Le service de paiement n'a pas pu créer la session/);
});

test("PayGate : l'erreur `paygate_redirect` n'expose pas le statut HTTP brut au client (log structuré)", () => {
  const source = code(read("/src/lib/paygate.ts"));
  const idx = source.indexOf('"paygate_redirect"');
  const block = source.slice(Math.max(0, idx - 400), idx + 300);
  // Journalisation structurée côté serveur (logPaymentError + statut).
  assert.match(block, /logPaymentError/, "le log structuré doit être appelé côté serveur");
  assert.doesNotMatch(block, /throw new PayGateError\([^)]*HTTP \$\{res\.status\}/, "le statut brut ne doit pas figurer dans le message client");
  assert.match(block, /réponse inattendue/);
});

test("PayGate : l'erreur `paygate_unreachable` n'expose pas le détail réseau brut (log structuré)", () => {
  const source = code(read("/src/lib/paygate.ts"));
  const idx = source.indexOf('"paygate_unreachable"');
  const block = source.slice(Math.max(0, idx - 400), idx + 300);
  // Journalisation structurée côté serveur ; le message réseau brut n'est JAMAIS journalisé.
  assert.match(block, /logPaymentError/, "le log structuré doit être appelé côté serveur");
  assert.doesNotMatch(block, /logPaymentError\([^)]*error\.message/, "le message réseau brut ne doit pas être journalisé");
  assert.doesNotMatch(block, /throw new PayGateError\([^)]*error\.message/, "le message d'erreur réseau ne doit pas être exposé au client");
});

test("PayGate : aucune réponse client ne restitue error.message brut de PayGateError", () => {
  // Les routes publiques qui consomment createPayGateCardSession ne doivent
  // pas renvoyer `error.message` (détail fournisseur) au client.
  const source = code(read("/src/app/api/payments/create/route.ts"));
  // Aucun `message: error.message` dans un bloc isPayGateError.
  assert.doesNotMatch(
    source,
    /isPayGateError[\s\S]{0,200}message:\s*error\.message/,
    "payments/create expose error.message brut pour une erreur PayGate",
  );
});

/* ───────────────── B. Jetons de suivi (point 12) ───────────────── */
/*
 * Contre-audit : le `trackingToken` (256 bits, donne accès aux codes
 * livrés) ne doit pas être persisté en clair dans `localStorage`.
 * Il est protégé par `sessionStorage` + TTL (nettoyé à la fermeture du
 * tab), le jeton restant accessible via l'URL de retour (`?t=…`).
 */

test("trackingToken : le jeton n'est jamais stocké en localStorage", () => {
  for (const path of [
    "/src/components/digital-buy-dialog.tsx",
    "/src/app/(site)/codes/commande/digital-order-status.tsx",
  ]) {
    const source = read(path);
    assert.doesNotMatch(
      source,
      /window\.localStorage\.(set|get)Item\([^)]*(DIGITAL_LAST_ORDER_KEY|LAST_ORDER_KEY)/,
      `${path} persiste le jeton de suivi en localStorage`,
    );
  }
});

test("trackingToken : le jeton est stocké en sessionStorage (nettoyé à la fermeture du tab)", () => {
  const buyDialog = read("/src/components/digital-buy-dialog.tsx");
  assert.match(buyDialog, /window\.sessionStorage\.setItem\(\s*DIGITAL_LAST_ORDER_KEY/);
  assert.match(buyDialog, /sessionStorage/);
});

test("trackingToken : la reprise locale applique un TTL (pas de reprise indéfinie)", () => {
  const status = read("/src/app/(site)/codes/commande/digital-order-status.tsx");
  assert.match(status, /RESUME_TTL_MS/);
  assert.match(status, /window\.sessionStorage\.getItem\(LAST_ORDER_KEY/);
  assert.match(status, /Date\.now\(\) - parsed\.at > RESUME_TTL_MS/);
});

/* ───────────────── C. Mot de passe admin (point 18) ───────────────── */
/*
 * Contre-audit : le mot de passe admin est fourni par variable d'environnement
 * côté serveur et comparé à temps constant. Il n'y a AUCUN stockage de mot
 * de passe en clair dans le code ou en base → le hachage lent (Argon2/bcrypt)
 * ne s'applique pas (architecture « env var serveur »). On vérifie que :
 *  - la comparaison est constante (pas de `===`),
 *  - le mot de passe n'est jamais exposé côté client (pas de NEXT_PUBLIC),
 *  - le code ne contient aucun hachage SHA-1/MD5 de mot de passe.
 */

test("mot de passe admin : comparaison constante, jamais de hachage SHA-1/MD5", () => {
  const source = code(read("/src/lib/session-token.ts"));
  const fn = source.slice(source.indexOf("export function checkPassword"));
  assert.match(fn, /timingSafeEqual/, "la comparaison doit être constante");
  assert.doesNotMatch(fn, /===/, "aucune comparaison non constante de mot de passe");
  assert.doesNotMatch(source, /createHash\("(md5|sha1)"\)/i, "aucun hachage non-sécurisé de mot de passe");
});

test("mot de passe admin : aucune variable NEXT_PUBLIC_ADMIN* exposée côté client", () => {
  const files = [
    "/src/lib/session-token.ts",
    "/src/lib/auth.ts",
    "/src/app/admin/actions.ts",
  ];
  for (const path of files) {
    const source = read(path);
    assert.doesNotMatch(source, /NEXT_PUBLIC_ADMIN|NEXT_PUBLIC_PASSWORD/, `${path} expose le mot de passe admin côté client`);
  }
});
