"use client";

import React, { useState } from "react";
import type { OrderLineItem, Product, StoreSettings } from "@/db/schema";
import { normalizePhoneDigits, saveLocalOrder } from "@/lib/local-orders";
import { UI_TEXT, formatPrice, type Language, type ThemeConfig } from "@/lib/i18n-themes";
import { WhatsAppOrderPanel } from "@/components/WhatsAppOrderPanel";
import { ProductImage } from "@/components/ProductImage";
import {
  X,
  Trash2,
  CheckCircle2,
  ArrowRight,
  Plus,
  Minus,
  ShoppingBag,
  MessageCircle,
  Layers,
  Sparkles,
  Copy,
  Check,
} from "lucide-react";

export interface CartItem {
  product: Product;
  quantity: number;
}

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartItem[];
  onUpdateQty: (productId: number, newQty: number) => void;
  /** Applies "+1"/"−1" on the freshest cart (never loses a fast click). */
  onAdjustQty?: (productId: number, delta: number) => void;
  onRemoveItem: (productId: number) => void;
  onClearCart: () => void;
  settings: StoreSettings | null;
  lang: Language;
  theme: ThemeConfig;
  currencySymbol: string;
  onTrackOrder?: (orderNumber: string, phone: string) => void;
}

interface CreatedOrder {
  orderNumber: string;
  phone: string;
}

export function CartDrawer({
  isOpen,
  onClose,
  cart,
  onUpdateQty,
  onAdjustQty,
  onRemoveItem,
  onClearCart,
  settings,
  lang,
  theme,
  currencySymbol,
  onTrackOrder,
}: CartDrawerProps) {
  const t = UI_TEXT[lang];
  // Signature of the current basket. It changes as soon as an item, a quantity
  // or the basket itself changes, which signals a brand-new shopping round.
  const cartSignature = cart
    .map((item) => `${item.product.id}:${item.quantity}`)
    .join("|");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerNotes, setCustomerNotes] = useState("");
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [showWaPanel, setShowWaPanel] = useState(false);
  const [waPanelMessage, setWaPanelMessage] = useState("");
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [createdOrder, setCreatedOrder] = useState<CreatedOrder | null>(null);
  const [signatureAtLastOrder, setSignatureAtLastOrder] =
    useState(cartSignature);

  // Any cart change starts a new order: drop the previous confirmation and the
  // previous error, otherwise an old confirmation could resurface (and block a
  // new order) when the cart is emptied and then filled again with the same
  // items. Adjusting the state while rendering is the pattern recommended by
  // React for resetting state on a change instead of a cascading effect.
  if (signatureAtLastOrder !== cartSignature) {
    setSignatureAtLastOrder(cartSignature);
    setCreatedOrder(null);
    setOrderError("");
  }

  if (!isOpen) return null;

  const lineCalculations = cart.map((item) => {
    const isWholesale = item.quantity >= item.product.wholesaleMinQty;
    const unitPrice = isWholesale
      ? Number(item.product.wholesalePrice)
      : Number(item.product.price);
    const retailBaseline =
      item.product.originalPrice &&
      item.product.originalPrice > item.product.price
        ? Number(item.product.originalPrice)
        : Number(item.product.price);

    const lineTotal = unitPrice * item.quantity;
    const lineSavings = Math.max(
      0,
      (retailBaseline - unitPrice) * item.quantity
    );

    return {
      ...item,
      isWholesale,
      unitPrice,
      lineTotal,
      lineSavings,
    };
  });

  const grandTotal = lineCalculations.reduce(
    (acc, item) => acc + item.lineTotal,
    0
  );
  const totalSavings = lineCalculations.reduce(
    (acc, item) => acc + item.lineSavings,
    0
  );
  const totalUnits = lineCalculations.reduce(
    (acc, item) => acc + item.quantity,
    0
  );

  const buildWhatsAppMessage = (
    orderNumber = "",
    orderSnapshot?: { items: OrderLineItem[]; total: number }
  ) => {
    const storeTitle = settings
      ? lang === "ar"
        ? settings.storeNameAr
        : settings.storeNameEn
      : lang === "ar"
        ? "شركة المنهج للقرطاسية"
        : "Al Manhaj Company for Stationery";
    const messageItems = orderSnapshot
      ? orderSnapshot.items.map((item) => ({
          titleAr: item.titleAr,
          titleEn: item.titleEn,
          sku: item.sku,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          lineTotal: Number(item.lineTotal),
          modeLabelAr: "",
          modeLabelEn: "",
        }))
      : lineCalculations.map((item) => ({
          titleAr: item.product.titleAr,
          titleEn: item.product.titleEn,
          sku: item.product.sku,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.lineTotal,
          modeLabelAr: item.isWholesale ? "سعر الجملة" : "سعر التقسيط",
          modeLabelEn: item.isWholesale ? "Wholesale Rate" : "Retail Rate",
        }));
    const messageUnits = messageItems.reduce(
      (sum, item) => sum + item.quantity,
      0
    );
    const messageTotal = Number(orderSnapshot?.total ?? grandTotal);
    const messageSavings = orderSnapshot ? 0 : totalSavings;

    if (lang === "ar") {
      const lines = [
        `🛍️ *طلب جديد - ${storeTitle}*`,
        orderNumber ? `🔖 *رقم الطلب للتتبع:* ${orderNumber}` : "",
        customerName.trim() ? `👤 *العميل / المؤسسة:* ${customerName.trim()}` : "",
        customerPhone.trim() ? `📱 *هاتف العميل:* ${customerPhone.trim()}` : "",
        `📦 *تفاصيل السلة (${messageUnits} قطعة):*`,
        "--------------------------------",
        ...messageItems.map((item, idx) => {
          const rateText = item.modeLabelAr ? ` (${item.modeLabelAr})` : "";
          return `${idx + 1}. *${item.titleAr}* (${item.sku})\n   • الكمية: ${
            item.quantity
          } × ${formatPrice(item.unitPrice, "ar")}${rateText} = *${formatPrice(item.lineTotal, "ar")}*`;
        }),
        "--------------------------------",
        messageSavings > 0
          ? `✨ *إجمالي التوفير والخصم:* ${formatPrice(messageSavings, "ar")}`
          : "",
        `💰 *المبلغ الإجمالي للطلب:* *${formatPrice(messageTotal, "ar")}*`,
        customerNotes.trim() ? `📍 *ملاحظات التوصيل:* ${customerNotes.trim()}` : "",
        "\nيرجى تأكيد توفر الطلب وطريقة الدفع والتوصيل. شكراً لكم!",
      ].filter(Boolean);
      return lines.join("\n");
    } else {
      const lines = [
        `🛍️ *NEW ORDER - ${storeTitle}*`,
        orderNumber ? `🔖 *Order tracking reference:* ${orderNumber}` : "",
        customerName.trim() ? `👤 *Customer / Org:* ${customerName.trim()}` : "",
        customerPhone.trim() ? `📱 *Customer phone:* ${customerPhone.trim()}` : "",
        `📦 *Order Summary (${messageUnits} units):*`,
        "--------------------------------",
        ...messageItems.map((item, idx) => {
          const rateText = item.modeLabelEn ? ` (${item.modeLabelEn})` : "";
          return `${idx + 1}. *${item.titleEn}* (${item.sku})\n   • Qty: ${
            item.quantity
          } × ${formatPrice(item.unitPrice, "en")}${rateText} = *${formatPrice(item.lineTotal, "en")}*`;
        }),
        "--------------------------------",
        messageSavings > 0
          ? `✨ *Total Bulk/Promo Savings:* ${formatPrice(messageSavings, "en")}`
          : "",
        `💰 *TOTAL ORDER AMOUNT:* *${formatPrice(messageTotal, "en")}*`,
        customerNotes.trim() ? `📍 *Delivery Notes:* ${customerNotes.trim()}` : "",
        "\nPlease confirm availability and delivery schedule. Thank you!",
      ].filter(Boolean);
      return lines.join("\n");
    }
  };

  const rawPhone = settings?.whatsappNumber || "218912145050";
  const cleanStorePhone = rawPhone.replace(/[^0-9]/g, "");
  const formattedStorePhone = cleanStorePhone.startsWith("218")
    ? cleanStorePhone
    : `218${cleanStorePhone}`;

  const openWhatsAppFallback = () => {
    const message = buildWhatsAppMessage();
    setWaPanelMessage(message);
    const waUrl = `https://wa.me/${formattedStorePhone}?text=${encodeURIComponent(message)}`;
    const opened = window.open(waUrl, "_blank", "noopener,noreferrer");
    if (!opened) setShowWaPanel(true);
  };

  const handleSendWhatsApp = async () => {
    if (cart.length === 0 || createdOrder || isSubmittingOrder) return;
    if (customerName.trim().length < 2) {
      setOrderError(
        lang === "ar"
          ? "يرجى إدخال الاسم أو اسم المؤسسة لإتمام الطلب."
          : "Please enter your name or organization to place the order."
      );
      return;
    }
    if (customerPhone.replace(/\D/g, "").length < 8) {
      setOrderError(t.customerPhoneRequired);
      return;
    }

    setOrderError("");
    setIsSubmittingOrder(true);
    // Open the window synchronously in the click handler so popup blockers do not
    // block WhatsApp after the order has been safely stored.
    const whatsappWindow = window.open("about:blank", "_blank");

    try {
      // Vitrine statique : commande créée localement (même format de numéro
      // que l'API d'origine), stockée pour le suivi, puis confirmée sur WhatsApp.
      const createdAt = new Date();
      const suffix = Array.from(crypto.getRandomValues(new Uint8Array(8)))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase();
      const orderNumber = `AM-${createdAt.getFullYear()}-${suffix}`;
      const items: OrderLineItem[] = lineCalculations.map((item) => ({
        productId: item.product.id,
        sku: item.product.sku,
        titleEn: item.product.titleEn,
        titleAr: item.product.titleAr,
        imageUrl: item.product.images?.[0] ?? "",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.lineTotal,
      }));
      const total =
        Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
      saveLocalOrder({
        orderNumber,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerPhoneNormalized: normalizePhoneDigits(customerPhone),
        items,
        total,
        currency: "LYD",
        status: "pending",
        statusHistory: [{ status: "pending", at: createdAt.toISOString() }],
        createdAt: createdAt.toISOString(),
      });
      setCreatedOrder({ orderNumber, phone: customerPhone.trim() });
      const message = buildWhatsAppMessage(orderNumber, { items, total });
      setWaPanelMessage(message);
      const waUrl = `https://wa.me/${formattedStorePhone}?text=${encodeURIComponent(message)}`;
      if (whatsappWindow && !whatsappWindow.closed) {
        whatsappWindow.opener = null;
        whatsappWindow.location.href = waUrl;
      } else {
        setShowWaPanel(true);
      }
    } catch {
      whatsappWindow?.close();
      setOrderError(t.orderCreateError);
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard?.writeText(
        buildWhatsAppMessage(createdOrder?.orderNumber || "")
      );
    } catch {
      /* ignore */
    }
    setCopiedPreview(true);
    setTimeout(() => setCopiedPreview(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
      />

      {/* Drawer Content */}
      <div
        style={{
          backgroundColor: theme.colors.bgPrimary,
          color: theme.colors.textPrimary,
          borderColor: theme.colors.border,
        }}
        className="relative z-10 flex h-full w-full max-w-md flex-col border-s shadow-2xl"
      >
        {/* Header - Mytek dark style */}
        <div
          className="flex items-center justify-between p-4 sm:p-5"
          style={{backgroundColor: '#1A1A2E', borderBottom: '3px solid #E31837'}}
        >
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-md shadow-sm"
              style={{backgroundColor: '#E31837', color: '#FFFFFF'}}
            >
              <ShoppingBag className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-white">
                {t.cartTitle}
              </h2>
              <p className="text-[11px] text-gray-400">
                {totalUnits} {t.units}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {cart.length > 0 && (
              <button
                type="button"
                onClick={onClearCart}
                className="rounded-md px-2.5 py-1 text-[11px] font-semibold text-red-400 hover:bg-white/10 transition"
              >
                {t.clearCartBtn}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-md bg-white/10 text-white transition hover:bg-white/20"
              aria-label={t.closeBtn}
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* Cart Items List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3.5">
          {lineCalculations.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center py-12 px-4">
              <div
                style={{ backgroundColor: theme.colors.bgSecondary }}
                className="mb-4 flex h-16 w-16 items-center justify-center rounded-full"
              >
                <ShoppingBag
                  style={{ color: theme.colors.textSecondary }}
                  className="h-8 w-8 opacity-60"
                />
              </div>
              <h3 className="text-base font-bold mb-1">{t.cartEmpty}</h3>
              <p
                style={{ color: theme.colors.textSecondary }}
                className="text-xs max-w-xs"
              >
                {t.cartEmptySub}
              </p>
            </div>
          ) : (
            lineCalculations.map(
              ({ product, quantity, isWholesale, unitPrice, lineTotal }) => {
                const img =
                  Array.isArray(product.images) && product.images[0]
                    ? product.images[0]
                    : "/images/hero-stationery.jpg";
                const unitsNeededForWholesale = Math.max(
                  0,
                  product.wholesaleMinQty - quantity
                );
                // Steps go through the delta handler when available so a burst of
                // clicks counts every click instead of the render's stale value.
                const stepQty = (delta: number) => {
                  if (onAdjustQty) onAdjustQty(product.id, delta);
                  else onUpdateQty(product.id, quantity + delta);
                };

                return (
                  <div
                    key={product.id}
                    style={{
                      backgroundColor: theme.colors.bgElevated,
                      borderColor: theme.colors.border,
                    }}
                    className="rounded-2xl border p-3.5 shadow-sm transition"
                  >
                    <div className="flex gap-3">
                      <ProductImage
                        product={product}
                        src={img}
                        alt={product.titleEn}
                        className="h-16 w-16 rounded-xl object-cover shrink-0 border border-black/10"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-xs sm:text-sm font-bold leading-snug line-clamp-2">
                            {lang === "ar" ? product.titleAr : product.titleEn}
                          </h4>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(product.id)}
                            className="text-rose-500 hover:text-rose-600 p-1"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-1 flex items-center gap-2 text-xs">
                          <span dir="ltr" className="font-bold tabular-nums">
                            {formatPrice(unitPrice, lang)}
                          </span>
                          {isWholesale && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600">
                              <Sparkles className="h-2.5 w-2.5" />
                              {t.wholesaleAppliedBadge}
                            </span>
                          )}
                        </div>

                        {/* Stepper & Line Total */}
                        <div className="mt-2.5 flex items-center justify-between">
                          <div
                            style={{
                              backgroundColor: theme.colors.bgSecondary,
                              borderColor: theme.colors.border,
                            }}
                            className="inline-flex items-center rounded-xl border p-0.5"
                          >
                            <button
                              type="button"
                              onClick={() => stepQty(-1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-black/5"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="px-3 text-xs font-extrabold tabular-nums">
                              {quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => stepQty(1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-black/5"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div dir="ltr" className="text-sm font-extrabold tabular-nums">
                            {formatPrice(lineTotal, lang)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Smart Upsell to Wholesale Tier */}
                    {!isWholesale && unitsNeededForWholesale > 0 && (
                      <div
                        style={{
                          backgroundColor: theme.colors.badgeBg,
                          color: theme.colors.badgeText,
                        }}
                        className="mt-2.5 flex items-center justify-between rounded-xl px-3 py-1.5 text-[11px]"
                      >
                        <span className="font-medium">
                          {t.addMoreForWholesale.replace(
                            "{n}",
                            String(unitsNeededForWholesale)
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateQty(product.id, product.wholesaleMinQty)
                          }
                          className="inline-flex items-center gap-1 font-extrabold underline ms-2 shrink-0"
                        >
                          <Layers className="h-3 w-3" />
                          <span>
                            {lang === "ar"
                              ? `ترقية إلى ${product.wholesaleMinQty}`
                              : `Set ${product.wholesaleMinQty}`}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              }
            )
          )}
        </div>

        {/* Footer Checkout with WhatsApp Integration */}
        {cart.length > 0 && (
          <div
            style={{
              backgroundColor: theme.colors.bgElevated,
              borderColor: theme.colors.border,
            }}
            className="border-t p-4 space-y-3"
          >
            {/* Customer details needed to save and track an order */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                required
                autoComplete="name"
                maxLength={120}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={t.customerNamePlaceholder}
                aria-label={t.customerNameLabel}
                style={{
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                }}
                className="w-full rounded-xl border px-3 py-2.5 text-xs outline-none focus:ring-2"
              />
              <input
                type="tel"
                required
                autoComplete="tel"
                dir="ltr"
                maxLength={24}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder={t.customerPhonePlaceholder}
                aria-label={t.customerPhoneLabel}
                style={{
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                }}
                className="w-full rounded-xl border px-3 py-2.5 text-xs outline-none focus:ring-2"
              />
              <input
                type="text"
                maxLength={500}
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
                placeholder={t.customerNotesPlaceholder}
                aria-label={t.customerNotesLabel}
                style={{
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                }}
                className="w-full rounded-xl border px-3 py-2.5 text-xs outline-none focus:ring-2 sm:col-span-2"
              />
            </div>

            {orderError && (
              <div
                role="alert"
                className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-700"
              >
                <p className="font-semibold">{orderError}</p>
                {customerName.trim().length >= 2 &&
                  customerPhone.replace(/\D/g, "").length >= 8 && (
                    <button
                      type="button"
                      onClick={openWhatsAppFallback}
                      className="inline-flex items-center gap-1.5 font-extrabold underline underline-offset-2"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      {t.continueWithoutTracking}
                    </button>
                  )}
              </div>
            )}

            {createdOrder && (
              <div
                style={{
                  backgroundColor: "#ECFDF5",
                  borderColor: "#A7F3D0",
                }}
                className="rounded-xl border p-3"
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold text-emerald-900">
                      {t.orderPlacedTitle}
                    </p>
                    <p className="mt-1 text-[11px] leading-4 text-emerald-800">
                      {t.orderPlacedSub}
                    </p>
                    <p dir="ltr" className="mt-2 font-mono text-sm font-black tracking-wide text-emerald-950">
                      {createdOrder.orderNumber}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onTrackOrder?.(createdOrder.orderNumber, createdOrder.phone)
                      }
                      style={{ color: theme.colors.accentPrimary }}
                      className="mt-2 inline-flex items-center gap-1 text-xs font-extrabold underline underline-offset-2"
                    >
                      {t.trackThisOrder}
                      <ArrowRight className={`h-3.5 w-3.5 ${lang === "ar" ? "rotate-180" : ""}`} />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Totals Breakdown */}
            <div className="space-y-1 pt-1">
              {totalSavings > 0 && (
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-600">
                  <span>{t.totalSavingsCart}</span>
                  <span dir="ltr" className="tabular-nums">
                    -{formatPrice(totalSavings, lang)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-base sm:text-lg font-extrabold">
                <span>{t.subtotalLabel}</span>
                <span dir="ltr" className="tabular-nums">
                  {formatPrice(grandTotal, lang)}
                </span>
              </div>
            </div>

            {/* Create a trackable order, then continue the conversation on WhatsApp */}
            {!createdOrder && (
              <>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSendWhatsApp}
                    disabled={isSubmittingOrder}
                    className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-white py-3.5 px-4 text-sm font-extrabold shadow-lg transition active:scale-[0.99] disabled:cursor-wait disabled:opacity-70"
                    title={lang === "ar" ? "حفظ الطلب ثم فتح واتساب" : "Save your order and continue on WhatsApp"}
                  >
                    <MessageCircle className="h-5 w-5 fill-current" />
                    <span>{isSubmittingOrder ? t.orderSaving : `${t.checkoutWhatsAppBtn} ↗`}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyMessage}
                    disabled={isSubmittingOrder}
                    style={{
                      backgroundColor: theme.colors.bgSecondary,
                      color: theme.colors.textPrimary,
                      borderColor: theme.colors.border,
                    }}
                    title={
                      lang === "ar"
                        ? "نسخ نص الطلب"
                        : "Copy formatted order message"
                    }
                    className="flex items-center justify-center rounded-xl border px-3.5 py-3.5 text-xs font-bold transition hover:opacity-80 disabled:opacity-50"
                  >
                    {copiedPreview ? (
                      <Check className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                </div>

                <p className="text-center text-[11px] font-medium opacity-70">
                  {lang === "ar"
                    ? "سيتم حفظ الطلب أولاً لإصدار رقم تتبع، ثم فتح واتساب لتأكيده."
                    : "We’ll save your order and create a tracking reference before opening WhatsApp."}
                </p>
              </>
            )}
          </div>
        )}
      </div>

      <WhatsAppOrderPanel
        isOpen={showWaPanel}
        onClose={() => setShowWaPanel(false)}
        phoneNumber={rawPhone}
        message={waPanelMessage || buildWhatsAppMessage(createdOrder?.orderNumber || "")}
        lang={lang}
        theme={theme}
      />
    </div>
  );
}
