// Génère un fichier `.env.production` local (ignoré par Git) prêt à coller
// dans le panneau « Variables » de l'hébergeur (Railway…).
//
// Ce que le script fait : génère les secrets libres aléatoires
// (SESSION_SECRET, CRON_SECRET, DIGITAL_CODES_SECRET — branche B de
// docs/archives/recuperation-secrets-vercel.md) et écrit des PLACEHOLDERS explicites
// (« À_REMPLACER_… ») pour les valeurs qui viennent des fournisseurs
// (Neon, NOWPayments, Resend) ou que vous choisissez (ADMIN_PASSWORD).
//
// Sécurité : les valeurs générées ne sont JAMAIS affichées dans la console
// (seuls les noms et statuts le sont). Le fichier est refusé s'il existe
// déjà (sauf `--force`) pour ne jamais écraser une configuration en place.
//
// Usage : npm run env:prod   (ou : node scripts/generate-production-env.mjs)
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CIBLE = path.join(RACINE, ".env.production");
const FORCE = process.argv.includes("--force");

function secretHex() {
  return randomBytes(32).toString("hex");
}

const contenu = `# ─── Production hors Vercel — NE JAMAIS COMMITER (fichier gitignored) ───
# Généré par « npm run env:prod ». Les lignes « À_REMPLACER_… » sont des
# aides-mémoire : remplacez-les par vos vraies valeurs, puis lancez
# « npm run doctor » (affiche des statuts, aucun secret) avant de coller
# ce fichier dans le panneau « Variables » de Railway.
# Procédure complète : docs/archives/recuperation-secrets-vercel.md

# ─── Base de données (Neon, inchangée) ───────────────────────────────────
# URL « poolée » pour le runtime : Connect → activer « Connection pooling »
# → copier. Hôte avec « -pooler », ex. ep-xxx-pooler.…neon.tech.
DATABASE_URL=À_REMPLACER_URL_NEON_POOLÉE

# ─── Site ────────────────────────────────────────────────────────────────
SITE_URL=https://nokhba.net.ly
NEXT_PUBLIC_SITE_URL=

# ─── Administration ──────────────────────────────────────────────────────
# Mot de passe /admin de VOTRE choix (conservez-le dans votre gestionnaire).
ADMIN_PASSWORD=À_REMPLACER_MOT_DE_PASSE_ADMIN
# Générés automatiquement ci-dessous (ne pas régénérer à la main) :
SESSION_SECRET=${secretHex()}
CRON_SECRET=${secretHex()}

# ─── Chiffrement des codes (branche B : ancien secret irrécupérable) ────
# Généré automatiquement. Les anciens chiffrés restent illisibles
# (voir §3 de docs/archives/recuperation-secrets-vercel.md) : assumé et validé.
DIGITAL_CODES_SECRET=${secretHex()}
# DIGITAL_CODES_SECRET_PREVIOUS=   # à n'activer que si l'ancien secret
#                                  # refait surface un jour (branche A).

# ─── Paiements des services (NOWPayments) ────────────────────────────────
# Dashboard NOWPayments → API Keys / IPN secrets. Régénérez-les plutôt que
# de chercher les anciennes valeurs Vercel (illisibles).
NOWPAYMENTS_API_KEY=À_REMPLACER_CLE_API_NOWPAYMENTS
NOWPAYMENTS_IPN_SECRET=À_REMPLACER_SECRET_IPN_NOWPAYMENTS

# ─── E-mails transactionnels (Resend) ────────────────────────────────────
# Dashboard Resend → API Keys. EMAIL_FROM doit être un expéditeur du
# domaine vérifié chez Resend (nokhba.net.ly).
RESEND_API_KEY=À_REMPLACER_CLE_API_RESEND
EMAIL_FROM=À_REMPLACER_EXPEDITEUR_EX_Nokhba_contact_nokhba.net.ly
EMAIL_REPLY_TO=À_REMPLACER_REPLY_TO

# ─── Phase 2 (boutique / cartes cadeaux — plus tard) ─────────────────────
# FAZERCARDS_API_KEY=   # voir docs/archives/production-vercel.md § FazerCards
`;

async function main() {
  try {
    await writeFile(CIBLE, contenu, {
      encoding: "utf8",
      flag: FORCE ? "w" : "wx",
    });
  } catch (err) {
    if (err && err.code === "EEXIST") {
      console.error(
        "Échec : .env.production existe déjà — rien n'a été écrasé.\n" +
          "Pour régénérer les secrets libres (les valeurs fournisseurs " +
          "seront perdues) : npm run env:prod -- --force",
      );
      process.exitCode = 1;
      return;
    }
    throw err;
  }

  console.log("Fichier créé : .env.production (à côté de package.json)");
  console.log("Générés automatiquement : SESSION_SECRET, CRON_SECRET, DIGITAL_CODES_SECRET");
  console.log("À remplacer à la main : DATABASE_URL, ADMIN_PASSWORD,");
  console.log("  NOWPAYMENTS_API_KEY, NOWPAYMENTS_IPN_SECRET,");
  console.log("  RESEND_API_KEY, EMAIL_FROM, EMAIL_REPLY_TO");
  console.log("Ensuite : npm run doctor   (statuts uniquement, copiable sans danger)");
}

await main();
