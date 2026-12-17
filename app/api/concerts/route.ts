import { getConcerts } from "@/lib/concerts-server";
import { isOwner } from "@/lib/owner";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * Upcoming concerts for the overview block. Only the owner sees them,
 * unless they made the block public (it reveals their approximate city).
 * Reads the stored list; never waits on Ticketmaster or MusicBrainz.
 */
export async function GET() {
  const { settings, concerts, updatedAt, refreshing } = await getConcerts();
  if (!settings || (!settings.public && !(await isOwner()))) {
    return Response.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  }
  return Response.json(
    {
      place: settings.label || null,
      radiusKm: settings.radiusKm,
      concerts: concerts.slice(0, 8),
      updatedAt,
      refreshing,
    },
    { headers: NO_STORE },
  );
}
