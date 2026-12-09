#!/usr/bin/env node
/**
 * Détection de secrets dans les fichiers suivis par Git.
 *
 * Contrôle volontairement sans dépendance (Node seul) pour pouvoir tourner
 * dans la CI avant `npm ci`. Il ne remplace pas un scanner dédié (Gitleaks,
 * TruffleHog) : il attrape les fuites les plus courantes et les plus graves
 * (clés privées, jetons cloud, tokens d'API) dans le code versionné.
 *
 * Règles :
 *  - seuls les fichiers suivis par Git sont analysés (jamais node_modules) ;
 *  - les fichiers binaires et les verrous de dépendances sont ignorés ;
 *  - aucune valeur n'est jamais affichée : uniquement fichier, ligne, règle
 *    et longueur suspecte ;
 *  - une clé privée ou un jeton cloud connu fait échouer le contrôle ; les
 *    affectations génériques (PASSWORD=…) sont signalées sans bloquer, pour
 *    éviter les faux positifs des tests et de la documentation.
 *
 * Usage : node scripts/secret-scan.mjs
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const MAX_BYTES = 2 * 1024 * 1024;
const SKIP_PATHS = new Set(["package-lock.json", "skills-lock.json"]);
const SKIP_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".svg", ".woff", ".woff2",
  ".ttf", ".otf", ".pdf", ".zip", ".gz", ".mp4", ".webm", ".mp3",
]);

/** Règles à haute confiance : présence = échec. */
const BLOCKING_RULES = [
  {
    // L'en-tête seul apparaît dans la documentation et les tests : on exige
    // du matériel de clé (40+ caractères base64) derrière l'en-tête.
    name: "private-key",
    regex:
      /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]{0,400}?[A-Za-z0-9+/=]{40,}/,
  },
  { name: "aws-access-key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "github-token", regex: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: "slack-token", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "stripe-live-key", regex: /\bsk_live_[A-Za-z0-9]{16,}\b/ },
  { name: "google-api-key", regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "gitlab-pat", regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/ },
  { name: "huggingface-token", regex: /\bhf_[A-Za-z0-9]{30,}\b/ },
];

/** Affectations génériques : signalées, mais sans bloquer. */
const WARNING_RULE = [
  {
    name: "assigned-secret",
    regex:
      /\b[A-Z][A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY)[A-Z0-9_]*\b\s*[:=]\s*["'`]?[A-Za-z0-9+/=_\-]{16,}/,
  },
];

function trackedFiles() {
  const out = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" });
  return out.split("\0").filter(Boolean);
}

function isTextFile(path) {
  if (SKIP_PATHS.has(path)) return false;
  const lower = path.toLowerCase();
  if ([...SKIP_EXT].some((ext) => lower.endsWith(ext))) return false;
  try {
    if (statSync(path).size > MAX_BYTES) return false;
  } catch {
    return false;
  }
  return true;
}

function scanFile(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return [];
  }
  if (text.includes("\0")) return [];
  const lines = text.split("\n");
  const findings = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    for (const rule of BLOCKING_RULES) {
      if (rule.regex.test(line)) {
        findings.push({ path, line: index + 1, rule: rule.name, blocking: true });
      }
    }
    for (const rule of WARNING_RULE) {
      if (rule.regex.test(line)) {
        findings.push({ path, line: index + 1, rule: rule.name, blocking: false });
      }
    }
  }
  return findings;
}

function main() {
  const files = trackedFiles().filter(isTextFile);
  const findings = files.flatMap(scanFile);

  const trackedEnv = files.filter(
    (path) => /(^|\/)\.env(\.|$)/.test(path) && path !== ".env.example",
  );
  for (const path of trackedEnv) {
    findings.push({ path, line: 0, rule: "tracked-env-file", blocking: true });
  }

  const blocking = findings.filter((finding) => finding.blocking);
  const warnings = findings.filter((finding) => !finding.blocking);

  for (const finding of warnings) {
    console.warn(
      `avertissement secret : ${finding.path}:${finding.line} (${finding.rule}) — vérifier qu'il s'agit d'un test ou d'un exemple`,
    );
  }
  for (const finding of blocking) {
    console.error(
      `SECRET DÉTECTÉ : ${finding.path}:${finding.line} (${finding.rule}) — retirer la valeur et rotationner le secret`,
    );
  }

  console.info(
    `secret-scan : ${files.length} fichiers suivis analysés, ${blocking.length} bloquant(s), ${warnings.length} avertissement(s)`,
  );
  if (blocking.length > 0) process.exit(1);
}

main();
