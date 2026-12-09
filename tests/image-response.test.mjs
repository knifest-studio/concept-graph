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
