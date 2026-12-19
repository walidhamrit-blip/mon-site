import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "generate-production-env.mjs",
);

// Le générateur écrit `.env.production` à la racine déduite de son propre
// emplacement (`scripts/` → parent). On lance donc une copie dans un
// dossier temporaire de même structure, pour ne jamais toucher au vrai
// fichier de configuration du poste.
function launch(extraArgs = []) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "envprod-test-"));
  const scriptsDir = path.join(dir, "scripts");
  mkdirSync(scriptsDir);
  const scriptCopy = path.join(scriptsDir, "generate-production-env.mjs");
  copyFileSync(SCRIPT, scriptCopy);
  const result = spawnSync(process.execPath, [scriptCopy, ...extraArgs], {
    cwd: dir,
    encoding: "utf8",
  });
  return { dir, scriptCopy, result, envPath: path.join(dir, ".env.production") };
}

test("génère un .env.production avec 3 secrets hex distincts et des placeholders", () => {
  const { dir, result, envPath } = launch();
  try {
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(envPath), "le fichier doit exister");
    const txt = readFileSync(envPath, "utf8");
    const secrets = {};
    for (const name of ["SESSION_SECRET", "CRON_SECRET", "DIGITAL_CODES_SECRET"]) {
      const m = txt.match(new RegExp(`^${name}=([0-9a-f]{64})$`, "m"));
      assert.ok(m, `${name} doit être un hex de 64 caractères`);
      secrets[name] = m[1];
      assert.ok(
        !result.stdout.includes(m[1]) && !result.stderr.includes(m[1]),
        `${name} ne doit jamais fuiter dans la sortie console`,
      );
    }
    assert.equal(new Set(Object.values(secrets)).size, 3, "secrets distincts");
    assert.match(txt, /^DATABASE_URL=À_REMPLACER/m);
    assert.match(txt, /^SITE_URL=https:\/\/nokhba\.net\.ly$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuse d'écraser un .env.production existant sans --force", () => {
  const { dir, scriptCopy, result, envPath } = launch();
  try {
    assert.equal(result.status, 0, result.stderr);
    const before = readFileSync(envPath, "utf8");
    const second = spawnSync(process.execPath, [scriptCopy], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.notEqual(second.status, 0, "la 2e génération doit échouer");
    assert.equal(readFileSync(envPath, "utf8"), before, "fichier inchangé");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
