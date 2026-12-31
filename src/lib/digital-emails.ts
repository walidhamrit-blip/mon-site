// E-mails de la boutique digitale (codes / cartes cadeaux).
//
//   • au CLIENT : les codes livrés (numéro de carte + PIN + lien
//     d'activation) et le lien de suivi protégé ;
//   • à l'AGENCE : alerte « paiement reçu, livraison manuelle requise »
//     quand l'achat automatique n'a pas pu se faire.
//
// L'envoi est « au mieux » : un échec SMTP ne change jamais le statut de
// la commande (les codes restent consultables dans l'admin et sur la page
// de suivi).

import { sendEmail } from "@/lib/mailer";
import { escapeHtml } from "@/lib/emails";
import type { DigitalOrder } from "@/db/schema";
import {
  OFF_PLATFORM_CHANNEL_LABELS,
  offPlatformEmailContent,
  type OffPlatformChannel,
} from "@/lib/digital-offplatform-core";
import type { GiftCardCode } from "@/lib/reloadly";
import { MANUAL_PAYMENT_METHOD_LABELS } from "@/lib/manual-payment-core";

export interface DigitalEmailResult {
  ok: boolean;
  provider: string;
  error?: string;
  /** Refus explicite du fournisseur, quand le mailer peut le prouver (D3). */
  providerRefused?: boolean;
}

function emailAddressFrom(value: string | undefined): string {
  return value?.match(/[^\s<>]+@[^\s<>]+/)?.[0]?.trim() ?? "";
}

function adminRecipient(siteEmail?: string): string {
  return (
    emailAddressFrom(process.env.LEAD_NOTIFICATION_EMAIL) ||
    emailAddressFrom(siteEmail) ||
    emailAddressFrom(process.env.EMAIL_FROM) ||
    ""
  );
}

function decimal(value: string): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : value;
}

function siteLink(siteUrl: string, path: string): string {
  return `${siteUrl.replace(/\/+$/, "")}${path}`;
}

/**
 * Envoie les codes au client. Le lien de suivi contient la référence et
 * le jeton — il permet de retrouver les codes sans dépendre de l'e-mail
 * (utile quand la livraison est consultée depuis un autre appareil).
 */
export async function sendDigitalCodesEmail(
  order: DigitalOrder,
  codes: GiftCardCode[],
  siteName: string,
  siteUrl: string,
  siteEmail?: string,
  /**
   * Bloc de demande d'avis (voir `src/lib/review-emails.ts`). Absent tant que
   * `/admin → Réglages → Avis & mentions` n'a pas activé l'envoi : l'e-mail
   * est alors identique à ce qu'il était.
   */
  review?: { html: string; text: string[] } | null,
  /**
   * Lien « suivre sur Telegram » (canal ADDITIONNEL, jamais un
   * remplacement de l'e-mail). Construit par l'appelant via
   * `telegramOrderUrl()` ; `null` = bot non configuré → aucun bloc ajouté,
   * l'e-mail reste strictement identique à avant.
   */
  telegramUrl?: string | null,
): Promise<DigitalEmailResult> {
  const to = emailAddressFrom(order.recipientEmail ?? undefined);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent" };
  if (codes.length === 0) return { ok: false, provider: "none", error: "aucun code" };

  // Bloc Telegram : un tap pour démarrer le bot avec la référence, donc
  // une notification dans le chat pour les prochaines commandes.
  const telegram = (telegramUrl ?? "").trim();
  const telegramText = telegram
    ? [
        ``,
        `Recevez aussi vos prochains codes sur Telegram, en plus de cet e-mail :`,
        telegram,
      ]
    : [];

  const support = emailAddressFrom(siteEmail) || emailAddressFrom(process.env.EMAIL_FROM);
  const subject = `🎁 Vos codes ${order.productTitle} — ${order.ref}`;

  const codeLines = codes.map((code, index) => {
    const parts = [
      codes.length > 1 ? `Code ${index + 1}` : "Code",
      `Numéro : ${code.cardNumber}`,
      ...(code.pinCode ? [`PIN : ${code.pinCode}`] : []),
      ...(code.redemptionUrl ? [`Activation : ${code.redemptionUrl}`] : []),
    ];
    return parts.join("\n");
  });

  const text = [
    `Merci pour votre commande chez ${siteName} !`,
    ``,
    `Produit : ${order.productTitle} — ${order.denominationLabel}`,
    ...(order.platform ? [`Plateforme : ${order.platform}`] : []),
    `Quantité : ${order.quantity}`,
    `Montant réglé : ${decimal(order.totalUsd)} USD`,
    `Commande : ${order.ref}`,
    ``,
    `Vos codes :`,
    ...codeLines.flatMap((block) => [``, block]),
    ``,
    `Région du code : ${order.region.toUpperCase()} — un code n'est valable que dans la région indiquée.`,
    order.region.toLowerCase() === "global"
      ? `Ce code est valable partout dans le monde.`
      : `N'essayez pas de l'activer avec un compte d'une autre région : le code serait refusé.`,
    ``,
    ...telegramText,
    ``,
    support ? `Une question ? Répondez à cet e-mail ou écrivez à ${support}.` : "",
    ...(review ? review.text : []),
    `${siteName} — ${siteUrl}`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  const codeCards = codes
    .map(
      (code, index) => `
      <div style="border:1px solid #e7e1d3;border-radius:14px;background:#faf8f3;padding:14px 16px;margin:10px 0">
        ${codes.length > 1 ? `<div style="font-size:11px;letter-spacing:.12em;color:#8A6D2F;font-weight:700">CODE ${index + 1}</div>` : ""}
        <div style="font-size:12px;color:#666;margin-top:${codes.length > 1 ? "6px" : "0"}">Numéro de carte</div>
        <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:17px;font-weight:700;letter-spacing:.06em;word-break:break-all">${escapeHtml(code.cardNumber)}</div>
        ${
          code.pinCode
            ? `<div style="font-size:12px;color:#666;margin-top:10px">PIN</div>
               <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:16px;font-weight:700;letter-spacing:.08em">${escapeHtml(code.pinCode)}</div>`
            : ""
        }
        ${
          code.redemptionUrl
            ? `<div style="margin-top:12px"><a href="${escapeHtml(code.redemptionUrl)}" style="color:#8A6D2F;font-weight:700;text-decoration:none">Activer le code →</a></div>`
            : ""
        }
      </div>`,
    )
    .join("");

  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1e">
      <div style="font-size:13px;letter-spacing:.12em;color:#C6A664;font-weight:700">${escapeHtml(siteName.toUpperCase())} — BOUTIQUE DIGITALE</div>
      <h1 style="font-size:22px;font-weight:900;margin:8px 0 4px">Vos codes sont prêts 🎁</h1>
      <p style="color:#666;font-size:14px;margin:0 0 18px">
        ${escapeHtml(order.productTitle)} — ${escapeHtml(order.denominationLabel)}${order.quantity > 1 ? ` × ${order.quantity}` : ""}
      </p>
      ${codeCards}
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:16px">
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700;width:130px">Commande</td><td style="padding:6px 10px">${escapeHtml(order.ref)}</td></tr>
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700">Montant</td><td style="padding:6px 10px">${escapeHtml(decimal(order.totalUsd))} USD</td></tr>
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700">Région</td><td style="padding:6px 10px">${escapeHtml(order.region.toUpperCase())}${order.region.toLowerCase() === "global" ? " (valable partout)" : " — compte de cette région uniquement"}</td></tr>
      </table>
      <p style="color:#666;font-size:13px;margin-top:16px">
        Conservez cet e-mail : le code n'est affiché qu'un nombre limité de fois.
        Vous pouvez aussi le retrouver ici : <a href="${escapeHtml(siteLink(siteUrl, "/codes/commande"))}" style="color:#8A6D2F;font-weight:700">suivi de commande</a>
        (référence + lien reçus sur la page de paiement).
      </p>
      ${
        telegram
          ? `<div style="border:1px solid #e7e1d3;border-radius:14px;padding:14px 16px;margin:18px 0 0;background:#fffdf8">
        <div style="font-size:13px;font-weight:700;color:#1a1a1e">Recevez aussi vos codes sur Telegram</div>
        <p style="color:#666;font-size:12px;margin:6px 0 10px">
          Un bouton pour démarrer le bot : vos prochains codes arrivent dans le chat,
          en plus de l'e-mail. Vous pouvez vous désabonner à tout moment avec /stop.
        </p>
        <a href="${escapeHtml(telegram)}" style="display:inline-block;background:#8A6D2F;color:#fff;text-decoration:none;font-weight:700;font-size:13px;padding:9px 16px;border-radius:10px">Suivre sur Telegram</a>
      </div>`
          : ""
      }
      ${support ? `<p style="color:#666;font-size:13px;margin-top:16px">Une question ? Écrivez à <a href="mailto:${escapeHtml(support)}" style="color:#8A6D2F">${escapeHtml(support)}</a>.</p>` : ""}
      ${review ? review.html : ""}
      <p style="color:#999;font-size:12px;margin-top:24px">${escapeHtml(siteName)} — ${escapeHtml(siteUrl)}</p>
    </div>`;

  const result = await sendEmail({ to, subject, text, html });
  return {
    ok: result.ok,
    provider: result.provider,
    error: result.error,
    providerRefused: result.providerRefused,
  };
}

/** Alerte interne : la commande est payée mais doit être livrée à la main. */
export async function sendDigitalManualNotice(
  order: DigitalOrder,
  reason: string,
  siteName: string,
  siteUrl: string,
  siteEmail?: string,
): Promise<DigitalEmailResult> {
  const to = adminRecipient(siteEmail);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent", providerRefused: false };

  const adminUrl = siteLink(siteUrl, "/admin/digital/orders");
  const subject = `⚠️ Livraison manuelle requise — ${order.ref} (${order.productTitle})`;

  const text = [
    `Une commande de code a été payée mais n'a pas pu être livrée automatiquement.`,
    ``,
    `Commande : ${order.ref}`,
    `Produit : ${order.productTitle} — ${order.denominationLabel} × ${order.quantity}`,
    `Montant : ${decimal(order.totalUsd)} USD`,
    `Client : ${order.recipientName || "—"} <${order.recipientEmail}>`,
    `Téléphone : ${order.recipientPhone || "—"}`,
    `Région : ${order.region.toUpperCase()}`,
    `Mode : ${order.fulfillment === "auto" ? "automatique (Reloadly)" : "manuel"}`,
    order.reloadlyTransactionId
      ? `Transaction Reloadly : ${order.reloadlyTransactionId} (${order.reloadlyStatus ?? "?"})`
      : `Transaction Reloadly : aucune`,
    ``,
    `Motif : ${reason}`,
    ``,
    `À faire : acheter le code dans le tableau Reloadly, puis le transmettre au client (e-mail / WhatsApp).`,
    `Admin : ${adminUrl}`,
  ].join("\n");

  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1e">
      <div style="font-size:13px;letter-spacing:.12em;color:#C6A664;font-weight:700">${escapeHtml(siteName.toUpperCase())} — BOUTIQUE DIGITALE</div>
      <h1 style="font-size:21px;font-weight:900;margin:8px 0 4px">Livraison manuelle requise ⚠️</h1>
      <p style="color:#666;font-size:14px;margin:0 0 16px">Le paiement est confirmé, mais le code doit être acheté et transmis à la main.</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700;width:140px">Commande</td><td style="padding:7px 11px">${escapeHtml(order.ref)}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Produit</td><td style="padding:7px 11px">${escapeHtml(order.productTitle)} — ${escapeHtml(order.denominationLabel)} × ${order.quantity}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Montant</td><td style="padding:7px 11px">${escapeHtml(decimal(order.totalUsd))} USD</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Client</td><td style="padding:7px 11px">${escapeHtml(order.recipientName || "—")} &lt;${escapeHtml(order.recipientEmail)}&gt;</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Téléphone</td><td style="padding:7px 11px">${escapeHtml(order.recipientPhone || "—")}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Région</td><td style="padding:7px 11px">${escapeHtml(order.region.toUpperCase())}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Transaction</td><td style="padding:7px 11px">${escapeHtml(order.reloadlyTransactionId ?? "aucune")}${order.reloadlyStatus ? ` (${escapeHtml(order.reloadlyStatus)})` : ""}</td></tr>
      </table>
      <p style="font-size:14px;background:#fff6e5;border:1px solid #f0d9a8;border-radius:12px;padding:12px 14px;margin:18px 0">
        <strong>Motif :</strong> ${escapeHtml(reason)}
      </p>
      <p style="margin:22px 0 0">
        <a href="${escapeHtml(adminUrl)}" style="display:inline-block;background:#C6A664;color:#111;font-weight:700;padding:12px 22px;border-radius:999px;text-decoration:none">Ouvrir les commandes digitales</a>
      </p>
    </div>`;

  const result = await sendEmail({ to, subject, text, html });
  return {
    ok: result.ok,
    provider: result.provider,
    error: result.error,
    providerRefused: result.providerRefused,
  };
}

/** Alerte interne : une carte téléphonique attend une vérification humaine. */
export async function sendPhoneCardReviewNotice(
  order: DigitalOrder,
  operator: string,
  cardValueLyd: string,
  siteName: string,
  siteUrl: string,
  siteEmail?: string,
): Promise<DigitalEmailResult> {
  const to = adminRecipient(siteEmail);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent", providerRefused: false };
  const adminUrl = siteLink(siteUrl, "/admin/digital/orders");
  const subject = `📱 Carte téléphonique à vérifier — ${order.ref}`;
  const text = [
    "Une nouvelle carte téléphonique attend votre vérification.",
    "",
    `Commande : ${order.ref}`,
    `Produit : ${order.productTitle} — ${order.denominationLabel} × ${order.quantity}`,
    `Client : ${order.recipientName || "—"} <${order.recipientEmail}>`,
    `Téléphone : ${order.recipientPhone || "—"}`,
    `Opérateur : ${operator}`,
    `Valeur déclarée : ${cardValueLyd} LYD`,
    "",
    "Le code n'est volontairement pas inclus dans cet e-mail. Connectez-vous à l'admin pour le consulter.",
    "Vérifiez que le crédit est réellement reçu avant d'accepter, puis livrez le code cadeau manuellement.",
    `Vérifier : ${adminUrl}`,
  ].join("\n");
  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1e">
      <div style="font-size:13px;letter-spacing:.12em;color:#C6A664;font-weight:700">${escapeHtml(siteName.toUpperCase())} — VÉRIFICATION MANUELLE</div>
      <h1 style="font-size:21px;font-weight:900">Carte téléphonique reçue 📱</h1>
      <p style="color:#666;font-size:14px">Le crédit n'est pas encore accepté et aucune livraison n'a été déclenchée.</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Commande</td><td style="padding:7px 11px">${escapeHtml(order.ref)}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Produit</td><td style="padding:7px 11px">${escapeHtml(order.productTitle)} — ${escapeHtml(order.denominationLabel)} × ${order.quantity}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Client</td><td style="padding:7px 11px">${escapeHtml(order.recipientName || "—")} · ${escapeHtml(order.recipientEmail)}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Téléphone</td><td style="padding:7px 11px">${escapeHtml(order.recipientPhone || "—")}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Carte</td><td style="padding:7px 11px">${escapeHtml(operator)} · ${escapeHtml(cardValueLyd)} LYD</td></tr>
      </table>
      <p style="font-size:13px;color:#666">Pour des raisons de sécurité, le code n'est pas envoyé par e-mail. Consultez-le dans l'administration, vérifiez le crédit, puis acceptez ou refusez la carte.</p>
      <p><a href="${escapeHtml(adminUrl)}" style="display:inline-block;background:#C6A664;color:#111;font-weight:700;padding:12px 22px;border-radius:999px;text-decoration:none">Vérifier la carte</a></p>
    </div>`;
  const result = await sendEmail({ to, subject, text, html });
  return {
    ok: result.ok,
    provider: result.provider,
    error: result.error,
    providerRefused: result.providerRefused,
  };
}

/**
 * E-mail à l'ADMIN : un client demande à utiliser son solde sur une commande.
 *
 * L'argent ne bouge pas tant que l'admin n'a pas validé — cet e-mail existe
 * pour que la demande ne reste pas invisible dans l'écran des soldes.
 */
export async function sendCreditUseRequestNotice(input: {
  orderRef: string;
  amountLyd: string;
  balanceLyd: string;
  clientName?: string | null;
  clientEmail?: string | null;
  clientPhone?: string | null;
  productTitle?: string | null;
  clientNote?: string | null;
  siteName: string;
  siteUrl: string;
  siteEmail?: string;
}): Promise<DigitalEmailResult> {
  const to = adminRecipient(input.siteEmail);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent", providerRefused: false };
  const adminUrl = siteLink(input.siteUrl, "/admin/soldes");
  const subject = `💳 Demande d’utilisation de solde — ${input.orderRef}`;
  const text = [
    "Un client demande à utiliser son solde sur une commande.",
    "",
    `Commande : ${input.orderRef}`,
    `Produit : ${input.productTitle ?? "—"}`,
    `Client : ${input.clientName || "—"} <${input.clientEmail || "—"}>`,
    `Téléphone : ${input.clientPhone || "—"}`,
    `Montant demandé : ${input.amountLyd} LYD`,
    `Solde actuel : ${input.balanceLyd} LYD`,
    input.clientNote ? `Message du client : ${input.clientNote}` : "",
    "",
    "Rien n'a été débité. Validez ou refusez la demande dans l'administration.",
    `Traiter la demande : ${adminUrl}`,
  ]
    .filter(Boolean)
    .join("\n");
  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1e">
      <div style="font-size:13px;letter-spacing:.12em;color:#C6A664;font-weight:700">${escapeHtml(input.siteName.toUpperCase())} — SOLDE CLIENT</div>
      <h1 style="font-size:21px;font-weight:900">Demande d’utilisation de solde 💳</h1>
      <p style="color:#666;font-size:14px">Aucun montant n'a été débité : la demande attend votre validation.</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Commande</td><td style="padding:7px 11px">${escapeHtml(input.orderRef)}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Produit</td><td style="padding:7px 11px">${escapeHtml(input.productTitle ?? "—")}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Client</td><td style="padding:7px 11px">${escapeHtml(input.clientName || "—")} · ${escapeHtml(input.clientEmail || "—")}</td></tr>
        <tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Montant demandé</td><td style="padding:7px 11px"><strong>${escapeHtml(input.amountLyd)} LYD</strong> (solde : ${escapeHtml(input.balanceLyd)} LYD)</td></tr>
        ${
          input.clientNote
            ? `<tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">Message</td><td style="padding:7px 11px">${escapeHtml(input.clientNote)}</td></tr>`
            : ""
        }
      </table>
      <p><a href="${escapeHtml(adminUrl)}" style="display:inline-block;background:#C6A664;color:#111;font-weight:700;padding:12px 22px;border-radius:999px;text-decoration:none">Traiter la demande</a></p>
    </div>`;
  const result = await sendEmail({ to, subject, text, html });
  return {
    ok: result.ok,
    provider: result.provider,
    error: result.error,
    providerRefused: result.providerRefused,
  };
}

/**
 * E-mail au CLIENT : « paiement reçu, code en cours d'émission ».
 *
 * ⚠️ Pourquoi cet e-mail existe. Un achat chez le fournisseur peut rester
 * plusieurs minutes — parfois plusieurs heures — en `processing` (la carte est
 * fabriquée, le code pas encore disponible). Sans message intermédiaire, le
 * client qui vient de payer ne reçoit RIEN : ni code, ni confirmation. Cas
 * réel (29/10/2026) : payé à 00:14, code jamais envoyé, aucune nouvelle
 * pendant plus d'une heure. Cet e-mail coupe court à l'angoisse et donne la
 * référence à citer si le client écrit.
 */
export async function sendDigitalCodePendingEmail(
  order: DigitalOrder,
  siteName: string,
  siteUrl: string,
  siteEmail?: string,
  /**
   * Lien « recevoir aussi le code sur Telegram » (canal additionnel).
   * Optionnel et en dernier : les appelants existants sont inchangés.
   */
  telegramUrl?: string | null,
): Promise<DigitalEmailResult> {
  const to = emailAddressFrom(order.recipientEmail ?? undefined);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent" };

  const support = emailAddressFrom(siteEmail) || emailAddressFrom(process.env.EMAIL_FROM);
  const subject = `⏳ Paiement reçu — ${order.productTitle} — ${order.ref}`;

  const text = [
    `Merci pour votre commande chez ${siteName} !`,
    ``,
    `Votre paiement est confirmé. Le code est en cours d'émission chez notre fournisseur.`,
    ``,
    `Produit : ${order.productTitle} — ${order.denominationLabel}`,
    `Quantité : ${order.quantity}`,
    `Montant réglé : ${decimal(order.totalUsd)} USD`,
    `Commande : ${order.ref}`,
    ``,
    `Dès que le code est disponible, vous recevez un second e-mail qui le contient.`,
    `Aucune action n'est nécessaire de votre part.`,
    ``,
    ...((telegramUrl ?? "").trim()
      ? [
          ``,
          `En plus de l'e-mail, vous pouvez recevoir le code sur Telegram :`,
          (telegramUrl ?? "").trim(),
        ]
      : []),
    ``,
    support ? `Une question ? Écrivez à ${support} en citant la référence ${order.ref}.` : "",
    `Suivi de commande : ${siteLink(siteUrl, "/codes/commande")}`,
    `${siteName} — ${siteUrl}`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1e">
      <div style="font-size:13px;letter-spacing:.12em;color:#C6A664;font-weight:700">${escapeHtml(siteName.toUpperCase())} — BOUTIQUE DIGITALE</div>
      <h1 style="font-size:22px;font-weight:900;margin:8px 0 4px">Paiement reçu — code en cours ⏳</h1>
      <p style="color:#666;font-size:14px;margin:0 0 18px">
        ${escapeHtml(order.productTitle)} — ${escapeHtml(order.denominationLabel)}${order.quantity > 1 ? ` × ${order.quantity}` : ""}
      </p>
      <div style="border:1px solid #e7e1d3;border-radius:14px;background:#faf8f3;padding:14px 16px;margin:10px 0;font-size:14px">
        Votre paiement est confirmé. Le code est en cours d'émission chez notre fournisseur : vous le recevrez dans un second e-mail, généralement en quelques minutes.
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:16px">
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700;width:150px">Commande</td><td style="padding:6px 10px">${escapeHtml(order.ref)}</td></tr>
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700">Montant réglé</td><td style="padding:6px 10px">${escapeHtml(decimal(order.totalUsd))} USD</td></tr>
      </table>
      <p style="color:#666;font-size:13px;margin-top:16px">
        Aucune action n'est nécessaire. Suivi : <a href="${escapeHtml(siteLink(siteUrl, "/codes/commande"))}" style="color:#8A6D2F;font-weight:700">votre commande</a>.
      </p>
      ${
        (telegramUrl ?? "").trim()
          ? `<div style="border:1px solid #e7e1d3;border-radius:14px;padding:14px 16px;margin:16px 0 0;background:#fffdf8">
        <div style="font-size:13px;font-weight:700">Pas envie d'attendre l'e-mail ?</div>
        <p style="color:#666;font-size:12px;margin:6px 0 10px">
          Recevez le code directement sur Telegram dès qu'il est prêt — l'e-mail part aussi.
        </p>
        <a href="${escapeHtml((telegramUrl ?? "").trim())}" style="display:inline-block;background:#8A6D2F;color:#fff;text-decoration:none;font-weight:700;font-size:13px;padding:9px 16px;border-radius:10px">Recevoir sur Telegram</a>
      </div>`
          : ""
      }
      ${support ? `<p style="color:#666;font-size:13px">Une question ? Écrivez à <a href="mailto:${escapeHtml(support)}" style="color:#8A6D2F">${escapeHtml(support)}</a> en citant ${escapeHtml(order.ref)}.</p>` : ""}
      <p style="color:#999;font-size:12px;margin-top:24px">${escapeHtml(siteName)} — ${escapeHtml(siteUrl)}</p>
    </div>`;

  const result = await sendEmail({ to, subject, text, html });
  return { ok: result.ok, provider: result.provider, error: result.error };
}

/**
 * E-mail au CLIENT pour une RECHARGE de jeu livrée.
 *
 * Une recharge (`game_topup`) ne produit aucun code : le fournisseur crédite
 * directement le compte du joueur. Il n'y a donc rien à « envoyer » au client,
 * mais il doit recevoir une confirmation — sinon il croit que la commande est
 * bloquée. Les identifiants saisis à la caisse (player_id…) sont rappelés :
 * c'est ce qui lui permet de vérifier que le crédit est parti sur le bon
 * compte.
 */
export async function sendDigitalTopupDeliveredEmail(
  order: DigitalOrder,
  siteName: string,
  siteUrl: string,
  siteEmail?: string,
  /** Bloc de demande d'avis (voir `src/lib/review-emails.ts`), facultatif. */
  review?: { html: string; text: string[] } | null,
): Promise<DigitalEmailResult> {
  const to = emailAddressFrom(order.recipientEmail ?? undefined);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent" };

  const support = emailAddressFrom(siteEmail) || emailAddressFrom(process.env.EMAIL_FROM);
  const subject = `✅ Recharge créditée ${order.productTitle} — ${order.ref}`;

  // Champs acheteur mémorisés à la caisse (player_id, server_id, account_id…).
  const buyerFields = readBuyerFields(order);
  const fieldLines = buyerFields.map(([key, value]) => `${key} : ${value}`);
  const fieldRows = buyerFields
    .map(
      ([key, value]) =>
        `<tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700;width:150px">${escapeHtml(key)}</td><td style="padding:6px 10px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace">${escapeHtml(value)}</td></tr>`,
    )
    .join("");

  const text = [
    `Merci pour votre commande chez ${siteName} !`,
    ``,
    `Votre recharge a été créditée sur votre compte de jeu.`,
    ``,
    `Produit : ${order.productTitle} — ${order.denominationLabel}`,
    ...(order.platform ? [`Plateforme : ${order.platform}`] : []),
    `Quantité : ${order.quantity}`,
    `Montant réglé : ${decimal(order.totalUsd)} USD`,
    `Commande : ${order.ref}`,
    ``,
    ...(fieldLines.length > 0
      ? [`Compte crédité :`, ...fieldLines.map((line) => `  ${line}`), ``]
      : []),
    `Il n'y a aucun code à saisir : le crédit est appliqué directement au compte indiqué ci-dessus.`,
    `Si votre solde en jeu n'a pas changé d'ici quelques minutes, répondez à cet e-mail avec la référence de commande.`,
    ``,
    support ? `Une question ? Écrivez à ${support}.` : "",
    ...(review ? review.text : []),
    `${siteName} — ${siteUrl}`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1e">
      <div style="font-size:13px;letter-spacing:.12em;color:#C6A664;font-weight:700">${escapeHtml(siteName.toUpperCase())} — BOUTIQUE DIGITALE</div>
      <h1 style="font-size:22px;font-weight:900;margin:8px 0 4px">Votre recharge est créditée ✅</h1>
      <p style="color:#666;font-size:14px;margin:0 0 18px">
        ${escapeHtml(order.productTitle)} — ${escapeHtml(order.denominationLabel)}${order.quantity > 1 ? ` × ${order.quantity}` : ""}
      </p>
      <div style="border:1px solid #e7e1d3;border-radius:14px;background:#faf8f3;padding:14px 16px;margin:10px 0;font-size:14px">
        Aucun code n'est nécessaire : le crédit a été appliqué directement au compte de jeu indiqué ci-dessous.
      </div>
      ${
        fieldRows
          ? `<table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:12px">
              <tr><td colspan="2" style="padding:6px 10px;font-weight:900;font-size:12px;letter-spacing:.08em;color:#8A6D2F">COMPTE CRÉDITÉ</td></tr>
              ${fieldRows}
            </table>`
          : ""
      }
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:16px">
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700;width:150px">Commande</td><td style="padding:6px 10px">${escapeHtml(order.ref)}</td></tr>
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700">Montant</td><td style="padding:6px 10px">${escapeHtml(decimal(order.totalUsd))} USD</td></tr>
      </table>
      <p style="color:#666;font-size:13px;margin-top:16px">
        Si votre solde en jeu n'a pas changé d'ici quelques minutes, répondez à cet e-mail avec la référence de commande : nous vérifions le crédit chez le fournisseur.
        Suivi : <a href="${escapeHtml(siteLink(siteUrl, "/codes/commande"))}" style="color:#8A6D2F;font-weight:700">suivi de commande</a>.
      </p>
      ${support ? `<p style="color:#666;font-size:13px">Une question ? Écrivez à <a href="mailto:${escapeHtml(support)}" style="color:#8A6D2F">${escapeHtml(support)}</a>.</p>` : ""}
      ${review ? review.html : ""}
      <p style="color:#999;font-size:12px;margin-top:24px">${escapeHtml(siteName)} — ${escapeHtml(siteUrl)}</p>
    </div>`;

  const result = await sendEmail({ to, subject, text, html });
  return {
    ok: result.ok,
    provider: result.provider,
    error: result.error,
    providerRefused: result.providerRefused,
  };
}

/** Champs acheteur mémorisés sur la commande (player_id, server_id…). */
function readBuyerFields(order: DigitalOrder): [string, string][] {
  const payload = order.reloadlyResponse;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const fields = (payload as Record<string, unknown>).buyerFields;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return [];
  return Object.entries(fields as Record<string, unknown>)
    .filter(([, value]) => value != null && String(value).trim() !== "")
    .map(([key, value]) => [key, String(value)]);
}


/**
 * Confirme au client une commande livrée HORS du système (WhatsApp…).
 *
 * Le code n'est volontairement pas répété : il a déjà été transmis par un
 * autre canal. L'e-mail sert de trace écrite, donne la date et le lien de
 * suivi — sans lui, le client n'avait aucune preuve et la page de suivi
 * restait bloquée sur « code en cours de préparation ».
 */
export async function sendDigitalDeliveredOffPlatformEmail(
  order: DigitalOrder,
  input: {
    trackingUrl: string;
    channel: OffPlatformChannel;
    note?: string | null;
    siteName: string;
    siteUrl: string;
    siteEmail?: string;
    deliveredAtLabel?: string | null;
  },
): Promise<DigitalEmailResult> {
  const to = emailAddressFrom(order.recipientEmail ?? undefined);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent" };

  const support = emailAddressFrom(input.siteEmail) || emailAddressFrom(process.env.EMAIL_FROM);
  const content = offPlatformEmailContent({
    ref: order.ref,
    productTitle: order.productTitle,
    denominationLabel: order.denominationLabel,
    channel: input.channel,
    // La note est INTERNE : elle ne part jamais au client.
    note: null,
    trackingUrl: input.trackingUrl,
    siteName: input.siteName,
    siteUrl: input.siteUrl,
    supportEmail: support || null,
    deliveredAtLabel: input.deliveredAtLabel ?? null,
  });

  const result = await sendEmail({ to, subject: content.subject, text: content.text, html: content.html });
  return { ok: result.ok, provider: result.provider, error: result.error };
}

/**
 * Prévient le CLIENT qu'une carte de recharge a été vérifiée.
 *
 * Sans cet e-mail, il n'a que « paiement reçu » puis le silence : entre
 * l'acceptation de la carte et la remise du code, il croit que sa commande
 * est bloquée — c'est exactement la question qui revient le plus souvent.
 */
export async function sendPhoneCardApprovedEmail(
  order: DigitalOrder,
  siteName: string,
  siteUrl: string,
  siteEmail?: string,
): Promise<DigitalEmailResult> {
  const to = emailAddressFrom(order.recipientEmail ?? undefined);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent" };

  const support = emailAddressFrom(siteEmail) || emailAddressFrom(process.env.EMAIL_FROM);
  const subject = `✅ Carte vérifiée — commande ${order.ref} en préparation`;

  const text = [
    `Bonjour,`,
    ``,
    `Votre paiement par carte de recharge a été vérifié et accepté.`,
    ``,
    `Produit : ${order.productTitle} — ${order.denominationLabel}`,
    `Commande : ${order.ref}`,
    `Montant : ${decimal(order.totalUsd)} USD`,
    ``,
    `Notre équipe prépare votre ${order.kind === "game_topup" ? "recharge" : "code"}. Vous recevrez un e-mail dès qu'il sera disponible — aucune action n'est nécessaire de votre côté.`,
    ``,
    `Délai habituel : quelques minutes pendant les heures d'ouverture.`,
    support ? `Une question ? Écrivez à ${support}.` : "",
    `${siteName} — ${siteUrl}`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1e">
      <div style="font-size:13px;letter-spacing:.12em;color:#C6A664;font-weight:700">${escapeHtml(siteName.toUpperCase())} — BOUTIQUE DIGITALE</div>
      <h1 style="font-size:22px;font-weight:900;margin:8px 0 4px">Carte vérifiée — merci ✅</h1>
      <p style="color:#666;font-size:14px;margin:0 0 18px">
        ${escapeHtml(order.productTitle)} — ${escapeHtml(order.denominationLabel)}${order.quantity > 1 ? ` × ${order.quantity}` : ""}
      </p>
      <div style="border:1px solid #e7e1d3;border-radius:14px;background:#faf8f3;padding:14px 16px;margin:10px 0;font-size:14px">
        Votre paiement par carte de recharge a été <strong>vérifié et accepté</strong>.
        Nous préparons votre ${order.kind === "game_topup" ? "recharge" : "code"} : vous recevrez un e-mail dès qu'il sera prêt.
        Aucune action n'est nécessaire de votre côté.
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:16px">
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700;width:150px">Commande</td><td style="padding:6px 10px">${escapeHtml(order.ref)}</td></tr>
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700">Montant</td><td style="padding:6px 10px">${escapeHtml(decimal(order.totalUsd))} USD</td></tr>
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700">Délai habituel</td><td style="padding:6px 10px">quelques minutes pendant les heures d'ouverture</td></tr>
      </table>
      <p style="color:#666;font-size:13px;margin-top:16px">
        Suivi : <a href="${escapeHtml(siteLink(siteUrl, "/codes/commande"))}" style="color:#8A6D2F;font-weight:700">votre commande</a>.
      </p>
      ${support ? `<p style="color:#666;font-size:13px">Une question ? Écrivez à <a href="mailto:${escapeHtml(support)}" style="color:#8A6D2F">${escapeHtml(support)}</a>.</p>` : ""}
      <p style="color:#999;font-size:12px;margin-top:24px">${escapeHtml(siteName)} — ${escapeHtml(siteUrl)}</p>
    </div>`;

  const result = await sendEmail({ to, subject, text, html });
  return { ok: result.ok, provider: result.provider, error: result.error };
}

/* ---------------------------- Paiements manuels --------------------------- */
// Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna : le client a envoyé l'argent lui-même puis
// déclaré sa preuve. Ces deux e-mails ne contiennent AUCUN secret (pas de
// code cadeau) — seulement ce qu'il faut pour vérifier la réception.

/**
 * Alerte ADMIN : un paiement manuel attend une vérification humaine.
 *
 * Le corps contient la preuve déclarée (titulaire, compte expéditeur,
 * identifiant de transaction) pour que l'administrateur puisse la confronter
 * à son relevé Skrill / Neteller / Airtm / D17 / Volet / WebMoney / Kashy / IZI Zitouna sans ouvrir l'admin.
 */
/** Champs minimaux : une commande de projet web n'a pas de fiche digitale. */
export interface ManualPaymentNoticeOrder {
  ref: string;
  productTitle: string;
  denominationLabel?: string;
  quantity?: number;
  recipientName?: string | null;
  recipientEmail?: string | null;
  recipientPhone?: string | null;
  /** Montant dû en USD (facultatif : absent pour un abonnement déjà chiffré). */
  totalUsd?: string | null;
}

export async function sendManualPaymentReviewNotice(
  order: ManualPaymentNoticeOrder,
  payment: {
    method: string;
    targetAccount: string;
    targetBeneficiary: string | null;
    senderName: string;
    senderAccount: string;
    transactionRef: string;
    note: string | null;
    quote: {
      payAmount: number;
      payCurrency: string;
      amountUsd: number;
      payRate: number;
      feePercent: number;
    };
  },
  siteName: string,
  siteUrl: string,
  siteEmail?: string,
): Promise<DigitalEmailResult> {
  const to = adminRecipient(siteEmail);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent", providerRefused: false };
  const adminUrl = siteLink(siteUrl, "/admin/paiements-manuels");
  const methodLabel =
    MANUAL_PAYMENT_METHOD_LABELS[
      payment.method as keyof typeof MANUAL_PAYMENT_METHOD_LABELS
    ] ?? payment.method;
  const amount = `${payment.quote.payAmount.toFixed(2)} ${payment.quote.payCurrency}`;
  const subject = `💳 Paiement ${methodLabel} à vérifier — ${order.ref}`;

  const rows: [string, string][] = [
    ["Commande", order.ref],
    [
      "Produit",
      `${order.productTitle}${order.denominationLabel ? ` — ${order.denominationLabel}` : ""}${
        (order.quantity ?? 1) > 1 ? ` × ${order.quantity}` : ""
      }`,
    ],
    ["Client", `${order.recipientName || "—"} · ${order.recipientEmail || "—"}`],
    ["Téléphone", order.recipientPhone || "—"],
    ["Moyen", methodLabel],
    ["À envoyer", `${amount} (commande ${payment.quote.amountUsd.toFixed(2)} USD)`],
    ["Taux appliqué", `1 USD = ${payment.quote.payRate} ${payment.quote.payCurrency}${payment.quote.feePercent ? ` · majoration ${payment.quote.feePercent} %` : ""}`],
    ["Compte à créditer", payment.targetAccount + (payment.targetBeneficiary ? ` (${payment.targetBeneficiary})` : "")],
    ["Titulaire expéditeur", payment.senderName],
    ["Compte expéditeur", payment.senderAccount],
    ["Identifiant transaction", payment.transactionRef],
    ...(payment.note ? ([["Note client", payment.note]] as [string, string][]) : []),
  ];

  const text = [
    "Un paiement manuel attend votre vérification.",
    "",
    ...rows.map(([label, value]) => `${label} : ${value}`),
    "",
    "Vérifiez que le montant a réellement été reçu (relevé du compte) avant d'accepter.",
    "Aucun code n'est livré et aucune commande n'est marquée payée avant votre acceptation.",
    `Vérifier : ${adminUrl}`,
  ].join("\n");

  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1e">
      <div style="font-size:13px;letter-spacing:.12em;color:#C6A664;font-weight:700">${escapeHtml(siteName.toUpperCase())} — VÉRIFICATION MANUELLE</div>
      <h1 style="font-size:21px;font-weight:900">Paiement ${escapeHtml(methodLabel)} reçu 💳</h1>
      <p style="color:#666;font-size:14px">Rien n'est encore accepté : la commande n'est pas marquée payée et aucune livraison n'a été déclenchée.</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        ${rows
          .map(
            ([label, value]) =>
              `<tr><td style="padding:7px 11px;background:#f6f3ec;font-weight:700">${escapeHtml(label)}</td><td style="padding:7px 11px">${escapeHtml(value)}</td></tr>`,
          )
          .join("")}
      </table>
      <p style="font-size:13px;color:#666">Confrontez ces informations à votre relevé, puis acceptez ou refusez le paiement dans l'administration.</p>
      <p><a href="${escapeHtml(adminUrl)}" style="display:inline-block;background:#C6A664;color:#111;font-weight:700;padding:12px 22px;border-radius:999px;text-decoration:none">Vérifier le paiement</a></p>
    </div>`;

  const result = await sendEmail({ to, subject, text, html });
  return {
    ok: result.ok,
    provider: result.provider,
    error: result.error,
    providerRefused: result.providerRefused,
  };
}

/**
 * Prévient le CLIENT que son paiement manuel a été vérifié et accepté.
 * Même raison d'être que l'e-mail équivalent des cartes téléphoniques :
 * sans lui, le client reste dans le silence entre l'envoi et la livraison.
 */
export async function sendManualPaymentApprovedEmail(
  order: ManualPaymentNoticeOrder,
  method: string,
  siteName: string,
  siteUrl: string,
  siteEmail?: string,
): Promise<DigitalEmailResult> {
  const to = emailAddressFrom(order.recipientEmail ?? undefined);
  if (!to) return { ok: false, provider: "none", error: "destinataire absent" };

  const support = emailAddressFrom(siteEmail) || emailAddressFrom(process.env.EMAIL_FROM);
  const methodLabel =
    MANUAL_PAYMENT_METHOD_LABELS[method as keyof typeof MANUAL_PAYMENT_METHOD_LABELS] ?? method;
  const subject = `✅ Paiement ${methodLabel} vérifié — ${order.ref}`;
  const amount = order.totalUsd
    ? `${decimal(order.totalUsd)} USD`
    : null;
  const isCode = Boolean(order.denominationLabel);

  const text = [
    "Bonjour,",
    "",
    `Votre paiement ${methodLabel} a été vérifié et accepté.`,
    "",
    `Produit : ${order.productTitle}${order.denominationLabel ? ` — ${order.denominationLabel}` : ""}`,
    `Commande : ${order.ref}`,
    ...(amount ? [`Montant : ${amount}`] : []),
    "",
    isCode
      ? "Notre équipe prépare votre commande. Vous recevrez un e-mail dès qu'elle sera disponible — aucune action n'est nécessaire de votre côté."
      : "Votre accès est ouvert : aucune action n'est nécessaire de votre côté.",
    "",
    support ? `Une question ? Écrivez à ${support}.` : "",
    `${siteName} — ${siteUrl}`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1e">
      <div style="font-size:13px;letter-spacing:.12em;color:#C6A664;font-weight:700">${escapeHtml(siteName.toUpperCase())}</div>
      <h1 style="font-size:22px;font-weight:900;margin:8px 0 4px">Paiement ${escapeHtml(methodLabel)} vérifié ✅</h1>
      <p style="color:#666;font-size:14px;margin:0 0 18px">
        ${escapeHtml(order.productTitle)}${order.denominationLabel ? ` — ${escapeHtml(order.denominationLabel)}` : ""}${
          (order.quantity ?? 1) > 1 ? ` × ${order.quantity}` : ""
        }
      </p>
      <div style="border:1px solid #e7e1d3;border-radius:14px;background:#faf8f3;padding:14px 16px;margin:10px 0;font-size:14px">
        Votre paiement ${escapeHtml(methodLabel)} a été <strong>vérifié et accepté</strong>.
        ${isCode
          ? "Nous préparons votre commande : vous recevrez un e-mail dès qu'elle sera prête."
          : "Votre accès est ouvert."}
        Aucune action n'est nécessaire de votre côté.
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:16px">
        <tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700;width:150px">Commande</td><td style="padding:6px 10px">${escapeHtml(order.ref)}</td></tr>
        ${amount ? `<tr><td style="padding:6px 10px;background:#f6f3ec;font-weight:700">Montant</td><td style="padding:6px 10px">${escapeHtml(amount)}</td></tr>` : ""}
      </table>
      <p style="color:#666;font-size:13px;margin-top:16px">
        Suivi : <a href="${escapeHtml(siteLink(siteUrl, isCode ? "/codes/commande" : "/abonnements/suivi"))}" style="color:#8A6D2F;font-weight:700">votre espace</a>.
      </p>
      ${support ? `<p style="color:#666;font-size:13px">Une question ? Écrivez à <a href="mailto:${escapeHtml(support)}" style="color:#8A6D2F">${escapeHtml(support)}</a>.</p>` : ""}
      <p style="color:#999;font-size:12px;margin-top:24px">${escapeHtml(siteName)} — ${escapeHtml(siteUrl)}</p>
    </div>`;

  const result = await sendEmail({ to, subject, text, html });
  return { ok: result.ok, provider: result.provider, error: result.error };
}
