// What a sync run reports back: the plan in the shape the API returns.
// Pure, relative .ts imports only.
import type { ApplicationStatus } from "../statuses.ts";
import { COLUMN_TITLES, HEADER_ROW, columnLetter } from "./sheet-layout.ts";
import { countCells, sheetUpdates } from "./plan.ts";
import type { Change, Conflict, SheetUpdate, SyncPlan } from "./plan.ts";
import type { RowNote } from "./sheet-row.ts";

export type SyncCounts = {
  // Rows on the sheet that aren't empty.
  sheetRows: number;
  created: number;
  updatedFromSheet: number;
  statusChanges: number;
  // Rows that get a value or status from the site.
  writeBackRows: number;
  appendedRows: number;
  conflicts: number;
  unchanged: number;
  missingFromSheet: number;
  deletedOnSite: number;
  skipped: number;
  needsReview: number;
  // Cells in sheetUpdates (for a dry run: the cells a real run would give).
  sheetCells: number;
};

export type SyncReport = {
  dryRun: boolean;
  sheet: {
    tab: string;
    headerRow: number;
    // The letter of each column the sync found or will add.
    columns: Record<string, string>;
    // Columns the sheet doesn't have; those fields were left alone.
    missingColumns: string[];
    // Letters of columns whose header the sync doesn't know.
    ignoredColumns: string[];
  };
  counts: SyncCounts;
  statusTotals: Record<ApplicationStatus, number>;
  changes: Change[];
  conflicts: Conflict[];
  problems: RowNote[];
  warnings: RowNote[];
  needsReview: SyncPlan["needsReview"];
  missingFromSheet: SyncPlan["missingFromSheet"];
  deletedOnSite: SyncPlan["deletedOnSite"];
  // The cells to write to the sheet. Always empty for a dry run, so nothing
  // is written before the site has taken the changes.
  sheetUpdates: SheetUpdate[];
  valueInput: "USER_ENTERED";
  next: string;
};

// ids: the id each new application got, by its row. Empty for a dry run.
export function buildReport(
  plan: SyncPlan,
  opts: { dryRun: boolean; ids?: ReadonlyMap<number, number> },
): SyncReport {
  const ids = opts.ids ?? new Map<number, number>();
  const updates = sheetUpdates(plan, ids);
  // A dry run can't know the new ids, but each one is a cell to write.
  const sheetCells = countCells(updates) + (opts.dryRun ? plan.creates.length : 0);
  const changes = plan.changes.map((change) =>
    change.action === "create" ? { ...change, id: ids.get(change.row) ?? null } : change,
  );
  const count = (...actions: Change["action"][]) =>
    changes.filter((change) => actions.includes(change.action)).length;
  const counts: SyncCounts = {
    sheetRows: plan.sheetRows,
    created: plan.creates.length,
    updatedFromSheet: count("from_sheet", "both"),
    statusChanges: changes.filter((change) => change.status && change.action !== "create").length,
    writeBackRows: count("to_sheet", "both"),
    appendedRows: count("append"),
    conflicts: plan.conflicts.length,
    unchanged: plan.unchanged,
    missingFromSheet: plan.missingFromSheet.length,
    deletedOnSite: plan.deletedOnSite.length,
    skipped: plan.skipped,
    needsReview: plan.needsReview.length,
    sheetCells,
  };
  const nothing = changes.length === 0 && sheetCells === 0;
  let next: string;
  if (opts.dryRun) {
    next = nothing
      ? "Nothing to do: the sheet and the site already match. Still tell the owner about any problems, warnings, needsReview, missingFromSheet and deletedOnSite listed here."
      : "This was a dry run: nothing was changed. Show the owner the counts, conflicts, problems and needsReview. When they agree, call again with this sync id and dry run off.";
  } else {
    next =
      updates.length === 0
        ? "Done. Nothing needs writing to the sheet."
        : "The site is up to date. Now write every range in sheetUpdates to the sheet, all of them, with the value input option in valueInput. Then read the sheet again and run a dry run; it should report nothing to do.";
  }
  return {
    dryRun: opts.dryRun,
    sheet: {
      tab: plan.tab,
      headerRow: HEADER_ROW,
      columns: Object.fromEntries(
        Object.entries(plan.layout.columns).map(([name, col]) => [name, columnLetter(col)]),
      ),
      missingColumns: plan.layout.missingColumns.map((name) => COLUMN_TITLES[name]),
      ignoredColumns: plan.layout.ignoredColumns,
    },
    counts,
    statusTotals: plan.statusTotals,
    changes,
    conflicts: plan.conflicts,
    problems: plan.problems,
    warnings: plan.warnings,
    needsReview: plan.needsReview,
    missingFromSheet: plan.missingFromSheet,
    deletedOnSite: plan.deletedOnSite,
    sheetUpdates: opts.dryRun ? [] : updates,
    valueInput: "USER_ENTERED",
    next,
  };
}
