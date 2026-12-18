// Applications sent per week, as bars. Pure, relative .ts imports only.
import { shortLabel } from "../dates.ts";
import type { WeeklyModel } from "../stats.ts";
import { emptyMessage, round, scopeSuffix } from "./scene.ts";
import type { Scene, SceneItem, SceneSize } from "./scene.ts";

const LEFT = 36;
const RIGHT = 20;
const TOP = 24;
const BOTTOM = 36;
const MAX_BAR = 40;

export function weeklyScene(model: WeeklyModel, size: SceneSize, scope?: string): Scene {
  const { width, height } = size;
  const innerW = width - LEFT - RIGHT;
  const innerH = height - TOP - BOTTOM;
  const base = TOP + innerH;
  const empty = model.max === 0;
  // One application is a quarter of the height, never a full-height bar.
  const axisTop = Math.max(4, Math.ceil(model.max / 4) * 4);
  const items: SceneItem[] = [];

  for (const tick of [0, axisTop / 2, axisTop]) {
    const y = round(base - (tick / axisTop) * innerH);
    items.push({ kind: "line", x1: LEFT, y1: y, x2: width - RIGHT, y2: y, tone: "line" });
    if (!empty) {
      items.push({
        kind: "text",
        x: LEFT - 8,
        y: y + 4,
        text: String(tick),
        size: 11,
        anchor: "end",
        tone: "muted",
      });
    }
  }

  const slot = innerW / model.weeks.length;
  const barW = round(Math.max(2, Math.min(MAX_BAR, slot * 0.7)));
  const every = Math.ceil(model.weeks.length / Math.max(1, Math.floor(innerW / 64)));
  model.weeks.forEach((week, i) => {
    const cx = LEFT + slot * (i + 0.5);
    const h = empty ? 8 : round((week.count / axisTop) * innerH);
    if (h > 0) {
      items.push({
        kind: "rect",
        x: round(cx - barW / 2),
        y: round(base - h),
        w: barW,
        h,
        rx: Math.min(3, h / 2),
        tone: empty ? "line" : "accent",
      });
    }
    if (!empty && i % every === 0) {
      items.push({
        kind: "text",
        x: round(cx),
        y: base + 18,
        text: shortLabel(week.start),
        size: 11,
        anchor: "middle",
        tone: "muted",
      });
    }
  });
  // Sent applications with no applied date can't go in any week.
  const undated =
    model.undated === 0
      ? ""
      : `${model.undated} more ${model.undated === 1 ? "has" : "have"} no applied date`;
  if (undated) {
    items.push({
      kind: "text",
      x: width - RIGHT,
      y: 14,
      text: undated,
      size: 11,
      anchor: "end",
      tone: "muted",
    });
  }
  if (empty) items.push(...emptyMessage(size, scope !== undefined));

  const total = model.weeks.reduce((sum, week) => sum + week.count, 0);
  const caption = model.truncated
    ? `Applications sent per week (the last ${model.weeks.length} weeks)`
    : "Applications sent per week";
  return {
    width,
    height,
    title: `Applications per week${scopeSuffix(scope)}`,
    desc: empty
      ? `${
          scope === undefined
            ? "No applications yet, so there is nothing to draw."
            : `No applications with an applied date for ${scope}, so there is nothing to draw.`
        }${undated ? ` ${undated}.` : ""}`
      : `${total} ${total === 1 ? "application" : "applications"}${
          scope === undefined ? "" : ` for ${scope}`
        } sent over the last ${model.weeks.length} weeks, counted by the week they were sent.${
          undated ? ` ${undated}.` : ""
        }`,
    items,
    table: {
      caption: undated ? `${caption}; ${undated}` : caption,
      head: ["Week starting", "Applications"],
      rows: model.weeks.map((week) => [week.start, String(week.count)]),
    },
  };
}
