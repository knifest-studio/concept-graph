// Split into panels cuts a storyboard sheet into a rows × columns grid of separate images, in reading order. With
// trimming on, each cut snaps to the plain gutter band near it and the sheet's outer margin is dropped. Pure, so tests
// can feed it synthetic pixels; the dialog draws and uploads the panels.
import { imageAspect } from './image-edits.mjs';

export const splitPresets = [[2, 2], [3, 3], [2, 3], [3, 2], [4, 4]];
export const maxSplitSide = 8;
export const validSplit = (rows, columns) => [rows, columns].every(value => Number.isInteger(value) && value >= 1 && value <= maxSplitSide) && rows * columns > 1;

// A gutter is one plain colour (or transparency); JPEG noise and soft edges stay within the tolerance.
const tolerance = 24, gutterShare = .97;
const pixelAt = (image, x, y) => { const at = (y * image.width + x) * 4, d = image.data; return [d[at], d[at + 1], d[at + 2], d[at + 3]]; };
const matches = (pixel, color) => color.transparent ? pixel[3] < 16
  : pixel[3] >= 200 && Math.abs(pixel[0] - color.r) <= tolerance && Math.abs(pixel[1] - color.g) <= tolerance && Math.abs(pixel[2] - color.b) <= tolerance;
const steps = (size, most = 600) => { const step = Math.max(1, Math.floor(size / most)), list = []; for (let at = 0; at < size; at += step) list.push(at); return list; };
const evenCuts = (size, count) => Array.from({ length: count + 1 }, (_, index) => Math.round(index * size / count));

// The gutter colour is the commonest one on the sheet's edge and on the lines an even grid would cut along. Without a
// clear winner (a sheet whose panels run to the edges with no gutters) nothing is trimmed.
export function gutterColor(image, rows, columns) {
  const buckets = new Map(); let total = 0;
  const add = (x, y) => {
    const pixel = pixelAt(image, x, y), key = pixel[3] < 16 ? 'clear' : `${pixel[0] >> 4},${pixel[1] >> 4},${pixel[2] >> 4}`;
    const bucket = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0 }; bucket.count++; bucket.r += pixel[0]; bucket.g += pixel[1]; bucket.b += pixel[2];
    buckets.set(key, bucket); total++;
  };
  const xs = steps(image.width), ys = steps(image.height), right = image.width - 1, bottom = image.height - 1;
  for (const y of [0, bottom, ...evenCuts(image.height, rows).slice(1, -1)]) for (const x of xs) add(x, y);
  for (const x of [0, right, ...evenCuts(image.width, columns).slice(1, -1)]) for (const y of ys) add(x, y);
  const [key, best] = [...buckets].sort((a, b) => b[1].count - a[1].count)[0] || [];
  if (!best || best.count < total * .3) return null;
  return key === 'clear' ? { transparent: true } : { r: Math.round(best.r / best.count), g: Math.round(best.g / best.count), b: Math.round(best.b / best.count) };
}

// One flag per pixel row (or column): whether that whole line is gutter.
export function gutterLines(image, color, axis) {
  const across = axis === 'rows' ? image.width : image.height, along = axis === 'rows' ? image.height : image.width, samples = steps(across);
  return Array.from({ length: along }, (_, line) => {
    let hits = 0;
    for (const at of samples) if (matches(axis === 'rows' ? pixelAt(image, at, line) : pixelAt(image, line, at), color)) hits++;
    return hits >= samples.length * gutterShare;
  });
}

// Start and end of each panel along one side. A cut near an expected boundary takes every gutter line within a fifth of
// a panel of it, so a caption inside a gutter goes too; the outer margin goes whole, with a title or footer just inside it. If trimming would
// leave any panel under 40% of an even one, the even cuts are used instead.
export function panelSpans(size, count, gutters) {
  const even = evenCuts(size, count), plain = even.slice(0, -1).map((start, index) => [start, even[index + 1]]);
  if (!gutters) return plain;
  const within = (from, to) => { const found = []; for (let at = Math.max(0, from); at <= Math.min(size - 1, to); at++) if (gutters[at]) found.push(at); return found; };
  // A band found near the expected line grows to the full width of the gutter it is part of.
  const back = at => { while (at > 0 && gutters[at - 1]) at--; return at; }, forward = at => { while (at < size && gutters[at]) at++; return at; };
  const edge = Math.max(2, Math.round(size / count * .2));
  let head = forward(0); const title = within(head, head + edge - 1); if (title.length) head = forward(title.at(-1));
  let tail = back(size); const footer = within(tail - edge, tail - 1); if (footer.length) tail = back(footer[0]);
  if (tail <= head) return plain;
  // Inner cuts are expected evenly across the sheet less its margin, so a wide margin does not push them off the gutters.
  const cell = (tail - head) / count, reach = Math.max(2, Math.round(cell * .2)), cuts = [[null, head]];
  for (let index = 1; index < count; index++) {
    const expected = Math.round(head + index * cell), band = within(expected - reach, expected + reach);
    cuts.push(band.length ? [back(band[0]), forward(band.at(-1))] : [expected, expected]);
  }
  cuts.push([tail, null]);
  const spans = cuts.slice(0, -1).map((cut, index) => [cut[1], cuts[index + 1][0]]);
  return spans.every(([start, end]) => end - start >= Math.max(1, size / count * .4)) ? spans : plain;
}

export function splitRects(image, rows, columns, trim = true) {
  if (!validSplit(rows, columns)) throw new Error('Choose 1 to 8 rows and columns, at least two panels.');
  const color = trim && image.data ? gutterColor(image, rows, columns) : null;
  const ys = panelSpans(image.height, rows, color && gutterLines(image, color, 'rows')), xs = panelSpans(image.width, columns, color && gutterLines(image, color, 'columns'));
  return ys.flatMap(([top, bottom]) => xs.map(([left, right]) => ({ x: left, y: top, width: right - left, height: bottom - top })));
}

// Panels found on a smaller copy, mapped onto the full-size image without gaps or overlaps between neighbours.
export function scaleRects(rects, from, to) {
  const sx = to.width / from.width, sy = to.height / from.height;
  return rects.map(rect => {
    const x = Math.round(rect.x * sx), y = Math.round(rect.y * sy);
    return { x, y, width: Math.max(1, Math.min(to.width, Math.round((rect.x + rect.width) * sx)) - x), height: Math.max(1, Math.min(to.height, Math.round((rect.y + rect.height) * sy)) - y) };
  });
}

// Image cards laid out as the sheet was: one row of cards per row of panels, each row as tall as its tallest card, the
// caption above each card kept clear. Positions are offsets from the block's top-left.
export function panelLayout(rects, columns, { width = 310, gap = 40, caption = 24 } = {}) {
  const heights = rects.map(rect => Math.round(width * imageAspect(rect))), rows = Math.ceil(rects.length / columns), tops = [];
  let top = 0;
  for (let row = 0; row < rows; row++) { tops.push(top); top += caption + Math.max(...heights.slice(row * columns, (row + 1) * columns)) + gap; }
  return {
    positions: rects.map((rect, index) => ({ x: (index % columns) * (width + gap), y: caption + tops[Math.floor(index / columns)] })),
    size: { width: columns * width + (columns - 1) * gap, height: top - gap },
  };
}
