import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { connectionProblem, runInputRecord, validateGraph, vectorizers } from '../graph.mjs';
import { runBoardTool, toolByName } from '../cloud/mcp-tools.mjs';
import { planReferences, referenceLimits, referenceProblem, sendsAsIs } from '../cloud/reference-prep.mjs';
import { hasSvgRoot, vectorizeBody, vectorizeCost, vectorizeInput, vectorizeInputOrigin, vectorizeRequest, vectorizeTimeout } from '../cloud/vectorize.mjs';
import { vectorizeRenderBytes } from '../cloud/room-memory.mjs';
import { rasterSvg } from '../cloud/svg-raster.mjs';
import { pngPixels } from '../cloud/png-frame.mjs';
import { fakeFalHandler } from '../scripts/fake-fal.mjs';

const image = { id: 'i', type: 'image', data: { asset: '11111111-1111-1111-1111-111111111111.png' }, position: { x: 0, y: 0 } };
const graph = { nodes: [image], edges: [], groups: [], runs: [] };
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect x="2" y="3" width="30" height="20" fill="#ff0000"/></svg>';
const bytesOf = value => new TextEncoder().encode(value);

test('Vectorize is image-only, has 1–10 inputs, and validates stored model and option overrides', () => {
  const node = { id: 'v', type: 'text', data: { text: '', task: 'vectorize' }, position: { x: 400, y: 0 } };
  const draft = { ...graph, nodes: [image, node], edges: [{ id: 'e', source: 'i', target: 'v' }] };
  assert.equal(vectorizeRequest(draft, 'v').vectorizer, 'recraft-pro');
  assert.equal(vectorizeRequest(draft, 'v').vectorizeStacking, 'hierarchical');
  assert.deepEqual(runInputRecord(draft, 'v').map(input => input.asset), [image.data.asset]);
  assert.match(connectionProblem({ id: 'p', type: 'text', data: { text: 'Prompt' } }, node), /images only/);
  assert.throws(() => vectorizeRequest({ ...draft, edges: [] }, 'v'), /Connect an image/);
  const added = Array.from({ length: 10 }, (_, index) => ({ ...image, id: `i${index}` }));
  const overflow = { ...draft, nodes: [...draft.nodes, ...added], edges: [...draft.edges, ...added.map(item => ({ id: item.id, source: item.id, target: 'v' }))] };
  assert.throws(() => vectorizeRequest(overflow, 'v'), /at most 10/);
  for (const [field, value] of [['task', 'vector'], ['vectorizer', 'unknown'], ['vectorizer', ['recraft']], ['vectorizeStacking', 'hierarchical'], ['vectorizeDetail', 'full'], ['generator', 'gpt-image']]) {
    const invalid = { ...node, data: { ...node.data, [field]: value } };
    assert.throws(() => validateGraph({ ...draft, nodes: [image, invalid] }), /Invalid|only generates images/);
  }
  assert.throws(() => validateGraph({ ...draft, nodes: [image, { ...node, data: { text: '', vectorizer: 'baidu' } }] }), /Invalid vectorizer/);
});

test('MCP creates, describes and updates Vectorize, retaining choices when switching models', () => {
  const call = (name, args, from = graph) => runBoardTool(toolByName.get(name), { graph: from, args, user: { email: 'artist@example.com' } });
  const added = call('add_vectorize_node', { imageIds: ['i'], vectorizer: 'recraft-pro', vectorizeStacking: 'cut_out' });
  const { nodeId } = added.result;
  assert.deepEqual(added.result.imageIds, ['i']);
  const node = call('get_node', { nodeId }, added.graph).result;
  const { createdAt, ...data } = node.data;
  assert.deepEqual(data, { text: '', task: 'vectorize', vectorizeStacking: 'cut_out' });
  const switched = call('update_node', { nodeId, vectorizer: 'ideogram', vectorizeDetail: 'simple' }, added.graph);
  assert.deepEqual(switched.result, { nodeId, vectorizer: 'ideogram', vectorizeDetail: 'simple', imageIds: ['i'] });
  const restored = call('update_node', { nodeId, vectorizer: 'recraft-pro' }, switched.graph);
  assert.equal(restored.result.vectorizeStacking, 'cut_out');
  assert.equal(restored.graph.nodes.find(item => item.id === nodeId).data.vectorizeDetail, 'simple');
  assert.throws(() => call('update_node', { nodeId: 'i', vectorizer: 'baidu' }), /Vectorize nodes only/);
  assert.throws(() => call('add_vectorize_node', { imageIds: [nodeId] }, restored.graph), /images only/);
});

test('Recraft and Baidu prepare strict input limits, with lossless first and enlargement when needed', () => {
  const limits = referenceLimits.vectorize, ideogram = referenceLimits.vectorizeIdeogram;
  const small = { size: { width: 256, height: 128 }, bytes: 42, format: 'png' };
  const [enlarge] = planReferences([small], limits);
  assert.deepEqual(enlarge.target, { width: 514, height: 257 });
  assert.equal(enlarge.transform.fit, 'contain');
  assert.equal(enlarge.format, 'image/png');
  assert.match(referenceProblem([small], [image], limits), /257 to 4095/);
  assert.equal(referenceProblem([small], [image], limits, { binding: true }), null);
  const big = { ...small, size: { width: 4096, height: 4096 }, bytes: 5_000_000 };
  const [reduce] = planReferences([big], limits);
  assert.ok(reduce.target.width * reduce.target.height < 16_000_000);
  assert.equal(reduce.transform.fit, 'scale-down');
  assert.equal(sendsAsIs(big, limits), false);
  assert.equal(sendsAsIs({ ...big, size: { width: 257, height: 257 }, bytes: 4_999_999 }, limits), true);
  assert.equal(planReferences([big], limits, { lossy: true })[0].format, 'image/webp');
  assert.equal(sendsAsIs({ ...big, bytes: 50_000_000 }, ideogram), true);
  assert.equal(sendsAsIs({ ...big, bytes: 50_000_001 }, ideogram), false);
  assert.match(referenceProblem([{ ...small, size: { width: 6000, height: 100 } }], [image], limits, { binding: true }), /aspect ratio/);
});

test('each fal endpoint accepts only the selected options and the local fake serves an SVG', async t => {
  const handler = fakeFalHandler({ delay: 0 });
  t.mock.method(console, 'log', () => {});
  const fetchFake = async (url, body, expectedStatus = 200) => {
    const req = Object.assign(Readable.from(body ? Readable.fromWeb(body) : []), { method: body ? 'POST' : 'GET', url: new URL(url, 'http://localhost').pathname, headers: { host: 'localhost', authorization: 'Key fake' } });
    let status, output;
    await handler(req, { writeHead: code => { status = code; }, end: value => { output = value; } });
    assert.equal(status, expectedStatus);
    return output;
  };
  const expected = { recraft: {}, 'recraft-pro': { shape_stacking: 'cut_out' }, ideogram: { mode: 'simple' }, baidu: { max_tokens: 30720 } };
  for (const [vectorizer, model] of Object.entries(vectorizers)) {
    const request = { vectorizer, model, vectorizeStacking: 'cut_out', vectorizeDetail: 'simple' };
    const prefix = 'data:image/png;base64,';
    const input = vectorizeInput(request, prefix);
    assert.deepEqual(input, { image_url: prefix, ...expected[vectorizer] });
    const chunks = [Uint8Array.of(1), Uint8Array.of(2), Uint8Array.of(3, 4, 5), Uint8Array.of(6, 7)];
    const stream = () => Readable.toWeb(Readable.from(chunks));
    const submitted = await new Response(vectorizeBody(input, stream(), 7)).json();
    assert.deepEqual(submitted, { image_url: prefix + 'AQIDBAUGBw==', ...expected[vectorizer] });
    let body = vectorizeBody(input, stream(), 7);
    if (vectorizer === 'ideogram') {
      await fetchFake(model.endpoint, body, 422);
      body = new Response(JSON.stringify(vectorizeInput(request, 'https://board.example/input.png?token=short-lived'))).body;
    }
    const queue = JSON.parse(await fetchFake(model.endpoint, body));
    const result = JSON.parse(await fetchFake(queue.response_url));
    assert.ok(hasSvgRoot(await fetchFake((result.image || result.images[0]).url)));
    assert.equal(vectorizeCost(request, result), vectorizer === 'baidu' ? .064 : model.usd);
    if (vectorizer === 'baidu') {
      assert.equal(vectorizeCost(request), 3.072);
      assert.equal(vectorizeCost(request, { output_tokens: 0 }), 0);
    }
  }
});

test('Ideogram requires HTTPS for real fal and accepts a loopback stand with fake fal', () => {
  assert.equal(vectorizeInputOrigin('https://board.example'), 'https://board.example');
  assert.equal(vectorizeInputOrigin('http://localhost:8787'), null);
  assert.equal(vectorizeInputOrigin('http://localhost:8787', 'http://127.0.0.1:8790'), 'http://localhost:8787');
  assert.equal(vectorizeInputOrigin('http://board.example', 'http://127.0.0.1:8790'), null);
});

const compile = async () => WebAssembly.compile(await readFile(new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm'))));

test('SVG preamble validation and resvg PNG preserve size, aspect and alpha', async () => {
  const withPreamble = bytesOf(`\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!-- exported --> <!-- second comment -->\n${svg}`);
  assert.ok(hasSvgRoot(withPreamble));
  for (const markup of ['<html><svg/>', '<svgish/>', '<!-- <svg/>', '<!DOCTYPE svg><svg/>', 'iVBORw0KGgo=']) assert.equal(hasSvgRoot(bytesOf(markup)), false);
  const preview = await rasterSvg(withPreamble, { width: 48, height: 96 }, { module: await compile() });
  assert.deepEqual(preview.pixels, { width: 48, height: 36 });
  const png = await pngPixels(preview.bytes);
  assert.deepEqual([...png.data.subarray(0, 4)], [0, 0, 0, 0]);
  assert.deepEqual([...png.data.subarray((8 * png.width + 8) * 4, (8 * png.width + 9) * 4)], [255, 0, 0, 255]);
  await assert.rejects(() => rasterSvg(bytesOf('<svg broken\n'), { width: 96, height: 72 }));
});

test('Two consecutive previews use separate collectible Wasm instances and linear memories', async () => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc'), instantiate = WebAssembly.instantiate, refs = [];
  WebAssembly.instantiate = async (module, imports) => {
    assert.ok(module instanceof WebAssembly.Module);
    const instance = await instantiate(module, imports);
    refs.push({ instance: new WeakRef(instance), memory: new WeakRef(instance.exports.memory) });
    return instance;
  };
  let preview;
  try {
    await rasterSvg(bytesOf(svg), { width: 64, height: 48 });
    preview = await rasterSvg(bytesOf(svg), { width: 96, height: 72 });
  } finally { WebAssembly.instantiate = instantiate; }
  assert.equal(refs.length, 2);
  assert.ok(refs[0].instance.deref());
  assert.ok(refs[1].instance.deref());
  assert.notEqual(refs[0].instance.deref(), refs[1].instance.deref());
  assert.notEqual(refs[0].memory.deref(), refs[1].memory.deref());
  for (let turn = 0; turn < 3; turn++) { await setImmediate(); gc(); }
  for (const { instance, memory } of refs) {
    assert.equal(instance.deref(), undefined);
    assert.equal(memory.deref(), undefined);
  }
  assert.equal(preview.bytes[0], 137);
});

test('Vectorize render reservations cover measured Wasm peaks, input SVG and output PNG', async t => {
  const source = { width: 4096, height: 3072 }, instantiate = WebAssembly.instantiate;
  let memory;
  WebAssembly.instantiate = async (...args) => {
    const instance = await instantiate(...args);
    memory = instance.exports.memory;
    return instance;
  };
  try {
    for (const count of [500, 3000, 12000]) {
      const paths = Array.from({ length: count }, (_, i) => {
        const x = (i * 43) % 4020, y = (i * 67) % 3030, color = (i * 31237 % 0xffffff).toString(16).padStart(6, '0');
        return `<path fill="#${color}" opacity=".72" d="M${x} ${y}q13 -27 43 2t-14 32z"/>`;
      }).join('');
      const complex = bytesOf(`<svg xmlns="http://www.w3.org/2000/svg" width="4096" height="3072"><defs><linearGradient id="g"><stop stop-color="#f44"/><stop offset="1" stop-color="#55f"/></linearGradient></defs><rect x="24" y="24" width="4000" height="3000" fill="url(#g)"/>${paths}</svg>`);
      const peaks = [];
      for (const maxSide of [1024, 2048]) {
        const preview = await rasterSvg(complex, source, { maxSide });
        assert.deepEqual(preview.pixels, { width: maxSide, height: maxSide * 3 / 4 });
        // WebAssembly.Memory grows monotonically, so its ending byte length is also its peak.
        const peak = memory.buffer.byteLength;
        assert.ok(vectorizeRenderBytes(complex.length, source, maxSide) >= peak + complex.length + preview.bytes.length);
        peaks.push((peak / 2 ** 20).toFixed(2));
        memory = undefined;
      }
      t.diagnostic(`${count} paths (${complex.length} SVG bytes), Wasm MiB at 1024/2048 px: ${peaks.join(' / ')}`);
    }
  } finally { WebAssembly.instantiate = instantiate; }
});

test('Baidu gets the full 14-minute Vectorize run cap even with a single input', () => {
  for (const count of [1, 2, 10]) assert.equal(vectorizeTimeout('baidu', count), 14 * 60_000);
  assert.equal(vectorizeTimeout('recraft-pro', 1), 5 * 60_000);
  assert.equal(vectorizeTimeout('ideogram', 10), 14 * 60_000);
});
