import "server-only";
import type {
  Application,
  ApplicationDetail,
  Transition,
} from "@/lib/applications/schema";
import type { ApplicationStatus } from "@/lib/applications/statuses";
import { countWaiting } from "@/lib/applications/sync/plan";
import { getWriteContentDb } from "@/lib/content-data";
import {
  lastAppliedRun,
  listSyncStates,
  type SyncSummary,
} from "@/lib/content-store/application-sync";
import {
  getApplication,
  listAllTransitions,
  listApplications,
  listTerms,
  listTransitions,
  localToday,
  type ApplicationRow,
  type TransitionRow,
} from "@/lib/content-store/applications";
import { getVariantMeta } from "@/lib/resume";
import { getWriteDb } from "@/lib/resume-data";
import { listVersions } from "@/lib/resume-store/db";
import { RESUME_TYPES, type ResumeType } from "@/lib/resume-types";

// Uncached reads of the application tracker for the admin pages and the
// API, always from the write DB: the read-only handle never migrates, so it
// may not have these tables yet.

// Everything stored went through the schema, so the statuses and résumé
// types are known values.
function toApplication(row: ApplicationRow): Application {
  return row as Application;
}

function toTransition(row: TransitionRow): Transition {
  return row as Transition;
}

// term: null means the applications that have no term.
export function loadApplications(
  opts: { status?: ApplicationStatus; term?: string | null } = {},
): Application[] {
  return listApplications(getWriteContentDb(), opts).map(toApplication);
}

// Every term in use, in order, with how many applications have it.
export function loadTerms(): { term: string; count: number }[] {
  return listTerms(getWriteContentDb());
}

// A ?term= value: left out is every application (undefined), empty is the
// ones with no term (null), anything else is that term as written.
export function parseTermParam(raw: string | null | undefined): string | null | undefined {
  if (raw === null || raw === undefined) return undefined;
  return raw === "" ? null : raw;
}

export function loadApplication(id: number): ApplicationDetail | undefined {
  const db = getWriteContentDb();
  const row = getApplication(db, id);
  if (!row) return undefined;
  return { ...toApplication(row), history: listTransitions(db, id).map(toTransition) };
}

export function loadAllTransitions(): Transition[] {
  return listAllTransitions(getWriteContentDb()).map(toTransition);
}

// What the admin page says about the Google Sheet sync: when it last ran,
// its counts, and how many applications hold something the sheet doesn't
// have yet. Null when no sync has ever run.
export function loadSyncStatus(): { appliedAt: string; summary: SyncSummary; waiting: number } | null {
  const db = getWriteContentDb();
  const last = lastAppliedRun(db);
  if (!last) return null;
  return { ...last, waiting: countWaiting(listSyncStates(db)) };
}

export function parseApplicationId(raw: string): number | null {
  return /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : null;
}

// Everything the charts are built from, for every application or for one
// term (null: the ones with no term). today is the server's local date. The
// status changes of applications outside the term are harmless: the charts
// only look up the ones they were given.
export function loadChartInputs(term?: string | null): {
  applications: Application[];
  transitions: Transition[];
  today: string;
} {
  return {
    applications: loadApplications({ term }),
    transitions: loadAllTransitions(),
    today: localToday(getWriteContentDb()),
  };
}

export type ResumeChoice = {
  type: ResumeType;
  label: string;
  versions: { versionNo: number; note: string; isCurrent: boolean }[];
};

// The résumé versions an application can point at, newest first. Reads what
// is stored without seeding (seeding compiles TeX).
export function loadResumeChoices(): ResumeChoice[] {
  const db = getWriteDb();
  return RESUME_TYPES.map((type) => ({
    type,
    label: getVariantMeta(type).label,
    versions: listVersions(db, type).map(({ versionNo, note, isCurrent }) => ({
      versionNo,
      note,
      isCurrent,
    })),
  }));
}
