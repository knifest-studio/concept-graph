import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import * as Y from 'yjs';
import { NanoError } from '../cloud/nano-banana.mjs';
import { callOutcome, endCall, finishedCalls, interruptedError, maxRestarts, restartable, restartPlan, restartWithin, settledCalls, watchEvery } from '../cloud/run-restart.mjs';
import { applyLocalGraph, readCloudGraph } from '../src/cloud-sync.mjs';
import { sentJson } from './sent-body.mjs';

// A room is stopped in the middle of a generation and another instance starts from what it had stored. Only Cloudflare's
// base class and the providers are replaced; rooms, the directory, Yjs and SQL run for real.
let DatabaseSync, BoardRoom, Directory;
if (nodeModule.registerHooks) {
  ({ DatabaseSync } = await import('node:sqlite'));
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'cloudflare:workers') return nextResolve(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent('export const env = {}; export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }'), shortCircuit: true };
    }
  });
  try { ({ BoardRoom, Directory } = await import('../cloud/worker.mjs')); }
  finally { hooks.deregister(); }
}
const runtimeTest = nodeModule.registerHooks ? test : test.skip;

function png(width = 640, height = 480) {
  const bytes = new Uint8Array(33), view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]); view.setUint32(16, width); view.setUint32(20, height); bytes.set([8, 2, 0, 0, 0], 24);
  return bytes;
}
const b64 = bytes => Buffer.from(bytes).toString('base64');
const usage = { total_input_tokens: 1500, total_output_tokens: 1280, output_tokens_by_modality: [{ modality: 'image', tokens: 1120 }] };
const drawn = (...images) => Response.json({ id: 'one', object: 'interaction', status: 'completed', model: 'gemini-nano-banana-3', steps: [{ type: 'model_output', content: (images.length ? images : [png()]).map(bytes => ({ type: 'image', mime_type: 'image/png', data: b64(bytes) })) }], usage });
const described = text => Response.json({ id: 'two', object: 'interaction', status: 'completed', model: 'gemini', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }], usage: { total_input_tokens: 1500, total_output_tokens: 80 } });
const gptDrawn = () => Response.json({ created: 1, data: [{ b64_json: b64(png(1024, 1024)) }], usage: { input_tokens: 100, output_tokens: 1000, input_tokens_details: { text_tokens: 100, image_tokens: 0 } } });
const refusal = () => Response.json({ error: { code: 'invalid_argument', message: 'Bad request' } }, { status: 400 });
// An answer that never comes; like a real request it ends with its signal.
const never = signal => new Promise((resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError'))));
const lead = { name: 'Lead', email: 'lead@studio.example', color: '#345678' };
const picture = number => `12345678-1234-1234-1234-12345678900${number}.png`;
const empty = { nodes: [], edges: [], groups: [], runs: [] };
const board = (data = {}, images = 1) => ({ ...empty,
  nodes: [{ id: 'p', type: 'text', position: { x: 80, y: 40 }, data: { text: 'A courier robot at dawn', generator: 'nano-banana', ...data } },
    ...Array.from({ length: images }, (_, index) => ({ id: `i${index}`, type: 'image', position: { x: -400, y: index * 400 }, data: { asset: picture(index), caption: `View ${index + 1}`, pixels: { width: 640, height: 480 } } }))],
  edges: Array.from({ length: images }, (_, index) => ({ id: `e${index}`, source: `i${index}`, target: 'p' })) });
const until = async (done, what) => { for (const end = Date.now() + 5000; !done();) { assert.ok(Date.now() < end, `waited too long for ${what || done}`); await new Promise(resolve => setTimeout(resolve, 1)); } };

function site(t, answer) {
  const database = new DatabaseSync(':memory:'), files = new Map(), values = new Map(), calls = [], told = [];
  t.after(() => database.close());
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  let directory;
  const env = { SESSION_SECRET: 'test', GEMINI_API_KEY: 'gemini', OPENAI_API_KEY: 'openai', FAL_KEY: 'fal', NANO_BANANA_ALLOWED: '@studio.example', NANO_BANANA_DAILY_IMAGES: '100', NANO_BANANA_MONTHLY_USD: '100', SITE_OWNER_EMAIL: lead.email,
    Directory: { idFromName: name => name, get: () => directory },
    FILES: {
      async put(key, bytes, metadata) { files.set(key, { bytes: new Uint8Array(bytes), ...metadata }); },
      async get(key) { const file = files.get(key); return file ? { size: file.bytes.length, arrayBuffer: async () => file.bytes.slice().buffer, get body() { return new Blob([file.bytes]).stream(); } } : null; },
      async head(key) { return files.has(key) ? { size: files.get(key).bytes.length } : null; },
      async list() { return { objects: [], truncated: false }; }, async delete() {},
    } };
  directory = new Directory({ storage: { sql } }, env);
  directory.reportProblem = problem => { told.push(problem); };
  const { id: name } = directory.createBoard('Robots');
  for (let index = 0; index < 4; index++) files.set(`assets/${picture(index)}`, { bytes: png() });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const call = { url: String(url), method: init?.method || 'GET', body: init?.body ? await sentJson(init) : null };
    return answer(calls.push(call), call, init?.signal);
  });
  // As the room's own storage, which copies what is put in. Nothing a stopped instance does counts any more: not what it
  // stores, nor what it tells the directory.
  const start = async ({ delay = 0 } = {}) => {
    const waits = [], life = { over: false }, alive = work => (...args) => life.over ? undefined : work(...args);
    const alarm = { at: values.get('test:alarm') ?? null };
    const storage = { kv: { get: key => structuredClone(values.get(key)), put: alive((key, value) => { values.set(key, structuredClone(value)); }), delete: alive(key => values.delete(key)) },
      transactionSync: work => work(), get: async key => values.get(key), put: alive(async (key, value) => { values.set(key, value); }),
      getAlarm: async () => alarm.at, setAlarm: alive(async at => { alarm.at = at; values.set('test:alarm', at); }) };
    const own = { ...env, Directory: { ...env.Directory, get: () => life.over ? new Proxy({}, { get: () => async () => null }) : directory } };
    const room = new BoardRoom({ storage, id: { name }, waitUntil: promise => waits.push(promise), blockConcurrencyWhile: work => work(), getWebSockets: () => [] }, own);
    room.restartDelay = delay;
    const settle = async () => { for (let done = -1; done !== waits.length;) { done = waits.length; await Promise.all(waits); } };
    // Its calls end too, only so that nothing keeps the test waiting.
    const stop = async () => { life.over = true; for (const job of room.nanoJobs.values()) job.controller.abort(); await settle(); };
    t.after(async () => { await stop(); room.document.destroy(); });
    // Cloudflare takes the alarm away before it calls the room, and keeps one that was set meanwhile.
    const ring = async () => { alarm.at = null; values.delete('test:alarm'); await room.onAlarm(); };
    await room.setName(name);
    return { room, alarm, ring, stop, settle };
  };
  const spent = () => { const { usedToday, teamSpentUsd } = directory.nanoUsage(lead.email); return [usedToday, Math.round(teamSpentUsd * 1e6)]; };
  const open = () => sql.exec('SELECT COUNT(*) AS count FROM nano_usage WHERE open = 1').toArray()[0].count;
  const seed = (room, graph) => applyLocalGraph(room.document, graph, empty, 'seed');
  const begin = room => room.startNano({ nodeId: 'p', settings: 2, requester: lead, siteOrigin: 'https://boards.example' });
  return { env, directory, files, values, calls, told, start, seed, begin, spent, open, tracked: () => values.get('variants:reserved'), sent: count => until(() => calls.length >= count, `${count} calls`) };
}
const runOf = (room, id) => room.document.getMap('runs').get(id);
const micros = usd => Math.round(usd * 1e6), active = run => ['queued', 'running'].includes(run?.status);

test('only what costs cents is made again; a run goes on from its board and from what was stored with it', () => {
  assert.equal(restartable({ upscale: true }), true); assert.equal(restartable({}), true);
  for (const request of [{ model3d: true }, { video: true }, { mocap: true }]) assert.equal(restartable(request), false);
  const kept = (request, count) => ({ run: { id: 'r' }, request, estimates: Array(count).fill(.04) }), outputs = (...slots) => slots.map(slot => `r-output-${slot}`);
  // Four of six variants were sent; the first gave an image and the third was refused.
  const tracked = { started: 4, results: { 0: { placed: 1, usd: .039 }, 2: { placed: 0, usd: 0, problem: { kind: 'bad_request', message: 'No.' } } } };
  const plan = restartPlan(kept({}, 6), tracked, outputs(0));
  assert.deepEqual([plan.order, plan.lost, plan.next], [[1, 3, 4, 5], { 1: .04, 3: .04 }, 1]);
  assert.deepEqual(plan.results.map(result => !!result.finished), [true, false, true, false, false, false]);
  assert.deepEqual(plan.results.map(callOutcome).map(outcome => outcome.status), ['fulfilled', 'rejected', 'rejected', 'rejected', 'rejected', 'rejected']);
  const { reason } = callOutcome(plan.results[2]); assert.ok(reason instanceof NanoError); assert.deepEqual([reason.kind, reason.message], ['bad_request', 'No.']);
  assert.equal(callOutcome(plan.results[1]).reason, undefined);
  // The board shows an image more than was recorded: a tab brought it back, so one call fewer is lost.
  const more = restartPlan(kept({}, 6), tracked, outputs(0, 1));
  assert.deepEqual([more.order, more.lost, more.next], [[3, 4, 5], { 3: .04 }, 2]); assert.deepEqual(more.results[1], { placed: 1, usd: .04, finished: true });
  // A second stop adds to what the first one lost, but only for calls that had been sent again by then; and what a tab
  // brought back in between, and the board had not saved yet, is still no reason to make it again.
  assert.deepEqual(restartPlan(kept({}, 3), { started: 1, lost: { 0: .04, 2: .04 } }, []).lost, { 0: .08, 2: .04 });
  assert.deepEqual(restartPlan(kept({}, 3), { started: 0, lost: { 1: .04, 2: .04 } }, outputs(0)).order, [1, 2]);
  // Upscales have a number each, whatever order they came in.
  const upscale = restartPlan(kept({ upscale: true }, 3), { started: 3 }, outputs(1));
  assert.deepEqual([upscale.order, Object.keys(upscale.lost)], [[0, 2], ['0', '2']]);
  // Whether all of a stack arrived nobody knows, so what is there stays and the run says that it was interrupted.
  const layers = restartPlan(kept({ layers: true }, 2), { started: 1 }, outputs(0, 1, 2));
  assert.deepEqual([layers.order, layers.results[0]], [[1], { placed: 3, usd: .04, finished: true, problem: { kind: 'interrupted', message: interruptedError } }]);
  const control = restartPlan(kept({ imageControl: true, count: 2 }, 2), { started: 2 }, outputs(0, 1, 2));
  assert.deepEqual([control.order, control.results.map(result => [result.placed, result.problem?.kind])], [[], [[2, undefined], [1, 'interrupted']]]);
  // A description is on the board but is no image.
  assert.deepEqual(restartPlan(kept({ describe: true }, 1), { started: 1 }, outputs(0)).results, [{ placed: 0, usd: .04, finished: true }]);
});

test('calls are over when they gave something or failed for a reason the board can name; a given-up run settles each', () => {
  const results = [{ placed: 1, usd: .04 }, { placed: 0, usd: 0 }, { placed: 0, usd: .04 }, { placed: 0, usd: 0 }];
  endCall(results[0]); endCall(results[1], Object.assign(new NanoError('busy', 'Later.'), { failure: { status: 503 } })); endCall(results[2], new DOMException('Aborted', 'AbortError'));
  assert.deepEqual(finishedCalls(results), { 0: { placed: 1, usd: .04 }, 1: { placed: 0, usd: 0, problem: { kind: 'busy', message: 'Later.', failure: { status: 503 } } } });
  assert.deepEqual(callOutcome(results[1]).reason.failure, { status: 503 });
  const reservations = ['a', 'b', 'c', 'd', 'e'], estimates = Array(5).fill(.04);
  // a gave an image after an earlier try was lost, b and c were sent and lost (c for the second time), d and e never went.
  assert.deepEqual(settledCalls({ reservations, estimates, started: 3, results: { 0: { placed: 1, usd: .05 } }, lost: { 0: .04, 2: .04 } }).map(({ id, images, usd }) => [id, images, micros(usd)]),
    [['a', 1, 90000], ['c', 0, 80000], ['d', 0, 0], ['e', 0, 0]]);
  assert.deepEqual(settledCalls({ reservations: ['a'], estimates: [.01], started: 1, results: { 0: { placed: 5, usd: .01 } }, once: true }), [{ id: 'a', images: 1, usd: .01 }]);
  assert.deepEqual(settledCalls({ reservations: ['a', 'b'], sent: [1] }), [{ id: 'a', images: 0, usd: 0 }]);
});

runtimeTest('variants cut off by a restart are made again, those already there are kept, and every call is paid for once', async t => {
  let stopped = false;
  // The first two answer, the rest are under way when the room stops; everything after that answers.
  const app = site(t, (count, call, signal) => stopped || count <= 2 ? drawn() : never(signal));
  const first = await app.start();
  app.seed(first.room, board({ variants: 10 }));
  const { run: { id } } = await app.begin(first.room);
  await app.sent(6); await until(() => runOf(first.room, id).outputIds?.length === 2);
  await first.room.saveSnapshot();
  const estimate = app.tracked()[id].estimates[0]; assert.deepEqual([app.tracked()[id].started, Object.keys(app.tracked()[id].results)], [6, ['0', '1']]);
  await first.stop(); stopped = true;

  const second = await app.start();
  assert.equal(runOf(second.room, id).status, 'running');
  await second.settle();
  const run = runOf(second.room, id), graph = readCloudGraph(second.room.document);
  assert.deepEqual([run.status, run.error, run.count, run.answer], ['completed', undefined, 10, { restarts: 1 }]);
  assert.equal(new Set(run.outputIds).size, 10); assert.equal(graph.nodes.filter(node => node.data.runId === id).length, 10);
  assert.equal(graph.groups.length, 1); assert.equal(graph.groups[0].nodeIds.length, 10);
  // Four lost calls again and four that had never been sent.
  assert.equal(app.calls.length, 6 + 8);
  const actual = (app.spent()[1] - 4 * micros(estimate)) / 10;
  assert.equal(app.spent()[0], 10); assert.ok(actual > 30000 && actual < 45000, `each image costs what Google charges, not ${actual}`);
  assert.equal(app.open(), 0); assert.deepEqual([app.tracked(), app.values.get(`run:${id}`)], [undefined, undefined]);
  assert.deepEqual(app.told, []);
});

runtimeTest('a run the board had not saved yet goes on, and results a tab brings back are not made twice', async t => {
  let stopped = false, answering = 2;
  const app = site(t, (count, call, signal) => stopped || count <= answering ? drawn() : never(signal));
  const first = await app.start();
  app.seed(first.room, board({ variants: 4 }));
  await first.room.saveSnapshot();
  first.room.onSave = async () => {};
  const { run: { id } } = await app.begin(first.room);
  await app.sent(4); await until(() => runOf(first.room, id).outputIds?.length === 2);
  // A person's tab has everything, the stored board not even the run.
  const tab = new Y.Doc(); t.after(() => tab.destroy());
  Y.applyUpdate(tab, Y.encodeStateAsUpdate(first.room.document));
  await first.stop(); stopped = true;

  const second = await app.start({ delay: 30 });
  assert.equal(runOf(second.room, id), undefined);
  Y.applyUpdate(second.room.document, Y.encodeStateAsUpdate(tab));
  await second.settle();
  assert.deepEqual([runOf(second.room, id).status, runOf(second.room, id).count], ['completed', 4]); assert.equal(app.calls.length, 4 + 2);
  assert.equal(readCloudGraph(second.room.document).nodes.filter(node => node.data.runId === id).length, 4);
  assert.equal(app.spent()[0], 4); assert.equal(app.open(), 0);

  // The same with nobody there: the room knows the run from its own storage and makes all of it.
  stopped = false; answering = 0; second.room.onSave = async () => {};
  const { run: { id: lonely } } = await app.begin(second.room); await app.sent(10);
  await second.stop(); stopped = true;
  const third = await app.start();
  assert.equal(runOf(third.room, lonely), undefined);
  await third.settle();
  assert.deepEqual([runOf(third.room, lonely).status, runOf(third.room, lonely).count, app.calls.length], ['completed', 4, 14]);
});

runtimeTest('images a tab brings back late stay, and take nothing from those made again', async t => {
  for (const late of ['while the calls run', 'after the run']) await t.test(late, async t => {
    let stopped = false, release; const held = new Promise(resolve => { release = resolve; });
    const app = site(t, async (count, call, signal) => { if (!stopped) return count <= 2 ? drawn(png(100, 100)) : never(signal); await held; return drawn(png(200, 200)); });
    const first = await app.start(), tab = new Y.Doc(); t.after(() => tab.destroy());
    app.seed(first.room, board({ variants: 3 })); await first.room.saveSnapshot(); first.room.onSave = async () => {};
    const { run: { id } } = await app.begin(first.room);
    await app.sent(3); await until(() => runOf(first.room, id).outputIds?.length === 2);
    Y.applyUpdate(tab, Y.encodeStateAsUpdate(first.room.document));
    const pictures = doc => readCloudGraph(doc).nodes.filter(node => node.data.runId === id).map(node => node.data.asset), seen = pictures(tab);
    await first.stop(); stopped = true;

    // The room has gone on without them, and says so in the run; what it says counts, not what it said before.
    const second = await app.start(), back = () => Y.applyUpdate(second.room.document, Y.encodeStateAsUpdate(tab));
    assert.equal(second.room.document.clientID, first.room.document.clientID + 1);
    await app.sent(6); if (late === 'while the calls run') back();
    release(); await second.settle(); if (late === 'after the run') back();
    const run = runOf(second.room, id), shown = pictures(second.room.document), all = late === 'while the calls run' ? 5 : 3;
    assert.deepEqual([run.status, run.error, run.count, new Set(run.outputIds).size, shown.length, new Set(shown).size], ['completed', undefined, all, all, all, all]);
    assert.equal(shown.filter(asset => seen.includes(asset)).length, all - 3);
    assert.equal(readCloudGraph(second.room.document).groups[0].nodeIds.length, all); assert.equal(app.calls.length, 6);
  });
});

runtimeTest('layers of two answers never share a stack', async t => {
  let release, cut, placing = 0; const held = new Promise(resolve => { release = resolve; }), stopped = new Promise(resolve => { cut = resolve; });
  const app = site(t, async count => { if (count > 1) await held; return drawn(png(), png(), png()); }), { put } = app.env.FILES, first = await app.start(), tab = new Y.Doc(); t.after(() => tab.destroy());
  // The room stops with the first layer on the board and the second on its way.
  app.env.FILES.put = (key, ...given) => key.startsWith('assets/') && ++placing === 2 ? stopped : put(key, ...given);
  app.seed(first.room, board({ task: 'layers', text: '' })); await first.room.saveSnapshot(); first.room.onSave = async () => {};
  const { run: { id } } = await app.begin(first.room); await until(() => placing === 2, 'the second layer');
  Y.applyUpdate(tab, Y.encodeStateAsUpdate(first.room.document)); cut(); await first.stop();

  const second = await app.start(); await app.sent(2); Y.applyUpdate(second.room.document, Y.encodeStateAsUpdate(tab)); release(); await second.settle();
  const layers = doc => readCloudGraph(doc).nodes.filter(node => node.data.runId === id).map(node => [node.id, node.data.asset]);
  assert.equal(layers(tab).length, 1); assert.deepEqual(layers(second.room.document), layers(tab));
  assert.deepEqual([runOf(second.room, id).status, runOf(second.room, id).error], ['failed', interruptedError]); assert.equal(app.open(), 0);
});

runtimeTest('a refused variant is not sent again after a restart, and the run still says why', async t => {
  let stopped = false;
  const app = site(t, (count, call, signal) => count === 1 ? refusal() : stopped ? drawn() : never(signal));
  const first = await app.start();
  app.seed(first.room, board({ variants: 3 }));
  const { run: { id } } = await app.begin(first.room);
  await app.sent(3); await until(() => [...first.room.nanoJobs.values()][0].results?.[0].finished);
  await first.room.saveSnapshot();
  assert.deepEqual(Object.keys(app.tracked()[id].results), ['0']);
  await first.stop(); stopped = true;
  const second = await app.start(); await second.settle();
  const run = runOf(second.room, id);
  assert.deepEqual([run.status, run.count, app.calls.length], ['completed', 2, 3 + 2]); assert.match(run.error, /^1 of 3 variants failed: Nano Banana could not use this request/);
});

runtimeTest('every kind of image work is stored whole and goes on', async t => {
  const task = (name, data = {}) => ({ task: name, text: '', ...data });
  const kinds = {
    gpt: [{ generator: 'gpt-image', variants: 2 }, () => gptDrawn(), run => assert.equal(run.count, 2)],
    describe: [task('describe'), () => described('A robot by a door.'), (run, graph) => assert.ok(graph.nodes.some(node => node.type === 'text' && node.data.text === 'A robot by a door.'))],
    upscale: [task('upscale', { upscaler: 'nano-banana', upscale: 2 }), () => drawn(png(2560, 1920)), run => assert.equal(run.count, 2)],
    layers: [task('layers'), () => drawn(png(), png(), png()), run => assert.equal(run.count, 6)],
    // These go through fal.ai's queue, whose answers the other tests cover: here only that the same call goes out again.
    topaz: [task('upscale', { upscaler: 'topaz', upscale: 2 })], extract: [task('extract', { text: 'robot' })], vectorize: [task('vectorize')], controlnet: [task('controlnet', { text: 'A robot', controlType: 'canny' })],
  };
  for (const [kind, [data, respond, check]] of Object.entries(kinds)) await t.test(kind, async t => {
    let stopped = false;
    const app = site(t, (count, call, signal) => stopped && respond ? respond() : never(signal)), first = await app.start();
    const graph = board(data, 2); if (data.task) delete graph.nodes[0].data.generator;
    app.seed(first.room, graph);
    const started = await app.begin(first.room); assert.ok(started.run, JSON.stringify(started));
    const { id } = started.run;
    await until(() => app.tracked()?.[id]?.started > 0 && app.calls.length, `${kind} to be sent`); await first.room.saveSnapshot();
    const sent = app.calls.length, before = app.calls.map(call => call.url), { estimates, started: gone } = app.tracked()[id];
    assert.ok(app.values.get(`run:${id}`), 'the request can be stored');
    await first.stop(); stopped = true;
    const second = await app.start();
    assert.equal(active(runOf(second.room, id)), true);
    if (!respond) { await until(() => app.calls.length >= 2 * sent); assert.deepEqual(app.calls.slice(sent, 2 * sent).map(call => call.url).sort(), before.sort()); return; }
    await second.settle();
    const run = runOf(second.room, id);
    assert.deepEqual([run.status, run.error], ['completed', undefined]); check(run, readCloudGraph(second.room.document));
    assert.ok(app.spent()[1] > micros(estimates.slice(0, gone).reduce((sum, usd) => sum + usd, 0)), 'the lost calls stay in the month beside the new ones');
    assert.equal(app.open(), 0); assert.equal(app.tracked(), undefined);
  });
});

runtimeTest('an upscale that arrived is kept and only the other image is upscaled again', async t => {
  let stopped = false;
  const app = site(t, (count, call, signal) => stopped || count === 2 ? drawn(png(1280, 960)) : never(signal)), first = await app.start();
  const graph = board({ task: 'upscale', text: '', upscaler: 'nano-banana', upscale: 2 }, 2); delete graph.nodes[0].data.generator;
  app.seed(first.room, graph);
  const { run: { id } } = await app.begin(first.room);
  await app.sent(2); await until(() => runOf(first.room, id).outputIds?.length === 1);
  await first.room.saveSnapshot();
  const [kept] = runOf(first.room, id).outputIds;
  await first.stop(); stopped = true;
  const second = await app.start(); await second.settle();
  assert.deepEqual([runOf(second.room, id).status, [...runOf(second.room, id).outputIds].sort(), app.calls.length], ['completed', [`${id}-output-0`, `${id}-output-1`], 3]);
  assert.ok(runOf(second.room, id).outputIds.includes(kept));
});

runtimeTest('a run that keeps stopping its room is given up, told to the owner, and refunded for what was never sent', async t => {
  const app = site(t, (count, call, signal) => never(signal));
  let current = await app.start();
  app.seed(current.room, board({ variants: 6 }));
  const { run: { id } } = await app.begin(current.room);
  await app.sent(4); await current.room.saveSnapshot();
  const estimate = micros(app.tracked()[id].estimates[0]);
  for (let restart = 1; restart <= maxRestarts; restart++) {
    await current.stop(); current = await app.start(); await app.sent(4 * (restart + 1));
    assert.equal(app.tracked()[id].restarts, restart); assert.equal(runOf(current.room, id).status, 'running');
  }
  await current.stop(); const last = await app.start(); await last.settle();
  const run = runOf(last.room, id);
  assert.deepEqual([run.status, run.error, run.count], ['failed', interruptedError, 0]); assert.equal(app.calls.length, 4 * (maxRestarts + 1));
  assert.deepEqual(app.told.map(({ kind, run }) => [kind, run]), [['interrupted', id]]);
  // Three times four calls may have been billed; the last two of the six never went.
  assert.deepEqual(app.spent(), [0, 12 * estimate]); assert.equal(app.tracked(), undefined); assert.equal(app.values.get(`run:${id}`), undefined);
});

runtimeTest('an old run and a 3D model still end as interrupted', async t => {
  const app = site(t, (count, call, signal) => never(signal)), first = await app.start();
  app.seed(first.room, board());
  const { run: { id } } = await app.begin(first.room);
  await app.sent(1); await first.room.saveSnapshot(); await first.stop();
  const kept = app.values.get(`run:${id}`); kept.run.createdAt = new Date(Date.now() - restartWithin - 1000).toISOString();
  const second = await app.start(); await second.settle();
  assert.deepEqual([runOf(second.room, id).status, runOf(second.room, id).error, app.calls.length], ['failed', interruptedError, 1]);

  app.directory.changeTeamAccess(lead.email, { model3d: { email: lead.email, allowed: true } });
  const before = readCloudGraph(second.room.document), after = structuredClone(before), node = after.nodes.find(node => node.id === 'p');
  Object.assign(node.data, { task: 'model3d', text: '' }); delete node.data.generator;
  applyLocalGraph(second.room.document, after, before, 'edit');
  const model = await app.begin(second.room); assert.ok(model.run, JSON.stringify(model));
  await app.sent(2); await second.room.saveSnapshot(); await second.stop();
  assert.equal(app.values.get(`run:${model.run.id}`), undefined);
  const third = await app.start(); await third.settle();
  assert.equal(runOf(third.room, model.run.id).error, interruptedError);
});

runtimeTest('a run cancelled while its room waits for the tabs makes no call and settles what was lost', async t => {
  const app = site(t, (count, call, signal) => never(signal)), first = await app.start();
  app.seed(first.room, board({ variants: 6 }));
  const { run: { id } } = await app.begin(first.room);
  await app.sent(4); await first.room.saveSnapshot();
  const estimate = micros(app.tracked()[id].estimates[0]); await first.stop();
  const second = await app.start({ delay: 20 });
  assert.deepEqual(second.room.cancelNano({ runId: id, email: 'other@studio.example' }).status, 403);
  assert.deepEqual(second.room.cancelNano({ runId: id, email: lead.email }), { ok: true });
  await second.settle();
  assert.deepEqual([runOf(second.room, id).status, app.calls.length], ['cancelled', 4]);
  assert.deepEqual(app.spent(), [0, 4 * estimate]); assert.equal(app.open(), 0); assert.equal(app.tracked(), undefined);
});

runtimeTest('a run a tab knows to be over is only settled; the count of sent calls never goes down', async t => {
  const app = site(t, (count, call, signal) => never(signal)), first = await app.start();
  app.seed(first.room, board({ variants: 2 }));
  const { run: { id } } = await app.begin(first.room); await app.sent(2); await first.room.saveSnapshot();
  first.room.trackStarted(id, 0); assert.equal(app.tracked()[id].started, 2);
  const estimate = micros(app.tracked()[id].estimates[0]); await first.stop();
  const second = await app.start({ delay: 20 }), images = app.files.size;
  second.room.document.getMap('runs').set(id, { ...runOf(second.room, id), status: 'completed', finishedAt: new Date().toISOString() });
  const read = t.mock.method(app.env.FILES, 'get');
  await second.settle();
  assert.deepEqual([runOf(second.room, id).status, app.calls.length, app.files.size, app.open(), app.tracked()], ['completed', 2, images, 0, undefined]);
  assert.deepEqual(app.spent(), [0, 2 * estimate]); assert.equal(read.mock.callCount(), 0);
});

runtimeTest('usage the directory could not take is settled when the room next starts, for what each call gave', async t => {
  const app = site(t, () => drawn()), first = await app.start();
  app.seed(first.room, board({ variants: 2 }));
  t.mock.method(console, 'error', () => {});
  const { settleNanoMany } = app.directory; app.directory.settleNanoMany = () => { throw new Error('Away'); };
  const { run: { id } } = await app.begin(first.room); await first.settle();
  assert.deepEqual([runOf(first.room, id).status, app.open(), Object.keys(app.tracked()[id].results)], ['completed', 2, ['0', '1']]);
  const { results } = app.tracked()[id]; await first.stop();
  app.directory.settleNanoMany = settleNanoMany;
  const second = await app.start(); await second.settle();
  assert.deepEqual([app.open(), app.tracked(), app.calls.length], [0, undefined, 2]);
  assert.deepEqual(app.spent(), [2, micros(results[0].usd + results[1].usd)]);
});

runtimeTest('while something generates an alarm is close, so a stopped room starts without anybody on the board', async t => {
  let release; const held = new Promise(resolve => { release = resolve; });
  const app = site(t, async () => { await held; return drawn(); }), first = await app.start();
  app.seed(first.room, board());
  // The alarm for the board's next version is further off and gives way; it comes back once the run is over.
  first.alarm.at = Date.now() + 8 * 60 * 1000; app.values.set('version:at', Date.now() - 2 * 60 * 1000);
  const { run: { id } } = await app.begin(first.room); await app.sent(1);
  assert.ok(first.alarm.at <= Date.now() + watchEvery && first.alarm.at > Date.now());
  let saves = 0; const save = first.room.saveSnapshot; first.room.saveSnapshot = function () { saves++; return save.call(this); };
  await first.ring();
  assert.ok(first.alarm.at <= Date.now() + watchEvery && first.alarm.at > Date.now(), 'the next look is as close'); assert.equal(saves, 0);
  release(); await first.settle();
  assert.equal(runOf(first.room, id).status, 'completed');
  await first.ring();
  assert.ok(first.alarm.at > Date.now() + 7 * 60 * 1000, 'the version’s alarm is back');
  // One that is closer stays as it is.
  first.alarm.at = Date.now() + 1000; const soon = first.alarm.at; await first.room.watchRuns(); assert.equal(first.alarm.at, soon);
});

runtimeTest('a run a tab brings back after the room gave it up ends at the next alarm', async t => {
  const app = site(t, () => drawn()), { room, ring, settle } = await app.start();
  app.seed(room, board());
  const cut = { nodeId: 'p', status: 'running', by: { name: 'Lead' }, startedAt: new Date().toISOString() };
  room.document.getMap('runs').set('lost', { id: 'lost', provider: 'nano-banana', ...cut });
  room.document.getMap('runs').set('codex', { id: 'codex', ...cut });
  await ring(); await settle();
  assert.deepEqual([runOf(room, 'lost').status, runOf(room, 'lost').error, runOf(room, 'codex').status], ['failed', interruptedError, 'running']);
});
