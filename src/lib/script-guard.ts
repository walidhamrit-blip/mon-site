// Interdiction des écritures « script » dans les données saisies sur le
// site — logique PURE (aucune dépendance, testable par `node --test`).
//
// Le propriétaire exige qu'aucune saisie publique (formulaires du site :
// demande de devis, audit, chat, checkouts, réservation, abonnement,
// livraison, crédit…) ne contienne de code ou de syntaxe d'injection,
// quelle que soit la classe : balises HTML/XML, gestionnaires d'événement
// (`onerror=`), schémas dangereux (`javascript:`, `data:text/html`…),
// appels d'API de script (`eval(`, `document.cookie`…), code PHP/JSP,
// syntaxes de gabarit (SSTI : `{{ }}`, `${ }`, `#{ }`, `{% %}`),
// signatures d'injection SQL temporelle (`pg_sleep(`…) et d'injection de
// commandes shell (`; rm -rf`, `$(curl…)`, `/dev/tcp/`, `../`…).
//
// Portée et limites, à garder en tête :
//  - C'est une **défense en profondeur**, jamais la barrière principale :
//    un filtre par signatures se contourne (encodages, variantes). La
//    sécurité réelle reste l'encodage à la sortie (React, `escapeHtml`,
//    `escapeTelegramHtml`, `csvCell`) et le paramétrage des requêtes
//    (Drizzle) — vérifiés sur chaque canal.
//  - Le périmètre est **les saisies publiques** (routes `/api/*` non
//    admin). Les formulaires d'administration (propriétaire authentifié),
//    les webhooks signés des prestataires et le bot Telegram sont des
//    canaux authentifiés, hors périmètre.
//  - Volontairement étroit sur la prose : « budget < 300 $ »,
//    « je soupçonne une injection SQL », « le document. » ou « location. »
//    (français courant) passent ; seule une *syntaxe* de code est refusée.

/** Caractères de contrôle interdits dans un texte libre (hors \n, \r, \t). */
const TEXT_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
/** Tous les caractères de contrôle sont interdits sur une seule ligne. */
const SINGLE_LINE_CONTROL = /[\u0000-\u001f\u007f]/;

/** Ouverture de balise HTML/XML, PHP (`<?php`) ou JSP/ASP (`<%`). */
const HTML_TAG = /<[a-zA-Z/!?%]/;

/** Gestionnaires d'événement HTML (`onerror=`, `onload=`, …). */
const EVENT_HANDLER =
  /\bon(?:error|load|click|dblclick|mouse\w*|key\w*|pointer\w*|touch\w*|focus|blur|change|input|submit|toggle|animation\w*|transition\w*|scroll|resize|contextmenu|drag\w*|drop|wheel|invalid|select|show|open|close|play|pause|ended|abort|hashchange|popstate|pageshow|pagehide|formdata|reset)\s*=/i;

/** Schémas d'URI exécutables (lettres espacées incluses : `j a v a s…`). */
const DANGEROUS_SCHEME =
  /j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t\s*:|v\s*b\s*s\s*c\s*r\s*i\s*p\s*t\s*:|data\s*:\s*(?:text\/html|image\/svg\+xml|application\/xhtml\+xml)|file\s*:\s*\/\//i;

/**
 * Appels d'API de script, ciblés pour épargner le français courant
 * (« le document. », « location. » passent ; `document.cookie` non).
 */
const SCRIPT_API =
  /\b(?:eval|alert)\s*\(|\bfunction\s*\(|\bphpinfo\s*\(|\bexpression\s*\(|\bdocument\s*\.\s*(?:cookie|write|writeln|createElement|getElementById|getElementsBy\w+|querySelector\w*|body|head|domain|location|referrer|forms|images|links)\b|\bwindow\s*\.\s*(?:location|document|eval|open|alert|name|opener|parent|top|frameElement)\b/i;

/** Syntaxes d'injection de gabarit (SSTI : Jinja/Twig, Angular/Vue, JS…). */
const TEMPLATE_INJECTION = /\{\{|\$\{|#\{|\{%|\{#/;

/**
 * Signatures d'injection SQL temporelle/booléenne et d'extraction
 * (même liste que celle éprouvée sur `/api/lead`).
 */
const SQL_INJECTION =
  /pg_sleep\s*\(|\bsleep\s*\(|\bbenchmark\s*\(|\bwaitfor\s+delay\b|\bunion\s+(?:all\s+)?select\b|;\s*(?:select|insert|update|delete|drop|alter|create|truncate|exec(?:ute)?)\b|\binformation_schema\b|\bxp_cmdshell\b|\bload_file\s*\(|\binto\s+(?:out|dump)file\b|'\s*(?:or|and)\s+(?:\d+\s*=\s*\d+|'[^']*'\s*=\s*')/i;

const SHELL_COMMAND =
  "(?:rm|mv|cp|chmod|chown|curl|wget|bash|sh|zsh|powershell|pwsh|cmd|nc|ncat|nmap|socat|cat|id|whoami|uname|ls|mkdir|touch|python3?|perl|ruby|node)";

/**
 * Signatures d'injection de commandes shell et de traversée de chemins :
 * séparateur (`;`, `&&`, `|`) suivi d'une commande, substitution
 * `$(…)`, commande entre backticks, reverse-shell et chemins sensibles.
 */
const SHELL_INJECTION = new RegExp(
  `(?:;|&&|\\|)\\s*${SHELL_COMMAND}\\b|\\$\\(\\s*[a-zA-Z]|` +
    "`(?:rm|mv|cp|cat|curl|wget|bash|sh|id|whoami|ls|nc|python3?)\\b" +
    "|\\/dev\\/tcp\\/|\\/etc\\/(?:passwd|shadow)|\\bwin\\.ini\\b|\\bboot\\.ini\\b",
  "i",
);

/** Traversée de répertoires (`../` ou `..\\`). */
const TRAVERSAL = /\.\.(?:\/|\\)/;

/**
 * Une écriture « script » dans un texte libre (message, note, chat…) ?
 * Tolère un `<` suivi d'un espace ou d'un chiffre (« budget < 300 $ »,
 * « a < b ») : le HTML n'ouvre une balise que si une lettre suit `<`.
 */
export function containsScriptLikeText(value: string): boolean {
  return (
    TEXT_CONTROL.test(value) ||
    HTML_TAG.test(value) ||
    EVENT_HANDLER.test(value) ||
    DANGEROUS_SCHEME.test(value) ||
    SCRIPT_API.test(value) ||
    TEMPLATE_INJECTION.test(value) ||
    SQL_INJECTION.test(value) ||
    SHELL_INJECTION.test(value) ||
    TRAVERSAL.test(value)
  );
}

/**
 * Une écriture « script » dans un champ sur une seule ligne (nom,
 * téléphone, identifiant, e-mail, UTM…) ? Plus strict que le texte libre :
 * aucun chevron `<`/`>` (jamais légitime dans ces champs) et aucun
 * caractère de contrôle — un retour à la ligne dans un nom partirait en
 * injection d'en-tête dans les objets d'e-mail construits avec la donnée.
 */
export function containsScriptLikeSingleLine(value: string): boolean {
  return (
    SINGLE_LINE_CONTROL.test(value) || /[<>]/.test(value) || containsScriptLikeText(value)
  );
}
