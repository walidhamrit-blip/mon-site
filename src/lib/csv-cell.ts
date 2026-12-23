// Échappement CSV — logique PURE (aucune dépendance Next, testable par
// `node --test`).
//
// Deux protections, dans cet ordre :
//
//  1. **Neutralisation de l'injection de formules** (CSV injection) : Excel,
//     LibreOffice et Google Sheets évaluent une cellule commençant par
//     `=`, `+`, `-`, `@`, tab ou CR comme une formule à l'ouverture du
//     fichier — un lead malveillant pourrait ainsi exécuter du code sur la
//     machine de l'administrateur (exfiltration via `HYPERLINK`, anciennes
//     vuln DDE). On fait précéder la valeur d'une apostrophe : affichée
//     telle quelle, jamais évaluée.
//  2. **Échappement RFC 4180** : les guillemets sont doublés et le champ
//     est entouré de guillemets, ce qui neutralise aussi les retours à la
//     ligne et le séparateur.
//
// Le caractère de tabulation et le retour chariot sont inclus dans les
// préfixes dangereux : certains tableurs les ignorent en début de cellule
// puis évaluent la formule qui suit.

const FORMULA_LEAD = /^[=+\-@\t\r]/;

/** Échappe une valeur pour une cellule CSV (séparateur « ; » ou «, »). */
export function csvCell(value: unknown): string {
  let s = value == null ? "" : String(value);
  if (FORMULA_LEAD.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
