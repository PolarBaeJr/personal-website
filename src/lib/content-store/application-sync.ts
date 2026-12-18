// The Google Sheet sync's side of the content DB: what each application
// remembers of its sheet row, the rows staged between a dry run and the
// real run, and the writes of a real run. Builtins and relative .ts imports
// only, so plain node scripts can use it too. Nothing here deletes an
// application.
import type { DatabaseSync } from "node:sqlite";
import { isApplicationStatus } from "../applications/statuses.ts";
import { planSync } from "../applications/sync/plan.ts";
import type { SheetInputRow, SiteApp, Snapshot, SyncPlan } from "../applications/sync/plan.ts";
import { buildReport } from "../applications/sync/report.ts";
import type { SyncReport } from "../applications/sync/report.ts";
import { SYNC_FIELDS } from "../applications/sync/sheet-row.ts";
import type { SyncField } from "../applications/sync/sheet-row.ts";

const COLUMNS: Record<SyncField, string> = {
  company: "company",
  role: "role",
  contact: "contact",
  location: "location",
  workMode: "work_mode",
  url: "url",
  deadline: "deadline",
  payPackage: "pay_package",
  dateApplied: "date_applied",
  notes: "notes",
  appliedVia: "applied_via",
  term: "term",
};

// A stored snapshot, or null if it is missing or damaged. Never throws: a
// JSON error would quote the stored text, which holds contact details.
function readSnapshot(text: string | null): Snapshot | null {
  if (text === null) return null;
  try {
    const value = JSON.parse(text) as Partial<Snapshot> | null;
    if (
      value === null ||
      typeof value !== "object" ||
      value.v !== 1 ||
      typeof value.fields !== "object" ||
      value.fields === null ||
      typeof value.rounds !== "object" ||
      value.rounds === null ||
      typeof value.status !== "string" ||
      !isApplicationStatus(value.status)
    ) {
      return null;
    }
    return value as Snapshot;
  } catch {
    return null;
  }
}

// Every application as the sync sees it, with its history oldest first.
export function listSyncStates(db: DatabaseSync): SiteApp[] {
  const rows = db
    .prepare(
      `SELECT id, status, sheet_key, sheet_snapshot, ${Object.values(COLUMNS).join(", ")}
       FROM applications ORDER BY id`,
    )
    .all() as (Record<string, string | null> & { id: number; status: string })[];
  const history = new Map<number, SiteApp["history"]>();
  const transitions = db
    .prepare("SELECT id, application_id, to_status, at FROM application_transitions ORDER BY id")
    .all() as { id: number; application_id: number; to_status: string; at: string | null }[];
  for (const t of transitions) {
    const entry = { id: t.id, to: t.to_status, at: t.at };
    const list = history.get(t.application_id);
    if (list) list.push(entry);
    else history.set(t.application_id, [entry]);
  }
  return rows.flatMap((row) => {
    // Everything stored went through the schema; a status this code
    // doesn't know is left out of the sync and not touched.
    if (!isApplicationStatus(row.status)) return [];
    return [
      {
        id: row.id,
        status: row.status,
        fields: Object.fromEntries(
          SYNC_FIELDS.map((field) => [field, row[COLUMNS[field]]]),
        ) as Record<SyncField, string | null>,
        sheetKey: row.sheet_key,
        snapshot: readSnapshot(row.sheet_snapshot),
        history: history.get(row.id) ?? [],
      },
    ];
  });
}

// Writes what the plan says: new applications with their history, changed
// fields, new history entries (all marked with the actor), and what each
// application now remembers of its row. Call it inside a transaction.
// Returns the id of each new application by its sheet row.
export function applyPlan(db: DatabaseSync, plan: SyncPlan, actor: string): Map<number, number> {
  const ids = new Map<number, number>();
  const addEntry = db.prepare(
    `INSERT INTO application_transitions (application_id, from_status, to_status, at, note, actor)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const insert = db.prepare(
    `INSERT INTO applications
       (${SYNC_FIELDS.map((field) => COLUMNS[field]).join(", ")}, status,
        sheet_key, sheet_snapshot, sheet_synced_at)
     VALUES (${SYNC_FIELDS.map(() => "?").join(", ")}, ?, ?, ?, CURRENT_TIMESTAMP)`,
  );
  for (const create of plan.creates) {
    const result = insert.run(
      ...SYNC_FIELDS.map((field) => create.fields[field]),
      create.status,
      create.sheetKey,
      JSON.stringify(create.snapshot),
    );
    const id = Number(result.lastInsertRowid);
    ids.set(create.row, id);
    for (const entry of create.history) {
      addEntry.run(id, entry.from, entry.to, entry.at, entry.note, actor);
    }
  }
  for (const update of plan.updates) {
    const fields = SYNC_FIELDS.filter((field) => field in update.fields);
    const sets = fields.map((field) => `${COLUMNS[field]} = ?`);
    const values: (string | null)[] = fields.map((field) => update.fields[field] ?? null);
    if (update.status !== undefined) {
      sets.push("status = ?");
      values.push(update.status);
    }
    // updated_at only moves when something the owner can see changed.
    if (sets.length > 0) sets.push("updated_at = CURRENT_TIMESTAMP");
    sets.push("sheet_key = ?", "sheet_snapshot = ?", "sheet_synced_at = CURRENT_TIMESTAMP");
    values.push(update.sheetKey, JSON.stringify(update.snapshot));
    db.prepare(`UPDATE applications SET ${sets.join(", ")} WHERE id = ?`).run(...values, update.id);
    if (update.moveApplied) {
      db.prepare("UPDATE application_transitions SET at = ? WHERE id = ? AND application_id = ?").run(
        update.moveApplied.at,
        update.moveApplied.transitionId,
        update.id,
      );
    }
    for (const entry of update.transitions) {
      addEntry.run(update.id, entry.from, entry.to, entry.at, entry.note, actor);
    }
  }
  return ids;
}

// Plans a sync of these sheet rows against the applications stored now
// and, unless it is a dry run, applies it. A string is the reason the
// sheet can't be synced, in plain words. Call it inside a transaction when
// it is not a dry run.
export function syncSheet(
  db: DatabaseSync,
  opts: { tab: string; rows: readonly SheetInputRow[]; dryRun: boolean; actor: string },
): SyncReport | string {
  const plan = planSync(opts.tab, opts.rows, listSyncStates(db));
  if (typeof plan === "string") return plan;
  if (opts.dryRun) return buildReport(plan, { dryRun: true });
  return buildReport(plan, { dryRun: false, ids: applyPlan(db, plan, opts.actor) });
}

// ---- Rows staged between the dry run and the real run ----

export type StagedRun = {
  tab: string;
  rows: SheetInputRow[];
  // The dry run has been done on these rows.
  complete: boolean;
  applied: boolean;
};

// Staged rows nobody came back for within a day are dropped.
export function purgeStaged(db: DatabaseSync): void {
  db.prepare(
    "DELETE FROM application_sync_runs WHERE applied_at IS NULL AND created_at < datetime('now', '-1 day')",
  ).run();
}

export function getStaged(db: DatabaseSync, syncId: string): StagedRun | undefined {
  const row = db
    .prepare("SELECT rows, complete, applied_at FROM application_sync_runs WHERE sync_id = ?")
    .get(syncId) as { rows: string | null; complete: number; applied_at: string | null } | undefined;
  if (!row) return undefined;
  let staged: { tab?: unknown; rows?: unknown } = {};
  try {
    staged = row.rows === null ? {} : (JSON.parse(row.rows) as typeof staged);
  } catch {}
  return {
    tab: typeof staged.tab === "string" ? staged.tab : "",
    rows: Array.isArray(staged.rows) ? (staged.rows as SheetInputRow[]) : [],
    complete: row.complete === 1,
    applied: row.applied_at !== null,
  };
}

// Stores the rows read so far under the sync id, replacing what was there.
export function stageRows(
  db: DatabaseSync,
  syncId: string,
  staged: { tab: string; rows: readonly SheetInputRow[]; complete: boolean },
  actor: string,
): void {
  db.prepare(
    `INSERT INTO application_sync_runs (sync_id, rows, complete, actor) VALUES (?, ?, ?, ?)
     ON CONFLICT(sync_id) DO UPDATE SET rows = excluded.rows, complete = excluded.complete`,
  ).run(syncId, JSON.stringify({ tab: staged.tab, rows: staged.rows }), staged.complete ? 1 : 0, actor);
}

// The numbers the admin page shows for the last sync. Counts only: nothing
// from a cell is kept.
export type SyncSummary = { added: number; updated: number; sentBack: number; needLook: number };

// Marks the run as applied, keeps its counts and drops its rows.
export function finishRun(db: DatabaseSync, syncId: string, summary: SyncSummary): void {
  db.prepare(
    `UPDATE application_sync_runs
     SET rows = NULL, summary = ?, applied_at = CURRENT_TIMESTAMP WHERE sync_id = ?`,
  ).run(JSON.stringify(summary), syncId);
}

export function lastAppliedRun(
  db: DatabaseSync,
): { appliedAt: string; summary: SyncSummary } | undefined {
  const row = db
    .prepare(
      `SELECT applied_at, summary FROM application_sync_runs
       WHERE applied_at IS NOT NULL ORDER BY applied_at DESC, id DESC LIMIT 1`,
    )
    .get() as { applied_at: string; summary: string | null } | undefined;
  if (!row) return undefined;
  const summary: SyncSummary = { added: 0, updated: 0, sentBack: 0, needLook: 0 };
  try {
    const stored = JSON.parse(row.summary ?? "{}") as Partial<SyncSummary>;
    for (const key of Object.keys(summary) as (keyof SyncSummary)[]) {
      if (typeof stored[key] === "number") summary[key] = stored[key];
    }
  } catch {}
  return { appliedAt: row.applied_at, summary };
}
