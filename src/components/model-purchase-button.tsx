"use client";

import { useState } from "react";
import { Bitcoin, MessageCircle } from "lucide-react";
import { CheckoutDialog } from "@/components/checkout-dialog";
import { useSiteConfig } from "@/components/site-provider";
import { useI18n } from "@/lib/i18n";
import {
  resolveDemoClassification,
  resolvePlanPriceBreakdown,
  type ClassificationPlan,
} from "@/lib/classification";
import type { Demo } from "@/lib/site-types";
import { Price } from "@/components/price";
import { useCurrency } from "@/components/currency-provider";
import { whatsappLink } from "@/lib/utils";
import {
  frontEndModuleTotalUsd,
  getFrontEndModuleSelection,
  type FrontEndModuleOffer,
} from "@/lib/website-offer";

/**
 * Direct, server-priced checkout when the complete amount is configured;
 * otherwise a pre-filled WhatsApp request for the customization quote.
 */
export function ModelPurchaseButton({
  plan,
  demo,
  frontEndModule,
  className = "",
  compact = false,
}: {
  plan: ClassificationPlan;
  demo?: Demo;
  frontEndModule?: FrontEndModuleOffer | null;
  className?: string;
  /** Short labels for cards; checkout and price resolution stay unchanged. */
  compact?: boolean;
}) {
  const config = useSiteConfig();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [open, setOpen] = useState(false);
  const classification = demo
    ? resolveDemoClassification(demo, config.pricing.plans)
    : null;
  const checkoutPlan =
    config.pricing.plans.find((candidate) => candidate.id === (classification?.planId ?? plan.id)) ?? plan;
  const breakdown = resolvePlanPriceBreakdown(
    checkoutPlan,
    classification?.priceUsd ?? checkoutPlan.priceUsd,
  );
  const moduleOffer = demo
    ? getFrontEndModuleSelection(demo.slug, frontEndModule?.id)
    : null;
  const totalPriceUsd =
    breakdown.totalPriceUsd == null
      ? null
      : frontEndModuleTotalUsd(breakdown.totalPriceUsd, moduleOffer);
  const title = demo ? (ar ? demo.title : demo.titleEn) : (ar ? plan.name : plan.nameEn);
  const { format } = useCurrency();

  if (totalPriceUsd == null) {
    const message = ar
      ? `مرحبا نخبة، أريد عرض سعر نهائي لموقع «${title}». سعر النموذج ${format(breakdown.modelPriceUsd ?? 0)}، وأحتاج معرفة تكلفة التخصيص قبل الدفع.`
      : `Hello Nokhba, please send me a final written quote for “${title}”. The model is ${format(breakdown.modelPriceUsd ?? 0)}; I would like the customization fee confirmed before payment.`;
    return (
      <a
        href={whatsappLink(config.whatsapp, message)}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        {compact
          ? ar ? "اطلب عرض سعر" : "Get a quote"
          : ar ? "اطلب السعر النهائي للتخصيص" : "Get final customization quote"}
      </a>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className}
      >
        <Bitcoin className="h-4 w-4 shrink-0" aria-hidden="true" />
        {compact
          ? ar
            ? moduleOffer ? "مع الإضافات" : "الأساسي"
            : moduleOffer ? "Base + extras" : "Base"
          : ar
            ? moduleOffer
              ? "اشترِ الموقع مع الوحدات الأمامية"
              : "اشترِ الموقع الأساسي"
            : moduleOffer
              ? "Buy the site with front-end modules"
              : "Buy the base website"}
        <span dir="ltr">— </span>
        <Price usd={totalPriceUsd} />
      </button>
      {open && (
        <CheckoutDialog
          plan={checkoutPlan}
          demo={demo}
          frontEndModule={moduleOffer}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
