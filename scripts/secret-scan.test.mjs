import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCANNER = fileURLToPath(new URL("./secret-scan.mjs", import.meta.url));
const RSA_HEADER = "-----BEGIN RSA PRIVATE KEY-----";
const ENCRYPTED_HEADER = "-----BEGIN ENCRYPTED PRIVATE KEY-----";
const RSA_FOOTER = "-----END RSA PRIVATE KEY-----";

/** Exécute le scanner dans un dépôt temporaire et renvoie code + sorties. */
function runScanner(cwd) {
  const result = spawnSync(process.execPath, [SCANNER], {
    cwd,
    encoding: "utf8",
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")} a échoué`);
}

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), "nokhba-secret-scan-"));
  git(dir, "init", "-q");
  return dir;
}

function commitAll(dir) {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "fixtures de test du scanner");
}

test("une clé privée PEM multiligne est détectée sans afficher son contenu", () => {
  const dir = makeRepo();
  try {
    // Matériel factice généré pour le test : ce n'est pas une vraie clé.
    const material = randomBytes(96).toString("base64");
    const firstLine = material.slice(0, 64);
    const secondLine = material.slice(64);
    writeFileSync(
      join(dir, "fake-key.pem"),
      `${RSA_HEADER}\n${firstLine}\n${secondLine}\n${RSA_FOOTER}\n`,
    );
    writeFileSync(
      join(dir, "fake-encrypted.pem"),
      `${ENCRYPTED_HEADER}\n${firstLine}\n${secondLine}\n`,
    );
    commitAll(dir);

    const result = runScanner(dir);
    const output = `${result.stdout}${result.stderr}`;

    assert.notEqual(
      result.status,
      0,
      "le scanner doit échouer lorsqu'une clé privée multiligne est suivie",
    );
    assert.match(result.stderr, /SECRET DÉTECTÉ/);
    assert.match(result.stderr, /fake-key\.pem:1/);
    assert.match(result.stderr, /fake-encrypted\.pem:1/);
    assert.match(result.stderr, /private-key/);
    assert.ok(
      !output.includes(material),
      "le matériel de clé ne doit jamais apparaître dans la sortie",
    );
    assert.ok(
      !output.includes(firstLine) && !output.includes(secondLine),
      "aucune ligne de matériel de clé ne doit apparaître dans la sortie",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("un en-tête PEM sans matériel de clé ne déclenche pas de blocage", () => {
  const dir = makeRepo();
  try {
    writeFileSync(
      join(dir, "documentation.md"),
      `Exemple de documentation : ${RSA_HEADER} (en-tête seul, aucune clé).\n`,
    );
    commitAll(dir);

    const result = runScanner(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.stderr.includes("SECRET DÉTECTÉ"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("les jetons mono-ligne restent détectés après la correction multiligne", () => {
  const dir = makeRepo();
  try {
    // Jeton AWS factice : préfixe public + 16 caractères hexadécimaux.
    const token = `AKIA${randomBytes(16).toString("hex").toUpperCase().slice(0, 16)}`;
    writeFileSync(join(dir, "config.txt"), `aws_access_key_id = ${token}\n`);
    commitAll(dir);

    const result = runScanner(dir);
    const output = `${result.stdout}${result.stderr}`;

    assert.notEqual(result.status, 0, "un jeton AWS doit faire échouer le scan");
    assert.match(result.stderr, /aws-access-key/);
    assert.ok(!output.includes(token), "la valeur du jeton ne doit jamais être affichée");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
