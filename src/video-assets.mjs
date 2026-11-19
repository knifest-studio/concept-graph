export const maxVideoBytes = 128 * 1024 * 1024;
export function validateMp4Header(bytes) {
  if (bytes.length < 12 || String.fromCharCode(...bytes.subarray(4, 8)) !== 'ftyp' || new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0) < 12) throw new Error('The video must be an MP4 file.');
}

// Duration and shown size of an MP4, from its moov box wherever it sits (encoders put it first or last).
// read(offset, length) returns those bytes, or fewer at the end. Values the file does not give stay undefined.
export async function mp4Info(read, size) {
  const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = (bytes, at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  // One box at `at` of `bytes`: its type, where its contents start and where it ends (within `end`).
  const box = (bytes, at, end) => {
    if (at + 8 > end) return null;
    let length = view(bytes).getUint32(at), header = 8;
    if (length === 1) { if (at + 16 > end) return null; length = Number(view(bytes).getBigUint64(at + 8)); header = 16; }
    else if (length === 0) length = end - at;
    return length >= header ? { type: kind(bytes, at + 4), start: at + header, end: at + length } : null;
  };
  const children = function* (bytes, start, end) {
    for (let at = start, item; (item = box(bytes, at, end)) && item.end <= end; at = item.end) yield item;
  };
  let moov;
  for (let offset = 0, seen = 0; offset + 8 <= size && seen < 64; seen++) {
    const head = await read(offset, 16), item = box(head, 0, head.length);
    if (!item) break;
    const length = item.end, header = item.start;
    if (item.type === 'moov') { if (length > 32 * 1024 * 1024) return {}; moov = await read(offset + header, length - header); break; }
    offset += length;
  }
  if (!moov) return {};
  const info = {}, data = view(moov);
  for (const item of children(moov, 0, moov.length)) {
    if (item.type === 'mvhd' && item.end - item.start >= 32) {
      const wide = moov[item.start] === 1, scale = data.getUint32(item.start + (wide ? 20 : 12));
      const length = wide ? Number(data.getBigUint64(item.start + 24)) : data.getUint32(item.start + 16);
      if (scale > 0 && length > 0 && length / scale <= 86400) info.duration = Math.round(length / scale * 1000) / 1000;
    }
    if (item.type !== 'trak' || info.width) continue;
    let header, video = false;
    for (const part of children(moov, item.start, item.end)) {
      if (part.type === 'tkhd') header = part;
      if (part.type === 'mdia') for (const inner of children(moov, part.start, part.end)) if (inner.type === 'hdlr' && inner.end - inner.start >= 12 && kind(moov, inner.start + 8) === 'vide') video = true;
    }
    const matrix = header && header.start + (moov[header.start] === 1 ? 52 : 40);
    if (!video || !header || matrix + 44 > header.end) continue;
    let width = Math.round(data.getUint32(matrix + 36) / 65536), height = Math.round(data.getUint32(matrix + 40) / 65536);
    // A phone's portrait clip is stored landscape and turned a quarter by the track matrix.
    if (Math.abs(data.getInt32(matrix) / 65536) < 0.5 && Math.abs(data.getInt32(matrix + 4) / 65536) > 0.5) [width, height] = [height, width];
    if (width >= 1 && height >= 1 && width <= 32768 && height <= 32768) Object.assign(info, { width, height, aspect: height / width });
  }
  return info;
}
