import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { tripoClient } from '../cloud/tripo.mjs';
import { fakeFalHandler } from '../scripts/fake-fal.mjs';
import { picture } from '../scripts/fake-image.mjs';
import { validateFbx, validateGlb } from '../src/model-assets.mjs';

const base = 'https://openapi.tripo3d.ai/v3', fileUrl = 'https://cdn.tripo3d.ai/cube.glb', posterUrl = 'https://cdn.tripo3d.com/cube.png';
const ok = data => Response.json({ code: 0, data });
const fail = (status, code, message, headers) => Response.json({ code, message }, { status, headers });
const input = { model: 'P2-20260801', inputs: [{ front: 'front-token' }, { back: 'back-token' }], quad: true };
const png = picture('Tripo test');
const flush = () => new Promise(resolve => setImmediate(resolve));

test('Tripo v3 uploads multipart, creates with the view tokens and polls until the actual cost arrives', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const statuses = ['queued', 'running', 'success'], calls = [];
  const client = tripoClient({ key: 'fake', fetcher: async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect, 'manual');
    if (url === fileUrl) { assert.equal(options.headers, undefined); return new Response('model'); }
    assert.equal(options.headers.Authorization, 'Bearer fake');
    if (url === base + '/files') {
      assert.equal(options.method, 'POST'); assert.equal(options.headers['Content-Type'], undefined);
      const file = options.body.get('file');
      assert.equal(file.type, 'image/png'); assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from(png));
      return ok({ file_token: 'front-token' });
    }
    if (url === base + '/generation/multiview-to-model') {
      assert.equal(options.method, 'POST'); assert.deepEqual(JSON.parse(options.body), input);
      return ok({ task_id: 'task-1' });
    }
    assert.equal(url, base + '/tasks/task-1');
    return ok({ status: statuses.shift(), credits_consumed: 103.25, output: { model_url: fileUrl, rendered_image_url: posterUrl } });
  } });
  assert.equal(await client.upload(png, 'image/png'), 'front-token');
  const costs = [], result = client.wait(await client.create(input), usd => costs.push(usd));
  await flush();
  assert.equal(statuses.length, 2);
  t.mock.timers.tick(1999); await flush(); assert.equal(statuses.length, 2);
  t.mock.timers.tick(1); await flush(); assert.equal(statuses.length, 1);
  t.mock.timers.tick(2000);
  assert.deepEqual(await result, { url: fileUrl, thumbnail: posterUrl });
  assert.equal(await (await client.file(fileUrl)).text(), 'model');
  assert.equal(calls.length, 6); assert.deepEqual(costs, [1.0325]);
});

test('Tripo maps request errors and terminal task failures without treating task errors as key failures', async () => {
  for (const [status, code, kind, message] of [[403, 2010, 'billing', /out of credits/], [401, 2, 'key', /TRIPO_API_KEY/], [200, 1002, 'key', /rejected/],
    [400, 2008, 'bad_request', /policy/], [400, 1004, 'bad_request', /policy/], [500, 1000, 'upstream', /policy/]]) {
    let requests = 0;
    const client = tripoClient({ key: 'fake', fetcher: async () => { requests++; return fail(status, code, 'Provider policy detail'); } });
    await assert.rejects(client.create(input), error => error.kind === kind && message.test(error.message));
    assert.equal(requests, 1);
  }
  for (const status of ['failed', 'cancelled', 'banned', 'expired']) {
    const costs = [];
    const client = tripoClient({ key: 'fake', fetcher: async () => ok({ status, error_code: 2, error_message: 'Task failed.' }) });
    await assert.rejects(client.wait('task', usd => costs.push(usd)), error => error.kind === (status === 'banned' ? 'bad_request' : 'upstream') && /Task failed/.test(error.message));
    assert.deepEqual(costs, [0]);
  }
});

test('Tripo honors Retry-After and bounds retries to definite throttling rejections', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const client = tripoClient({ key: 'fake', fetcher: async () => ++calls === 1 ? fail(429, 2000, 'All five slots are in use.', { 'Retry-After': '3' }) : ok({ task_id: 'accepted' }) });
  const task = client.create(input); await flush();
  t.mock.timers.tick(2999); await flush(); assert.equal(calls, 1);
  t.mock.timers.tick(1); assert.equal(await task, 'accepted'); assert.equal(calls, 2);
  for (const response of [() => { throw new TypeError('network closed'); }, () => ok({}), () => fail(500, 2000, 'ambiguous')]) {
    calls = 0;
    const uncertain = tripoClient({ key: 'fake', fetcher: async () => { calls++; return response(); } });
    await assert.rejects(uncertain.create(input));
    assert.equal(calls, 1);
  }
  calls = 0;
  const throttled = tripoClient({ key: 'fake', fetcher: async () => { calls++; return fail(429, 1007, 'rate limit', { 'Retry-After': '1' }); } });
  const failed = assert.rejects(throttled.create(input), error => error.kind === 'busy');
  for (let step = 0; step < 5; step++) { await flush(); t.mock.timers.tick(1000); }
  await failed; assert.equal(calls, 5);
});

test('Tripo aborts during polling and retry waits without sending a remote cancel', async () => {
  for (const [response, invoke] of [[() => ok({ status: 'running' }), client => client.wait('task', () => assert.fail('No result yet'))],
    [() => fail(429, 1007, 'Too many requests', { 'Retry-After': '30' }), client => client.create(input)]]) {
    const ctl = new AbortController(), requests = [];
    const client = tripoClient({ key: 'fake', signal: ctl.signal, fetcher: async (url, { signal, method }) => { assert.equal(signal, ctl.signal); requests.push([url, method]); return response(); } });
    const finished = assert.rejects(invoke(client), { name: 'AbortError' });
    await flush(); ctl.abort(); await finished;
    assert.equal(requests.length, 1);
  }
});

test('Tripo downloads restrict hosts and redirects and preserve actual cost when a result URL is rejected', async () => {
  const unsafe = ['https://tripo3d.ai.attacker.test/cube', 'https://faketripo3d.ai/cube', 'http://cdn.tripo3d.ai/cube', 'https://me:secret@cdn.tripo3d.ai/cube', 'http://127.0.0.1:8841/cube'];
  const costs = [], client = tripoClient({ key: 'fake', fetcher: async (url, init) => {
    if (url === base + '/tasks/task') return ok({ status: 'success', credits_consumed: 50, output: { model_url: fileUrl, rendered_image_url: unsafe[0] } });
    assert.equal(url, fileUrl); assert.equal(init.redirect, 'manual'); assert.equal(init.headers, undefined);
    return Response.redirect(unsafe[0]);
  } });
  for (const url of unsafe) await assert.rejects(client.file(url), /unsafe/);
  await assert.rejects(client.wait('task', usd => costs.push(usd)), /unsafe/);
  assert.deepEqual(costs, [.5]);
  await assert.rejects(client.file(fileUrl), /Could not download/);
  const loopback = tripoClient({ key: 'fake', endpoint: 'http://127.0.0.1:8840/v3', fetcher: async () => new Response('local') });
  assert.equal(await (await loopback.file('http://127.0.0.1:8840/cube')).text(), 'local');
  await assert.rejects(loopback.file('http://127.0.0.1:8841/cube'), /unsafe/);
});

test('the stand serves Tripo multipart and queued, running, GLB/FBX and render results without opening a port', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const log = t.mock.method(console, 'log', () => {}), handler = fakeFalHandler({ delay: 3000 }), origin = 'http://127.0.0.1:8840';
  const fetcher = async (url, options) => {
    const req = new Request(url, options), parsed = new URL(req.url), body = req.body ? Buffer.from(await req.arrayBuffer()) : null;
    const incoming = Object.assign(Readable.from(body ? [body] : []), { method: req.method, url: parsed.pathname, headers: { host: parsed.host, ...Object.fromEntries(req.headers) } });
    let status, headers, bytes;
    await handler(incoming, { writeHead: (s, h) => { status = s; headers = h; }, end: result => { bytes = result; } });
    return new Response(bytes, { status, headers });
  };
  const client = tripoClient({ key: 'fake', endpoint: origin, fetcher }), front = await client.upload(png, 'image/png'), back = await client.upload(png, 'image/png');
  for (const [model, quad, validate] of [['P2-20260801', true, validateFbx], ['P1-20260311', false, validateGlb]]) {
    const sent = { model, quad, inputs: [{ front }, { back }] }, id = await client.create(sent), url = origin + '/v3/tasks/' + id;
    const check = async () => (await (await fetcher(url, { headers: { Authorization: 'Bearer fake' } })).json()).data;
    assert.ok(log.mock.calls.at(-1).arguments[0].endsWith(JSON.stringify(sent)));
    assert.equal((await check()).status, 'queued');
    t.mock.timers.tick(1000); assert.equal((await check()).status, 'running');
    t.mock.timers.tick(2000);
    const costs = [], result = await client.wait(id, usd => costs.push(usd));
    validate(new Uint8Array(await (await client.file(result.url)).arrayBuffer()));
    assert.equal((await client.file(result.thumbnail)).headers.get('Content-Type'), 'image/png');
    assert.deepEqual(costs, [quad ? 1.1 : .5]);
  }
});
