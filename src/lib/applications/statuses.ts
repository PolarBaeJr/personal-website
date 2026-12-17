// Imports nothing, so client forms, the chart code and plain node scripts
// can all use it.
export const APPLICATION_STATUSES = [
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

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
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
export const STATUS_TONES: Record<ApplicationStatus, "accent" | "accent2" | "muted"> = {
  applied: "accent",
  assessment: "accent",
  screen: "accent",
  interview: "accent",
  offer: "accent2",
  accepted: "accent2",
  rejected: "muted",
  withdrawn: "muted",
  ghosted: "muted",
};
