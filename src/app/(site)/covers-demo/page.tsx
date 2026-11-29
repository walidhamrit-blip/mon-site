import Image from "next/image";
import { productVisual, productVisualFit } from "@/lib/game-covers";

/**
 * Page de démonstration TEMPORAIRE — montre les jaquettes générées sur des
 * cartes réelles, sans dépendre de la base. À retirer après validation.
 */

const SAMPLES: {
  slug: string;
  titleEn: string;
  platform: string;
  color: string;
  image?: string;
}[] = [
  {
    slug: "fzr-topup-legends-of-runeterra-id",
    titleEn: "Game Top-Up — Legends of Runeterra (Indonesia)",
    platform: "Legends of Runeterra",
    color: "#0c4a6e",
  },
  {
    slug: "fzr-topup-free-fire-mena",
    titleEn: "Game Top-Up — Free Fire (MENA)",
    platform: "Free Fire",
    color: "#9a3412",
  },
  {
    slug: "fzr-giftcard-steam-wallet-global",
    titleEn: "Gift Card — Steam Wallet (Global)",
    platform: "Steam",
    color: "#1e3a8a",
  },
  {
    slug: "fzr-topup-lifeafter",
    titleEn: "Game Top-Up — LifeAfter",
    platform: "LifeAfter",
    color: "#166534",
  },
  {
    slug: "fzr-topup-love-and-deepspace",
    titleEn: "Game Top-Up — Love and Deepspace",
    platform: "Love and Deepspace",
    color: "#3f1d3f",
  },
  {
    // Une fiche AVEC jaquette réelle : priorité conservée.
    slug: "fzr-gamekey-elden-ring",
    titleEn: "Game Key — Elden Ring",
    platform: "Elden Ring",
    color: "#6d28d9",
  },
];

export default function CoversDemoPage() {
  return (
    <main className="min-h-screen bg-[#0b1220] text-white p-6">
      <h1 className="mb-1 text-2xl font-black">Jaquettes générées — démo</h1>
      <p className="mb-8 max-w-2xl text-sm text-white/70">
        Cartes sans visuel officiel : la jaquette 2:3 est générée côté serveur
        à partir du titre et de la couleur de la fiche. La dernière carte a une
        jaquette réelle locale (priorité conservée).
      </p>
      <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
        {SAMPLES.map((product) => {
          const visual = productVisual(product);
          const fit = productVisualFit(product);
          return (
            <div
              key={product.slug}
              className="group relative aspect-[2/3] overflow-hidden rounded-2xl border border-white/10 bg-[#0b1220]"
            >
              {visual && fit === "cover" && (
                <Image
                  src={visual}
                  alt={product.titleEn}
                  width={600}
                  height={900}
                  sizes="(max-width: 767px) 50vw, 25vw"
                  quality={88}
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                />
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/70 to-transparent" />
              <div className="absolute inset-x-3 bottom-3">
                <div className="text-[10px] font-black uppercase tracking-wider text-white/70">
                  {product.platform}
                </div>
                <div className="line-clamp-2 text-[13px] font-black leading-tight">
                  {product.titleEn.replace(/^(Game Key|Gift Card|Game Top-Up)\s*[—-]\s*/i, "")}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
}
