import { getSiteData } from "@/lib/store";
import type { SiteConfigData } from "@/lib/site-types";
import { SettingsForm } from "./settings-form";
import { requireAdmin } from "@/lib/auth";

interface Props {
  searchParams: Promise<{ tab?: string }>;
}

export default async function AdminSettingsPage({ searchParams }: Props) {
  await requireAdmin();
  const params = await searchParams;
  const { config } = await getSiteData();

  return (
    <SettingsForm
      initial={config as unknown as SiteConfigData}
      initialTab={params.tab}
    />
  );
}
