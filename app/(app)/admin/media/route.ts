import { isOwner } from "@/lib/owner";
import { MAX_UPLOAD_BYTES, saveUpload } from "@/lib/media";

/**
 * Owner-only upload of a picture for a layout block. A route handler
 * rather than a server action so large photos aren't cut by the server
 * actions' body limit; the file is converted to AVIF + WebP at once.
 */
export async function POST(request: Request) {
  if (!(await isOwner())) return Response.json({ error: "notOwner" }, { status: 403 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_UPLOAD_BYTES + 64 * 1024) return Response.json({ error: "tooBig" }, { status: 413 });
  let file: File | null = null;
  try {
    const form = await request.formData();
    const value = form.get("file");
    file = value instanceof File ? value : null;
  } catch {
    file = null;
  }
  if (!file) return Response.json({ error: "notImage" }, { status: 400 });
  const result = await saveUpload(Buffer.from(await file.arrayBuffer()));
  if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
  return Response.json({ id: result.id, width: result.width, height: result.height });
}
