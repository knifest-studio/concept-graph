import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import { Readable } from 'node:stream';
import { AnimationMixer, Matrix4, Vector3 } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { signSession } from '../cloud/auth.mjs';
import { collectInputs, isGptImage, modelNames, runInputRecord, runInputs, textNodeSize, validateGraph, validateRunInputs } from '../graph.mjs';
import { maxMocapBytes, mocapInput, mocapOutputSettings, mocapReasons, resolveMocap } from '../src/mocap-generation.mjs';
import { mocapEndpoint, mocapError, mocapErrors, mocapKeyError } from '../cloud/mocap.mjs';
import { ownersProblem, stopsKey, unavailable } from '../cloud/nano-banana.mjs';
import { toolByName } from '../cloud/mcp-tools.mjs';
import { fakeAimocapHandler, previewMp4, skeletonFbx } from '../scripts/fake-aimocap.mjs';
import { applyLocalGraph, readCloudGraph } from '../src/cloud-sync.mjs';
import { expectedOutputs } from '../src/output-placement.mjs';
import { modelInfo } from '../src/model-info.mjs';
import { recordedKind, siteKind } from '../src/generation-analytics.mjs';
import { accepts, inputLimits } from '../src/multi-connect.mjs';
import { imageAssets } from '../src/image-edits.mjs';
import { runPlaceholders } from '../src/run-placeholders.mjs';
import { frameLoop, helperBone, mocapBones, mocapBounds, mocapClip, mocapMeshes, stickFigure, webglRenderer } from '../src/mocap-scene.mjs';
import { ViewerBoundary } from '../src/viewer-boundary.mjs';
import { setLanguage, t } from '../src/i18n.mjs';

// Only the Cloudflare base classes are replaced; routing, Yjs, SQL and the rooms run for real. AIMoCap is
// scripts/fake-aimocap.mjs, reached through a fetch stand-in instead of a port.
let DatabaseSync, worker, BoardRoom, Directory, spendKinds, spendProviders;
if (nodeModule.registerHooks) {
  ({ DatabaseSync } = await import('node:sqlite'));
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'cloudflare:workers') return nextResolve(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent('export const env = {}; export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }'), shortCircuit: true };
    }
  });
  try { ({ default: worker, BoardRoom, Directory } = await import('../cloud/worker.mjs')); ({ spendKinds, spendProviders } = await import('../cloud/directory.mjs')); }
  finally { hooks.deregister(); }
}
const runtimeTest = nodeModule.registerHooks ? test : test.skip;

const clip = '22222222-2222-2222-2222-222222222222.mp4', fbxAsset = '44444444-4444-4444-4444-444444444444.fbx', endpoint = 'http://127.0.0.1:8850';
const lead = 'lead@studio.example', user = { name: 'Lead', email: lead };
const video = (id = 'v', data = {}) => ({ id, type: 'video', position: { x: 0, y: 0 }, data: { asset: clip, name: 'Walk cycle', uploaded: true, fileName: 'walk.mp4', bytes: 2048, duration: 12.4, ...data } });
const mocapNode = (data = {}) => ({ id: 'm', type: 'text', position: { x: 400, y: 0 }, data: { text: '', task: 'mocap', ...data } });
const sourceOf = node => ({ nodeId: node.id, asset: node.data.asset, label: node.data.name, kind: 'video', ...(node.data.duration ? { duration: node.data.duration } : {}), bytes: node.data.bytes });
const empty = { nodes: [], edges: [], groups: [], runs: [] };

// A minimal MP4 whose moov says how long it is, as encoders write it (src/video-assets.mjs mp4Info reads it).
function mp4(seconds = 8.5) {
  const box = (type, ...parts) => { const body = Buffer.concat(parts), head = Buffer.alloc(8); head.writeUInt32BE(8 + body.length); head.write(type, 4, 'latin1'); return Buffer.concat([head, body]); };
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(Math.round(seconds * 1000), 16);
  return new Uint8Array(Buffer.concat([box('ftyp', Buffer.from('isom\0\0\0\0isom', 'latin1')), box('moov', box('mvhd', mvhd)), box('mdat', Buffer.alloc(256, 7))]));
}

test('Mocap prices whole seconds up to 30, cuts longer clips and sends AIMoCap its documented fields', () => {
  const short = resolveMocap(mocapNode(), [sourceOf(video())]);
  assert.deepEqual([short.seconds, short.usd, short.trimmed, short.blocked], [13, .2167, false, false]);
  assert.deepEqual(short.applied, { mocapType: 'full_body', mocapFps: 30 });
  assert.deepEqual(mocapInput(short), { sourceFilename: 'clip.mp4', sourceDurationSec: 12.4, trimStartSec: 0, exportFps: 30, mocapType: 'full_body', targetIds: ['default'] });
  const long = resolveMocap(mocapNode({ mocapType: 'upper_body', mocapFps: 120 }), [sourceOf(video('v', { duration: 45 }))]);
  assert.deepEqual([long.seconds, long.usd, long.trimmed], [30, .5, true]);
  assert.deepEqual(mocapInput(long), { sourceFilename: 'clip.mp4', sourceDurationSec: 45, trimStartSec: 0, trimEndSec: 30, exportFps: 120, mocapType: 'upper_body', targetIds: ['default'] });
  assert.deepEqual(mocapOutputSettings(long), { mocapType: 'upper_body', fps: 120, durationSec: 30 });
  // Unknown length: reserved at the most a clip can cost, and AIMoCap measures it itself.
  const unknown = resolveMocap(mocapNode(), [sourceOf(video('v', { duration: undefined }))]);
  assert.deepEqual([unknown.seconds, unknown.usd], [30, .5]);
  assert.equal('sourceDurationSec' in mocapInput(unknown), false); assert.equal('trimEndSec' in mocapInput(unknown), false);
  assert.deepEqual(mocapOutputSettings(unknown), { mocapType: 'full_body', fps: 30 });
  assert.deepEqual(resolveMocap(mocapNode(), []).issues.map(issue => issue.reason), [mocapReasons.none]);
  assert.deepEqual(resolveMocap(mocapNode(), [sourceOf(video()), sourceOf(video('w'))]).issues, [{ reason: mocapReasons.many, nodeIds: ['v', 'w'] }]);
  assert.deepEqual(resolveMocap(mocapNode(), [sourceOf(video('v', { bytes: maxMocapBytes + 1 }))]).issues.map(issue => issue.reason), [mocapReasons.size]);
  assert.throws(() => mocapInput(resolveMocap(mocapNode(), [])), /Connect a video/);
});

test('boards accept Mocap nodes fed by videos and animated FBX cards, and every view of a run knows them', () => {
  const graph = { nodes: [video(), mocapNode()], edges: [{ id: 'vm', source: 'v', target: 'm' }] };
  assert.equal(validateGraph(graph), graph);
  assert.throws(() => validateGraph({ ...graph, nodes: [{ id: 'v', type: 'image', position: { x: 0, y: 0 }, data: { asset: '11111111-1111-1111-1111-111111111111.png' } }, mocapNode()] }), /Mocap inputs must be videos/);
  for (const data of [{ mocapType: 'legs' }, { mocapFps: 25 }]) assert.throws(() => validateGraph({ ...graph, nodes: [video(), mocapNode(data)] }), /Invalid mocap/);
  assert.equal(isGptImage(mocapNode({ generator: 'gpt-image' })), false);
  assert.deepEqual(runInputs(graph, 'm').videos.map(input => input.nodeId), ['v']);
  const record = runInputRecord(graph, 'm');
  validateRunInputs(record);
  assert.deepEqual(record, [{ nodeId: 'v', asset: clip, label: 'Walk cycle', kind: 'video', duration: 12.4 }]);
  assert.equal(collectInputs(graph, 'm').task, 'mocap');
  const card = { id: 'out', type: 'model', position: { x: 800, y: 0 }, data: { asset: fbxAsset, name: 'Walk cycle mocap', animated: true, preview: clip, previewBytes: 20, mocapSettings: { mocapType: 'full_body', fps: 30, durationSec: 12.4 }, source: { nodeId: 'v', name: 'Walk cycle' }, bytes: 4096, usd: .2167 } };
  validateGraph({ nodes: [card], edges: [] });
  for (const data of [{ animated: false }, { asset: fbxAsset.replace('.fbx', '.glb') }, { preview: '11111111-1111-1111-1111-111111111111.png' }, { preview: undefined }, { mocapSettings: { mocapType: 'full_body', fps: 30, extra: 1 } }, { mocapSettings: { mocapType: 'full_body', fps: 25 } }, { mocapSettings: [] }]) {
    assert.throws(() => validateGraph({ nodes: [{ ...card, data: { ...card.data, ...data } }], edges: [] }), /Invalid (animated|model preview|mocap)/, JSON.stringify(data));
  }
  assert.deepEqual(imageAssets(card), [fbxAsset, clip]);
  const run = { id: 'r', nodeId: 'm', task: 'mocap', model: 'aimocap/mocap', provider: 'nano-banana', outputCount: 1, status: 'running', startedAt: new Date().toISOString() };
  assert.deepEqual(expectedOutputs(graph, run).map(slot => slot.type), ['model']);
  assert.equal(runPlaceholders(graph, [run], 'page-1').nodes[0].data.status, 'Capturing motion');
  assert.deepEqual(recordedKind(run), { generator: 'aimocap', model: 'aimocap/mocap', task: 'mocap', variants: 1 });
  assert.equal(siteKind(mocapNode(), []).generator, 'aimocap');
  assert.equal(modelNames['aimocap/mocap'], 'AIMoCap');
  const rows = Object.fromEntries(modelInfo(card, { ...run, startedAt: '2026-12-04T10:00:00Z', finishedAt: '2026-12-04T10:02:05Z' }).map(row => [row.key, row]));
  assert.deepEqual(['model', 'source', 'body', 'fps', 'length', 'cost', 'file', 'preview'].map(key => rows[key]?.value), ['AIMoCap', 'Walk cycle', 'Full body', '30 fps', '12.4 s', '$0.217', 'FBX · 4.1 KB', 'MP4 · 20 B']);
  assert.equal(rows.source.nodeId, 'v'); assert.notEqual(rows.duration.value, '—');
  assert.equal(accepts(video(), mocapNode()), true); assert.equal(accepts({ id: 'i', type: 'image', data: {} }, mocapNode()), false);
  assert.deepEqual(inputLimits(mocapNode()).map(limit => [limit.max, limit.kind]), [[1, 'video']]);
  assert.ok(textNodeSize(mocapNode()).height >= 180);
});

test('AIMoCap error codes become short messages in any body shape, and nothing from the answer leaks', () => {
  const shapes = code => [{ error: { code, message: 'x' } }, { code }, { data: { error: code } }, { errorCode: code }, { message: `Refused (${code}) for https://uploads.example/clip?X-Amz-Signature=secret` }];
  for (const [code, [kind, message]] of Object.entries(mocapErrors)) {
    for (const body of shapes(code)) { const error = mocapError(400, body); assert.equal(error.message, message, code); assert.equal(error.kind, kind, code); }
  }
  assert.equal(mocapError(400, { code: 'insufficient_api_v_credits' }).message, 'The mocap account is out of credit.');
  assert.equal(mocapError(400, { code: 'api_duration_limit_exceeded' }).message, 'Mocap takes clips up to 30 seconds.');
  assert.equal(mocapError(429, null).message, 'Mocap is busy with other clips. Try again in a minute.');
  for (const status of [401, 403]) { const error = mocapError(status, { message: 'bad token test-key' }); assert.equal(error.message, mocapKeyError); assert.ok(stopsKey(error)); }
  assert.ok(stopsKey(mocapError(402, {}))); assert.ok(stopsKey(mocapError(400, { code: 'api_plan_inactive' }))); assert.equal(stopsKey(mocapError(400, { code: 'api_concurrency_limit_exceeded' })), false);
  const unknown = mocapError(500, { message: 'Upload to https://uploads.example/clip?X-Amz-Signature=secret failed' });
  assert.doesNotMatch(unknown.message, /uploads\.example|secret/); assert.equal(unknown.kind, 'upstream');
  setLanguage('uk');
  // What only the site owner can put right never reaches the page, so people read one translated text for all of it.
  try { for (const message of [...Object.values(mocapErrors).filter(([kind]) => !ownersProblem(kind)).map(([, text]) => text), unavailable, unknown.message, ...Object.values(mocapReasons)]) assert.notEqual(t(message), message, message); }
  finally { setLanguage('en'); }
  // The key only goes to AIMoCap or a loopback fake.
  assert.equal(mocapEndpoint(undefined), 'https://aimocap.net');
  for (const value of ['https://evil.example', 'http://localhost.evil.example', 'file:///etc/passwd', 'http://user:pass@127.0.0.1:9']) assert.equal(mocapEndpoint(value), 'https://aimocap.net', value);
  assert.equal(mocapEndpoint('http://127.0.0.1:8850/x'), endpoint);
});

test('dragging the camera while a take plays keeps one render loop, however often the controls wake it', () => {
  let queue = [], steps = 0, loop;
  const request = callback => { queue.push(callback); return queue.length; };
  // Like OrbitControls with damping during a drag: every update fires 'change', which wakes the loop from inside a frame.
  loop = frameLoop(() => { steps++; loop.wake(); loop.wake(); return true; }, { request, cancel: () => {} });
  loop.wake(); loop.wake();
  for (let frame = 0; frame < 30; frame++) { const due = queue; queue = []; assert.equal(due.length, 1, `frame ${frame}`); due.forEach(callback => callback()); }
  assert.equal(steps, 30);
  // A still, paused view stops asking for frames, and a later wake starts exactly one loop again.
  loop = frameLoop(() => { steps++; return false; }, { request, cancel: () => {} });
  queue = []; loop.wake(); queue.splice(0).forEach(callback => callback()); assert.equal(queue.length, 0);
  loop.wake(); loop.wake(); assert.equal(queue.length, 1);
});

test('a skeleton-only FBX becomes a moving stick figure over a floor, framed for the whole take', () => {
  const bytes = skeletonFbx(), root = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  const clipTake = mocapClip(root.animations), bones = mocapBones(root);
  assert.equal(mocapMeshes(root).length, 0); assert.ok(clipTake.tracks.length >= 7); assert.equal(clipTake.duration, 2);
  assert.ok(!bones.some(bone => bone.name === 'root') && bones.some(bone => bone.name === 'pelvis'));
  for (const [name, helper] of [['root', true], ['ik_foot_l', true], ['ik_hand_root', true], ['mixamorig:Hips', false], ['pelvis', false], ['thigh_twist_01_l', false]]) assert.equal(helperBone({ name }), helper, name);
  const mixer = new AnimationMixer(root); mixer.clipAction(clipTake).play();
  const bounds = mocapBounds(root, { mixer, clip: clipTake, bones });
  // The walk moves forward, so the frame spans the whole take; the floor sits at the toes.
  assert.ok(Math.abs(bounds.floor) < 3, bounds.floor); assert.ok(bounds.box.max.z > 100 && bounds.box.max.y > 160);
  const figure = stickFigure(bones, bounds.height), matrix = new Matrix4(), joint = index => new Vector3().setFromMatrixPosition(matrix.fromArray(figure.joints.instanceMatrix.array, index * 16));
  // Every drawn bone but the pelvis hangs from a drawn parent; the root and IK helpers draw nothing.
  assert.equal(figure.segments.length, bones.length - 1); assert.equal(figure.joints.count, bones.length);
  const toe = bones.findIndex(bone => bone.name === 'ball_l'), before = joint(toe);
  assert.ok(before.distanceTo(bones[toe].getWorldPosition(new Vector3())) < 1e-6);
  mixer.setTime(.25); root.updateMatrixWorld(true); figure.update();
  assert.ok(joint(toe).distanceTo(before) > 20, 'the foot moves with the take');
  figure.dispose();
});

test('without WebGL the mocap view reports it instead of throwing, and a failing 3D view takes down only itself', async context => {
  // Chrome with WebGL disabled throws this from new WebGLRenderer; the card then falls back to the preview video or poster.
  const refused = webglRenderer(() => { throw new Error('Error creating WebGL context.'); });
  assert.equal(refused.renderer, undefined); assert.match(refused.error.message, /WebGL context/);
  const made = {}; assert.equal(webglRenderer(() => made).renderer, made);
  context.mock.method(console, 'warn', () => {});
  const failures = [], boundary = new ViewerBoundary({ children: 'view', fallback: 'poster', onFail: error => failures.push(error.message) });
  assert.equal(boundary.render(), 'view');
  boundary.state = { ...boundary.state, ...ViewerBoundary.getDerivedStateFromError(new Error('context lost')) };
  boundary.componentDidCatch(new Error('context lost'));
  assert.equal(boundary.render(), 'poster'); assert.deepEqual(failures, ['context lost']);
  const bare = new ViewerBoundary({ children: 'view' }); bare.state = ViewerBoundary.getDerivedStateFromError();
  assert.equal(bare.render(), null);
  // The viewer itself never lets renderer creation, the frame loop or a lost context reach React.
  const { readFile } = await import('node:fs/promises'), source = await readFile(new URL('../src/MocapViewer.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source.replace(/webglRenderer\(\(\) => \{[\s\S]*?return renderer;\n    \}\)/, ''), /new WebGLRenderer/);
  assert.match(source, /webglcontextlost/);
  setLanguage('uk'); try { assert.notEqual(t('3D preview unavailable in this browser'), '3D preview unavailable in this browser'); } finally { setLanguage('en'); }
});

// Workers supplies FixedLengthStream; this stand-in checks its exact length and remembers which streams it made, so the
// fake upload can see the Content-Length the Workers runtime would send.
const fixedLengths = new WeakMap();
function fixedLengthRuntime(t) {
  const previous = globalThis.FixedLengthStream;
  globalThis.FixedLengthStream = class extends TransformStream {
    constructor(length) {
      let total = 0;
      super({ transform(chunk, controller) { total += chunk.byteLength; if (total > length) throw new Error('fixed length overflow'); controller.enqueue(chunk); }, flush() { if (total !== length) throw new Error('fixed length underflow'); } });
      fixedLengths.set(this.readable, length);
    }
  };
  t.after(() => { if (previous === undefined) delete globalThis.FixedLengthStream; else globalThis.FixedLengthStream = previous; });
}
// fetch as the room calls it, answered by a Node request handler.
function fakeFetch(handler) {
  const calls = [];
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input)), method = init.method || 'GET', headers = Object.fromEntries(Object.entries(init.headers || {}).map(([key, value]) => [key.toLowerCase(), value]));
    let body = Buffer.alloc(0);
    if (typeof init.body === 'string') body = Buffer.from(init.body);
    else if (init.body) {
      const chunks = [];
      for await (const chunk of init.body) chunks.push(Buffer.from(chunk));
      body = Buffer.concat(chunks);
      if (fixedLengths.has(init.body)) headers['content-length'] = String(fixedLengths.get(init.body));
    }
    calls.push({ url: url.href, method, headers, body });
    const request = Readable.from(body.length ? [body] : []);
    Object.assign(request, { url: url.pathname + url.search, method, headers: { host: url.host, ...headers } });
    const chunks = [];
    let status = 200, responseHeaders = {};
    await handler(request, { writeHead: (code, value = {}) => { status = code; responseHeaders = value; }, end: chunk => { if (chunk) chunks.push(Buffer.from(chunk)); } });
    return new Response(Buffer.concat(chunks), { status, headers: Object.fromEntries(Object.entries(responseHeaders).map(([key, value]) => [key, String(value)])) });
  };
  return { fetcher, calls };
}
function bucket() {
  const files = new Map();
  const bytesOf = async body => { if (!body?.getReader) return new Uint8Array(body); const chunks = []; for await (const chunk of body) chunks.push(Buffer.from(chunk)); return new Uint8Array(Buffer.concat(chunks)); };
  return { files,
    async put(key, body, metadata) { const bytes = await bytesOf(body); files.set(key, { bytes, size: bytes.byteLength, ...metadata }); return { size: bytes.byteLength }; },
    async get(key, options) {
      const file = files.get(key), range = Number.isFinite(options?.range?.offset) ? options.range : null;
      if (!file) return null;
      const bytes = range ? file.bytes.slice(range.offset, range.offset + (range.length ?? file.size)) : file.bytes.slice();
      return { size: file.size, httpMetadata: file.httpMetadata, arrayBuffer: async () => bytes.buffer, get body() { return new Blob([bytes]).stream(); } };
    },
    async head(key) { const file = files.get(key); return file ? { size: file.size } : null; },
    async list({ prefix }) { return { objects: [...files.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })), truncated: false }; },
    async delete(keys) { for (const key of [keys].flat()) files.delete(key); },
  };
}

async function setup(t, { env: extra = {}, handler = fakeAimocapHandler({ delay: 0 }), graph } = {}) {
  fixedLengthRuntime(t);
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  const files = bucket(), waits = [], rooms = new Map(), aimocap = fakeFetch(handler);
  let directory;
  const env = {
    SESSION_SECRET: 'session-test', NANO_BANANA_ALLOWED: '@studio.example', NANO_BANANA_DAILY_USD: '100', NANO_BANANA_MONTHLY_USD: '100', SITE_OWNER_EMAIL: lead,
    AIMOCAP_API_KEY: 'test-aimocap', AIMOCAP_ENDPOINT: endpoint, Directory: { idFromName: name => name, get: () => directory }, BoardRoom: { idFromName: name => name, get: name => rooms.get(name) },
    FILES: files, ASSETS: { fetch: async () => new Response('static') }, ...extra,
  };
  directory = new Directory({ storage: { sql } }, env);
  directory.changeTeamAccess(lead, { model3d: { email: lead, allowed: true } });
  const board = directory.createBoard('Motion'), values = new Map();
  const storage = { kv: { get: key => values.get(key), put: (key, value) => values.set(key, value), delete: key => values.delete(key) }, transactionSync: callback => callback(),
    get: async key => values.get(key), put: async (key, value) => { values.set(key, value); }, getAlarm: async () => null, setAlarm: async () => {} };
  const room = new BoardRoom({ storage, id: { name: board.id }, waitUntil: promise => waits.push(promise), blockConcurrencyWhile: callback => callback(), getWebSockets: () => [] }, env);
  room.onSave = async () => {}; room.mocapOptions = { poll: 1, slowPoll: 1, fetcher: aimocap.fetcher };
  rooms.set(board.id, room); t.after(() => room.document.destroy());
  await room.setName(board.id);
  applyLocalGraph(room.document, graph || { nodes: [video(), mocapNode()], edges: [{ id: 'vm', source: 'v', target: 'm' }], groups: [], runs: [] }, empty, 'seed');
  const clipBytes = mp4(12.4);
  files.files.set(`assets/${clip}`, { bytes: clipBytes, size: clipBytes.length });
  const request = (path, { cookie } = {}) => worker.fetch(new Request(`http://localhost:8787${path}`, { headers: cookie ? { Cookie: cookie } : {} }), env, { waitUntil: promise => waits.push(promise), passThroughOnException() {} });
  const cookie = async (email, name = 'Lead') => `cg_session=${await signSession({ name, email }, env.SESSION_SECRET)}`;
  return { env, directory, files, room, board, aimocap, request, cookie, settle: () => Promise.all(waits), start: (requester = user) => room.startNano({ nodeId: 'm', requester }) };
}
const runOf = (room, id) => room.document.getMap('runs').get(id);
const set = (room, change) => { const before = readCloudGraph(room.document); applyLocalGraph(room.document, change(structuredClone(before)), before, 'test'); };

runtimeTest('a clip goes through AIMoCap end to end: streamed upload, admission, polling, and FBX plus preview stored as one card', async t => {
  const app = await setup(t);
  set(app.room, graph => { graph.nodes.find(node => node.id === 'm').data = { ...graph.nodes.find(node => node.id === 'm').data, mocapType: 'upper_body', mocapFps: 60 }; return graph; });
  const started = await app.start();
  assert.ok(started.run, started.error);
  await app.settle();
  const run = runOf(app.room, started.run.id), board = readCloudGraph(app.room.document);
  assert.equal(run.status, 'completed', run.error);
  assert.deepEqual([run.task, run.model, run.outputCount, run.usd, run.count], ['mocap', 'aimocap/mocap', 1, .2167, 1]);
  assert.deepEqual(run.settings.applied, { mocapType: 'upper_body', mocapFps: 60 });
  assert.deepEqual(run.inputs, [{ nodeId: 'v', asset: clip, label: 'Walk cycle', kind: 'video', duration: 12.4 }]);
  const card = board.nodes.find(node => node.id === run.outputIds[0]);
  assert.equal(card.type, 'model'); assert.match(card.data.asset, /^[\da-f-]{36}\.fbx$/); assert.match(card.data.preview, /^[\da-f-]{36}\.mp4$/);
  assert.deepEqual({ ...card.data, asset: undefined, preview: undefined, runId: undefined, createdAt: undefined, author: undefined },
    { asset: undefined, preview: undefined, runId: undefined, createdAt: undefined, author: undefined, name: 'Walk cycle mocap', animated: true, previewBytes: previewMp4().length,
      mocapSettings: { mocapType: 'upper_body', fps: 60, durationSec: 12.4 }, source: { nodeId: 'v', name: 'Walk cycle' }, bytes: skeletonFbx().length, usd: .2167 });
  assert.ok(board.edges.some(edge => edge.source === 'm' && edge.target === card.id));
  validateGraph(board);
  assert.deepEqual(Buffer.from(app.files.files.get(`assets/${card.data.asset}`).bytes), skeletonFbx());
  assert.deepEqual(Buffer.from(app.files.files.get(`assets/${card.data.preview}`).bytes), previewMp4());
  // What AIMoCap was sent: the documented body, the stored clip with its exact length, and the key only on the API.
  const [create, upload, complete] = app.aimocap.calls;
  assert.deepEqual(JSON.parse(create.body), { sourceFilename: 'clip.mp4', sourceDurationSec: 12.4, trimStartSec: 0, exportFps: 60, mocapType: 'upper_body', targetIds: ['default'] });
  assert.equal(upload.method, 'PUT'); assert.equal(upload.headers['content-type'], 'video/mp4'); assert.equal(upload.headers['content-length'], String(mp4(12.4).length));
  assert.deepEqual(new Uint8Array(upload.body), mp4(12.4)); assert.equal(upload.headers.authorization, undefined);
  assert.match(complete.url, /\/complete-upload$/);
  for (const call of app.aimocap.calls) assert.equal(call.headers.authorization === 'Bearer test-aimocap', call.url.startsWith(`${endpoint}/api/`), call.url);
  assert.deepEqual(app.directory.nanoUsage(lead), { usedToday: 1, spentTodayUsd: .2167, teamSpentUsd: .2167 });
  assert.deepEqual(app.directory.spending(lead).daily.map(({ kind, provider, outputs, usd }) => ({ kind, provider, outputs, usd })), [{ kind: 'mocap', provider: 'aimocap', outputs: 1, usd: .2167 }]);
  assert.ok(spendKinds.includes('mocap') && spendProviders.includes('aimocap'));
  // Nothing about the upload link reaches the shared record.
  assert.doesNotMatch(JSON.stringify(readCloudGraph(app.room.document)), /signature=|uploads\//);
});

runtimeTest('Mocap checks its limits before reserving: 50 MB files, 30-second clips and lengths read from the stored MP4', async t => {
  const app = await setup(t);
  app.files.files.set(`assets/${clip}`, { bytes: mp4(), size: maxMocapBytes + 1 });
  assert.deepEqual(await app.start(), { error: 'Mocap takes videos up to 50 MB.', status: 400 });
  assert.equal(app.aimocap.calls.length, 0); assert.deepEqual(app.directory.nanoUsage(lead), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  // The card never learned this clip's length: the room reads it from the moov box, prices it and tells AIMoCap.
  app.files.files.set(`assets/${clip}`, { bytes: mp4(8.5), size: mp4(8.5).length });
  set(app.room, graph => { delete graph.nodes.find(node => node.id === 'v').data.duration; return graph; });
  let started = await app.start(); await app.settle();
  assert.equal(runOf(app.room, started.run.id).status, 'completed', runOf(app.room, started.run.id).error);
  assert.deepEqual(JSON.parse(app.aimocap.calls[0].body), { sourceFilename: 'clip.mp4', sourceDurationSec: 8.5, trimStartSec: 0, exportFps: 30, mocapType: 'full_body', targetIds: ['default'] });
  assert.equal(runOf(app.room, started.run.id).usd, .15);
  // A 45-second clip is cut to its first 30 seconds and charged for those.
  set(app.room, graph => { graph.nodes.find(node => node.id === 'v').data.duration = 45; return graph; });
  app.aimocap.calls.length = 0; started = await app.start(); await app.settle();
  assert.equal(runOf(app.room, started.run.id).status, 'completed', runOf(app.room, started.run.id).error);
  assert.equal(JSON.parse(app.aimocap.calls[0].body).trimEndSec, 30); assert.equal(runOf(app.room, started.run.id).usd, .5);
  assert.equal(app.directory.nanoUsage(lead).teamSpentUsd, .65);
  // A clip that is not connected, or a second one, never reaches AIMoCap.
  set(app.room, graph => { graph.edges = []; return graph; });
  assert.deepEqual(await app.start(), { error: mocapReasons.none, status: 400 });
});

runtimeTest('refusals at create or admission cost nothing; credit and key errors pause the AIMoCap key; an admitted clip that is cancelled stays charged', async t => {
  for (const [stage, code] of [['create', 'export_fps_invalid'], ['create', 'api_target_unsupported'], ['complete', 'api_duration_limit_exceeded'], ['complete', 'api_concurrency_limit_exceeded'], ['complete', 'insufficient_api_v_credits']]) {
    await t.test(`${stage}: ${code}`, async t => {
      const app = await setup(t, { handler: fakeAimocapHandler({ delay: 0, failures: { [stage]: code } }) }), [kind, message] = mocapErrors[code], told = [];
      t.mock.method(app.directory, 'reportProblem', async problem => { told.push([problem.kind, problem.error]); });
      const started = await app.start(); await app.settle();
      const run = runOf(app.room, started.run.id);
      // Only the owner hears of an account that needs them; the board says that it does not work now.
      assert.deepEqual([run.status, run.error, run.count, run.usd], ['failed', ownersProblem(kind) ? unavailable : message, 0, 0]);
      assert.deepEqual(told, kind === 'bad_request' ? [] : [[kind, message]]);
      const { usedToday, teamSpentUsd, paused } = app.directory.nanoUsage(lead);
      assert.deepEqual([usedToday, teamSpentUsd, !!paused?.aimocap], [0, 0, code === 'insufficient_api_v_credits']);
      if (code !== 'insufficient_api_v_credits') return;
      // Everyone is refused at once for a while, and the status says so.
      const status = await (await app.request('/api/nano', { cookie: await app.cookie(lead) })).json();
      assert.equal(status.mocap.paused.reason, unavailable);
      assert.deepEqual(await app.start(), { error: unavailable, status: 503, paused: true });
    });
  }
  await t.test('a refused key', async t => {
    const app = await setup(t, { handler: async (request, response) => { response.writeHead(401, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ message: 'Invalid API key test-aimocap' })); } });
    const started = await app.start(); await app.settle();
    assert.deepEqual([runOf(app.room, started.run.id).status, runOf(app.room, started.run.id).error], ['failed', unavailable]);
    assert.equal((await app.start()).error, unavailable);
  });
  await t.test('a clip AIMoCap admits but cannot track is refunded there, so it costs nothing here', async t => {
    const inner = fakeAimocapHandler({ delay: 0 });
    const app = await setup(t, { handler: (request, response) => {
      if (request.method === 'GET' && /\/jobs\/[\da-f-]+$/.test(request.url)) { response.writeHead(200, { 'Content-Type': 'application/json' }); return response.end(JSON.stringify({ data: { job: { id: 'x', status: 'failed' }, events: [], result: null } })); }
      return inner(request, response);
    } });
    const started = await app.start(); await app.settle();
    const run = runOf(app.room, started.run.id);
    assert.deepEqual([run.status, run.count, run.usd], ['failed', 0, 0]); assert.match(run.error, /couldn’t track/);
    assert.deepEqual(app.directory.nanoUsage(lead), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  });
  await t.test('cancel after admission', async t => {
    let polled;
    const polling = new Promise(resolve => { polled = resolve; }), inner = fakeAimocapHandler({ delay: 60000 });
    const app = await setup(t, { handler: (request, response) => { if (request.method === 'GET' && /\/jobs\/[\da-f-]+$/.test(request.url)) polled(); return inner(request, response); } });
    const started = await app.start();
    await polling;
    assert.deepEqual(app.room.cancelNano({ runId: started.run.id, email: lead }), { ok: true });
    await app.settle();
    const run = runOf(app.room, started.run.id);
    assert.deepEqual([run.status, run.count, run.usd], ['cancelled', 0, .2167]);
    assert.deepEqual(app.directory.nanoUsage(lead), { usedToday: 0, spentTodayUsd: .2167, teamSpentUsd: .2167 });
    assert.equal(readCloudGraph(app.room.document).nodes.filter(node => node.type === 'model').length, 0);
  });
});

runtimeTest('Mocap needs the site key and the person’s 3D access; status reports both, with team figures only for admins', async t => {
  const app = await setup(t);
  const other = 'artist@studio.example', artist = { name: 'Artist', email: other };
  assert.deepEqual(await app.start(artist), { error: 'Mocap uses 3D access, which your account doesn’t have yet. Ask a site admin for access.', status: 403 });
  let status = await (await app.request('/api/nano', { cookie: await app.cookie(other, 'Artist') })).json();
  assert.deepEqual(status.mocap, { configured: true, allowed: false });
  app.directory.changeTeamAccess(lead, { model3d: { email: other, allowed: true } });
  status = await (await app.request('/api/nano', { cookie: await app.cookie(other, 'Artist') })).json();
  assert.deepEqual(status.mocap, { configured: true, allowed: true, dailyUsd: 100, spentTodayUsd: 0, dailyImages: 100, usedToday: 0 });
  assert.equal((await (await app.request('/api/nano', { cookie: await app.cookie(lead) })).json()).mocap.monthlyUsd, 100);
  delete app.env.AIMOCAP_API_KEY;
  assert.deepEqual(await app.start(), { error: 'Mocap isn’t set up on this site. Ask the site owner to add an AIMoCap key.', status: 503 });
  assert.deepEqual((await (await app.request('/api/nano', { cookie: await app.cookie(lead) })).json()).mocap, { configured: false, allowed: true });
});

runtimeTest('agents add, connect, set and run a Mocap node over MCP, and read the result from the board', async t => {
  const app = await setup(t, { graph: { nodes: [video(), { id: 'i', type: 'image', position: { x: 0, y: 400 }, data: { asset: '11111111-1111-1111-1111-111111111111.png' } }], edges: [], groups: [], runs: [] } });
  const call = async (tool, args) => app.room.mcp({ tool, args, user, siteOrigin: 'http://localhost:8787' });
  for (const name of ['add_mocap_node', 'update_node', 'start_run', 'get_board']) assert.match(toolByName.get(name).description, /Mocap/);
  const added = await call('add_mocap_node', { videoId: 'v', body: 'upper_body', fps: 24 });
  assert.ok(added.value?.nodeId, added.error);
  assert.deepEqual([added.value.generation.applied, added.value.generation.usd], [{ mocapType: 'upper_body', mocapFps: 24 }, .2167]);
  const nodeId = added.value.nodeId;
  assert.match((await call('add_mocap_node', { videoId: 'i' })).error, /must be videos/);
  assert.match((await call('connect_nodes', { source: 'i', target: nodeId })).error, /must be videos/);
  set(app.room, graph => { graph.nodes.push({ ...video('w'), position: { x: 0, y: 800 } }); return graph; });
  assert.match((await call('connect_nodes', { source: 'w', target: nodeId })).error, /takes one video/);
  const updated = await call('update_node', { nodeId, mocapBody: 'full_body', mocapFps: 120 });
  assert.deepEqual(updated.value.generation.applied, { mocapType: 'full_body', mocapFps: 120 });
  assert.match((await call('update_node', { nodeId: 'v', mocapFps: 60 })).error, /Mocap nodes only/);
  const shown = (await call('get_board', {})).value.nodes.find(node => node.id === nodeId);
  assert.deepEqual([shown.data.task, shown.data.mocapType, shown.data.mocapFps], ['mocap', undefined, 120]);
  const started = await call('start_run', { nodeId });
  assert.deepEqual([started.value?.generator, started.value?.status], ['aimocap', 'running'], started.error);
  await app.settle();
  const result = (await call('get_board', {})).value.nodes.find(node => node.type === 'model');
  assert.deepEqual([result.data.animated, result.data.mocapSettings.fps, result.data.source.nodeId], [true, 120, 'v']);
  delete app.env.AIMOCAP_API_KEY;
  assert.match((await call('add_mocap_node', {})).error, /isn’t set up/);
});
