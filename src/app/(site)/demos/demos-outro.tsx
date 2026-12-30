"use client";

import type { CSSProperties } from "react";
import { useSiteConfig } from "@/components/site-provider";
import { useI18n } from "@/lib/i18n";
import { resolvePlanPriceBreakdown } from "@/lib/classification";
import { whatsappLink } from "@/lib/utils";
import { ScrollWords } from "@/components/services-experience/motion";
import { PriceFigure } from "@/components/services-experience/price";
import {
  DisplayTitle,
  Eyebrow,
  Pill,
  delay,
} from "@/components/services-experience/ui";
import { useDemosCopy } from "./demos-copy";

/**
 * Fin de page du prototype (statement, prix, étapes, contact), branchée
 * sur les formules réelles du site : les montants et descriptions viennent
 * de `config.pricing.plans` (éditables dans l'admin), jamais recopiés.
 */
export function DemosOutro() {
  const t = useDemosCopy();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const config = useSiteConfig();
  const plans = config.pricing.plans ?? [];

  return (
    <>
      <section className="svx-sec svx-sheet" data-tone="deep">
        <div className="svx-wrap">
          <p
            className="svx-display svx-t-statement dmx-statement"
            data-reveal=""
            style={delay(0)}
          >
            <ScrollWords key={locale} text={t.statement} />
          </p>
        </div>
      </section>

      <section
        className="svx-sec svx-sheet"
        data-tone="base"
        id="price"
        aria-labelledby="price-title"
      >
        <div className="svx-wrap">
          <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
            <div>
              <Eyebrow>{t.priceEyebrow}</Eyebrow>
              <div className="mt-5">
                <DisplayTitle id="price-title" size="giant" lines={t.priceTitle} />
              </div>
            </div>
            <p className="svx-lead" data-reveal="" style={delay(150)}>
              {t.billing}
            </p>
          </div>

          <ul className="dmx-plans md:grid md:grid-cols-3">
            {plans.map((plan, i) => {
              const breakdown = resolvePlanPriceBreakdown(plan);
              return (
                <li key={plan.id} className="dmx-plan" data-reveal="" style={delay(i * 100)}>
                  <p className="svx-label text-[var(--muted)]">
                    <span className="svx-num">{String(i + 1).padStart(2, "0")}</span>
                    {" / "}
                    {ar ? plan.name : plan.nameEn}
                  </p>
                  <p
                    className="svx-display my-4"
                    style={
                      {
                        "--size": "clamp(40px,5vw,72px)",
                        "--size-ar": "clamp(38px,4.6vw,66px)",
                      } as CSSProperties
                    }
                  >
                    {breakdown.modelPriceUsd != null ? (
                      <PriceFigure usd={breakdown.modelPriceUsd} />
                    ) : (
                      <span className="svx-accent">{t.byQuote}</span>
                    )}
                  </p>
                  <p className="max-w-[38ch] text-[var(--muted)]">
                    {ar ? plan.description : plan.descriptionEn}
                  </p>
                </li>
              );
            })}
          </ul>

          <p className="mt-8 max-w-[72ch] text-sm leading-7 text-[var(--muted)]" data-reveal="">
            {t.note}
          </p>
        </div>
      </section>

      <section
        className="svx-sec svx-sheet"
        data-tone="signal"
        id="steps"
        aria-labelledby="steps-title"
      >
        <div className="svx-wrap">
          <Eyebrow>{t.stepsEyebrow}</Eyebrow>
          <div className="mt-5">
            <DisplayTitle id="steps-title" size="giant" lines={t.stepsTitle} />
          </div>
          <ol className="mt-14 border-t border-[var(--line)]">
            {t.steps.map(([heading, text], i) => (
              <li
                key={heading}
                className="border-b border-[var(--line)]"
                data-reveal=""
                style={delay(i * 100)}
              >
                <div className="grid items-center gap-3 py-8 md:grid-cols-[1fr_2fr_2fr]">
                  <span
                    className="svx-display svx-num"
                    style={
                      {
                        "--size": "clamp(52px,7vw,110px)",
                        "--size-ar": "clamp(52px,7vw,110px)",
                      } as CSSProperties
                    }
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3
                    className="svx-display"
                    style={
                      {
                        "--size": "clamp(24px,3vw,42px)",
                        "--size-ar": "clamp(23px,2.8vw,39px)",
                      } as CSSProperties
                    }
                  >
                    {heading}
                  </h3>
                  <p className="max-w-[46ch]">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section
        className="svx-sec svx-sheet"
        data-tone="deep"
        id="contact"
        aria-labelledby="contact-title"
      >
        <div className="svx-wrap">
          <Eyebrow>{t.contactEyebrow}</Eyebrow>
          <div className="mt-5">
            <DisplayTitle id="contact-title" size="giant" lines={t.contactTitle} />
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-8">
            <p className="max-w-[46ch] text-lg text-[var(--muted)]" data-reveal="">
              {t.contactText}
            </p>
            <div className="flex flex-wrap gap-3" data-reveal="" style={delay(120)}>
              <Pill
                tone="signal"
                magnetic
                href={whatsappLink(config.whatsapp, t.msg)}
                newTab={t.newTab}
              >
                {t.whatsapp}
              </Pill>
              <Pill tone="ghost" href="/creation-sites#lead-form">
                {t.quote}
              </Pill>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
