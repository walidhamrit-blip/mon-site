"use client";

import { Search } from "lucide-react";
import { useI18n } from "@/lib/i18n";

/** A native GET form also works before hydration and keeps searches shareable. */
export function SiteSearch({ initialQuery = "" }: { initialQuery?: string }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const label = ar ? "البحث في الموقع" : "Search the entire site";

  return (
    <form action="/search" method="get" role="search" aria-label={label} className="flex w-full items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--secondary)] p-1 ps-4 focus-within:ring-2 focus-within:ring-[var(--primary)]">
      <Search className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" aria-hidden="true" />
      <input type="hidden" name="lang" value={locale} />
      <input
        key={initialQuery}
        type="search"
        name="q"
        defaultValue={initialQuery}
        maxLength={200}
        required
        enterKeyHint="search"
        aria-label={label}
        placeholder={ar ? "ابحث عن منتج، موقع أو خدمة…" : "Search products, websites or services…"}
        className="h-11 min-w-0 flex-1 bg-transparent text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--muted-foreground)]"
      />
      <button type="submit" className="min-h-11 shrink-0 cursor-pointer rounded-full bg-[var(--primary)] px-5 text-sm font-bold text-[var(--primary-foreground)] hover:opacity-90">
        {ar ? "بحث" : "Search"}
      </button>
    </form>
  );
}
