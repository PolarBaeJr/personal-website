import "server-only";
import { z } from "zod";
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
  const status = input.status ?? "applied";
  // A saved job has no applied date, and its first entry is the day it was
  // saved. Otherwise the date is today unless one is given; null means the
  // day isn't known, and then the first entry has no day either.
  const dateApplied =
    status === "saved"
      ? null
      : input.dateApplied === undefined
        ? localToday(db)
        : input.dateApplied;
  const id = insertApplication(
    db,
    {
      company: input.company,
      role: input.role,
      status,
      dateApplied,
      deadline: input.deadline ?? null,
      url: input.url ?? null,
      location: input.location ?? null,
      notes: input.notes ?? null,
      contact: input.contact ?? null,
      workMode: input.workMode ?? null,
      payPackage: input.payPackage ?? null,
      appliedVia: input.appliedVia ?? null,
      term: input.term ?? null,
      ...resume,
    },
    {
      at: status === "saved" ? localToday(db) : dateApplied,
      note: input.statusNote ?? "",
      actor,
    },
  );
  return saved(id);
}

// Changes only the keys in the patch. A different status appends a history
// entry; the history is never rewritten, apart from the day of the entry
// where the application was sent, which follows dateApplied.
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
  if (input.contact !== undefined) fields.contact = input.contact;
  if (input.workMode !== undefined) fields.workMode = input.workMode;
  if (input.payPackage !== undefined) fields.payPackage = input.payPackage;
  if (input.appliedVia !== undefined) fields.appliedVia = input.appliedVia;
  if (input.term !== undefined) fields.term = input.term;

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

  const finalStatus = input.status ?? current.status;
  const statusChanges = finalStatus !== current.status;
  const leavingSaved = current.status === "saved" && statusChanges;
  let moveAt: { transitionId: number; at: string | null } | undefined;
  // The day of the new history entry, when a day was given for it.
  let changeAt = input.statusDate;

  if (finalStatus === "saved") {
    if (input.dateApplied != null) {
      issues.push({ path: "dateApplied", message: "a saved job has no applied date" });
    }
    if (current.dateApplied !== null) fields.dateApplied = null;
  } else if (leavingSaved) {
    // The new entry is the one where the application was sent.
    if (input.dateApplied === undefined) {
      fields.dateApplied = input.statusDate ?? localToday(db);
    } else {
      fields.dateApplied = input.dateApplied;
      changeAt ??= input.dateApplied ?? undefined;
    }
  } else if (input.dateApplied !== undefined && input.dateApplied !== current.dateApplied) {
    // Moving the applied date moves the day of the entry where the
    // application was sent, but not past the entries around it.
    const index = history.findIndex((entry) => entry.to !== "saved");
    const date = input.dateApplied;
    if (index >= 0 && date !== null) {
      const before = history
        .slice(0, index)
        .reduce<string | null>((max, e) => (e.at !== null && (max === null || e.at > max) ? e.at : max), null);
      const after = history
        .slice(index + 1)
        .reduce<string | null>((min, e) => (e.at !== null && (min === null || e.at < min) ? e.at : min), null);
      if (before !== null && date < before) {
        issues.push({
          path: "dateApplied",
          message: `must not be before the status change before it (${before})`,
        });
      }
      if (after !== null && date > after) {
        issues.push({
          path: "dateApplied",
          message: `must not be after the next status change (${after})`,
        });
      }
    }
    fields.dateApplied = date;
    if (index >= 0) moveAt = { transitionId: history[index].id, at: date };
  }

  let transition:
    | { from: string; to: string; at: string | null; note: string; actor: string }
    | undefined;
  if (statusChanges) {
    const at = changeAt ?? localToday(db);
    // Entries without a day don't hold a later one back.
    const previous = history.reduce<string | null>((max, entry) => {
      const day = moveAt && entry.id === moveAt.transitionId ? moveAt.at : entry.at;
      return day !== null && (max === null || day > max) ? day : max;
    }, null);
    if (previous !== null && at < previous) {
      issues.push({
        path: "statusDate",
        message: `must not be before the previous status change (${previous})`,
      });
    }
    fields.status = finalStatus;
    transition = { from: current.status, to: finalStatus, at, note: input.statusNote ?? "", actor };
  } else if (input.statusDate !== undefined) {
    issues.push({ path: "statusDate", message: "only goes with a change of status" });
  } else if (input.statusNote !== undefined) {
    issues.push({ path: "statusNote", message: "only goes with a change of status" });
  }

  if (issues.length > 0) return invalid(issues);
  if (!updateApplicationRow(db, id, fields, { transition, moveAt })) {
    return fail(404, "application_not_found");
  }
  return saved(id);
}

const MAX_BATCH_ACTIONS = 50;

// Only the envelope is checked here; data goes to createApplication or
// updateApplication as it is.
const batchSchema = z
  .object({
    actions: z
      .array(
        z.discriminatedUnion("action", [
          z.object({ action: z.literal("create"), data: z.unknown() }).strict(),
          z
            .object({
              action: z.literal("update"),
              id: z.number().int().positive(),
              data: z.unknown(),
            })
            .strict(),
        ]),
      )
      .min(1)
      .max(MAX_BATCH_ACTIONS),
  })
  .strict();

export type BatchActionResult =
  | {
      index: number;
      action: "create" | "update";
      ok: true;
      id: number;
      company: string;
      role: string;
    }
  | {
      index: number;
      action: "create" | "update";
      ok: false;
      // The application an update was for.
      id?: number;
      error: string;
      issues?: Issue[];
    };

export type BatchResult = { succeeded: number; failed: number; results: BatchActionResult[] };

// Several creates and updates in one call. Not all-or-nothing: each action
// is checked and applied on its own, in order, and one that fails doesn't
// stop or undo the others. Never deletes.
export function batchApplications(data: unknown, actor: string): WriteResult<BatchResult> {
  const parsed = batchSchema.safeParse(data);
  if (!parsed.success) {
    return invalid(
      parsed.error.issues.map(
        (issue): Issue => ({ path: issue.path.join("."), message: issue.message }),
      ),
    );
  }
  const results: BatchActionResult[] = [];
  parsed.data.actions.forEach((item, index) => {
    const target = item.action === "update" ? { id: item.id } : {};
    try {
      const result =
        item.action === "create"
          ? createApplication(item.data, actor)
          : updateApplication(item.id, item.data, actor);
      if (result.ok) {
        const { id, company, role } = result.version;
        results.push({ index, action: item.action, ok: true, id, company, role });
      } else {
        results.push({
          index,
          action: item.action,
          ok: false,
          ...target,
          error: result.error,
          issues: result.issues,
        });
      }
    } catch (e) {
      console.error(`batchApplications: action ${index}: ${(e as Error).message}`);
      results.push({ index, action: item.action, ok: false, ...target, error: "internal" });
    }
  });
  const succeeded = results.filter((result) => result.ok).length;
  return {
    ok: true,
    version: { succeeded, failed: results.length - succeeded, results },
  };
}

// For good: the history goes too, and there is no restore.
export function deleteApplication(id: number): WriteResult<{ id: number; deleted: true }> {
  if (!deleteApplicationRow(getWriteContentDb(), id)) return fail(404, "application_not_found");
  return { ok: true, version: { id, deleted: true } };
}
