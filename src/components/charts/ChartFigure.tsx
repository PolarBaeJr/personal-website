import { ChartSvg } from "@/components/charts/ChartSvg";
import type { Scene } from "@/lib/applications/charts/scene";

// One chart: a wide drawing and a narrow one (CSS shows whichever fits the
// screen, and hides the other from screen readers too), then the same
// numbers as a table.
export function ChartFigure({ wide, narrow }: { wide: Scene; narrow: Scene }) {
  const { caption, head, rows } = wide.table;
  return (
    <figure className="chart-figure">
      <ChartSvg scene={wide} className="chart-wide" />
      <ChartSvg scene={narrow} className="chart-narrow" />
      <details className="chart-data">
        <summary>Show the numbers</summary>
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>
              {head.map((cell) => (
                <th key={cell} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={head.length}>Nothing yet.</td>
              </tr>
            ) : (
              rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
