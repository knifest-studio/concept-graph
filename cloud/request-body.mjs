import { base64Bytes } from './room-memory.mjs';

// Reference images are nearly all of a request, and a room that keeps the request as one text pays for them several
// times: base64 is a third longer than the file, V8 keeps two bytes for every character of a text with one letter
// outside Latin-1, and the runtime copies the text once more for each call it sends. So the text is built with a mark
// where each image goes, and the images, kept once and as the files they are, are written in while a call is sent.
const pieceBytes = 192 * 1024; // Divisible by three, so the base64 of one piece joins on to the next.

// Leaves an image out of a request that is being built: the text gets a mark for its base64, `images` keeps the file.
export function leaveOut(images, { bytes, ...image }) {
  const mark = crypto.randomUUID();
  images.set(mark, bytes);
  return { ...image, data: mark, dataLength: base64Bytes(bytes.length) };
}

// Lets go of the files once no call needs them. The marks stay, so that a call made after all fails instead of going out
// without its images, and one cut off in the middle of its body holds nothing.
export function dropImages(images) { for (const mark of images.keys()) images.set(mark, null); }

// What fetch() takes for one call. A stream is read once, so each call gets its own, and only while it is still wanted.
export function requestInit(init, images, signal) {
  signal.throwIfAborted();
  return { ...init, body: images?.size ? bodyStream(init.body, images) : init.body, signal };
}

const digits = new TextEncoder().encode('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'), padding = 61;
// base64 straight into bytes that are used again. Uint8Array's toBase64() makes a string of every piece and TextEncoder
// bytes of every string: two calls with 13 MiB of images left 60 MiB of them behind faster than V8 cleared them away.
function encodeInto(out, bytes) {
  let end = 0;
  for (let i = 0; i < bytes.length; i += 3) {
    const three = bytes[i] << 16 | (i + 1 < bytes.length ? bytes[i + 1] << 8 : 0) | (i + 2 < bytes.length ? bytes[i + 2] : 0);
    out[end++] = digits[three >> 18];
    out[end++] = digits[three >> 12 & 63];
    out[end++] = i + 1 < bytes.length ? digits[three >> 6 & 63] : padding;
    out[end++] = i + 2 < bytes.length ? digits[three & 63] : padding;
  }
  return out.subarray(0, end);
}

// Bytes that were written may be used again once write() is over: by then the runtime's own stream has passed them on.
// Node, where the tests run, has no such stream, and its usual one keeps what it is given, so there it is a copy.
const passThrough = length => typeof FixedLengthStream === 'function' ? new FixedLengthStream(length)
  : new TransformStream({ transform: (chunk, controller) => controller.enqueue(chunk.slice()) });

function bodyStream(text, images) {
  // Split by its marks, the text has one at every second place.
  const encoder = new TextEncoder(), parts = text.split(new RegExp(`(${[...images.keys()].join('|')})`)).map((part, index) => index % 2 ? part : encoder.encode(part));
  // The provider is told the length, as with a text.
  const { readable, writable } = passThrough(parts.reduce((sum, part, index) => sum + (index % 2 ? base64Bytes(images.get(part).length) : part.length), 0));
  (async () => {
    const writer = writable.getWriter();
    try {
      const out = new Uint8Array(base64Bytes(pieceBytes));
      for (const [index, part] of parts.entries()) {
        if (index % 2 === 0) { await writer.write(part); continue; }
        for (let start = 0; start < images.get(part).length; start += pieceBytes) await writer.write(encodeInto(out, images.get(part).subarray(start, start + pieceBytes)));
      }
      await writer.close();
    } catch (cause) { await writer.abort(cause).catch(() => {}); } // The call itself says what went wrong.
  })();
  return readable;
}
