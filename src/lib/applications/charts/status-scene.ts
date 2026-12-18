// Where every sent application stands now, plus three rates. Saved jobs are
// not applications yet, so they get one line of text and no bar. Pure,
// relative .ts imports only.
import { SENT_STATUSES, STATUS_LABELS, STATUS_TONES } from "../statuses.ts";
import type { Rate, StatusModel } from "../stats.ts";
import { emptyMessage, round, scopeSuffix } from "./scene.ts";
import type { Scene, SceneItem, SceneSize } from "./scene.ts";

const PAD = 16;
const SAVED_LINE = 22;

function rateText(rate: Rate): string {
  return rate.percent === null ? "None yet" : `${rate.percent}% (${rate.count} of ${rate.total})`;
}

export function statusScene(model: StatusModel, size: SceneSize, scope?: string): Scene {
  const { width, height, compact } = size;
  const items: SceneItem[] = [];
  const empty = model.total === 0 && model.saved === 0;
  const savedText = model.saved > 0 ? `Saved, not applied yet: ${model.saved}` : "";
  const rates: [string, Rate][] = [
    ["Response", model.rates.response],
    ["Interview", model.rates.interview],
    ["Offer", model.rates.offer],
  ];

  let rowsTop: number;
  if (compact) {
    // Three lines: name, percent, and the count on the right.
    rates.forEach(([name, rate], i) => {
      const y = PAD + 18 + i * 28;
      if (rate.percent === null) {
        items.push(
          { kind: "text", x: PAD, y, text: name, size: 13, anchor: "start", tone: "muted" },
          { kind: "text", x: width - PAD, y, text: "None yet", size: 12, anchor: "end", tone: "muted" },
        );
        return;
      }
      items.push(
        { kind: "text", x: PAD, y, text: name, size: 13, anchor: "start", tone: "muted" },
        {
          kind: "text",
          x: 150,
          y,
          text: `${rate.percent}%`,
          size: 18,
          weight: 600,
          anchor: "end",
          tone: "ink",
        },
        {
          kind: "text",
          x: width - PAD,
          y,
          text: `${rate.count} of ${rate.total}`,
          size: 12,
          anchor: "end",
          tone: "muted",
        },
      );
    });
    rowsTop = PAD + 96;
  } else {
    const tileW = (width - PAD * 2) / 3;
    rates.forEach(([name, rate], i) => {
      const x = round(PAD + tileW * i);
      if (rate.percent === null) {
        items.push(
          { kind: "text", x, y: PAD + 14, text: `${name} rate`, size: 13, anchor: "start", tone: "muted" },
          { kind: "text", x, y: PAD + 44, text: "None yet", size: 18, anchor: "start", tone: "muted" },
        );
        return;
      }
      items.push(
        { kind: "text", x, y: PAD + 14, text: `${name} rate`, size: 13, anchor: "start", tone: "muted" },
        {
          kind: "text",
          x,
          y: PAD + 52,
          text: `${rate.percent}%`,
          size: 32,
          weight: 600,
          anchor: "start",
          tone: "ink",
        },
        {
          kind: "text",
          x,
          y: PAD + 74,
          text: `${rate.count} of ${rate.total}`,
          size: 12,
          anchor: "start",
          tone: "muted",
        },
      );
    });
    rowsTop = PAD + 104;
  }

  const labelW = compact ? 116 : 160;
  const countW = 36;
  const trackX = empty ? PAD : PAD + labelW;
  const trackW = width - PAD - trackX - (empty ? 0 : countW);
  const rowH = (height - rowsTop - PAD - (savedText ? SAVED_LINE : 0)) / SENT_STATUSES.length;
  const barH = 10;
  const max = Math.max(1, ...SENT_STATUSES.map((status) => model.counts[status]));
  const labelSize = compact ? 11 : 13;

  SENT_STATUSES.forEach((status, i) => {
    const mid = rowsTop + rowH * (i + 0.5);
    const count = model.counts[status];
    items.push({
      kind: "rect",
      x: trackX,
      y: round(mid - barH / 2),
      w: trackW,
      h: barH,
      rx: 3,
      tone: "line",
    });
    if (empty) return;
    if (count > 0) {
      items.push({
        kind: "rect",
        x: trackX,
        y: round(mid - barH / 2),
        w: round(Math.max((count / max) * trackW, 6)),
        h: barH,
        rx: 3,
        tone: STATUS_TONES[status],
      });
    }
    items.push(
      {
        kind: "text",
        x: PAD,
        y: round(mid + labelSize * 0.35),
        text: STATUS_LABELS[status],
        size: labelSize,
        anchor: "start",
        tone: "ink",
      },
      {
        kind: "text",
        x: width - PAD,
        y: round(mid + labelSize * 0.35),
        text: String(count),
        size: labelSize,
        weight: 600,
        anchor: "end",
        tone: "ink",
      },
    );
  });
  if (savedText) {
    items.push({
      kind: "text",
      x: PAD,
      y: height - PAD,
      text: savedText,
      size: labelSize,
      anchor: "start",
      tone: "muted",
    });
  }
  if (empty) items.push(...emptyMessage(size, scope !== undefined));

  return {
    width,
    height,
    title: `Applications by status${scopeSuffix(scope)}`,
    desc: empty
      ? scope === undefined
        ? "No applications yet, so there is nothing to draw."
        : `Nothing for ${scope}, so there is nothing to draw.`
      : `Where ${model.total} ${
          model.total === 1 ? "application stands" : "applications stand"
        }${scope === undefined ? "" : ` for ${scope}`} now.${
          savedText ? ` ${savedText}.` : ""
        } Response rate ${rateText(model.rates.response)}, interview rate ${rateText(
          model.rates.interview,
        )}, offer rate ${rateText(model.rates.offer)}.`,
    items,
    table: {
      caption: "Applications by status, and how many ever got a response, an interview or an offer",
      head: ["Status", "Applications"],
      rows: [
        ...SENT_STATUSES.map((status) => [STATUS_LABELS[status], String(model.counts[status])]),
        ...(savedText ? [["Saved, not applied yet", String(model.saved)]] : []),
        ...rates.map(([name, rate]) => [`${name} rate`, rateText(rate)]),
      ],
    },
  };
}
