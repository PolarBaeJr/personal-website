// Works out what a sync between the Google Sheet and the site has to do,
// without doing any of it. Each field is compared three ways: the sheet
// now, the site now, and the sheet as it was read at the last sync (the
// snapshot). Whichever side changed since then wins; if both did, the sheet
// wins and the clash is reported. The snapshot is always the sheet as read,
// never the site's value, so a change the site sends back that never
// reaches the sheet is simply sent again next time instead of being undone.
// Nothing here deletes an application. Messages never repeat what a cell
// says. Pure, relative .ts imports only.
import { formatSheetDate } from "../dates.ts";
import { APPLICATION_STATUSES, STATUS_LABELS } from "../statuses.ts";
import type { ApplicationStatus } from "../statuses.ts";
import { deriveStatus, effectiveStatus, newHistory, notesHint, parseStatusCell } from "./derive.ts";
import type { HistoryEntry } from "./derive.ts";
import { HEADER_ROW, a1Range, columnIndex, columnLetter, locateColumns } from "./sheet-layout.ts";
import type { ColumnName, Layout } from "./sheet-layout.ts";
import { SYNC_FIELDS, cleanSiteValue, convertRow, rowKey, sheetText } from "./sheet-row.ts";
import type { FieldValues, Rounds, RowNote, SheetRow, SyncField } from "./sheet-row.ts";

// A row as the Sheets connector gives it: its number on the sheet and its
// cells as shown, from column A.
export type SheetInputRow = { row: number; cells: string[] };

// The sheet row as it was read at the last sync.
export type Snapshot = {
  v: 1;
  fields: FieldValues;
  status: ApplicationStatus;
  rounds: Rounds;
};

// An application as the sync sees it.
export type SiteApp = {
  id: number;
  status: ApplicationStatus;
  fields: Record<SyncField, string | null>;
  sheetKey: string | null;
  snapshot: Snapshot | null;
  // Oldest first.
  history: { id: number; to: string; at: string | null }[];
};

export type PlanCreate = {
  row: number;
  fields: Record<SyncField, string | null>;
  status: ApplicationStatus;
  history: HistoryEntry[];
  sheetKey: string;
  snapshot: Snapshot;
};

export type PlanUpdate = {
  id: number;
  row: number;
  // Only the fields the sheet changes on the site.
  fields: FieldValues;
  status?: ApplicationStatus;
  transitions: { from: ApplicationStatus; to: ApplicationStatus; at: string | null; note: string }[];
  // The day of the entry where the application was sent follows a changed
  // Date Applied.
  moveApplied?: { transitionId: number; at: string | null };
  sheetKey: string;
  snapshot: Snapshot;
};

export type CellWrite = { row: number; col: number; value: string };

export type SheetUpdate = { range: string; values: string[][] };

export type Change = {
  row: number;
  id: number | null;
  company: string;
  role: string;
  // create: new on the site. from_sheet: the sheet changed the site.
  // to_sheet: the site's change goes to the sheet. both: some of each.
  // append: an application the sheet doesn't have gets a new row.
  action: "create" | "from_sheet" | "to_sheet" | "both" | "append";
  fields: string[];
  status?: { from: ApplicationStatus | null; to: ApplicationStatus; source: "sheet" | "site" };
};

export type Conflict = {
  row: number;
  id: number;
  field: string;
  sheet: string | null;
  site: string | null;
};

export type SyncPlan = {
  tab: string;
  layout: Layout;
  creates: PlanCreate[];
  updates: PlanUpdate[];
  // Every cell to write, apart from the Site ID of each new application,
  // which is only known once it has been added.
  writes: CellWrite[];
  sheetRows: number;
  unchanged: number;
  skipped: number;
  changes: Change[];
  conflicts: Conflict[];
  problems: RowNote[];
  warnings: RowNote[];
  needsReview: {
    row: number;
    company: string;
    role: string;
    proposedStatus: ApplicationStatus | null;
    reason: string;
  }[];
  missingFromSheet: { id: number; company: string; role: string }[];
  deletedOnSite: { row: number; siteId: number; company: string; role: string }[];
  // How many applications are at each status once the plan is applied.
  statusTotals: Record<ApplicationStatus, number>;
};

// Text the sheet would otherwise read as a formula, a number or a date is
// written with a leading apostrophe, which Sheets hides and takes to mean
// "exactly this text".
const TEXT_FIELDS: SyncField[] = [
  "company",
  "role",
  "contact",
  "location",
  "payPackage",
  "notes",
  "appliedVia",
  "term",
];

function cellValue(field: SyncField, value: string | null): string {
  if (value === null) return "";
  if (field === "dateApplied" || field === "deadline") return formatSheetDate(value);
  const text = sheetText(field, value) ?? "";
  return TEXT_FIELDS.includes(field) && /^[=+\-@'0-9]/.test(text) ? `'${text}` : text;
}

function latestDay(history: { at: string | null }[]): string | null {
  return history.reduce<string | null>(
    (max, entry) => (entry.at !== null && (max === null || entry.at > max) ? entry.at : max),
    null,
  );
}

function rowList(rows: number[]): string {
  const sorted = [...rows].sort((a, b) => a - b);
  return sorted.length === 2
    ? `${sorted[0]} and ${sorted[1]}`
    : `${sorted.slice(0, -1).join(", ")} and ${sorted[sorted.length - 1]}`;
}

// A string is the reason the sheet can't be synced at all, in plain words.
export function planSync(tab: string, input: readonly SheetInputRow[], apps: readonly SiteApp[]): SyncPlan | string {
  const header = input.find((entry) => entry.row === HEADER_ROW);
  if (!header) {
    return `Row ${HEADER_ROW} (the column headers) wasn't sent. Read the sheet from row ${HEADER_ROW} down and send every row with its real row number.`;
  }
  const layout = locateColumns(header.cells);
  if (typeof layout === "string") return layout;
  const { columns } = layout;

  const plan: SyncPlan = {
    tab,
    layout,
    creates: [],
    updates: [],
    writes: layout.headerWrites.map(({ col, value }) => ({ row: HEADER_ROW, col, value })),
    sheetRows: 0,
    unchanged: 0,
    skipped: 0,
    changes: [],
    conflicts: [],
    problems: [],
    warnings: [],
    needsReview: [],
    missingFromSheet: [],
    deletedOnSite: [],
    statusTotals: Object.fromEntries(APPLICATION_STATUSES.map((status) => [status, 0])) as Record<
      ApplicationStatus,
      number
    >,
  };
  const write = (row: number, name: ColumnName, value: string) => {
    const col = columns[name];
    if (col !== undefined) plan.writes.push({ row, col, value });
  };
  const letter = (name: ColumnName): string | null => {
    const col = columns[name];
    return col === undefined ? null : columnLetter(col);
  };

  // ---- Read the rows ----

  const rows: SheetRow[] = [];
  // Applications whose row is on the sheet but can't be used this time.
  const held = new Set<number>();
  const data = input.filter((entry) => entry.row > HEADER_ROW).sort((a, b) => a.row - b.row);
  for (const entry of data) {
    const result = convertRow(columns, entry.row, entry.cells);
    if (result.kind === "blank") continue;
    plan.sheetRows++;
    if (result.kind === "skip") {
      plan.skipped++;
      plan.problems.push(...result.problems);
      const idCol = columns.siteId;
      const idText = idCol === undefined ? "" : (entry.cells[idCol] ?? "").trim();
      if (/^[1-9]\d{0,8}$/.test(idText)) held.add(Number(idText));
      continue;
    }
    rows.push(result.row);
    plan.warnings.push(...result.row.warnings);
  }

  // ---- Which row is which application ----

  const byId = new Map(apps.map((app) => [app.id, app]));
  const linked = new Map<number, SheetRow>();
  const toCreate: SheetRow[] = [];
  const reject = (row: SheetRow, name: ColumnName, message: string) => {
    plan.skipped++;
    plan.problems.push({ row: row.row, column: letter(name), message });
    if (row.siteId !== null) held.add(row.siteId);
  };

  const withId = new Map<number, SheetRow[]>();
  for (const row of rows) {
    if (row.siteId === null) continue;
    const group = withId.get(row.siteId);
    if (group) group.push(row);
    else withId.set(row.siteId, [row]);
  }
  for (const [id, group] of withId) {
    const app = byId.get(id);
    if (!app) {
      // Deleted on the site. Reported, and never added back.
      for (const row of group) {
        plan.deletedOnSite.push({
          row: row.row,
          siteId: id,
          company: row.fields.company ?? "",
          role: row.fields.role ?? "",
        });
      }
      continue;
    }
    const keeper = group.find((row) => row.key === app.sheetKey) ?? group[0];
    linked.set(id, keeper);
    for (const row of group) {
      if (row === keeper) continue;
      reject(
        row,
        "siteId",
        `This row has the same Site ID as row ${keeper.row}. If it is a different job, clear its Site ID; if it is a copy, remove it.`,
      );
    }
  }

  const withoutId = rows.filter((row) => row.siteId === null);
  const sameKey = new Map<string, SheetRow[]>();
  for (const row of withoutId) {
    const group = sameKey.get(row.key);
    if (group) group.push(row);
    else sameKey.set(row.key, [row]);
  }
  for (const row of withoutId) {
    const group = sameKey.get(row.key) ?? [];
    if (group.length > 1) {
      reject(
        row,
        "role",
        `Rows ${rowList(group.map((other) => other.row))} have the same company and job title, and none has a Site ID yet. Change one of them so the sync can tell them apart.`,
      );
      continue;
    }
    const free = apps.filter((app) => !linked.has(app.id) && !held.has(app.id));
    const match =
      free.find((app) => app.sheetKey === row.key) ??
      free.find(
        (app) =>
          app.sheetKey === null &&
          app.snapshot === null &&
          rowKey(app.fields.company ?? "", app.fields.role ?? "") === row.key,
      );
    if (match) linked.set(match.id, row);
    else toCreate.push(row);
  }

  // ---- New applications ----

  const review = (row: SheetRow, status: ApplicationStatus, dateApplied: string | null, notes: string | null) => {
    const who = { row: row.row, company: row.fields.company ?? "", role: row.fields.role ?? "" };
    if (status !== "saved" && dateApplied === null) {
      plan.needsReview.push({
        ...who,
        proposedStatus: null,
        reason: "This counts as applied for, but there is no Date Applied. Add the day on the sheet if you know it.",
      });
    }
    const hint = notesHint(status, notes);
    if (hint) plan.needsReview.push({ ...who, ...hint });
  };

  const readStatus = (row: SheetRow) => {
    const derived = deriveStatus(row.rounds, row.fields.dateApplied ?? null);
    const cell = parseStatusCell(row.statusCell);
    if (row.statusCell !== "" && cell === null) {
      plan.warnings.push({
        row: row.row,
        column: letter("status"),
        message: "The Status cell isn't one of the statuses the site knows, so it was read as empty.",
      });
    }
    if (derived.assumedApplied) {
      plan.warnings.push({
        row: row.row,
        column: letter("applied"),
        message: "Applied? isn't Yes, but other columns say this was applied for, so it counts as applied.",
      });
    }
    return { derived, cell, status: effectiveStatus(cell, derived.status) };
  };

  const writeStatusCell = (row: SheetRow, cell: ApplicationStatus | null, status: ApplicationStatus) => {
    if (cell === status) return false;
    write(row.row, "status", STATUS_LABELS[status]);
    return true;
  };

  for (const row of toCreate) {
    const { cell, status } = readStatus(row);
    const fields = Object.fromEntries(
      SYNC_FIELDS.map((field) => [field, row.fields[field] ?? null]),
    ) as Record<SyncField, string | null>;
    const { history, droppedDays } = newHistory(row.rounds, fields.dateApplied, status);
    if (droppedDays > 0) {
      plan.warnings.push({
        row: row.row,
        column: null,
        message: "One of this row's dates is earlier than the one before it, so that step of the history has no day.",
      });
    }
    plan.creates.push({
      row: row.row,
      fields,
      status,
      history,
      sheetKey: row.key,
      snapshot: { v: 1, fields: { ...row.fields }, status, rounds: row.rounds },
    });
    writeStatusCell(row, cell, status);
    plan.changes.push({
      row: row.row,
      id: null,
      company: fields.company ?? "",
      role: fields.role ?? "",
      action: "create",
      fields: [],
      status: { from: null, to: status, source: "sheet" },
    });
    plan.statusTotals[status]++;
    review(row, status, fields.dateApplied, fields.notes);
  }

  // ---- Applications that have a row ----

  for (const [id, row] of linked) {
    const app = byId.get(id);
    if (!app) continue;
    const snap = app.snapshot;
    const set: FieldValues = {};
    const snapFields: FieldValues = { ...(snap?.fields ?? {}) };
    const fromSheet: string[] = [];
    const toSheet: string[] = [];

    // The status. With nothing on record and an empty Status cell, the
    // site's own status stands in for the cell, so an outcome that was only
    // ever recorded on the site is not lost at the first sync.
    const { derived, cell, status: read } = readStatus(row);
    const sheetStatus = snap === null && cell === null ? effectiveStatus(app.status, derived.status) : read;
    let finalStatus = app.status;
    let source: "sheet" | "site" | null = null;
    if (sheetStatus !== app.status) {
      if (snap !== null && sheetStatus === snap.status) source = "site";
      else {
        source = "sheet";
        finalStatus = sheetStatus;
        const clash = snap !== null ? app.status !== snap.status : cell !== null;
        if (clash) {
          plan.conflicts.push({ row: row.row, id, field: "status", sheet: sheetStatus, site: app.status });
        }
      }
    }

    for (const field of SYNC_FIELDS) {
      if (!(field in row.fields)) continue;
      const sheet = row.fields[field] ?? null;
      snapFields[field] = sheet;
      const site = cleanSiteValue(field, app.fields[field]);
      if (sheet === site) continue;
      const known = snap !== null && field in snap.fields;
      const base = known ? (snap?.fields[field] ?? null) : null;
      let sheetWins: boolean;
      // A saved job has no applied date on the site, and that says nothing
      // about the day: the status decides which side's date stands.
      if (field === "dateApplied" && finalStatus === "saved") sheetWins = false;
      else if (field === "dateApplied" && app.status === "saved") sheetWins = true;
      else if (known && sheet === base) sheetWins = false;
      else if (known && site === base) sheetWins = true;
      else if (!known && sheet === null) sheetWins = false;
      else if (!known && site === null) sheetWins = true;
      else {
        sheetWins = true;
        plan.conflicts.push({ row: row.row, id, field, sheet, site });
      }
      if (sheetWins) {
        set[field] = sheet;
        fromSheet.push(field);
      } else {
        write(row.row, field, cellValue(field, site));
        toSheet.push(field);
      }
    }

    // A saved job never has an applied date.
    let finalDate = "dateApplied" in set ? (set.dateApplied ?? null) : app.fields.dateApplied;
    if (finalStatus === "saved" && finalDate !== null) {
      set.dateApplied = null;
      finalDate = null;
    }

    const update: PlanUpdate = {
      id,
      row: row.row,
      fields: set,
      transitions: [],
      sheetKey: row.key,
      snapshot: { v: 1, fields: snapFields, status: read, rounds: row.rounds },
    };

    // A changed Date Applied moves the day of the entry where the
    // application was sent, when that fits between the entries around it.
    const days = app.history.map((entry) => ({ ...entry }));
    if ("dateApplied" in set && app.status !== "saved" && finalStatus !== "saved") {
      const index = days.findIndex((entry) => entry.to !== "saved");
      if (index >= 0) {
        const before = latestDay(days.slice(0, index));
        const after = days
          .slice(index + 1)
          .reduce<string | null>((min, e) => (e.at !== null && (min === null || e.at < min) ? e.at : min), null);
        if (finalDate !== null && ((before !== null && finalDate < before) || (after !== null && finalDate > after))) {
          plan.warnings.push({
            row: row.row,
            column: letter("dateApplied"),
            message: "Date Applied doesn't fit between the other days in this application's history, so the history kept its days.",
          });
        } else {
          update.moveApplied = { transitionId: days[index].id, at: finalDate };
          days[index].at = finalDate;
        }
      }
    }

    const dated = (at: string | null): string | null => {
      const latest = latestDay(days);
      if (at !== null && latest !== null && at < latest) {
        plan.warnings.push({
          row: row.row,
          column: null,
          message: "The sheet's day for this change is earlier than the last change in the site's history, so the new entry has no day.",
        });
        return null;
      }
      return at;
    };
    if (source === "sheet") {
      update.status = finalStatus;
      const fromColumns = finalStatus === derived.status;
      const day = !fromColumns ? null : finalStatus === "applied" ? finalDate : derived.at;
      update.transitions.push({
        from: app.status,
        to: finalStatus,
        at: dated(day),
        note: fromColumns ? derived.note : "",
      });
      fromSheet.push("status");
    } else if (
      finalStatus === "interview" &&
      snap !== null &&
      snap.rounds.round2 !== "yes" &&
      row.rounds.round2 === "yes" &&
      derived.status === "interview"
    ) {
      // The second round, for an application already at interview.
      update.transitions.push({
        from: "interview",
        to: "interview",
        at: dated(derived.at),
        note: derived.note,
      });
      fromSheet.push("status");
    }

    // The sheet's side of the status: the Status cell always ends up saying
    // what the site says, and Applied? follows a status the site set.
    const wroteStatus = writeStatusCell(row, cell, finalStatus);
    if (source === "site") {
      let wroteApplied = false;
      if (finalStatus !== "saved" && row.rounds.applied !== "yes") {
        write(row.row, "applied", "Yes");
        wroteApplied = true;
      } else if (finalStatus === "saved" && row.rounds.applied === "yes") {
        write(row.row, "applied", "");
        wroteApplied = true;
      }
      if (wroteStatus || wroteApplied) toSheet.push("status");
      else {
        plan.warnings.push({
          row: row.row,
          column: letter("status"),
          message: `The site says ${STATUS_LABELS[finalStatus]}, but this row's own columns say ${STATUS_LABELS[sheetStatus]}. The sync never changes the interview and offer columns, so the two will keep differing until you change one side.`,
        });
      }
    }
    if (row.siteId !== id) write(row.row, "siteId", String(id));

    plan.updates.push(update);
    plan.statusTotals[finalStatus]++;
    const company = ("company" in set ? set.company : app.fields.company) ?? "";
    const role = ("role" in set ? set.role : app.fields.role) ?? "";
    if (fromSheet.length === 0 && toSheet.length === 0) plan.unchanged++;
    else {
      plan.changes.push({
        row: row.row,
        id,
        company,
        role,
        action: toSheet.length === 0 ? "from_sheet" : fromSheet.length === 0 ? "to_sheet" : "both",
        fields: [...new Set([...fromSheet, ...toSheet])],
        ...(source === null ? {} : { status: { from: source === "sheet" ? app.status : sheetStatus, to: finalStatus, source } }),
      });
    }
    review(row, finalStatus, finalDate, "notes" in set ? (set.notes ?? null) : app.fields.notes);
  }

  // ---- Applications that have no row ----

  let nextRow = Math.max(HEADER_ROW, ...input.map((entry) => entry.row)) + 1;
  for (const app of apps) {
    if (linked.has(app.id)) continue;
    plan.statusTotals[app.status]++;
    if (held.has(app.id)) continue;
    const company = app.fields.company ?? "";
    const role = app.fields.role ?? "";
    if (app.sheetKey !== null || app.snapshot !== null) {
      // It had a row once. Reported only: nothing is deleted.
      plan.missingFromSheet.push({ id: app.id, company, role });
      continue;
    }
    // Never on the sheet: it gets a new row at the bottom. Nothing is
    // recorded for it until that row is read back.
    const row = nextRow++;
    for (const field of SYNC_FIELDS) {
      const value = cellValue(field, cleanSiteValue(field, app.fields[field]));
      if (value !== "") write(row, field, value);
    }
    if (app.status !== "saved") write(row, "applied", "Yes");
    write(row, "status", STATUS_LABELS[app.status]);
    write(row, "siteId", String(app.id));
    plan.changes.push({ row, id: app.id, company, role, action: "append", fields: [] });
  }

  return plan;
}

// The cell writes as as few rectangles as cover exactly those cells. ids
// gives the Site ID of each new application by its row, once they exist.
export function sheetUpdates(plan: SyncPlan, ids: ReadonlyMap<number, number> = new Map()): SheetUpdate[] {
  const siteId = plan.layout.columns.siteId;
  const cells = new Map<number, Map<number, string>>();
  const put = ({ row, col, value }: CellWrite) => {
    const line = cells.get(row);
    if (line) line.set(col, value);
    else cells.set(row, new Map([[col, value]]));
  };
  plan.writes.forEach(put);
  if (siteId !== undefined) {
    for (const [row, id] of ids) put({ row, col: siteId, value: String(id) });
  }

  // Runs of neighbouring cells on a row, then runs of rows with the same
  // span.
  type Run = { row: number; first: number; values: string[][] };
  const open = new Map<string, Run>();
  const runs: Run[] = [];
  for (const row of [...cells.keys()].sort((a, b) => a - b)) {
    const line = cells.get(row) ?? new Map<number, string>();
    const cols = [...line.keys()].sort((a, b) => a - b);
    let start = 0;
    for (let i = 1; i <= cols.length; i++) {
      if (i < cols.length && cols[i] === cols[i - 1] + 1) continue;
      const span = cols.slice(start, i);
      const values = span.map((col) => line.get(col) ?? "");
      const key = `${span[0]}:${span[span.length - 1]}`;
      const above = open.get(key);
      if (above && above.row + above.values.length === row) above.values.push(values);
      else {
        const run = { row, first: span[0], values: [values] };
        open.set(key, run);
        runs.push(run);
      }
      start = i;
    }
  }
  return runs.map((run) => ({
    range: a1Range(
      plan.tab,
      run.first,
      run.row,
      run.first + run.values[0].length - 1,
      run.row + run.values.length - 1,
    ),
    values: run.values,
  }));
}

export function countCells(updates: readonly SheetUpdate[]): number {
  return updates.reduce((sum, update) => sum + update.values.reduce((n, line) => n + line.length, 0), 0);
}

// What the sheet's rows look like once the updates are written the way
// Sheets takes typed-in values: a leading apostrophe means "this exact
// text" and is not shown. For the checks, and for nothing else.
export function applySheetUpdates(rows: readonly SheetInputRow[], updates: readonly SheetUpdate[]): SheetInputRow[] {
  const byRow = new Map(rows.map((entry) => [entry.row, [...entry.cells]]));
  for (const update of updates) {
    const match = /!([A-Z]+)(\d+)(?::[A-Z]+\d+)?$/.exec(update.range);
    if (!match) throw new Error("bad range");
    const first = columnIndex(match[1]);
    const top = Number(match[2]);
    update.values.forEach((line, r) => {
      const cells = byRow.get(top + r) ?? [];
      line.forEach((value, c) => {
        while (cells.length <= first + c) cells.push("");
        cells[first + c] = value.startsWith("'") ? value.slice(1) : value;
      });
      byRow.set(top + r, cells);
    });
  }
  return [...byRow.entries()].sort((a, b) => a[0] - b[0]).map(([row, cells]) => ({ row, cells }));
}

// How many applications hold something the sheet doesn't have yet: a value
// or status that differs from the sheet as last read, or no row at all.
export function countWaiting(apps: readonly SiteApp[]): number {
  return apps.filter((app) => {
    const snap = app.snapshot;
    if (snap === null) return app.sheetKey === null;
    if (snap.status !== app.status) return true;
    return SYNC_FIELDS.some(
      (field) => field in snap.fields && (snap.fields[field] ?? null) !== cleanSiteValue(field, app.fields[field]),
    );
  }).length;
}
