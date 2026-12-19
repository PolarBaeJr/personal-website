// The site's colours as plain hex, for the PNG: CSS variables can't resolve
// in an SVG drawn outside the page. These must match the tokens at the top
// of src/app/globals.css (--ink, --slate, --line, --surface, --cobalt,
// --teal, --amber and --danger-ink, light and dark). Change both together.
import type { Tone } from "./scene.ts";

export type Palette = Record<Tone, string>;

export const PALETTES: Record<"light" | "dark", Palette> = {
  light: {
    ink: "#161b26",
    muted: "#5b6475",
    line: "#e3e6ec",
    surface: "#ffffff",
    accent: "#2d4bd2",
    accent2: "#0f8f7e",
    warn: "#b87d00",
    bad: "#c4314b",
  },
  dark: {
    ink: "#e9ecf3",
    muted: "#98a1b3",
    line: "#262d42",
    surface: "#151a2b",
    accent: "#7d93ff",
    accent2: "#3cc7b1",
    warn: "#e9b44c",
    bad: "#ff8a9b",
  },
};
