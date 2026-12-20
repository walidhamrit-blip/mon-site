import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ShopShell } from "@/components/shop-filters";
import { tr } from "@/lib/i18n";
import { getServerLang } from "@/lib/lang-server";
import { getAllProducts, getBrands, getCategories } from "@/lib/store";

export const metadata: Metadata = {
  title: "Shop all products",
  description: "Browse genuine smartphones, tablets, audio and accessories at MyPhone Tripoli.",
};

export default async function ShopPage() {
  const lang = await getServerLang();
  const [products, categories, brands] = await Promise.all([
    getAllProducts(),
    getCategories(),
    getBrands(),
  ]);

  return (
    <div>
      <section className="relative overflow-hidden border-b border-line bg-ink py-14 text-[color:var(--page)] sm:py-20">
        <div className="absolute inset-0 opacity-[0.16]" style={{ backgroundImage: "radial-gradient(circle at 20% 20%, #c9a468 0, transparent 45%), radial-gradient(circle at 80% 60%, #6e5fc0 0, transparent 40%)" }} />
        <div className="container-wide relative">
          <nav className="mb-4 flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-white/45">
            <Link href="/" className="transition hover:text-white">
              {tr(lang, "nav.home")}
            </Link>
            <span>/</span>
            <span className="text-white/80">{tr(lang, "nav.shop")}</span>
          </nav>
          <h1 className="font-display text-4xl leading-tight sm:text-5xl lg:text-[3.6rem]">{tr(lang, "shop.title")}</h1>
          <p className="mt-3 max-w-xl text-sm text-white/65">{tr(lang, "shop.sub")}</p>
        </div>
      </section>

      <div className="container-wide py-8 sm:py-10">
        <Suspense
          fallback={<p className="py-16 text-center text-sm text-muted">{tr(lang, "common.loading")}</p>}
        >
          <ShopShell categories={categories} brands={brands} products={products} />
        </Suspense>
      </div>
    </div>
  );
}
