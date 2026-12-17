import "server-only";

const MAX_BYTES = 600 * 1024;

// An SVG string from sceneToSvg as a PNG at twice its size (so 960 wide
// comes out 1920). The text needs a font installed on the server.
export async function renderChartPng(svg: string): Promise<Buffer> {
  // Loaded here, so `next build` never loads the native module.
  const sharp = (await import("sharp")).default;
  const png = await sharp(Buffer.from(svg), { density: 144 })
    .png({ compressionLevel: 9 })
    .toBuffer();
  if (png.byteLength <= MAX_BYTES) return png;
  // Flat fills survive a palette; this is only a guard on the size.
  return sharp(Buffer.from(svg), { density: 144 })
    .png({ compressionLevel: 9, palette: true })
    .toBuffer();
}
