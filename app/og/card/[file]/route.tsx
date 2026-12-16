import type { NextRequest } from "next/server";
import { profileOgImage } from "@/lib/og-profile";
import { parseCardId, parsePeriod } from "@/lib/share";

/** Preview image of a shared card: `/og/card/<id>.png?period=`. */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const card = parseCardId(file.endsWith(".png") ? file.slice(0, -4) : null);
  if (!card) return new Response("Not found", { status: 404 });
  return profileOgImage({ card, period: parsePeriod(req.nextUrl.searchParams.get("period")) });
}
