// What status a sheet row stands for. Nothing is ever guessed from the
// Notes: the status comes from the Yes/No columns and the Status cell, and
// the notes can only raise a "have a look" hint. Pure, relative .ts imports
// only.
import { APPLICATION_STATUSES, STATUS_LABELS } from "../statuses.ts";
import type { ApplicationStatus } from "../statuses.ts";
import type { Rounds } from "./sheet-row.ts";

export type Derived = {
  status: ApplicationStatus;
  // The day it happened, when the sheet has one.
  at: string | null;
  note: string;
  // Applied? isn't Yes, but other columns say the application was sent.
  assumedApplied: boolean;
};

function roundNote(label: string, format: string | null): string {
  return format === null ? label : `${label}: ${format}`;
}

// The status the Yes/No columns give. The first rule that fits wins.
export function deriveStatus(rounds: Rounds, dateApplied: string | null): Derived {
  if (rounds.applied !== "yes" && !rounds.evidence) {
    return { status: "saved", at: null, note: "", assumedApplied: false };
  }
  const assumedApplied = rounds.applied !== "yes";
  if (rounds.offer === "yes") return { status: "offer", at: null, note: "", assumedApplied };
  if (rounds.offer === "no") return { status: "rejected", at: null, note: "No offer", assumedApplied };
  if (rounds.round2 === "no") {
    return { status: "rejected", at: null, note: "Not selected for the second round", assumedApplied };
  }
  if (rounds.round2 === "yes") {
    return {
      status: "interview",
      at: rounds.round2Date,
      note: roundNote("Second round", rounds.round2Format),
      assumedApplied,
    };
  }
  if (rounds.round1 === "no") {
    return { status: "rejected", at: null, note: "Not selected for the first round", assumedApplied };
  }
  if (rounds.round1 === "yes") {
    return {
      status: "interview",
      at: rounds.round1Date,
      note: roundNote("First round", rounds.round1Format),
      assumedApplied,
    };
  }
  return { status: "applied", at: dateApplied, note: "", assumedApplied };
}

// The Status cell as a status: its label ("Online assessment") or its id,
// in any letter case. Null when the cell is empty or says something else.
export function parseStatusCell(text: string): ApplicationStatus | null {
  const value = text.trim().toLowerCase();
  if (value === "") return null;
  return (
    APPLICATION_STATUSES.find(
      (status) => status === value || STATUS_LABELS[status].toLowerCase() === value,
    ) ?? null
  );
}

// How far along a status is. The others are outcomes and have no rank.
const RANK: Partial<Record<ApplicationStatus, number>> = {
  saved: 0,
  applied: 1,
  assessment: 2,
  screen: 2,
  interview: 3,
  offer: 4,
};

// The status the row stands for, from the Status cell and the Yes/No
// columns together. It depends on nothing else, so reading the same row
// twice gives the same answer. An outcome in the cell (rejected, withdrawn,
// ghosted, accepted) always stands. Otherwise the columns win when they
// are further along than the cell, or say rejected.
export function effectiveStatus(cell: ApplicationStatus | null, derived: ApplicationStatus): ApplicationStatus {
  if (cell === null) return derived;
  const cellRank = RANK[cell];
  if (cellRank === undefined) return cell;
  if (derived === "rejected") return derived;
  return (RANK[derived] ?? 0) > cellRank ? derived : cell;
}

export type HistoryEntry = {
  from: ApplicationStatus | null;
  to: ApplicationStatus;
  at: string | null;
  note: string;
};

// The history of an application that is new to the site, from what the
// row says: applied, then each interview round, then the offer or the
// rejection, and one last undated entry if the Status cell says something
// else again. A day earlier than the one before it is dropped (the second
// value says how many were).
export function newHistory(
  rounds: Rounds,
  dateApplied: string | null,
  status: ApplicationStatus,
): { history: HistoryEntry[]; droppedDays: number } {
  const steps: { to: ApplicationStatus; at: string | null; note: string }[] = [];
  const derived = deriveStatus(rounds, dateApplied);
  if (derived.status === "saved") {
    steps.push({ to: "saved", at: null, note: "" });
  } else {
    steps.push({ to: "applied", at: dateApplied, note: "" });
    if (rounds.round1 === "yes") {
      steps.push({ to: "interview", at: rounds.round1Date, note: roundNote("First round", rounds.round1Format) });
    } else if (rounds.round1 === "no") {
      steps.push({ to: "rejected", at: null, note: "Not selected for the first round" });
    }
    if (rounds.round2 === "yes") {
      steps.push({ to: "interview", at: rounds.round2Date, note: roundNote("Second round", rounds.round2Format) });
    } else if (rounds.round2 === "no") {
      steps.push({ to: "rejected", at: null, note: "Not selected for the second round" });
    }
    if (rounds.offer === "yes") steps.push({ to: "offer", at: null, note: "" });
    else if (rounds.offer === "no") steps.push({ to: "rejected", at: null, note: "No offer" });
  }
  if (steps[steps.length - 1].to !== status) steps.push({ to: status, at: null, note: "" });

  let latest: string | null = null;
  let droppedDays = 0;
  const history = steps.map((step, i): HistoryEntry => {
    let at = step.at;
    if (at !== null && latest !== null && at < latest) {
      at = null;
      droppedDays++;
    }
    if (at !== null) latest = at;
    return { from: i === 0 ? null : steps[i - 1].to, to: step.to, at, note: step.note };
  });
  return { history, droppedDays };
}

const NOTE_HINTS: [RegExp, ApplicationStatus, string][] = [
  [/withdr/i, "withdrawn", "The notes mention withdrawing"],
  [/no response|ghost/i, "ghosted", "The notes mention hearing nothing back"],
  [
    /reject|not selected|unsuccessful|declin|closed|filled/i,
    "rejected",
    "The notes mention a rejection or a closed posting",
  ],
];

// A status the notes hint at while the row still counts as open. Only a
// hint for the owner: the sync never acts on it.
export function notesHint(
  status: ApplicationStatus,
  notes: string | null,
): { proposedStatus: ApplicationStatus; reason: string } | null {
  if (notes === null || (status !== "applied" && status !== "interview")) return null;
  for (const [pattern, proposedStatus, reason] of NOTE_HINTS) {
    if (pattern.test(notes)) {
      return {
        proposedStatus,
        reason: `${reason}, but the status is ${STATUS_LABELS[status]}. If that's right, put ${STATUS_LABELS[proposedStatus]} in the Status column.`,
      };
    }
  }
  return null;
}
