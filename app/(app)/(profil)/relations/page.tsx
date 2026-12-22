import { getTranslations } from "next-intl/server";
import { PageShell } from "@/components/achordion/page-shell";
import { RelationsGraph } from "@/components/achordion/relations/relations-graph";
import { profileMetadata } from "@/lib/profile-metadata";

export async function generateMetadata() {
  const t = await getTranslations("Relations");
  return profileMetadata("relations", {}, t("title"));
}

/**
 * Relations: every artist of the owner's history as a point, linked by
 * shared genres, collaborations, band membership, ListenBrainz
 * similarity and the owner's own listening sessions, grouped into
 * galaxies. The graph is built and laid out in the background
 * (lib/artist-graph.ts) and drawn by a WebGL client island.
 * `?artist=<MBID>` opens the map on that artist, `&to=<MBID>` on the way
 * from them to another.
 */
export default async function RelationsPage() {
  const t = await getTranslations("Relations");
  return (
    <PageShell className="space-y-4 pt-6">
      <p className="text-muted-foreground max-w-4xl text-sm text-pretty">{t("intro")}</p>
      <RelationsGraph />
    </PageShell>
  );
}
