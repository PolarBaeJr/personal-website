import { authorize, json, logError, readJsonBody, requestActor } from "@/lib/resume-api";
import { batchApplications } from "@/lib/write/applications";
import { writeResponse } from "@/lib/write/result";

// Several creates and updates in one request. Body: { actions: [{ action:
// "create", data } | { action: "update", id, data }] }, 1 to 50 actions.
// data is the body of POST /api/applications or PATCH
// /api/applications/<id>. Each action is applied on its own, in order; the
// answer is 200 with a per-action report even when some fail. Never deletes
// an application.
export async function POST(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    return writeResponse(batchApplications(body, requestActor(req)), 200);
  } catch (e) {
    logError("POST /api/applications/batch", e);
    return json({ error: "internal" }, 500);
  }
}
