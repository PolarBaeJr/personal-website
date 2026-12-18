// Shapes the stored applications into the three chart models and the list
// summary. Pure, with relative .ts imports only, so the self-check script
// can load it with plain node.
import { weekStart, addDays, dayNumber } from "./dates.ts";
import { APPLICATION_STATUSES } from "./statuses.ts";
import type { ApplicationStatus } from "./statuses.ts";

// The parts of an application and of a status change the charts need.
// Keep these this narrow: a chart must never be able to carry a contact,
// pay or notes text. A saved job is not an application yet, so the charts
// leave it out; "sent" below means every status but saved.
export type StatApplication = { id: number; status: ApplicationStatus; dateApplied: string | null };
export type StatTransition = {
  id: number;
  applicationId: number;
  to: ApplicationStatus;
  at: string | null;
};

export type FlowNode = {
  id: string;
  label: string;
  // For narrow charts.
  short: string;
  value: number;
  column: number;
  kind: "stage" | "end";
};
export type FlowLink = { source: string; target: string; value: number };
export type FlowModel = { total: number; nodes: FlowNode[]; links: FlowLink[] };

// Assessment and screen share one stage.
const STAGE_RANK: Partial<Record<ApplicationStatus, number>> = {
  applied: 0,
  assessment: 1,
  screen: 1,
  interview: 2,
  offer: 3,
};

const STAGES = [
  { id: "applied", label: "Applied", short: "Applied" },
  { id: "screen", label: "Assessment or screen", short: "Screen" },
  { id: "interview", label: "Interview", short: "Interview" },
  { id: "offer", label: "Offer", short: "Offer" },
];

// Top to bottom in the last column. "waiting" stands for every application
// that has no outcome yet.
const ENDS = [
  { id: "accepted", label: "Accepted", short: "Accepted" },
  { id: "waiting", label: "Still waiting", short: "Waiting" },
  { id: "withdrawn", label: "Withdrawn", short: "Withdrawn" },
  { id: "ghosted", label: "Ghosted", short: "Ghosted" },
  { id: "rejected", label: "Rejected", short: "Rejected" },
];

function historyByApplication(transitions: StatTransition[]): Map<number, StatTransition[]> {
  const byApp = new Map<number, StatTransition[]>();
  for (const t of transitions) {
    const list = byApp.get(t.applicationId);
    if (list) list.push(t);
    else byApp.set(t.applicationId, [t]);
  }
  for (const list of byApp.values()) {
    list.sort((a, b) => a.id - b.id);
  }
  return byApp;
}

// Each application is one path: the stages it ever reached, in stage order
// (so going back a stage can't make a loop), then where it stands now.
// Saved jobs are left out; total is the number sent.
export function buildFlow(all: StatApplication[], transitions: StatTransition[]): FlowModel {
  const apps = all.filter((app) => app.status !== "saved");
  const byApp = historyByApplication(transitions);
  const values = new Map<string, number>();
  const linkValues = new Map<string, number>();

  for (const app of apps) {
    // Every application counts as applied, even one created at a later
    // status.
    const ranks = new Set<number>([0]);
    for (const t of byApp.get(app.id) ?? []) {
      const rank = STAGE_RANK[t.to];
      if (rank !== undefined) ranks.add(rank);
    }
    const currentRank = STAGE_RANK[app.status];
    if (currentRank !== undefined) ranks.add(currentRank);
    const end = ENDS.some((e) => e.id === app.status) ? app.status : "waiting";
    const path = [...[...ranks].sort((a, b) => a - b).map((rank) => STAGES[rank].id), end];
    path.forEach((id, i) => {
      values.set(id, (values.get(id) ?? 0) + 1);
      if (i > 0) {
        const key = `${path[i - 1]}|${id}`;
        linkValues.set(key, (linkValues.get(key) ?? 0) + 1);
      }
    });
  }

  // A stage nobody reached gets no column, so the columns after it close
  // up. The outcomes all share the column after the last stage.
  const nodes: FlowNode[] = [];
  for (const stage of STAGES) {
    const value = values.get(stage.id) ?? 0;
    if (value > 0) nodes.push({ ...stage, value, column: nodes.length, kind: "stage" });
  }
  const endColumn = nodes.length;
  for (const end of ENDS) {
    const value = values.get(end.id) ?? 0;
    if (value > 0) nodes.push({ ...end, value, column: endColumn, kind: "end" });
  }

  const order = new Map(nodes.map((node, i) => [node.id, i]));
  const links: FlowLink[] = [...linkValues.entries()]
    .map(([key, value]) => {
      const [source, target] = key.split("|");
      return { source, target, value };
    })
    .sort(
      (a, b) =>
        (order.get(a.source) ?? 0) - (order.get(b.source) ?? 0) ||
        (order.get(a.target) ?? 0) - (order.get(b.target) ?? 0),
    );

  return { total: apps.length, nodes, links };
}

export type WeeklyModel = {
  weeks: { start: string; count: number }[];
  max: number;
  // True when older weeks were left off.
  truncated: boolean;
  // Sent applications with no applied date, which no week can count.
  undated: number;
};

const MIN_WEEKS = 8;
const MAX_WEEKS = 53;

// Applications sent per week (Monday to Sunday), with empty weeks filled in.
// Saved jobs are left out.
export function buildWeekly(apps: StatApplication[], today: string): WeeklyModel {
  const counts = new Map<string, number>();
  let undated = 0;
  for (const app of apps) {
    if (app.status === "saved") continue;
    if (app.dateApplied === null) {
      undated++;
      continue;
    }
    const start = weekStart(app.dateApplied);
    counts.set(start, (counts.get(start) ?? 0) + 1);
  }
  const thisWeek = weekStart(today);
  const starts = [...counts.keys(), thisWeek].sort();
  const last = starts[starts.length - 1];
  let span = (dayNumber(last) - dayNumber(starts[0])) / 7 + 1;
  const truncated = span > MAX_WEEKS;
  span = Math.min(Math.max(span, MIN_WEEKS), MAX_WEEKS);

  const weeks: WeeklyModel["weeks"] = [];
  for (let i = span - 1; i >= 0; i--) {
    const start = addDays(last, -7 * i);
    weeks.push({ start, count: counts.get(start) ?? 0 });
  }
  return { weeks, max: Math.max(0, ...weeks.map((week) => week.count)), truncated, undated };
}

export type Rate = { count: number; total: number; percent: number | null };

export type StatusModel = {
  // Applications sent; the rates are out of this.
  total: number;
  // Jobs saved but not applied for yet.
  saved: number;
  counts: Record<ApplicationStatus, number>;
  rates: { response: Rate; interview: Rate; offer: Rate };
};

const RESPONSE: ApplicationStatus[] = [
  "assessment",
  "screen",
  "interview",
  "offer",
  "accepted",
  "rejected",
];
const INTERVIEW: ApplicationStatus[] = ["interview", "offer", "accepted"];
const OFFER: ApplicationStatus[] = ["offer", "accepted"];

function rate(count: number, total: number): Rate {
  return { count, total, percent: total === 0 ? null : Math.round((count / total) * 100) };
}

// Counts by current status; the rates count every sent application that was
// ever at one of the statuses, whatever happened next.
export function buildStatus(apps: StatApplication[], transitions: StatTransition[]): StatusModel {
  const byApp = historyByApplication(transitions);
  const counts = Object.fromEntries(
    APPLICATION_STATUSES.map((status) => [status, 0]),
  ) as Record<ApplicationStatus, number>;
  let response = 0;
  let interview = 0;
  let offer = 0;
  for (const app of apps) {
    counts[app.status]++;
    if (app.status === "saved") continue;
    const ever = new Set<ApplicationStatus>([app.status]);
    for (const t of byApp.get(app.id) ?? []) ever.add(t.to);
    if (RESPONSE.some((status) => ever.has(status))) response++;
    if (INTERVIEW.some((status) => ever.has(status))) interview++;
    if (OFFER.some((status) => ever.has(status))) offer++;
  }
  const total = apps.length - counts.saved;
  return {
    total,
    saved: counts.saved,
    counts,
    rates: {
      response: rate(response, total),
      interview: rate(interview, total),
      offer: rate(offer, total),
    },
  };
}

export type Summary = {
  // Everything in the tracker, then how many were sent and how many are
  // only saved. The rates are out of the ones sent.
  total: number;
  sent: number;
  saved: number;
  byStatus: Record<ApplicationStatus, number>;
  responseRate: Rate;
  interviewRate: Rate;
  offerRate: Rate;
};

export function summarize(apps: StatApplication[], transitions: StatTransition[]): Summary {
  const { total, saved, counts, rates } = buildStatus(apps, transitions);
  return {
    total: apps.length,
    sent: total,
    saved,
    byStatus: counts,
    responseRate: rates.response,
    interviewRate: rates.interview,
    offerRate: rates.offer,
  };
}
