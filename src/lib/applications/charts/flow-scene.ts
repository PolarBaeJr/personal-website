// The flow (Sankey) chart: one column per stage reached. Each stage splits,
// in the next column, into the next stage and what happened to the rest. Pure, relative .ts imports only.
import type { FlowLink, FlowModel, FlowNode } from "../stats.ts";
import { emptyMessage, fitText, round, scopeSuffix } from "./scene.ts";
import type { Scene, SceneItem, SceneSize, Tone } from "./scene.ts";

// Between two outcomes, with room for a two-line label beside each.
const GAP = 30;
// Above a stage, with room for its name and count.
const STAGE_GAP = 46;
const ABOVE = ["waiting", "accepted"];
const BELOW = ["withdrawn", "ghosted", "rejected"];
const MAX_PER_APPLICATION = 56;
const TOP = 52;
const BOTTOM = 20;

function nodeTone(node: FlowNode): Tone {
  if (node.id === "offer" || node.id === "accepted") return "accent2";
  if (node.id === "waiting") return "warn";
  if (node.id === "rejected") return "bad";
  return node.kind === "stage" ? "accent" : "muted";
}

function ribbonOpacity(node: FlowNode): number {
  return node.kind === "stage" || node.id === "accepted" ? 0.4 : 0.3;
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
  // There are always at least two columns here: every application is in
  // Applied and in one outcome.
  const spacing = (lastX - left) / (columnCount - 1);
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  const column = (id: string) => byId.get(id)?.column ?? 0;
  const isStage = (id: string) => byId.get(id)?.kind === "stage";
  // What leaves a stage, top to bottom: the outcomes above, the later
  // stages, then the outcomes below.
  const slot = (id: string) => {
    const up = ABOVE.indexOf(id);
    if (up >= 0) return up;
    const down = BELOW.indexOf(id);
    return down >= 0 ? 100 + down : 10 + column(id);
  };
  const leaving = (id: string) =>
    model.links.filter((link) => link.source === id).sort((x, y) => slot(x.target) - slot(y.target));
  // A stage reached from two earlier stages is laid out under the nearer.
  const parent = new Map<string, string>();
  for (const link of model.links) {
    if (!isStage(link.target)) continue;
    const current = parent.get(link.target);
    if (current === undefined || column(link.source) > column(current)) {
      parent.set(link.target, link.source);
    }
  }
  // Each stage splits straight away, in the next column, into what happened
  // to its applications: the next stage and one outcome node per outcome.
  // So the drawing is a tree, read one column at a time.
  const children = (id: string) =>
    leaving(id).filter((link) => !isStage(link.target) || parent.get(link.target) === id);
  const gapBefore = (link: FlowLink) => (isStage(link.target) ? STAGE_GAP : GAP);
  const gaps = (links: FlowLink[]) =>
    links.slice(1).reduce((total, link) => total + gapBefore(link), 0);
  // The height a stage needs for itself and everything after it, at k
  // pixels per application.
  const treeH = (id: string, k: number): number => {
    const own = Math.max((byId.get(id)?.value ?? 0) * k, 2);
    const links = children(id);
    const group = links.reduce(
      (total, link) =>
        total + (isStage(link.target) ? treeH(link.target, k) : Math.max(link.value * k, 2)),
      gaps(links),
    );
    return Math.max(own, group);
  };
  const root = model.nodes[0];
  // As many pixels per application as fit, capped so a handful of
  // applications don't fill the whole height. Past a few hundred this falls
  // under 1, and the minimum sizes then make a node's height disagree with
  // where its ribbons sit. Nothing handles that yet.
  const k = Math.max(
    0.01,
    Math.min(MAX_PER_APPLICATION, (innerH - treeH(root.id, 0)) / model.total),
  );

  type Box = { x: number; y: number; h: number; node: FlowNode };
  const box = new Map<string, Box>();
  const place = (id: string, top: number) => {
    const node = byId.get(id);
    if (!node) return;
    const h = Math.max(node.value * k, 2);
    const total = treeH(id, k);
    box.set(id, { x: round(left + spacing * node.column), y: top + (total - h) / 2, h, node });
    const links = children(id);
    const group = links.reduce(
      (sum, link) =>
        sum + (isStage(link.target) ? treeH(link.target, k) : Math.max(link.value * k, 2)),
      gaps(links),
    );
    let y = top + (total - group) / 2;
    links.forEach((link, i) => {
      if (i > 0) y += gapBefore(link);
      if (isStage(link.target)) {
        place(link.target, y);
        y += treeH(link.target, k);
        return;
      }
      const end = byId.get(link.target);
      if (!end) return;
      const endH = Math.max(link.value * k, 2);
      box.set(`${link.source}|${link.target}`, {
        x: round(left + spacing * (node.column + 1)),
        y,
        h: endH,
        node: { ...end, value: link.value },
      });
      y += endH;
    });
  };
  place(root.id, TOP + (innerH - treeH(root.id, k)) / 2);

  // Where the next ribbon enters each stage: the nearest stage on top.
  const entered = new Map<string, number>();
  const enterY = new Map<string, number>();
  for (const link of [...model.links].sort((x, y) => column(y.source) - column(x.source))) {
    const target = box.get(link.target);
    if (!target) continue;
    const offset = entered.get(link.target) ?? 0;
    enterY.set(`${link.source}|${link.target}`, target.y + offset);
    entered.set(link.target, offset + link.value * k);
  }
  for (const stage of model.nodes) {
    const source = box.get(stage.id);
    if (!source || stage.kind !== "stage") continue;
    let offset = 0;
    for (const link of leaving(stage.id)) {
      const key = `${link.source}|${link.target}`;
      const target = box.get(isStage(link.target) ? link.target : key);
      if (target) {
        items.push({
          kind: "path",
          d: ribbon(
            source.x + nodeW,
            target.x,
            source.y + offset,
            enterY.get(key) ?? target.y,
            Math.max(link.value * k, 1),
          ),
          tone: nodeTone(target.node),
          opacity: ribbonOpacity(target.node),
        });
      }
      offset += link.value * k;
    }
  }
  for (const link of model.links) {
    table.rows.push([
      byId.get(link.source)?.label ?? link.source,
      byId.get(link.target)?.label ?? link.target,
      String(link.value),
    ]);
  }

  const labelSize = compact ? 11 : 12;
  for (const { x, y, h, node } of box.values()) {
    items.push({
      kind: "rect",
      x,
      y: round(y),
      w: nodeW,
      h: round(h),
      rx: 2,
      tone: nodeTone(node),
    });
    const name = compact ? node.short : node.label;
    const percent = Math.round((node.value / model.total) * 100);
    const count = compact ? String(node.value) : `${node.value} (${percent}%)`;
    // Stage names go above the node; outcome names go beside it.
    const stage = node.kind === "stage";
    const room = stage ? spacing - 6 : gutter - 10;
    // The stage columns are close together on a narrow chart.
    const nameSize = stage && compact ? 10 : labelSize;
    const tx = stage ? x : x + nodeW + 8;
    const ty = stage ? round(y - 22) : round(y + h / 2 - 2);
    items.push(
      {
        kind: "text",
        x: tx,
        y: ty,
        text: fitText(name, room, nameSize),
        size: nameSize,
        weight: 600,
        anchor: "start",
        tone: "ink",
      },
      {
        kind: "text",
        x: tx,
        y: ty + 15,
        text: fitText(count, room, labelSize),
        size: labelSize,
        anchor: "start",
        tone: "muted",
      },
    );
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
