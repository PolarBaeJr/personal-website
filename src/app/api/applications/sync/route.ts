import { authorize, json, logError, readJsonBody, requestActor } from "@/lib/resume-api";
import { syncApplications } from "@/lib/write/application-sync";
import { writeResponse } from "@/lib/write/result";

// The two-way sync with the owner's Google Sheet. Body: { rows?: [{ row,
// cells }], dryRun? (true), syncId?, more? (false), sheet? ("Sheet1") }.
// A dry run plans the sync from the rows and keeps them under a syncId; the
// real run ({ syncId, dryRun: false }) applies it and returns sheetUpdates,
// the cells to write back to the sheet. Never deletes an application.
export async function POST(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    return writeResponse(syncApplications(body, requestActor(req)), 200);
  } catch (e) {
    logError("POST /api/applications/sync", e);
    return json({ error: "internal" }, 500);
  }
}
