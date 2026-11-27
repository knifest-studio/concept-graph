// Cutting a sheet into panels in the browser, for Split into panels (src/StoryboardSplitDialog.jsx) and the Split grid
// node (src/split-node.mjs): gutters are found on a smaller copy, then each panel is drawn from the full image and stored.
import { canvasBlob, imageCanvas } from './image-edit-canvas.mjs';
import { loadResizeImage } from './image-resize.mjs';
import { scaleRects, splitRects, validSplit } from './storyboard-split.mjs';

// Gutters are found on a copy at most this long, fast enough to follow every change of the grid. The Worker uses the
// same length (cloud/split-image.mjs), so an agent gets the panels a person would.
const analysisSide = 1600;

// The last grid chosen in the dialog or on a Split grid node, per browser; a new node starts with it.
const rememberedKey = 'concept-graph-split-panels';
export function rememberedSplit(storage = globalThis.localStorage) {
  try { const saved = JSON.parse(storage.getItem(rememberedKey)); if (validSplit(saved?.rows, saved?.columns)) return { rows: saved.rows, columns: saved.columns, trim: saved.trim !== false }; } catch {}
  return { rows: 3, columns: 3, trim: true };
}
export const rememberSplit = ({ rows, columns, trim }, storage = globalThis.localStorage) => { try { storage.setItem(rememberedKey, JSON.stringify({ rows, columns, trim })); } catch {} };

export function analysedPixels(image) {
  const scale = Math.min(1, analysisSide / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale)), height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = imageCanvas(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width, height);
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

export const panelRects = (image, pixels, { rows, columns, trim }) => scaleRects(splitRects(pixels, rows, columns, trim), pixels, { width: image.naturalWidth, height: image.naturalHeight });

// Panels are drawn and uploaded a few at a time, in the sheet's format; nothing changes on the board until every one is stored.
export async function savePanels(image, rects, asset, upload, progress) {
  const type = asset.endsWith('.jpg') ? 'image/jpeg' : asset.endsWith('.webp') ? 'image/webp' : 'image/png', saved = Array(rects.length);
  let next = 0, done = 0;
  const work = async () => {
    while (next < rects.length) {
      const index = next++, rect = rects[index], canvas = imageCanvas(rect.width, rect.height);
      canvas.getContext('2d').drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
      saved[index] = { asset: await upload(await canvasBlob(canvas, type)), pixels: { width: rect.width, height: rect.height } };
      progress(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, rects.length) }, work));
  return saved;
}

// A request that never reached the site (offline, or the site down) fails with the browser's own English text, such as
// "Failed to fetch" (Chrome) or "Load failed" (Safari); people see what happened instead.
export const splitError = error => error instanceof TypeError && /fetch|load failed|network/i.test(error.message) ? 'Could not reach the site. Check the connection and try again.' : error.message;

// One stored image, loaded, cut by `grid` and its panels uploaded; `progress` hears how many of them are stored.
export async function cutStoredImage(asset, assetUrl, grid, upload, progress = () => {}) {
  const { image } = await loadResizeImage(asset, assetUrl);
  return savePanels(image, panelRects(image, analysedPixels(image), grid), asset, upload, progress);
}

// Where a Split grid node will cut each image, for its preview: the same analysis as the cut itself, as shares of the
// image's width and height. Results are kept per image and grid, so toggling back is instant; the analysed pixels of the
// last few images are kept too (about 6 MB each), and images are analysed one at a time.
const cutShares = new Map(), analysed = new Map(), keptImages = 3, keptCuts = 300;
let queue = Promise.resolve();
const remembered = (map, key, value, most) => { map.delete(key); map.set(key, value); if (map.size > most) map.delete(map.keys().next().value); return value; };
const cutKey = (asset, { rows, columns, trim }) => `${asset} ${rows}x${columns}${trim ? ' trim' : ''}`;
export const knownCut = (asset, grid) => cutShares.get(cutKey(asset, grid));
export function previewCut(asset, assetUrl, grid) {
  const key = cutKey(asset, grid);
  if (cutShares.has(key)) return Promise.resolve(cutShares.get(key));
  let pixels = analysed.get(asset);
  if (!pixels) {
    pixels = remembered(analysed, asset, queue.then(() => loadResizeImage(asset, assetUrl)).then(({ image }) => analysedPixels(image)), keptImages);
    // A failed image is tried again next time and does not hold up the others.
    queue = pixels.catch(() => { analysed.delete(asset); });
  }
  return pixels.then(image => remembered(cutShares, key, splitRects(image, grid.rows, grid.columns, grid.trim)
    .map(rect => ({ x: rect.x / image.width, y: rect.y / image.height, width: rect.width / image.width, height: rect.height / image.height })), keptCuts));
}
