// Imports nothing, so client forms, the chart code and plain node scripts
// can all use it.
export const APPLICATION_STATUSES = [
  "saved",
  "applied",
  "assessment",
  "screen",
  "interview",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
  "ghosted",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export function isApplicationStatus(value: string): value is ApplicationStatus {
  return (APPLICATION_STATUSES as readonly string[]).includes(value);
}

// Every status but "saved": the ones where the application was sent.
export const SENT_STATUSES = APPLICATION_STATUSES.filter(
  (status): status is Exclude<ApplicationStatus, "saved"> => status !== "saved",
);

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  saved: "Saved",
  applied: "Applied",
  assessment: "Online assessment",
  screen: "Screen",
  interview: "Interview",
  offer: "Offer",
  accepted: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  ghosted: "Ghosted",
};

// Which of the two accents (or the neutral) a status is drawn in, on the
// charts and the status pills alike.
export const STATUS_TONES: Record<ApplicationStatus, "accent" | "accent2" | "muted" | "bad"> = {
  saved: "muted",
  applied: "accent",
  assessment: "accent",
  screen: "accent",
  interview: "accent",
  offer: "accent2",
  accepted: "accent2",
  rejected: "bad",
  withdrawn: "muted",
  ghosted: "muted",
};

export const WORK_MODES = ["in_person", "hybrid", "remote"] as const;

export type WorkMode = (typeof WORK_MODES)[number];

export function isWorkMode(value: string): value is WorkMode {
  return (WORK_MODES as readonly string[]).includes(value);
}

export const WORK_MODE_LABELS: Record<WorkMode, string> = {
  in_person: "In-Person",
  hybrid: "Hybrid",
  remote: "Remote",
};

// Terms as the owner writes them ("2027-01 Spring", "Part-time"): the ones
// that start with a year and month first, in order, then the rest by name.
export function compareTerms(a: string, b: string): number {
  const dated = (term: string) => /^\d{4}-\d{2}/.test(term);
  if (dated(a) !== dated(b)) return dated(a) ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}
