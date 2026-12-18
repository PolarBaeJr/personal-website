import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { DEFAULT_TAB, HEADER_ROW } from "@/lib/applications/sync/sheet-layout";
import type { SheetInputRow } from "@/lib/applications/sync/plan";
import type { SyncReport } from "@/lib/applications/sync/report";
import { getWriteContentDb } from "@/lib/content-data";
import {
  finishRun,
  getStaged,
  purgeStaged,
  stageRows,
  syncSheet,
} from "@/lib/content-store/application-sync";
import { transaction } from "@/lib/content-store/db";
import type { Issue } from "@/lib/content-store/schema";
import { invalid, type WriteResult } from "@/lib/write/result";

// The two-way sync between the owner's Google Sheet and the application
// tracker. The caller (Claude, through the Sheets connector) reads the
// sheet and sends its rows here; a dry run plans and keeps the rows under a
// sync id; the real run takes only that id, so the rows are typed out once.
// Error messages name rows, columns and fields, never what a cell says.

const MAX_ROWS = 2000;
const MAX_CELLS = 80;
const MAX_CELL_CHARS = 20000;

const syncSchema = z
  .object({
    rows: z
      .array(
        z
          .object({
            row: z.number().int().min(1).max(100000),
            cells: z.array(z.string().max(MAX_CELL_CHARS)).max(MAX_CELLS),
          })
          .strict(),
      )
      .max(MAX_ROWS)
      .optional(),
    dryRun: z.boolean().default(true),
    syncId: z.uuid().optional(),
    more: z.boolean().default(false),
    sheet: z.string().trim().min(1).max(100).default(DEFAULT_TAB),
  })
  .strict();

export type SyncResult = ({ syncId: string } & SyncReport) | { syncId: string; staged: number; next: string };

function problem(path: string, message: string): WriteResult<never> {
  return invalid([{ path, message }]);
}

export function syncApplications(data: unknown, actor: string): WriteResult<SyncResult> {
  const parsed = syncSchema.safeParse(data);
  if (!parsed.success) {
    return invalid(
      parsed.error.issues.map(
        (issue): Issue => ({ path: issue.path.join("."), message: issue.message }),
      ),
    );
  }
  const input = parsed.data;
  const db = getWriteContentDb();
  purgeStaged(db);

  const staged = input.syncId === undefined ? undefined : getStaged(db, input.syncId);
  if (input.syncId !== undefined) {
    if (!staged) {
      return problem("syncId", "no rows are kept under this sync id (they are dropped after a day); read the sheet and start again with a dry run");
    }
    if (staged.applied) {
      return problem("syncId", "this sync was already applied; read the sheet again and start a new dry run");
    }
  }

  // The real run: the rows the dry run looked at, against the site as it
  // is now.
  if (!input.dryRun) {
    if (input.more) return problem("more", "more only goes with a dry run");
    if (input.rows !== undefined && input.rows.length > 0) {
      return problem("rows", "a real run takes only the sync id of a dry run; send the rows with a dry run first");
    }
    if (input.syncId === undefined || !staged) {
      return problem("syncId", "a real run needs the sync id of a dry run");
    }
    if (!staged.complete) {
      return problem("syncId", "the dry run for this sync id isn't finished; call once more without more to see the plan first");
    }
    const syncId = input.syncId;
    const report = transaction(db, () => {
      const result = syncSheet(db, { tab: staged.tab, rows: staged.rows, dryRun: false, actor: "sheet" });
      if (typeof result !== "string") {
        finishRun(db, syncId, {
          added: result.counts.created,
          updated: result.counts.updatedFromSheet,
          sentBack: result.counts.writeBackRows + result.counts.appendedRows,
          needLook:
            result.counts.needsReview +
            result.counts.conflicts +
            result.counts.skipped +
            result.counts.missingFromSheet +
            result.counts.deletedOnSite,
        });
      }
      return result;
    });
    if (typeof report === "string") return problem("rows", report);
    return { ok: true, version: { syncId, ...report } };
  }

  // A dry run, or one part of the rows for it.
  if (staged?.complete && (input.rows?.length ?? 0) > 0) {
    return problem("syncId", "this sync id already has its dry run; leave the sync id out to start a new one with fresh rows");
  }
  const tab = staged?.tab || input.sheet;
  const rows: SheetInputRow[] = [...(staged?.rows ?? []), ...(input.rows ?? [])];
  const seen = new Set<number>();
  for (const entry of rows) {
    if (seen.has(entry.row)) {
      return problem("rows", `row ${entry.row} was sent twice; every row goes once, with its real row number`);
    }
    seen.add(entry.row);
  }
  if (rows.length > MAX_ROWS) return problem("rows", `at most ${MAX_ROWS} rows`);
  if (rows.length === 0) {
    return problem("rows", `send the sheet's rows, starting with row ${HEADER_ROW} (the column headers)`);
  }
  const syncId = input.syncId ?? randomUUID();
  if (input.more) {
    stageRows(db, syncId, { tab, rows, complete: false }, actor);
    return {
      ok: true,
      version: {
        syncId,
        staged: rows.length,
        next: "Rows kept. Send the next rows with this sync id; leave more off on the last call to get the plan.",
      },
    };
  }
  const report = syncSheet(db, { tab, rows, dryRun: true, actor: "sheet" });
  if (typeof report === "string") return problem("rows", report);
  stageRows(db, syncId, { tab, rows, complete: true }, actor);
  return { ok: true, version: { syncId, ...report } };
}
