// Analyse structurelle des gardes d'accès administratives.
//
// Le contrôle précédent se contentait de chercher la chaîne « requireAdmin »
// dans un fichier : insuffisant, puisqu'un appel peut être déplacé après une
// lecture de données, ou n'être présent que dans un commentaire. Ce module
// lit donc l'ARBRE SYNTAXIQUE (API du compilateur TypeScript) et répond à une
// seule question : **le garde s'exécute-t-il avant toute lecture ?**
//
// Utilisé par `scripts/admin-access.test.mjs`, qui vérifie aussi que ce
// détecteur détecte réellement les régressions (mutations synthétiques).

import ts from "typescript";

/** Appels considérés comme « lecture de données » ou effet de bord serveur. */
const DATA_CALL_EXACT = new Set([
  "ensureSchema",
  "checkRateLimit",
  "runSeoAudit",
  "collectAllDemos",
  "getSiteData",
  "getSiteDataCached",
  "sendEmail",
  "sendTelegramMessage",
  "mailLeadRecipient",
  "sql",
]);

/** Préfixes de fonctions de lecture (`listLeads`, `loadShop`…). */
const DATA_CALL_PREFIX = /^(list|load|get|read|count|fetch|search|find|apply|resolve|build|collect)[A-Z]/;

export function isDataCall(text) {
  if (text.includes("db.") || text.startsWith("db(")) return true;
  if (/(^|\.)\b(pool|queryPool)\.query\b/.test(text)) return true;
  const head = text.split("(")[0];
  return DATA_CALL_EXACT.has(head) || DATA_CALL_PREFIX.test(head);
}

const FUNCTION_LIKE = (node) =>
  ts.isFunctionDeclaration(node) ||
  ts.isArrowFunction(node) ||
  ts.isFunctionExpression(node) ||
  ts.isMethodDeclaration(node) ||
  ts.isConstructorDeclaration(node) ||
  ts.isGetAccessorDeclaration(node) ||
  ts.isSetAccessorDeclaration(node);

function walk(node, cb) {
  cb(node);
  node.forEachChild((child) => walk(child, cb));
}

function modifier(node, kind) {
  return Boolean(node.modifiers?.some((m) => m.kind === kind));
}

function callsIn(node, sf) {
  const out = [];
  walk(node, (child) => {
    if (!ts.isCallExpression(child)) return;
    const text = child.expression.getText(sf);
    if (isDataCall(text)) out.push({ start: child.getStart(sf), text: text.slice(0, 60) });
  });
  return out.sort((a, b) => a.start - b.start);
}

function guardStartIn(node, sf, guardNames) {
  let best = null;
  walk(node, (child) => {
    if (!ts.isCallExpression(child)) return;
    if (!guardNames.includes(child.expression.getText(sf))) return;
    const start = child.getStart(sf);
    if (best === null || start < best) best = start;
  });
  return best;
}

function functionInfo(node, body, name, exported, sf, guardNames) {
  const guardStart = body ? guardStartIn(body, sf, guardNames) : null;
  const bodyStart = body ? body.getStart(sf) : -1;
  const bodyEnd = body ? body.getEnd() : -1;
  const data = body ? callsIn(body, sf) : [];
  const first = body && ts.isBlock(body) && body.statements.length > 0
    ? body.statements[0].getText(sf).replace(/\s+/g, " ").trim()
    : null;
  return {
    name,
    exported,
    isAsync: modifier(node, ts.SyntaxKind.AsyncKeyword),
    firstStatement: first,
    guardStart,
    dataCalls: data,
    dataCallsBeforeGuard: guardStart === null ? data : data.filter((call) => call.start < guardStart),
    bodyStart,
    bodyEnd,
  };
}

/**
 * Analyse un source TypeScript.
 *
 * @param {string} source contenu du fichier
 * @param {{filename?: string, guardNames?: string[]}} options
 * @returns {{
 *   moduleScopeDataCalls: {start:number,text:string}[],
 *   defaultExport: null | object,
 *   functions: object[],
 * }}
 */
export function analyse(source, options = {}) {
  const { filename = "fichier.ts", guardNames = ["requireAdmin"] } = options;
  const kind = filename.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, kind);

  const functions = [];
  let defaultExport = null;

  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt)) {
      const isDefault = modifier(stmt, ts.SyntaxKind.DefaultKeyword);
      const isExported = modifier(stmt, ts.SyntaxKind.ExportKeyword) || isDefault;
      const name = stmt.name?.getText(sf) ?? (isDefault ? "default" : "anonymous");
      const info = functionInfo(stmt, stmt.body, isDefault ? "default" : name, isExported, sf, guardNames);
      if (isDefault) defaultExport = info;
      else if (isExported) functions.push(info);
      continue;
    }
    if (ts.isVariableStatement(stmt) && modifier(stmt, ts.SyntaxKind.ExportKeyword)) {
      for (const decl of stmt.declarationList.declarations) {
        const init = decl.initializer;
        if (!init || !(ts.isArrowFunction(init) || ts.isFunctionExpression(init))) continue;
        functions.push(functionInfo(init, init.body, decl.name.getText(sf), true, sf, guardNames));
      }
      continue;
    }
    if (ts.isExportAssignment(stmt) && (ts.isArrowFunction(stmt.expression) || ts.isFunctionExpression(stmt.expression))) {
      defaultExport = functionInfo(stmt.expression, stmt.expression.body, "default", true, sf, guardNames);
    }
  }

  // Lectures exécutées à l'import du module (hors fonction) : elles
  // échapperaient à tout garde placé dans un composant.
  const moduleScopeDataCalls = [];
  for (const stmt of sf.statements) {
    const visit = (node) => {
      if (FUNCTION_LIKE(node)) return;
      if (ts.isCallExpression(node)) {
        const text = node.expression.getText(sf);
        if (isDataCall(text)) moduleScopeDataCalls.push({ start: node.getStart(sf), text: text.slice(0, 60) });
      }
      node.forEachChild(visit);
    };
    visit(stmt);
  }

  return { moduleScopeDataCalls, defaultExport, functions };
}

/** Un composant de page est conforme si son PREMIER statement est le garde. */
export function pageViolations(info, guardText = "await requireAdmin();") {
  const problems = [];
  if (!info) return ["aucun export par défaut"];
  if (!info.isAsync) problems.push("composant non async : requireAdmin() ne peut pas être attendu");
  if (info.guardStart === null) problems.push("garde d'accès absent");
  else if (info.firstStatement !== guardText) problems.push(`garde pas en première instruction (${info.firstStatement})`);
  if (info.dataCallsBeforeGuard.length > 0) {
    problems.push(`lecture avant le garde : ${info.dataCallsBeforeGuard.map((c) => c.text).join(", ")}`);
  }
  return problems;
}
