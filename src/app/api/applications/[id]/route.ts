import { loadApplication, parseApplicationId } from "@/lib/applications/data";
import { authorize, json, logError, readJsonBody, requestActor } from "@/lib/resume-api";
import { deleteApplication, updateApplication } from "@/lib/write/applications";
import { writeResponse } from "@/lib/write/result";

type Ctx = RouteContext<"/api/applications/[id]">;

// One application with its status history, oldest change first.
export async function GET(req: Request, ctx: Ctx) {
  const denied = authorize(req);
  if (denied) return denied;
  const id = parseApplicationId((await ctx.params).id);
  if (id === null) return json({ error: "application_not_found" }, 404);
  try {
    const application = loadApplication(id);
    if (!application) return json({ error: "application_not_found" }, 404);
    return json(application);
  } catch (e) {
    logError("GET /api/applications/[id]", e);
    return json({ error: "internal" }, 500);
  }
}

// Body: only the fields to change; null clears an optional one. A new
// status adds a history entry dated statusDate (today if left out).
export async function PATCH(req: Request, ctx: Ctx) {
  const denied = authorize(req);
  if (denied) return denied;
  const id = parseApplicationId((await ctx.params).id);
  if (id === null) return json({ error: "application_not_found" }, 404);
  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    return writeResponse(updateApplication(id, body, requestActor(req)), 200);
  } catch (e) {
    logError("PATCH /api/applications/[id]", e);
    return json({ error: "internal" }, 500);
  }
}

// For good: the status history goes too.
export async function DELETE(req: Request, ctx: Ctx) {
  const denied = authorize(req);
  if (denied) return denied;
  const id = parseApplicationId((await ctx.params).id);
  if (id === null) return json({ error: "application_not_found" }, 404);
  try {
    return writeResponse(deleteApplication(id), 200);
  } catch (e) {
    logError("DELETE /api/applications/[id]", e);
    return json({ error: "internal" }, 500);
  }
}
