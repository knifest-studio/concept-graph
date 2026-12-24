import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateGraph, runInputs, collectInputs, modelerOf, model3dModels, modelNames, duplicateNodes } from '../graph.mjs';
import { cubeGlb } from './fixtures/cube-glb.mjs';
import { glbLength, validateFbx, validateGlb, maxModelBytes } from '../src/model-assets.mjs';
import { falModel3d, model3dPoster, storeGeneratedModel, storeModelGlb } from '../cloud/model3d.mjs';
import { model3dInput, model3dNames, resolveModel3d } from '../src/model3d-generation.mjs';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { falQueue } from '../cloud/fal-queue.mjs';
import { falUpscale } from '../cloud/upscale.mjs';
import { imageAssets } from '../src/image-edits.mjs';
import { runBoardTool, toolByName, checkArgs } from '../cloud/mcp-tools.mjs';
import { placeRunOutput } from '../src/run-outputs.mjs';
import { selectedGraph, readNodeClipboard, cloneSelection } from '../src/clipboard.mjs';
import { runPlaceholders } from '../src/run-placeholders.mjs';
import { directInputCounts } from '../src/onboarding.mjs';
import { createCanvasThumbnail } from '../src/canvas-thumbnails.mjs';
import { freshOutputNodes, slideshowState } from '../src/canvas.mjs';
import { boardStats } from '../cloud/board-stats.mjs';
import { generationRows } from '../src/generation-tray.mjs';
import { blockedMediaSelector } from '../src/analytics-privacy.mjs';
import * as Y from 'yjs';
import { applyLocalGraph } from '../src/cloud-sync.mjs';
import { nanoState } from '../src/generator.mjs';
import { setLanguage, t as translate } from '../src/i18n.mjs';

const image = '11111111-1111-1111-1111-111111111111.png', asset = '22222222-2222-2222-2222-222222222222.glb';
const fixtureFbx = () => readFile(new URL('./fixtures/quad-cube.fbx', import.meta.url));
const fbxAsset = asset.replace(/glb$/, 'fbx');
const poster = '33333333-3333-3333-3333-333333333333.png';
const node = (id, type, data) => ({ id, type, position: { x: 0, y: 0 }, data });
const model = () => node('model', 'model', { asset, poster, name: 'Cube 3D' });
const graph = (count = 1, modeler) => ({ nodes: [node('g', 'text', { text: '', task: 'model3d', ...(modeler ? { modeler } : {}) }), ...Array.from({ length: count }, (_, i) => node('i' + i, 'image', { asset: image, caption: 'Cube' }))], edges: Array.from({ length: count }, (_, i) => ({ id: 'e' + i, source: 'i' + i, target: 'g' })), groups: [], runs: [], revision: 0 });

test('3D readiness blocks separate access and quota failures with translated reasons', () => {
  const status = { configured: true, allowed: true, dailyUsd: 50, spentTodayUsd: 1, monthlyUsd: 50, teamSpentUsd: .375 };
  assert.equal(nanoState(status, 'model3d').ready, true);
  const denied = nanoState({ configured: true, allowed: false }, 'model3d');
  assert.equal(denied.ready, false); assert.equal(denied.note, '3D generation isn’t available for your account. Ask a site admin for access.');
  assert.match(nanoState({ configured: false, allowed: true }, 'model3d').note, /3D generation isn’t set up/);
  assert.equal(nanoState({ ...status, spentTodayUsd: 50 }, 'model3d').ready, false);
  assert.equal(nanoState({ ...status, teamSpentUsd: 50 }, 'model3d').ready, false);
  setLanguage('uk');
  try {
    assert.match(nanoState({ configured: true, allowed: false }, 'model3d').note, /Генерація 3D недоступна/);
    assert.equal(translate('3D models for {name}', { name: 'Lead' }), '3D-моделі для Lead');
  } finally { setLanguage('en'); }
});

test('3D task validates modelers and one to four direct images; models are excluded from every prompt reference', () => {
  for (const modeler of Object.keys(model3dModels)) {
    const g = graph(4, modeler); assert.equal(validateGraph(g), g); assert.equal(runInputs(g, 'g').images.length, 4); assert.equal(collectInputs(g, 'g').task, 'model3d'); assert.ok(modelNames[model3dModels[modeler]]);
  }
  assert.equal(modelerOf(graph().nodes[0]), 'hunyuan');
  assert.throws(() => runInputs(graph(0), 'g'), /Connect an image/); assert.throws(() => runInputs(graph(5), 'g'), /at most 4/);
  assert.throws(() => validateGraph(graph(1, 'unknown')), /modeler/);
  const g = graph(); g.nodes.push(model()); g.edges.push({ id: 'mg', source: 'model', target: 'g' });
  assert.deepEqual(runInputs(g, 'g').images.map(i => i.asset), [image]);
  for (const task of ['describe', 'upscale', undefined]) {
    g.nodes[0].data = { text: 'A cube', ...(task ? { task } : {}) }; assert.deepEqual(runInputs(g, 'g').images.map(i => i.asset), [image]);
  }
  assert.equal(directInputCounts(g).get('g').images, 1); assert.equal(directInputCounts(g).get('g').text, 0);
  g.nodes[0].data = { text: '', generator: 'gpt-image', task: 'model3d' }; assert.throws(() => validateGraph(g), /GPT Image only/);
});

test('model assets, posters and names validate independently, and clipboard/duplicate keep both files', () => {
  const g = { nodes: [model()], edges: [], groups: [] }; validateGraph(g);
  assert.deepEqual(imageAssets(g.nodes[0]), [asset, poster]);
  for (const change of [{ asset: image }, { poster: asset }, { name: '' }, { name: 3 }]) { const copy = structuredClone(g); Object.assign(copy.nodes[0].data, change); assert.throws(() => validateGraph(copy)); }
  assert.throws(() => validateGraph({ nodes: [node('i', 'image', { asset })], edges: [] }), /Invalid image asset/);
  assert.throws(() => validateGraph({ nodes: [node('t', 'text', { text: '', template: { name: 'Wrong', instructions: '', assets: [asset] } })], edges: [] }), /template/);
  const copy = duplicateNodes(g, ['model']); assert.deepEqual(copy.nodes[0].data.asset, asset); assert.equal(copy.nodes[0].data.poster, poster);
  const clip = readNodeClipboard(JSON.stringify(selectedGraph([{ ...model(), selected: true }], [])));
  assert.equal(cloneSelection(clip).nodes[0].data.asset, asset); assert.equal(cloneSelection(clip).nodes[0].data.poster, poster);
});

test('model facts are optional, bounded and survive copies without changing generation time', () => {
  const facts = { modeler: 'hunyuan', source: { nodeId: 'i0', name: 'Cube' }, bytes: cubeGlb().length, usd: .375, createdAt: '2026-11-14T10:00:00Z', author: { name: 'Lead' } };
  const g = graph(); g.nodes.push({ ...model(), data: { ...model().data, ...facts } }); validateGraph(g);
  for (const key of ['modeler', 'source', 'bytes', 'usd']) { const old = structuredClone(g); delete old.nodes.at(-1).data[key]; validateGraph(old); }
  for (const change of [
    { uploaded: 'true' }, { uploaded: 1 }, { uploaded: null }, { fileName: 3 }, { fileName: '' }, { fileName: 'x'.repeat(1001) }, { modeler: 'unknown' }, { modeler: 3 }, { modeler: null }, { bytes: 19 }, { bytes: 1.5 }, { bytes: '100' }, { bytes: maxModelBytes + 1 }, { bytes: Infinity },
    { usd: -1 }, { usd: NaN }, { usd: Infinity }, { usd: '0.375' }, { usd: 1001 }, { usd: null },
    ...[null, [], {}, { nodeId: 'i0' }, { nodeId: 3, name: 'Cube' }, { nodeId: '', name: 'Cube' }, { nodeId: 'x'.repeat(121), name: 'Cube' }, { nodeId: 'i0', name: ' ' }, { nodeId: 'i0', name: 'x'.repeat(121) }, { nodeId: 'i0', name: 'Cube', extra: true }].map(source => ({ source })),
  ]) { const bad = structuredClone(g); Object.assign(bad.nodes.at(-1).data, change); assert.throws(() => validateGraph(bad), /Invalid/); }
  const copied = duplicateNodes(g, ['model', 'i0'], { ids: new Map([['model', 'copy-model'], ['i0', 'copy-image']]) });
  assert.deepEqual(copied.nodes[0].data, { ...g.nodes.at(-1).data, source: { ...facts.source, nodeId: 'copy-image' } });
  const clip = readNodeClipboard(JSON.stringify(selectedGraph([{ ...g.nodes.at(-1), selected: true }], [])));
  assert.deepEqual(cloneSelection(clip).nodes[0].data, g.nodes.at(-1).data);
});

test('3D settings validate and copying remaps multiview roles for the copied input IDs', () => {
  const g = graph(2, 'tripo');
  Object.assign(g.nodes[0].data, { meshInputs: 'views', meshCount: 4, meshViews: { i0: 'back', i1: 'front' } });
  const meshSettings = { version: 'h3.1', texture: 'none', pbr: false, geometry: 'detailed', quad: true, faces: 1000, views: 2, seed: 0 };
  g.nodes.push(node('fbx', 'model', { asset: fbxAsset, name: 'Quad', meshSettings }));
  validateGraph(g);
  for (const change of [{ meshCount: 3 }, { meshVersion: ['p2'] }, { meshViews: { i0: 'side' } }, { meshInputs: 'single' }, { meshFaces: 0 }]) {
    const bad = structuredClone(g); Object.assign(bad.nodes[0].data, change); assert.throws(() => validateGraph(bad), /Invalid .*3D/);
  }
  for (const change of [{ version: 'h3.5' }, { texture: '8k' }, { pbr: 0 }, { geometry: 'high' }, { quad: 'true' }, { faces: 5000001 }, { views: 1 }, { seed: 65536 }, { extra: 1 }]) {
    const bad = structuredClone(g); Object.assign(bad.nodes.at(-1).data.meshSettings, change); assert.throws(() => validateGraph(bad), /Invalid 3D mesh settings/);
  }
  const copy = duplicateNodes(g, ['g', 'i0'], { ids: new Map([['g', 'copy'], ['i0', 'new-image']]) });
  assert.deepEqual(copy.nodes.find(node => node.id === 'copy').data.meshViews, { 'new-image': 'back', i1: 'front' });
  const clip = readNodeClipboard(JSON.stringify(selectedGraph(g.nodes.slice(0, 3).map(node => ({ ...node, selected: true })), g.edges)));
  const paste = cloneSelection(clip), prompt = paste.nodes.find(node => node.type === 'text');
  assert.deepEqual(prompt.data.meshViews, Object.fromEntries(paste.nodes.filter(node => node.type === 'image').map((node, index) => [node.id, index ? 'front' : 'back'])));
});

test('GLB validation rejects magic, version, declared length and oversize, and fixture has a real cube mesh', () => {
  const bytes = cubeGlb(); assert.equal(validateGlb(bytes), bytes); assert.equal(glbLength(bytes), bytes.length);
  const document = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + new DataView(bytes.buffer).getUint32(12, true))));
  assert.equal(document.accessors[1].count, 36); assert.equal(document.materials.length, 1);
  const bad = change => { const value = bytes.slice(); change(value, new DataView(value.buffer)); return value; };
  assert.throws(() => validateGlb(bad(b => b[0] = 0)), /magic/); assert.throws(() => validateGlb(bad((b,v) => v.setUint32(4, 1, true))), /version/);
  assert.throws(() => validateGlb(bad((b,v) => v.setUint32(8, b.length + 1, true))), /length/);
  assert.throws(() => validateGlb(bad((b,v) => v.setUint32(8, maxModelBytes + 1, true))), /80 MB/);
});

const queue = 'https://queue.fal.run/requests/test', url = 'https://media.example/cube.glb';
function fakeFetch(result, { status = 200, error, onCall = () => {} } = {}) {
  return async (address, init = {}) => {
    onCall(String(address), init);
    if (init.method === 'POST') return Response.json(status === 200 ? { status_url: queue + '/status', response_url: queue, cancel_url: queue + '/cancel' } : { detail: error || 'Bad image' }, { status });
    if (address === queue + '/status/stream') return new Response('data: {"status":"IN_QUEUE","queue_position":0}\n\ndata: {"status":"COMPLETED"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    if (address === queue + '/status') return Response.json({ status: 'COMPLETED' });
    if (address === queue) return Response.json(result);
    if (String(address).endsWith('.glb')) return new Response(cubeGlb());
    if (String(address).endsWith('.png')) return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ioAAAAASUVORK5CYII=', 'base64'));
    throw new Error('Unexpected URL: ' + address);
  };
}
const resolve = (modeler, options = {}) => resolveModel3d({ data: { modeler, ...options } }, [{ nodeId: 'i' }]);
test('fal uses the resolved endpoints and selects the preferred Tripo asset and poster', async () => {
  const uri = 'data:image/png;base64,AQID', thumbnail = 'https://media.example/thumb.png', fbx = 'https://media.example/cube.fbx';
  for (const modeler of Object.keys(model3dModels)) {
    const resolved = resolve(modeler), calls = [], shape = ['tripo', 'tripoSmart'].includes(modeler) ? { model_urls: { glb: { url }, fbx: { url: fbx } }, model_mesh: { url: fbx }, rendered_image: { url: thumbnail } }
      : modeler === 'rodin' ? { model_mesh: { url } } : { model_glb: { url }, thumbnail: { url: thumbnail } };
    let queued = 0;
    const input = model3dInput(resolved, [uri]);
    const result = await falModel3d({ key: 'secret', resolved, input, onQueued: () => queued++, fetcher: fakeFetch(shape, { onCall: (url, init) => calls.push({ url, init }) }) });
    assert.deepEqual(result, { url, ...(modeler === 'rodin' ? {} : { thumbnail }) }); assert.equal(queued, 1);
    assert.equal(calls[0].url, 'https://queue.fal.run/' + model3dModels[modeler]);
    assert.deepEqual(JSON.parse(calls[0].init.body), input);
    assert.ok(calls.every(call => call.init.headers.Authorization === 'Key secret' && call.init.redirect === 'manual'));
  }
  const quad = resolve('tripo', { meshQuad: true });
  assert.deepEqual(await falModel3d({ resolved: quad, fetcher: fakeFetch({ model_mesh: { url }, model_urls: { fbx: { url: fbx } }, rendered_image: { url: thumbnail } }) }), { url: fbx, thumbnail });
  assert.deepEqual(await falModel3d({ resolved: quad, fetcher: fakeFetch({ model_mesh: { url: fbx } }) }), { url: fbx });
  assert.equal((await model3dPoster(thumbnail, { fetcher: fakeFetch({}) })).format, 'png');
  await assert.rejects(falModel3d({ resolved: quad, fetcher: fakeFetch({ model_mesh: { url }, rendered_image: { url: 'file:///secret' } }) }), /unreadable/);
  // Existing upscale still returns the downloaded image, with no key on the result download.
  const calls = [];
  assert.equal((await falUpscale({ key: 'secret', model: 'fal-ai/topaz/upscale/image', input: {}, fetcher: fakeFetch({ image: { url: 'https://media.example/out.png' } }, { onCall: (url, init) => calls.push({ url, init }) }) })).format, 'png');
  assert.equal(calls.at(-1).init.headers, undefined);
});

test('queue errors, unsafe hosts and result URLs fail without exposing the key; abort cancels the accepted job', async () => {
  for (const status of [400, 401, 402, 403, 422, 429, 500]) await assert.rejects(falModel3d({ key: 'secret', resolved: resolve('hunyuan'), input: {}, fetcher: fakeFetch({}, { status }) }), /fal.ai|3D generator/);
  for (const result of [{}, { model_glb: { url: 'http://evil.example/cube.glb' } }, { model_glb: { url }, thumbnail: { url: 'file:///secret' } }]) await assert.rejects(falModel3d({ resolved: resolve('hunyuan'), fetcher: fakeFetch(result) }), /unreadable/);
  const calls = [];
  await assert.rejects(falQueue({ key: 'secret', endpoint: 'https://evil.example', model: 'test', input: {}, fetcher: async (url, init) => { calls.push(url); return Response.json({ status_url: 'https://evil.example/status', response_url: 'https://evil.example/result' }); } }), /unreadable/);
  assert.deepEqual(calls, ['https://queue.fal.run/test']);
  const controller = new AbortController(), cancelled = [];
  await assert.rejects(falQueue({ key: 'secret', model: 'test', input: {}, signal: controller.signal, onQueued: () => controller.abort(), fetcher: async (url, init) => {
    if (init.method === 'PUT') { cancelled.push(url); return Response.json({}); }
    return Response.json({ status_url: queue + '/status', response_url: queue, cancel_url: queue + '/cancel' });
  } }), /abort/i);
  assert.deepEqual(cancelled, [queue + '/cancel']);
  const endpoint = 'http://127.0.0.1:8790', local = endpoint + '/model.glb';
  assert.equal((await falModel3d({ endpoint, resolved: resolve('trellis'), fetcher: async (url, init) => init.method === 'POST' ? Response.json({ status_url: endpoint + '/status', response_url: endpoint + '/result' }) : url.endsWith('/status') ? Response.json({ status: 'COMPLETED' }) : Response.json({ model_glb: { url: local } }) })).url, local);
});

test('a status stream that ends early costs one status check and a reopen, not a poll every few seconds', async () => {
  const calls = [];
  let streams = 0;
  const result = await falQueue({ key: 'secret', model: 'test', input: {}, fetcher: async (url, init = {}) => {
    calls.push(String(url));
    if (init.method === 'POST') return Response.json({ status_url: queue + '/status', response_url: queue });
    if (url === queue + '/status/stream') return new Response(++streams === 1 ? 'data: {"status":"IN_PROGRESS"}\r\n\r\n' : 'event: x\ndata: {"status":\n\ndata: {"status":"COMPLETED"}\n\n');
    if (url === queue + '/status') return Response.json({ status: 'IN_PROGRESS' });
    if (url === queue) return Response.json({ ok: true });
    throw new Error('Unexpected URL: ' + url);
  } });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(calls.slice(1), [queue + '/status/stream', queue + '/status', queue + '/status/stream', queue]);
});

function bucket() {
  const writes = [], parts = [], state = { complete: false, aborted: false };
  return { writes, parts, state, async put(key, bytes, metadata) { writes.push({ key, bytes: bytes.slice(), metadata }); }, async createMultipartUpload() { return {
    async uploadPart(partNumber, bytes) { parts.push(bytes.length); return { partNumber, etag: 'part-' + partNumber }; }, async complete() { state.complete = true; }, async abort() { state.aborted = true; }
  }; } };
}
test('R2 stores small valid GLB with its type and streams large GLBs in bounded parts; invalid streams never complete', async () => {
  const bytes = cubeGlb(), small = bucket(); assert.equal(await storeModelGlb(new Response(bytes), small, asset), bytes.length);
  assert.equal(small.writes[0].metadata.httpMetadata.contentType, 'model/gltf-binary'); assert.deepEqual(small.writes[0].bytes, bytes);
  for (const value of [new Uint8Array(12), bytes.subarray(0, bytes.length - 1)]) { const files = bucket(); await assert.rejects(storeModelGlb(new Response(value), files, asset), /GLB/); assert.equal(files.writes.length, 0); }
  const files = bucket(); await assert.rejects(storeModelGlb(new Response(bytes, { headers: { 'Content-Length': String(maxModelBytes + 1) } }), files, asset), /80 MB/); assert.equal(files.writes.length, 0);
  const length = 11 * 1024 * 1024, header = bytes.slice(0, 12); new DataView(header.buffer).setUint32(8, length, true);
  const response = (extra, prefix = header) => { let sent = 0; return new Response(new ReadableStream({ pull(controller) { if (sent >= length + extra) { controller.close(); return; } const chunk = new Uint8Array(Math.min(64 * 1024, length + extra - sent)); if (!sent) chunk.set(prefix); sent += chunk.length; controller.enqueue(chunk); } })); };
  const large = bucket(); assert.equal(await storeModelGlb(response(0), large, asset), length); assert.equal(large.state.complete, true); assert.deepEqual(large.parts, [5*1024*1024, 5*1024*1024, 1024*1024]);
  const bad = bucket(); await assert.rejects(storeModelGlb(response(-1), bad, asset), /length/); assert.equal(bad.state.aborted, true); assert.equal(bad.state.complete, false);
  const fbx = bucket();
  assert.deepEqual(await storeGeneratedModel(response(0, await fixtureFbx()), fbx, asset.slice(0, -4)), { asset: fbxAsset, bytes: length });
  assert.deepEqual(fbx.parts, large.parts); assert.equal(fbx.state.complete, true);
  const aborted = bucket(), controller = new AbortController(); controller.abort(); await assert.rejects(storeModelGlb(new Response(bytes), aborted, asset, controller.signal), /abort/i); assert.equal(aborted.writes.length, 0);
});

test('generated assets sniff split GLB and ASCII/binary FBX headers; the ASCII quad fixture parses headless', async () => {
  const fbx = await fixtureFbx();
  const scene = new FBXLoader().parse(fbx.buffer.slice(fbx.byteOffset, fbx.byteOffset + fbx.byteLength), '');
  const polygons = /PolygonVertexIndex: \*24 \{\s*a: ([\d,-]+)/.exec(fbx.toString())[1].split(',').map(Number);
  assert.deepEqual(polygons.flatMap((index, offset) => index < 0 ? [offset] : []), [3, 7, 11, 15, 19, 23]);
  const mesh = scene.children.find(item => item.isMesh);
  assert.equal(mesh.geometry.attributes.position.count, 36);
  const stem = asset.slice(0, -4);
  for (const [data, extension, mime] of [[fbx, 'fbx', 'application/octet-stream'], [Buffer.from('Kaydara FBX Binary  \0\x1a\0fixture'), 'fbx', 'application/octet-stream'], [cubeGlb(), 'glb', 'model/gltf-binary']]) {
    const files = bucket(), body = new ReadableStream({ start(controller) { for (const chunk of [data.subarray(0, 3), data.subarray(3, 12), data.subarray(12)]) controller.enqueue(chunk); controller.close(); } });
    const stored = await storeGeneratedModel(new Response(body), files, stem);
    assert.deepEqual(stored, { asset: `${stem}.${extension}`, bytes: data.length });
    assert.deepEqual(Buffer.from(files.writes[0].bytes), Buffer.from(data)); assert.equal(files.writes[0].metadata.httpMetadata.contentType, mime);
  }
  await assert.rejects(storeGeneratedModel(new Response(new Uint8Array(30)), bucket(), stem), /GLB or FBX magic/);
  await assert.rejects(storeModelGlb(new Response(fbx), bucket(), asset), /GLB magic/);
  assert.deepEqual(await createCanvasThumbnail('/assets/' + fbxAsset), { src: '' });
});

test('3D placement, history, placeholders, plain groups, covers and undo preserve model identity and posters', async () => {
  const before = graph(2), run = { id: 'r', nodeId: 'g', task: 'model3d', provider: 'nano-banana', status: 'running', startedAt: new Date().toISOString() };
  assert.equal(runPlaceholders(before, [run], 'page-1').nodes.length, 2);
  const first = placeRunOutput(before, { runId: 'r', nodeId: 'g', run, output: { index: 0 }, asset, model: { name: 'Cube 3D', poster } });
  const second = placeRunOutput(first, { runId: 'r', nodeId: 'g', run: first.runs[0], output: { index: 1 }, asset, model: { name: 'Cube 3D', poster } });
  assert.deepEqual(second.nodes.filter(n => n.type === 'model').map(n => n.data.name), ['Cube 3D', 'Cube 3D 2']); assert.equal(second.groups[0].slideshow, false);
  assert.equal(slideshowState({ ...second.groups[0], slideshow: true }, new Map(second.nodes.map(n => [n.id, n]))).images.length, 0);
  assert.equal(runPlaceholders(second, second.runs, 'page-1').nodes.length, 0); validateGraph(second);
  assert.equal(freshOutputNodes(second.nodes, { nodes: before.nodes, capturedAt: '' }, second.runs).length, 2);
  const doc = new Y.Doc(); applyLocalGraph(doc, second, { nodes: [], edges: [], groups: [], runs: [] });
  assert.ok(boardStats(doc).covers.includes(poster)); assert.equal(boardStats(doc).imageCount, 4); doc.destroy();
  let fetches = 0; assert.deepEqual(await createCanvasThumbnail('/assets/' + asset, { fetchImage: () => { fetches++; } }), { src: '' }); assert.equal(fetches, 0);
  assert.match(blockedMediaSelector, /model-viewer/);
  assert.match(generationRows([run])[0].status, /Generating 3D/);
});

test('MCP adds one 3D generator connected only to image nodes and describes model assets/posters', () => {
  const tool = toolByName.get('add_model3d_node'), g = graph(1), generated = model();
  Object.assign(generated.data, { modeler: 'rodin', source: { nodeId: 'i0', name: 'Cube' }, bytes: cubeGlb().length, usd: .4 }); g.nodes.push(generated);
  const args = { boardId: '11111111-1111-1111-1111-111111111111', imageIds: ['i0'] }; checkArgs(args, tool.inputSchema);
  const ctx = { graph: g, args, prepared: { fal: true }, templates: [], user: { name: 'Lead' } };
  const { graph: next, result } = runBoardTool(tool, ctx); assert.equal(next.nodes.find(n => n.id === result.nodeId).data.modeler, 'tripo'); assert.ok(next.edges.some(e => e.source === 'i0' && e.target === result.nodeId));
  assert.throws(() => runBoardTool(tool, { ...ctx, prepared: { fal: false } }), /fal.ai key/);
  assert.throws(() => runBoardTool(tool, { ...ctx, args: { imageIds: ['model'] } }), /image nodes/);
  const shown = runBoardTool(toolByName.get('get_board'), { ...ctx, args: {} }).result.nodes.find(n => n.type === 'model'); assert.equal(shown.data.asset, asset); assert.equal(shown.data.poster, poster);
  assert.deepEqual(shown.data, generated.data);
  checkArgs({ boardId: args.boardId, nodeId: 'model' }, toolByName.get('get_image').inputSchema);
  checkArgs({ boardId: args.boardId, assets: [fbxAsset] }, toolByName.get('get_file_links').inputSchema);
  assert.throws(() => checkArgs({ assets: [fbxAsset] }, toolByName.get('get_file_links').inputSchema), /boardId is required/);
  const settings = { version: 'p1', texture: 'none', pbr: false, geometry: 'detailed', quad: true, faces: 500, count: 2, inputs: 'separate', views: { i0: 'front' } };
  const smart = { ...args, modeler: 'tripoSmart', settings };
  checkArgs(smart, tool.inputSchema);
  const added = runBoardTool(tool, { ...ctx, args: smart });
  const shownPrompt = runBoardTool(toolByName.get('get_board'), { ...ctx, graph: added.graph, args: {} }).result.nodes.find(node => node.id === added.result.nodeId);
  assert.deepEqual(shownPrompt.data, { text: '', task: 'model3d', modeler: 'tripoSmart', meshVersion: 'p1', meshTexture: 'none', meshPbr: false, meshGeometry: 'detailed', meshQuad: true, meshFaces: 500, meshCount: 2, meshViews: { i0: 'front' }, createdAt: shownPrompt.data.createdAt });
  for (const invalid of [{ count: 3 }, { views: { i0: 'top' } }]) assert.throws(() => checkArgs({ ...args, settings: invalid }, tool.inputSchema), /invalid|valid number/);
  assert.throws(() => runBoardTool(tool, { ...ctx, args: { ...args, settings: { views: { other: 'front' } } } }), /connected image nodes/);
});

test('new viewer code parses without installing packages and package versions stay pinned', async () => {
  const { transform } = await import('esbuild');
  for (const path of ['src/main.jsx', 'src/ModelNode.jsx', 'src/NodeContextMenu.jsx']) await transform(await readFile(new URL('../' + path, import.meta.url), 'utf8'), { loader: 'jsx', format: 'esm' });
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['@google/model-viewer'], '4.4.0'); assert.equal(pkg.dependencies.three, '0.183.2');
});

test('fake fal queue serves every documented shape and supports pending/cancel without opening a port', async t => {
  const { fakeFalHandler } = await import('../scripts/fake-fal.mjs'), { Readable } = await import('node:stream');
  const log = t.mock.method(console, 'log', () => {});
  const handler = fakeFalHandler({ delay: 60 }), origin = 'http://127.0.0.1:8790';
  const call = async (url, method = 'GET', input) => {
    const request = Readable.from(input ? [Buffer.from(JSON.stringify(input))] : []); Object.assign(request, { url, method, headers: { host: '127.0.0.1:8790', authorization: 'Key fake' } });
    let body, status, headers;
    await handler(request, { writeHead: (s, h) => { status = s; headers = h; }, end: bytes => { body = bytes; } });
    return { status, headers, body, json: () => JSON.parse(body) };
  };
  for (const model of ['fal-ai/topaz/upscale/image', 'fal-ai/seedvr/upscale/image', ...Object.keys(model3dNames).filter(model => !/^(tripo|meshy-api)\//.test(model))]) {
    const tripo = model.startsWith('tripo3d/'), quad = tripo && !model.includes('/p1/'), image = 'data:image/png;base64,AQID';
    const input = model.includes('multiview') ? { image_urls: [image, '', image], quad } : { image_url: image, ...(quad ? { quad } : {}) };
    const queued = (await call('/' + model, 'POST', input)).json();
    assert.ok(log.mock.calls.at(-1).arguments[0].endsWith(JSON.stringify(input)));
    assert.equal((await call(queued.status_url.slice(origin.length))).json().status, 'IN_PROGRESS');
    await new Promise(resolve => setTimeout(resolve, 65));
    assert.equal((await call(queued.status_url.slice(origin.length))).json().status, 'COMPLETED');
    const result = (await call(queued.response_url.slice(origin.length))).json();
    assert.ok(result[model.includes('upscale') ? 'image' : (tripo || model === model3dModels.rodin) ? 'model_mesh' : 'model_glb'].url);
    assert.equal(!!result.thumbnail, model === model3dModels.hunyuan);
    assert.equal(!!result.rendered_image, tripo);
    if (tripo) assert.deepEqual(result.model_urls, { [quad ? 'fbx' : 'glb']: { url: origin + (quad ? '/quad-cube.fbx' : '/cube.glb') } });
    await call(queued.cancel_url.slice(origin.length), 'PUT'); assert.equal((await call(queued.status_url.slice(origin.length))).status, 422);
  }
  const cube = await call('/cube.glb'); assert.equal(cube.headers['Content-Type'], 'model/gltf-binary'); validateGlb(cube.body);
  const fbx = await call('/quad-cube.fbx'); assert.equal(fbx.headers['Content-Type'], 'application/octet-stream'); validateFbx(fbx.body);
  assert.equal((await call('/thumbnail.png')).headers['Content-Type'], 'image/png');
});

test('clipboard asset checks include models, their posters and hidden template/image references', async () => {
  const { imageAssets } = await import('../src/image-edits.mjs');
  const selection = { nodes: [model(), node('i', 'image', { asset: image }), node('t', 'text', { text: '', template: { name: 'Style', instructions: '', assets: [poster] } })] };
  assert.deepEqual([...new Set(selection.nodes.flatMap(imageAssets))], [asset, poster, image]);
});

test('uploaded model flag is strictly boolean and original names survive duplication', () => {
  for (const uploaded of [true, false]) {
    const g = { nodes: [{ ...model(), data: { ...model().data, uploaded, fileName: 'Original.glb' } }], edges: [] };
    validateGraph(g); assert.equal(duplicateNodes(g, ['model']).nodes[0].data.uploaded, uploaded);
    assert.equal(duplicateNodes(g, ['model']).nodes[0].data.fileName, 'Original.glb');
  }
});

test('MCP model placement verifies GLB and poster assets and never needs fal', async () => {
  const tool = toolByName.get('add_model_node'), args = { boardId: '11111111-1111-1111-1111-111111111111', asset, poster, fileName: 'Cube.glb', position: { x: 40, y: 60 } };
  checkArgs(args, tool.inputSchema);
  const env = { FILES: { head: async key => ['assets/' + asset, 'assets/' + poster].includes(key) ? { size: cubeGlb().length } : null } };
  const prepared = await tool.prepare(args, env);
  const before = { nodes: [], edges: [], groups: [], runs: [] };
  const result = runBoardTool(tool, { graph: before, args, prepared, user: { name: 'Lead' } });
  const added = result.graph.nodes[0];
  assert.deepEqual(added.position, args.position); assert.equal(added.data.name, 'Cube'); assert.equal(added.data.uploaded, true); assert.equal(added.data.fileName, 'Cube.glb'); assert.equal(added.data.bytes, cubeGlb().length); assert.equal(added.data.poster, poster); assert.equal(added.data.author.name, 'Lead');
  assert.equal(runBoardTool(tool, { graph: result.graph, args, prepared }).graph.nodes[1].data.name, 'Cube 2');
  await assert.rejects(tool.prepare(args, { FILES: { head: async () => null } }), /Model not found/);
  await assert.rejects(tool.prepare(args, { FILES: { head: async key => key.endsWith('.glb') ? { size: 100 } : null } }), /Image not found/);
  const upload = toolByName.get('upload_model'); assert.equal(upload.account, true);
  checkArgs({ boardId: args.boardId, data: Buffer.from(cubeGlb()).toString('base64') }, upload.inputSchema);
  assert.throws(() => checkArgs({ data: 'AQID' }, upload.inputSchema), /boardId/);
  checkArgs({ boardId: args.boardId, imageIds: ['image'], modeler: 'tripo' }, toolByName.get('add_model3d_node').inputSchema);
});
