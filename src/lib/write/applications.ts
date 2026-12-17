import "server-only";
import { loadApplication } from "@/lib/applications/data";
import {
  validateCreate,
  validateUpdate,
  type ApplicationDetail,
} from "@/lib/applications/schema";
import { getWriteContentDb } from "@/lib/content-data";
import {
  deleteApplication as deleteApplicationRow,
  getApplication,
  insertApplication,
  listTransitions,
  localToday,
  updateApplication as updateApplicationRow,
  type ApplicationFields,
} from "@/lib/content-store/applications";
import type { Issue } from "@/lib/content-store/schema";
import { getWriteDb } from "@/lib/resume-data";
import { getCurrentMeta, getVersion } from "@/lib/resume-store/db";
import { isResumeType } from "@/lib/resume-types";
import { fail, invalid, type WriteResult } from "@/lib/write/result";

// Writes for the private job-application tracker. Nothing cached reads
// applications, so there is nothing to revalidate. They are never public,
// so the private phone and address check isn't applied either.

type ResumeLink = { resumeType: string | null; resumeVersion: number | null };

// The résumé version to store: the given one if it exists, or the type's
// current version when only the type is given. Never seeds (that compiles
// TeX).
function resolveResume(type: string, version: number | undefined): ResumeLink | Issue {
  if (!isResumeType(type)) return { path: "resumeType", message: "unknown résumé type" };
  const db = getWriteDb();
  if (version === undefined) {
    const current = getCurrentMeta(db, type);
    if (!current) return { path: "resumeType", message: "this résumé type has no version yet" };
    return { resumeType: type, resumeVersion: current.versionNo };
  }
  if (!getVersion(db, type, version)) {
    return { path: "resumeVersion", message: `the ${type} résumé has no version ${version}` };
  }
  return { resumeType: type, resumeVersion: version };
}

function saved(id: number): WriteResult<ApplicationDetail> {
  const detail = loadApplication(id);
  return detail ? { ok: true, version: detail } : fail(404, "application_not_found");
}

// Adds an application and the first entry of its history.
export function createApplication(data: unknown, actor: string): WriteResult<ApplicationDetail> {
  const checked = validateCreate(data);
  if (!checked.ok) return invalid(checked.issues);
  const input = checked.data;
  let resume: ResumeLink = { resumeType: null, resumeVersion: null };
  if (input.resumeType !== undefined) {
    const found = resolveResume(input.resumeType, input.resumeVersion);
    if ("path" in found) return invalid([found]);
    resume = found;
  }
  const db = getWriteContentDb();
  const dateApplied = input.dateApplied ?? localToday(db);
  const id = insertApplication(
    db,
    {
      company: input.company,
      role: input.role,
      status: input.status ?? "applied",
      dateApplied,
      deadline: input.deadline ?? null,
      url: input.url ?? null,
      location: input.location ?? null,
      notes: input.notes ?? null,
      ...resume,
    },
    { at: dateApplied, note: input.statusNote ?? "", actor },
  );
  return saved(id);
}

// Changes only the keys in the patch. A different status appends a history
// entry; the history is never rewritten, apart from the first entry's date
// following dateApplied.
export function updateApplication(
  id: number,
  patch: unknown,
  actor: string,
): WriteResult<ApplicationDetail> {
  const db = getWriteContentDb();
  const current = getApplication(db, id);
  if (!current) return fail(404, "application_not_found");
  const checked = validateUpdate(patch);
  if (!checked.ok) return invalid(checked.issues);
  const input = checked.data;
  const history = listTransitions(db, id);
  const issues: Issue[] = [];

  const fields: Partial<ApplicationFields> = {};
  if (input.company !== undefined) fields.company = input.company;
  if (input.role !== undefined) fields.role = input.role;
  if (input.deadline !== undefined) fields.deadline = input.deadline;
  if (input.url !== undefined) fields.url = input.url;
  if (input.location !== undefined) fields.location = input.location;
  if (input.notes !== undefined) fields.notes = input.notes;

  // The résumé type and version are set, or cleared, together.
  const { resumeType, resumeVersion } = input;
  if (resumeType === null && typeof resumeVersion === "number") {
    issues.push({ path: "resumeVersion", message: "clear resumeType and resumeVersion together" });
  } else if (resumeType === null || (resumeType === undefined && resumeVersion === null)) {
    fields.resumeType = null;
    fields.resumeVersion = null;
  } else if (resumeVersion === null) {
    issues.push({ path: "resumeVersion", message: "clear resumeType and resumeVersion together" });
  } else if (resumeType !== undefined || resumeVersion !== undefined) {
    const type = resumeType ?? current.resumeType;
    if (type === null) {
      issues.push({ path: "resumeVersion", message: "needs resumeType too" });
    } else {
      const found = resolveResume(type, resumeVersion);
      if ("path" in found) issues.push(found);
      else Object.assign(fields, found);
    }
  }

  // Moving the applied date moves the first history entry with it, but not
  // past the entry after it.
  let firstAt: string | undefined;
  if (input.dateApplied !== undefined && input.dateApplied !== current.dateApplied) {
    const second = history[1];
    if (second && input.dateApplied > second.at) {
      issues.push({
        path: "dateApplied",
        message: `must not be after the next status change (${second.at})`,
      });
    }
    fields.dateApplied = input.dateApplied;
    firstAt = input.dateApplied;
  }

  let transition: { from: string; to: string; at: string; note: string; actor: string } | undefined;
  if (input.status !== undefined && input.status !== current.status) {
    const at = input.statusDate ?? localToday(db);
    const previous =
      history.length === 1 && firstAt !== undefined ? firstAt : history[history.length - 1]?.at;
    if (previous !== undefined && at < previous) {
      issues.push({
        path: "statusDate",
        message: `must not be before the previous status change (${previous})`,
      });
    }
    fields.status = input.status;
    transition = { from: current.status, to: input.status, at, note: input.statusNote ?? "", actor };
  } else if (input.statusDate !== undefined) {
    issues.push({ path: "statusDate", message: "only goes with a change of status" });
  } else if (input.statusNote !== undefined) {
    issues.push({ path: "statusNote", message: "only goes with a change of status" });
  }

  if (issues.length > 0) return invalid(issues);
  if (!updateApplicationRow(db, id, fields, { transition, firstAt })) {
    return fail(404, "application_not_found");
  }
  return saved(id);
}

// For good: the history goes too, and there is no restore.
export function deleteApplication(id: number): WriteResult<{ id: number; deleted: true }> {
  if (!deleteApplicationRow(getWriteContentDb(), id)) return fail(404, "application_not_found");
  return { ok: true, version: { id, deleted: true } };
}
