// Builds a chart's numbers and its drawing from the stored applications.
// Pure, with relative .ts imports only.
import { buildFlow, buildStatus, buildWeekly } from "../stats.ts";
import type { StatApplication, StatTransition } from "../stats.ts";
import { flowScene } from "./flow-scene.ts";
import type { Scene, SceneSize } from "./scene.ts";
import { statusScene } from "./status-scene.ts";
import { weeklyScene } from "./weekly-scene.ts";

export const CHART_NAMES = ["flow", "weekly", "status"] as const;
export type ChartName = (typeof CHART_NAMES)[number];

export function isChartName(value: string): value is ChartName {
  return (CHART_NAMES as readonly string[]).includes(value);
}

export type ChartInputs = {
  applications: StatApplication[];
  transitions: StatTransition[];
  today: string;
};

// The model (the raw numbers) and a function that lays it out at a size.
export function buildChart(
  chart: ChartName,
  { applications, transitions, today }: ChartInputs,
): { data: unknown; scene: (size: SceneSize) => Scene } {
  if (chart === "weekly") {
    const model = buildWeekly(applications, today);
    return { data: model, scene: (size) => weeklyScene(model, size) };
  }
  if (chart === "status") {
    const model = buildStatus(applications, transitions);
    return { data: model, scene: (size) => statusScene(model, size) };
  }
  const model = buildFlow(applications, transitions);
  return { data: model, scene: (size) => flowScene(model, size) };
}
