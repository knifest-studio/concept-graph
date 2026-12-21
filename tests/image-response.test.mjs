import test from 'node:test';
import assert from 'node:assert/strict';
import { scanImageResponse } from '../cloud/image-response.mjs';

const streamOf = (text, size = 7777) => {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new ReadableStream({ pull(controller) {
    if (offset >= bytes.length) return controller.close();
    controller.enqueue(bytes.subarray(offset, offset + size));
    offset += size;
  } });
};

// Dec 9 2026: live Layers answers carried thought signatures long enough to fill the envelope, so every run failed as
// "more than the board can hold" although the layers themselves were small.
test('thought signatures stay out of the envelope, whatever their length or escapes', async () => {
  const image = Buffer.from('x'.repeat(10000)).toString('base64');
  const json = JSON.stringify({ steps: [
    { type: 'thought', signature: 'A'.repeat(3 * 1024 * 1024), content: [{ type: 'text', text: 'hm "q" \\ end' }] },
    { type: 'model_output', thought_signature: 'x\\"y', content: [{ type: 'image', mime_type: 'image/png', data: image }] },
  ], usage: { total_output_tokens: 5 } });
  const { body, images } = await scanImageResponse(streamOf(json), 64e6, 30e6, info => new Error(`too large ${JSON.stringify(info)}`));
  assert.equal(body.steps[0].signature, '');
  assert.equal(body.steps[0].content[0].text, 'hm "q" \\ end');
  assert.equal(body.steps[1].thought_signature, '');
  assert.equal(body.steps[1].content[0].data, '#0');
  assert.equal(images[0].length, 10000);
});

// Dec 18 2026: live GPT Image answers with a heavy PNG failed as "more than the board can hold (over 2 MB)" although the
// image was well inside its limit: something long besides the image filled the envelope.
test('a long string the board does not read is left out instead of filling the envelope', async () => {
  const image = Buffer.from('y'.repeat(300000)).toString('base64'), long = 'A"\\é'.repeat(700000);
  const json = JSON.stringify({ created: 1, data: [{ b64_json: image, preview: long, revised_prompt: 'short "one"' }], list: [long], usage: { total_tokens: 3 } });
  const tooLarge = info => new Error(`too large ${JSON.stringify(info)}`);
  await assert.rejects(scanImageResponse(streamOf(json), 64e6, 30e6, tooLarge), /"where":"envelope","key":"preview"/);
  const { body, images, dropped } = await scanImageResponse(streamOf(json), 64e6, 30e6, tooLarge, { stringLimit: 65536 });
  assert.deepEqual(body, { created: 1, data: [{ b64_json: '#0', preview: '', revised_prompt: 'short "one"' }], list: [''], usage: { total_tokens: 3 } });
  assert.equal(images[0].length, 300000);
  assert.deepEqual(dropped.map(item => item.key), ['preview', undefined]);
  assert.ok(dropped.every(item => item.bytes > 3000000));
});

test('past what the call reserved, an image grows only while the room gives the memory', async () => {
  const mb = 1024 * 1024, image = Buffer.alloc(5 * mb, 7).toString('base64');
  const json = JSON.stringify({ data: [{ b64_json: image }] }), tooLarge = info => Object.assign(new Error('too large'), { info });
  const asked = [];
  const taken = await scanImageResponse(streamOf(json, 100000), 8 * mb, 8 * mb, tooLarge, { reserved: 2 * mb, take: total => { asked.push(total); return true; } });
  assert.equal(taken.images[0].length, 5 * mb);
  assert.ok(asked.length >= 3 && asked.length <= 4 && asked.every((total, index) => total > 2 * mb && total <= 8 * mb && (!index || total > asked[index - 1])));
  const refused = await scanImageResponse(streamOf(json, 100000), 8 * mb, 8 * mb, tooLarge, { reserved: 2 * mb, take: () => false }).catch(error => error.info);
  assert.equal(refused.where, 'memory'); assert.equal(refused.held, 2 * mb);
  const within = await scanImageResponse(streamOf(json, 100000), 8 * mb, 8 * mb, tooLarge, { reserved: 6 * mb, take: () => assert.fail('asked inside the reservation') });
  assert.equal(within.images[0].length, 5 * mb);
  const over = await scanImageResponse(streamOf(json, 100000), 4 * mb, 4 * mb, tooLarge, { reserved: 2 * mb, take: () => true }).catch(error => error.info);
  assert.deepEqual([over.where, over.held, over.limit], ['images', 4 * mb, 4 * mb]);
});

// A call run in the background is read back by its id, and the docs do not say whether that answer repeats the request.
test('the request an answer repeats under `input` is neither kept nor decoded, whatever its size', async () => {
  const reference = Buffer.from('r'.repeat(3 * 1024 * 1024)).toString('base64'), image = Buffer.from('x'.repeat(10000)).toString('base64');
  const json = JSON.stringify({ id: 'v1_abc', status: 'completed',
    input: [{ type: 'text', text: 'a "prompt" \\ with escapes '.repeat(200000) }, { type: 'image', mime_type: 'image/png', data: reference }, [reference], { nested: { data: reference, b64_json: reference } }],
    steps: [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/png', data: image }, { type: 'text', text: 'input: done' }] }],
    usage: { total_output_tokens: 5 } });
  // The whole answer may hold 64 KB of images: the references alone are 12 MB, the prompt twice the envelope.
  const { body, images } = await scanImageResponse(streamOf(json), 65536, 65536, info => new Error(`too large ${JSON.stringify(info)}`), { take: () => assert.fail('asked for memory') });
  assert.deepEqual(body.input, [{ type: '', text: '' }, { type: '', mime_type: '', data: '' }, [''], { nested: { data: '', b64_json: '' } }]);
  assert.deepEqual([images.length, images[0].length, body.steps[0].content[0].data, body.steps[0].content[1].text], [1, 10000, '#0', 'input: done']);
  assert.deepEqual([body.id, body.status, body.usage], ['v1_abc', 'completed', { total_output_tokens: 5 }]);
  // Only the answer's own `input` is the request: the same name deeper down is read as before.
  const deep = await scanImageResponse(streamOf(JSON.stringify({ outputs: [{ input: 'kept', data: image }], input: 'a string too' })), 65536, 65536, info => new Error(JSON.stringify(info)));
  assert.deepEqual([deep.body.outputs[0].input, deep.body.outputs[0].data, deep.body.input, deep.images[0].length], ['kept', '#0', '', 10000]);
});
