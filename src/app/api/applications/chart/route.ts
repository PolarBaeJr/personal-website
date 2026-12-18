import { buildChart, isChartName } from "@/lib/applications/charts/build";
import { PALETTES } from "@/lib/applications/charts/palette";
import { renderChartPng } from "@/lib/applications/charts/png";
import { WIDE } from "@/lib/applications/charts/scene";
import { sceneToSvg } from "@/lib/applications/charts/svg-string";
import { loadChartInputs, parseTermParam } from "@/lib/applications/data";
import { authorize, json, logError } from "@/lib/resume-api";

// One chart of the application tracker: ?chart=flow|weekly|status,
// ?theme=light|dark, ?format=png (the picture) or json (its numbers), and
// ?term= to cover one term only (empty: the applications with no term).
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
    const term = parseTermParam(query.get("term"));
    const { data, scene } = buildChart(
      chart,
      loadChartInputs(term),
      term === undefined ? undefined : (term ?? "no term"),
    );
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
