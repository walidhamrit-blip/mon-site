#!/usr/bin/env node
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  dumpFileName,
  maskConnection,
  parseBackupArgs,
  parseRestoreArgs,
  stripUnsupportedSettings,
} from "./lib/db-backup.mjs";

test("le nom de sauvegarde est daté et sans caractère interdit", () => {
  const name = dumpFileName(new Date("2026-11-20T19:30:00.000Z"));
  assert.equal(name, "db-2026-11-20T19-30-00-000Z.sql.gz");
  assert.doesNotMatch(name, /[:\\/]/);
});

test("la chaîne de connexion est masquée avant affichage", () => {
  const masked = maskConnection("postgresql://user:secret@db.example.com:5432/app");
  assert.match(masked, /user/);
  assert.match(masked, /db\.example\.com/);
  assert.doesNotMatch(masked, /secret/);
  assert.equal(maskConnection(""), "(absente)");
  assert.equal(maskConnection("pas une url"), "(illisible)");
});

test("les arguments refusent les valeurs vides", () => {
  assert.deepEqual(parseBackupArgs([]), { outDir: "backups" });
  assert.deepEqual(parseBackupArgs(["--out", "/tmp/x"]), { outDir: "/tmp/x" });
  assert.throws(() => parseBackupArgs(["--out"]), /dossier/);
});

test("la restauration exige un fichier .sql.gz et reste en simulation par défaut", () => {
  assert.deepEqual(parseRestoreArgs(["--file", "db.sql.gz"]), {
    file: "db.sql.gz",
    confirm: false,
  });
  assert.deepEqual(parseRestoreArgs(["--file", "db.sql.gz", "--confirm"]), {
    file: "db.sql.gz",
    confirm: true,
  });
  assert.throws(() => parseRestoreArgs([]), /fichier/);
  assert.throws(() => parseRestoreArgs(["--file", "sauvegarde.sql"]), /\.sql\.gz/);
});

test("les réglages refusés par un serveur plus ancien sont retirés", () => {
  const dump = [
    "SET statement_timeout = 0;",
    "SET transaction_timeout = 0;",
    "CREATE TABLE clients (id integer);",
  ].join("\n");
  const cleaned = stripUnsupportedSettings(dump);
  assert.doesNotMatch(cleaned, /transaction_timeout/);
  assert.match(cleaned, /statement_timeout/);
  assert.match(cleaned, /CREATE TABLE clients/);
});

/**
 * Faux `pg_dump` jetable : rejoue les deux issues du script réel sans base.
 * Le cas échec reproduit le bug constaté en production locale (18/12/2026) :
 * pg_dump qui meurt immédiatement laissait un .sql.gz vide (20 octets) et le
 * script se terminait en silence, car le code de sortie était écouté après
 * la fin du pipeline alors que l’événement « close » était déjà parti.
 */
function runBackupWithFakePgDump(fakeScript) {
  const binDir = mkdtempSync(join(tmpdir(), "faux-pg-dump-"));
  const outDir = join(binDir, "sauvegardes");
  const fake = join(binDir, "pg_dump");
  writeFileSync(fake, fakeScript, "utf8");
  chmodSync(fake, 0o755);
  const script = fileURLToPath(new URL("./backup-db.mjs", import.meta.url));
  return {
    outDir,
    result: spawnSync(process.execPath, [script, "--out", outDir], {
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...process.env,
        PATH: `${binDir}${delimiter}${process.env.PATH ?? ""}`,
        DATABASE_URL: "postgresql://user:secret@db.example.com/app",
      },
    }),
  };
}

const posixOnly = process.platform === "win32" ? "faux pg_dump POSIX uniquement" : false;

test("un pg_dump qui échoue vite est rapporté et ne laisse aucun fichier vide", { skip: posixOnly }, () => {
  const { outDir, result } = runBackupWithFakePgDump(
    '#!/bin/sh\necho "fake pg_dump failure" >&2\nexit 3\n',
  );
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  assert.equal(result.status, 1, output);
  assert.match(output, /Échec : pg_dump a échoué \(code 3\) : fake pg_dump failure/);
  assert.doesNotMatch(output, /secret/);
  assert.deepEqual(readdirSync(outDir), [], "le .sql.gz vide doit être retiré");
});

test("un pg_dump qui réussit produit un dump non vide", { skip: posixOnly }, () => {
  const { outDir, result } = runBackupWithFakePgDump('#!/bin/sh\necho "-- faux dump"\nexit 0\n');
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  assert.equal(result.status, 0, output);
  assert.match(output, /Sauvegarde : /);
  assert.match(output, /Taille : \d+ Kio/);
  assert.doesNotMatch(output, /secret/);
  const files = readdirSync(outDir);
  assert.equal(files.length, 1);
  assert.ok(statSync(join(outDir, files[0])).size > 20, "le dump ne doit pas être le gzip vide");
});
