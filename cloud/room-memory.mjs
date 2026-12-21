import { MAX_IMAGE_BYTES } from './assets.mjs';

const mb = 1024 * 1024;
export const roomMemoryBudget = 64 * mb;
// A room has 128 MiB for everything, and the board's own document comes first. What generations may share is what is
// left after it, less room for the code, the sockets and the churn of edits, and never more than the usual budget.
// On Dec 21 2026 a board whose document took about 86 MiB lost its room twice in three minutes, each time seconds after
// a call with 26 MiB of references began, and everybody's running and waiting generations with it; the same call
// passed on a third try. About 42 MiB were left there, where the fixed budget would have let 64 MiB of calls in.
export const roomBytes = 128 * mb, roomReserve = 16 * mb, leastMemoryBudget = 8 * mb;
export const memoryBudgetFor = documentBytes => Math.max(leastMemoryBudget, Math.min(roomMemoryBudget, roomBytes - roomReserve - documentBytes));
export const maxImageResponseBytes = 64 * mb;
// Leave space for a compressed layer's chunks and assembled crop, as well as the room itself.
export const maxLayerResponseBytes = 48 * mb;
export const imageResponseCap = output => Math.min(maxImageResponseBytes, Math.max(4 * mb, 2 * output));
// A call reserves what its answer usually weighs (imageResponseCap). Noise, fine detail or an unasked-for PNG can make
// one several times heavier, so it may run up to an unpacked PNG of that size, taking the rest while the room has it.
export const imageResponseLimit = ({ imageSize, describe = false } = {}) => imageResponseCap(expectedOutputBytes({ png: true, imageSize, describe }));
export const streamImageCallBytes = (request, limit, exclusive = false) =>
  Math.max(exclusive ? roomMemoryBudget : 0, request + limit + 2 * mb);
// One 32 MiB multipart buffer plus stream chunks and the small URL request.
export const videoMemoryBytes = 40 * mb;
export const base64Bytes = bytes => Math.ceil(bytes / 3) * 4;
// Count UTF-8 without allocating another request-sized buffer.
export function requestBytes(text) {
  let bytes = text.length;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 128) continue;
    if (code < 2048) bytes++;
    else if (code >= 0xd800 && code <= 0xdbff && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) { bytes += 2; i++; }
    else bytes += 2;
  }
  return bytes;
}
export const expectedOutputBytes = ({ gpt = false, png = gpt, svg = false, imageSize = '1K', describe = false } = {}) => describe ? mb
  : ((png ? { '1K': 4, '2K': 10, '4K': 24 } : { '1K': 1, '2K': 2.5, '4K': 6, '8K': 30 })[imageSize] || (png ? 4 : 1)) * mb * (svg ? 2 : 1);
// Non-streamed fal.ai downloads and extraction keep extra buffer and crop working space.
export const answerMemoryFactor = 3;
export const callMemoryBytes = (requestBytes, outputBytes) => Math.ceil(requestBytes + answerMemoryFactor * outputBytes);
export const upscaleOutputBytes = ({ nano = false, scale, source } = {}) => nano ? expectedOutputBytes({ imageSize: `${scale}K` })
  : source ? source.width * source.height * Math.min(scale, 8192 / Math.max(source.width, source.height)) ** 2 * 3 : 8192 ** 2 * 3;
// An extract cut holds the original as a PNG, a mask and one cut-out being written: rows stream, files do not.
export const extractCallBytes = 48 * mb;
// Reference preparation and SVG download assemble chunks into a second buffer. fal's queue keeps neither buffer.
export const vectorizeTransferBytes = (bufferBytes = 0) => 2 * mb + 2 * bufferBytes;
// Envelope for the measured 500/3,000/12,000-path renders, including the SVG and copied PNG outside Wasm.
export function vectorizeRenderBytes(svgBytes, source, side) {
  const scale = source ? Math.min(1, side / Math.max(source.width, source.height)) : 1;
  const pixels = source ? Math.ceil(source.width * scale) * Math.ceil(source.height * scale) : side ** 2;
  return 3 * mb + 28 * svgBytes + 12 * pixels;
}
// The download holds its chunks and one assembled image; each image is stored before the next download.
export const imageControlDownloadBytes = 2 * MAX_IMAGE_BYTES;
export const model3dMemoryBytes = imageBytes => 4 * Math.min(imageBytes, 8 * mb) + 12 * mb;
export const queueWaitTimeout = runLimit => Math.max(60 * 1000, 14 * 60 * 1000 - runLimit);
export const roomBusy = 'The board is busy with other generations. Run the prompt again in a minute.';

// A primary lease includes one call, so a run can always finish even when FIFO waiters block its extra lanes.
export class MemoryBudget {
  used = 0;
  queue = [];
  constructor(limit = roomMemoryBudget) { this.limit = limit; }

  async use(bytes, signal, work) {
    const lease = await this.acquire(bytes, signal);
    try { signal?.throwIfAborted(); return await work(lease); }
    finally { lease.release(); }
  }

  acquire(bytes, signal) {
    return new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      const entry = { bytes, resolve, signal, abort: () => {
        this.queue.splice(this.queue.indexOf(entry), 1);
        reject(signal.reason);
        this.drain();
      } };
      signal?.addEventListener('abort', entry.abort, { once: true });
      this.queue.push(entry);
      this.drain();
    });
  }

  drain() {
    while (this.queue.length) {
      const entry = this.queue[0];
      // An oversized call still runs, but only when it is alone.
      if (this.used && this.used + entry.bytes > this.limit) break;
      this.queue.shift();
      entry.signal?.removeEventListener('abort', entry.abort);
      this.used += entry.bytes;
      let bytes = entry.bytes, released = false;
      entry.resolve({
        // Preparation reserves the temporary copies; once built, retain only the resident body and one call.
        resize: size => { if (!released) { this.used += size - bytes; bytes = size; this.drain(); } },
        release: () => { if (!released) { released = true; this.used -= bytes; this.drain(); } },
        // An answer heavier than reserved takes more only while the room has it: nothing can wait mid-answer.
        grow: size => {
          if (released || this.used + size - bytes > this.limit) return false;
          this.used += size - bytes; bytes = size;
          return true;
        },
      });
    }
  }
}
