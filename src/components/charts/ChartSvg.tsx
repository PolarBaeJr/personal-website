import { useId } from "react";
import type { Scene, SceneItem, Tone } from "@/lib/applications/charts/scene";

// The colour tokens from globals.css, so a chart follows the theme. The
// PNG copy of these is in src/lib/applications/charts/palette.ts.
const TONE_VARS: Record<Tone, string> = {
  ink: "var(--ink)",
  muted: "var(--slate)",
  line: "var(--line)",
  surface: "var(--surface)",
  accent: "var(--cobalt)",
  accent2: "var(--teal)",
  warn: "var(--amber)",
  bad: "var(--danger-ink)",
};

function Item({ item }: { item: SceneItem }) {
  const colour = TONE_VARS[item.tone];
  switch (item.kind) {
    case "rect":
      return (
        <rect
          x={item.x}
          y={item.y}
          width={item.w}
          height={item.h}
          rx={item.rx}
          fill={colour}
          fillOpacity={item.opacity}
        />
      );
    case "path":
      return <path d={item.d} fill={colour} fillOpacity={item.opacity} />;
    case "line":
      return (
        <line x1={item.x1} y1={item.y1} x2={item.x2} y2={item.y2} stroke={colour} strokeWidth={1} />
      );
    case "text":
      return (
        <text
          x={item.x}
          y={item.y}
          fontSize={item.size}
          fontWeight={item.weight ?? 400}
          textAnchor={item.anchor}
          fill={colour}
        >
          {item.text}
        </text>
      );
  }
}

// A chart scene as an inline SVG. Works in server and client components.
export function ChartSvg({ scene, className }: { scene: Scene; className?: string }) {
  const id = useId();
  return (
    <svg
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      role="img"
      aria-labelledby={`${id}-title ${id}-desc`}
      className={className ? `chart-svg ${className}` : "chart-svg"}
    >
      <title id={`${id}-title`}>{scene.title}</title>
      <desc id={`${id}-desc`}>{scene.desc}</desc>
      {scene.items.map((item, i) => (
        <Item key={i} item={item} />
      ))}
    </svg>
  );
}
