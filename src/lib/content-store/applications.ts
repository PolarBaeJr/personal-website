// The private job-application tracker, in the content DB: applications and
// their status history. Builtins and relative .ts imports only, so plain
// node scripts can use it too. Statuses are plain strings here; the
// callers validate them. Dates are "YYYY-MM-DD"; the other times come from
// SQLite (UTC, "YYYY-MM-DD HH:MM:SS").
import type { DatabaseSync } from "node:sqlite";
import { transaction } from "./db.ts";

export type ApplicationRow = {
  id: number;
  company: string;
  role: string;
  status: string;
  dateApplied: string;
  deadline: string | null;
  url: string | null;
  location: string | null;
  notes: string | null;
  resumeType: string | null;
  resumeVersion: number | null;
  createdAt: string;
  updatedAt: string;
};

export type TransitionRow = {
  id: number;
  applicationId: number;
  from: string | null;
  to: string;
  at: string;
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
  date_applied: string;
  deadline: string | null;
  url: string | null;
  location: string | null;
  notes: string | null;
  resume_type: string | null;
  resume_version: number | null;
  created_at: string;
  updated_at: string;
};

type TransitionDbRow = {
  id: number;
  application_id: number;
  from_status: string | null;
  to_status: string;
  at: string;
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
};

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

// Newest first.
export function listApplications(
  db: DatabaseSync,
  opts: { status?: string } = {},
): ApplicationRow[] {
  const rows =
    opts.status === undefined
      ? db.prepare("SELECT * FROM applications ORDER BY date_applied DESC, id DESC").all()
      : db
          .prepare(
            "SELECT * FROM applications WHERE status = ? ORDER BY date_applied DESC, id DESC",
          )
          .all(opts.status);
  return (rows as ApplicationDbRow[]).map(toApplication);
}

export function getApplication(db: DatabaseSync, id: number): ApplicationRow | undefined {
  const row = db.prepare("SELECT * FROM applications WHERE id = ?").get(id) as
    | ApplicationDbRow
    | undefined;
  return row && toApplication(row);
}

// Oldest first.
export function listTransitions(db: DatabaseSync, applicationId: number): TransitionRow[] {
  const rows = db
    .prepare("SELECT * FROM application_transitions WHERE application_id = ? ORDER BY at, id")
    .all(applicationId) as TransitionDbRow[];
  return rows.map(toTransition);
}

export function listAllTransitions(db: DatabaseSync): TransitionRow[] {
  const rows = db
    .prepare("SELECT * FROM application_transitions ORDER BY application_id, at, id")
    .all() as TransitionDbRow[];
  return rows.map(toTransition);
}

// Adds the application and the first entry of its history (from nothing to
// its status). Returns the new id.
export function insertApplication(
  db: DatabaseSync,
  a: ApplicationFields,
  first: { at: string; note: string; actor: string },
): number {
  return transaction(db, () => {
    const result = db
      .prepare(
        `INSERT INTO applications
           (company, role, status, date_applied, deadline, url, location, notes, resume_type, resume_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      );
    const id = Number(result.lastInsertRowid);
    db.prepare(
      `INSERT INTO application_transitions (application_id, from_status, to_status, at, note, actor)
       VALUES (?, NULL, ?, ?, ?, ?)`,
    ).run(id, a.status, first.at, first.note, first.actor);
    return id;
  });
}

// Sets the given columns. transition appends a history entry; firstAt moves
// the date of the first entry (when the applied date changes). False if
// there is no such application.
export function updateApplication(
  db: DatabaseSync,
  id: number,
  fields: Partial<ApplicationFields>,
  opts: {
    transition?: { from: string; to: string; at: string; note: string; actor: string };
    firstAt?: string;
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
    if (opts.firstAt !== undefined) {
      db.prepare(
        `UPDATE application_transitions SET at = ?
         WHERE id = (SELECT MIN(id) FROM application_transitions WHERE application_id = ?)`,
      ).run(opts.firstAt, id);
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
