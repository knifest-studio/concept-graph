import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { dropImages, leaveOut, requestInit } from '../cloud/request-body.mjs';
import { base64Bytes } from '../cloud/room-memory.mjs';
import { sentText } from './sent-body.mjs';

const wanted = new AbortController().signal;
// A request with images of these sizes left out of it, and `whole`, the text it stands for.
function build(...sizes) {
  const images = new Map(), files = sizes.map(size => new Uint8Array(randomBytes(size))), sent = files.map(bytes => leaveOut(images, { bytes, mimeType: 'image/png', label: 'Вагон' }));
  const text = data => JSON.stringify({ prompt: 'Розфарбуй «вагон» 🚃', input: data.flatMap((data, index) => [{ type: 'text', text: `#${index + 1}` }, { type: 'image', data }]), store: false });
  return { images, sent, init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text(sent.map(image => image.data)) }, whole: text(files.map(bytes => Buffer.from(bytes).toString('base64'))) };
}

test('a call sends the text its request stands for, whatever the images weigh, and each call has a stream of its own', async () => {
  for (const sizes of [[1], [2], [3], [0, 4], [196607, 196608, 196609], [700001, 5]]) {
    const { images, sent, init, whole } = build(...sizes), calls = [1, 2].map(() => requestInit(init, images, wanted));
    assert.notEqual(calls[0].body, calls[1].body);
    for (const call of calls) assert.deepEqual([call.method, call.headers, call.signal], ['POST', init.headers, wanted]);
    for (const body of await Promise.all(calls.map(sentText))) assert.ok(body === whole, `differs for ${sizes}`);
    assert.deepEqual(sent.map(({ data, ...image }) => image), sizes.map(size => ({ mimeType: 'image/png', label: 'Вагон', dataLength: base64Bytes(size) })));
  }
  // Without images it is the text itself.
  for (const images of [undefined, new Map()]) assert.equal(requestInit({ body: 'as it is' }, images, wanted).body, 'as it is');
});

test('the length told to the provider is the length sent, and all pieces of the images go through one buffer', async t => {
  const told = [], buffers = new Set();
  globalThis.FixedLengthStream = class extends TransformStream {
    constructor(length) { super({ transform(chunk, controller) { buffers.add(chunk.buffer); controller.enqueue(chunk.slice()); } }); told.push(length); }
  };
  t.after(() => { delete globalThis.FixedLengthStream; });
  const { images, init, whole } = build(700001, 5);
  assert.ok(await sentText(requestInit(init, images, wanted)) === whole);
  assert.deepEqual([told, buffers.size], [[Buffer.byteLength(whole)], 4], 'three pieces of text and the one buffer');
});

test('a call nobody wants any more opens no stream, and none goes out without its images', async () => {
  const { images, init } = build(700001), stop = new AbortController();
  stop.abort();
  assert.throws(() => requestInit(init, images, stop.signal), { name: 'AbortError' });
  const reader = requestInit(init, images, wanted).body.getReader();
  await reader.read();
  dropImages(images);
  await assert.rejects(async () => { while (!(await reader.read()).done); }, TypeError);
  assert.deepEqual([...images.values()], [null]);
  assert.throws(() => requestInit(init, images, wanted), TypeError);
});
