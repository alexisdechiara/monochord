import { getTranslations } from "next-intl/server";
import { PageShell } from "@/components/achordion/page-shell";
import { RelationsGraph } from "@/components/achordion/relations/relations-graph";
import { profileMetadata } from "@/lib/profile-metadata";

export async function generateMetadata() {
  const t = await getTranslations("Relations");
  return profileMetadata("overview", {}, t("title"));
}

/**
 * Relations: every artist of the owner's history as a point, linked by
 * shared genres, collaborations, band membership and ListenBrainz
 * similarity, grouped into galaxies. The graph is built in the
 * background (lib/artist-graph.ts) and drawn by a WebGL client island.
 */
export default async function RelationsPage() {
  const t = await getTranslations("Relations");
  return (
    <PageShell className="space-y-4 pt-6">
      <p className="text-muted-foreground max-w-prose text-sm">{t("intro")}</p>
      <RelationsGraph />
    </PageShell>
  );
}
