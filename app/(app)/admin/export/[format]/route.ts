import { getListenHistory } from "@/lib/listen-history";
import {
  EXPORT_CONTENT_TYPE,
  exportChunks,
  exportFileName,
  isExportFormat,
} from "@/lib/history-export";
import { ownerUsername } from "@/lib/owner-name";
import { isOwner } from "@/lib/owner";

export const dynamic = "force-dynamic";

/**
 * Download the whole cached listening history, as CSV or as JSON in
 * ListenBrainz's own shape. Owner only (404 otherwise, like backups).
 * Streamed in chunks so a long history never sits in one string.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ format: string }> }) {
  if (!(await isOwner())) return new Response("Not found", { status: 404 });
  const { format } = await ctx.params;
  if (!isExportFormat(format)) return new Response("Not found", { status: 404 });

  const { listens } = await getListenHistory();
  const chunks = exportChunks(listens, format);
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(next.value));
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": EXPORT_CONTENT_TYPE[format],
      "Content-Disposition": `attachment; filename="${exportFileName(ownerUsername(), format, new Date())}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
