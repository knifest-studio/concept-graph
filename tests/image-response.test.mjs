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
