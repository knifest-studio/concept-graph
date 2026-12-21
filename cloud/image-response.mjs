// The JSON envelope stays small while base64 image strings go straight into their decoded buffers.
const text = new TextDecoder(), encode = new TextEncoder(), maxEnvelopeBytes = 2 * 1024 * 1024, inlineBytes = 4096, growBy = 64 * 1024, takeBy = 1024 * 1024;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', digits = new Int16Array(256).fill(-1);
for (let i = 0; i < alphabet.length; i++) digits[alphabet.charCodeAt(i)] = i;
const hex = byte => byte >= 48 && byte <= 57 ? byte - 48 : (byte | 32) >= 97 && (byte | 32) <= 102 ? (byte | 32) - 87 : -1;
const escapes = { 34: 34, 47: 47, 92: 92, 98: 8, 102: 12, 110: 10, 114: 13, 116: 9 };
const malformed = () => new SyntaxError('Malformed image response JSON.');
// Thought signatures are long opaque strings the board never reads; they stay out of the envelope.
const skippedKeys = new Set(['signature', 'thought_signature', 'thoughtSignature']);
// An interaction read back by its id may repeat the request it was made from, references and all. The board reads none
// of it, so nothing under the answer's own `input` is kept or decoded.
const unreadKeys = new Set(['input']);

// `stringLimit` is for answers whose long strings the board never reads (GPT Image): one becomes "" instead of filling
// the envelope, and `dropped` names it. Past `reserved` image bytes, `take(total)` says whether the room has the memory.
export async function scanImageResponse(stream, limit, imageLimit, tooLarge, { stringLimit = Infinity, reserved = Infinity, take } = {}) {
  if (!stream) return { body: null };
  const reader = stream.getReader(), envelope = new Uint8Array(maxEnvelopeBytes), prefix = new Uint8Array(inlineBytes);
  const stack = [], images = [], dropped = [];
  let length = 0, held = 0, granted = take ? reserved : Infinity, string, done = false;
  const append = byte => {
    if (length === envelope.length) throw tooLarge({ where: 'envelope', key: string?.frame?.key, length, held, images: images.length });
    envelope[length++] = byte;
  };
  const release = payload => {
    if (!payload.bytes) return;
    held -= payload.bytes.byteLength;
    payload.bytes.buffer.resize(0);
    payload.bytes = null;
  };
  const grow = payload => {
    const current = payload.bytes?.byteLength || 0, extra = Math.min(growBy, limit - held, imageLimit - current);
    if (extra <= 0) throw tooLarge({ where: 'images', current, held, limit, imageLimit, images: images.length, step: payload.step });
    if (held + extra > granted) {
      const wanted = Math.min(limit, held + extra + takeBy);
      if (!take(wanted)) throw tooLarge({ where: 'memory', held, limit, images: images.length });
      granted = wanted;
    }
    // A resizable backing store grows without copying the decoded image into a second buffer.
    if (current) payload.bytes.buffer.resize(current + extra);
    else payload.bytes = new Uint8Array(new ArrayBuffer(extra, { maxByteLength: imageLimit }));
    held += extra;
  };
  const digit = (payload, byte) => {
    if (byte === 32 || (byte >= 9 && byte <= 13 && byte !== 11)) return;
    if (byte === 61) { payload.padding++; return; }
    const value = digits[byte];
    if (!(value >= 0) || payload.padding) { payload.invalid = true; release(payload); return; }
    payload.value = (payload.value << 6) | value;
    payload.bits += 6;
    if (payload.bits >= 8) {
      payload.bits -= 8;
      if (payload.used === (payload.bytes?.byteLength || 0)) grow(payload);
      payload.bytes[payload.used++] = (payload.value >> payload.bits) & 255;
    }
  };
  const feed = (payload, byte) => {
    if (payload.hexLeft) {
      const n = hex(byte);
      if (n < 0) throw malformed();
      payload.unicode = (payload.unicode << 4) | n;
      if (--payload.hexLeft || payload.invalid) return;
      digit(payload, payload.unicode);
    } else if (payload.escape) {
      payload.escape = false;
      if (byte === 117) { payload.hexLeft = 4; payload.unicode = 0; }
      else {
        const value = escapes[byte];
        if (value === undefined) throw malformed();
        if (!payload.invalid) digit(payload, value);
      }
    } else if (byte === 92) payload.escape = true;
    else if (!payload.invalid) digit(payload, byte);
  };
  function dropStep(step) {
    for (const index of step.images) { release(images[index]); images[index] = null; }
    step.images.length = 0;
  }
  const closeString = token => {
    if (token.payload) {
      const payload = token.payload;
      if (payload.escape || payload.hexLeft) throw malformed();
      const validPadding = !payload.padding || (payload.bits === 4 && payload.padding === 2) || (payload.bits === 2 && payload.padding === 1);
      const valid = !payload.invalid && payload.bits !== 6 && validPadding;
      const index = images.push(valid ? payload : null) - 1;
      if (!valid) release(payload);
      else if (payload.bytes && payload.used < payload.bytes.byteLength) {
        held -= payload.bytes.byteLength - payload.used;
        payload.bytes.buffer.resize(payload.used);
      }
      if (valid && token.frame?.step && !token.frame.step.type) token.frame.step.images.push(index);
      for (const byte of encode.encode(`"#${index}"`)) append(byte);
    } else if (token.data) {
      append(34);
      const step = token.frame.step;
      if (!step?.type || step.type === 'model_output') for (let i = 0; i < token.buffered; i++) append(prefix[i]);
      else JSON.parse(`"${text.decode(prefix.subarray(0, token.buffered))}"`);
      append(34);
    } else {
      append(34);
      if (token.key || token.stepType) {
        const value = JSON.parse(text.decode(envelope.subarray(token.start, length)));
        if (token.key) { token.frame.key = value; token.frame.expectKey = false; }
        else { token.frame.type = value; if (value !== 'model_output') dropStep(token.frame); }
      }
    }
  };

  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) { done = true; break; }
      for (let i = 0; i < chunk.value.length; i++) {
        const byte = chunk.value[i];
        if (string) {
          if (byte < 32) throw malformed();
          if (byte === 34 && !string.escape) { closeString(string); string = undefined; continue; }
          string.escape = !string.escape && byte === 92;
          if (string.skip) { if (string.dropped) string.dropped.bytes++; continue; }
          if (!string.data) {
            if (string.plain && length - string.start > stringLimit) {
              length = string.start + 1; string.skip = true;
              // The opening quote is in the count so far and this byte is not, so the total comes out as the string's own length.
              dropped.push(string.dropped = { key: string.frame.key, bytes: stringLimit + 1 });
            } else append(byte);
          } else if (string.buffered < inlineBytes && !string.payload) prefix[string.buffered++] = byte;
          else {
            if (!string.payload) {
              const step = string.frame.step;
              string.payload = { used: 0, value: 0, bits: 0, padding: 0, invalid: !!step?.type && step.type !== 'model_output' };
              for (const part of prefix) feed(string.payload, part);
            }
            feed(string.payload, byte);
          }
          continue;
        }
        const frame = stack.at(-1);
        if (byte === 34) {
          const key = frame?.kind === 123 && frame.expectKey;
          const unread = !key && (frame?.unread || (stack.length === 1 && frame.kind === 123 && unreadKeys.has(frame.key)));
          const data = !unread && frame?.kind === 123 && !key && (frame.key === 'data' || frame.key === 'b64_json');
          string = { frame, key, data, skip: unread || (frame?.kind === 123 && !key && skippedKeys.has(frame.key)), stepType: frame && frame.step === frame && !key && frame.key === 'type', start: length, buffered: 0 };
          string.plain = !!frame && !key && !data && !string.skip && !string.stepType;
          if (!data) append(byte);
          continue;
        }
        append(byte);
        if (byte === 123 || byte === 91) {
          if (stack.length >= 64) throw malformed();
          const child = { kind: byte, expectKey: byte === 123, step: frame?.step, unread: frame?.unread || (stack.length === 1 && frame.kind === 123 && unreadKeys.has(frame.key)) };
          if (byte === 91 && stack.length === 1 && frame?.key === 'steps') child.steps = true;
          if (byte === 123 && frame?.steps) { child.step = child; child.images = []; }
          stack.push(child);
        } else if (byte === 125 || byte === 93) {
          if (!frame || (byte === 125 ? frame.kind !== 123 : frame.kind !== 91)) throw malformed();
          if (frame.step === frame && frame.type !== 'model_output') dropStep(frame);
          stack.pop();
        } else if (byte === 44 && frame?.kind === 123) { frame.expectKey = true; frame.key = undefined; }
      }
    }
    if (string || stack.length) throw malformed();
    const body = JSON.parse(text.decode(envelope.subarray(0, length)));
    return { body, images: images.map(item => item?.bytes?.subarray(0, item.used)), dropped };
  } catch (error) {
    if (error instanceof SyntaxError) return { body: null };
    throw error;
  } finally {
    if (!done) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
