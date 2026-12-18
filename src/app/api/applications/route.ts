import {
  loadAllTransitions,
  loadApplications,
  loadTerms,
  parseTermParam,
} from "@/lib/applications/data";
import { summarize } from "@/lib/applications/stats";
import { isApplicationStatus } from "@/lib/applications/statuses";
import { authorize, json, logError, readJsonBody, requestActor } from "@/lib/resume-api";
import { createApplication } from "@/lib/write/applications";
import { writeResponse } from "@/lib/write/result";

// Every application, newest first, or only those with ?status= and ?term=
// (an empty term means the ones with no term). The summary covers all of
// them, or all of the term when one is given, whatever the status. terms
// lists every term in use.
export async function GET(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  try {
    const query = new URL(req.url).searchParams;
    const status = query.get("status");
    if (status !== null && !isApplicationStatus(status)) {
      return json({ error: "unknown_status" }, 400);
    }
    const all = loadApplications({ term: parseTermParam(query.get("term")) });
    return json({
      applications: status === null ? all : all.filter((a) => a.status === status),
      summary: summarize(all, loadAllTransitions()),
      terms: loadTerms(),
    });
  } catch (e) {
    logError("GET /api/applications", e);
    return json({ error: "internal" }, 500);
  }
}

// Body: { company, role, status?, dateApplied? (null: day not known),
// deadline?, url?, location?, notes?, contact?, workMode?, payPackage?,
// appliedVia?, term?, resumeType?, resumeVersion?, statusNote? }.
export async function POST(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    return writeResponse(createApplication(body, requestActor(req)));
  } catch (e) {
    logError("POST /api/applications", e);
    return json({ error: "internal" }, 500);
  }
}
