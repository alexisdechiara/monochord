import { profileOgImage } from "@/lib/og-profile";
import { SHARE_PAGES, type SharePage } from "@/lib/share";

/** Preview image of a profile page: `/og/<overview|listens|stats|loves>.png`. */
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const page = file.endsWith(".png") ? file.slice(0, -4) : "";
  if (!Object.hasOwn(SHARE_PAGES, page)) return new Response("Not found", { status: 404 });
  return profileOgImage({ page: page as SharePage });
}
