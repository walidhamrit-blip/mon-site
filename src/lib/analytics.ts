/**
 * Mesure du funnel — enveloppe typée, indépendante de l'hébergeur.
 *
 * Le site est auto-hébergé (Railway) : aucun script de mesure tiers n'est
 * chargé. `trackEvent()` met les événements en file sur `window.vaq` et les
 * remet au script de mesure qui exposerait `window.va` — le contrat est
 * conservé, la dépendance à une plateforme externe est supprimée.
 *
 * Règles :
 *  - aucun événement n'est envoyé côté serveur (le module ne fait rien sans
 *    `window`) ;
 *  - les propriétés sont limitées à une liste blanche (`path`, `id`, `source`,
 *    `kind`) : jamais d'e-mail, de téléphone, de nom ni de référence de
 *    commande, même par erreur d'appel ;
 *  - une erreur de mesure ne casse jamais un clic : tout est encapsulé.
 */

/** Propriétés autorisées. Toute autre clé est ignorée à l'exécution. */
const PROP_KEYS = new Set(["path", "id", "source", "kind"]);
const MAX_VALUE_LENGTH = 64;

export type AnalyticsEvent =
  | { name: "gateway_click"; path: string }
  | { name: "service_view"; id: string }
  | { name: "whatsapp_click"; source: string }
  | { name: "lead_submit"; source: string }
  | { name: "checkout_start"; kind: string }
  | { name: "audit_request"; source: string }
  /** Lien « Continuer sur Telegram » : `source` = emplacement, `kind` = rayon (ou `all`). */
  | { name: "telegram_click"; source: string; kind: string };

function clean(value: string): string {
  return value
    // Ni saut de ligne, ni caractère de contrôle : une seule ligne lisible.
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .slice(0, MAX_VALUE_LENGTH);
}

/**
 * Envoie un événement de funnel. Sans effet côté serveur, et silencieux en
 * cas d'échec : la mesure ne doit jamais dégrader le parcours.
 */
type AnalyticsWindow = Window & {
  /** File d'attente des événements, rejouée quand un script les consomme. */
  vaq?: unknown[];
  va?: (...args: unknown[]) => void;
};

/** Contrat d'appel du script de mesure : `va("event", { name, data })`. */
function track(name: string, properties: Record<string, string>): void {
  (window as AnalyticsWindow).va?.("event", { name, data: properties });
}

export function trackEvent(event: AnalyticsEvent): void {
  if (typeof window === "undefined") return;

  const { name, ...raw } = event;
  const properties: Record<string, string> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (!PROP_KEYS.has(key)) continue;
    if (typeof value !== "string") continue;
    properties[key] = clean(value);
  }

  const w = window as AnalyticsWindow;

  try {
    if (typeof w.va === "function") {
      track(name, properties);
      return;
    }

    // Un script de mesure installe `window.va` dans un effet qui s'exécute
    // APRÈS les effets des pages : un événement de montage (`service_view`,
    // `checkout_start`) partirait avant, et `track()` le perdrait sans bruit.
    // On remplit donc la file `vaq`, rejouée au chargement du script.
    w.vaq = w.vaq ?? [];
    w.vaq.push(["event", { name, data: properties }]);
  } catch {
    // Bloqueur de publicité, réseau coupé, mesure désactivée : on continue.
  }
}
