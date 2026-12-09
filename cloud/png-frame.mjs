import { dilateLine, objectTint, objectTintAlpha, onMask } from '../src/object-edits.mjs';
// Reframes a PNG without holding its pixels in memory: rows are inflated, unfiltered, re-filtered and deflated one at a
// time, so even an 8K image fits the board room's 128 MB. Used to give Nano Banana an image padded to a ratio it can
// draw, then to cut its larger answer back to the original's shape, and to cut a storyboard into panels (split_image). Handles 8-bit, non-interlaced PNGs (grey, grey with
// alpha, RGB, RGBA, palette); anything else returns null and is used as it is.

const signature = [137, 80, 78, 71, 13, 10, 26, 10], channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
export class PngFrameLimitError extends Error {}
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (type, data) => {
  let c = 0xffffffff;
  for (const bytes of [type, data]) for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const ascii = text => new Uint8Array([...text].map(letter => letter.charCodeAt(0)));
function chunk(type, data, out = new Uint8Array(12 + data.length)) {
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength), name = ascii(type);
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
  let part = 0, offset = 0;
  const compressed = new ReadableStream({ pull(controller) {
    if (part === png.data.length) { controller.close(); return; }
    const bytes = png.data[part], end = Math.min(offset + 64 * 1024, bytes.length);
    controller.enqueue(bytes.subarray(offset, end));
    if (end === bytes.length) { part++; offset = 0; } else offset = end;
  } });
  const stride = png.width * png.bpp, inflated = compressed.pipeThrough(new DecompressionStream('deflate')).getReader();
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
 * source taken from its nearest edge. Offsets are measured in output pixels when a frame includes a scale.
 */
export async function reframePng(bytes, frame, maxBytes) {
  return (await reframePngs(bytes, [frame], maxBytes))?.[0] || null;
}

// Chunk the compressed rows directly into the final file, without another assembled copy of the deflate stream.
async function frameOutput(readable, png, width, height, maxBytes) {
  const header = new Uint8Array(13), view = new DataView(header.buffer), parts = [];
  view.setUint32(0, width); view.setUint32(4, height); header.set([8, png.color, 0, 0, 0], 8);
  const before = [{ type: 'IHDR', body: header }, ...png.before], reader = readable.getReader();
  let size = before.reduce((total, { body }) => total + 12 + body.length, signature.length + 12);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += 12 + value.length;
    if (size <= maxBytes) parts.push(value);
    else parts.length = 0;
  }
  if (size > maxBytes) throw new PngFrameLimitError('The reframed PNG exceeds the image byte limit.');
  const bytes = new Uint8Array(size);
  bytes.set(signature);
  let offset = signature.length;
  const write = (type, body) => { chunk(type, body, bytes.subarray(offset, offset + 12 + body.length)); offset += 12 + body.length; };
  for (const { type, body } of before) write(type, body);
  for (const body of parts) write('IDAT', body);
  write('IEND', new Uint8Array(0));
  return bytes;
}

// Several frames of one PNG, read in a single pass over its rows: cutting a storyboard into 64 panels inflates it once.
export async function reframePngs(bytes, frames, maxBytes = Infinity) {
  const png = readPng(bytes);
  if (!png || !frames.length || !frames.every(({ width, height }) => width > 0 && height > 0)) return null;
  const bpp = png.bpp, rows = rowReader(png), sourceY = ({ y, top, scale }) => Math.min(png.height - 1, Math.max(0, Math.floor((y + top) / scale)));
  const outs = frames.map(({ width, height, left = 0, top = 0, scale = 1, scaleX = scale }) => {
    const compressor = new CompressionStream('deflate');
    const output = frameOutput(compressor.readable, png, width, height, maxBytes);
    output.catch(() => {});
    return { width, height, left, top, scale, scaleX, y: 0, writer: compressor.writable.getWriter(), output, row: new Uint8Array(width * bpp), above: new Uint8Array(width * bpp) };
  });
  const emit = async out => {
    const { row, above, width, left, y, scaleX } = out, current = rows.row, line = new Uint8Array(row.length + 1);
    for (let x = 0; x < width; x++) {
      const from = Math.min(png.width - 1, Math.max(0, Math.floor((x + left) / scaleX))) * bpp;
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
      const wanted = Math.min(...waiting.map(sourceY));
      while (rows.y < wanted) await rows.next();
      for (const out of waiting) while (out.y < out.height && sourceY(out) === rows.y) await emit(out);
    }
    for (const out of outs) await out.writer.close();
  } catch (cause) { for (const out of outs) out.writer.abort(cause).catch(() => {}); rows.close(); throw cause; }
  rows.close();
  return Promise.all(outs.map(out => out.output));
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

// One decoded row of `png` as RGBA, for any colour type readPng accepts.
function rgbaRows(png) {
  const palette = png.before.find(item => item.type === 'PLTE')?.body, clear = png.before.find(item => item.type === 'tRNS')?.body;
  if (png.color === 3 && !palette) return null;
  const key = clear && (png.color === 0 || png.color === 2) ? Array.from({ length: clear.length / 2 }, (_, i) => (clear[2 * i] << 8) | clear[2 * i + 1]) : null;
  const out = new Uint8Array(png.width * 4);
  return row => {
    for (let x = 0, at = 0; x < png.width; x++, at += 4) {
      if (png.color === 6) { out[at] = row[x * 4]; out[at + 1] = row[x * 4 + 1]; out[at + 2] = row[x * 4 + 2]; out[at + 3] = row[x * 4 + 3]; }
      else if (png.color === 2) { const r = row[x * 3], g = row[x * 3 + 1], b = row[x * 3 + 2]; out[at] = r; out[at + 1] = g; out[at + 2] = b; out[at + 3] = key && r === key[0] && g === key[1] && b === key[2] ? 0 : 255; }
      else if (png.color === 3) { const index = row[x]; out[at] = palette[index * 3]; out[at + 1] = palette[index * 3 + 1]; out[at + 2] = palette[index * 3 + 2]; out[at + 3] = clear && index < clear.length ? clear[index] : 255; }
      else if (png.color === 4) { out[at] = out[at + 1] = out[at + 2] = row[x * 2]; out[at + 3] = row[x * 2 + 1]; }
      else { out[at] = out[at + 1] = out[at + 2] = row[x]; out[at + 3] = key && row[x] === key[0] ? 0 : 255; }
    }
    return out;
  };
}

/**
 * The part of a PNG inside `frame` (left, top, width, height, all within it) as an RGBA PNG whose transparency comes from
 * a mask: `maskFrame` is the same area on the mask, which may be another size; mask pixels are stretched over the frame.
 * A mask pixel counts by its brightness and its own transparency, so white-on-black and white-on-transparent masks both
 * work. Rows are read and written one at a time, like reframePngs. Returns null when either PNG cannot be read.
 */
export async function maskedPng(bytes, frame, maskBytes, maskFrame) {
  const png = readPng(bytes), mask = readPng(maskBytes);
  if (!png || !mask || frame.width < 1 || frame.height < 1 || maskFrame.width < 1 || maskFrame.height < 1) return null;
  const pixels = rgbaRows(png), shades = rgbaRows(mask);
  if (!pixels || !shades) return null;
  const rows = rowReader(png), maskRows = rowReader(mask), compressor = new CompressionStream('deflate'), writer = compressor.writable.getWriter(), compressed = collect(compressor.readable);
  const width = frame.width, stride = width * 4, row = new Uint8Array(stride), above = new Uint8Array(stride), line = new Uint8Array(stride + 1);
  const maskColumn = Uint32Array.from({ length: width }, (_, x) => Math.min(mask.width - 1, maskFrame.left + Math.floor((x + .5) * maskFrame.width / width)));
  let shade = null;
  try {
    for (let y = 0; y < frame.height; y++) {
      const sourceY = Math.min(png.height - 1, frame.top + y), maskY = Math.min(mask.height - 1, maskFrame.top + Math.floor((y + .5) * maskFrame.height / frame.height));
      while (rows.y < sourceY) await rows.next();
      while (maskRows.y < maskY) { await maskRows.next(); shade = null; }
      shade ||= new Uint8Array(shades(maskRows.row));
      const source = pixels(rows.row);
      for (let x = 0; x < width; x++) {
        const from = Math.min(png.width - 1, frame.left + x) * 4, m = maskColumn[x] * 4, to = x * 4;
        const alpha = Math.min(source[from + 3], shade[m + 3], Math.max(shade[m], shade[m + 1], shade[m + 2]));
        // Fully transparent pixels keep no colour, which also keeps the file small.
        row[to] = alpha ? source[from] : 0; row[to + 1] = alpha ? source[from + 1] : 0; row[to + 2] = alpha ? source[from + 2] : 0; row[to + 3] = alpha;
      }
      line[0] = 4;
      for (let i = 0; i < stride; i++) line[i + 1] = (row[i] - paeth(i >= 4 ? row[i - 4] : 0, y ? above[i] : 0, y && i >= 4 ? above[i - 4] : 0)) & 255;
      await writer.write(line.slice());
      above.set(row);
    }
    await writer.close();
  } catch (cause) { writer.abort(cause).catch(() => {}); throw cause; }
  finally { rows.close(); maskRows.close(); }
  return framePng(await compressed, width, frame.height, 6);
}

async function framePng(deflated, width, height, color) {
  const header = new Uint8Array(13), view = new DataView(header.buffer);
  view.setUint32(0, width); view.setUint32(4, height); header.set([8, color, 0, 0, 0], 8);
  const parts = [new Uint8Array(signature), chunk('IHDR', header)];
  for (let offset = 0; offset < deflated.length; offset += 1 << 20) parts.push(chunk('IDAT', deflated.subarray(offset, offset + (1 << 20))));
  parts.push(chunk('IEND', new Uint8Array(0)));
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

// The board stores transparent pixels where the edit is allowed. Gemini reads an opaque white-on-black mask.
export async function binaryEditMask(bytes, size, binary = false) {
  const png = readPng(bytes), { width, height } = size;
  if (!png || png.width !== width || png.height !== height) return null;
  const rgba = rgbaRows(png);
  if (!rgba) return null;
  const rows = rowReader(png), compressor = new CompressionStream('deflate'), writer = compressor.writable.getWriter();
  const compressed = collect(compressor.readable);
  let marked = false;
  try {
    for (let y = 0; y < height; y++) {
      const row = rgba(await rows.next()), line = new Uint8Array(width + 1);
      for (let x = 0; x < width; x++) {
        if (binary ? onMask(row, x * 4) : row[x * 4 + 3] < 128) { line[x + 1] = 255; marked = true; }
      }
      await writer.write(line);
    }
    await writer.close();
    const deflated = await compressed;
    return marked ? framePng(deflated, width, height, 0) : null;
  } catch (cause) {
    await writer.abort(cause).catch(() => {});
    await compressed.catch(() => {});
    throw cause;
  } finally { rows.close(); }
}

// Where a mask is on: the smallest rectangle holding every pixel at least half on, in the mask's own pixels, found on a
// copy at most `longest` long (null when nothing is on). For a mask that comes without its bounding box.
export async function maskBounds(maskBytes, longest = 1024) {
  const seen = await pngPixels(maskBytes, longest);
  if (!seen) return null;
  let left = Infinity, top = Infinity, right = -1, bottom = -1;
  for (let y = 0; y < seen.height; y++) for (let x = 0; x < seen.width; x++) {
    const at = (y * seen.width + x) * 4;
    if (Math.min(seen.data[at + 3], Math.max(seen.data[at], seen.data[at + 1], seen.data[at + 2])) < 128) continue;
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  if (right < 0) return null;
  const sx = seen.source.width / seen.width, sy = seen.source.height / seen.height;
  return { x: left * sx / seen.source.width, y: top * sy / seen.source.height, width: (right - left + 1) * sx / seen.source.width, height: (bottom - top + 1) * sy / seen.source.height };
}

// Keep only the 8 px dilation window at full size. The source and both outputs are processed a row at a time.
export async function objectEditPngs(bytes, maskBytes, maxBytes, radius = 8) {
  const png = readPng(bytes), mask = await pngPixels(maskBytes, 2048);
  const source = png && rgbaRows(png);
  if (!source || !mask) return null;
  const { width, height } = png, rows = rowReader(png);
  const counts = new Uint8Array(width), window = Array.from({ length: 2 * radius + 1 }, () => new Uint8Array(width));
  const maskX = Uint16Array.from({ length: width }, (_, x) => Math.floor((x + .5) * mask.width / width));
  const outputs = [0, 6].map(color => {
    const compressor = new CompressionStream('deflate');
    const output = frameOutput(compressor.readable, { color, depth: 8, before: [] }, width, height, maxBytes);
    output.catch(() => {});
    return { writer: compressor.writable.getWriter(), output };
  });
  const add = y => {
    const row = window[y % window.length], at = Math.floor((y + .5) * mask.height / height) * mask.width;
    dilateLine(width, radius, x => Number(onMask(mask.data, (at + maskX[x]) * 4)), (x, on) => { row[x] = on; counts[x] += on; });
  };
  try {
    for (let y = 0; y < Math.min(radius, height); y++) add(y);
    for (let y = 0; y < height; y++) {
      if (y > radius) {
        const past = window[(y - radius - 1) % window.length];
        for (let x = 0; x < width; x++) counts[x] -= past[x];
      }
      if (y + radius < height) add(y + radius);
      const rgba = source(await rows.next()), marked = new Uint8Array(rgba.length + 1), binary = new Uint8Array(width + 1);
      // Sub filtering keeps the marked copy compact, including when most pixels are unchanged.
      marked[0] = 1;
      for (let x = 0; x < width; x++) {
        const at = x * 4, selected = counts[x] > 0;
        if (selected) {
          binary[x + 1] = 255;
          const background = rgba[at + 3] / 255 * (1 - objectTintAlpha), alpha = background + objectTintAlpha;
          for (let c = 0; c < 3; c++) rgba[at + c] = Math.round((rgba[at + c] * background + objectTint[c] * objectTintAlpha) / alpha);
          rgba[at + 3] = Math.round(alpha * 255);
        }
        for (let c = 0; c < 4; c++) marked[at + c + 1] = rgba[at + c] - (x ? rgba[at + c - 4] : 0);
      }
      await Promise.all([outputs[0].writer.write(binary), outputs[1].writer.write(marked)]);
    }
    await Promise.all(outputs.map(({ writer }) => writer.close()));
    const [mask, marked] = await Promise.all(outputs.map(({ output }) => output));
    return { mask, marked };
  } catch (cause) {
    await Promise.allSettled(outputs.map(({ writer }) => writer.abort(cause)));
    throw cause;
  } finally { rows.close(); }
}
