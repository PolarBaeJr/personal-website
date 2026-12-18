// The private job-application tracker, in the content DB: applications and
// their status history. Builtins and relative .ts imports only, so plain
// node scripts can use it too. Statuses are plain strings here; the
// callers validate them. Dates are "YYYY-MM-DD"; the other times come from
// SQLite (UTC, "YYYY-MM-DD HH:MM:SS"). A null dateApplied is a saved job or
// a day nobody recorded, and a null "at" is a status change whose day
// nobody recorded.
import type { DatabaseSync } from "node:sqlite";
import { compareTerms } from "../applications/statuses.ts";
import { transaction } from "./db.ts";

export type ApplicationRow = {
  id: number;
  company: string;
  role: string;
  status: string;
  dateApplied: string | null;
  deadline: string | null;
  url: string | null;
  location: string | null;
  notes: string | null;
  resumeType: string | null;
  resumeVersion: number | null;
  contact: string | null;
  workMode: string | null;
  payPackage: string | null;
  appliedVia: string | null;
  term: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TransitionRow = {
  id: number;
  applicationId: number;
  from: string | null;
  to: string;
  at: string | null;
  note: string;
  actor: string;
  recordedAt: string;
};

// The columns a caller can set.
export type ApplicationFields = Omit<ApplicationRow, "id" | "createdAt" | "updatedAt">;

type ApplicationDbRow = {
  id: number;
  company: string;
  role: string;
  status: string;
  date_applied: string | null;
  deadline: string | null;
  url: string | null;
  location: string | null;
  notes: string | null;
  resume_type: string | null;
  resume_version: number | null;
  contact: string | null;
  work_mode: string | null;
  pay_package: string | null;
  applied_via: string | null;
  term: string | null;
  created_at: string;
  updated_at: string;
};

type TransitionDbRow = {
  id: number;
  application_id: number;
  from_status: string | null;
  to_status: string;
  at: string | null;
  note: string;
  actor: string;
  recorded_at: string;
};

const COLUMNS: Record<keyof ApplicationFields, string> = {
  company: "company",
  role: "role",
  status: "status",
  dateApplied: "date_applied",
  deadline: "deadline",
  url: "url",
  location: "location",
  notes: "notes",
  resumeType: "resume_type",
  resumeVersion: "resume_version",
  contact: "contact",
  workMode: "work_mode",
  payPackage: "pay_package",
  appliedVia: "applied_via",
  term: "term",
};

// Named one by one, so what the sheet sync keeps (sheet_snapshot and the
// rest) is never loaded here.
const SELECT_APPLICATION = `SELECT id, ${Object.values(COLUMNS).join(", ")}, created_at, updated_at
  FROM applications`;
const SELECT_TRANSITION = `SELECT id, application_id, from_status, to_status, at, note, actor, recorded_at
  FROM application_transitions`;

function toApplication(row: ApplicationDbRow): ApplicationRow {
  return {
    id: row.id,
    company: row.company,
    role: row.role,
    status: row.status,
    dateApplied: row.date_applied,
    deadline: row.deadline,
    url: row.url,
    location: row.location,
    notes: row.notes,
    resumeType: row.resume_type,
    resumeVersion: row.resume_version,
    contact: row.contact,
    workMode: row.work_mode,
    payPackage: row.pay_package,
    appliedVia: row.applied_via,
    term: row.term,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toTransition(row: TransitionDbRow): TransitionRow {
  return {
    id: row.id,
    applicationId: row.application_id,
    from: row.from_status,
    to: row.to_status,
    at: row.at,
    note: row.note,
    actor: row.actor,
    recordedAt: row.recorded_at,
  };
}

// Today in the server's time zone (TZ), as YYYY-MM-DD.
export function localToday(db: DatabaseSync): string {
  const row = db.prepare("SELECT date('now', 'localtime') AS d").get() as { d: string };
  return row.d;
}

// Newest first, those without an applied date last. term: null means the
// applications that have no term.
export function listApplications(
  db: DatabaseSync,
  opts: { status?: string; term?: string | null } = {},
): ApplicationRow[] {
  const where: string[] = [];
  const values: string[] = [];
  if (opts.status !== undefined) {
    where.push("status = ?");
    values.push(opts.status);
  }
  if (opts.term === null) where.push("term IS NULL");
  else if (opts.term !== undefined) {
    where.push("term = ?");
    values.push(opts.term);
  }
  const rows = db
    .prepare(
      `${SELECT_APPLICATION}${where.length > 0 ? ` WHERE ${where.join(" AND ")}` : ""}
       ORDER BY date_applied IS NULL, date_applied DESC, id DESC`,
    )
    .all(...values);
  return (rows as ApplicationDbRow[]).map(toApplication);
}

export function getApplication(db: DatabaseSync, id: number): ApplicationRow | undefined {
  const row = db.prepare(`${SELECT_APPLICATION} WHERE id = ?`).get(id) as
    | ApplicationDbRow
    | undefined;
  return row && toApplication(row);
}

// Every term in use with how many applications have it: the ones that start
// with a year and month first, in order, then the rest by name.
export function listTerms(db: DatabaseSync): { term: string; count: number }[] {
  const rows = db
    .prepare(
      "SELECT term, COUNT(*) AS count FROM applications WHERE term IS NOT NULL GROUP BY term",
    )
    .all() as { term: string; count: number }[];
  return rows
    .map((row) => ({ term: row.term, count: row.count }))
    .sort((a, b) => compareTerms(a.term, b.term));
}

// Oldest first: the order the changes were written down in.
export function listTransitions(db: DatabaseSync, applicationId: number): TransitionRow[] {
  const rows = db
    .prepare(`${SELECT_TRANSITION} WHERE application_id = ? ORDER BY id`)
    .all(applicationId) as TransitionDbRow[];
  return rows.map(toTransition);
}

export function listAllTransitions(db: DatabaseSync): TransitionRow[] {
  const rows = db
    .prepare(`${SELECT_TRANSITION} ORDER BY application_id, id`)
    .all() as TransitionDbRow[];
  return rows.map(toTransition);
}

// Adds the application and the first entry of its history (from nothing to
// its status). Returns the new id.
export function insertApplication(
  db: DatabaseSync,
  a: ApplicationFields,
  first: { at: string | null; note: string; actor: string },
): number {
  return transaction(db, () => {
    const result = db
      .prepare(
        `INSERT INTO applications
           (company, role, status, date_applied, deadline, url, location, notes, resume_type,
            resume_version, contact, work_mode, pay_package, applied_via, term)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        a.company,
        a.role,
        a.status,
        a.dateApplied,
        a.deadline,
        a.url,
        a.location,
        a.notes,
        a.resumeType,
        a.resumeVersion,
        a.contact,
        a.workMode,
        a.payPackage,
        a.appliedVia,
        a.term,
      );
    const id = Number(result.lastInsertRowid);
    db.prepare(
      `INSERT INTO application_transitions (application_id, from_status, to_status, at, note, actor)
       VALUES (?, NULL, ?, ?, ?, ?)`,
    ).run(id, a.status, first.at, first.note, first.actor);
    return id;
  });
}

// Sets the given columns. transition appends a history entry; moveAt
// changes the day of one existing entry (when the applied date changes).
// False if there is no such application.
export function updateApplication(
  db: DatabaseSync,
  id: number,
  fields: Partial<ApplicationFields>,
  opts: {
    transition?: { from: string; to: string; at: string | null; note: string; actor: string };
    moveAt?: { transitionId: number; at: string | null };
  } = {},
): boolean {
  return transaction(db, () => {
    const keys = (Object.keys(COLUMNS) as (keyof ApplicationFields)[]).filter(
      (key) => fields[key] !== undefined,
    );
    const sets = [...keys.map((key) => `${COLUMNS[key]} = ?`), "updated_at = CURRENT_TIMESTAMP"];
    const result = db
      .prepare(`UPDATE applications SET ${sets.join(", ")} WHERE id = ?`)
      .run(...keys.map((key) => fields[key] as string | number | null), id);
    if (Number(result.changes) === 0) return false;
    if (opts.moveAt) {
      db.prepare("UPDATE application_transitions SET at = ? WHERE id = ? AND application_id = ?").run(
        opts.moveAt.at,
        opts.moveAt.transitionId,
        id,
      );
    }
    if (opts.transition) {
      const t = opts.transition;
      db.prepare(
        `INSERT INTO application_transitions (application_id, from_status, to_status, at, note, actor)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, t.from, t.to, t.at, t.note, t.actor);
    }
    return true;
  });
}

// Removes the application; its history goes with it (ON DELETE CASCADE).
export function deleteApplication(db: DatabaseSync, id: number): boolean {
  return Number(db.prepare("DELETE FROM applications WHERE id = ?").run(id).changes) > 0;
}
