// A scene as a standalone SVG string with the colours filled in, for
// turning into a PNG. Pure, with relative .ts imports only.
import type { Palette } from "./palette.ts";
import type { Scene, SceneItem } from "./scene.ts";

function escape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function opacity(value: number | undefined): string {
  return value === undefined ? "" : ` fill-opacity="${value}"`;
}

function itemToSvg(item: SceneItem, palette: Palette): string {
  const colour = palette[item.tone];
  switch (item.kind) {
    case "rect":
      return `<rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}"${
        item.rx === undefined ? "" : ` rx="${item.rx}"`
      } fill="${colour}"${opacity(item.opacity)}/>`;
    case "path":
      return `<path d="${item.d}" fill="${colour}"${opacity(item.opacity)}/>`;
    case "line":
      return `<line x1="${item.x1}" y1="${item.y1}" x2="${item.x2}" y2="${item.y2}" stroke="${colour}" stroke-width="1"/>`;
    case "text":
      return `<text x="${item.x}" y="${item.y}" font-size="${item.size}" font-weight="${
        item.weight ?? 400
      }" text-anchor="${item.anchor}" fill="${colour}">${escape(item.text)}</text>`;
  }
}

export function sceneToSvg(scene: Scene, palette: Palette, scale = 1): string {
  const { width, height } = scene;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}" font-family="DejaVu Sans, Verdana, Arial, sans-serif">`,
    `<title>${escape(scene.title)}</title>`,
    `<desc>${escape(scene.desc)}</desc>`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${palette.surface}"/>`,
    ...scene.items.map((item) => itemToSvg(item, palette)),
    "</svg>",
  ].join("\n");
}
