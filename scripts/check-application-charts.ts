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

// A null day is a status change nobody dated.
type History = [ApplicationStatus, string | null][];

// The applied date is the day of the first entry that isn't "saved".
function build(histories: History[]): { apps: StatApplication[]; transitions: StatTransition[] } {
  const apps: StatApplication[] = [];
  const transitions: StatTransition[] = [];
  histories.forEach((history, i) => {
    const id = i + 1;
    const sent = history.find(([status]) => status !== "saved");
    apps.push({ id, status: history[history.length - 1][0], dateApplied: sent ? sent[1] : null });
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
  // Saved jobs and undated ones next to ordinary ones.
  saved: [
    [["saved", "2026-03-01"]],
    [["saved", null]],
    [["saved", "2026-03-02"], ["applied", "2026-03-10"]],
    [["applied", null]],
    [["applied", null], ["rejected", null]],
    [["applied", "2026-03-12"], ["interview", "2026-03-20"]],
  ],
  onlySaved: [[["saved", "2026-03-01"]], [["saved", null]]],
  volume: volumeSet().map((entry) => entry.history),
};

// A tracker at realistic volume: 122 made-up applications over 35
// weeks in two terms. 41 are only saved, 3 were sent on a day nobody
// recorded, 26 were rejected, 3 reached an interview, 1 got an offer and
// was then rejected, and the rest are waiting.
function volumeSet(): { history: History; term: string }[] {
  const out: { history: History; term: string }[] = [];
  let sent = 0;
  for (let i = 0; i < 122; i++) {
    const term = i % 3 === 0 ? "2027-01 Spring" : "2026-09 Fall";
    if (i % 3 === 2 || i === 0) {
      out.push({ history: [["saved", null]], term });
      continue;
    }
    const n = sent++;
    // Bunched up, like real weeks: nothing some weeks and a dozen in others.
    const day = addDays("2026-04-06", Math.floor((n * n) / 28) + (n % 5));
    if (n < 3) out.push({ history: [["applied", null]], term });
    else if (n % 3 === 0 && n < 82) out.push({ history: [["applied", day], ["rejected", null]], term });
    else if (n === 10 || n === 40 || n === 70) {
      out.push({ history: [["applied", day], ["interview", addDays(day, 9)]], term });
    } else if (n === 20) {
      out.push({
        history: [["applied", day], ["interview", addDays(day, 8)], ["offer", addDays(day, 20)], ["rejected", addDays(day, 30)]],
        term,
      });
    } else out.push({ history: [["applied", day]], term });
  }
  return out;
}

function checkScene(scene: Scene, label: string) {
  const json = JSON.stringify(scene);
  if (/NaN|Infinity|undefined|null/.test(json)) fail(`${label}: a scene value is not a number`);
  const inside = (x: number, y: number) => x >= 0 && x <= scene.width && y >= 0 && y <= scene.height;
  for (const item of scene.items) {
    for (const [key, value] of Object.entries(item)) {
      if (typeof value === "number" && !Number.isFinite(value)) fail(`${label}: ${item.kind}.${key} is ${value}`);
    }
    if (item.kind === "rect" && (item.w < 0 || item.h < 0)) fail(`${label}: a rect has a negative size`);
    if (item.kind === "rect" && !(inside(item.x, item.y) && inside(item.x + item.w, item.y + item.h))) {
      fail(`${label}: a rect is outside the picture`);
    }
    if (item.kind === "text" && item.text === "") fail(`${label}: an empty text`);
    if (item.kind === "text" && !inside(item.x, item.y)) fail(`${label}: a text is outside the picture`);
    if (item.kind === "text" && item.text === "\u2026") fail(`${label}: a label was cut down to nothing`);
  }
  if (label.endsWith(" flow")) {
    // The outcome labels are the texts furthest right; none may sit on
    // top of another.
    const texts = scene.items.flatMap((item) =>
      item.kind === "text" && item.anchor === "start" ? [item] : [],
    );
    const right = Math.max(...texts.map((item) => item.x));
    const ends = texts.filter((item) => item.x === right).sort((a, b) => a.y - b.y);
    ends.forEach((item, i) => {
      if (i > 0 && item.y - ends[i - 1].y < item.size) {
        fail(`${label}: two outcome labels overlap`);
      }
    });
  }
  if (!scene.title || !scene.desc) fail(`${label}: no title or description`);
  for (const theme of ["light", "dark"] as const) {
    const svg = sceneToSvg(scene, PALETTES[theme]);
    if (!svg.startsWith("<svg ") || !svg.endsWith("</svg>")) fail(`${label}: bad svg (${theme})`);
    if (/NaN|undefined/.test(svg)) fail(`${label}: NaN or undefined in the svg (${theme})`);
  }
}

function checkSet(name: string, histories: History[], scope?: string) {
  const { apps, transitions } = build(histories);
  // Saved jobs are not applications yet: the charts count the ones sent.
  const sent = apps.filter((app) => app.status !== "saved");
  const dated = sent.filter((app) => app.dateApplied !== null);
  const flow = buildFlow(apps, transitions);
  equal(flow.total, sent.length, `${name}: flow total`);

  const ends = flow.nodes.filter((node) => node.kind === "end");
  equal(ends.reduce((sum, node) => sum + node.value, 0), sent.length, `${name}: end nodes add up to the total`);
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
  if (sent.length > 0) {
    equal(flow.nodes.find((node) => node.id === "applied")?.value, sent.length, `${name}: everything starts at applied`);
  }

  const status = buildStatus(apps, transitions);
  equal(Object.values(status.counts).reduce((sum, n) => sum + n, 0), apps.length, `${name}: status counts add up`);
  equal(status.total, sent.length, `${name}: status total is the number sent`);
  equal(status.saved, apps.length - sent.length, `${name}: saved count`);
  equal(status.rates.response.total, sent.length, `${name}: rates are out of the number sent`);
  const summary = summarize(apps, transitions);
  equal([summary.total, summary.sent, summary.saved], [apps.length, sent.length, apps.length - sent.length], `${name}: summary totals`);

  const today = name.startsWith("volume") ? "2026-12-07" : "2026-04-01";
  const weekly = buildWeekly(apps, today);
  equal(weekly.weeks.reduce((sum, week) => sum + week.count, 0), dated.length, `${name}: weekly counts add up`);
  equal(weekly.undated, sent.length - dated.length, `${name}: sent without a date`);
  if (weekly.weeks.length < 8 || weekly.weeks.length > 53) fail(`${name}: ${weekly.weeks.length} weeks`);
  weekly.weeks.forEach((week, i) => {
    if (weekStart(week.start) !== week.start) fail(`${name}: week ${week.start} is not a Monday`);
    if (i > 0 && dayNumber(week.start) - dayNumber(weekly.weeks[i - 1].start) !== 7) {
      fail(`${name}: a week is missing before ${week.start}`);
    }
  });
  equal(weekly.weeks[weekly.weeks.length - 1].start, weekStart(today), `${name}: the last week is this week`);

  for (const size of [WIDE, NARROW]) {
    const where = `${name} ${size.compact ? "narrow" : "wide"}`;
    checkScene(flowScene(flow, size, scope), `${where} flow`);
    checkScene(weeklyScene(weekly, size, scope), `${where} weekly`);
    checkScene(statusScene(status, size, scope), `${where} status`);
  }
}

for (const [name, histories] of Object.entries(SETS)) checkSet(name, histories);
// One term at a time, as the term filter shows it, and a term with nothing.
for (const term of ["2026-09 Fall", "2027-01 Spring"]) {
  checkSet(
    `volume ${term}`,
    volumeSet().filter((entry) => entry.term === term).map((entry) => entry.history),
    term,
  );
}
checkSet("no such term", [], "2028-01 Spring");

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
  const { apps, transitions } = build(SETS.volume);
  equal(apps.length, 122, "volume: 122 applications");
  const status = buildStatus(apps, transitions);
  equal(status.saved, 41, "volume: saved");
  equal(status.total, 81, "volume: sent");
  equal(status.counts.rejected, 27, "volume: rejected");
  equal(status.counts.interview, 3, "volume: at interview");
  equal(status.rates.offer.count, 1, "volume: one offer");
  const weekly = buildWeekly(apps, "2026-12-07");
  equal(weekly.undated, 3, "volume: sent on a day nobody recorded");
  equal(weekly.weeks.length, 36, "volume: every week since the first application");
  equal(weekly.truncated, false, "volume: nothing cut");
  // Saved jobs never reach a drawing except as the one line on the status
  // chart.
  const wide = statusScene(status, WIDE);
  equal(
    wide.items.filter((item) => item.kind === "text" && item.text === "Saved, not applied yet: 41").length,
    1,
    "volume: the saved line",
  );
  equal(wide.items.filter((item) => item.kind === "text" && item.text === "Saved").length, 0, "volume: no bar for saved");
  equal(statusScene(buildStatus(...Object.values(build(SETS.mixed)) as [StatApplication[], StatTransition[]]), WIDE).table.rows.length, 12, "mixed: nine statuses and three rates");
}

{
  // Sixty weeks of weekly applications are cut to the most recent 53.
  const histories: History[] = [];
  for (let i = 0; i < 60; i++) histories.push([["applied", addDays("2025-02-10", 7 * i)]]);
  const weekly = buildWeekly(build(histories).apps, "2026-04-01");
  equal(weekly.weeks.length, 53, "long: capped at 53 weeks");
  equal(weekly.truncated, true, "long: marked as cut");
  equal(weekly.weeks[52].start, "2026-03-30", "long: ends this week");
  equal(weekly.weeks[0].start, "2025-03-31", "long: starts 52 weeks earlier");
  for (const size of [WIDE, NARROW]) checkScene(weeklyScene(weekly, size), `long ${size.compact ? "narrow" : "wide"} weekly`);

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
