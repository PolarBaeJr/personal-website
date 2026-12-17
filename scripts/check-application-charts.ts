// Self-check for the application tracker's date maths, chart models and
// chart layouts.
//   node scripts/check-application-charts.ts
import {
  addDays,
  dayNumber,
  isValidYmd,
  shortLabel,
  weekStart,
  ymdFromDayNumber,
} from "../src/lib/applications/dates.ts";
import {
  buildFlow,
  buildStatus,
  buildWeekly,
  summarize,
  type StatApplication,
  type StatTransition,
} from "../src/lib/applications/stats.ts";
import { flowScene } from "../src/lib/applications/charts/flow-scene.ts";
import { PALETTES } from "../src/lib/applications/charts/palette.ts";
import { NARROW, WIDE, type Scene } from "../src/lib/applications/charts/scene.ts";
import { statusScene } from "../src/lib/applications/charts/status-scene.ts";
import { sceneToSvg } from "../src/lib/applications/charts/svg-string.ts";
import { weeklyScene } from "../src/lib/applications/charts/weekly-scene.ts";
import type { ApplicationStatus } from "../src/lib/applications/statuses.ts";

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

// ---- Dates ----

equal(dayNumber("1970-01-01"), 0, "dayNumber of 1970-01-01");
equal(dayNumber("2000-03-01"), 11017, "dayNumber of 2000-03-01");
equal(ymdFromDayNumber(0), "1970-01-01", "ymdFromDayNumber(0)");
for (const ymd of ["1999-12-31", "2000-02-29", "2024-02-29", "2026-01-01", "2026-12-31"]) {
  equal(ymdFromDayNumber(dayNumber(ymd)), ymd, `round trip of ${ymd}`);
}
for (let n = 19000; n < 21000; n++) {
  const ymd = ymdFromDayNumber(n);
  if (!isValidYmd(ymd) || dayNumber(ymd) !== n) {
    fail(`day ${n} does not round-trip (${ymd})`);
    break;
  }
}
// 2026-03-02 was a Monday.
equal(weekStart("2026-03-02"), "2026-03-02", "weekStart of a Monday");
equal(weekStart("2026-03-08"), "2026-03-02", "weekStart of a Sunday");
equal(weekStart("2026-03-09"), "2026-03-09", "weekStart of the next Monday");
equal(weekStart("1970-01-01"), "1969-12-29", "weekStart of 1970-01-01 (a Thursday)");
equal(addDays("2026-02-27", 3), "2026-03-02", "addDays across a month end");
equal(shortLabel("2026-03-03"), "Mar 3", "shortLabel");
equal(isValidYmd("2026-02-29"), false, "2026-02-29 is not a real date");
equal(isValidYmd("2026-2-3"), false, "dates need two-digit months and days");

// ---- Models ----

type History = [ApplicationStatus, string][];

function build(histories: History[]): { apps: StatApplication[]; transitions: StatTransition[] } {
  const apps: StatApplication[] = [];
  const transitions: StatTransition[] = [];
  histories.forEach((history, i) => {
    const id = i + 1;
    apps.push({ id, status: history[history.length - 1][0], dateApplied: history[0][1] });
    for (const [to, at] of history) {
      transitions.push({ id: transitions.length + 1, applicationId: id, to, at });
    }
  });
  return { apps, transitions };
}

const SETS: Record<string, History[]> = {
  none: [],
  one: [[["applied", "2026-03-03"]]],
  mixed: [
    [["applied", "2026-01-05"]],
    [["applied", "2026-01-06"], ["rejected", "2026-01-20"]],
    [["applied", "2026-01-12"], ["assessment", "2026-01-15"], ["screen", "2026-01-22"], ["rejected", "2026-02-01"]],
    // A backward move: interview, then back to a screen.
    [["applied", "2026-01-13"], ["screen", "2026-01-20"], ["interview", "2026-01-27"], ["screen", "2026-02-03"]],
    // Created directly at interview.
    [["interview", "2026-02-02"]],
    // Ghosted, then revived.
    [["applied", "2026-02-03"], ["ghosted", "2026-03-01"], ["interview", "2026-03-10"], ["offer", "2026-03-20"], ["accepted", "2026-03-25"]],
    [["applied", "2026-02-10"], ["interview", "2026-02-20"], ["offer", "2026-03-01"]],
    [["applied", "2026-02-11"], ["withdrawn", "2026-02-12"]],
    [["applied", "2026-02-12"], ["ghosted", "2026-03-30"]],
  ],
};

function checkScene(scene: Scene, label: string) {
  const json = JSON.stringify(scene);
  if (/NaN|Infinity|undefined|null/.test(json)) fail(`${label}: a scene value is not a number`);
  for (const item of scene.items) {
    for (const [key, value] of Object.entries(item)) {
      if (typeof value === "number" && !Number.isFinite(value)) fail(`${label}: ${item.kind}.${key} is ${value}`);
    }
    if (item.kind === "rect" && (item.w < 0 || item.h < 0)) fail(`${label}: a rect has a negative size`);
    if (item.kind === "text" && item.text === "") fail(`${label}: an empty text`);
  }
  if (!scene.title || !scene.desc) fail(`${label}: no title or description`);
  for (const theme of ["light", "dark"] as const) {
    const svg = sceneToSvg(scene, PALETTES[theme]);
    if (!svg.startsWith("<svg ") || !svg.endsWith("</svg>")) fail(`${label}: bad svg (${theme})`);
    if (/NaN|undefined/.test(svg)) fail(`${label}: NaN or undefined in the svg (${theme})`);
  }
}

for (const [name, histories] of Object.entries(SETS)) {
  const { apps, transitions } = build(histories);
  const flow = buildFlow(apps, transitions);
  equal(flow.total, apps.length, `${name}: flow total`);

  const ends = flow.nodes.filter((node) => node.kind === "end");
  equal(ends.reduce((sum, node) => sum + node.value, 0), apps.length, `${name}: end nodes add up to the total`);
  for (const node of flow.nodes) {
    const out = flow.links.filter((link) => link.source === node.id).reduce((sum, link) => sum + link.value, 0);
    const into = flow.links.filter((link) => link.target === node.id).reduce((sum, link) => sum + link.value, 0);
    if (node.kind === "stage") equal(out, node.value, `${name}: links out of ${node.id}`);
    if (node.id !== "applied") equal(into, node.value, `${name}: links into ${node.id}`);
    if (node.value <= 0) fail(`${name}: node ${node.id} is empty`);
  }
  const columnOf = new Map(flow.nodes.map((node) => [node.id, node.column]));
  for (const link of flow.links) {
    if ((columnOf.get(link.source) ?? 0) >= (columnOf.get(link.target) ?? 0)) {
      fail(`${name}: link ${link.source} to ${link.target} does not move forward`);
    }
  }
  if (apps.length > 0) {
    equal(flow.nodes.find((node) => node.id === "applied")?.value, apps.length, `${name}: everything starts at applied`);
  }

  const status = buildStatus(apps, transitions);
  equal(Object.values(status.counts).reduce((sum, n) => sum + n, 0), apps.length, `${name}: status counts add up`);
  equal(summarize(apps, transitions).total, apps.length, `${name}: summary total`);

  const weekly = buildWeekly(apps, "2026-04-01");
  equal(weekly.weeks.reduce((sum, week) => sum + week.count, 0), apps.length, `${name}: weekly counts add up`);
  if (weekly.weeks.length < 8 || weekly.weeks.length > 26) fail(`${name}: ${weekly.weeks.length} weeks`);
  weekly.weeks.forEach((week, i) => {
    if (weekStart(week.start) !== week.start) fail(`${name}: week ${week.start} is not a Monday`);
    if (i > 0 && dayNumber(week.start) - dayNumber(weekly.weeks[i - 1].start) !== 7) {
      fail(`${name}: a week is missing before ${week.start}`);
    }
  });
  equal(weekly.weeks[weekly.weeks.length - 1].start, "2026-03-30", `${name}: the last week is this week`);

  for (const size of [WIDE, NARROW]) {
    const where = `${name} ${size.compact ? "narrow" : "wide"}`;
    checkScene(flowScene(flow, size), `${where} flow`);
    checkScene(weeklyScene(weekly, size), `${where} weekly`);
    checkScene(statusScene(status, size), `${where} status`);
  }
}

// ---- Specific cases ----

{
  const { apps, transitions } = build(SETS.one);
  const flow = buildFlow(apps, transitions);
  equal(flow.nodes.map((node) => [node.id, node.column]), [["applied", 0], ["waiting", 1]], "one: two columns");
  equal(flow.links, [{ source: "applied", target: "waiting", value: 1 }], "one: one ribbon");
  equal(buildStatus(apps, transitions).rates.response, { count: 0, total: 1, percent: 0 }, "one: response rate");
  equal(buildStatus([], []).rates.offer, { count: 0, total: 0, percent: null }, "none: rates have no percent");
}

{
  const { apps, transitions } = build(SETS.mixed);
  const flow = buildFlow(apps, transitions);
  const value = (id: string) => flow.nodes.find((node) => node.id === id)?.value ?? 0;
  const link = (source: string, target: string) =>
    flow.links.find((l) => l.source === source && l.target === target)?.value ?? 0;
  equal(value("screen"), 2, "mixed: assessment and screen share a stage");
  equal(value("interview"), 4, "mixed: interviews");
  equal(value("offer"), 2, "mixed: offers");
  equal(value("waiting"), 4, "mixed: still waiting");
  equal(link("applied", "interview"), 3, "mixed: skipped stages are not filled in");
  equal(link("screen", "interview"), 1, "mixed: the backward move counts once, forward");
  equal(link("interview", "waiting"), 2, "mixed: interview to waiting");
  equal(link("offer", "accepted"), 1, "mixed: the revived application ends at accepted");
  equal(value("ghosted"), 1, "mixed: a ghosting that was not the end is ignored");

  const status = buildStatus(apps, transitions);
  equal(status.rates.response.count, 6, "mixed: responses");
  equal(status.rates.interview.count, 4, "mixed: interview rate");
  equal(status.rates.offer.count, 2, "mixed: offer rate");
  equal(status.counts.screen, 1, "mixed: current screens");
}

{
  // A year of weekly applications is cut to the most recent 26 weeks.
  const histories: History[] = [];
  for (let i = 0; i < 52; i++) histories.push([["applied", addDays("2025-04-07", 7 * i)]]);
  const weekly = buildWeekly(build(histories).apps, "2026-04-01");
  equal(weekly.weeks.length, 26, "long: capped at 26 weeks");
  equal(weekly.truncated, true, "long: marked as cut");
  equal(weekly.weeks[25].start, "2026-03-30", "long: ends this week");
  equal(weekly.weeks[0].start, "2025-10-06", "long: starts 25 weeks earlier");

  const short = buildWeekly(build(SETS.one).apps, "2026-03-04");
  equal(short.weeks.length, 8, "one: padded to 8 weeks");
  equal(short.weeks[7], { start: "2026-03-02", count: 1 }, "one: counted in its week");
  equal(short.truncated, false, "one: not cut");

  // An application dated after today still shows.
  const ahead = buildWeekly(build([[["applied", "2026-05-06"]]]).apps, "2026-04-01");
  equal(ahead.weeks[ahead.weeks.length - 1], { start: "2026-05-04", count: 1 }, "ahead: the range reaches the latest week");
}

if (failures > 0) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log("application charts OK");
