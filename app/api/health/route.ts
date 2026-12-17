import { access, constants } from "node:fs/promises";
import { NextResponse } from "next/server";
import { dataDir, getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Liveness probe for the Docker HEALTHCHECK: no external call. Also
 * says whether DATA_DIR is writable, since a bind mount owned by root
 * makes every cache write fail with only a log line, and whether the
 * SQLite database opened.
 */
export async function GET() {
  const dataWritable = await access(dataDir(), constants.W_OK).then(
    () => true,
    () => false,
  );
  let database = false;
  try {
    database = getDb()?.sqlite.prepare("SELECT 1 AS ok").get() !== undefined;
  } catch {
    database = false;
  }
  return NextResponse.json(
    { ok: true, dataWritable, database },
    { headers: { "Cache-Control": "no-store" } },
  );
}
