import { getSiteData } from "@/lib/store";
import { VisualsEditor } from "./visuals-editor";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminMediaPage() {
  await requireAdmin();
  const { content } = await getSiteData();
  return <VisualsEditor initial={content.visuals} />;
}
