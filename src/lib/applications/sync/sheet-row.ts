// Turns one row of the Google Sheet into cleaned values. Messages name the
// row and the column and never repeat what a cell says. Pure, relative .ts
// imports only.
import { parseSheetDate } from "../dates.ts";
import { WORK_MODE_LABELS, isWorkMode } from "../statuses.ts";
import type { WorkMode } from "../statuses.ts";
import { COLUMN_TITLES, columnLetter } from "./sheet-layout.ts";
import type { ColumnName, Columns } from "./sheet-layout.ts";

// The fields the sheet and the site both hold, apart from the status.
export const SYNC_FIELDS = [
  "company",
  "role",
  "contact",
  "location",
  "workMode",
  "url",
  "deadline",
  "payPackage",
  "dateApplied",
  "notes",
  "appliedVia",
  "term",
] as const;

export type SyncField = (typeof SYNC_FIELDS)[number];

// Cleaned values: dates as YYYY-MM-DD, the work mode as its id, null for an
// empty cell. A field that is not here was not read this run (its column
// is missing, or the cell could not be understood).
export type FieldValues = Partial<Record<SyncField, string | null>>;

const MAX_LENGTH: Partial<Record<SyncField, number>> = {
  company: 200,
  role: 200,
  contact: 300,
  location: 200,
  url: 2000,
  payPackage: 500,
  notes: 10000,
  appliedVia: 200,
  term: 100,
};

export type YesNo = "yes" | "no" | "";

// What the read-only columns say: Applied?, the two interview rounds and
// Offer?.
export type Rounds = {
  applied: YesNo;
  round1: YesNo;
  round1Date: string | null;
  round1Format: string | null;
  round2: YesNo;
  round2Date: string | null;
  round2Format: string | null;
  offer: YesNo;
  // Something besides Applied? says the application was sent.
  evidence: boolean;
};

// Something to tell the owner about one cell. column is its letter.
export type RowNote = { row: number; column: string | null; message: string };

export type SheetRow = {
  row: number;
  siteId: number | null;
  key: string;
  fields: FieldValues;
  // What the Status cell says, trimmed.
  statusCell: string;
  rounds: Rounds;
  // Fields whose cell could not be understood. They are left alone in both
  // directions.
  unreadable: SyncField[];
  warnings: RowNote[];
};

export type RowResult =
  | { kind: "blank" }
  | { kind: "skip"; problems: RowNote[] }
  | { kind: "row"; row: SheetRow };

// One line: trimmed, with every run of whitespace as a single space.
export function cleanLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

// Several lines: line breaks kept, the spaces at the end of each line gone.
export function cleanNotes(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .join("\n")
    .trim();
}

// What tells two rows apart before they have a Site ID.
export function rowKey(company: string, role: string): string {
  return `${cleanLine(company).toLowerCase()}\n${cleanLine(role).toLowerCase()}`;
}

// A value from the site, cleaned the way a sheet cell is, so the two can be
// compared.
export function cleanSiteValue(field: SyncField, value: string | null): string | null {
  if (value === null) return null;
  const clean = field === "notes" ? cleanNotes(value) : cleanLine(value);
  return clean === "" ? null : clean;
}

const WORK_MODE_WORDS: Record<string, WorkMode> = {
  inperson: "in_person",
  onsite: "in_person",
  office: "in_person",
  hybrid: "hybrid",
  hyprid: "hybrid",
  remote: "remote",
  wfh: "remote",
};

// Null when the text isn't a work mode the sync knows.
export function parseWorkMode(text: string): WorkMode | null {
  return WORK_MODE_WORDS[text.replace(/[^A-Za-z]/g, "").toLowerCase()] ?? null;
}

// Null when the text is neither yes nor no.
export function parseYesNo(text: string): YesNo | null {
  const value = text.trim().toLowerCase();
  if (value === "") return "";
  if (value === "yes" || value === "y") return "yes";
  if (value === "no" || value === "n") return "no";
  return null;
}

// What a field looks like on the sheet. Null is an empty cell.
export function sheetText(field: SyncField, value: string | null): string | null {
  if (value === null) return null;
  if (field === "workMode") return isWorkMode(value) ? WORK_MODE_LABELS[value] : value;
  return value;
}

export function convertRow(columns: Columns, rowNumber: number, cells: readonly string[]): RowResult {
  const raw = (name: ColumnName): string => {
    const col = columns[name];
    const cell = col === undefined ? undefined : cells[col];
    return typeof cell === "string" ? cell : "";
  };
  const letter = (name: ColumnName): string | null => {
    const col = columns[name];
    return col === undefined ? null : columnLetter(col);
  };
  if (cells.every((cell) => typeof cell !== "string" || cell.trim() === "")) return { kind: "blank" };

  const problems: RowNote[] = [];
  const warnings: RowNote[] = [];
  const problem = (name: ColumnName, message: string) =>
    problems.push({ row: rowNumber, column: letter(name), message });
  const warn = (name: ColumnName, message: string) =>
    warnings.push({ row: rowNumber, column: letter(name), message });

  const fields: FieldValues = {};
  const unreadable: SyncField[] = [];

  for (const field of SYNC_FIELDS) {
    if (columns[field] === undefined) continue;
    const text = field === "notes" ? cleanNotes(raw(field)) : cleanLine(raw(field));
    const max = MAX_LENGTH[field];
    if (max !== undefined && text.length > max) {
      problem(field, `${COLUMN_TITLES[field]} is longer than ${max} characters. Shorten it on the sheet.`);
      continue;
    }
    if (text === "") {
      fields[field] = null;
    } else if (field === "dateApplied" || field === "deadline") {
      const date = parseSheetDate(text);
      if (date === null) {
        unreadable.push(field);
        warn(field, `${COLUMN_TITLES[field]} isn't a date the sync can read (it reads dates like May 18, 2026), so it was left alone.`);
      } else fields[field] = date;
    } else if (field === "workMode") {
      const mode = parseWorkMode(text);
      if (mode === null) {
        unreadable.push(field);
        warn(field, `${COLUMN_TITLES[field]} isn't In-Person, Hybrid or Remote, so it was left alone.`);
      } else fields[field] = mode;
    } else if (field === "url") {
      if (/^https?:\/\/\S+$/.test(text)) fields[field] = text;
      else {
        unreadable.push(field);
        warn(field, `${COLUMN_TITLES[field]} isn't a web address starting with https://, so it was left alone.`);
      }
    } else fields[field] = text;
  }

  if (fields.company === null) problem("company", "This row has no company, so it was skipped.");
  if (fields.role === null) problem("role", "This row has no job title, so it was skipped. Add a title on the sheet to bring it in.");

  let siteId: number | null = null;
  const idText = raw("siteId").trim();
  if (idText !== "") {
    if (/^[1-9]\d{0,8}$/.test(idText)) siteId = Number(idText);
    else problem("siteId", "Site ID isn't a whole number. The sync fills that column in; clear the cell or put its number back.");
  }

  const yesNo = (name: ColumnName): YesNo => {
    const value = parseYesNo(raw(name));
    if (value === null) {
      warn(name, `${COLUMN_TITLES[name]} is neither Yes nor No, so it was read as empty.`);
      return "";
    }
    return value;
  };
  const roundDate = (name: ColumnName): string | null => {
    const text = cleanLine(raw(name));
    if (text === "") return null;
    const date = parseSheetDate(text);
    if (date === null) warn(name, `${COLUMN_TITLES[name]} isn't a date the sync can read, so the history has no day for it.`);
    return date;
  };
  const format = (name: ColumnName): string | null => cleanLine(raw(name)).slice(0, 200) || null;
  const evidenceColumns: ColumnName[] = [
    "dateApplied",
    "round1",
    "round1Date",
    "round1Format",
    "round2",
    "round2Date",
    "round2Format",
    "offer",
  ];
  const rounds: Rounds = {
    applied: yesNo("applied"),
    round1: yesNo("round1"),
    round1Date: roundDate("round1Date"),
    round1Format: format("round1Format"),
    round2: yesNo("round2"),
    round2Date: roundDate("round2Date"),
    round2Format: format("round2Format"),
    offer: yesNo("offer"),
    evidence: evidenceColumns.some((name) => raw(name).trim() !== ""),
  };

  if (problems.length > 0) return { kind: "skip", problems };
  return {
    kind: "row",
    row: {
      row: rowNumber,
      siteId,
      key: rowKey(fields.company ?? "", fields.role ?? ""),
      fields,
      statusCell: cleanLine(raw("status")),
      rounds,
      unreadable,
      warnings,
    },
  };
}
