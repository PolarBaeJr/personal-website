// Where each column of the owner's Google Sheet is. The columns are found
// by their header text, never by a fixed letter, so the owner can move
// them. Pure, with no imports, so plain node can load it.

export const DEFAULT_TAB = "Sheet1";
// The row the column headers are on. The applications start on the next.
export const HEADER_ROW = 5;

// 0 is "A", 25 is "Z", 26 is "AA".
export function columnLetter(index: number): string {
  let n = index;
  let out = "";
  for (;;) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    if (n < 26) return out;
    n = Math.floor(n / 26) - 1;
  }
}

// "AA" to 26. -1 if the text isn't a column.
export function columnIndex(letters: string): number {
  if (!/^[A-Z]+$/.test(letters)) return -1;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function tabName(tab: string): string {
  return /^[A-Za-z0-9_]+$/.test(tab) ? tab : `'${tab.replace(/'/g, "''")}'`;
}

// "Sheet1!X5".
export function a1(tab: string, col: number, row: number): string {
  return `${tabName(tab)}!${columnLetter(col)}${row}`;
}

// "Sheet1!X5:Y127", or one cell when the corners are the same.
export function a1Range(tab: string, col1: number, row1: number, col2: number, row2: number): string {
  const first = `${columnLetter(col1)}${row1}`;
  const last = `${columnLetter(col2)}${row2}`;
  return `${tabName(tab)}!${first === last ? first : `${first}:${last}`}`;
}

// The columns the sync reads. status and siteId are the two the sync owns
// and adds itself; the round and offer columns are only ever read.
export const COLUMN_NAMES = [
  "company",
  "role",
  "contact",
  "location",
  "workMode",
  "url",
  "deadline",
  "payPackage",
  "applied",
  "dateApplied",
  "round1",
  "round1Date",
  "round1Format",
  "round2",
  "round2Date",
  "round2Format",
  "offer",
  "notes",
  "appliedVia",
  "term",
  "status",
  "siteId",
] as const;

export type ColumnName = (typeof COLUMN_NAMES)[number];

// The header as the owner sees it, for messages. Never the cell's own text.
export const COLUMN_TITLES: Record<ColumnName, string> = {
  company: "Company",
  role: "Job Title",
  contact: "Point of Contact",
  location: "Office",
  workMode: "In-Person/Remote",
  url: "Link",
  deadline: "Closing Date",
  payPackage: "Package",
  applied: "Applied?",
  dateApplied: "Date Applied",
  round1: "Selected? (first round)",
  round1Date: "Date (first round)",
  round1Format: "Format (first round)",
  round2: "Selected? (second round)",
  round2Date: "Date (second round)",
  round2Format: "Format (second round)",
  offer: "Offer?",
  notes: "Notes",
  appliedVia: "Applied via",
  term: "Term",
  status: "Status",
  siteId: "Site ID",
};

// Headers that name one column each. "selected", "date" and "format" are
// not here: they repeat, once for each interview round, and are found by
// their order.
const NAMED: [string, ColumnName][] = [
  ["company", "company"],
  ["job title", "role"],
  ["point of contact", "contact"],
  ["office", "location"],
  ["link", "url"],
  ["closing date", "deadline"],
  ["package", "payPackage"],
  ["applied", "applied"],
  ["date applied", "dateApplied"],
  ["offer", "offer"],
  ["notes", "notes"],
  ["applied via", "appliedVia"],
  ["term", "term"],
  ["status", "status"],
  ["site id", "siteId"],
];

const REQUIRED: ColumnName[] = ["company", "role", "applied", "dateApplied"];

export type Columns = Partial<Record<ColumnName, number>>;

export type Layout = {
  columns: Columns;
  // Columns the sheet doesn't have: those fields are left alone this run.
  missingColumns: ColumnName[];
  // Letters of columns whose header the sync doesn't know.
  ignoredColumns: string[];
  // Header cells the sync adds for the columns it owns.
  headerWrites: { col: number; value: string }[];
};

// Trimmed, single-spaced, lower-case, without a trailing "?" or ":".
export function normalizeHeader(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase().replace(/[?:]$/, "").trim();
}

// Finds every column from the cells of the header row. A string is the
// reason the sheet can't be synced, in plain words.
export function locateColumns(headerCells: readonly string[]): Layout | string {
  const headers = headerCells.map((cell) => normalizeHeader(typeof cell === "string" ? cell : ""));
  const columns: Columns = {};
  const used = new Set<number>();
  const twice: ColumnName[] = [];

  headers.forEach((header, col) => {
    const name =
      NAMED.find(([alias]) => alias === header)?.[1] ??
      (header.startsWith("in-person") ? "workMode" : undefined);
    if (!name) return;
    if (columns[name] !== undefined) twice.push(name);
    else columns[name] = col;
    used.add(col);
  });
  if (twice.length > 0) {
    return `The header "${COLUMN_TITLES[twice[0]]}" is on row ${HEADER_ROW} more than once. Rename or remove one of them, then sync again.`;
  }

  // The interview rounds: the first "Selected?" from the left is the first
  // round and the second is the second round. Each is followed by its own
  // "Date" and "Format".
  const selected = headers.flatMap((header, col) => (header === "selected" ? [col] : []));
  if (selected.length > 2) {
    return `Row ${HEADER_ROW} has more than two "Selected?" headers. The sync knows a first and a second interview round only; rename or remove the others, then sync again.`;
  }
  selected.forEach((col, round) => {
    const prefix = round === 0 ? "round1" : "round2";
    columns[prefix] = col;
    used.add(col);
    const next = headers
      .map((header, at) => ({ header, at }))
      .filter(({ header, at }) => at > col && header !== "")
      .slice(0, 2);
    for (const { header, at } of next) {
      if (used.has(at)) break;
      if (header === "date" && columns[`${prefix}Date`] === undefined) {
        columns[`${prefix}Date`] = at;
        used.add(at);
      } else if (header === "format" && columns[`${prefix}Format`] === undefined) {
        columns[`${prefix}Format`] = at;
        used.add(at);
      } else break;
    }
  });

  const absent = REQUIRED.filter((name) => columns[name] === undefined);
  if (absent.length > 0) {
    return `Row ${HEADER_ROW} has no "${COLUMN_TITLES[absent[0]]}" header, so the sync can't tell which column is which. Send the cells of row ${HEADER_ROW} exactly as they are on the sheet.`;
  }

  // The two columns the sync owns go in the first empty header cells after
  // everything else, if the sheet doesn't have them yet.
  const headerWrites: Layout["headerWrites"] = [];
  let free = headers.reduce((last, header, col) => (header === "" ? last : col), -1) + 1;
  for (const name of ["status", "siteId"] as const) {
    if (columns[name] !== undefined) continue;
    columns[name] = free;
    headerWrites.push({ col: free, value: COLUMN_TITLES[name] });
    free++;
  }

  return {
    columns,
    missingColumns: COLUMN_NAMES.filter((name) => columns[name] === undefined),
    ignoredColumns: headers.flatMap((header, col) =>
      header !== "" && !used.has(col) ? [columnLetter(col)] : [],
    ),
    headerWrites,
  };
}
