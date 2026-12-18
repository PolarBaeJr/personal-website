// The flow (Sankey) chart: one column per stage reached, then a last column
// for where each application stands now. Pure, relative .ts imports only.
import type { FlowModel, FlowNode } from "../stats.ts";
import { emptyMessage, fitText, round, scopeSuffix } from "./scene.ts";
import type { Scene, SceneItem, SceneSize, Tone } from "./scene.ts";

const GAP = 18;
const MAX_PER_APPLICATION = 56;
const TOP = 52;
const BOTTOM = 20;

function nodeTone(node: FlowNode): Tone {
  if (node.id === "offer" || node.id === "accepted") return "accent2";
  return node.kind === "stage" ? "accent" : "muted";
}

// A band t tall from (x0, ys) to (x1, yt): its top and bottom edges are the
// same S-curve, level where it meets each node.
function ribbon(x0: number, x1: number, ys: number, yt: number, t: number): string {
  const xm = round((x0 + x1) / 2);
  const [a, b, c, d] = [round(ys), round(yt), round(yt + t), round(ys + t)];
  return `M${x0},${a} C${xm},${a} ${xm},${b} ${x1},${b} L${x1},${c} C${xm},${c} ${xm},${d} ${x0},${d} Z`;
}

export function flowScene(model: FlowModel, size: SceneSize, scope?: string): Scene {
  const { width, height, compact } = size;
  const nodeW = compact ? 10 : 14;
  const gutter = compact ? 96 : 172;
  const left = compact ? 12 : 16;
  const innerH = height - TOP - BOTTOM;
  const lastX = width - gutter - nodeW;
  const items: SceneItem[] = [];
  const table = {
    caption: "Applications moving from each stage to the next",
    head: ["From", "To", "Applications"],
    rows: [] as string[][],
  };

  if (model.total === 0) {
    items.push(
      { kind: "path", d: ribbon(left + nodeW, lastX, TOP + 40, TOP + 110, 130), tone: "line", opacity: 0.5 },
      { kind: "rect", x: left, y: TOP + 40, w: nodeW, h: 200, tone: "line" },
      { kind: "rect", x: lastX, y: TOP + 110, w: nodeW, h: 130, tone: "line" },
      ...emptyMessage(size, scope !== undefined),
    );
    return {
      width,
      height,
      title: `Application flow${scopeSuffix(scope)}`,
      desc:
        scope === undefined
          ? "No applications yet, so there is nothing to draw."
          : `No applications were sent for ${scope}, so there is nothing to draw.`,
      items,
      table,
    };
  }

  const columnCount = Math.max(...model.nodes.map((node) => node.column)) + 1;
  const columns = Array.from({ length: columnCount }, (_, c) =>
    model.nodes.filter((node) => node.column === c),
  );
  // There are always at least two columns here: every application is in
  // Applied and in one outcome.
  const spacing = (lastX - left) / (columnCount - 1);
  // Pixels per application: as many as let the fullest column fit with its
  // gaps, capped so a handful of applications don't fill the whole height.
  // Past about 400 applications this falls under 1, and the minimum sizes
  // below then make a node's height disagree with where its ribbons sit.
  // Nothing handles that yet.
  const k = Math.min(
    MAX_PER_APPLICATION,
    ...columns.map(
      (nodes) =>
        (innerH - (nodes.length - 1) * GAP) / nodes.reduce((sum, node) => sum + node.value, 0),
    ),
  );
  const nodeH = (node: FlowNode) => Math.max(node.value * k, 2);
  const drawn = Math.max(
    ...columns.map(
      (nodes) => nodes.reduce((sum, node) => sum + nodeH(node), 0) + (nodes.length - 1) * GAP,
    ),
  );
  // Every column starts at the same height, with the tallest one centred.
  const top = TOP + (innerH - drawn) / 2;

  const box = new Map<string, { x: number; y: number; h: number; node: FlowNode }>();
  columns.forEach((nodes, c) => {
    let y = top;
    for (const node of nodes) {
      box.set(node.id, { x: round(left + spacing * c), y, h: nodeH(node), node });
      y += nodeH(node) + GAP;
    }
  });

  // Where the next ribbon leaves or enters each node. Ribbons leave in the
  // model's order (next stage first, then outcomes from the top) and enter
  // with the nearest column on top.
  const outAt = new Map<string, number>();
  const inAt = new Map<string, number>();
  const entering = [...model.links].sort(
    (a, b) =>
      (box.get(b.source)?.node.column ?? 0) - (box.get(a.source)?.node.column ?? 0),
  );
  const enterY = new Map<string, number>();
  for (const link of entering) {
    const target = box.get(link.target);
    if (!target) continue;
    const offset = inAt.get(link.target) ?? 0;
    enterY.set(`${link.source}|${link.target}`, target.y + offset);
    inAt.set(link.target, offset + link.value * k);
  }
  for (const link of model.links) {
    const source = box.get(link.source);
    const target = box.get(link.target);
    if (!source || !target) continue;
    const offset = outAt.get(link.source) ?? 0;
    outAt.set(link.source, offset + link.value * k);
    items.push({
      kind: "path",
      d: ribbon(
        source.x + nodeW,
        target.x,
        source.y + offset,
        enterY.get(`${link.source}|${link.target}`) ?? target.y,
        Math.max(link.value * k, 1),
      ),
      tone: nodeTone(target.node),
      opacity: 0.3,
    });
    table.rows.push([source.node.label, target.node.label, String(link.value)]);
  }

  const labelSize = compact ? 11 : 12;
  for (const { x, y, h, node } of box.values()) {
    items.push({ kind: "rect", x, y: round(y), w: nodeW, h: round(h), tone: nodeTone(node) });
    const name = compact ? node.short : node.label;
    const percent = Math.round((node.value / model.total) * 100);
    const count = compact ? String(node.value) : `${node.value} (${percent}%)`;
    if (node.kind === "stage") {
      // Above the node, so the ribbons don't run under the words.
      const room = spacing - 6;
      const stageSize = compact ? 10 : labelSize;
      items.push(
        {
          kind: "text",
          x,
          y: round(y - 22),
          text: fitText(name, room, stageSize),
          size: stageSize,
          weight: 600,
          anchor: "start",
          tone: "ink",
        },
        {
          kind: "text",
          x,
          y: round(y - 7),
          text: fitText(count, room, labelSize),
          size: labelSize,
          anchor: "start",
          tone: "muted",
        },
      );
    } else {
      items.push({
        kind: "text",
        x: x + nodeW + 8,
        y: round(y + h / 2 + labelSize * 0.35),
        text: fitText(`${name} ${count}`, gutter - 10, labelSize),
        size: labelSize,
        anchor: "start",
        tone: "ink",
      });
    }
  }

  return {
    width,
    height,
    title: `Application flow${scopeSuffix(scope)}`,
    desc: `How ${model.total} ${
      model.total === 1 ? "application" : "applications"
    }${scope === undefined ? "" : ` for ${scope}`} moved through each stage, and where they stand now.`,
    items,
    table,
  };
}
