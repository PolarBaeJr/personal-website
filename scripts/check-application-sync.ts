// Self-check for the Google Sheet sync of the application tracker: finding
// the columns, cleaning cells, working out statuses, and whole syncs against
// an in-memory database. Every company, person and address here is made up.
//   node scripts/check-application-sync.ts
import { formatSheetDate, parseSheetDate } from "../src/lib/applications/dates.ts";
import { buildChart, CHART_NAMES } from "../src/lib/applications/charts/build.ts";
import { PALETTES } from "../src/lib/applications/charts/palette.ts";
import { NARROW, WIDE } from "../src/lib/applications/charts/scene.ts";
import { sceneToSvg } from "../src/lib/applications/charts/svg-string.ts";
import type { StatApplication, StatTransition } from "../src/lib/applications/stats.ts";
import {
  deriveStatus,
  effectiveStatus,
  newHistory,
  notesHint,
  parseStatusCell,
} from "../src/lib/applications/sync/derive.ts";
import { applySheetUpdates, countWaiting, planSync } from "../src/lib/applications/sync/plan.ts";
import type { SheetInputRow } from "../src/lib/applications/sync/plan.ts";
import type { SyncReport } from "../src/lib/applications/sync/report.ts";
import {
  a1,
  columnIndex,
  columnLetter,
  locateColumns,
} from "../src/lib/applications/sync/sheet-layout.ts";
import { convertRow, parseWorkMode, rowKey } from "../src/lib/applications/sync/sheet-row.ts";
import type { Rounds } from "../src/lib/applications/sync/sheet-row.ts";
import type { ApplicationStatus } from "../src/lib/applications/statuses.ts";
import { compareTerms } from "../src/lib/applications/statuses.ts";
import { listSyncStates, syncSheet } from "../src/lib/content-store/application-sync.ts";
import {
  deleteApplication,
  insertApplication,
  listAllTransitions,
  listApplications,
  listTerms,
  listTransitions,
  updateApplication,
} from "../src/lib/content-store/applications.ts";
import { openContentDb, transaction } from "../src/lib/content-store/db.ts";

let failures = 0;

function fail(message: string) {
  failures++;
  console.error(`FAIL ${message}`);
}

function equal(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function truthy(value: unknown, label: string) {
  if (!value) fail(label);
}

// Row 5 of the sheet, columns A to W.
const HEADER = [
  "Company",
  "Job Title",
  "Point of Contact",
  "Office",
  "In-Person/Remote",
  "Link",
  "Closing Date",
  "Package",
  "Applied?",
  "Date Applied",
  "",
  "Selected?",
  "Date",
  "Format",
  "",
  "Selected?",
  "Date",
  "Format",
  "",
  "Offer?",
  "Notes",
  "Applied via",
  "Term",
];

// A row from its cells by column letter, with the cells after the last one
// left off the way the Sheets connector leaves them off.
function row(n: number, byLetter: Record<string, string>): SheetInputRow {
  const cells: string[] = [];
  for (const [letter, value] of Object.entries(byLetter)) {
    const col = columnIndex(letter);
    while (cells.length <= col) cells.push("");
    cells[col] = value;
  }
  return { row: n, cells };
}

const header: SheetInputRow = { row: 5, cells: HEADER };

// ---- Dates and letters ----

equal(parseSheetDate("May 18, 2026"), "2026-05-18", "a date as the sheet shows it");
equal(parseSheetDate("september 3 2026"), "2026-09-03", "a full month name without a comma");
equal(parseSheetDate("Sept 3, 2026"), "2026-09-03", "Sept");
equal(parseSheetDate("2026-05-18"), "2026-05-18", "a date already in YYYY-MM-DD");
equal(parseSheetDate("5/18/2026"), null, "dates with slashes are refused");
equal(parseSheetDate("Feb 30, 2026"), null, "a day that doesn't exist");
equal(parseSheetDate("Rolling"), null, "a word is not a date");
equal(formatSheetDate("2026-05-08"), "May 8, 2026", "formatSheetDate");
equal(parseSheetDate(formatSheetDate("2027-12-31")), "2027-12-31", "dates round-trip");
equal([0, 25, 26, 27, 701, 702].map(columnLetter), ["A", "Z", "AA", "AB", "ZZ", "AAA"], "columnLetter");
equal(["A", "Z", "AA", "ZZ", "a1"].map(columnIndex), [0, 25, 26, 701, -1], "columnIndex");
equal(a1("Sheet1", 23, 5), "Sheet1!X5", "a1");
equal(a1("Job hunt '26", 0, 6), "'Job hunt ''26'!A6", "a1 quotes a tab name with spaces");
equal(
  ["Part-time", "2027-01 Spring", "Not stated", "2026-09 Fall", "Contract (not co-op)", "2027-09 Fall"].sort(compareTerms),
  ["2026-09 Fall", "2027-01 Spring", "2027-09 Fall", "Contract (not co-op)", "Not stated", "Part-time"],
  "terms: the dated ones first, in order, then the rest by name",
);

// ---- Finding the columns ----

{
  const layout = locateColumns(HEADER);
  if (typeof layout === "string") fail(`the real header row: ${layout}`);
  else {
    const letters = Object.fromEntries(
      Object.entries(layout.columns).map(([name, col]) => [name, columnLetter(col)]),
    );
    equal(
      letters,
      {
        company: "A", role: "B", contact: "C", location: "D", workMode: "E", url: "F",
        deadline: "G", payPackage: "H", applied: "I", dateApplied: "J", offer: "T",
        notes: "U", appliedVia: "V", term: "W", round1: "L", round1Date: "M",
        round1Format: "N", round2: "P", round2Date: "Q", round2Format: "R",
        status: "X", siteId: "Y",
      },
      "the real header row",
    );
    equal(layout.headerWrites, [{ col: 23, value: "Status" }, { col: 24, value: "Site ID" }], "the two new headers");
    equal(layout.missingColumns, [], "nothing missing");
    equal(layout.ignoredColumns, [], "nothing ignored");
  }

  // A moved column, an extra one, odd spacing and letter case, and the two
  // sync columns already there.
  const moved = ["Term", " job  title ", "COMPANY:", "Rating", "Applied?", "Date Applied", "Site ID", "Status", "Offer?"];
  const found = locateColumns(moved);
  if (typeof found === "string") fail(`moved columns: ${found}`);
  else {
    equal([found.columns.term, found.columns.role, found.columns.company], [0, 1, 2], "moved columns are found by name");
    equal([found.columns.siteId, found.columns.status], [6, 7], "existing sync columns are used where they are");
    equal(found.headerWrites, [], "no header is written when both are there");
    equal(found.ignoredColumns, ["D"], "an unknown column is named by its letter");
    truthy(found.missingColumns.includes("notes") && found.missingColumns.includes("round1"), "missing optional columns are listed");
  }

  const noTitle = locateColumns(HEADER.filter((cell) => cell !== "Job Title"));
  truthy(typeof noTitle === "string" && noTitle.includes('"Job Title"'), "a missing required header stops the sync");
  truthy(typeof locateColumns([...HEADER, "Notes"]) === "string", "a named header twice stops the sync");
  truthy(typeof locateColumns([...HEADER, "Selected?"]) === "string", "a third Selected? stops the sync");
  truthy(typeof planSync("Sheet1", [row(6, { A: "Fake Co" })], []) === "string", "no header row stops the sync");
}

// ---- Cleaning cells ----

{
  const layout = locateColumns(HEADER);
  if (typeof layout === "string") throw new Error(layout);
  const convert = (cells: Record<string, string>) => convertRow(layout.columns, 9, row(9, cells).cells);

  const dirty = convert({
    A: "  Fake   Widgets \n Ltd ",
    B: " Junior\tAnalyst ",
    C: " Pat Example  (pat@example.com) ",
    E: "Hyprid",
    F: " https://jobs.example.com/1 ",
    G: "Jun 1, 2026",
    I: " YES ",
    J: "May 18, 2026",
    U: "line one   \r\nline two\t\n\n",
    Y: "12",
  });
  if (dirty.kind !== "row") fail("a dirty row should still be read");
  else {
    equal(
      dirty.row.fields,
      {
        company: "Fake Widgets Ltd", role: "Junior Analyst", contact: "Pat Example (pat@example.com)",
        location: null, workMode: "hybrid", url: "https://jobs.example.com/1", deadline: "2026-06-01",
        payPackage: null, dateApplied: "2026-05-18", notes: "line one\nline two", appliedVia: null, term: null,
      },
      "dirty cells are cleaned",
    );
    equal(dirty.row.key, "fake widgets ltd\njunior analyst", "the row key");
    equal(dirty.row.siteId, 12, "the Site ID");
    equal(dirty.row.rounds.applied, "yes", "Yes in any letter case");
  }
  equal(rowKey(" Fake  Co ", "ANALYST"), "fake co\nanalyst", "rowKey");
  equal(
    ["In-Person", "in person", "On-site", "Office", "HYBRID", "Hyprid", "remote", "WFH", "Mars"].map(parseWorkMode),
    ["in_person", "in_person", "in_person", "in_person", "hybrid", "hybrid", "remote", "remote", null],
    "work modes",
  );

  const unreadable = convert({ A: "Fake Co", B: "Clerk", E: "Sometimes", F: "see email", G: "Rolling", J: "5/18/2026" });
  if (unreadable.kind !== "row") fail("unreadable cells should not skip the row");
  else {
    equal(unreadable.row.unreadable, ["workMode", "url", "deadline", "dateApplied"], "unreadable cells are listed");
    equal("deadline" in unreadable.row.fields, false, "an unreadable field is not read at all");
    equal(unreadable.row.warnings.map((w) => w.column), ["E", "F", "G", "J"], "each gets a warning naming its column");
    truthy(unreadable.row.rounds.evidence, "an unreadable Date Applied still says it was applied for");
    const text = JSON.stringify(unreadable.row.warnings);
    truthy(!/Sometimes|see email|Rolling|5\/18/.test(text), "warnings never repeat the cell");
  }

  equal(convert({ A: " ", B: "", U: "  " }).kind, "blank", "an empty row is ignored");
  const noRole = convert({ A: "Fake Co", U: "private note" });
  truthy(noRole.kind === "skip" && noRole.problems[0].column === "B", "a row without a job title is skipped");
  truthy(noRole.kind === "skip" && !JSON.stringify(noRole.problems).includes("private note"), "problems never repeat the cell");
  equal(convert({ B: "Clerk" }).kind, "skip", "a row without a company is skipped");
  equal(convert({ A: "Fake Co", B: "x".repeat(201) }).kind, "skip", "text over the limit skips the row");
  equal(convert({ A: "Fake Co", B: "Clerk", Y: "12a" }).kind, "skip", "a Site ID that isn't a number skips the row");
  const odd = convert({ A: "Fake Co", B: "Clerk", I: "maybe", M: "soon" });
  truthy(odd.kind === "row" && odd.row.rounds.applied === "" && odd.row.warnings.length === 2, "odd Yes/No and round dates are warnings");
}

// ---- Statuses ----

{
  const none: Rounds = {
    applied: "", round1: "", round1Date: null, round1Format: null,
    round2: "", round2Date: null, round2Format: null, offer: "", evidence: false,
  };
  const sent: Rounds = { ...none, applied: "yes", evidence: true };
  const status = (rounds: Rounds, day: string | null = "2026-05-01") => {
    const d = deriveStatus(rounds, day);
    return [d.status, d.at, d.note];
  };
  equal(status(none, null), ["saved", null, ""], "rule 1: nothing filled in is saved");
  equal(status({ ...none, applied: "no" }, null), ["saved", null, ""], "Applied? No with nothing else is saved");
  equal(status({ ...sent, round1: "yes", round2: "no", offer: "yes" }), ["offer", null, ""], "rule 2: an offer");
  equal(status({ ...sent, round1: "yes", round2: "yes", offer: "no" }), ["rejected", null, "No offer"], "rule 3: no offer");
  equal(status({ ...sent, round1: "yes", round2: "no" }), ["rejected", null, "Not selected for the second round"], "rule 4");
  equal(
    status({ ...sent, round1: "yes", round1Date: "2026-05-10", round2: "yes", round2Date: "2026-05-20", round2Format: "Panel" }),
    ["interview", "2026-05-20", "Second round: Panel"],
    "rule 5: second round",
  );
  equal(status({ ...sent, round1: "no" }), ["rejected", null, "Not selected for the first round"], "rule 6");
  equal(
    status({ ...sent, round1: "yes", round1Date: "2026-05-10", round1Format: "Phone" }),
    ["interview", "2026-05-10", "First round: Phone"],
    "rule 7: first round",
  );
  equal(status({ ...sent, round1: "yes" }), ["interview", null, "First round"], "rule 7 with no day or format");
  equal(status(sent), ["applied", "2026-05-01", ""], "rule 8: applied on Date Applied");
  equal(deriveStatus({ ...none, evidence: true }, "2026-05-01").assumedApplied, true, "a date without Applied? counts as applied");
  equal(deriveStatus(sent, "2026-05-01").assumedApplied, false, "Applied? Yes needs no assuming");

  equal(
    ["", "Saved", "applied", "ONLINE ASSESSMENT", "Ghosted", "Pending"].map(parseStatusCell),
    [null, "saved", "applied", "assessment", "ghosted", null],
    "the Status cell by label or id",
  );
  const table: [ApplicationStatus | null, ApplicationStatus, ApplicationStatus][] = [
    [null, "interview", "interview"],
    ["rejected", "offer", "rejected"],
    ["withdrawn", "applied", "withdrawn"],
    ["ghosted", "interview", "ghosted"],
    ["accepted", "offer", "accepted"],
    ["saved", "applied", "applied"],
    ["applied", "saved", "applied"],
    ["applied", "interview", "interview"],
    ["screen", "applied", "screen"],
    ["assessment", "interview", "interview"],
    ["interview", "interview", "interview"],
    ["offer", "interview", "offer"],
    ["interview", "rejected", "rejected"],
    ["offer", "rejected", "rejected"],
  ];
  for (const [cell, derived, expected] of table) {
    equal(effectiveStatus(cell, derived), expected, `effective status of cell ${cell} with columns ${derived}`);
  }

  equal(
    newHistory(
      { ...sent, round1: "yes", round1Date: "2026-05-10", round1Format: "Phone", round2: "yes", round2Date: "2026-05-20", offer: "no" },
      "2026-05-01",
      "rejected",
    ).history.map((e) => [e.from, e.to, e.at, e.note]),
    [
      [null, "applied", "2026-05-01", ""],
      ["applied", "interview", "2026-05-10", "First round: Phone"],
      ["interview", "interview", "2026-05-20", "Second round"],
      ["interview", "rejected", null, "No offer"],
    ],
    "the history of a new application",
  );
  equal(newHistory(none, null, "saved").history, [{ from: null, to: "saved", at: null, note: "" }], "a saved job's history");
  equal(
    newHistory(sent, "2026-05-01", "ghosted").history.map((e) => [e.to, e.at]),
    [["applied", "2026-05-01"], ["ghosted", null]],
    "a status from the Status cell is one more undated entry",
  );
  const backwards = newHistory({ ...sent, round1: "yes", round1Date: "2026-04-01" }, "2026-05-01", "interview");
  equal([backwards.history[1].at, backwards.droppedDays], [null, 1], "a day before the one before it is dropped");

  equal(notesHint("applied", "They said the role was FILLED")?.proposedStatus, "rejected", "notes can hint at a rejection");
  equal(notesHint("interview", "I withdrew")?.proposedStatus, "withdrawn", "notes can hint at withdrawing");
  equal(notesHint("applied", "No response after two emails")?.proposedStatus, "ghosted", "notes can hint at ghosting");
  equal(notesHint("rejected", "rejected by email"), null, "no hint once there is an outcome");
  equal(notesHint("applied", "Great team"), null, "no hint from ordinary notes");
}

// ---- Whole syncs ----

const PRIVATE = ["Pat Example", "pat@example.com", "$31 an hour", "Fake note about the recruiter"];

function freshSheet(): SheetInputRow[] {
  return [
    header,
    row(6, {
      A: "Fake Widgets", B: "Analyst", C: "Pat Example (pat@example.com)", D: "Springfield", E: "Hyprid",
      F: "https://jobs.example.com/1", G: "Jun 1, 2026", H: "$31 an hour", I: "Yes", J: "May 18, 2026",
      U: "Fake note about the recruiter", V: "Job board", W: "2026-09 Fall",
    }),
    row(7, { A: "Fake Bank", B: "Teller", I: "Yes", J: "May 2, 2026", L: "Yes", M: "May 12, 2026", N: "Phone", W: "2027-01 Spring" }),
    row(8, { A: "Fake Foods", B: "Clerk", G: "Rolling", W: "2026-09 Fall" }),
    row(9, { A: "Fake Air", B: "", I: "Yes" }),
    // Row 10 is empty and is not sent, the way the connector leaves it out.
    row(11, { A: "Fake Rail", B: "Planner", I: "Yes", L: "No", U: "=not a formula" }),
  ];
}

function open() {
  return openContentDb(":memory:");
}

type Db = ReturnType<typeof open>;

function run(db: Db, rows: SheetInputRow[], dryRun = false): SyncReport {
  const report = transaction(db, () => syncSheet(db, { tab: "Sheet1", rows, dryRun, actor: "sheet" }));
  if (typeof report === "string") throw new Error(`sync refused: ${report}`);
  return report;
}

function dump(db: Db): string {
  return JSON.stringify([
    db.prepare("SELECT * FROM applications ORDER BY id").all(),
    db.prepare("SELECT * FROM application_transitions ORDER BY id").all(),
  ]);
}

function quiet(report: SyncReport, label: string) {
  equal(report.changes, [], `${label}: no changes`);
  equal(report.sheetUpdates, [], `${label}: nothing to write to the sheet`);
  equal(report.counts.sheetCells, 0, `${label}: no cells to write`);
  equal(report.conflicts, [], `${label}: no conflicts`);
}

const cell = (rows: SheetInputRow[], n: number, letter: string) =>
  rows.find((entry) => entry.row === n)?.cells[columnIndex(letter)] ?? "";

function setCell(rows: SheetInputRow[], n: number, letter: string, value: string): SheetInputRow[] {
  return rows.map((entry) => {
    if (entry.row !== n) return entry;
    const cells = [...entry.cells];
    const col = columnIndex(letter);
    while (cells.length <= col) cells.push("");
    cells[col] = value;
    return { row: n, cells };
  });
}

{
  // The first import.
  const db = open();
  let sheet = freshSheet();
  const before = dump(db);
  const dry = run(db, sheet, true);
  equal(dump(db), before, "first import: a dry run changes nothing");
  equal(dry.sheetUpdates, [], "first import: a dry run hands out no cells to write");
  equal([dry.counts.created, dry.counts.skipped, dry.counts.sheetRows], [4, 1, 5], "first import: dry-run counts");
  truthy(dry.counts.sheetCells > 0, "first import: the dry run says cells will be written");

  const first = run(db, sheet);
  equal([first.counts.created, first.counts.skipped], [4, 1], "first import: counts");
  equal(first.problems.map((p) => [p.row, p.column]), [[9, "B"]], "first import: the row without a title is a problem");
  equal(first.warnings.map((w) => [w.row, w.column]), [[8, "G"]], "first import: the unreadable closing date is a warning");
  equal(first.statusTotals.saved, 1, "first import: one saved");
  equal(
    first.sheetUpdates.map((u) => u.range),
    ["Sheet1!X5:Y8", "Sheet1!X11:Y11"],
    "first import: the write-backs are merged into rectangles",
  );
  equal(first.sheetUpdates[0].values[0], ["Status", "Site ID"], "first import: the two headers are written");
  equal(first.changes.map((c) => [c.row, c.id, c.action]), [[6, 1, "create"], [7, 2, "create"], [8, 3, "create"], [11, 4, "create"]], "first import: new ids are reported");
  equal(first.needsReview.map((n) => n.row), [11], "first import: applied with no date needs a look");

  const apps = listApplications(db);
  const byCompany = (name: string) => apps.find((a) => a.company === name);
  const widgets = byCompany("Fake Widgets");
  equal(
    [widgets?.status, widgets?.dateApplied, widgets?.workMode, widgets?.contact, widgets?.payPackage, widgets?.term, widgets?.deadline],
    ["applied", "2026-05-18", "hybrid", "Pat Example (pat@example.com)", "$31 an hour", "2026-09 Fall", "2026-06-01"],
    "first import: fields land on the site",
  );
  equal([byCompany("Fake Foods")?.status, byCompany("Fake Foods")?.dateApplied, byCompany("Fake Foods")?.deadline], ["saved", null, null], "first import: a saved job, unreadable date left empty");
  const bank = byCompany("Fake Bank");
  equal(
    listTransitions(db, bank?.id ?? 0).map((t) => [t.from, t.to, t.at, t.note, t.actor]),
    [[null, "applied", "2026-05-02", "", "sheet"], ["applied", "interview", "2026-05-12", "First round: Phone", "sheet"]],
    "first import: history from the round columns",
  );
  equal(byCompany("Fake Rail")?.status, "rejected", "first import: not selected is rejected");
  equal(listTerms(db), [{ term: "2026-09 Fall", count: 2 }, { term: "2027-01 Spring", count: 1 }], "terms in use");

  // Write the cells back and read again: nothing left to do.
  sheet = applySheetUpdates(sheet, first.sheetUpdates);
  equal([cell(sheet, 5, "X"), cell(sheet, 6, "X"), cell(sheet, 6, "Y"), cell(sheet, 8, "X"), cell(sheet, 11, "Y")], ["Status", "Applied", "1", "Saved", "4"], "the sheet after the write-back");
  equal(cell(sheet, 9, "Y"), "", "the skipped row gets no Site ID");
  const stored = dump(db);
  quiet(run(db, sheet, true), "second run (dry)");
  const second = run(db, sheet);
  quiet(second, "second run");
  equal(second.counts.unchanged, 4, "second run: every row unchanged");
  equal(
    JSON.stringify(db.prepare("SELECT id, company, status, updated_at FROM applications ORDER BY id").all()),
    JSON.stringify(JSON.parse(stored)[0].map((a: Record<string, unknown>) => ({ id: a.id, company: a.company, status: a.status, updated_at: a.updated_at }))),
    "second run: nothing on the site moved",
  );
  equal(countWaiting(listSyncStates(db)), 0, "nothing is waiting to go to the sheet");

  // A change on the site only: one write-back, sent again until the sheet
  // shows it, and the site keeps its value.
  updateApplication(db, 1, { location: "Shelbyville", notes: "-5 on the test" });
  equal(countWaiting(listSyncStates(db)), 1, "a site change is waiting");
  const siteOnly = run(db, sheet);
  equal(siteOnly.changes.map((c) => [c.row, c.action, c.fields]), [[6, "to_sheet", ["location", "notes"]]], "site-only change: one write-back");
  equal(siteOnly.sheetUpdates, [{ range: "Sheet1!D6", values: [["Shelbyville"]] }, { range: "Sheet1!U6", values: [["'-5 on the test"]] }], "site-only change: the cells");
  const again = run(db, sheet);
  equal(again.sheetUpdates, siteOnly.sheetUpdates, "a write-back that never reached the sheet is sent again");
  equal(listApplications(db).find((a) => a.id === 1)?.location, "Shelbyville", "and the site keeps its value");
  sheet = applySheetUpdates(sheet, again.sheetUpdates);
  equal(cell(sheet, 6, "U"), "-5 on the test", "the apostrophe is not part of the text");
  quiet(run(db, sheet), "after the write-back is applied");

  // A change on the sheet only.
  sheet = setCell(sheet, 6, "D", "Capital City");
  const sheetOnly = run(db, sheet);
  equal(sheetOnly.changes.map((c) => [c.row, c.action, c.fields]), [[6, "from_sheet", ["location"]]], "sheet-only change");
  equal(sheetOnly.sheetUpdates, [], "sheet-only change: nothing to write back");
  equal(listApplications(db).find((a) => a.id === 1)?.location, "Capital City", "sheet-only change lands on the site");

  // The same field changed on both sides: the sheet wins and both values
  // are reported.
  updateApplication(db, 1, { location: "Ogdenville" });
  sheet = setCell(sheet, 6, "D", "North Haverbrook");
  const both = run(db, sheet);
  equal(both.conflicts, [{ row: 6, id: 1, field: "location", sheet: "North Haverbrook", site: "Ogdenville" }], "a conflict reports both values");
  equal(listApplications(db).find((a) => a.id === 1)?.location, "North Haverbrook", "the sheet wins a conflict");
  quiet(run(db, sheet), "after the conflict");

  // A different field on each side: both are kept.
  updateApplication(db, 1, { appliedVia: "Referral" });
  sheet = setCell(sheet, 6, "W", "2027-01 Spring");
  const each = run(db, sheet);
  equal(each.changes.map((c) => [c.action, c.fields]), [["both", ["term", "appliedVia"]]], "a change on each side: both kept");
  equal(each.conflicts, [], "a change on each side is not a conflict");
  sheet = applySheetUpdates(sheet, each.sheetUpdates);
  quiet(run(db, sheet), "after a change on each side");

  // A new title on a row that has its Site ID: an update, not a second
  // application.
  sheet = setCell(sheet, 6, "B", "Senior Analyst");
  const renamed = run(db, sheet);
  equal([renamed.counts.created, renamed.changes.map((c) => [c.id, c.action, c.fields])], [0, [[1, "from_sheet", ["role"]]]], "a rename with a Site ID updates");
  equal(listApplications(db).length, 4, "a rename adds no application");

  // The status, from the sheet's columns.
  sheet = setCell(setCell(sheet, 8, "I", "Yes"), 8, "J", "May 20, 2026");
  const applied = run(db, sheet);
  equal(applied.changes[0]?.status, { from: "saved", to: "applied", source: "sheet" }, "Applied? Yes moves a saved job to applied");
  equal(applied.sheetUpdates, [{ range: "Sheet1!X8", values: [["Applied"]] }], "and the Status cell is rewritten");
  equal(listTransitions(db, 3).map((t) => [t.from, t.to, t.at]), [[null, "saved", null], ["saved", "applied", "2026-05-20"]], "with one new history entry");
  sheet = applySheetUpdates(sheet, applied.sheetUpdates);
  quiet(run(db, sheet), "after the status change");

  // The second round, for an application already at interview.
  sheet = setCell(setCell(sheet, 7, "P", "Yes"), 7, "Q", "May 25, 2026");
  run(db, sheet);
  equal(listTransitions(db, 2).map((t) => [t.from, t.to, t.at, t.note]).slice(-1), [["interview", "interview", "2026-05-25", "Second round"]], "a second round adds an interview entry");
  quiet(run(db, sheet), "after the second round");

  // The status, from the site: the Status cell follows.
  updateApplication(db, 2, { status: "withdrawn" }, { transition: { from: "interview", to: "withdrawn", at: null, note: "", actor: "admin" } });
  const withdrawn = run(db, sheet);
  equal(withdrawn.changes[0]?.status, { from: "interview", to: "withdrawn", source: "site" }, "a status set on the site goes to the sheet");
  equal(withdrawn.sheetUpdates, [{ range: "Sheet1!X7", values: [["Withdrawn"]] }], "as its Status cell");
  sheet = applySheetUpdates(sheet, withdrawn.sheetUpdates);
  quiet(run(db, sheet), "after the site's status reaches the sheet");
  equal(listApplications(db).find((a) => a.id === 2)?.status, "withdrawn", "and the site keeps it");

  // A status the read-only columns contradict can't settle: it is a
  // warning, not an endless write-back.
  sheet = setCell(sheet, 8, "L", "Yes");
  sheet = applySheetUpdates(sheet, run(db, sheet).sheetUpdates);
  equal([listApplications(db).find((a) => a.id === 3)?.status, cell(sheet, 8, "X")], ["interview", "Interview"], "a first round moves it to interview");
  updateApplication(db, 3, { status: "screen" }, { transition: { from: "interview", to: "screen", at: null, note: "", actor: "admin" } });
  const back = run(db, sheet);
  equal(back.sheetUpdates, [{ range: "Sheet1!X8", values: [["Screen"]] }], "the site's status goes to the Status cell");
  sheet = applySheetUpdates(sheet, back.sheetUpdates);
  const stuck = run(db, sheet);
  equal([stuck.sheetUpdates, stuck.changes], [[], []], "a status the columns contradict is not written over and over");
  truthy(stuck.warnings.some((w) => w.row === 8 && w.column === "X"), "it is a warning instead");
  equal(listApplications(db).find((a) => a.id === 3)?.status, "screen", "and the site keeps its status");

  // Two rows, one Site ID: the row that still has the name keeps it.
  const twin = [...sheet, row(12, { A: "Fake Twin", B: "Copy", Y: "1" })];
  const dup = run(db, twin, true);
  equal(dup.problems.filter((p) => p.row > 11).map((p) => [p.row, p.column]), [[12, "Y"]], "a second row with the same Site ID is a problem");
  equal(dup.counts.created, 0, "and is not added");

  // Two rows with the same company and title and no Site ID: both refused.
  const same = [...sheet, row(12, { A: "Fake Dup", B: "Role" }), row(13, { A: " fake  dup ", B: "ROLE" })];
  const refused = run(db, same, true);
  equal(refused.problems.filter((p) => p.row > 11).map((p) => p.row), [12, 13], "two rows with the same key are both refused");
  truthy(refused.problems.some((p) => p.message.includes("12 and 13")), "and the message names both rows");
  equal(refused.counts.created, 0, "neither is added");

  // Deleted on the site: reported, never added back.
  deleteApplication(db, 4);
  const gone = run(db, sheet);
  equal(gone.deletedOnSite, [{ row: 11, siteId: 4, company: "Fake Rail", role: "Planner" }], "a row whose application was deleted is reported");
  equal([gone.counts.created, listApplications(db).length], [0, 3], "and is not added back");

  // A row that vanished from the sheet: reported, nothing deleted.
  const shorter = sheet.filter((entry) => entry.row !== 7);
  const vanished = run(db, shorter);
  equal(vanished.missingFromSheet, [{ id: 2, company: "Fake Bank", role: "Teller" }], "a vanished row is reported");
  equal(listApplications(db).length, 3, "and nothing is deleted");
  equal(vanished.sheetUpdates.filter((u) => /!A/.test(u.range)), [], "and it is not appended again");

  // An application the sheet never had: a new row at the bottom, sent
  // until the sheet shows it.
  const id = insertApplication(
    db,
    {
      company: "Fake Labs", role: "Intern", status: "applied", dateApplied: "2026-06-03", deadline: null,
      url: "https://jobs.example.com/9", location: null, notes: null, resumeType: null, resumeVersion: null,
      contact: null, workMode: "remote", payPackage: "20-25", appliedVia: null, term: "2026-09 Fall",
    },
    { at: "2026-06-03", note: "", actor: "admin" },
  );
  const appended = run(db, sheet);
  equal(appended.changes.filter((c) => c.action === "append").map((c) => [c.row, c.id]), [[12, id]], "an application with no row is appended");
  equal(run(db, sheet).counts.appendedRows, 1, "and appended again until the sheet has it");
  sheet = applySheetUpdates(sheet, appended.sheetUpdates);
  equal(
    ["A", "B", "E", "F", "H", "I", "J", "W", "X", "Y"].map((letter) => cell(sheet, 12, letter)),
    ["Fake Labs", "Intern", "Remote", "https://jobs.example.com/9", "20-25", "Yes", "Jun 3, 2026", "2026-09 Fall", "Applied", String(id)],
    "the appended row",
  );
  const settled = run(db, sheet);
  equal([settled.counts.appendedRows, settled.counts.created, settled.changes.filter((c) => c.id === id)], [0, 0, []], "once read back, the appended row is just a row");

  // An unreadable cell is left alone in both directions.
  updateApplication(db, 3, { deadline: "2026-07-01" });
  const alone = run(db, sheet);
  equal(alone.sheetUpdates.filter((u) => /!G8/.test(u.range)), [], "the site's value is not written over an unreadable cell");
  equal(cell(sheet, 8, "G"), "Rolling", "the owner's text stays");
  equal(listApplications(db).find((a) => a.id === 3)?.deadline, "2026-07-01", "and the site's value stays");

  // Nothing private reaches a chart.
  const stats: StatApplication[] = listApplications(db).map((a) => ({
    id: a.id,
    status: a.status as ApplicationStatus,
    dateApplied: a.dateApplied,
  }));
  const transitions = listAllTransitions(db) as StatTransition[];
  truthy(PRIVATE.some((text) => dump(db).includes(text)), "the private text is in the database");
  for (const chart of CHART_NAMES) {
    const { data, scene } = buildChart(chart, { applications: stats, transitions, today: "2026-06-10" }, "2026-09 Fall");
    for (const size of [WIDE, NARROW]) {
      const drawn = scene(size);
      const text = JSON.stringify([data, drawn]) + sceneToSvg(drawn, PALETTES.light) + sceneToSvg(drawn, PALETTES.dark);
      for (const secret of [...PRIVATE, "Fake Widgets", "Springfield", "jobs.example.com"]) {
        if (text.includes(secret)) fail(`the ${chart} chart carries private text`);
      }
    }
  }
  db.close();
}

{
  // The first sync when the site already has applications: matched by
  // company and title; an outcome only the site knew stands, and blanks on
  // either side are filled.
  const db = open();
  const base = {
    deadline: null, url: null, location: null, notes: null, resumeType: null, resumeVersion: null,
    contact: null, workMode: null, payPackage: null, appliedVia: null, term: null,
  };
  const id = insertApplication(
    db,
    { ...base, company: "fake  widgets", role: "ANALYST", status: "rejected", dateApplied: "2026-05-18", location: "Springfield", appliedVia: "Referral" },
    { at: "2026-05-18", note: "", actor: "admin" },
  );
  let sheet = freshSheet().slice(0, 2);
  sheet = setCell(sheet, 6, "V", "");
  const first = run(db, sheet);
  equal([first.counts.created, first.changes.map((c) => [c.id, c.action])], [0, [[id, "both"]]], "an existing application is matched by company and title");
  equal(first.conflicts.map((c) => c.field), ["company", "role"], "only what both sides have and differ on is a conflict");
  const app = listApplications(db)[0];
  equal([app.company, app.status, app.contact, app.appliedVia], ["Fake Widgets", "rejected", "Pat Example (pat@example.com)", "Referral"], "blanks are filled and the site's outcome stands");
  sheet = applySheetUpdates(sheet, first.sheetUpdates);
  equal([cell(sheet, 6, "X"), cell(sheet, 6, "Y"), cell(sheet, 6, "V")], ["Rejected", String(id), "Referral"], "the sheet gets the status, the id and the blank it lacked");
  quiet(run(db, sheet), "after the first sync with an existing application");
  db.close();
}

{
  // Back to saved on the site: the sheet's Status, Applied? and Date
  // Applied all follow, and then the two agree.
  const db = open();
  let sheet = freshSheet().slice(0, 2);
  sheet = applySheetUpdates(sheet, run(db, sheet).sheetUpdates);
  updateApplication(db, 1, { status: "saved", dateApplied: null }, { transition: { from: "applied", to: "saved", at: null, note: "", actor: "admin" } });
  const back = run(db, sheet);
  equal(back.conflicts, [], "back to saved on the site is not a conflict");
  sheet = applySheetUpdates(sheet, back.sheetUpdates);
  equal([cell(sheet, 6, "I"), cell(sheet, 6, "J"), cell(sheet, 6, "X")], ["", "", "Saved"], "the sheet row goes back to saved");
  quiet(run(db, sheet), "after going back to saved");
  equal(listApplications(db)[0].status, "saved", "and the site stays saved");
  db.close();
}

{
  // Put back to saved on the site while the sheet moves the same row on:
  // the sheet's status wins and its Date Applied is never blanked.
  const db = open();
  let sheet = freshSheet().slice(0, 2);
  sheet = applySheetUpdates(sheet, run(db, sheet).sheetUpdates);
  updateApplication(db, 1, { status: "saved", dateApplied: null }, { transition: { from: "applied", to: "saved", at: null, note: "", actor: "admin" } });
  sheet = setCell(sheet, 6, "L", "Yes");
  const clash = run(db, sheet);
  equal(clash.sheetUpdates.filter((u) => /![IJ]6/.test(u.range)), [], "the sheet's Applied? and Date Applied are not blanked");
  sheet = applySheetUpdates(sheet, clash.sheetUpdates);
  const app = listApplications(db)[0];
  equal([app.status, app.dateApplied, cell(sheet, 6, "J"), cell(sheet, 6, "X")], ["interview", "2026-05-18", "May 18, 2026", "Interview"], "the sheet's status and date stand");
  quiet(run(db, sheet), "after the sheet beat a move back to saved");
  db.close();
}

{
  // A hint from the notes says what to do without repeating the notes.
  const db = open();
  const sheet = [header, row(6, { A: "Fake Co", B: "Clerk", I: "Yes", J: "May 1, 2026", U: "Zebra recruiter said the position was filled" })];
  const report = run(db, sheet, true);
  equal(report.needsReview.map((n) => [n.row, n.proposedStatus]), [[6, "rejected"]], "notes that hint at an outcome need a look");
  truthy(!/Zebra|recruiter|position|filled/i.test(JSON.stringify([report.needsReview.map((n) => n.reason), report.problems, report.warnings, report.next])), "the hint never repeats the notes");
  db.close();
}

{
  // A sheet where the two sync columns were moved to the front.
  const db = open();
  const moved: SheetInputRow[] = [
    { row: 5, cells: ["Site ID", "Status", ...HEADER] },
    { row: 6, cells: ["", "Ghosted", "Fake Co", "Clerk", "", "", "", "", "", "", "Yes", "May 1, 2026"] },
  ];
  const first = run(db, moved);
  equal(first.sheetUpdates, [{ range: "Sheet1!A6", values: [["1"]] }], "moved columns: the id goes where the header is");
  equal(listApplications(db)[0].status, "ghosted", "moved columns: the Status cell is read where it is");
  quiet(run(db, applySheetUpdates(moved, first.sheetUpdates)), "moved columns: second run");
  db.close();
}

if (failures > 0) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log("application sync OK");
