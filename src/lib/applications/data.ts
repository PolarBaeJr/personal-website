import "server-only";
import type {
  Application,
  ApplicationDetail,
  Transition,
} from "@/lib/applications/schema";
import type { ApplicationStatus } from "@/lib/applications/statuses";
import { getWriteContentDb } from "@/lib/content-data";
import {
  getApplication,
  listAllTransitions,
  listApplications,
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

export function loadApplications(status?: ApplicationStatus): Application[] {
  return listApplications(getWriteContentDb(), { status }).map(toApplication);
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

export function parseApplicationId(raw: string): number | null {
  return /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : null;
}

// Everything the charts are built from. today is the server's local date.
export function loadChartInputs(): {
  applications: Application[];
  transitions: Transition[];
  today: string;
} {
  return {
    applications: loadApplications(),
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
