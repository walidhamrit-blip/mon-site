import { getSiteData } from "@/lib/store";
import type { PricingPlanData } from "@/lib/site-types";
import { SitesManager } from "./sites-manager";
import { requireAdmin } from "@/lib/auth";

export default async function AdminSitesPage() {
  await requireAdmin();
  const { config, content } = await getSiteData();

  return (
    <SitesManager
      initialDemos={content.demos}
      plans={config.pricing.plans as unknown as PricingPlanData[]}
      currency={config.pricing.currency}
    />
  );
}
