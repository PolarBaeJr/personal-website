import { buildChart, isChartName } from "@/lib/applications/charts/build";
import { PALETTES } from "@/lib/applications/charts/palette";
import { renderChartPng } from "@/lib/applications/charts/png";
import { WIDE } from "@/lib/applications/charts/scene";
import { sceneToSvg } from "@/lib/applications/charts/svg-string";
import { loadChartInputs } from "@/lib/applications/data";
import { authorize, json, logError } from "@/lib/resume-api";

// One chart of the application tracker: ?chart=flow|weekly|status,
// ?theme=light|dark, and ?format=png (the picture) or json (its numbers).
export async function GET(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  const query = new URL(req.url).searchParams;
  const chart = query.get("chart") ?? "flow";
  const theme = query.get("theme") ?? "light";
  const format = query.get("format") ?? "png";
  if (!isChartName(chart)) return json({ error: "unknown_chart" }, 400);
  if (theme !== "light" && theme !== "dark") return json({ error: "unknown_theme" }, 400);
  if (format !== "png" && format !== "json") return json({ error: "unknown_format" }, 400);
  try {
    const { data, scene } = buildChart(chart, loadChartInputs());
    const wide = scene(WIDE);
    if (format === "json") {
      return json({ chart, title: wide.title, table: wide.table, data });
    }
    const png = await renderChartPng(sceneToSvg(wide, PALETTES[theme]));
    return new Response(new Uint8Array(png), {
      headers: {
        "content-type": "image/png",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    logError("GET /api/applications/chart", e);
    return json({ error: "internal" }, 500);
  }
}
