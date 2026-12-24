"use client";

import { useMemo, useState } from "react";
import { MessageCircle, Minus, Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useSiteConfig } from "@/components/site-provider";
import { Price } from "@/components/price";
import {
  buildEmergencyWhatsAppMessage,
  buildEmergencyWhatsAppUrl,
  clampEmergencyQuantity,
  emergencyMaxQuantity,
  emergencyMinQuantity,
  emergencyOrderTotalUsd,
  emergencyOrderableDenominations,
  validateEmergencyQuantity,
  type EmergencyOrderLine,
} from "@/lib/emergency-static-core";
import { denominationLabel, regionLabel, type DigitalProduct } from "@/lib/digital-types";

/**
 * Panneau de commande MANUELLE du mode statique de secours.
 *
 * Rendu uniquement quand le serveur active `NOKHBA_EMERGENCY_STATIC_MODE` :
 * aucun appel API, aucune caisse automatique — le client compose son
 * récapitulatif (montant, quantité, prix, total calculés ici) puis l'envoie
 * au numéro WhatsApp officiel déjà configuré dans `siteConfig`. Si ce
 * numéro est inexploitable, le panneau affiche le récapitulatif à copier
 * au lieu d'un lien cassé. Le texte dit clairement que la demande n'est
 * ni enregistrée ni confirmée automatiquement.
 */
export function EmergencyOrderPanel({
  product,
  displayName,
  generatedAt,
}: {
  product: DigitalProduct;
  displayName: string;
  generatedAt?: string | null;
}) {
  const siteConfig = useSiteConfig();
  const { locale } = useI18n();
  const ar = locale === "ar";
  // Commandable UNIQUEMENT si la fiche est `available` ET le montant est
  // marqué disponible au snapshot (noyau pur partagé avec les tests).
  // Une fiche `coming_soon` — même avec des montants marqués disponibles
  // dans la copie locale — n'ouvre aucune commande : demande de
  // renseignement uniquement, sans prix présenté comme commandable.
  // La disponibilité fournisseur en temps réel n'est jamais affirmée.
  const orderable = useMemo(
    () => emergencyOrderableDenominations(product),
    [product],
  );
  const [denominationId, setDenominationId] = useState<string>(orderable[0]?.id ?? "");
  const selected =
    orderable.find((denomination) => denomination.id === denominationId) ?? orderable[0] ?? null;
  const [quantity, setQuantity] = useState<number>(() =>
    selected ? emergencyMinQuantity(selected) : 1,
  );
  const [note, setNote] = useState("");

  const dated =
    generatedAt && !Number.isNaN(Date.parse(generatedAt))
      ? new Date(generatedAt).toLocaleDateString(ar ? "ar" : "en", {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : null;

  if (!selected) {
    const message = buildEmergencyWhatsAppMessage({
      locale: ar ? "ar" : "en",
      lines: [],
      enquiryProductTitle: displayName,
      note,
    });
    const url = buildEmergencyWhatsAppUrl(siteConfig.whatsapp, message);
    return (
      <div data-testid="emergency-order-panel" className="mt-5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--secondary)]/40 p-4">
        <p className="text-[11px] font-black uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
          {ar ? "طلب يدوي — وضع الطوارئ" : "Manual order — emergency mode"}
        </p>
        <p className="mt-3 text-[13px] leading-6 text-[var(--muted-foreground)]">
          {product.status === "coming_soon"
            ? ar
              ? "هذا المنتج غير مفتوح للطلب بعد. أرسل طلب استفسار عبر واتساب وسيرد المالك يدوياً — لا يُعرض أي مبلغ كقابل للطلب."
              : "This product is not open for ordering yet. Send an enquiry via WhatsApp and the owner will reply manually — no amount is presented as orderable."
            : ar
              ? "لا يمكن تأكيد توفر المبالغ من هذه النسخة المحلية. أرسل طلب تحقق عبر واتساب وسيؤكد المالك التوفر وطريقة الدفع والتسليم يدوياً."
              : "Availability cannot be confirmed from this local copy. Send an enquiry via WhatsApp and the owner will confirm availability, payment and delivery manually."}
        </p>
        <label className="mt-4 block text-[12px] font-bold text-[var(--muted-foreground)]" htmlFor="emergency-note">
          {ar ? "ملاحظة (اختياري)" : "Note (optional)"}
        </label>
        <input
          id="emergency-note"
          data-testid="emergency-note-input"
          value={note}
          maxLength={200}
          onChange={(event) => setNote(event.target.value)}
          className="mt-1.5 h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm"
          placeholder={ar ? "مثال: معرّف اللاعب أو تفاصيل إضافية" : "e.g. Player ID or extra details"}
        />
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="emergency-whatsapp-link"
            className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#1fa855] text-sm font-black text-white shadow-sm"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {ar ? "السؤال عبر واتساب" : "Ask via WhatsApp"}
          </a>
        ) : (
          <EmergencyFallbackSummary
            message={message}
            phone={siteConfig.phone}
            ar={ar}
            testId="emergency-fallback-summary"
          />
        )}
      </div>
    );
  }

  const validation = validateEmergencyQuantity(quantity, selected);
  const line: EmergencyOrderLine = {
    productTitle: displayName,
    denominationLabel: denominationLabel(selected, locale),
    faceValue: selected.faceValue,
    region: regionLabel(selected.region, locale),
    unitPriceUsd: selected.priceUsd,
    quantity: validation.ok ? validation.quantity : clampEmergencyQuantity(quantity, selected),
  };
  const total = emergencyOrderTotalUsd([line]);
  const message = buildEmergencyWhatsAppMessage({
    locale: ar ? "ar" : "en",
    lines: [line],
    note,
  });
  const whatsappUrl = buildEmergencyWhatsAppUrl(siteConfig.whatsapp, message);
  const minQuantity = emergencyMinQuantity(selected);
  const maxQuantity = emergencyMaxQuantity(selected);

  return (
    <div
      data-testid="emergency-order-panel"
      className="mt-5 rounded-[var(--radius-md)] border border-amber-500/40 bg-amber-500/10 p-4"
    >
      <p className="text-[11px] font-black uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
        {ar ? "طلب يدوي — وضع الطوارئ" : "Manual order — emergency mode"}
      </p>
      <p className="mt-2 text-[12.5px] leading-6 text-[var(--muted-foreground)]">
        {ar
          ? "اختر المبلغ والكمية ثم أرسل الطلب عبر واتساب. سيؤكد المالك التوفر وطريقة الدفع اليدوي وتسليم الرمز يدوياً — لا يتم تسجيل أو تأكيد أي طلب تلقائياً."
          : "Choose the amount and quantity, then send the order via WhatsApp. The owner will confirm availability, the manual payment method and code delivery manually — nothing is registered or confirmed automatically."}
        {dated ? (
          <>
            {" "}
            {ar ? "قائمة الأسعار محدثة في " : "Price list last updated on "}
            <span dir={ar ? undefined : "ltr"}>{dated}</span>.
          </>
        ) : null}
      </p>

      <label className="mt-4 block text-[12px] font-bold text-[var(--muted-foreground)]" htmlFor="emergency-denomination">
        {ar ? "المبلغ" : "Amount"}
      </label>
      <select
        id="emergency-denomination"
        data-testid="emergency-denomination-select"
        value={selected.id}
        onChange={(event) => {
          setDenominationId(event.target.value);
          const next = orderable.find((denomination) => denomination.id === event.target.value);
          if (next) setQuantity((current) => clampEmergencyQuantity(current, next));
        }}
        className="mt-1.5 h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm font-bold"
      >
        {orderable.map((denomination) => (
          <option key={denomination.id} value={denomination.id}>
            {denominationLabel(denomination, locale)} · {regionLabel(denomination.region, locale)} —{" "}
            {denomination.priceUsd.toFixed(2)} $
          </option>
        ))}
      </select>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <label className="block text-[12px] font-bold text-[var(--muted-foreground)]" htmlFor="emergency-quantity">
            {ar ? "الكمية" : "Quantity"}
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <button
              type="button"
              aria-label={ar ? "إنقاص الكمية" : "Decrease quantity"}
              disabled={quantity <= minQuantity}
              onClick={() => setQuantity((current) => clampEmergencyQuantity(current - 1, selected))}
              className="grid h-11 w-11 place-items-center rounded-full border border-[var(--border)] bg-[var(--card)] disabled:opacity-40"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <input
              id="emergency-quantity"
              data-testid="emergency-quantity-input"
              type="number"
              inputMode="numeric"
              min={minQuantity}
              max={maxQuantity}
              value={quantity}
              onChange={(event) => setQuantity(Number(event.target.value))}
              aria-invalid={!validation.ok}
              className="h-11 w-20 rounded-xl border border-[var(--border)] bg-[var(--card)] px-2 text-center text-sm font-black"
            />
            <button
              type="button"
              aria-label={ar ? "زيادة الكمية" : "Increase quantity"}
              disabled={quantity >= maxQuantity}
              onClick={() => setQuantity((current) => clampEmergencyQuantity(current + 1, selected))}
              className="grid h-11 w-11 place-items-center rounded-full border border-[var(--border)] bg-[var(--card)] disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {(minQuantity > 1 || maxQuantity < 99) && (
            <p className="mt-1.5 text-[11px] font-bold text-[var(--muted-foreground)]">
              {ar
                ? `الحد الأدنى ${minQuantity} · الحد الأقصى ${maxQuantity}`
                : `Minimum ${minQuantity} · Maximum ${maxQuantity}`}
            </p>
          )}
          {!validation.ok && (
            <p role="alert" className="mt-1.5 text-[11px] font-bold text-red-600 dark:text-red-400">
              {ar
                ? `كمية غير صالحة: بين ${minQuantity} و${maxQuantity}.`
                : `Invalid quantity: between ${minQuantity} and ${maxQuantity}.`}
            </p>
          )}
        </div>
        <p className="text-end">
          <span className="block text-[11px] font-black uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
            {ar ? "المجموع" : "Total"}
          </span>
          <span className="text-[18px] font-black text-[var(--accent)]">
            <Price usd={total} />
          </span>
        </p>
      </div>

      <label className="mt-4 block text-[12px] font-bold text-[var(--muted-foreground)]" htmlFor="emergency-note-order">
        {ar ? "ملاحظة (اختياري)" : "Note (optional)"}
      </label>
      <input
        id="emergency-note-order"
        data-testid="emergency-note-input"
        value={note}
        maxLength={200}
        onChange={(event) => setNote(event.target.value)}
        className="mt-1.5 h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm"
        placeholder={
          product.kind === "game_topup"
            ? ar
              ? "مثال: معرّف اللاعب (Player ID)"
              : "e.g. Player ID"
            : ar
              ? "أي تفاصيل إضافية"
              : "Any detail you need"
        }
      />

      {whatsappUrl ? (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="emergency-whatsapp-link"
          className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#1fa855] text-sm font-black text-white shadow-sm"
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          {ar ? "إرسال الطلب عبر واتساب" : "Send order via WhatsApp"}
        </a>
      ) : (
        <EmergencyFallbackSummary
          message={message}
          phone={siteConfig.phone}
          ar={ar}
          testId="emergency-fallback-summary"
        />
      )}
      <p className="mt-3 text-center text-[11px] leading-5 text-[var(--muted-foreground)]">
        {ar
          ? "الدفع يدوي فقط، وتسليم الرمز يدوي من قِبل المالك. إرسال رسالة واتساب لا يعني تأكيد الطلب."
          : "Manual payment only; the owner delivers the code manually. Sending a WhatsApp message does not confirm the order."}
      </p>
    </div>
  );
}

/**
 * Repli explicite quand le numéro WhatsApp configuré est inexploitable :
 * le récapitulatif reste lisible et copiable, jamais de lien cassé ni de
 * fausse confirmation.
 */
function EmergencyFallbackSummary({
  message,
  phone,
  ar,
  testId,
}: {
  message: string;
  phone: string;
  ar: boolean;
  testId: string;
}) {
  return (
    <div className="mt-4" data-testid={testId}>
      <p className="text-[12.5px] leading-6 text-[var(--muted-foreground)]">
        {ar
          ? "رابط واتساب غير متاح حالياً. انسخ الطلب التالي وأرسله إلى الرقم الرسمي"
          : "WhatsApp link is currently unavailable. Copy the summary below and send it to the official number"}{" "}
        <span dir="ltr" className="font-bold text-[var(--foreground)]">{phone}</span>
        {ar ? "." : "."}
      </p>
      <textarea
        readOnly
        value={message}
        rows={6}
        aria-label={ar ? "ملخص الطلب للنسخ" : "Order summary to copy"}
        className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 text-[12px] leading-5"
      />
    </div>
  );
}
