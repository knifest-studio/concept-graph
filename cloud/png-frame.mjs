// Reframes a PNG without holding its pixels in memory: rows are inflated, unfiltered, re-filtered and deflated one at a
// time, so even an 8K image fits the board room's 128 MB. Used to give Nano Banana an image padded to a ratio it can
// draw, then to cut its larger answer back to the original's shape, and to cut a storyboard into panels (split_image). Handles 8-bit, non-interlaced PNGs (grey, grey with
// alpha, RGB, RGBA, palette); anything else returns null and is used as it is.

const signature = [137, 80, 78, 71, 13, 10, 26, 10], channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (type, data) => {
  let c = 0xffffffff;
  for (const bytes of [type, data]) for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const ascii = text => new Uint8Array([...text].map(letter => letter.charCodeAt(0)));
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer), name = ascii(type);
  view.setUint32(0, data.length); out.set(name, 4); out.set(data, 8); view.setUint32(8 + data.length, crc(name, data));
  return out;
}

// The chunks of a PNG, or null when the bytes are not a PNG this module can reframe.
export function readPng(bytes) {
  if (bytes.length < 33 || signature.some((value, index) => bytes[index] !== value)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), before = [], data = [];
  let header, offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset), type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)), body = bytes.subarray(offset + 8, offset + 8 + length);
    if (offset + 12 + length > bytes.length) return null;
    if (type === 'IHDR') header = { width: view.getUint32(offset + 8), height: view.getUint32(offset + 12), depth: bytes[offset + 16], color: bytes[offset + 17], interlace: bytes[offset + 20] };
    else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;
    // Colour information (palette, transparency, gamma, profile) comes before the image data and is kept.
    else if (!data.length) before.push({ type, body });
    offset += 12 + length;
  }
  if (!header || !data.length || header.depth !== 8 || header.interlace !== 0 || !channels[header.color]) return null;
  return { ...header, bpp: channels[header.color], before, data };
}

const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
function unfilter(type, row, previous, bpp) {
  for (let i = 0; i < row.length; i++) {
    const left = i >= bpp ? row[i - bpp] : 0, up = previous[i], corner = i >= bpp ? previous[i - bpp] : 0;
    row[i] = (row[i] + (type === 1 ? left : type === 2 ? up : type === 3 ? (left + up) >> 1 : type === 4 ? paeth(left, up, corner) : 0)) & 255;
  }
}

async function collect(readable) {
  const parts = [], reader = readable.getReader();
  let size = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

// The source rows in order, each inflated and unfiltered only when asked for.
function rowReader(png) {
  const stride = png.width * png.bpp, inflated = new Blob(png.data).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let pending = new Uint8Array(0), current = new Uint8Array(stride), previous = new Uint8Array(stride), y = -1;
  return {
    get y() { return y; },
    get row() { return current; },
    async next() {
      while (pending.length < stride + 1) {
        const { done, value } = await inflated.read();
        if (done) throw new Error('Truncated PNG.');
        const joined = new Uint8Array(pending.length + value.length); joined.set(pending); joined.set(value, pending.length); pending = joined;
      }
      [previous, current] = [current, previous];
      current.set(pending.subarray(1, stride + 1));
      unfilter(pending[0], current, y < 0 ? new Uint8Array(stride) : previous, png.bpp);
      pending = pending.subarray(stride + 1); y++;
      return current;
    },
    close() { inflated.cancel().catch(() => {}); },
  };
}

/**
 * A new PNG `width` × `height` whose pixel (x, y) is the source pixel (x + left, y + top), with coordinates outside the
 * source taken from its nearest edge. A negative left or top pads (repeating the edge), a positive one crops.
 */
export async function reframePng(bytes, frame) {
  return (await reframePngs(bytes, [frame]))?.[0] || null;
}

// Several frames of one PNG, read in a single pass over its rows: cutting a storyboard into 64 panels inflates it once.
export async function reframePngs(bytes, frames) {
  const png = readPng(bytes);
  if (!png || !frames.length || !frames.every(({ width, height }) => width > 0 && height > 0)) return null;
  const bpp = png.bpp, rows = rowReader(png), sourceY = y => Math.min(png.height - 1, Math.max(0, y));
  const outs = frames.map(({ width, height, left = 0, top = 0 }) => {
    const compressor = new CompressionStream('deflate');
    return { width, height, left, top, y: 0, writer: compressor.writable.getWriter(), compressed: collect(compressor.readable), row: new Uint8Array(width * bpp), above: new Uint8Array(width * bpp) };
  });
  const emit = async out => {
    const { row, above, width, left, y } = out, current = rows.row, line = new Uint8Array(row.length + 1);
    for (let x = 0; x < width; x++) {
      const from = Math.min(png.width - 1, Math.max(0, x + left)) * bpp;
      for (let k = 0; k < bpp; k++) row[x * bpp + k] = current[from + k];
    }
    // Paeth suits illustrations and photos alike.
    line[0] = 4;
    for (let i = 0; i < row.length; i++) line[i + 1] = (row[i] - paeth(i >= bpp ? row[i - bpp] : 0, y ? above[i] : 0, y && i >= bpp ? above[i - bpp] : 0)) & 255;
    await out.writer.write(line);
    above.set(row); out.y++;
  };
  try {
    for (;;) {
      const waiting = outs.filter(out => out.y < out.height);
      if (!waiting.length) break;
      // Every frame wants rows in order, so the next row read is the lowest one any of them still needs.
      const wanted = Math.min(...waiting.map(out => sourceY(out.y + out.top)));
      while (rows.y < wanted) await rows.next();
      for (const out of waiting) while (out.y < out.height && sourceY(out.y + out.top) === rows.y) await emit(out);
    }
    for (const out of outs) await out.writer.close();
  } catch (cause) { for (const out of outs) out.writer.abort(cause).catch(() => {}); rows.close(); throw cause; }
  rows.close();
  return Promise.all(outs.map(async out => {
    const deflated = await out.compressed, header = new Uint8Array(13), view = new DataView(header.buffer);
    view.setUint32(0, out.width); view.setUint32(4, out.height); header.set([8, png.color, 0, 0, 0], 8);
    const parts = [new Uint8Array(signature), chunk('IHDR', header), ...png.before.map(item => chunk(item.type, item.body))];
    for (let offset = 0; offset < deflated.length; offset += 1 << 20) parts.push(chunk('IDAT', deflated.subarray(offset, offset + (1 << 20))));
    parts.push(chunk('IEND', new Uint8Array(0)));
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }));
}

// The PNG as RGBA pixels, shrunk by averaging so its longer side is at most `longest`, for looking at it (as a canvas
// would) without holding the full-size pixels. `source` is the size it was read from.
export async function pngPixels(bytes, longest = Infinity) {
  const png = readPng(bytes);
  if (!png) return null;
  const palette = png.before.find(item => item.type === 'PLTE')?.body, clear = png.before.find(item => item.type === 'tRNS')?.body;
  if (png.color === 3 && !palette) return null;
  const scale = Math.min(1, longest / Math.max(png.width, png.height)), width = Math.max(1, Math.round(png.width * scale)), height = Math.max(1, Math.round(png.height * scale));
  const data = new Uint8ClampedArray(width * height * 4), sums = new Float64Array(width * 4), counts = new Uint32Array(width);
  const column = Uint32Array.from({ length: png.width }, (_, x) => Math.min(width - 1, Math.floor(x * width / png.width)));
  // A grey or RGB PNG may name one colour as transparent; its tRNS holds 16-bit samples.
  const key = clear && (png.color === 0 || png.color === 2) ? Array.from({ length: clear.length / 2 }, (_, i) => (clear[2 * i] << 8) | clear[2 * i + 1]) : null;
  const add = (x, r, g, b, a) => { const at = column[x] * 4; sums[at] += r; sums[at + 1] += g; sums[at + 2] += b; sums[at + 3] += a; counts[column[x]]++; };
  const rows = rowReader(png);
  let band = 0;
  const flush = () => {
    for (let x = 0; x < width; x++) for (let k = 0; k < 4; k++) data[(band * width + x) * 4 + k] = Math.round(sums[x * 4 + k] / counts[x]);
    sums.fill(0); counts.fill(0);
  };
  try {
    for (let y = 0; y < png.height; y++) {
      const row = await rows.next(), target = Math.min(height - 1, Math.floor(y * height / png.height));
      if (target !== band) { flush(); band = target; }
      for (let x = 0; x < png.width; x++) {
        if (png.color === 6) add(x, row[x * 4], row[x * 4 + 1], row[x * 4 + 2], row[x * 4 + 3]);
        else if (png.color === 2) { const r = row[x * 3], g = row[x * 3 + 1], b = row[x * 3 + 2]; add(x, r, g, b, key && r === key[0] && g === key[1] && b === key[2] ? 0 : 255); }
        else if (png.color === 3) { const index = row[x]; add(x, palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2], clear && index < clear.length ? clear[index] : 255); }
        else if (png.color === 4) add(x, row[x * 2], row[x * 2], row[x * 2], row[x * 2 + 1]);
        else add(x, row[x], row[x], row[x], key && row[x] === key[0] ? 0 : 255);
      }
    }
    flush();
  } finally { rows.close(); }
  return { width, height, data, source: { width: png.width, height: png.height } };
}
