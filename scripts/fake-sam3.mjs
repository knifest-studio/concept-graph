// A stand-in for SAM 3 (fal-ai/sam-3/image) for the local fal fake and tests: it ignores the text and finds every
// separate thing on a plain background, the way the real model answers "characters" on a sheet of them. Each thing is a
// connected patch of pixels far from the background colour (the commonest one on the edge), at least 0.5% of the image.
// Answers as fal documents (https://fal.ai/models/fal-ai/sam-3/image/llms.txt, read 2026-11-27): masks (white on black
// PNGs the size of the image sent), boxes as [cx, cy, w, h] shares, scores, metadata.
import { crc32, deflateSync } from 'node:zlib';
import { pngPixels } from '../cloud/png-frame.mjs';

function chunk(type, data) {
  const head = Buffer.alloc(8), tail = Buffer.alloc(4);
  head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, tail]);
}
export function greyPng(width, height, value) {
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows[y * (width + 1) + 1 + x] = value(x, y);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// `bytes` is the PNG sent. Returns { masks: [{ png, width, height }], boxes, scores } with at most `max` things.
export async function findThings(bytes, max = 16, pointPrompts) {
  const image = await pngPixels(new Uint8Array(bytes));
  if (!image) return null;
  const { width, height, data } = image, at = (x, y) => (y * width + x) * 4, counts = new Map();
  for (let x = 0; x < width; x++) for (const y of [0, height - 1]) { const i = at(x, y), key = `${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`; counts.set(key, (counts.get(key) || 0) + 1); }
  for (let y = 0; y < height; y++) for (const x of [0, width - 1]) { const i = at(x, y), key = `${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`; counts.set(key, (counts.get(key) || 0) + 1); }
  const [r, g, b] = [...counts].sort((a, b) => b[1] - a[1])[0][0].split(',').map(value => Number(value) * 16 + 8);
  const thing = (x, y) => { const i = at(x, y); return data[i + 3] > 128 && Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) > 90; };
  const label = new Int32Array(width * height).fill(-1), patches = [];
  for (let start = 0; start < width * height; start++) {
    if (label[start] !== -1 || !thing(start % width, Math.floor(start / width))) continue;
    const stack = [start], patch = { id: patches.length, area: 0, left: width, top: height, right: 0, bottom: 0 };
    label[start] = patch.id;
    while (stack.length) {
      const index = stack.pop(), x = index % width, y = Math.floor(index / width);
      patch.area++; patch.left = Math.min(patch.left, x); patch.top = Math.min(patch.top, y); patch.right = Math.max(patch.right, x); patch.bottom = Math.max(patch.bottom, y);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (label[next] === -1 && thing(nx, ny)) { label[next] = patch.id; stack.push(next); }
      }
    }
    patches.push(patch);
  }
  if (pointPrompts?.length) {
    const { x, y } = pointPrompts[0];
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) return null;
    const picked = patches[label[y * width + x]], radius = Math.max(1, .15 * Math.min(width, height));
    const box = picked || { left: Math.max(0, x - Math.floor(radius)), top: Math.max(0, y - Math.floor(radius)), right: Math.min(width - 1, x + Math.floor(radius)), bottom: Math.min(height - 1, y + Math.floor(radius)) };
    return {
      masks: [{ png: greyPng(width, height, (ix, iy) => (picked ? label[iy * width + ix] === picked.id : (ix - x) ** 2 + (iy - y) ** 2 <= radius ** 2) ? 255 : 0), width, height }],
      boxes: [[(box.left + box.right + 1) / 2 / width, (box.top + box.bottom + 1) / 2 / height, (box.right - box.left + 1) / width, (box.bottom - box.top + 1) / height]],
      scores: [1],
    };
  }
  const kept = patches.filter(patch => patch.area >= width * height * .005).sort((a, b) => b.area - a.area).slice(0, max);
  return {
    masks: kept.map(patch => ({ png: greyPng(width, height, (x, y) => label[y * width + x] === patch.id ? 255 : 0), width, height })),
    boxes: kept.map(patch => [(patch.left + patch.right + 1) / 2 / width, (patch.top + patch.bottom + 1) / 2 / height, (patch.right - patch.left + 1) / width, (patch.bottom - patch.top + 1) / height]),
    scores: kept.map(patch => Math.round((.6 + .4 * Math.min(1, patch.area / (width * height * .05))) * 100) / 100),
  };
}
