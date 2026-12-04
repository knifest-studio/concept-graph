import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import { Readable } from 'node:stream';
import { signSession } from '../cloud/auth.mjs';
import { meshyClient, meshyEndpoint, meshyMessages, meshyTooLarge } from '../cloud/meshy.mjs';
import { model3dStatus } from '../cloud/model3d.mjs';
import { checkArgs, runBoardTool, toolByName } from '../cloud/mcp-tools.mjs';
import { validateGraph } from '../graph.mjs';
import { applyLocalGraph, readCloudGraph } from '../src/cloud-sync.mjs';
import { maxModelBytes, validateFbx, validateGlb } from '../src/model-assets.mjs';
import { meshyCreditUsd, model3dInput, model3dOutputSettings, model3dReasons, resolveModel3d } from '../src/model3d-generation.mjs';
import { modelInfo } from '../src/model-info.mjs';
import { meshyTaskUsable, resolveRetopo, retopoInput, retopoOutputSettings, retopoReasons } from '../src/retopo-generation.mjs';
import { fakeMeshyHandler } from '../scripts/fake-meshy.mjs';
import { cubeGlb } from './fixtures/cube-glb.mjs';

// Only the Cloudflare base class is replaced; routing, Yjs, SQL and the rooms run for real, as in nano-banana.test.mjs.
let DatabaseSync, worker, BoardRoom, Directory;
if (nodeModule.registerHooks) {
  ({ DatabaseSync } = await import('node:sqlite'));
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'cloudflare:workers') return nextResolve(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent('export const env = {}; export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }'), shortCircuit: true };
    },
  });
  try { ({ default: worker, BoardRoom, Directory } = await import('../cloud/worker.mjs')); }
  finally { hooks.deregister(); }
}
const runtimeTest = nodeModule.registerHooks ? test : test.skip;

const origin = 'http://127.0.0.1:8841', base = 'https://api.meshy.ai/openapi/v2', site = 'https://board.example';
const image = 'data:image/png;base64,iVBORw0KGgo=';
const prompt = (data, id = '3d') => ({ id, type: 'text', position: { x: 400, y: 0 }, data: { text: '', task: 'model3d', modeler: 'meshy', ...data } });
const one = [{ nodeId: 'i' }], two = [{ nodeId: 'i' }, { nodeId: 'back' }];
const flush = () => new Promise(resolve => setImmediate(resolve));
function png(width = 1, height = 1) {
  const bytes = new Uint8Array(33), view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]); view.setUint32(16, width); view.setUint32(20, height); bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}
// The fake Meshy server answered through fetch, without opening a port.
function stand(handler, log = []) {
  return async (url, init = {}) => {
    const request = new Request(url, init), parsed = new URL(request.url), body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
    if (body) log.push({ method: request.method, path: parsed.pathname, body: JSON.parse(body) });
    else log.push({ method: request.method, path: parsed.pathname });
    const incoming = Object.assign(Readable.from(body ? [body] : []), { method: request.method, url: parsed.pathname + parsed.search, headers: { host: parsed.host, ...Object.fromEntries(request.headers) } });
    let status, headers, bytes;
    await handler(incoming, { writeHead: (code, values) => { status = code; headers = values; }, end: value => { bytes = value; } });
    return new Response(bytes === '' ? null : bytes, { status, headers: Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, String(value)])) });
  };
}
const answer = (status, body, headers) => Response.json(body, { status, headers });

test('Meshy on its own API resolves Ultra detail, Optimize and texture sizes, prices them in credits, and fal stays the fallback', () => {
  assert.equal(meshyCreditUsd, .02);
  const ultra = resolveModel3d(prompt({ meshDetail: '4k', meshOptimize: false, meshTextureResolution: '4k', meshPose: 't-pose', meshQuad: true, meshFaces: 5000 }), one, { meshyApi: true });
  assert.equal(ultra.provider, 'meshy'); assert.equal(ultra.endpoint, 'meshy-api/meshy-7.1/image-to-3d');
  assert.equal(ultra.callUsd, .70); // 20 mesh + 10 texture + 5 Ultra
  assert.deepEqual(ultra.unsupported, {});
  assert.deepEqual(model3dInput(ultra, [image]), { image_url: image, ai_model: 'meshy-7.1', should_texture: true, texture_model: 'meshy-7', enable_pbr: true, texture_resolution: '4k',
    geometry_resolution: '4k', should_remesh: false, pose_mode: 't-pose', target_formats: ['glb'] });
  assert.deepEqual(model3dOutputSettings(ultra), { version: 'v7.1', texture: 'standard', pbr: true, quad: false, pose: 't-pose', detail: '4k', optimize: false, textureResolution: '4k' });
  const optimized = resolveModel3d(prompt({ meshQuad: true, meshFaces: 50000, meshTexture: 'none' }), one, { meshyApi: true });
  assert.equal(optimized.callUsd, .40);
  assert.deepEqual(model3dInput(optimized, [image]), { image_url: image, ai_model: 'meshy-7.1', should_texture: false, geometry_resolution: 'standard', should_remesh: true, topology: 'quad', target_polycount: 50000, target_formats: ['glb', 'fbx'] });
  // Multi-Image stops at Ultra 2K and takes the front first.
  const views = resolveModel3d(prompt({ meshDetail: '4k', meshInputs: 'views', meshViews: { back: 'front' }, meshTextureResolution: '8k' }), two, { meshyApi: true });
  assert.equal(views.endpoint, 'meshy-api/meshy-7.1/multi-image-to-3d'); assert.equal(views.applied.meshDetail, '2k'); assert.deepEqual(views.unsupported, { meshDetail: 'clamped' });
  assert.equal(views.callUsd, .80); assert.deepEqual(views.calls[0].map(input => input.nodeId), ['back', 'i']);
  const body = model3dInput(views, ['front', 'side']);
  assert.deepEqual(body.image_urls, ['front', 'side']); assert.equal(body.geometry_resolution, '2k'); assert.equal(body.texture_resolution, '8k'); assert.equal(body.should_remesh, true); assert.equal(body.topology, 'triangle');
  // Smart Topology keeps its own polycount and never remeshes or makes quads.
  const smart = resolveModel3d(prompt({ modeler: 'meshySmart', meshVersion: 't2', meshFaces: 20000, meshQuad: true }), one, { meshyApi: true });
  assert.equal(smart.callUsd, .30);
  assert.deepEqual(model3dInput(smart, [image]), { image_url: image, ai_model: 'meshy-t2', should_texture: true, texture_model: 'meshy-7', enable_pbr: true, texture_resolution: '2k', target_polycount: 15000, target_formats: ['glb'] });
  // Meshy 6 and 6 Lite exist only on Meshy's API.
  const lite = prompt({ meshVersion: 'v6-lite', meshTexture: 'none' });
  assert.deepEqual(resolveModel3d(lite, one).issues.map(issue => issue.reason), [model3dReasons.meshyKey]);
  const liteRun = resolveModel3d(lite, one, { meshyApi: true });
  assert.equal(liteRun.blocked, false); assert.equal(liteRun.callUsd, .10); assert.equal(model3dInput(liteRun, [image]).ai_model, 'meshy-6-lite');
  assert.equal(resolveModel3d(prompt({ meshVersion: 'v6', meshDetail: '2k' }), one, { meshyApi: true }).unsupported.meshDetail, 'unsupported');
  // Without the key Meshy 7.1 runs on fal exactly as before; the API-only settings are listed as unsupported.
  const fal = resolveModel3d(prompt({ meshDetail: '4k', meshOptimize: false, meshQuad: true }), one);
  assert.equal(fal.provider, 'fal'); assert.equal(fal.endpoint, 'meshy/v7.1/image-to-3d'); assert.equal(fal.callUsd, 1.2);
  assert.deepEqual(fal.unsupported, { meshDetail: 'unsupported', meshOptimize: 'unsupported' });
  assert.deepEqual(model3dInput(fal, [image]), { image_url: image, should_texture: true, enable_pbr: true, topology: 'quad', should_remesh: true });
});

test('a Meshy model card keeps its task, names the API run and lists its settings', () => {
  const meshSettings = { version: 'v7.1', texture: 'standard', pbr: true, detail: '4k', optimize: false, textureResolution: '8k' };
  const node = { id: 'm', type: 'model', position: { x: 0, y: 0 }, data: { asset: '11111111-1111-1111-1111-111111111111.glb', name: 'Robot 3D', meshSettings, meshyTask: { id: 'task-1', at: 1764800000000 } } };
  validateGraph({ nodes: [node], edges: [] });
  for (const meshyTask of [{ id: 'task-1' }, { id: 'bad id', at: 1 }, { id: 'task', at: 1, url: 'x' }, 'task']) assert.throws(() => validateGraph({ nodes: [{ ...node, data: { ...node.data, meshyTask } }], edges: [] }), /Invalid Meshy task/);
  assert.throws(() => validateGraph({ nodes: [{ ...node, data: { ...node.data, meshSettings: { ...meshSettings, detail: '8k' } } }], edges: [] }), /Invalid 3D mesh settings/);
  const rows = Object.fromEntries(modelInfo(node).map(row => [row.key, row.value]));
  assert.equal(rows.model, 'Meshy 7.1'); assert.equal(rows.detail, 'Ultra 4K'); assert.equal(rows.optimize, 'Off'); assert.equal(rows.textureResolution, '8K');
  const { meshyTask, ...fromFal } = node.data;
  assert.equal(modelInfo({ ...node, data: fromFal }).find(row => row.key === 'model').value, 'Meshy 7.1');
  for (const data of [{ meshDetail: 'ultra' }, { meshOptimize: 'yes' }, { meshTextureResolution: '16k' }]) assert.throws(() => validateGraph({ nodes: [prompt(data)], edges: [] }), /Invalid 3D/);
});

test('Meshy Remesh starts from a recent Meshy task or the signed link, with a face count or a preset', () => {
  const source = { nodeId: 'm', asset: '11111111-1111-1111-1111-111111111111.glb', label: 'Dense', kind: 'model' };
  const node = data => ({ id: 'r', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'retopo', retopoProvider: 'meshy', ...data } });
  const link = site + '/api/model-inputs/' + source.asset + '?token=private';
  const defaults = resolveRetopo(node({}), [source], { meshyApi: true });
  assert.equal(defaults.callUsd, .10); assert.equal(defaults.endpoint, 'meshy-api/remesh'); assert.deepEqual(defaults.issues, []);
  assert.deepEqual(retopoInput(defaults, link), { model_url: link, topology: 'quad', target_polycount: 30000, target_formats: ['glb', 'fbx'] });
  assert.deepEqual(retopoInput(defaults, link, { taskId: 'task-1' }), { input_task_id: 'task-1', topology: 'quad', target_polycount: 30000, target_formats: ['glb', 'fbx'] });
  const triangles = resolveRetopo(node({ retopoTopology: 'triangle', retopoFaces: 500000 }), [source], { meshyApi: true });
  assert.deepEqual(retopoInput(triangles, link), { model_url: link, topology: 'triangle', target_polycount: 300000, target_formats: ['glb'] });
  const preset = resolveRetopo(node({ retopoPreset: 'medium', retopoFaces: 9000, retopoVersion: 'v2.0' }), [source], { meshyApi: true });
  assert.deepEqual(retopoInput(preset, link), { model_url: link, topology: 'quad', decimation_mode: 3, target_formats: ['glb', 'fbx'] });
  assert.deepEqual(preset.unsupported, { retopoFaces: 'unsupported', retopoVersion: 'unsupported' });
  assert.deepEqual(retopoOutputSettings(preset), { retopo: 'meshy', topology: 'quad', preset: 'medium' });
  validateGraph({ nodes: [{ id: 'o', type: 'model', position: { x: 0, y: 0 }, data: { asset: source.asset, name: 'Low', retopoSettings: retopoOutputSettings(preset) } }], edges: [] });
  assert.throws(() => validateGraph({ nodes: [node({ retopoPreset: 'tiny' })], edges: [] }), /Invalid retopology preset/);
  assert.deepEqual(resolveRetopo(node({}), [source]).issues.map(issue => issue.reason), [retopoReasons.meshyKey]);
  const now = Date.UTC(2026, 11, 4);
  assert.equal(meshyTaskUsable({ id: 'a', at: now - 2 * 86400000 }, now), true);
  assert.equal(meshyTaskUsable({ id: 'a', at: now - 3 * 86400000 + 1800000 }, now), false);
  assert.equal(meshyTaskUsable(undefined, now), false);
});

test('the Meshy client creates on the fake API, polls, settles consumed credits and downloads the results', async t => {
  const log = t.mock.method(console, 'log', () => {}), requests = [], fetcher = stand(fakeMeshyHandler({ delay: 0 }), requests);
  assert.equal(meshyEndpoint('https://evil.example'), base); assert.equal(meshyEndpoint('http://me:x@127.0.0.1:1'), base); assert.equal(meshyEndpoint(origin), origin + '/openapi/v2');
  const client = meshyClient({ key: 'fake', endpoint: origin, fetcher }), costs = [];
  const ultra = resolveModel3d(prompt({ meshDetail: '4k', meshOptimize: false }), one, { meshyApi: true });
  const id = await client.create('image-to-3d', model3dInput(ultra, [image]));
  const made = await client.wait(id, usd => costs.push(usd));
  assert.match(made.url, /\/files\/[\w-]+\/cube\.glb\?Expires=/); assert.match(made.thumbnail, /thumbnail\.png/);
  assert.equal(made.meshyTask.id, id); assert.ok(Number.isSafeInteger(made.meshyTask.at));
  assert.deepEqual(costs, [.7]);
  validateGlb(new Uint8Array(await (await client.file(made.url, { tooLarge: meshyTooLarge(ultra.applied) })).arrayBuffer()));
  assert.equal((await client.file(made.thumbnail)).headers.get('Content-Type'), 'image/png');
  assert.ok(log.mock.calls.at(-1).arguments[0].includes('"image_url":"data:image/png;base64,iVBORw0K…"'));
  // Remesh from that task, quads kept in the FBX.
  const remesh = resolveRetopo({ data: { text: '', task: 'retopo', retopoProvider: 'meshy' } }, [], { meshyApi: true });
  const optimized = await client.wait(await client.create('remesh', retopoInput({ ...remesh, blocked: false }, 'unused', { taskId: id })), usd => costs.push(usd), { format: 'fbx' });
  validateFbx(new Uint8Array(await (await client.file(optimized.url)).arrayBuffer()));
  assert.deepEqual(costs, [.7, .1]);
  assert.deepEqual(requests.filter(request => request.method === 'POST').map(request => request.path), ['/openapi/v2/image-to-3d', '/openapi/v2/remesh']);
  // The stand refuses what the real API refuses.
  for (const [kind, input, code] of [['remesh', { model_url: 'https://board.example/a.glb', resize_height: null }, /parameter_unknown/], ['remesh', { input_task_id: id, model_url: 'https://board.example/a.glb' }, /parameter_missing/],
    ['remesh', { input_task_id: 'missing' }, /input_task_not_found/], ['image-to-3d', { image_url: image, ai_model: 'meshy-6', geometry_resolution: '2k', should_texture: false }, /parameters_conflict/],
    ['multi-image-to-3d', { image_urls: [image], geometry_resolution: '4k', should_texture: false }, /parameter_invalid_value/], ['image-to-3d', { image_url: image }, /parameter_missing/]]) {
    await assert.rejects(client.create(kind, input), error => code.test(error.code));
  }
});

test('Meshy request and task errors map to clear messages, and only throttling is sent again', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const [status, body, kind, message] of [[402, { code: 'insufficient_credits' }, 'billing', meshyMessages.credits], [402, { code: 'credit_limit_reached' }, 'billing', meshyMessages.limit],
    [401, { message: 'Invalid API key' }, 'key', meshyMessages.key], [404, { code: 'api_key_invalid' }, 'key', meshyMessages.key], [400, { code: 'input_download_failed' }, 'bad_request', meshyMessages.download],
    [422, { code: 'input_file_invalid' }, 'bad_request', meshyMessages.file], [403, { code: 'moderation_blocked_nsfw' }, 'bad_request', meshyMessages.moderation],
    [404, { code: 'input_task_expired' }, 'bad_request', meshyMessages.task], [400, { code: 'parameter_out_of_range', message: 'target_polycount  must be 100–300000.' }, 'bad_request', 'Meshy: target_polycount must be 100–300000.'],
    [500, { code: 'internal_error' }, 'upstream', meshyMessages.down]]) {
    let requests = 0;
    const client = meshyClient({ key: 'fake', fetcher: async () => { requests++; return answer(status, body); } });
    await assert.rejects(client.create('remesh', {}), error => error.kind === kind && error.message === message);
    assert.equal(requests, 1, JSON.stringify(body));
  }
  for (const [task, kind, message] of [[{ status: 'FAILED', task_error: { type: 'invalid_input', code: 'image_too_complex', message: 'Too complex.' } }, 'bad_request', meshyMessages.complex],
    [{ status: 'FAILED', task_error: { type: 'invalid_input', code: 'moderation_blocked', message: 'Blocked.' } }, 'bad_request', meshyMessages.moderation],
    [{ status: 'FAILED', task_error: { type: 'timeout', code: 'queue_timeout', message: 'Waited too long.' } }, 'busy', meshyMessages.timeout],
    [{ status: 'FAILED', task_error: { type: 'server_error', code: null, message: 'Something broke.' } }, 'upstream', 'Meshy: Something broke.'],
    [{ status: 'CANCELED', consumed_credits: 0 }, 'upstream', meshyMessages.cancelled]]) {
    const costs = [], client = meshyClient({ key: 'fake', fetcher: async () => answer(200, { id: 'task', consumed_credits: 0, ...task }) });
    await assert.rejects(client.wait('task', usd => costs.push(usd)), error => error.kind === kind && error.message === message);
    assert.deepEqual(costs, [0]);
  }
  // A 429 made no task: it waits Retry-After and tries again, at most five times.
  let calls = 0;
  const throttled = meshyClient({ key: 'fake', fetcher: async () => ++calls === 1 ? answer(429, { code: 'rate_limit_exceeded' }, { 'Retry-After': '3' }) : answer(202, { id: 'accepted', status: 'PENDING' }) });
  const task = throttled.create('remesh', {}); await flush();
  t.mock.timers.tick(2999); await flush(); assert.equal(calls, 1);
  t.mock.timers.tick(1); assert.equal(await task, 'accepted'); assert.equal(calls, 2);
  calls = 0;
  const full = meshyClient({ key: 'fake', fetcher: async () => { calls++; return answer(429, { code: 'pending_task_limit_reached' }, { 'Retry-After': '1' }); } });
  const failed = assert.rejects(full.create('remesh', {}), error => error.kind === 'busy' && error.message === meshyMessages.busy);
  for (let step = 0; step < 5; step++) { await flush(); t.mock.timers.tick(1000); }
  await failed; assert.equal(calls, 5);
  for (const response of [() => { throw new TypeError('network closed'); }, () => answer(202, {}), () => answer(503, { code: 'service_unavailable' })]) {
    calls = 0;
    await assert.rejects(meshyClient({ key: 'fake', fetcher: async () => { calls++; return response(); } }).create('remesh', {}));
    assert.equal(calls, 1);
  }
});

test('a stopped run takes back a queued Meshy task, polls after Retry-After, and keeps paid running tasks', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const [status, deleted] of [['PENDING', true], ['IN_PROGRESS', false]]) {
    const ctl = new AbortController(), requests = [], costs = [];
    const client = meshyClient({ key: 'fake', signal: ctl.signal, fetcher: async (url, { method = 'GET' } = {}) => {
      requests.push(method);
      return method === 'DELETE' ? new Response(null, { status: status === 'PENDING' ? 200 : 409 }) : answer(200, { id: 'task', status }, { 'Retry-After': '7' });
    } });
    const waiting = assert.rejects(client.wait('task', usd => costs.push(usd)), { name: 'AbortError' });
    await flush(); t.mock.timers.tick(6999); await flush(); assert.deepEqual(requests, ['GET']);
    t.mock.timers.tick(1); await flush(); assert.deepEqual(requests, ['GET', 'GET']);
    ctl.abort(); await waiting;
    assert.deepEqual(requests, deleted ? ['GET', 'GET', 'DELETE'] : ['GET', 'GET']);
    assert.deepEqual(costs, deleted ? [0] : []);
  }
});

test('Meshy results over the board’s limit stop with a clear message, with or without a length', async () => {
  const url = 'https://assets.meshy.ai/tasks/x/output/model.glb?Expires=1';
  assert.equal(meshyTooLarge({ meshDetail: '4k', meshOptimize: false }), 'The high-poly model is over 80 MB, the board’s limit. Use Ultra 2K or turn on Optimize.');
  assert.match(meshyTooLarge({ meshDetail: '2k', meshOptimize: false }), /Use Standard detail or turn on Optimize/);
  assert.match(meshyTooLarge({ meshDetail: 'standard', meshOptimize: false }), /Turn on Optimize/);
  assert.match(meshyTooLarge({ meshOptimize: true }), /Lower the polycount/);
  const declared = meshyClient({ key: 'fake', fetcher: async (target, init) => { assert.equal(init.headers, undefined); return new Response('x', { headers: { 'Content-Length': String(maxModelBytes + 1) } }); } });
  await assert.rejects(declared.file(url, { tooLarge: 'Too big.' }), error => error.kind === 'bad_request' && error.message === 'Too big.');
  const chunk = new Uint8Array(4 * 1024 * 1024);
  let sent = 0;
  const streamed = meshyClient({ key: 'fake', fetcher: async () => new Response(new ReadableStream({ pull(controller) { sent += chunk.byteLength; controller.enqueue(chunk); } })) });
  const response = await streamed.file(url, { tooLarge: 'Too big.' });
  await assert.rejects(response.arrayBuffer(), error => error.message === 'Too big.');
  assert.ok(sent <= maxModelBytes + 3 * chunk.byteLength);
  for (const unsafe of ['http://assets.meshy.ai/a.glb', 'https://me:x@assets.meshy.ai/a.glb', 'https://assets.meshy.ai:8443/a.glb', 'file:///etc/passwd', 'http://127.0.0.1:8841/a.glb']) await assert.rejects(declared.file(unsafe), /unsafe/);
});

test('MCP adds and edits Meshy 3D and Remesh nodes with the new settings, and refuses API-only models without the key', async () => {
  const boardId = '11111111-1111-1111-1111-111111111111', imageNode = { id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { asset: '12345678-1234-1234-1234-123456789abc.png' } };
  const model = { id: 'm', type: 'model', position: { x: 0, y: 300 }, data: { asset: '11111111-1111-1111-1111-111111111111.glb', name: 'Dense', meshyTask: { id: 'task-1', at: Date.now() } } };
  const graph = { nodes: [imageNode, model], edges: [], groups: [], runs: [] }, run = (name, args, prepared, from = graph) => {
    const tool = toolByName.get(name), input = { boardId, ...args };
    checkArgs(input, tool.inputSchema);
    return runBoardTool(tool, { graph: from, args: input, prepared, templates: [], revision: 'test' });
  };
  const keys = { fal: false, tripo: false, meshy: true };
  assert.deepEqual(await toolByName.get('add_model3d_node').prepare({}, { MESHY_API_KEY: 'k', FAL_KEY: '' }), { fal: false, tripo: false, meshy: true });
  const added = run('add_model3d_node', { imageIds: ['i'], modeler: 'meshy', settings: { detail: '4k', optimize: false, textureResolution: '8k' } }, keys);
  assert.equal(added.result.generation.provider, 'meshy'); assert.equal(added.result.generation.endpoint, 'meshy-api/meshy-7.1/image-to-3d'); assert.equal(added.result.generation.callUsd, .8);
  const data = added.graph.nodes.find(node => node.id === added.result.nodeId).data;
  assert.equal(data.meshDetail, '4k'); assert.equal(data.meshOptimize, false); assert.equal(data.meshTextureResolution, '8k');
  const reset = run('update_node', { nodeId: added.result.nodeId, settings: { optimize: true, detail: 'standard', textureResolution: null } }, keys, added.graph);
  const kept = reset.graph.nodes.find(node => node.id === added.result.nodeId).data;
  assert.equal(kept.meshOptimize, undefined); assert.equal(kept.meshDetail, undefined); assert.equal(kept.meshTextureResolution, undefined); assert.equal(reset.result.generation.callUsd, .6);
  assert.throws(() => run('add_model3d_node', { imageIds: ['i'], modeler: 'meshy', settings: { version: 'v6' } }, { fal: true, tripo: false, meshy: false }), /no Meshy API key/);
  assert.equal(run('add_model3d_node', { imageIds: ['i'], modeler: 'meshy' }, { fal: true, tripo: false, meshy: false }).result.generation.provider, 'fal');
  const remesh = run('add_retopo_node', { modelIds: ['m'], provider: 'meshy', settings: { preset: 'high', topology: 'triangle' } }, keys);
  assert.equal(remesh.result.generation.provider, 'meshy'); assert.equal(remesh.result.generation.callUsd, .1); assert.equal(remesh.result.generation.inputs[0].meshyTask.id, 'task-1');
  assert.equal(remesh.graph.nodes.find(node => node.id === remesh.result.nodeId).data.retopoPreset, 'high');
  const faces = run('update_node', { nodeId: remesh.result.nodeId, retopoSettings: { preset: null, faces: 120000 } }, keys, remesh.graph);
  assert.deepEqual(retopoInput(faces.result.generation, 'link', { taskId: 'task-1' }), { input_task_id: 'task-1', topology: 'triangle', target_polycount: 120000, target_formats: ['glb'] });
  assert.deepEqual(run('add_retopo_node', { modelIds: ['m'], provider: 'meshy' }, { ...keys, meshy: false }).result.generation.issues.map(issue => issue.reason), [retopoReasons.meshyKey]);
  // whoami reports the Meshy key apart from fal and Tripo, and a Meshy pause only stops 3D when it is the only key.
  const directory = { model3dAllowed: async () => true, nanoUsage: async () => ({ usedToday: 0, teamSpentUsd: 0, paused: { meshy: { reason: meshyMessages.credits, until: Date.now() + 1000 } } }) };
  const only = await model3dStatus({ email: 'a@studio.example' }, { MESHY_API_KEY: 'k' }, directory);
  assert.equal(only.meshy, true); assert.equal(only.configured, true); assert.equal(only.paused.reason, meshyMessages.credits); assert.equal(only.meshyPaused.reason, meshyMessages.credits);
  const both = await model3dStatus({ email: 'a@studio.example' }, { MESHY_API_KEY: 'k', FAL_KEY: 'f' }, directory);
  assert.equal(both.paused, undefined); assert.equal(both.meshyPaused.reason, meshyMessages.credits);
});

function cloudSetup(t, extra = {}) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  const files = new Map(), waits = [], rooms = new Map();
  let directory;
  const env = {
    SESSION_SECRET: 'session-test', NANO_BANANA_ALLOWED: '@studio.example', NANO_BANANA_DAILY_IMAGES: '100', NANO_BANANA_MONTHLY_USD: '100', SITE_OWNER_EMAIL: 'lead@studio.example',
    Directory: { idFromName: name => name, get: () => directory },
    BoardRoom: { idFromName: name => name, get: name => rooms.get(name) || room(name) },
    FILES: {
      async put(key, bytes, metadata) { files.set(key, { bytes: new Uint8Array(bytes), size: bytes.byteLength, ...metadata }); },
      async get(key) { const file = files.get(key); return file ? { size: file.size, httpMetadata: file.httpMetadata, arrayBuffer: async () => file.bytes.slice().buffer, get body() { return new Blob([file.bytes]).stream(); } } : null; },
      async head(key) { return files.get(key) || null; },
      async delete(keys) { for (const key of [keys].flat()) files.delete(key); },
      // R2 multipart, kept whole in memory.
      async createMultipartUpload(key, metadata) {
        const parts = [];
        return { uploadPart: async (number, bytes) => { parts[number - 1] = new Uint8Array(bytes); return { partNumber: number }; },
          complete: async () => { const bytes = Buffer.concat(parts); files.set(key, { bytes, size: bytes.length, ...metadata }); }, abort: async () => {} };
      },
    },
    ASSETS: { fetch: async () => new Response('static') }, ...extra,
  };
  directory = new Directory({ storage: { sql } }, env);
  const room = name => {
    const values = new Map(), storage = { kv: { get: key => values.get(key), put: (key, value) => values.set(key, value), delete: key => values.delete(key) }, transactionSync: callback => callback(),
      get: async key => values.get(key), put: async (key, value) => { values.set(key, value); }, getAlarm: async () => null, setAlarm: async () => {} };
    const created = new BoardRoom({ storage, id: { name }, waitUntil: promise => waits.push(promise), blockConcurrencyWhile: callback => callback(), getWebSockets: () => [] }, env);
    created.onSave = async () => {};
    rooms.set(name, created); t.after(() => created.document.destroy());
    return created;
  };
  const request = (path, { cookie } = {}) => worker.fetch(new Request(`http://localhost:8787${path}`, { headers: cookie ? { Cookie: cookie } : {} }), env);
  const cookie = email => signSession({ name: 'Lead', email }, env.SESSION_SECRET).then(value => `cg_session=${value}`);
  const board = directory.createBoard('Robots'), boardRoom = room(board.id), reference = '12345678-1234-1234-1234-123456789abc.png';
  applyLocalGraph(boardRoom.document, { nodes: [{ id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { asset: reference, caption: 'Robot' } }], edges: [], groups: [], runs: [] }, { nodes: [], edges: [], groups: [], runs: [] }, 'seed');
  files.set(`assets/${reference}`, { bytes: png(640, 480), size: 33 });
  const add = (nodes, edges = []) => { const before = readCloudGraph(boardRoom.document); applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, ...nodes], edges: [...before.edges, ...edges] }, before, 'seed'); };
  return { env, directory, files, request, cookie, board, boardRoom, add, settle: async () => { await Promise.all(waits); await Promise.all(waits); } };
}
const lead = { name: 'Lead', email: 'lead@studio.example' };

runtimeTest('a board generates a high-poly Meshy model, then remeshes it from its task, by link, and after a lost task, on the Meshy key', async t => {
  t.mock.method(console, 'log', () => {});
  const app = cloudSetup(t, { MESHY_API_KEY: 'fake-meshy', MESHY_ENDPOINT: origin, FAL_KEY: '' }), { boardRoom, board, directory, files } = app;
  await boardRoom.setName(board.id);
  const status = async () => (await (await app.request('/api/nano', { cookie: await app.cookie(lead.email) })).json()).model3d;
  assert.equal((await status()).meshy, true); assert.equal((await status()).configured, true);
  // 35 credits for the Ultra model and 15 for three remeshes; the next task finds the account empty.
  const requests = [], meshy = stand(fakeMeshyHandler({ delay: 0, credits: 50 }), requests);
  t.mock.method(globalThis, 'fetch', async (url, init) => { assert.ok(String(url).startsWith(origin), String(url)); return meshy(url, init); });
  app.add([prompt({ meshDetail: '4k', meshOptimize: false })], [{ id: 'i3d', source: 'i', target: '3d' }]);
  const started = await boardRoom.startNano({ nodeId: '3d', requester: lead, siteOrigin: site });
  assert.ok(started.run, started.error); await app.settle();
  let graph = readCloudGraph(boardRoom.document);
  const run = graph.runs.find(item => item.id === started.run.id), high = graph.nodes.find(node => node.data.runId === run.id);
  assert.equal(run.status, 'completed'); assert.equal(run.model, 'meshy-api/meshy-7.1/image-to-3d');
  const created = requests.find(request => request.path === '/openapi/v2/image-to-3d').body;
  assert.match(created.image_url, /^data:image\/png;base64,/);
  assert.deepEqual({ ...created, image_url: 'x' }, { image_url: 'x', ai_model: 'meshy-7.1', should_texture: true, texture_model: 'meshy-7', enable_pbr: true, texture_resolution: '2k', geometry_resolution: '4k', should_remesh: false, target_formats: ['glb'] });
  assert.match(high.data.asset, /\.glb$/); assert.equal(high.data.usd, .7); assert.equal(high.data.meshSettings.detail, '4k'); assert.equal(high.data.meshyTask.id, requests.find(request => request.path.startsWith('/openapi/v2/tasks/')).path.split('/').at(-1));
  assert.equal(files.get('assets/' + high.data.poster).httpMetadata.contentType, 'image/png');
  assert.deepEqual(directory.spending(lead.email).daily.map(({ provider, usd }) => [provider, usd]), [['meshy', .7]]);
  // Remesh: the new card by its task, an uploaded GLB and a card whose task Meshy no longer has by the signed link.
  const upload = '22222222-2222-2222-2222-222222222222.glb', stale = '33333333-3333-3333-3333-333333333333.glb';
  for (const asset of [upload, stale]) await app.env.FILES.put('assets/' + asset, cubeGlb());
  app.add([{ id: 'up', type: 'model', position: { x: 0, y: 600 }, data: { asset: upload, name: 'Upload' } }, { id: 'old', type: 'model', position: { x: 0, y: 900 }, data: { asset: stale, name: 'Old', meshyTask: { id: 'gone', at: Date.now() - 60000 } } },
    { id: 'low', type: 'text', position: { x: 800, y: 0 }, data: { text: '', task: 'retopo', retopoProvider: 'meshy' } }],
  [{ id: 'h-low', source: high.id, target: 'low' }, { id: 'u-low', source: 'up', target: 'low' }, { id: 'o-low', source: 'old', target: 'low' }]);
  requests.length = 0;
  const remesh = await boardRoom.startNano({ nodeId: 'low', requester: lead, siteOrigin: site });
  assert.ok(remesh.run, remesh.error); await app.settle();
  graph = readCloudGraph(boardRoom.document);
  const remeshRun = graph.runs.find(item => item.id === remesh.run.id), outputs = graph.nodes.filter(node => node.data.runId === remeshRun.id);
  assert.equal(remeshRun.status, 'completed'); assert.equal(remeshRun.model, 'meshy-api/remesh'); assert.equal(outputs.length, 3);
  assert.ok(!JSON.stringify(remeshRun).includes('token='));
  const bodies = requests.filter(request => request.path === '/openapi/v2/remesh').map(request => request.body);
  assert.deepEqual(bodies.filter(body => body.input_task_id).map(body => body.input_task_id).sort(), ['gone', high.data.meshyTask.id].sort());
  const links = bodies.filter(body => body.model_url).map(body => new URL(body.model_url));
  assert.deepEqual(links.map(link => link.pathname).sort(), ['/api/model-inputs/' + upload, '/api/model-inputs/' + stale]);
  for (const link of links) assert.deepEqual(Buffer.from(await (await app.request(link.pathname + link.search)).arrayBuffer()), Buffer.from(cubeGlb()));
  for (const body of bodies) { assert.equal(body.topology, 'quad'); assert.equal(body.target_polycount, 30000); assert.deepEqual(body.target_formats, ['glb', 'fbx']); }
  for (const { data } of outputs) { assert.match(data.asset, /\.fbx$/); assert.equal(data.usd, .1); assert.equal(data.retopoSettings.retopo, 'meshy'); assert.ok(data.meshyTask.id); }
  assert.equal(Math.round(directory.nanoUsage(lead.email).teamSpentUsd * 100) / 100, 1);
  // Out of credits: the run fails with the owner's message and pauses only the Meshy key.
  const broke = await boardRoom.startNano({ nodeId: '3d', requester: lead, siteOrigin: site });
  assert.ok(broke.run); await app.settle();
  assert.equal(boardRoom.document.getMap('runs').get(broke.run.id).error, meshyMessages.credits);
  assert.equal(directory.keyPaused('meshy').reason, meshyMessages.credits); assert.equal(directory.keyPaused('fal'), undefined);
  assert.deepEqual(await boardRoom.startNano({ nodeId: '3d', requester: lead, siteOrigin: site }).then(result => [result.status, result.error]), [503, meshyMessages.credits]);
  assert.equal((await status()).meshyPaused.reason, meshyMessages.credits);
  assert.equal(Math.round(directory.nanoUsage(lead.email).teamSpentUsd * 100) / 100, 1);
});

runtimeTest('a high-poly Meshy model over the board’s limit fails clearly and still settles Meshy’s charge; without the key Meshy runs on fal', async t => {
  t.mock.method(console, 'log', () => {});
  const app = cloudSetup(t, { MESHY_API_KEY: 'fake-meshy', MESHY_ENDPOINT: origin, FAL_KEY: 'fal-key' }), { boardRoom, board, directory } = app;
  await boardRoom.setName(board.id);
  const meshy = stand(fakeMeshyHandler({ delay: 0 }));
  t.mock.method(globalThis, 'fetch', async (url, init) => /cube\.glb/.test(url) ? new Response('glTF', { headers: { 'Content-Length': String(maxModelBytes + 1) } }) : meshy(url, init));
  app.add([prompt({ meshDetail: '4k', meshOptimize: false })], [{ id: 'i3d', source: 'i', target: '3d' }]);
  const started = await boardRoom.startNano({ nodeId: '3d', requester: lead, siteOrigin: site }); await app.settle();
  const run = boardRoom.document.getMap('runs').get(started.run.id);
  assert.equal(run.status, 'failed'); assert.equal(run.error, 'The high-poly model is over 80 MB, the board’s limit. Use Ultra 2K or turn on Optimize.');
  assert.equal(directory.nanoUsage(lead.email).teamSpentUsd, .7);
  // The same node without the Meshy key goes to fal's Meshy 7.1, which remeshes as before.
  delete app.env.MESHY_API_KEY;
  const posts = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') { posts.push([url, JSON.parse(init.body)]); return Response.json({ status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result' }); }
    if (url.endsWith('/status/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url.endsWith('/result')) return Response.json({ model_glb: { url: 'https://media.example/model.glb' } });
    return new Response(cubeGlb());
  });
  const fal = await boardRoom.startNano({ nodeId: '3d', requester: lead, siteOrigin: site }); await app.settle();
  const falRun = readCloudGraph(boardRoom.document).runs.find(item => item.id === fal.run.id);
  assert.equal(falRun.status, 'completed'); assert.equal(falRun.model, 'meshy/v7.1/image-to-3d');
  assert.equal(posts[0][0], 'https://queue.fal.run/meshy/v7.1/image-to-3d'); assert.equal(posts[0][1].should_remesh, true); assert.equal(posts[0][1].ai_model, undefined);
  assert.equal(readCloudGraph(boardRoom.document).nodes.find(node => node.data.runId === fal.run.id).data.meshyTask, undefined);
  assert.deepEqual(directory.spending(lead.email).daily.map(({ provider }) => provider).sort(), ['fal', 'meshy']);
});

test('a Meshy node without images makes its model from its own text, and with images that text is the texture prompt', () => {
  const words = 'A brass courier robot with a satchel';
  const text = resolveModel3d(prompt({ text: ` ${words} `, meshDetail: '4k', meshOptimize: false, meshInputs: 'views', meshPose: 'a-pose' }), [], { meshyApi: true });
  assert.equal(text.text, true); assert.equal(text.provider, 'meshy'); assert.equal(text.endpoint, 'meshy-api/meshy-7.1/text-to-3d'); assert.equal(text.views, false);
  assert.deepEqual(text.calls, [[]]); assert.equal(text.callUsd, .70); assert.deepEqual(text.issues, []);
  assert.deepEqual(model3dInput(text, []), { prompt: words, ai_model: 'meshy-7.1', should_texture: true, texture_model: 'meshy-7', enable_pbr: true, texture_resolution: '2k',
    geometry_resolution: '4k', should_remesh: false, pose_mode: 'a-pose', target_formats: ['glb'] });
  assert.equal(model3dOutputSettings(text).prompt, words);
  // Smart Topology takes text too; 6 Lite untextured is the cheapest.
  const smart = resolveModel3d(prompt({ text: words, modeler: 'meshySmart', meshCount: 2 }), [], { meshyApi: true });
  assert.equal(smart.endpoint, 'meshy-api/meshy-t2.5/text-to-3d'); assert.equal(smart.calls.length, 2); assert.equal(smart.usd, .60);
  assert.equal(resolveModel3d(prompt({ text: words, meshVersion: 'v6-lite', meshTexture: 'none' }), [], { meshyApi: true }).callUsd, .10);
  // With images the text is a texture prompt, sent only for a textured model on Meshy's API.
  const textured = resolveModel3d(prompt({ text: 'weathered brass, green patina' }), one, { meshyApi: true });
  assert.equal(textured.text, false); assert.equal(model3dInput(textured, [image]).texture_prompt, 'weathered brass, green patina');
  assert.equal(model3dOutputSettings(textured).texturePrompt, 'weathered brass, green patina');
  const views = resolveModel3d(prompt({ text: 'patina', meshInputs: 'views' }), two, { meshyApi: true });
  assert.equal(model3dInput(views, [image, image]).texture_prompt, 'patina');
  assert.equal('texture_prompt' in model3dInput(resolveModel3d(prompt({ text: 'patina', meshTexture: 'none' }), one, { meshyApi: true }), [image]), false);
  assert.equal('texture_prompt' in model3dInput(resolveModel3d(prompt({ text: 'patina' }), one), [image]), false);
  // 800 characters at most; no text and no image, or text without the key, say what to do.
  assert.deepEqual(resolveModel3d(prompt({ text: 'x'.repeat(801) }), [], { meshyApi: true }).issues.map(issue => issue.reason), [model3dReasons.meshyLong]);
  assert.deepEqual(resolveModel3d(prompt({ text: 'x'.repeat(801) }), one, { meshyApi: true }).issues.map(issue => issue.reason), [model3dReasons.meshyLong]);
  assert.equal(resolveModel3d(prompt({ text: 'x'.repeat(800) }), [], { meshyApi: true }).blocked, false);
  assert.deepEqual(resolveModel3d(prompt({ text: words }), []).issues.map(issue => issue.reason), [model3dReasons.meshyText]);
  assert.deepEqual(resolveModel3d(prompt({}), [], { meshyApi: true }).issues.map(issue => issue.reason), [model3dReasons.meshyNone]);
  assert.deepEqual(resolveModel3d(prompt({ modeler: 'tripo', text: words }), []).issues.map(issue => issue.reason), [model3dReasons.none]);
  // The card's Info names the Text to 3D run and shows its prompt.
  const node = { id: 'm', type: 'model', position: { x: 0, y: 0 }, data: { asset: '11111111-1111-1111-1111-111111111111.glb', name: 'A brass courier 3D', meshSettings: model3dOutputSettings(text), meshyTask: { id: 'task', at: 1 } } };
  validateGraph({ nodes: [node], edges: [] });
  const rows = Object.fromEntries(modelInfo(node).map(row => [row.key, row.value]));
  assert.equal(rows.model, 'Meshy 7.1 text to 3D'); assert.equal(rows.prompt, words);
  assert.throws(() => validateGraph({ nodes: [{ ...node, data: { ...node.data, meshSettings: { ...node.data.meshSettings, prompt: 'x'.repeat(801) } } }], edges: [] }), /Invalid 3D mesh settings/);
});

test('the fake Meshy checks Text to 3D and texture prompts as the API does', async t => {
  t.mock.method(console, 'log', () => {});
  const client = meshyClient({ key: 'fake', endpoint: origin, fetcher: stand(fakeMeshyHandler({ delay: 0 })) }), costs = [];
  const made = await client.wait(await client.create('text-to-3d', { prompt: 'A lantern', ai_model: 'meshy-6-lite', should_texture: false, target_formats: ['glb'] }), usd => costs.push(usd));
  assert.match(made.url, /cube\.glb/); assert.deepEqual(costs, [.1]);
  for (const [kind, input, code] of [['text-to-3d', { prompt: 'x'.repeat(801), should_texture: false }, /parameter_out_of_range/], ['text-to-3d', { should_texture: false }, /parameter_missing/],
    ['text-to-3d', { prompt: 'A lantern', ai_model: 'meshy-6-lite', remove_lighting: false, should_texture: false }, /parameters_conflict/],
    ['text-to-3d', { prompt: 'A lantern', ai_model: 'meshy-6', texture_model: 'meshy-n1' }, /parameter_missing/], ['text-to-3d', { prompt: 'A lantern', image_url: image, should_texture: false }, /parameter_unknown/],
    ['image-to-3d', { image_url: image, texture_model: 'meshy-7', texture_prompt: 'x'.repeat(801) }, /parameter_out_of_range/],
    ['image-to-3d', { image_url: image, texture_model: 'meshy-7', texture_prompt: 'rust', texture_image_url: image }, /parameters_conflict/]]) {
    await assert.rejects(client.create(kind, input), error => code.test(error.code), JSON.stringify(input).slice(0, 80));
  }
});

runtimeTest('a board makes a Meshy model from text, remeshes it by its task, and sends a texture prompt with images', async t => {
  t.mock.method(console, 'log', () => {});
  const app = cloudSetup(t, { MESHY_API_KEY: 'fake-meshy', MESHY_ENDPOINT: origin, FAL_KEY: '' }), { boardRoom, board } = app;
  await boardRoom.setName(board.id);
  const requests = [], meshy = stand(fakeMeshyHandler({ delay: 0 }), requests);
  t.mock.method(globalThis, 'fetch', async (url, init) => meshy(url, init));
  const words = 'A brass courier robot with a leather satchel, game asset';
  app.add([prompt({ text: words, meshQuad: true, meshFaces: 20000 }, 'text3d')]);
  const started = await boardRoom.startNano({ nodeId: 'text3d', requester: lead, siteOrigin: site });
  assert.ok(started.run, started.error); await app.settle();
  let graph = readCloudGraph(boardRoom.document);
  const run = graph.runs.find(item => item.id === started.run.id), made = graph.nodes.find(node => node.data.runId === run.id);
  assert.equal(run.status, 'completed'); assert.equal(run.model, 'meshy-api/meshy-7.1/text-to-3d');
  assert.deepEqual(requests.find(request => request.path === '/openapi/v2/text-to-3d').body, { prompt: words, ai_model: 'meshy-7.1', should_texture: true, texture_model: 'meshy-7', enable_pbr: true,
    texture_resolution: '2k', geometry_resolution: 'standard', should_remesh: true, topology: 'quad', target_polycount: 20000, target_formats: ['glb', 'fbx'] });
  assert.match(made.data.asset, /\.fbx$/); assert.equal(made.data.name, 'A brass courier robot with a leather satchel, game asset 3D'); assert.equal(made.data.source, undefined);
  assert.equal(made.data.meshSettings.prompt, words); assert.equal(made.data.usd, .6); assert.ok(made.data.poster);
  // Optimize it again from Meshy's own copy.
  app.add([{ id: 'opt', type: 'text', position: { x: 900, y: 0 }, data: { text: '', task: 'retopo', retopoProvider: 'meshy', retopoTopology: 'triangle', retopoPreset: 'low' } }], [{ id: 'm-opt', source: made.id, target: 'opt' }]);
  requests.length = 0;
  const remesh = await boardRoom.startNano({ nodeId: 'opt', requester: lead, siteOrigin: site }); await app.settle();
  assert.equal(boardRoom.document.getMap('runs').get(remesh.run.id).status, 'completed');
  assert.deepEqual(requests.find(request => request.path === '/openapi/v2/remesh').body, { input_task_id: made.data.meshyTask.id, topology: 'triangle', decimation_mode: 4, target_formats: ['glb'] });
  // With an image, the same field is the texture prompt.
  app.add([prompt({ text: 'weathered brass with green patina' }, 'img3d')], [{ id: 'i-img', source: 'i', target: 'img3d' }]);
  requests.length = 0;
  const textured = await boardRoom.startNano({ nodeId: 'img3d', requester: lead, siteOrigin: site }); await app.settle();
  graph = readCloudGraph(boardRoom.document);
  assert.equal(graph.runs.find(item => item.id === textured.run.id).status, 'completed');
  const body = requests.find(request => request.path === '/openapi/v2/image-to-3d').body;
  assert.equal(body.texture_prompt, 'weathered brass with green patina'); assert.match(body.image_url, /^data:image\/png/); assert.equal(body.prompt, undefined);
  assert.equal(graph.nodes.find(node => node.data.runId === textured.run.id).data.meshSettings.texturePrompt, 'weathered brass with green patina');
  // Without the Meshy key a text-only node is refused before anything is reserved.
  delete app.env.MESHY_API_KEY;
  const refused = await boardRoom.startNano({ nodeId: 'text3d', requester: lead, siteOrigin: site });
  assert.deepEqual([refused.status, refused.error], [400, model3dReasons.meshyText]);
});

test('MCP adds and edits Meshy Text to 3D and texture prompts', () => {
  const boardId = '11111111-1111-1111-1111-111111111111', imageNode = { id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { asset: '12345678-1234-1234-1234-123456789abc.png' } };
  const graph = { nodes: [imageNode], edges: [], groups: [], runs: [] }, run = (name, args, prepared, from = graph) => {
    const tool = toolByName.get(name), input = { boardId, ...args };
    checkArgs(input, tool.inputSchema);
    return runBoardTool(tool, { graph: from, args: input, prepared, templates: [], revision: 'test' });
  };
  const keys = { fal: true, tripo: false, meshy: true };
  const added = run('add_model3d_node', { modeler: 'meshy', text: 'A lantern', settings: { version: 'v6' } }, keys);
  assert.equal(added.result.generation.text, true); assert.equal(added.result.generation.endpoint, 'meshy-api/meshy-6/text-to-3d'); assert.equal(added.result.generation.callUsd, .6);
  assert.equal(added.graph.nodes.find(node => node.id === added.result.nodeId).data.text, 'A lantern');
  assert.throws(() => checkArgs({ boardId, modeler: 'meshy', text: 'x'.repeat(801) }, toolByName.get('add_model3d_node').inputSchema));
  assert.throws(() => run('add_model3d_node', { modeler: 'meshy', text: 'A lantern' }, { ...keys, meshy: false }), /Meshy Text to 3D runs on Meshy’s own API/);
  const connected = { ...added.graph, edges: [{ id: 'i-3d', source: 'i', target: added.result.nodeId }] };
  const edited = run('update_node', { nodeId: added.result.nodeId, text: 'rusty iron' }, keys, connected);
  assert.equal(edited.result.generation.text, false); assert.equal(edited.result.generation.prompt, 'rusty iron'); assert.equal(edited.result.generation.endpoint, 'meshy-api/meshy-6/image-to-3d');
  assert.match(toolByName.get('get_board').description, /Text to 3D prompt/);
});
