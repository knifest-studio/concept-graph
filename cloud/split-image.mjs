// split_image for agents: the cut Split into panels makes on the board (src/storyboard-split.mjs), done in the Worker on
// PNG rows, so a large sheet never sits in memory as pixels. A JPEG, WebP or GIF goes through the IMAGES binding as a
// PNG once; its panels go back to the source's format (a GIF's first frame gives PNG panels), as the board's dialog saves them.
import { scaleRects, splitRects, validSplit } from '../src/storyboard-split.mjs';
import { imageFormat } from './assets.mjs';
import { pngPixels, readPng, reframePngs } from './png-frame.mjs';

// The dialog finds gutters on a copy this long too, so an agent gets the panels a person would see outlined.
const analysisSide = 1600, bindingBytes = 20 * 1024 * 1024;
const expected = message => Object.assign(new Error(message), { expected: true });
const outputs = { jpg: 'image/jpeg', webp: 'image/webp' };

export async function encoded(env, bytes, format, still = false) {
  const result = await env.IMAGES.input(new Blob([bytes]).stream()).output({ format, ...(still ? { anim: false } : {}), ...(format === 'image/jpeg' ? { quality: 95 } : {}) });
  return new Uint8Array(await result.response().arrayBuffer());
}

// An image as a PNG this module can read row by row: a PNG as it is, anything else through the IMAGES binding once (a GIF's
// first frame). `format` is the original's, for saving cuts back in it.
export async function pngSheet(env, original, { verb = 'split', fallback = 'try a smaller image' } = {}) {
  let format;
  try { format = imageFormat(original); } catch { throw expected(`Only PNG, JPEG, WebP and GIF images can be ${verb === 'split' ? 'split' : 'used'}.`); }
  if (format === 'png' && readPng(original)) return { format, sheet: original };
  if (!env.IMAGES) throw expected(`Only PNG images can be ${verb === 'split' ? 'split' : 'used'} on this site.`);
  if (original.length > bindingBytes) throw expected(`This image is over 20 MB; ${fallback}.`);
  return { format, sheet: await encoded(env, original, 'image/png', format === 'gif') };
}

export const discardPanels = (env, panels = []) => panels.length ? env.FILES.delete(panels.map(panel => `assets/${panel.asset}`)).catch(cause => console.error('Could not remove unused panels:', cause)) : null;

// Stores each panel as a new asset and returns them in reading order with their pixel sizes. Nothing reaches the board here.
export async function splitStoredImage(env, asset, { rows, columns, trim = true }) {
  if (!validSplit(rows, columns)) throw expected('Choose 1 to 8 rows and columns, at least two panels.');
  const object = await env.FILES.get(`assets/${asset}`);
  if (!object) throw expected('This image’s file is missing.');
  const { format, sheet } = await pngSheet(env, new Uint8Array(await object.arrayBuffer()), { verb: 'split', fallback: 'split it on the board instead' });
  const analysed = await pngPixels(sheet, analysisSide);
  if (!analysed) throw expected('This image could not be read.');
  const rects = scaleRects(splitRects(analysed, rows, columns, trim), analysed, analysed.source);
  const crops = await reframePngs(sheet, rects.map(({ x, y, width, height }) => ({ left: x, top: y, width, height })));
  if (!crops) throw expected('This image could not be read.');
  const type = outputs[format] || 'image/png', extension = outputs[format] ? format : 'png', panels = [];
  try {
    for (const [index, crop] of crops.entries()) {
      const id = `${crypto.randomUUID()}.${extension}`;
      await env.FILES.put(`assets/${id}`, type === 'image/png' ? crop : await encoded(env, crop, type), { httpMetadata: { contentType: type } });
      panels.push({ asset: id, pixels: { width: rects[index].width, height: rects[index].height } });
    }
  } catch (cause) { await discardPanels(env, panels); throw cause; }
  return { source: asset, panels };
}
