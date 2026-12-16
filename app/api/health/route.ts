import { access, constants } from "node:fs/promises";
import { NextResponse } from "next/server";
import { dataDir } from "@/lib/json-kv";

export const dynamic = "force-dynamic";

/**
 * Liveness probe for the Docker HEALTHCHECK: no external call. Also
 * says whether DATA_DIR is writable, since a bind mount owned by root
 * makes every cache write fail with only a log line.
 */
export async function GET() {
  const dataWritable = await access(dataDir(), constants.W_OK).then(
    () => true,
    () => false,
  );
  return NextResponse.json(
    { ok: true, dataWritable },
    { headers: { "Cache-Control": "no-store" } },
  );
}
