// A chart as a flat list of shapes. The page turns a scene into JSX
// (components/charts/ChartSvg.tsx) and the PNG route turns the same scene
// into an SVG string (svg-string.ts), so both always draw the same thing.
// Pure, with relative .ts imports only.

// accent is cobalt and accent2 is teal; warn (amber) is for still waiting
// and bad (red) for rejected; the rest are the neutrals. Flat fills only.
export type Tone = "ink" | "muted" | "line" | "surface" | "accent" | "accent2" | "warn" | "bad";

export type SceneItem =
  | { kind: "rect"; x: number; y: number; w: number; h: number; rx?: number; tone: Tone; opacity?: number }
  | { kind: "path"; d: string; tone: Tone; opacity?: number }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; tone: Tone }
  | {
      kind: "text";
      x: number;
      y: number;
      text: string;
      size: number;
      weight?: 400 | 600;
      anchor: "start" | "middle" | "end";
      tone: Tone;
    };

export type Scene = {
  width: number;
  height: number;
  title: string;
  desc: string;
  items: SceneItem[];
  // The same numbers as a table, for people who can't use the drawing.
  table: { caption: string; head: string[]; rows: string[][] };
};

export type SceneSize = { width: number; height: number; compact: boolean };

export const WIDE: SceneSize = { width: 960, height: 480, compact: false };
export const NARROW: SceneSize = { width: 360, height: 480, compact: true };

// One decimal, so the server and the browser print the same numbers.
export function round(n: number): number {
  return Math.round(n * 10) / 10;
}

// Nothing can measure text on the server, so this assumes each character
// is about 0.58 of the font size wide and cuts the text to fit.
export function fitText(text: string, maxWidth: number, size: number): string {
  const max = Math.floor(maxWidth / (size * 0.58));
  if (text.length <= max) return text;
  if (max <= 1) return "…";
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

// " (2027-01 Spring)" after a chart's title when it covers one term only.
export function scopeSuffix(scope: string | undefined): string {
  return scope === undefined ? "" : ` (${scope})`;
}

// The message every chart shows over its placeholder shapes when there is
// nothing to draw yet. scoped: the chart covers one term only.
export function emptyMessage(size: SceneSize, scoped = false): SceneItem[] {
  const cx = size.width / 2;
  const cy = size.height / 2;
  const w = Math.min(size.width - 24, 300);
  return [
    { kind: "rect", x: round(cx - w / 2), y: cy - 44, w, h: 84, rx: 10, tone: "surface" },
    {
      kind: "text",
      x: cx,
      y: cy - 6,
      text: scoped ? "Nothing to show for this term" : "No applications yet",
      size: 18,
      weight: 600,
      anchor: "middle",
      tone: "ink",
    },
    {
      kind: "text",
      x: cx,
      y: cy + 18,
      text: scoped ? "Pick another term, or All." : "Add one, or ask Claude to log it.",
      size: 13,
      anchor: "middle",
      tone: "muted",
    },
  ];
}
