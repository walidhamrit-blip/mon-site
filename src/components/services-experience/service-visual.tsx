import type { CSSProperties } from "react";
import { experienceText } from "@/lib/services-experience";
import type { Locale } from "@/lib/locale";
import { cn } from "@/lib/utils";
import { BeforeAfter } from "./before-after";

/* Illustrations originales des services. Elles montrent le type de travail,
   jamais un projet client : la légende de la scène le dit en toutes lettres.
   Décoratives (`aria-hidden`), sauf le curseur avant / après. Les animations
   ne jouent que dans la scène active, quand la section est à l'écran
   (`[data-live] .is-active`, services-experience.css). */

const INK = "bg-[#0d0d0b]";
const PAPER = "bg-[#f3f0e8]";
const SIGNAL = "bg-[#ffb800]";

function Bar({ width, className }: { width: string; className?: string }) {
  return <span className={cn("block h-1 rounded-full bg-[#0d0d0b]/35", className)} style={{ width }} />;
}

function OldSite() {
  return (
    <div className="svx-old absolute inset-0 flex flex-col bg-[#d8d0ba] p-3">
      <div className="flex gap-1">
        {["#7a2e2e", "#3c6e71", "#8a7f6a", "#a0522d", "#556b2f", "#8a7f6a", "#3c6e71"].map((color, index) => (
          <span key={index} className="h-3 flex-1 border" style={{ background: color }} />
        ))}
      </div>
      <div className="svx-old-banner mt-2 flex h-[22%] shrink-0 items-center justify-center border-2 bg-[#e8c9a0]">
        <span className="font-serif text-[15px] font-bold italic text-[#7a2e2e] underline">Welcome!!!</span>
      </div>
      <div className="mt-2 grid flex-1 grid-cols-3 gap-2">
        {[0, 1, 2].map((index) => (
          <div key={index} className="flex flex-col border bg-[#efe6d0] p-1.5">
            <span className="block flex-1 bg-[#b9ae92]" />
            <span className="mt-1.5 block h-[3px] w-full bg-[#5b5240]/60" />
            <span className="mt-1 block h-[3px] w-4/5 bg-[#5b5240]/60" />
            <span className="mt-1 block h-[3px] w-full bg-[#3c6e71]" />
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between border-t pt-1.5">
        <div className="flex gap-0.5">
          {[1, 4, 7, 0, 3].map((digit, index) => (
            <span key={index} className={cn("block size-3 text-center text-[7px] leading-3 text-lime-300", INK)}>
              {digit}
            </span>
          ))}
        </div>
        <span className="h-[3px] w-1/3 bg-[#7a2e2e]" />
      </div>
    </div>
  );
}

function NewSite() {
  return (
    <div className={cn("absolute inset-0 p-3.5", PAPER)}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className={cn("size-3.5 rounded-full", SIGNAL)} />
          <span className={cn("h-1.5 w-10 rounded-full", INK)} />
        </div>
        <div className="flex gap-2">
          <Bar width="18px" />
          <Bar width="18px" />
          <Bar width="18px" />
        </div>
      </div>
      <div className="mt-5 grid grid-cols-5 gap-3">
        <div className="col-span-3">
          <span className={cn("block h-4 w-full rounded-full", INK)} />
          <span className={cn("mt-2 block h-4 w-4/5 rounded-full", INK)} />
          <Bar width="90%" className="mt-3" />
          <Bar width="70%" className="mt-1" />
          <span className={cn("mt-3 block h-6 w-20 rounded-full", SIGNAL)} />
        </div>
        <span className="col-span-2 rounded-xl bg-gradient-to-br from-[#0d0d0b] to-[#0d0d0b]/70" />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {["#ffb800", "#9db4ff", "#7fd8a8"].map((color) => (
          <span key={color} className="aspect-[4/3] rounded-lg opacity-85" style={{ background: color }} />
        ))}
      </div>
    </div>
  );
}

function RestyleVisual({ locale }: { locale: Locale }) {
  return (
    <BeforeAfter
      before={<OldSite />}
      after={<NewSite />}
      beforeLabel={experienceText("before", locale)}
      afterLabel={experienceText("after", locale)}
      label={experienceText("compareSlider", locale)}
    />
  );
}

function SectionVisual({ locale }: { locale: Locale }) {
  const kinds = (["sectionPortfolio", "sectionBlog", "sectionBooking", "sectionShop", "sectionFaq"] as const).map(
    (key) => experienceText(key, locale),
  );
  return (
    <div aria-hidden="true" className="flex size-full flex-col items-center justify-center gap-5">
      <div dir="ltr" className={cn("svx-sheet-shadow w-[min(54%,250px)] rounded-2xl p-3", PAPER)}>
        <div className="flex items-center justify-between">
          <span className={cn("size-3 rounded-full", INK)} />
          <div className="flex gap-1.5">
            <Bar width="14px" />
            <Bar width="14px" />
          </div>
        </div>
        <span className="mt-2.5 block h-14 rounded-lg bg-[#0d0d0b]/90" />
        <div className="svx-new-block">
          <span className={cn("grid h-[52px] place-items-center rounded-lg svx-ink-border border-2 border-dashed font-mono text-[10px] tracking-[0.14em]", SIGNAL)}>
            + NEW
          </span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <span className="h-10 rounded-lg bg-[#0d0d0b]/12" />
          <span className="h-10 rounded-lg bg-[#0d0d0b]/12" />
        </div>
        <span className="mt-2.5 block h-3 rounded bg-[#0d0d0b]/15" />
      </div>
      <ul className="flex max-w-[92%] flex-wrap justify-center gap-1.5">
        {kinds.map((kind, index) => (
          <li key={kind} className="svx-kind" style={{ "--i": index } as CSSProperties}>
            {kind}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SlidesVisual() {
  return (
    <div aria-hidden="true" dir="ltr" className="flex size-full flex-col items-center justify-center gap-6">
      <div className="relative h-[150px] w-[min(70%,360px)] sm:h-[170px]">
        <div className={cn("svx-slide svx-slide--left", PAPER)}>
          <div className="flex h-full items-end gap-1.5">
            {[40, 70, 55, 90].map((height, index) => (
              <span
                key={height}
                className={cn("flex-1 rounded-t", INK)}
                style={{ height: `${height}%`, opacity: 0.35 + index * 0.2 }}
              />
            ))}
          </div>
        </div>
        <div className={cn("svx-slide svx-slide--right", PAPER)}>
          <div className="grid h-full grid-cols-3 gap-1.5">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <span key={index} className={cn("grid place-items-center rounded", index % 3 === 0 ? INK : "bg-[#0d0d0b]/12")}>
                <span className={cn("size-2.5 rounded-full", index % 3 === 0 ? SIGNAL : "bg-[#0d0d0b]/40")} />
              </span>
            ))}
          </div>
        </div>
        <div className={cn("svx-slide svx-slide--front", INK)}>
          <span className={cn("block h-2 w-8 rounded-full", SIGNAL)} />
          <span className={cn("mt-3 block h-3.5 w-[85%] rounded-full", PAPER)} />
          <span className={cn("mt-1.5 block h-3.5 w-[55%] rounded-full", PAPER)} />
          <Bar width="70%" className="mt-3 bg-[#f3f0e8]/40" />
          <Bar width="50%" className="mt-1 bg-[#f3f0e8]/40" />
          <span className="absolute bottom-3 right-3 size-6 svx-signal-border rounded-full border-2" />
        </div>
      </div>
      <ul className="flex flex-wrap justify-center gap-1.5">
        {["PowerPoint", "Google Slides", "Keynote"].map((name) => (
          <li key={name} className={cn("rounded-full px-3 py-1.5 text-[13px] leading-none text-[#f3f0e8]", INK)}>
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BrandingVisual() {
  return (
    <div aria-hidden="true" dir="ltr" className="grid size-full place-items-center">
      <div className="grid w-[min(82%,420px)] grid-cols-6 gap-2.5">
        <div className={cn("svx-pop svx-sheet-shadow col-span-3 row-span-2 grid aspect-square place-items-center rounded-2xl", PAPER)}>
          <svg viewBox="0 0 100 100" className="w-[62%]">
            <circle cx="50" cy="50" r="44" fill="#0d0d0b" />
            <path d="M50 6a44 44 0 0 1 44 44H50z" fill="#ffb800" />
            <rect x="26" y="52" width="22" height="22" fill="#f3f0e8" />
            <circle cx="68" cy="68" r="9" fill="#f3f0e8" />
          </svg>
        </div>
        <div className={cn("svx-pop svx-sheet-shadow col-span-3 flex items-center justify-between gap-1.5 rounded-2xl p-3", PAPER)} style={{ "--i": 1 } as CSSProperties}>
          {["#0d0d0b", "#ffb800", "#f3f0e8", "#ff8f70"].map((color) => (
            <span key={color} className="size-[26px] rounded-full ring-1 ring-black/15 sm:size-8" style={{ background: color }} />
          ))}
        </div>
        <div className={cn("svx-pop svx-sheet-shadow col-span-1 grid place-items-center rounded-2xl py-3 text-[clamp(20px,2vw,32px)] font-semibold leading-none tracking-tight text-[#f3f0e8]", INK)} style={{ "--i": 2 } as CSSProperties}>
          <span className="svx-latin">Aa</span>
        </div>
        <div className={cn("svx-pop svx-sheet-shadow relative col-span-2 aspect-[16/10] rounded-xl p-2.5 [--tilt:-4deg]", SIGNAL)} style={{ "--i": 3 } as CSSProperties}>
          <span className={cn("block size-3 rounded-full", INK)} />
          <span className={cn("absolute bottom-[18px] left-2.5 h-1.5 w-12 rounded-full", INK)} />
          <span className="absolute bottom-2.5 left-2.5 h-1 w-8 rounded-full bg-[#0d0d0b]/50" />
        </div>
      </div>
    </div>
  );
}

function LandingVisual() {
  return (
    <div aria-hidden="true" dir="ltr" className="grid size-full place-items-center">
      <div className="relative">
        <div className={cn("svx-sheet-shadow w-[min(210px,52vw)] rounded-[22px] p-3", PAPER)}>
          <div className="flex items-center justify-between">
            <span className={cn("size-3 rounded-full", INK)} />
            <Bar width="32px" />
          </div>
          <span className={cn("mt-4 block h-3.5 w-full rounded-full", INK)} />
          <span className={cn("mt-1.5 block h-3.5 w-3/4 rounded-full", INK)} />
          <Bar width="90%" className="mt-2.5" />
          <Bar width="65%" className="mt-1" />
          <span className={cn("svx-pulse mt-3.5 grid h-8 place-items-center rounded-full", SIGNAL)}>
            <span className={cn("h-1.5 w-12 rounded-full", INK)} />
          </span>
          <div className="mt-4 rounded-xl bg-[#0d0d0b]/6 p-2.5">
            <span className={cn("block h-5 rounded-md ring-1 ring-black/10", PAPER)} />
            <span className={cn("mt-1.5 block h-5 rounded-md ring-1 ring-black/10", PAPER)} />
            <span className={cn("mt-1.5 grid h-6 place-items-center rounded-md", INK)}>
              <span className={cn("h-1 w-8 rounded-full", PAPER)} />
            </span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-1.5">
            {[0, 1, 2].map((index) => (
              <span key={index} className="h-7 rounded-md bg-[#0d0d0b]/10" />
            ))}
          </div>
        </div>
        <span className="svx-float absolute -bottom-3 -right-6 grid size-12 place-items-center rounded-full bg-[#0b6b3a] text-white shadow-xl">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.2 14c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.1 1 2.1 1.3 2.4 1.5.3.1.4.1.6-.1l.8-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.9-.1 1.5z" />
          </svg>
        </span>
      </div>
    </div>
  );
}

function AuditVisual({ locale }: { locale: Locale }) {
  const checks = (["auditSpeed", "auditResponsive", "auditBugs", "auditSeo", "auditSecurity"] as const).map((key) =>
    experienceText(key, locale),
  );
  return (
    <div aria-hidden="true" className="grid size-full place-items-center">
      <div className={cn("svx-sheet-shadow w-[min(84%,380px)] rounded-2xl p-4", PAPER)}>
        <div className="mb-3 flex items-center justify-between" dir="ltr">
          <div className="flex gap-1.5">
            {[0, 1, 2].map((index) => (
              <span key={index} className="size-2.5 rounded-full bg-[#0d0d0b]/20" />
            ))}
          </div>
          <span className="font-mono text-[10px] tracking-[0.14em] opacity-70">AUDIT</span>
        </div>
        <ul className="space-y-2.5">
          {checks.map((check, index) => (
            <li key={check} className="svx-check" style={{ "--i": index } as CSSProperties}>
              <span className="svx-check-state">
                <span>!</span>
                <span>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path d="M2.5 6.3l2.4 2.4 4.6-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </span>
              <span className="w-[104px] shrink-0 text-[13px] leading-none">{check}</span>
              <span className="svx-check-bar">
                <span />
              </span>
            </li>
          ))}
        </ul>
        <p className={cn("mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] leading-none text-[#f3f0e8]", INK)}>
          <span className={cn("size-1.5 rounded-full", SIGNAL)} />
          {experienceText("auditReport", locale)}
        </p>
      </div>
    </div>
  );
}

/** Service ajouté dans /admin, sans illustration dédiée : cible et anneaux. */
function GenericVisual() {
  return (
    <div aria-hidden="true" className="grid size-full place-items-center">
      <svg viewBox="0 0 200 200" className="h-[78%]">
        {[92, 70, 48].map((radius, index) => (
          <circle key={radius} cx="100" cy="100" r={radius} fill="none" stroke="#0d0d0b" strokeWidth="1.5" strokeDasharray={index === 1 ? "4 8" : undefined} />
        ))}
        <circle cx="100" cy="100" r="26" fill="#0d0d0b" />
        <path d="M89 100.5l8 8 14.5-16" stroke="#f3f0e8" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export function ServiceVisual({ id, locale }: { id: string; locale: Locale }) {
  switch (id) {
    case "restyle":
      return <RestyleVisual locale={locale} />;
    case "add-section":
      return <SectionVisual locale={locale} />;
    case "slides":
      return <SlidesVisual />;
    case "branding":
      return <BrandingVisual />;
    case "landing":
      return <LandingVisual />;
    case "fix-optimize":
      return <AuditVisual locale={locale} />;
    default:
      return <GenericVisual />;
  }
}
