"use client";

import { useCurrency } from "@/components/currency-provider";
import { useI18n } from "@/lib/i18n";
import { BASE_CURRENCY, currencyLongLabel, currencyRate, formatMoney } from "@/lib/currency";

function amount(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rounded);
}

/**
 * Prix en grand chiffre, dans la devise choisie par le visiteur : « 49 USDT ».
 * Même conversion que `<Price>` (`useCurrency`), seule la composition change :
 * le montant et l'unité ont chacun leur taille.
 */
export function PriceFigure({ usd }: { usd: number }) {
  const { convert, currency } = useCurrency();
  return (
    <span className="svx-price" dir="ltr">
      <span className="svx-price-amount">{amount(convert(usd))}</span>{" "}
      <span className="svx-price-unit">{currency}</span>
    </span>
  );
}

/** Rappel de facturation : parité USD/USDT, ou montant facturé si une autre devise est affichée. */
export function BillingNote({ usd, parity }: { usd: number; parity: string }) {
  const { currency, rates } = useCurrency();
  const { locale } = useI18n();
  if (currency === BASE_CURRENCY || currencyRate(currency, rates) === 1) return <>{parity}</>;
  return (
    <>
      {locale === "ar" ? "الفوترة بـ" : "billed in"} <bdi dir="ltr">{formatMoney(usd, BASE_CURRENCY, "en")}</bdi>
    </>
  );
}

/** Choix de la devise d'affichage (la facturation reste en dollars). */
export function CurrencyField({ label }: { label: string }) {
  const { currency, currencies, setCurrency } = useCurrency();
  const { locale } = useI18n();
  return (
    <label className="svx-field">
      <span>{label}</span>
      <select className="svx-select" value={currency} onChange={(event) => setCurrency(event.target.value)}>
        {currencies.map((code) => (
          <option key={code} value={code}>
            {code === "USDT" ? currencyLongLabel(code, locale) : `${currencyLongLabel(code, locale)} (${code})`}
          </option>
        ))}
      </select>
    </label>
  );
}
