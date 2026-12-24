import { createResvg } from './vendor/resvg-wasm.mjs';

let compiledModule;
export const svgPreviewSide = 2048;

export async function rasterSvg(svg, source, { maxSide = svgPreviewSide, module } = {}) {
  // Only the compiled module is shared, and only once it is loaded: a load still running belongs to the request that began
  // it and is lost with it (analyticsSchema in analytics.mjs says how). Each render owns its instance and linear memory.
  compiledModule ||= module || (await import('@resvg/resvg-wasm/index_bg.wasm')).default;
  const Resvg = await createResvg(compiledModule);
  const font = { loadSystemFonts: false }, options = { font };
  let renderer = new Resvg(svg, JSON.stringify(options)), image;
  try {
    const longest = Math.max(renderer.width, renderer.height);
    const scale = source ? Math.min(source.width / renderer.width, source.height / renderer.height) : 1;
    const side = Math.max(1, Math.min(maxSide, Math.round(longest * scale)));
    if (longest !== side) {
      const mode = renderer.width >= renderer.height ? 'width' : 'height';
      renderer.free();
      renderer = null;
      renderer = new Resvg(svg, JSON.stringify({ ...options, fitTo: { mode, value: side } }));
    }
    image = renderer.render();
    return { bytes: image.asPng(), pixels: { width: image.width, height: image.height } };
  } finally { image?.free(); renderer?.free(); }
}
