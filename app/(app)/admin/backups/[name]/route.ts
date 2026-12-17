import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import { backupsDir } from "@/lib/db/backup";
import { isOwner } from "@/lib/owner";

export const dynamic = "force-dynamic";

const NAME = /^monochord-\d{4}-\d{2}-\d{2}\.db$/;

/** Download one database backup. Owner only; the name is checked, never a path. */
export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  if (!(await isOwner())) return new Response("Not found", { status: 404 });
  const { name } = await ctx.params;
  if (!NAME.test(name)) return new Response("Not found", { status: 404 });
  const file = path.join(backupsDir(), name);
  try {
    const info = await stat(file);
    const body = Readable.toWeb(createReadStream(file)) as ReadableStream;
    return new Response(body, {
      headers: {
        "Content-Type": "application/vnd.sqlite3",
        "Content-Length": String(info.size),
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
