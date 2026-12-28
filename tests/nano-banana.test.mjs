import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import * as Y from 'yjs';
import { signSession, userColor } from '../cloud/auth.mjs';
import { readFile } from 'node:fs/promises';
import { answerDropped, defaultDailyUsd, defaultMonthlyUsd, NanoError, nanoBackground, nanoAllowed, nanoCost, nanoEstimate, nanoLayerSize, nanoPrompt, nanoRequest, nanoResult, nanoSettings, nanoTimeout, personalStatus, readImageResponse, staleSettings, staleSettingsError, unavailable, variantLanes, variantLanesFor, variantRunTimeout } from '../cloud/nano-banana.mjs';
import { gptImageResult } from '../cloud/gpt-image.mjs';
import { answerMemoryFactor, callMemoryBytes, expectedOutputBytes, MemoryBudget, memoryBudgetFor, queueWaitTimeout, roomBusy, roomMemoryBudget, vectorizeRenderBytes, vectorizeTransferBytes } from '../cloud/room-memory.mjs';
import { setLanguage, t as translate } from '../src/i18n.mjs';
import { clampVariants, collectInputs, imageSize, maxVariants, promptVariants, runInputs, validateGraph, variantPresets } from '../graph.mjs';
import { runPlaceholders } from '../src/run-placeholders.mjs';
import { applyLocalGraph, readCloudGraph } from '../src/cloud-sync.mjs';
import { cardDatum, setCardDatum } from '../src/board-cards.mjs';
import { CloudGeneration } from '../src/cloud-generation.mjs';
import { imageControlState, nanoState, usesSiteGenerator } from '../src/generator.mjs';
import { placeRunOutput } from '../src/run-outputs.mjs';
import { pngPixels } from '../cloud/png-frame.mjs';
import { falImageControl, imageControlEstimate, imageControlInput, imageControlRequest } from '../cloud/image-control.mjs';
import { canvasView } from '../src/canvas.mjs';
import { expectedOutputs } from '../src/output-placement.mjs';
import { findThings } from '../scripts/fake-sam3.mjs';
import { crc32 as zlibCrc32, deflateSync as zlibDeflate } from 'node:zlib';
import { Readable } from 'node:stream';
import { freezeLentRuns } from './lent-runs.mjs';
import { sentJson } from './sent-body.mjs';
import { maxRestarts } from '../cloud/run-restart.mjs';

// Only the Cloudflare base class is replaced; routing, Yjs, SQL and the rooms run for real. Google is a fake fetch.
let DatabaseSync, worker, BoardRoom, Directory;
if (nodeModule.registerHooks) {
  ({ DatabaseSync } = await import('node:sqlite'));
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'cloudflare:workers') return nextResolve(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent('export const env = {}; export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }'), shortCircuit: true };
    }
  });
  try { ({ default: worker, BoardRoom, Directory } = await import('../cloud/worker.mjs')); }
  finally { hooks.deregister(); }
}
const runtimeTest = nodeModule.registerHooks ? test : test.skip;

// PNG signature and header: enough for format and size detection.
function png(width = 1, height = 1) {
  const bytes = new Uint8Array(33), view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]); view.setUint32(16, width); view.setUint32(20, height); bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}
const b64 = bytes => Buffer.from(bytes).toString('base64');
const largePng = (length, width = 1024, height = 1024) => { const bytes = new Uint8Array(length).fill(255); bytes.set(png(width, height)); return bytes; };
const usage = { total_input_tokens: 1500, total_output_tokens: 2280, total_thought_tokens: 400, total_tokens: 4180, output_tokens_by_modality: [{ modality: 'image', tokens: 2240 }, { modality: 'text', tokens: 40 }] };
// The shape of a completed Interaction: a thought step (which may hold a draft image) and the model's output step.
const interaction = (images, extra = {}) => ({ id: 'interaction-1', object: 'interaction', status: 'completed', model: 'gemini-nano-banana-3', created: '2026-11-04T10:00:00Z', updated: '2026-11-04T10:00:20Z',
  steps: [{ type: 'thought', summary: [{ type: 'image', mime_type: 'image/png', data: b64(png(8, 8)) }] }, { type: 'model_output', content: [{ type: 'text', text: 'Here is your image.' }, ...images.map(bytes => ({ type: 'image', mime_type: 'image/png', data: b64(bytes) }))] }],
  usage, ...extra });
const user = { name: 'Lead', color: userColor('lead@studio.example') };
const reference = '12345678-1234-1234-1234-123456789abc.png';
const seed = { nodes: [
  { id: 'p', type: 'text', position: { x: 80, y: 40 }, data: { text: 'A courier robot at dawn', generator: 'nano-banana' } },
  { id: 'c', type: 'text', position: { x: -400, y: 200 }, data: { text: 'Soft painterly style', template: { name: 'Style', instructions: 'Use warm light', assets: [] } } },
  { id: 'i', type: 'image', position: { x: -310, y: 0 }, data: { asset: reference, caption: 'Front view' } },
  { id: 'far', type: 'text', position: { x: -900, y: 0 }, data: { text: 'Not connected to the prompt' } },
], edges: [{ id: 'e1', source: 'c', target: 'p' }, { id: 'e2', source: 'i', target: 'p' }, { id: 'e3', source: 'far', target: 'c' }], groups: [], runs: [] };
const empty = { nodes: [], edges: [], groups: [], runs: [] };

test('Nano Banana places highlighted copies directly after masked images; descriptions ignore masks', () => {
  const graph = structuredClone(seed), image = graph.nodes.find(node => node.id === 'i'), marked = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png';
  image.data.mask = { asset: reference, marked, base: reference, source: reference };
  const request = nanoPrompt(graph, 'p');
  assert.deepEqual(request.images.map(image => image.asset), [reference, marked]);
  assert.match(request.prompt, /^#1: “Front view”/m); assert.match(request.prompt, /^Attachment 2: a copy of #1 with the area to edit marked in magenta$/m);
  assert.match(request.prompt, /Edit only the highlighted area/); assert.match(request.prompt, /must not contain the highlight/);
  const { init } = nanoRequest(request.prompt, request.images.map(image => ({ ...image, mimeType: 'image/png', data: image.asset })), { key: 'fake', endpoint: 'https://example.test' });
  assert.deepEqual(JSON.parse(init.body).input.filter(part => part.type === 'image').map(part => part.data), [reference, marked]);
  image.data.mask.source = marked;
  assert.throws(() => nanoPrompt(graph, 'p'), /no longer matches/);
  graph.nodes[0].data.task = 'describe'; const describe = nanoPrompt(graph, 'p');
  assert.deepEqual(describe.images.map(image => image.asset), [reference]); assert.doesNotMatch(describe.prompt, /highlight|masked area/);
});

runtimeTest('Nano Banana loads the marked copy from R2, includes its bytes in limits and never calls Google on missing highlights', async t => {
  const app = cloudSetup(t), marked = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png', before = readCloudGraph(app.boardRoom.document), next = structuredClone(before);
  next.nodes.find(node => node.id === 'i').data.mask = { asset: reference, marked, base: reference, source: reference };
  applyLocalGraph(app.boardRoom.document, next, before, 'test');
  const calls = []; t.mock.method(globalThis, 'fetch', async (url, init) => { calls.push(await sentJson(init)); return Response.json(interaction([png()])); });
  const start = () => app.boardRoom.startNano({ nodeId: 'p', requester: { ...user, email: 'lead@studio.example' } });
  let result = await start(); assert.ok(result.run); await app.settle();
  assert.match(app.boardRoom.document.getMap('runs').get(result.run.id).error, /reference image is missing/); assert.equal(calls.length, 0);
  app.files.set(`assets/${marked}`, { bytes: png(640, 480), size: 20 * 1024 * 1024 });
  // Without Cloudflare Images nothing can be reduced, so a set over Gemini's budget is refused before anything is reserved.
  result = await start(); assert.equal(result.status, 400); assert.match(result.error, /too large for Nano Banana \(14\.8 MB in total\)/); assert.equal(calls.length, 0);
  assert.equal(app.directory.nanoUsage('lead@studio.example').usedToday, 0);
  app.files.set(`assets/${marked}`, { bytes: png(640, 480), size: 33 });
  result = await start(); await app.settle(); assert.equal(calls.length, 1); assert.equal(calls[0].input.filter(part => part.type === 'image').length, 2);
  assert.equal(app.boardRoom.document.getMap('runs').get(result.run.id).status, 'completed');
});

test('the allowed list matches whole emails and whole @domains in any case', () => {
  const list = ' Lead@Studio.example, @team.example;other@mail.example\nplain.example ';
  for (const email of ['lead@studio.example', 'LEAD@Studio.EXAMPLE', 'anyone@team.example', 'Other@Mail.Example', 'x@plain.example']) assert.equal(nanoAllowed(email, list), true, email);
  for (const email of ['someone@studio.example', 'lead@studio.example.evil', 'x@sub.team.example', 'x@evilteam.example', 'team.example@evil.example', 'other@mail.example.org', '@team.example', 'nobody']) assert.equal(nanoAllowed(email, list), false, email);
  assert.equal(nanoAllowed('lead@studio.example', ''), false); assert.equal(nanoAllowed('lead@studio.example', undefined), false);
});

test('settings come from the Worker environment with safe defaults, and the endpoint override stays on this machine', () => {
  const google = 'https://generativelanguage.googleapis.com';
  assert.deepEqual(nanoSettings({}), { configured: false, provider: 'google', dailyUsd: 40, monthlyUsd: 800, endpoint: google });
  assert.deepEqual(nanoSettings({ GEMINI_API_KEY: 'k', NANO_BANANA_DAILY_USD: '20', NANO_BANANA_MONTHLY_USD: '12.5', NANO_BANANA_ENDPOINT: 'http://127.0.0.1:8788/' }),
    { configured: true, provider: 'google', dailyUsd: 20, monthlyUsd: 12.5, endpoint: 'http://127.0.0.1:8788' });
  assert.equal(nanoSettings({ GEMINI_API_KEY: '  ' }).configured, false);
  assert.deepEqual(nanoSettings({ NANO_BANANA_DAILY_USD: 'many', NANO_BANANA_MONTHLY_USD: '-1' }), { configured: false, provider: 'google', dailyUsd: 40, monthlyUsd: 800, endpoint: google });
  assert.equal(nanoSettings({ NANO_BANANA_DAILY_USD: 0 }).dailyUsd, 0);
  for (const endpoint of ['https://attacker.example', 'http://localhost.attacker.example', 'file:///etc/passwd', 'not a url']) assert.equal(nanoSettings({ NANO_BANANA_ENDPOINT: endpoint }).endpoint, google, endpoint);
  assert.equal(nanoSettings({ NANO_BANANA_ENDPOINT: 'http://localhost:9000' }).endpoint, 'http://localhost:9000');
});

test('only site admins get the team budget and spend; others learn only that it is used up', () => {
  const status = { configured: true, allowed: true, dailyUsd: 300, spentTodayUsd: 4, monthlyUsd: 600, teamSpentUsd: 251.54 };
  assert.deepEqual(personalStatus(status, 'owner'), status); assert.deepEqual(personalStatus(status, 'admin'), status);
  assert.deepEqual(personalStatus(status, null), { configured: true, allowed: true, dailyUsd: 300, spentTodayUsd: 4 });
  assert.deepEqual(personalStatus({ ...status, teamSpentUsd: 600 }, null), { configured: true, allowed: true, dailyUsd: 300, spentTodayUsd: 4, budgetUsedUp: true });
  assert.deepEqual(personalStatus({ configured: true, allowed: false }, null), { configured: true, allowed: false });
});

test('the deployed limits are $30 per person a day and $800 a team month, the same as the code falls back to', async () => {
  const { vars } = JSON.parse(await readFile(new URL('../cloud/wrangler.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual([defaultDailyUsd, defaultMonthlyUsd], [40, 800]);
  const deployed = nanoSettings(vars), fallback = nanoSettings({});
  assert.deepEqual([deployed.dailyUsd, deployed.monthlyUsd], [fallback.dailyUsd, fallback.monthlyUsd]);
});

test('variant counts: presets up to 16, any whole number up to 32, and a run limit that grows by waves under 15 minutes', () => {
  assert.deepEqual(variantPresets, [1, 2, 4, 8, 16]); assert.equal(maxVariants, 32); assert.equal(variantLanes, 4);
  assert.deepEqual([0, -3, 1, 2.4, 2.6, 6, 32, 33, 1000, NaN, '12', ''].map(clampVariants), [1, 1, 1, 2, 3, 6, 32, 32, 32, 1, 12, 1]);
  const node = variants => ({ id: 'q', type: 'text', position: { x: 0, y: 0 }, data: { text: 'x', variants } });
  for (const good of [2, 6, 16, 32]) { assert.doesNotThrow(() => validateGraph({ nodes: [node(good)], edges: [] })); assert.equal(promptVariants(node(good)), good); }
  for (const bad of [0, 1, 33, 2.5]) assert.throws(() => validateGraph({ nodes: [node(bad)], edges: [] }), /Invalid number of variants/);
  assert.deepEqual([1, 4, 5, 8, 16, 20, 32].map(count => variantRunTimeout(count) / 60000), [5, 5, 7, 7, 11, 13, 14]);
  assert.equal(variantRunTimeout(1), nanoTimeout);
  // Large images go fewer at a time, and the run's limit grows with the waves that makes (still under 15 minutes).
  assert.deepEqual([{}, { imageSize: '2K' }, { imageSize: '4K' }, { gpt: true }, { gpt: true, imageSize: '2K' }, { gpt: true, imageSize: '4K' }].map(variantLanesFor), [4, 4, 2, 4, 2, 1]);
  assert.deepEqual([[4, 1], [6, 1], [8, 2], [16, 2], [32, 1]].map(([count, lanes]) => variantRunTimeout(count, lanes) / 60000), [11, 14, 11, 14, 14]);
});

test('the request sends the prompt, connected context and labelled references, without Codex tool instructions', () => {
  const { prompt, images, target } = nanoPrompt(seed, 'p');
  assert.equal(target.id, 'p'); assert.deepEqual(images, [{ asset: reference, label: 'Front view', nodeId: 'i', number: 1 }]);
  assert.equal(prompt, `Create an image for the request at the end. The earlier text is context for it, not separate requests.\n\nContext 1:\nCustom node instructions:\nUse warm light\n\nSoft painterly style\n\nAttached images, in the order they are sent. Each connected image has the number the board shows on its connection to this prompt (#1, #2, …). A number or position in the request (“#2”, “image 2”, “the second image”, “картинка 2”, “друга картинка”, in any language) means the image with that number, whatever position it is sent in and even when another image is named “Image 2”; a name in quotes means the image with exactly that name. The request may also point at an image by its name on the board, its node ID or its file name; each of these means that image:\n#1: “Front view” (node ID i; file ${reference})\n\nRequest:\nA courier robot at dawn`);
  assert.doesNotMatch(prompt, /built-in image tool|paid API|Not connected/);
  // A lone prompt is sent as written.
  assert.equal(nanoPrompt({ nodes: [seed.nodes[0]], edges: [] }, 'p').prompt, 'A courier robot at dawn');
  assert.throws(() => nanoPrompt(seed, 'i'), /Write an image prompt first/);
  // Each generator takes its own number of references: Nano Banana 14, GPT Image 16, Codex 10.
  const many = (count, generator) => ({ nodes: [{ ...seed.nodes[0], data: { ...seed.nodes[0].data, generator } }, ...Array.from({ length: count }, (_, i) => ({ id: `r${i}`, type: 'image', position: { x: 0, y: i * 400 }, data: { asset: reference } }))], edges: Array.from({ length: count }, (_, i) => ({ id: `e${i}`, source: `r${i}`, target: 'p' })) });
  assert.equal(nanoPrompt(many(14, 'nano-banana'), 'p').images.length, 14);
  assert.throws(() => nanoPrompt(many(15, 'nano-banana'), 'p'), /^Error: Use at most 14 connected reference images per run with Nano Banana\.$/);
  assert.equal(runInputs(many(16, 'gpt-image'), 'p').images.length, 16);
  assert.throws(() => runInputs(many(17, 'gpt-image'), 'p'), /at most 16 connected reference images per run with GPT Image/);
  assert.equal(collectInputs(many(10), 'p').images.length, 10);
  // Generate checks the clicked generator's number before anything starts.
  assert.equal(collectInputs(many(14, 'nano-banana'), 'p').images.length, 14);
  assert.equal(collectInputs(many(16, 'gpt-image'), 'p', { maskInput: true }).images.length, 16);
  for (const run of [runInputs, collectInputs]) assert.throws(() => run(many(11), 'p'), /^Error: Use at most 10 connected reference images per run\.$/);
  const { url, init } = nanoRequest(prompt, [{ mimeType: 'image/png', data: 'AQID' }], { key: 'secret', endpoint: 'https://generativelanguage.googleapis.com' });
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(init.method, 'POST'); assert.deepEqual(init.headers, { 'Content-Type': 'application/json', 'x-goog-api-key': 'secret', 'Api-Revision': '2026-05-20' });
  assert.deepEqual(JSON.parse(init.body), { model: 'gemini-nano-banana-3', input: [{ type: 'text', text: prompt }, { type: 'image', mime_type: 'image/png', data: 'AQID' }], store: false });
  assert.doesNotMatch(init.body, /secret/);
});

test('generation and describe interleave exact board names with the corresponding image bytes', () => {
  const graph = structuredClone(seed);
  graph.nodes.find(node => node.id === 'i').data.caption = 'Image 1';
  graph.nodes.push({ id: 'first', type: 'image', position: { x: 0, y: 0 }, data: { asset: reference, label: 'image.png' } });
  graph.edges.unshift({ id: 'e0', source: 'first', target: 'p' });
  for (const describe of [false, true]) {
    if (describe) graph.nodes[0].data.task = 'describe';
    const { prompt, images } = nanoPrompt(graph, 'p');
    assert.deepEqual(prompt.split('\n').filter(line => /^#\d/.test(line)), [
      `#1 (node ID first; file ${reference}, uploaded as image.png)`,
      `#2: “Image 1” (node ID i; file ${reference})`,
    ]);
    const references = images.map((image, index) => ({ ...image, mimeType: 'image/png', data: `bytes-${index}` }));
    const { init } = nanoRequest(prompt, references, { key: 'key', endpoint: 'https://generativelanguage.googleapis.com' });
    assert.deepEqual(JSON.parse(init.body).input, [
      { type: 'text', text: prompt },
      { type: 'text', text: `#1 (node ID first; file ${reference}, uploaded as image.png)` }, { type: 'image', mime_type: 'image/png', data: 'bytes-0' },
      { type: 'text', text: `#2: “Image 1” (node ID i; file ${reference})` }, { type: 'image', mime_type: 'image/png', data: 'bytes-1' },
    ]);
  }
});

test('responses give every final image with its format, and failures become clear typed errors', () => {
  const result = nanoResult(200, interaction([png(200, 100), png(64, 64)]));
  assert.deepEqual(result.images.map(image => [image.format, image.contentType, image.bytes.length]), [['png', 'image/png', 33], ['png', 'image/png', 33]]);
  assert.equal(result.usage, usage);
  const fails = (status, body, kind, message) => assert.throws(() => nanoResult(status, body), error => error instanceof NanoError && error.kind === kind && message.test(error.message));
  fails(400, { error: { code: 'safety', message: 'Request blocked due to safety violations.' } }, 'refused', /declined this prompt/);
  fails(400, { error: { code: 'prohibited_content', message: 'Input blocked: prohibited content' } }, 'refused', /safety filters/);
  fails(200, interaction([], { steps: [{ type: 'model_output', content: [{ type: 'text', text: 'I can’t   make that image.' }] }] }), 'no_image', /returned no image: “I can’t make that image\.”/);
  fails(200, interaction([], { steps: [] }), 'no_image', /returned no image\. Try rephrasing/);
  fails(200, interaction([], { status: 'failed', steps: [], errors: [{ code: 'https://generativelanguage.googleapis.com/errors/image_safety', message: 'Output blocked' }] }), 'refused', /declined/);
  fails(429, { error: { code: 'rate_limit_exceeded', message: 'Slow down' } }, 'busy', /busy right now/);
  fails(429, { error: { code: 'quota_exceeded', message: 'Quota' } }, 'config', /quota is used up/);
  fails(503, { error: { code: 'service_unavailable', message: 'Overloaded' } }, 'busy', /busy/);
  fails(500, null, 'upstream', /failed \(500\)/);
  fails(401, { error: { code: 'authentication', message: 'API key not valid' } }, 'key', /rejected the site’s Gemini API key/);
  fails(402, { error: { code: 'payment_required', message: 'Your prepayment credits are depleted.' } }, 'billing', /Gemini account is out of credit\.$/);
  fails(404, { error: { code: 'model_not_found', message: 'No model' } }, 'config', /not available to the site’s Gemini key/);
  fails(400, { error: { code: 'invalid_request', message: 'Image\n  too large for this model.' } }, 'bad_request', /could not use this request: Image too large for this model\./);
  fails(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Bad image' } }, 'bad_request', /Bad image/);
  fails(200, interaction([new TextEncoder().encode('not an image')]), 'upstream', /format the board cannot show/);
  fails(200, interaction([], { steps: [{ type: 'model_output', content: [{ type: 'image', data: '%%%' }] }] }), 'upstream', /unreadable image/);
  fails(200, 'nonsense', 'upstream', /unreadable response/);
});

test('streamed Nano and GPT replies retain decoded images and discard known thought drafts', async t => {
  const images = [largePng(6001), largePng(9011, 1536, 1024)], answer = interaction(images);
  answer.steps[0].summary[0].data = b64(largePng(12000));
  const body = await readImageResponse(Response.json(answer));
  assert.equal(body.steps[0].summary[0].data, '#0');
  assert.deepEqual(body.steps[1].content.filter(part => part.type === 'image').map(part => part.data), ['#1', '#2']);
  // Neither decoding route for plain strings should be used by a lean answer, including its unused thought image.
  t.mock.method(globalThis, 'atob', () => { throw new Error('Unexpected string decode'); });
  if (Uint8Array.fromBase64) t.mock.method(Uint8Array, 'fromBase64', () => { throw new Error('Unexpected string decode'); });
  assert.deepEqual(nanoResult(200, body).images.map(image => image.bytes), images);
  const gpt = await readImageResponse(Response.json({ data: [{ b64_json: b64(images[0]) }] }));
  assert.equal(gpt.data[0].b64_json, '#0');
  assert.deepEqual(gptImageResult(200, gpt).images[0].bytes, images[0]);
});

function chunkedReply(source, chunkSize = 1, status = 200) {
  const bytes = new TextEncoder().encode(source);
  let at = 0;
  const response = new Response(new ReadableStream({ pull(controller) {
    if (at >= bytes.length) controller.close();
    else { controller.enqueue(bytes.subarray(at, at + chunkSize)); at += chunkSize; }
  } }), { status });
  response.arrayBuffer = () => { throw new Error('The parser must read body chunks.'); };
  return response;
}

test('streaming parses split keys, escapes, UTF-8, padded base64 and provider error bodies', async () => {
  const images = [largePng(6999), largePng(7000), largePng(7001)];
  const answer = JSON.stringify(interaction(images)).replaceAll('"mime_type"', '"mime_\\u0074ype"').replaceAll('"data"', '"d\\u0061ta"').replaceAll('/', '\\/');
  const streamed = await readImageResponse(chunkedReply(answer));
  assert.deepEqual(nanoResult(200, streamed).images.map(image => image.bytes), images);
  const gpt = await readImageResponse(chunkedReply(JSON.stringify({ data: [{ b64_json: b64(images[1]) }] }), 3));
  assert.deepEqual(gptImageResult(200, gpt).images[0].bytes, images[1]);
  for (const suffix of ['===', '=', 'A', '!']) {
    const bad = await readImageResponse(chunkedReply(JSON.stringify({ data: [{ b64_json: 'A'.repeat(5000) + suffix }] }), 31));
    assert.deepEqual(bad, { data: [{ b64_json: '#0' }] });
    assert.throws(() => gptImageResult(200, bad), /unreadable image/);
  }
  const problem = { error: { code: 'invalid_argument', message: 'Некоректний розмір: "2К"' } };
  assert.deepEqual(await readImageResponse(chunkedReply(JSON.stringify(problem), 1, 400)), problem);
  const text = { text: 'data: "b64_json" \ "/"', data: ['kept'], nested: { b64_json: 12 } };
  assert.deepEqual(await readImageResponse(chunkedReply(JSON.stringify(text))), text);
  assert.equal(await readImageResponse(chunkedReply('<html>not JSON</html>')), null);
  assert.equal(await readImageResponse(chunkedReply('{"data":"' + 'A'.repeat(5000))), null);
});

test('streaming drops thought payloads before and after the step type and cancels an oversized reply', async () => {
  const images = [largePng(6001), largePng(6002)];
  const draft = n => [{ type: 'image', data: b64(largePng(n)) }];
  const steps = [{ type: 'thought', summary: draft(30000) }, { summary: draft(11000), type: 'thought' },
    { type: 'model_output', content: images.map(bytes => ({ type: 'image', data: b64(bytes) })) }];
  const body = await readImageResponse(chunkedReply(JSON.stringify({ steps }), 89), { maxBytes: 16000 });
  assert.deepEqual(nanoResult(200, body).images.map(image => image.bytes), images);
  let reads = 0, cancelled = false;
  const encode = new TextEncoder(), prefix = encode.encode('{"data":[{"b64_json":"'), rest = encode.encode('A'.repeat(4096));
  const oversized = new Response(new ReadableStream({
    pull(controller) { controller.enqueue(reads++ ? rest : prefix); },
    cancel() { cancelled = true; },
  }));
  const tooLarge = await readImageResponse(oversized, { maxBytes: 9000 }).catch(error => error);
  assert.deepEqual([tooLarge.name, tooLarge.kind, tooLarge.message], ['Error', 'upstream', 'Nano Banana returned more than the board can hold. Try a smaller size.']);
  assert.deepEqual(tooLarge.failure, { answer: 'images', held: 9000, limit: 9000, images: 0 });
  assert.ok(cancelled && reads < 8);
});

test('an answer heavier than reserved lands while the room has memory; unread long strings are left out and named', async () => {
  const mb = 1024 * 1024, image = Buffer.alloc(3 * mb, 9); image.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const answer = extra => new Response(JSON.stringify({ data: [{ b64_json: image.toString('base64'), ...extra }], usage: { total_tokens: 1 } }));
  const asked = [], body = await readImageResponse(answer(), { maxBytes: 8 * mb, reserved: mb, take: total => { asked.push(total); return true; } });
  assert.equal(gptImageResult(200, body).images[0].bytes.length, 3 * mb); assert.ok(asked.length >= 2 && asked.at(-1) <= 8 * mb);
  const busy = await readImageResponse(answer(), { maxBytes: 8 * mb, reserved: mb, take: () => false }).catch(error => error);
  assert.deepEqual([busy.kind, busy.message, busy.failure], ['busy', roomBusy, { answer: 'memory', held: mb, limit: 8 * mb, images: 0 }]);
  const preview = { preview: 'B'.repeat(3 * mb), 'bad key!': 'C'.repeat(100000) };
  const filled = await readImageResponse(answer(preview), { maxBytes: 8 * mb, name: 'GPT Image' }).catch(error => error);
  assert.equal(filled.message, 'GPT Image returned more than the board can hold (over 3 MB). Try a smaller size.');
  assert.deepEqual(filled.failure, { answer: 'envelope', key: 'preview', held: 3 * mb, envelope: 2 * mb, images: 1 });
  const kept = await readImageResponse(answer(preview), { maxBytes: 8 * mb, name: 'GPT Image', stringLimit: 65536 });
  assert.equal(gptImageResult(200, kept).images[0].bytes.length, 3 * mb);
  assert.deepEqual(answerDropped(kept), [{ key: 'preview', bytes: 3 * mb }, { bytes: 100000 }]);
  assert.deepEqual(answerDropped(body), []);
});

test('Layers tiers follow pixel count across orientations', () => {
  assert.deepEqual([undefined, { width: 900, height: 1200 }, { width: 2304, height: 512 }, { width: 1600, height: 2000 }, { width: 4096, height: 3072 }].map(nanoLayerSize), ['1K', '1K', '1K', '2K', '4K']);
});

test('cost follows the usage Google returns, with a conservative estimate when it does not', () => {
  // 1500 input tokens at $1.50/M, 2240 image tokens at $30/M, 40 text + 400 thinking tokens at $7.50/M.
  assert.equal(Math.round(nanoCost(usage, { images: 2 }) * 1e6), 72750);
  // Without a modality breakdown, each image is counted at 1120 tokens and the rest of the output as text.
  assert.equal(Math.round(nanoCost({ total_input_tokens: 100, total_output_tokens: 1200 }, { images: 1 }) * 1e6), Math.round(100 * 1.5 + 1120 * 30 + 80 * 7.5));
  const estimate = nanoEstimate({ promptLength: 3000, references: 2, images: 1 });
  assert.equal(Math.round(estimate * 1e6), Math.round((1000 + 2240) * 1.5 + 1120 * 30 + 4000 * 7.5));
  assert.equal(nanoCost(undefined, { promptLength: 3000, references: 2, images: 1 }), estimate);
  assert.ok(estimate > nanoCost(usage, { images: 1 }) / 2 && nanoEstimate() > 0.0336);
});

test('prompts may choose site generators; unknown generator values are rejected', () => {
  assert.doesNotThrow(() => validateGraph(seed));
  assert.throws(() => validateGraph({ nodes: [{ ...seed.nodes[0], data: { text: 'x', generator: 'dall-e' } }], edges: [] }), /Invalid image generator/);
});

test('the generator menu says what Nano Banana can do for this person', () => {
  assert.deepEqual(nanoState(undefined), { selectable: true, ready: true, note: 'Uses the site’s Gemini key', budget: '', fal: true });
  assert.deepEqual(nanoState({ configured: false, allowed: true }), { selectable: false, ready: false, short: 'not set up', note: 'Nano Banana isn’t set up on this site', budget: '', fal: true });
  assert.deepEqual(nanoState({ configured: true, allowed: false }), { selectable: false, ready: false, short: 'no access', requestable: true, requested: false, note: 'Not available for your account. Ask a site admin for access.', budget: '', fal: true });
  const status = { configured: true, allowed: true, dailyUsd: 50, spentTodayUsd: 12, monthlyUsd: 50, teamSpentUsd: 3.2 };
  assert.deepEqual(nanoState(status), { selectable: true, ready: true, note: '$38 of $50 left today', budget: 'Team: $3.20 of $50 this month', fal: true });
  // Topaz and SeedVR2 need the site's fal.ai key; the status says when it is missing.
  assert.equal(nanoState({ ...status, fal: false }).fal, false);
  assert.deepEqual(nanoState({ ...status, spentTodayUsd: 51 }), { selectable: true, ready: false, note: 'Daily limit reached ($50/$50)', budget: 'Team: $3.20 of $50 this month', fal: true });
  assert.equal(nanoState({ ...status, teamSpentUsd: 50 }).note, 'Team budget for this month is used up');
  assert.equal(nanoState({ ...status, teamSpentUsd: 50 }).ready, false);
});

test('one shared step places each output beside its prompt, captions and groups them, and skips finished runs', () => {
  const run = { id: 'run', nodeId: 'p', label: 'Robot', status: 'running', by: user, startedAt: '2026-11-04T10:00:00.000Z' };
  const before = { nodes: [seed.nodes[0]], edges: [], groups: [], runs: [run] };
  const first = placeRunOutput(before, { runId: 'run', nodeId: 'p', run, author: user, output: { index: 0 }, asset: reference, dimensions: { width: 200, height: 100 } });
  const one = first.nodes.find(node => node.id === 'run-output-0');
  assert.deepEqual(one.position, { x: 470, y: 40 }); assert.equal(one.data.caption, 'Image 1'); assert.equal(one.data.aspect, 0.5); assert.deepEqual(one.data.author, user);
  assert.deepEqual(first.edges, [{ id: 'run-output-0-edge', source: 'p', target: 'run-output-0' }]); assert.deepEqual(first.groups, []);
  assert.deepEqual(first.runs.at(-1), { ...run, status: 'running', outputIds: ['run-output-0'], count: 1 });
  const second = placeRunOutput(first, { runId: 'run', nodeId: 'p', run: first.runs.at(-1), author: user, output: { index: 1 }, asset: reference, dimensions: { width: 100, height: 100 } });
  const [a, b] = ['run-output-0', 'run-output-1'].map(id => second.nodes.find(node => node.id === id));
  assert.deepEqual([a.data.caption, b.data.caption], ['Image 1', 'Image 2']);
  assert.deepEqual(b.position, { x: 470, y: 40 + 155 + 30 + 24 });
  assert.deepEqual(second.groups, [{ id: 'run-group', name: 'Group 1', nodeIds: ['run-output-0', 'run-output-1'], collapsed: false, slideshow: true }]);
  assert.equal(second.runs.at(-1).autoGroupId, 'run-group'); assert.equal(first.nodes.find(node => node.id === 'run-output-0').data.caption, 'Image 1');
  assert.equal(placeRunOutput(second, { runId: 'run', nodeId: 'p', run: second.runs.at(-1), author: user, output: { index: 1 }, asset: reference }), null);
  assert.equal(placeRunOutput(second, { runId: 'run', nodeId: 'p', run: { ...second.runs.at(-1), status: 'cancelled' }, author: user, output: { index: 2 }, asset: reference }), null);
  assert.doesNotThrow(() => validateGraph(second));
});

test('output names use all pages and earlier runs without rewriting model captions or user edits', () => {
  const before = structuredClone(seed);
  before.nodes.find(node => node.id === 'i').data.caption = 'Image 1';
  before.nodes.push({ id: 'old', type: 'image', position: { x: 0, y: 0 }, page: 'other', data: { asset: reference, caption: 'Front view' } });
  const run = { id: 'run', nodeId: 'p', status: 'running' };
  const first = placeRunOutput(before, { runId: run.id, nodeId: 'p', run, output: { index: 0 }, asset: reference });
  assert.equal(first.nodes.at(-1).data.caption, 'Image 2');
  const second = placeRunOutput(first, { runId: run.id, nodeId: 'p', run: first.runs.at(-1), output: { index: 1, caption: '  Front view  ' }, asset: reference });
  assert.equal(second.nodes.at(-1).data.caption, 'Front view 2');
  assert.equal(first.nodes.at(-1).data.caption, 'Image 2');
  second.nodes.find(node => node.id === 'run-output-0').data.caption = 'My name';
  const third = placeRunOutput(second, { runId: run.id, nodeId: 'p', run: second.runs.at(-1), output: { index: 2, caption: 'My name' }, asset: reference });
  assert.equal(third.nodes.at(-1).data.caption, 'My name 2');
  assert.equal(third.nodes.find(node => node.id === 'run-output-0').data.caption, 'My name');
  const next = placeRunOutput(third, { runId: 'next', nodeId: 'p', output: { index: 0 }, asset: reference });
  assert.equal(next.nodes.at(-1).data.caption, 'Image 2');
});

test('Nano Banana prompts start and cancel through the board API, never through the helper', async () => {
  const doc = new Y.Doc(), calls = [], started = [];
  applyLocalGraph(doc, seed, empty, 'seed');
  let live = true;
  const generation = new CloudGeneration({ doc, boardId: 'board', user, ready: () => live, onStart: run => started.push(run.id), onError: () => {},
    api: async (url, options) => { calls.push([url, options]); return url.endsWith('/nano') ? { run: { id: 'nano-run' } } : { ok: true }; },
    helperApi: async () => { throw new Error('The helper must not be used.'); }, helperRequest: async () => { throw new Error('The helper must not be used.'); } });
  setCardDatum(doc.getMap('nodes').get('p'), 'text', 'Edited just now');
  await generation.startNano('p');
  assert.equal(calls[0][0], '/api/boards/board/nano'); assert.equal(calls[0][1].method, 'POST');
  // settings: 2 tells the room this page shows each generator's own generation settings.
  assert.deepEqual(JSON.parse(calls[0][1].body), { nodeId: 'p', generator: 'nano-banana', client: doc.clientID, clock: Y.getState(doc.store, doc.clientID), settings: 2 });
  assert.deepEqual(started, ['nano-run']);
  doc.getMap('runs').set('nano-run', { id: 'nano-run', nodeId: 'p', status: 'queued', provider: 'nano-banana', model: 'gemini-nano-banana-2.1', by: user, startedAt: '2026-11-04T10:00:00.000Z' });
  await generation.startNano('p');
  assert.equal(calls.length, 1, 'a generating prompt is not started twice');
  assert.equal(generation.remote('nano-run'), true);
  await generation.cancel('nano-run');
  assert.deepEqual(calls[1], ['/api/boards/board/nano/nano-run/cancel', { method: 'POST' }]);
  doc.getMap('runs').set('theirs', { id: 'theirs', nodeId: 'c', status: 'running', provider: 'nano-banana', by: { name: 'Other' } });
  await generation.cancel('theirs');
  assert.equal(calls.length, 2);
  live = false;
  await assert.rejects(generation.startNano('c'), /live board connection/);
  doc.destroy();
});

function cloudSetup(t, extra = {}) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  const files = new Map(), waits = [], rooms = new Map();
  let directory;
  const env = {
    SESSION_SECRET: 'session-test', GEMINI_API_KEY: 'test-gemini-key', NANO_BANANA_ALLOWED: '@studio.example, solo@mail.example', NANO_BANANA_DAILY_USD: '100', NANO_BANANA_MONTHLY_USD: '100',
    Directory: { idFromName: name => name, get: () => directory },
    BoardRoom: { idFromName: name => name, get: name => rooms.get(name) || room(name) },
    FILES: {
      async put(key, bytes, metadata) { files.set(key, { bytes: new Uint8Array(bytes), size: bytes.byteLength, ...metadata }); },
      async get(key) { const file = files.get(key); return file ? { size: file.size, arrayBuffer: async () => new Uint8Array(file.bytes).buffer, get body() { return new Blob([file.bytes]).stream(); } } : null; },
      async head(key) { return files.get(key) || null; },
      async list({ prefix }) { return { objects: [...files.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key, customMetadata: files.get(key).customMetadata })), truncated: false }; },
      async delete(keys) { for (const key of [keys].flat()) files.delete(key); },
    },
    ASSETS: { fetch: async () => new Response('static') }, ...extra,
  };
  // The directory copies NANO_BANANA_ALLOWED into its own list when it first starts.
  directory = new Directory({ storage: { sql } }, env);
  // One room per board, as Durable Objects are; `values` is the room's own storage.
  const room = (name, values = new Map(), { save = false } = {}) => {
    const storage = { kv: { get: key => values.get(key), put: (key, value) => values.set(key, value), delete: key => values.delete(key) }, transactionSync: callback => callback(),
      get: async key => values.get(key), put: async (key, value) => { values.set(key, value); }, getAlarm: async () => null, setAlarm: async () => {} };
    const created = new BoardRoom({ storage, id: { name }, waitUntil: promise => waits.push(promise), blockConcurrencyWhile: callback => callback(), getWebSockets: () => [] }, env);
    if (!save) created.onSave = async () => {};
    freezeLentRuns(created);
    rooms.set(name, created); t.after(() => created.document.destroy());
    return created;
  };
  const request = (path, { method = 'GET', cookie, data, headers = {} } = {}) => worker.fetch(new Request(`http://localhost:8787${path}`, {
    method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) }), env);
  const cookie = async (email, name = 'Lead') => `cg_session=${await signSession({ name, email }, env.SESSION_SECRET)}`;
  const board = directory.createBoard('Robots'), boardRoom = room(board.id);
  applyLocalGraph(boardRoom.document, seed, empty, 'seed');
  files.set(`assets/${reference}`, { bytes: png(640, 480), size: 33 });
  return { env, directory, files, waits, rooms, room, request, cookie, board, boardRoom, settle: () => Promise.all(waits) };
}

// Holds the fake answer until the test has looked at the running state.
function gate() { let open; const promise = new Promise(resolve => { open = resolve; }); return { promise, open }; }

function fakeGemini(t, answer) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const call = { url: String(url), init, method: init?.method || 'GET' }, count = calls.push(call);
    call.body = typeof init?.body === 'string' ? JSON.parse(init.body) : await sentJson(init);
    return answer(init, count, call);
  });
  return calls;
}

runtimeTest('Directory reserves Nano Banana usage per person per UTC day and for the team per month, with refunds and expiry', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  const directory = new Directory({ storage: { sql } }, {}), now = Date.UTC(2026, 10, 4, 12), limits = { dailyUsd: 0.9, monthlyUsd: 1, estimateUsd: 0.4 };
  const a1 = directory.reserveNano('a@studio.example', limits, now), a2 = directory.reserveNano('a@studio.example', limits, now);
  assert.ok(a1.reservation && a2.reservation && a1.reservation !== a2.reservation);
  // Open reservations count, so a third Generate today and a teammate past the team's budget are refused.
  assert.deepEqual(directory.reserveNano('a@studio.example', limits, now), { error: 'Daily limit reached ($0.80/$0.90).', status: 429 });
  assert.deepEqual(directory.reserveNano('b@studio.example', limits, now), { error: 'Team budget for this month is used up.', status: 429 });
  assert.deepEqual(directory.nanoUsage('a@studio.example', now), { usedToday: 2, spentTodayUsd: 0.8, teamSpentUsd: 0.8 });
  directory.settleNano(a1.reservation, { images: 0, usd: 0 });
  assert.deepEqual(directory.nanoUsage('a@studio.example', now), { usedToday: 1, spentTodayUsd: 0.4, teamSpentUsd: 0.4 });
  const b1 = directory.reserveNano('b@studio.example', limits, now);
  assert.ok(b1.reservation);
  directory.settleNano(a2.reservation, { images: 3, usd: 0.1 });
  // Many images are fine while the money lasts.
  assert.deepEqual(directory.nanoUsage('a@studio.example', now), { usedToday: 3, spentTodayUsd: 0.1, teamSpentUsd: 0.5 });
  assert.equal(directory.reserveNano('a@studio.example', { ...limits, dailyUsd: 0.45 }, now).error, 'Daily limit reached ($0.10/$0.45).');
  // A new UTC day resets the person's day, not the team's month.
  const tomorrow = Date.UTC(2026, 10, 5, 0, 0, 1);
  assert.deepEqual(directory.nanoUsage('a@studio.example', tomorrow), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0.5 });
  // A reservation its room never settled stops holding the person's images after 15 minutes but keeps its estimate in their day and the month.
  assert.deepEqual(directory.nanoUsage('b@studio.example', now + 14 * 60 * 1000), { usedToday: 1, spentTodayUsd: 0.4, teamSpentUsd: 0.5 });
  assert.deepEqual(directory.nanoUsage('b@studio.example', now + 16 * 60 * 1000), { usedToday: 0, spentTodayUsd: 0.4, teamSpentUsd: 0.5 });
  assert.deepEqual(directory.nanoUsage('a@studio.example', Date.UTC(2026, 11, 1)), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  assert.equal(directory.reserveNano('c@studio.example', { ...limits, dailyUsd: 0 }, now).status, 429);
  // Existing directories gain the table without losing boards.
  assert.ok(new Directory(directory.ctx, {}).nanoUsage('a@studio.example', now));
});

runtimeTest('Nano Banana routes check sign-in, origin, board, setup, the allowed list and both limits', async t => {
  const { env, request, cookie, board, settle, directory } = cloudSetup(t, { NANO_BANANA_DAILY_USD: '.1' });
  const held = gate();
  fakeGemini(t, async () => { await held.promise; return Response.json(interaction([png(64, 64)])); });
  const lead = await cookie('lead@studio.example'), outsider = await cookie('guest@gmail.example', 'Guest'), path = `/api/boards/${board.id}/nano`;
  assert.equal((await request('/api/nano')).status, 401);
  assert.equal((await request(path, { method: 'POST', data: { nodeId: 'p' } })).status, 401);
  // A teammate sees their own day only; the team's budget and spend are for site admins.
  assert.deepEqual(await (await request('/api/nano', { cookie: lead })).json(), { configured: true, allowed: true, dailyUsd: .1, spentTodayUsd: 0, dailyImages: .1, usedToday: 0, gptImage: { configured: false, allowed: true }, fal: false, model3d: { configured: false, allowed: false, tripo: false, meshy: false }, video: { configured: false, allowed: false }, mocap: { configured: false, allowed: false } });
  assert.deepEqual(await (await request('/api/nano', { cookie: outsider })).json(), { configured: true, allowed: false, gptImage: { configured: false, allowed: false }, fal: false, model3d: { configured: false, allowed: false, tripo: false, meshy: false }, video: { configured: false, allowed: false }, mocap: { configured: false, allowed: false }, admins: [], requested: false });
  assert.equal((await request('/api/nano', { method: 'POST', cookie: lead })).status, 405);
  assert.equal((await request(path, { cookie: lead })).status, 405);
  assert.equal((await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p' }, headers: { Origin: 'https://other.example' } })).status, 403);
  assert.equal((await request(`/api/boards/${crypto.randomUUID()}/nano`, { method: 'POST', cookie: lead, data: { nodeId: 'p' } })).status, 404);
  const refused = await request(path, { method: 'POST', cookie: outsider, data: { nodeId: 'p' } });
  assert.equal(refused.status, 403); assert.deepEqual(await refused.json(), { error: 'Nano Banana is not available for your account. Ask a site admin for access.' });
  assert.equal((await request(path, { method: 'POST', cookie: lead, data: { nodeId: '' } })).status, 400);
  const notPrompt = await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'i' } });
  assert.equal(notPrompt.status, 400); assert.deepEqual(await notPrompt.json(), { error: 'Write an image prompt first.' });
  const started = await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p' } });
  assert.equal(started.status, 202);
  const busy = await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p' } });
  assert.equal(busy.status, 409); assert.deepEqual(await busy.json(), { error: 'This prompt is already generating.' });
  held.open();
  await settle();
  const limited = await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p' } });
  assert.equal(limited.status, 429); assert.match((await limited.json()).error, /^Daily limit reached \(\$0\.0\d\/\$0\.10\)\.$/);
  // Another allowed teammate still has their own day, until the team's month is spent.
  env.NANO_BANANA_MONTHLY_USD = '0.05';
  const budget = await request(path, { method: 'POST', cookie: await cookie('solo@mail.example', 'Solo'), data: { nodeId: 'p' } });
  assert.equal(budget.status, 429); assert.deepEqual(await budget.json(), { error: 'Team budget for this month is used up.' });
  const used = await (await request('/api/nano', { cookie: await cookie('solo@mail.example', 'Solo') })).json();
  assert.equal(used.budgetUsedUp, true); assert.equal('monthlyUsd' in used || 'teamSpentUsd' in used, false);
  delete env.GEMINI_API_KEY;
  assert.equal((await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p' } })).status, 503);
  assert.deepEqual(await (await request('/api/nano', { cookie: lead })).json(), { configured: false, allowed: true, gptImage: { configured: false, allowed: true }, fal: false, model3d: { configured: false, allowed: false, tripo: false, meshy: false }, video: { configured: false, allowed: false }, mocap: { configured: false, allowed: false } });
  assert.equal(directory.nanoUsage('solo@mail.example').usedToday, 0);
});

runtimeTest('Generate places Nano Banana images like Codex outputs for everyone and records what the call cost', async t => {
  const { request, cookie, board, boardRoom, settle, files, directory } = cloudSetup(t);
  const held = gate(); t.after(() => held.open());
  const calls = fakeGemini(t, async () => { await held.promise; return Response.json(interaction([png(200, 100), png(100, 100)])); });
  const before = readCloudGraph(boardRoom.document);
  const response = await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: await cookie('LEAD@studio.example'), data: { nodeId: 'p' } });
  assert.equal(response.status, 202);
  const { run: { id } } = await response.json();
  const running = boardRoom.document.getMap('runs').get(id);
  assert.deepEqual({ ...running, startedAt: 'time', createdAt: 'time' }, { id, nodeId: 'p', label: 'A courier robot at dawn', inputs: [{ nodeId: 'i', asset: reference, label: 'Front view', number: 1 }], provider: 'nano-banana', model: 'gemini-nano-banana-3', status: 'running', variantsStarted: 1, by: user, startedAt: 'time', createdAt: 'time' });
  held.open();
  await settle();
  assert.equal(calls.length, 1);
  const [{ url, init, body }] = calls, headers = new Headers(init.headers);
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(headers.get('x-goog-api-key'), 'test-gemini-key'); assert.equal(headers.get('api-revision'), '2026-05-20');
  assert.equal(body.model, 'gemini-nano-banana-3'); assert.equal(body.store, false);
  assert.deepEqual(body.input.slice(1), [{ type: 'text', text: `#1: “Front view” (node ID i; file ${reference})` }, { type: 'image', mime_type: 'image/png', data: b64(png(640, 480)) }]);
  assert.equal(body.input[0].text, nanoPrompt(before, 'p').prompt);
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(item => item.id === id);
  assert.equal(run.status, 'completed'); assert.equal(run.count, 2); assert.ok(Date.parse(run.finishedAt) >= Date.parse(run.startedAt));
  assert.deepEqual(run.outputIds, [`${id}-output-0`, `${id}-output-1`]);
  // The same step a Codex run uses, applied to the board as it was, gives the same images, connections and group.
  let expected = placeRunOutput(before, { runId: id, nodeId: 'p', run: running, author: user, output: { index: 0 }, asset: 'a.png', dimensions: { width: 200, height: 100 } });
  expected = placeRunOutput(expected, { runId: id, nodeId: 'p', run: expected.runs.at(-1), author: user, output: { index: 1 }, asset: 'b.png', dimensions: { width: 100, height: 100 } });
  const shape = item => ({ ...item, data: { ...item.data, asset: undefined, createdAt: undefined } });
  for (const outputId of run.outputIds) assert.deepEqual(shape(graph.nodes.find(node => node.id === outputId)), shape(expected.nodes.find(node => node.id === outputId)));
  // Stored connections also keep when they were made (src/cloud-sync.mjs).
  assert.ok(graph.edges.every(edge => Number.isFinite(edge.order)));
  assert.deepEqual(graph.edges.filter(edge => edge.source === 'p').map(({ order, ...edge }) => edge), expected.edges.filter(edge => edge.source === 'p'));
  // The finished run's slideshow folds into its card.
  assert.deepEqual(graph.groups, [{ id: `${id}-group`, name: 'Group 1', collapsed: true, slideshow: true, nodeIds: run.outputIds }]);
  for (const outputId of run.outputIds) {
    const asset = graph.nodes.find(node => node.id === outputId).data.asset;
    assert.match(asset, /^[\da-f-]{36}\.png$/); assert.equal(files.get(`assets/${asset}`).httpMetadata.contentType, 'image/png');
  }
  assert.doesNotThrow(() => validateGraph(graph));
  // Boards keep display names only; the requester's email stays on the server.
  assert.doesNotMatch(JSON.stringify(boardRoom.document.toJSON()), /studio\.example/);
  const spent = directory.nanoUsage('lead@studio.example');
  assert.equal(spent.usedToday, 2); assert.equal(Math.round(spent.teamSpentUsd * 1e6), 72750);
});

runtimeTest('refusals and failures end the run with a clear message, refunding calls Google answered without billing', async t => {
  const { request, cookie, board, boardRoom, settle, files, directory } = cloudSetup(t);
  const lead = await cookie('lead@studio.example'), runs = () => readCloudGraph(boardRoom.document).runs;
  // Runs started within the same millisecond sort either way, so each is found by its ID.
  const start = async () => { const response = await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: lead, data: { nodeId: 'p' } }); assert.equal(response.status, 202); const { run } = await response.json(); await settle(); return runs().find(item => item.id === run.id); };
  const spentBefore = () => directory.nanoUsage('lead@studio.example').teamSpentUsd;
  let answer;
  const calls = fakeGemini(t, () => answer());
  answer = () => Response.json({ error: { code: 'safety', message: 'Request blocked due to safety violations.' } }, { status: 400 });
  let run = await start();
  assert.equal(run.status, 'failed'); assert.match(run.error, /declined this prompt/); assert.equal(run.count, 0); assert.ok(run.finishedAt);
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  // A text-only answer was billed for what it used.
  answer = () => Response.json(interaction([], { steps: [{ type: 'model_output', content: [{ type: 'text', text: 'I cannot draw that.' }] }], usage: { total_input_tokens: 1000, total_output_tokens: 20 } }));
  run = await start();
  assert.equal(run.error, 'Nano Banana returned no image: “I cannot draw that.”');
  assert.equal(Math.round(spentBefore() * 1e6), Math.round(1000 * 1.5 + 20 * 7.5));
  // No answer at all: the call may have been billed, so its estimate stays.
  answer = () => { throw new TypeError('fetch failed'); };
  const before = spentBefore();
  run = await start();
  assert.equal(run.error, 'Could not reach Nano Banana. Try again.');
  assert.ok(spentBefore() - before > 0.0336);
  // A missing reference fails before anything is sent.
  files.delete(`assets/${reference}`);
  const sent = calls.length, unchanged = spentBefore();
  run = await start();
  assert.match(run.error, /reference image is missing/); assert.equal(calls.length, sent); assert.equal(spentBefore(), unchanged);
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 0);
  assert.equal(readCloudGraph(boardRoom.document).nodes.length, seed.nodes.length);
});

// Dec 21 2026: sent the same way again, all three calls of a run met the same 125 s limit and the run failed after 251 s.
const gaveUp = () => new Response('<html>524: A timeout occurred</html>', { status: 524, headers: { 'cf-ray': '8f00aa11bb22cc33-WAW' } });
const waiting = { id: 'v1_abc', object: 'interaction', status: 'in_progress', model: 'gemini-nano-banana-3' };
const interactions = 'https://generativelanguage.googleapis.com/v1beta/interactions';
// Google as the room meets it: `plain` answers a call sent the usual way, `created` one asked to run in the background,
// `looks` each read of it by id in turn; stopping and removing it always work.
function slowGemini(t, { plain, created = () => Response.json(waiting), looks = [] }) {
  const calls = fakeGemini(t, (init, count, call) => {
    if (call.method === 'POST' && call.url === interactions) return (call.body.background ? created : plain)(call);
    if (call.method === 'GET') return looks.shift()(init);
    return call.method === 'DELETE' ? new Response('') : Response.json({ ...waiting, status: 'cancelled' });
  });
  return calls;
}
const sent = calls => calls.map(call => `${call.method} ${call.url.replace(interactions, '') || '/'}${call.body?.background ? ' background' : ''}`);

runtimeTest('a call Cloudflare’s network gave up waiting on (524) runs again in the background and is read by its id', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t);
  boardRoom.pollDelays = [0];
  const lead = await cookie('lead@studio.example');
  const start = async () => { const { run } = await (await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: lead, data: { nodeId: 'p' } })).json(); await settle(); await settle(); return boardRoom.document.getMap('runs').get(run.id); };
  const finished = () => Response.json(interaction([png(200, 100)], { id: 'v1_abc', input: [{ type: 'image', data: b64(png(640, 480)) }] }));
  const looks = [() => Response.json(waiting), finished], calls = slowGemini(t, { plain: gaveUp, looks });
  const told = [];
  t.mock.method(directory, 'reportProblem', async problem => { told.push(problem); });
  let run = await start();
  assert.deepEqual([run.status, run.count, run.failure, run.error], ['completed', 1, undefined, undefined]);
  assert.deepEqual(sent(calls), ['POST /', 'POST / background', 'GET /v1_abc', 'GET /v1_abc', 'DELETE /v1_abc']);
  // The same request with only how it is run changed; the key goes with every look, and Google keeps nothing afterwards.
  assert.deepEqual(calls[1].body, { ...calls[0].body, store: true, background: true });
  assert.equal(calls[0].body.store, false);
  for (const call of calls.slice(2)) assert.deepEqual(call.init.headers, { 'x-goog-api-key': 'test-gemini-key', 'Api-Revision': '2026-05-20' });
  // The run's record says the answer came the long way round; the person is charged for one image.
  assert.deepEqual({ ...run.answer, waited: 0 }, { background: 'completed', polls: 2, waited: 0 });
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 1);
  // The owner hears of the first one on a board, and only of that one.
  assert.deepEqual(told.map(({ source, kind, board: id, facts }) => [source, kind, id, facts.looks]), [['notice', 'slow_call_finished', board.id, 2]]);
  looks.push(finished);
  run = await start();
  assert.deepEqual([run.status, run.answer.polls, told.length], ['completed', 1, 1]);
});

runtimeTest('a call Google will not run in the background is sent once more as it was, and only once', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t);
  const lead = await cookie('lead@studio.example');
  const start = async () => { const { run } = await (await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: lead, data: { nodeId: 'p' } })).json(); await settle(); await settle(); return boardRoom.document.getMap('runs').get(run.id); };
  const refused = () => Response.json({ error: { code: 'invalid_request', message: 'background is not supported for this model' } }, { status: 400 });
  let answers = [gaveUp, () => Response.json(interaction([png(200, 100)]))];
  const calls = slowGemini(t, { plain: () => answers.shift()(), created: refused });
  let run = await start();
  assert.deepEqual([run.status, run.count, run.failure], ['completed', 1, undefined]);
  assert.deepEqual(sent(calls), ['POST /', 'POST / background', 'POST /']);
  assert.deepEqual(calls[2].body, calls[0].body);
  assert.deepEqual(run.answer, { background: 'refused', created: 400 });
  // A second 524 ends the run, with nothing counted as spent; nothing more is sent.
  const spent = directory.nanoUsage('lead@studio.example').teamSpentUsd;
  answers = [gaveUp, gaveUp, () => Response.json(interaction([png(200, 100)]))]; calls.length = 0;
  run = await start();
  assert.deepEqual([run.status, run.error, calls.length], ['failed', 'Nano Banana failed (524). Try again.', 3]);
  assert.deepEqual(run.failure, { status: 524, json: false, ray: '8f00aa11bb22cc33-WAW', attempts: 2, background: 'refused', created: 400 });
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 1, spentTodayUsd: spent, teamSpentUsd: spent });
  // Another failure after the one resend is told as it is.
  answers = [gaveUp, () => new Response('offline', { status: 503 })]; calls.length = 0;
  run = await start();
  assert.deepEqual([run.status, run.error, calls.length, run.failure.attempts], ['failed', 'Nano Banana is busy right now. Try again in a minute.', 3, 2]);
});

runtimeTest('a call lost on the way to Google (520) is sent once more as it was, and only once', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t);
  boardRoom.resendDelay = 0;
  const lead = await cookie('lead@studio.example');
  const start = async () => { const { run } = await (await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: lead, data: { nodeId: 'p' } })).json(); await settle(); await settle(); return boardRoom.document.getMap('runs').get(run.id); };
  const lost = () => new Response('<html>520</html>', { status: 520, headers: { 'cf-ray': '8f00aa11bb22cc33-WAW' } }), finished = () => Response.json(interaction([png(200, 100)]));
  let answers = [lost, finished];
  const calls = slowGemini(t, { plain: () => answers.shift()() });
  let run = await start();
  assert.deepEqual([run.status, run.count, run.failure], ['completed', 1, undefined]);
  // Not in the background: the call was lost, not slow.
  assert.deepEqual(sent(calls), ['POST /', 'POST /']);
  assert.deepEqual(calls[1].body, calls[0].body);
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 1);
  // One resend in all, whichever of the network's codes comes second.
  for (const [second, status] of [[lost, 520], [gaveUp, 524]]) {
    answers = [lost, second, finished]; calls.length = 0;
    run = await start();
    assert.deepEqual([run.status, run.error, calls.length], ['failed', `Nano Banana failed (${status}). Try again.`, 2]);
    assert.deepEqual(run.failure, { status, json: false, ray: '8f00aa11bb22cc33-WAW', attempts: 2 });
  }
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 1);
});

runtimeTest('a background call that fails or is lost ends the run with what happened, is not sent again, and is removed from Google', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t);
  boardRoom.pollDelays = [0];
  const lead = await cookie('lead@studio.example');
  const start = async () => { const { run } = await (await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: lead, data: { nodeId: 'p' } })).json(); await settle(); await settle(); return boardRoom.document.getMap('runs').get(run.id); };
  // Google's own verdict on the call arrives with a 200; it reads like the same verdict on a call sent the usual way.
  const looks = [() => Response.json({ ...waiting, status: 'failed', errors: [{ code: 'image_safety', message: 'The image was blocked.' }] })];
  const calls = slowGemini(t, { plain: gaveUp, looks });
  let run = await start();
  assert.deepEqual([run.status, run.count], ['failed', 0]);
  assert.match(run.error, /declined this prompt/);
  assert.deepEqual({ ...run.failure, waited: 0 }, { status: 200, background: 'failed', polls: 1, waited: 0, code: 'image_safety' });
  assert.deepEqual(sent(calls), ['POST /', 'POST / background', 'GET /v1_abc', 'DELETE /v1_abc']);
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  // A look that fails is asked again; after four in a row the call counts as lost, and is stopped before it is removed.
  calls.length = 0;
  looks.push(...Array.from({ length: 4 }, () => () => new Response('offline', { status: 503 })), () => Response.json(interaction([png(200, 100)])));
  run = await start();
  assert.deepEqual([run.status, run.error], ['failed', 'Nano Banana is busy right now. Try again in a minute.']);
  assert.deepEqual({ ...run.failure, waited: 0 }, { status: 503, json: false, attempts: 2, background: 'lost', polls: 4, waited: 0 });
  assert.deepEqual(sent(calls), ['POST /', 'POST / background', ...Array(4).fill('GET /v1_abc'), 'POST /v1_abc/cancel', 'DELETE /v1_abc']);
  // One failed look in between changes nothing, whether Google answered it badly or could not be reached at all.
  const unreachable = () => { throw new TypeError('fetch failed'); };
  calls.length = 0; looks.length = 0;
  looks.push(() => new Response('offline', { status: 503 }), () => Response.json(waiting), unreachable, () => Response.json(interaction([png(200, 100)])));
  run = await start();
  assert.deepEqual([run.status, run.count, run.answer.polls], ['completed', 1, 4]);
  calls.length = 0;
  looks.push(...Array(4).fill(unreachable));
  run = await start();
  assert.deepEqual([run.status, run.error, run.failure], ['failed', 'Could not reach Nano Banana. Try again.', undefined]);
  assert.deepEqual(sent(calls).slice(-2), ['POST /v1_abc/cancel', 'DELETE /v1_abc']);
});

runtimeTest('only a call to Google starts over in the background; any other is sent once more as it was', async t => {
  const { boardRoom } = cloudSetup(t);
  // OpenAI's describe request ends with the same `store: false`.
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gpt', input: 'Describe it', store: false }) };
  const answers = [gaveUp, () => Response.json({ id: 'resp_1', status: 'completed' })], calls = fakeGemini(t, () => answers.shift()());
  const { response, background } = await boardRoom.providerCall('https://api.openai.com/v1/responses', init, new AbortController().signal, true, {}, { first: true });
  assert.deepEqual([response.status, background, calls.map(call => call.init.body)], [200, undefined, [init.body, init.body]]);
  assert.equal(nanoBackground({ ...init, body: '{"model":"x"}' }), undefined);
});

runtimeTest('variants cut off in the same second start over in the background side by side, each with the images of the run', async t => {
  const { request, cookie, board, boardRoom, settle } = cloudSetup(t);
  boardRoom.pollDelays = [0];
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  next.nodes.find(node => node.id === 'p').data.variants = 3;
  applyLocalGraph(boardRoom.document, next, before, 'edit');
  let sending = 0, most = 0;
  const created = async () => { most = Math.max(most, ++sending); await new Promise(resolve => setTimeout(resolve, 5)); sending--; return Response.json(waiting); };
  const calls = slowGemini(t, { plain: gaveUp, created, looks: Array.from({ length: 3 }, () => () => Response.json(interaction([png(200, 100)]))) });
  const { run } = await (await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: await cookie('lead@studio.example'), data: { nodeId: 'p', settings: 1 } })).json();
  await settle(); await settle();
  const done = boardRoom.document.getMap('runs').get(run.id), posts = calls.filter(call => call.method === 'POST');
  assert.deepEqual([done.status, done.count, most, posts.filter(call => call.body.background).length], ['completed', 3, 3, 3]);
  for (const { body } of posts) assert.deepEqual(body.input.filter(part => part.type === 'image').map(part => part.data), [b64(png(640, 480))]);
  assert.equal(boardRoom.memory.used, 0);
});

runtimeTest('NANO_BANANA_BACKGROUND names the calls that run in the background from the start', async t => {
  for (const [value, thinking, first] of [['', 'high', false], ['high', 'high', true], ['high', undefined, false], ['all', undefined, true], ['other-board, BOARD', undefined, true]]) {
    await t.test(`${value || 'unset'} with ${thinking || 'default'} thinking`, async t => {
      const setup = cloudSetup(t, value ? { NANO_BANANA_BACKGROUND: value.replace('BOARD', '') } : {}), { request, cookie, board, boardRoom, settle } = setup;
      if (value.includes('BOARD')) setup.env.NANO_BANANA_BACKGROUND = `other-board, ${board.id}`;
      boardRoom.pollDelays = [0];
      const calls = slowGemini(t, { plain: () => Response.json(interaction([png(200, 100)])), looks: [() => Response.json(interaction([png(200, 100)]))] });
      if (thinking) { const before = readCloudGraph(boardRoom.document), next = structuredClone(before); next.nodes.find(node => node.id === 'p').data.nanoThinking = thinking; applyLocalGraph(boardRoom.document, next, before, 'edit'); }
      const { run } = await (await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: await cookie('lead@studio.example'), data: { nodeId: 'p', ...(thinking ? { settings: 1 } : {}) } })).json();
      await settle(); await settle();
      assert.deepEqual([boardRoom.document.getMap('runs').get(run.id).status, boardRoom.document.getMap('runs').get(run.id).settings?.applied.nanoThinking], ['completed', thinking]);
      assert.deepEqual(sent(calls), first ? ['POST / background', 'GET /v1_abc', 'DELETE /v1_abc'] : ['POST /']);
    });
  }
});

runtimeTest('a call that starts over in the background waits its five minutes again, and its run with it', async t => {
  const { boardRoom, board, settle } = cloudSetup(t);
  await boardRoom.setName(board.id);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  boardRoom.pollDelays = [1000];
  const first = gate(), flush = () => new Promise(resolve => setImmediate(resolve));
  const calls = slowGemini(t, { plain: async () => { await first.promise; return gaveUp(); }, looks: [hanging] });
  const { run: { id } } = await boardRoom.startNano({ nodeId: 'p', requester: { ...user, email: 'lead@studio.example' } });
  const status = () => boardRoom.document.getMap('runs').get(id).status;
  await flush();
  // Cloudflare gives up 125 s in; the same call starts in the background and is looked at a second later.
  t.mock.timers.tick(125000); first.open(); await flush(); await flush();
  t.mock.timers.tick(1000); await flush();
  assert.deepEqual(sent(calls), ['POST /', 'POST / background', 'GET /v1_abc']);
  // Five minutes after the run began it would have ended; it now lasts until five minutes after the call started over.
  t.mock.timers.tick(nanoTimeout - 126000 + 1000); await flush();
  assert.equal(status(), 'running');
  t.mock.timers.tick(124000 - 1); await flush();
  assert.equal(status(), 'running');
  t.mock.timers.tick(1); await settle(); await flush(); await settle();
  const run = boardRoom.document.getMap('runs').get(id);
  assert.deepEqual([run.status, run.error], ['failed', 'Nano Banana took longer than 7 minutes. Try again.']);
  assert.deepEqual(run.failure, { background: 'in_progress', polls: 1, waited: 300 });
  // The call is stopped at Google and removed.
  assert.deepEqual(sent(calls).slice(3), ['POST /v1_abc/cancel', 'DELETE /v1_abc']);
  assert.equal(boardRoom.memory.used, 0);
});

runtimeTest('only the requester can cancel; cancelling aborts the call and its late answer adds nothing', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t);
  let release;
  const calls = fakeGemini(t, init => new Promise((resolve, reject) => {
    release = () => resolve(Response.json(interaction([png(64, 64)])));
    init.signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
  }));
  const lead = await cookie('lead@studio.example'), teammate = await cookie('other@studio.example', 'Other');
  const { run: { id } } = await (await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: lead, data: { nodeId: 'p' } })).json();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  const denied = await request(`/api/boards/${board.id}/nano/${id}/cancel`, { method: 'POST', cookie: teammate });
  assert.equal(denied.status, 403); assert.deepEqual(await denied.json(), { error: 'Only the person who started this generation can cancel it.' });
  assert.equal((await request(`/api/boards/${board.id}/nano/${crypto.randomUUID()}/cancel`, { method: 'POST', cookie: lead })).status, 404);
  const cancelled = await request(`/api/boards/${board.id}/nano/${id}/cancel`, { method: 'POST', cookie: lead });
  assert.equal(cancelled.status, 200);
  assert.equal(boardRoom.document.getMap('runs').get(id).status, 'cancelled');
  assert.equal(calls[0].init.signal.aborted, true);
  release();
  await settle();
  const run = boardRoom.document.getMap('runs').get(id);
  assert.equal(run.status, 'cancelled'); assert.equal(run.count, 0); assert.equal(run.error, undefined);
  assert.equal(readCloudGraph(boardRoom.document).nodes.length, seed.nodes.length);
  const spent = directory.nanoUsage('lead@studio.example');
  assert.equal(spent.usedToday, 0); assert.ok(spent.teamSpentUsd > 0.0336, 'an aborted call may still be billed');
  // Cancelling a finished run changes nothing.
  assert.equal((await request(`/api/boards/${board.id}/nano/${id}/cancel`, { method: 'POST', cookie: lead })).status, 200);
  assert.equal(boardRoom.document.getMap('runs').get(id).status, 'cancelled');
});

runtimeTest('a run the restarted room kept nothing of fails on load and is never sent again', async t => {
  const { room, board, boardRoom, waits } = cloudSetup(t);
  const held = gate();
  const calls = fakeGemini(t, async () => { await held.promise; return Response.json(interaction([png()])); });
  const started = '2026-11-04T10:00:00.000Z', values = new Map();
  const first = room(`${board.id}-first`, values, { save: true });
  applyLocalGraph(first.document, { ...seed, runs: [
    { id: 'nano', nodeId: 'p', label: 'Robot', provider: 'nano-banana', model: 'gemini-nano-banana-2.1', status: 'running', by: user, startedAt: started, outputIds: ['nano-output-0'] },
    { id: 'codex', nodeId: 'p', label: 'Robot', model: 'gpt-6-luna', status: 'running', by: user, startedAt: started },
    { id: 'done', nodeId: 'p', label: 'Robot', provider: 'nano-banana', status: 'completed', by: user, startedAt: started, count: 1 },
  ] }, empty, 'seed');
  await first.saveSnapshot();
  // A new instance of the same room loads the saved board.
  const restarted = room(`${board.id}-first`, values);
  await restarted.setName(`${board.id}-first`);
  const runs = restarted.document.getMap('runs');
  assert.equal(runs.get('nano').status, 'failed'); assert.equal(runs.get('nano').error, 'Generation was interrupted. Run the prompt again.');
  assert.equal(runs.get('nano').count, 1); assert.ok(runs.get('nano').finishedAt);
  assert.equal(runs.get('codex').status, 'running'); assert.equal(runs.get('done').status, 'completed');
  // The background work is reading the size of the image placed before sizes were recorded and telling the Directory
  // of the cut-off run for the owner's alerts; nothing is sent again.
  assert.equal(waits.length, 2); await Promise.all(waits.splice(0));
  assert.equal(calls.length, 0);
  assert.deepEqual(cardDatum(restarted.document.getMap('nodes').get('i'), 'pixels'), { width: 640, height: 480 });
  assert.equal(restarted.recordSizes(), null);
  // A running room keeps its own job.
  await boardRoom.setName(board.id);
  const result = await boardRoom.startNano({ nodeId: 'p', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  assert.ok(result.run.id);
  await boardRoom.onStart();
  assert.equal(boardRoom.document.getMap('runs').get(result.run.id).status, 'running');
  held.open();
  await Promise.all(waits);
  assert.equal(boardRoom.document.getMap('runs').get(result.run.id).status, 'completed');
});

runtimeTest('the room waits for the requester’s latest edit before reading the prompt', async t => {
  const { boardRoom, board, settle } = cloudSetup(t);
  const calls = fakeGemini(t, () => Response.json(interaction([png()])));
  await boardRoom.setName(board.id);
  const client = new Y.Doc();
  t.after(() => client.destroy());
  Y.applyUpdate(client, Y.encodeStateAsUpdate(boardRoom.document));
  setCardDatum(client.getMap('nodes').get('p'), 'text', 'A courier robot at noon');
  const clock = Y.getState(client.store, client.clientID);
  const pending = boardRoom.startNano({ nodeId: 'p', client: client.clientID, clock, requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(boardRoom.document.getMap('runs').size, 0);
  Y.applyUpdate(boardRoom.document, Y.encodeStateAsUpdate(client, Y.encodeStateVector(boardRoom.document)));
  const result = await pending;
  await settle();
  assert.equal(boardRoom.document.getMap('runs').get(result.run.id).label, 'A courier robot at noon');
  assert.match(calls[0].body.input[0].text, /A courier robot at noon/);
  assert.equal(await boardRoom.caughtUp(client.clientID, clock + 5, 10), false);
});

runtimeTest('variants start that many calls at once into one run and slideshow, each counted on its own', async t => {
  const variants = (room, count) => { const before = readCloudGraph(room.document), next = structuredClone(before); next.nodes.find(node => node.id === 'p').data.variants = count; applyLocalGraph(room.document, next, before, 'edit'); };
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t);
  variants(boardRoom, 3);
  const held = gate();
  const calls = fakeGemini(t, async (init, count) => { await held.promise; return count === 2 ? Response.json({ error: { code: 'invalid_argument', message: 'Bad request' } }, { status: 400 }) : Response.json(interaction([png(100, 150)])); });
  const response = await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: await cookie('lead@studio.example'), data: { nodeId: 'p' } });
  assert.equal(response.status, 202);
  const { run: { id } } = await response.json();
  held.open(); await settle();
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(item => item.id === id);
  assert.equal(calls.length, 3);
  assert.deepEqual([run.status, run.count, run.variants], ['completed', 2, 3]);
  assert.match(run.error, /^1 of 3 variants failed: Nano Banana could not use this request/);
  assert.deepEqual(run.outputIds, [`${id}-output-0`, `${id}-output-1`]);
  assert.deepEqual(graph.groups.map(group => [group.slideshow, group.nodeIds]), [[true, run.outputIds]]);
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 2);
  validateGraph(graph);
});

runtimeTest('variants that do not all fit the daily limit start nothing and hold nothing back', async t => {
  const { request, cookie, board, boardRoom, directory } = cloudSetup(t, {});
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  next.nodes.find(node => node.id === 'p').data.variants = 3; applyLocalGraph(boardRoom.document, next, before, 'edit');
  boardRoom.env.NANO_BANANA_DAILY_USD = String(2.5 * variantEstimate(boardRoom));
  const calls = fakeGemini(t, async () => Response.json(interaction([png(100, 100)])));
  const response = await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: await cookie('lead@studio.example'), data: { nodeId: 'p' } });
  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /Only 2 of 3 variants fit; choose fewer\.$/);
  assert.equal(calls.length, 0); assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 0);
  assert.equal(readCloudGraph(boardRoom.document).runs.length, 0);
});

const setVariants = (room, count) => { const before = readCloudGraph(room.document), next = structuredClone(before); next.nodes.find(node => node.id === 'p').data.variants = count; applyLocalGraph(room.document, next, before, 'edit'); };
// A call that answers only when it is aborted, as a slow provider looks from the room.
const hanging = init => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError'))));
const variantEstimate = room => nanoEstimate({ promptLength: nanoPrompt(readCloudGraph(room.document), 'p').prompt.length, references: 1 });

runtimeTest('sixteen variants share one request and keep at most four calls in flight; the rest wait as Queued', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t);
  setVariants(boardRoom, 16);
  const held = gate(), seen = [];
  let flying = 0, most = 0;
  const calls = fakeGemini(t, async (init, count) => {
    flying++; most = Math.max(most, flying);
    if (count <= 4) await held.promise; else await new Promise(resolve => setImmediate(resolve));
    flying--; return Response.json(interaction([png(100, 100)]));
  });
  const { fetch } = globalThis;
  t.mock.method(globalThis, 'fetch', (...call) => { seen.push(boardRoom.document.getMap('runs').values().next().value.variantsStarted); return fetch(...call); });
  const response = await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: await cookie('lead@studio.example'), data: { nodeId: 'p' } });
  assert.equal(response.status, 202);
  const { run: { id } } = await response.json();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 4);
  const running = readCloudGraph(boardRoom.document), statuses = runPlaceholders(running, running.runs, 'page-1').nodes.map(node => node.data.status);
  assert.deepEqual(statuses, [...Array(4).fill('Generating'), ...Array(12).fill('Queued')]);
  held.open(); await settle();
  assert.equal(calls.length, 16); assert.equal(most, 4);
  // Built once: every call sends the very same headers object and the same body, as a stream of its own.
  for (const call of calls) { assert.equal(call.init.headers, calls[0].init.headers); assert.deepEqual(call.body, calls[0].body); }
  assert.equal(new Set(calls.map(call => call.init.body)).size, 16);
  assert.deepEqual(seen, Array.from({ length: 16 }, (_, index) => index + 1));
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(item => item.id === id);
  assert.deepEqual([run.status, run.count, run.variants, run.variantsStarted, run.error], ['completed', 16, 16, 16, undefined]);
  assert.deepEqual(graph.groups.map(group => [group.slideshow, group.nodeIds.length]), [[true, 16]]);
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 16);
  validateGraph(graph);
});

runtimeTest('the Nov 16 burst shares one room budget across three people and completes all ten images', { timeout: 10000 }, async t => {
  const { boardRoom, board, settle, files, directory } = cloudSetup(t);
  await boardRoom.setName(board.id);
  // A heavy board leaves less than the usual budget, so that somebody has to wait.
  const budget = 32 * 1024 * 1024; boardRoom.memory = new MemoryBudget(budget);
  const small = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png', medium = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.png';
  for (const [asset, bytes] of [[reference, largePng(13751912, 8192, 8192)], [small, largePng(226000)], [medium, largePng(2 * 1024 * 1024)]]) files.set(`assets/${asset}`, { bytes, size: bytes.length });
  const before = readCloudGraph(boardRoom.document), graph = structuredClone(before);
  graph.nodes.find(node => node.id === 'p').data.variants = 4;
  graph.nodes.push(...['two', 'four'].map((id, index) => ({ id, type: 'text', position: { x: 800, y: index * 400 }, data: { text: id, generator: 'nano-banana', variants: index ? 4 : 2 } })),
    { id: 'small', type: 'image', position: { x: 0, y: 0 }, data: { asset: small } }, { id: 'medium', type: 'image', position: { x: 0, y: 0 }, data: { asset: medium } });
  graph.edges.push({ id: 'small-p', source: 'small', target: 'p' }, { id: 'medium-two', source: 'medium', target: 'two' }, { id: 'small-four', source: 'small', target: 'four' });
  applyLocalGraph(boardRoom.document, graph, before, 'burst');
  const held = gate(), preparing = gate(), changes = [], prepared = [];
  t.after(() => { held.open(); preparing.open(); });
  const prepare = boardRoom.prepareReferences.bind(boardRoom);
  let first = true;
  t.mock.method(boardRoom, 'prepareReferences', async (...args) => { if (first) { first = false; await preparing.promise; } const refs = await prepare(...args); prepared.push(...refs); return refs; });
  boardRoom.document.getMap('runs').observe(event => { for (const id of event.keysChanged) { const run = event.target.get(id); if (run) changes.push({ id, status: run.status, finishedAt: run.finishedAt }); } });
  const image = largePng(1024 * 1024);
  // A run holds its images once, however many of its calls are out.
  const flying = [];
  let peak = 0, most = 0;
  const calls = fakeGemini(t, async (init, count, { body }) => {
    const sizes = body.input.filter(part => part.type === 'image').map(part => part.data.length * .75), run = sizes.join(' ');
    flying.push(run); most = Math.max(most, flying.length);
    peak = Math.max(peak, [...new Set(flying)].join(' ').split(' ').reduce((sum, size) => sum + Number(size), flying.length * answerMemoryFactor * expectedOutputBytes()));
    await held.promise; await new Promise(resolve => setImmediate(resolve));
    flying.splice(flying.indexOf(run), 1);
    return Response.json(interaction([image]));
  });
  const emails = ['lead@studio.example', 'second@studio.example', 'third@studio.example'];
  const started = await Promise.all(['p', 'two', 'four'].map((nodeId, index) => boardRoom.startNano({ nodeId, requester: { name: `Person ${index}`, email: emails[index] } })));
  assert.ok(started.every(result => result.run?.id));
  await new Promise(resolve => setImmediate(resolve));
  const queued = [...boardRoom.document.getMap('runs').values()].filter(run => run.status === 'queued');
  const placeholders = runPlaceholders(readCloudGraph(boardRoom.document), queued, 'page-1').nodes;
  preparing.open(); await new Promise(resolve => setImmediate(resolve));
  held.open(); await settle();
  t.diagnostic(`Peak weighted in-flight bytes: ${peak}; budget: ${budget}; peak calls: ${most}`);
  assert.ok(peak <= budget, `burst held ${peak} weighted bytes, over ${budget}`);
  assert.ok(most < 10); assert.equal(calls.length, 10);
  assert.ok(queued.length, 'a primary lease really waited while the first run prepared its references');
  assert.ok(placeholders.length && placeholders.every(node => node.data.status === 'Queued'));
  for (const queuedRun of queued) {
    assert.equal(queuedRun.variantsStarted, 0); assert.equal(queuedRun.finishedAt, undefined);
    assert.ok(changes.some(change => change.id === queuedRun.id && change.status === 'running' && !change.finishedAt));
  }
  const result = readCloudGraph(boardRoom.document);
  for (const [index, { run: { id } }] of started.entries()) {
    const run = result.runs.find(run => run.id === id);
    assert.deepEqual([run.status, run.count, run.variantsStarted], ['completed', [4, 2, 4][index], [4, 2, 4][index]]);
    for (const id of run.outputIds) assert.deepEqual(files.get(`assets/${result.nodes.find(node => node.id === id).data.asset}`).bytes, image);
  }
  assert.equal(emails.reduce((sum, email) => sum + directory.nanoUsage(email).usedToday, 0), 10);
  assert.ok(prepared.length && prepared.every(reference => !Object.hasOwn(reference, 'data') && reference.size && reference.byteLength));
  assert.equal(boardRoom.memory.used, 0); assert.equal(boardRoom.memory.queue.length, 0);
});

// Dec 22 2026: a call with 13 MiB of references held them three times over, so on a board that takes 54 MiB each such run
// waited for the one before it.
runtimeTest('two runs with heavy references go out side by side on a heavy board', { timeout: 5000 }, async t => {
  const { boardRoom, board, settle, files } = cloudSetup(t), held = gate();
  await boardRoom.setName(board.id);
  boardRoom.memory = new MemoryBudget(memoryBudgetFor(54 * 1024 * 1024));
  const bytes = largePng(13751912, 8192, 8192); files.set(`assets/${reference}`, { bytes, size: bytes.length });
  const before = readCloudGraph(boardRoom.document), graph = structuredClone(before);
  graph.nodes.push({ id: 'two', type: 'text', position: { x: 800, y: 0 }, data: { text: 'Another robot', generator: 'nano-banana' } });
  graph.edges.push({ id: 'i-two', source: 'i', target: 'two' });
  applyLocalGraph(boardRoom.document, graph, before, 'test');
  const calls = fakeGemini(t, async () => { await held.promise; return Response.json(interaction([png()])); });
  t.after(held.open);
  for (const nodeId of ['p', 'two']) assert.ok((await boardRoom.startNano({ nodeId, requester: { ...user, email: 'lead@studio.example' } })).run?.id);
  while (calls.length < 2) await new Promise(resolve => setImmediate(resolve));
  held.open(); await settle();
  assert.deepEqual([...boardRoom.document.getMap('runs').values()].map(run => run.status), ['completed', 'completed']);
  assert.equal(boardRoom.memory.used, 0);
});

runtimeTest('a primary lane finishes every variant even when no extra call fits the budget', { timeout: 2000 }, async t => {
  const { boardRoom, board, settle } = cloudSetup(t);
  await boardRoom.setName(board.id); setVariants(boardRoom, 10);
  boardRoom.memory = new MemoryBudget(1);
  let flying = 0, peak = 0;
  const calls = fakeGemini(t, async () => { flying++; peak = Math.max(peak, flying); await new Promise(resolve => setImmediate(resolve)); flying--; return Response.json(interaction([png()])); });
  const { run: { id } } = await boardRoom.startNano({ nodeId: 'p', requester: { ...user, email: 'lead@studio.example' } });
  await settle();
  assert.equal(calls.length, 10); assert.equal(peak, 1);
  assert.equal(boardRoom.document.getMap('runs').get(id).status, 'completed');
  assert.equal(boardRoom.memory.used, 0); assert.equal(boardRoom.memory.queue.length, 0);
});

runtimeTest('cancelling a queued run sends nothing, removes its wait and refunds every reservation', async t => {
  const { boardRoom, board, settle, directory } = cloudSetup(t);
  await boardRoom.setName(board.id); setVariants(boardRoom, 4);
  const held = await boardRoom.memory.acquire(roomMemoryBudget), calls = fakeGemini(t, () => { throw new Error('Must not send'); });
  t.after(() => held.release());
  const { run: { id } } = await boardRoom.startNano({ nodeId: 'p', requester: { ...user, email: 'lead@studio.example' } });
  assert.equal(boardRoom.document.getMap('runs').get(id).status, 'queued');
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 4);
  boardRoom.cancelNano({ runId: id, email: 'lead@studio.example' }); await settle();
  assert.equal(calls.length, 0); assert.equal(boardRoom.memory.queue.length, 0);
  assert.equal(boardRoom.document.getMap('runs').get(id).status, 'cancelled');
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  held.release(); assert.equal(boardRoom.memory.used, 0);
});

runtimeTest('a queue wait past its own limit fails with a translated busy message and refunds everything', async t => {
  const { boardRoom, board, settle, directory } = cloudSetup(t);
  await boardRoom.setName(board.id); setVariants(boardRoom, 4);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = await boardRoom.memory.acquire(roomMemoryBudget), calls = fakeGemini(t, () => { throw new Error('Must not send'); });
  t.after(() => held.release());
  const { run: { id } } = await boardRoom.startNano({ nodeId: 'p', requester: { ...user, email: 'lead@studio.example' } });
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(queueWaitTimeout(nanoTimeout)); await settle();
  assert.deepEqual([boardRoom.document.getMap('runs').get(id).status, boardRoom.document.getMap('runs').get(id).error], ['failed', roomBusy]);
  assert.equal(calls.length, 0); assert.equal(boardRoom.memory.queue.length, 0);
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  setLanguage('uk');
  try { assert.equal(translate(roomBusy), 'На дошці зараз виконуються інші генерації. Запустіть промпт знову за хвилину.'); }
  finally { setLanguage('en'); }
});

runtimeTest('a queued run gets its full execution timeout only after admission', async t => {
  const { boardRoom, board, settle } = cloudSetup(t);
  await boardRoom.setName(board.id);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = await boardRoom.memory.acquire(roomMemoryBudget), calls = fakeGemini(t, hanging);
  t.after(() => held.release());
  const { run: { id } } = await boardRoom.startNano({ nodeId: 'p', requester: { ...user, email: 'lead@studio.example' } });
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(nanoTimeout); await new Promise(resolve => setImmediate(resolve));
  assert.equal(boardRoom.document.getMap('runs').get(id).status, 'queued'); assert.equal(calls.length, 0);
  held.release(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1); assert.equal(boardRoom.document.getMap('runs').get(id).status, 'running');
  t.mock.timers.tick(nanoTimeout - 1); await new Promise(resolve => setImmediate(resolve));
  assert.equal(boardRoom.document.getMap('runs').get(id).status, 'running');
  t.mock.timers.tick(1); await settle();
  assert.match(boardRoom.document.getMap('runs').get(id).error, /took longer than 5 minutes/);
  assert.equal(boardRoom.memory.used, 0);
});

runtimeTest('Nano, GPT, describe, both upscalers and 3D all wait on the same room budget before preparing references', async t => {
  const { boardRoom, board, settle, directory } = cloudSetup(t, { OPENAI_API_KEY: 'openai', FAL_KEY: 'fal', SITE_OWNER_EMAIL: 'lead@studio.example' });
  await boardRoom.setName(board.id);
  directory.changeTeamAccess('lead@studio.example', { model3d: { email: 'lead@studio.example', allowed: true } });
  const before = readCloudGraph(boardRoom.document), nodes = [
    { id: 'gpt', data: { generator: 'gpt-image', imageSize: '4K' } }, { id: 'describe', data: { generator: 'nano-banana', task: 'describe' } },
    { id: 'nano-upscale', data: { task: 'upscale', upscaler: 'nano-banana', scale: 2 } }, { id: 'fal-upscale', data: { task: 'upscale', upscaler: 'topaz', scale: 2 } },
    { id: 'model', data: { task: 'model3d' } },
  ].map(node => ({ ...node, type: 'text', position: { x: 0, y: 0 }, data: { text: 'Robot', ...node.data } }));
  applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, ...nodes], edges: [...before.edges, ...nodes.map(node => ({ id: `i-${node.id}`, source: 'i', target: node.id }))] }, before, 'tasks');
  const held = await boardRoom.memory.acquire(roomMemoryBudget), calls = fakeGemini(t, () => { throw new Error('Must not send'); });
  t.after(() => held.release());
  const prepare = t.mock.method(boardRoom, 'prepareReferences', () => { throw new Error('Must not prepare before admission'); });
  const started = await Promise.all(['p', ...nodes.map(node => node.id)].map(nodeId => boardRoom.startNano({ nodeId, requester: { ...user, email: 'lead@studio.example' }, settings: true })));
  assert.ok(started.every(result => result.run?.id));
  assert.equal(boardRoom.memory.queue.length, 6);
  assert.ok([...boardRoom.document.getMap('runs').values()].every(run => run.status === 'queued' && run.variantsStarted === 0 && !run.finishedAt));
  for (const { run: { id } } of started) boardRoom.cancelNano({ runId: id, email: 'lead@studio.example' });
  await settle();
  assert.equal(prepare.mock.callCount(), 0); assert.equal(calls.length, 0); assert.equal(boardRoom.memory.queue.length, 0);
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
});

runtimeTest('cancelling a 3D run waiting for the room lane uses no memory and starts no call', async t => {
  const { boardRoom, board, settle, directory } = cloudSetup(t, { FAL_KEY: 'fal', SITE_OWNER_EMAIL: 'lead@studio.example' });
  await boardRoom.setName(board.id);
  directory.changeTeamAccess('lead@studio.example', { model3d: { email: 'lead@studio.example', allowed: true } });
  const before = readCloudGraph(boardRoom.document);
  applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, { id: 'model', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'model3d' } }], edges: [...before.edges, { id: 'i-model', source: 'i', target: 'model' }] }, before, 'model');
  const held = gate(); boardRoom.model3dLane = held.promise; t.after(() => held.open());
  const calls = fakeGemini(t, () => { throw new Error('Must not send'); });
  const { run: { id } } = await boardRoom.startNano({ nodeId: 'model', requester: { ...user, email: 'lead@studio.example' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(boardRoom.memory.used, 0);
  boardRoom.cancelNano({ runId: id, email: 'lead@studio.example' }); await settle();
  assert.equal(boardRoom.memory.used, 0); assert.equal(calls.length, 0);
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
});

runtimeTest('cancelling many variants sends no further calls and refunds the ones that never started', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t);
  setVariants(boardRoom, 10);
  const calls = fakeGemini(t, hanging), lead = await cookie('lead@studio.example');
  const { run: { id } } = await (await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: lead, data: { nodeId: 'p' } })).json();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 4);
  assert.equal((await request(`/api/boards/${board.id}/nano/${id}/cancel`, { method: 'POST', cookie: lead })).status, 200);
  await settle();
  assert.equal(calls.length, 4); assert.ok(calls.every(call => call.init.signal.aborted));
  const run = boardRoom.document.getMap('runs').get(id), spent = directory.nanoUsage('lead@studio.example');
  assert.deepEqual([run.status, run.count], ['cancelled', 0]);
  // The four sent calls may have been billed; the six never sent cost nothing.
  assert.equal(spent.usedToday, 0); assert.equal(Math.round(spent.teamSpentUsd * 1e6), Math.round(4 * variantEstimate(boardRoom) * 1e6));
});

runtimeTest('a run of variants given up after its room stopped too often refunds the calls it never sent and sends none again', async t => {
  const { room, board, directory, waits } = cloudSetup(t);
  const calls = fakeGemini(t, hanging), values = new Map(), name = `${board.id}-first`, lead = 'lead@studio.example';
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = room(name, values, { save: true });
  applyLocalGraph(first.document, seed, empty, 'seed'); setVariants(first, 10);
  await first.setName(name);
  const { run: { id } } = await first.startNano({ nodeId: 'p', requester: { name: 'Lead', email: lead, color: user.color } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 4);
  const estimate = variantEstimate(first), spent = () => Math.round(directory.nanoUsage(lead).teamSpentUsd * 1e6);
  assert.equal(spent(), Math.round(10 * estimate * 1e6));
  await first.saveSnapshot();
  // The room stops with four calls sent, after it had already gone on with the run twice; a new instance loads what was saved.
  values.set('variants:reserved', { [id]: { ...values.get('variants:reserved')[id], restarts: maxRestarts } });
  const restarted = room(name, values), before = waits.length;
  await restarted.setName(name);
  await Promise.all(waits.slice(before));
  assert.equal(restarted.document.getMap('runs').get(id).status, 'failed');
  // The four sent calls may have been billed; the six never sent cost nothing.
  assert.equal(spent(), Math.round(4 * estimate * 1e6));
  assert.equal(values.get('variants:reserved'), undefined); assert.equal(calls.length, 4);
  // Cancelling the interrupted run later finds nothing more to refund.
  assert.deepEqual(restarted.cancelNano({ runId: id, email: lead }), { ok: true });
  await Promise.all(waits.slice(before));
  assert.equal(spent(), Math.round(4 * estimate * 1e6));
  // The stopped instance's own calls end here only because this test shares one process with the new one.
  first.cancelNano({ runId: id, email: lead }); await Promise.all(waits);
  assert.equal(calls.length, 4); assert.equal(spent(), Math.round(4 * estimate * 1e6));
});

runtimeTest('slow variants time out one by one and then as a run; calls the run never started cost nothing', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t);
  setVariants(boardRoom, 12);
  const calls = fakeGemini(t, hanging), flush = () => new Promise(resolve => setImmediate(resolve));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { run: { id } } = await (await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: await cookie('lead@studio.example'), data: { nodeId: 'p' } })).json();
  await flush();
  assert.equal(calls.length, 4);
  // Each call has five minutes; the lanes go on with the next variants.
  t.mock.timers.tick(nanoTimeout); await flush();
  assert.equal(calls.length, 8); assert.ok(calls.slice(0, 4).every(call => call.init.signal.aborted));
  // Three waves give the run nine minutes; the last four variants are never sent.
  t.mock.timers.tick(variantRunTimeout(12) - nanoTimeout); await settle();
  assert.equal(calls.length, 8); assert.ok(calls.every(call => call.init.signal.aborted));
  const run = boardRoom.document.getMap('runs').get(id), spent = directory.nanoUsage('lead@studio.example');
  assert.deepEqual([run.status, run.error, run.count], ['failed', 'Nano Banana took longer than 9 minutes. Try again.', 0]);
  assert.equal(spent.usedToday, 0); assert.equal(Math.round(spent.teamSpentUsd * 1e6), Math.round(8 * variantEstimate(boardRoom) * 1e6));
});

runtimeTest('a run of variants reserves all its calls in one step or none, and settles them in one step', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  const directory = new Directory({ storage: { sql } }, {}), now = Date.UTC(2026, 10, 16, 12), usage = email => directory.nanoUsage(email, now);
  const cents = value => Math.round(value * 100);
  const first = directory.reserveNanoMany('a@studio.example', { dailyUsd: 5, monthlyUsd: 2, estimates: [.1, .1, .1] }, now);
  assert.equal(new Set(first.reservations).size, 3);
  assert.deepEqual([usage('a@studio.example').usedToday, cents(usage('a@studio.example').teamSpentUsd)], [3, 30]);
  // Three more do not fit half a dollar a day: nothing is reserved, and the answer says two would have.
  assert.deepEqual(directory.reserveNanoMany('a@studio.example', { dailyUsd: .5, monthlyUsd: 2, estimates: [.1, .1, .1] }, now), { error: 'Daily limit reached ($0.30/$0.50).', status: 429, fit: 2 });
  assert.equal(usage('a@studio.example').usedToday, 3);
  assert.deepEqual(directory.reserveNanoMany('b@studio.example', { dailyUsd: 10, monthlyUsd: 1, estimates: [.3, .3, .3] }, now), { error: 'Team budget for this month is used up.', status: 429, fit: 2 });
  assert.equal(usage('b@studio.example').usedToday, 0);
  // 32 rows go in as one JSON value, past the 100 values one Durable Object query may bind.
  const many = directory.reserveNanoMany('c@studio.example', { dailyUsd: 32, monthlyUsd: 2, estimates: Array(32).fill(.01) }, now);
  assert.equal(many.reservations.length, 32); assert.equal(usage('c@studio.example').usedToday, 32);
  directory.settleNanoMany(first.reservations.map((id, index) => ({ id, images: index ? 0 : 1, usd: index ? 0 : .05 })));
  assert.deepEqual([usage('a@studio.example').usedToday, cents(usage('a@studio.example').teamSpentUsd)], [1, 5 + 32]);
  const exact = directory.reserveNanoMany('d@studio.example', { dailyUsd: 16, monthlyUsd: 3.57, estimates: Array(16).fill(.20), kind: 'model3d', provider: 'fal' }, now);
  assert.equal(exact.reservations.length, 16); assert.equal(cents(usage('d@studio.example').teamSpentUsd), 357);
});

runtimeTest('a describe node can use Gemini on the site key: one text call, a description prompt, no images counted', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t, { NANO_BANANA_DAILY_USD: '1' });
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  next.nodes.push({ id: 'd', type: 'text', position: { x: 80, y: 400 }, data: { text: 'Only the lighting', task: 'describe', generator: 'nano-banana' } });
  next.edges.push({ id: 'e4', source: 'i', target: 'd' });
  applyLocalGraph(boardRoom.document, next, before, 'edit');
  // A description counts toward the same day's money.
  directory.settleNano(directory.reserveNano('lead@studio.example', { dailyUsd: 1, monthlyUsd: 50, estimateUsd: .03 }).reservation, { images: 1, usd: .03 });
  const calls = fakeGemini(t, async () => Response.json({ ...interaction([]), model: 'gemini-3.5-flash-lite', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'A small courier robot lit from the left.' }] }],
    usage: { total_input_tokens: 2000, total_output_tokens: 400, total_thought_tokens: 600 } }));
  const response = await request(`/api/boards/${board.id}/nano`, { method: 'POST', cookie: await cookie('lead@studio.example'), data: { nodeId: 'd' } });
  assert.equal(response.status, 202);
  const { run: { id } } = await response.json();
  await settle();
  const [{ body }] = calls, graph = readCloudGraph(boardRoom.document), run = graph.runs.find(item => item.id === id);
  assert.equal(calls.length, 1); assert.equal(body.model, 'gemini-3.5-flash-lite');
  assert.match(body.input[0].text, /Describe the attached images in detail/); assert.match(body.input[0].text, /FOCUS:\nOnly the lighting/);
  assert.deepEqual(body.input.slice(1).map(item => item.type), ['text', 'image']);
  assert.equal(body.input[1].text, `#1: “Front view” (node ID i; file ${reference})`);
  assert.deepEqual([run.status, run.task, run.model, run.count], ['completed', 'describe', 'gemini-3.5-flash-lite', 1]);
  const output = graph.nodes.find(node => node.id === run.outputIds[0]);
  assert.deepEqual([output.type, output.data.text], ['text', 'A small courier robot lit from the left.']);
  assert.ok(graph.edges.some(edge => edge.source === 'd' && edge.target === output.id));
  const usage = directory.nanoUsage('lead@studio.example');
  assert.equal(usage.usedToday, 1); assert.equal(Math.round(usage.teamSpentUsd * 1e6), 30000 + Math.round((2000 * .3 + 1000 * 2.5)));
  validateGraph(graph);
});

test('upscale nodes take one to four connected images, and sizes, prices and labels follow the chosen upscaler', async () => {
  const { upscaleFactor, upscaleCost, upscaleEstimate, nanoAspect, falInput, upscaleSettings, nanoFrame, nanoContent } = await import('../cloud/upscale.mjs');
  // FAL_UPSCALERS=off keeps the key but turns Topaz and SeedVR2 off.
  assert.deepEqual([upscaleSettings({}).fal, upscaleSettings({ FAL_KEY: 'k' }).fal, upscaleSettings({ FAL_KEY: 'k', FAL_UPSCALERS: 'off' }).fal, upscaleSettings({ FAL_KEY: 'k', FAL_UPSCALERS: 'on' }).fal], [false, true, false, true]);
  const { resolutionLabel, runInputs } = await import('../graph.mjs');
  assert.equal(upscaleFactor({ width: 1024, height: 768 }, 4), 4);
  assert.equal(upscaleFactor({ width: 4096, height: 2048 }, 4), 2);
  assert.throws(() => upscaleFactor({ width: 7000, height: 100 }, 2), /already as large/);
  assert.equal(upscaleCost('topaz', 4, { width: 4096, height: 4096 }), .08);
  assert.equal(upscaleCost('topaz', 4, { width: 8192, height: 4096 }), .16);
  assert.ok(Math.abs(upscaleCost('seedvr', 2, { width: 2000, height: 1500 }) - .003) < 1e-9);
  assert.ok(Math.abs(upscaleCost('nano-banana', 4) - (1120 * 1.5 + 3780 * 30) / 1e6) < 1e-9);
  // Before the call the price assumes the largest output, capped at 8K.
  assert.equal(upscaleEstimate('topaz', 4, { width: 4096, height: 4096 }), .32);
  assert.deepEqual([nanoAspect({ width: 640, height: 480 }), nanoAspect({ width: 1080, height: 1920 }), nanoAspect({ width: 1000, height: 1010 })], ['4:3', '9:16', '1:1']);
  // A 2:1 image goes in padded above and below to 16:9, and the answer is cut back to 2:1; a 4:3 one needs nothing.
  const wide = nanoFrame({ width: 2048, height: 1024 });
  assert.deepEqual(wide, { aspect: '16:9', frame: { width: 2048, height: 1152 }, left: 0, top: 64, padded: true });
  assert.deepEqual(nanoContent(wide, { width: 2048, height: 1024 }, { width: 5504, height: 3072 }), { left: 0, top: 171, width: 5504, height: 2752 });
  assert.equal(nanoFrame({ width: 640, height: 480 }).padded, false);
  assert.deepEqual(nanoFrame({ width: 4000, height: 1000 }).aspect, '4:1');
  assert.deepEqual(falInput('seedvr', 2, 'data:x'), { image_url: 'data:x', upscale_mode: 'factor', upscale_factor: 2, output_format: 'jpg' });
  assert.deepEqual([resolutionLabel({ width: 1024, height: 1024 }), resolutionLabel({ width: 2048, height: 1536 }), resolutionLabel({ width: 2752, height: 1536 }), resolutionLabel({ width: 3072, height: 2048 }), resolutionLabel({ width: 2160, height: 3840 }), resolutionLabel({ width: 8192, height: 4096 }), resolutionLabel(undefined)], ['', '2K', '2K', '3K', '4K', '8K', '']);
  const image = id => ({ id, type: 'image', position: { x: 0, y: 0 }, data: { asset: reference } });
  const graph = count => ({ nodes: [{ id: 'u', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'upscale', upscaler: 'seedvr', scale: 4 } }, ...Array.from({ length: count }, (_, index) => image(`i${index}`))],
    edges: Array.from({ length: count }, (_, index) => ({ id: `e${index}`, source: `i${index}`, target: 'u' })), groups: [], runs: [] });
  assert.equal(runInputs(graph(2), 'u').images.length, 2);
  assert.throws(() => runInputs(graph(0), 'u'), /Connect an image to upscale/);
  assert.throws(() => runInputs(graph(5), 'u'), /at most 4 images/);
  const invalid = changes => { const value = graph(1); Object.assign(value.nodes[0].data, changes); return () => validateGraph(value); };
  assert.throws(invalid({ upscaler: 'magnific' }), /Invalid upscaler/); assert.throws(invalid({ scale: 3 }), /Invalid upscale size/); assert.throws(invalid({ task: 'redraw' }), /Invalid node task/);
  const sized = graph(1); sized.nodes[1].data.pixels = { width: 0, height: 10 };
  assert.throws(() => validateGraph(sized), /Invalid image size/);
});

// The upscale node `u`, fed by the 640×480 reference image.
const upscaleBoard = data => ({ nodes: [{ id: 'u', type: 'text', position: { x: 0, y: 400 }, data: { text: '', task: 'upscale', ...data } }], edges: [{ id: 'iu', source: 'i', target: 'u' }], groups: [], runs: [] });
function addUpscale(boardRoom, data) {
  const before = readCloudGraph(boardRoom.document), extra = upscaleBoard(data);
  applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, ...extra.nodes], edges: [...before.edges, ...extra.edges] }, before, 'seed');
}

runtimeTest('Topaz upscales through fal.ai’s queue with the site key, and the larger image joins the board with its size', async t => {
  const { boardRoom, board, directory, files, settle } = cloudSetup(t, { FAL_KEY: 'fal-test-key' });
  await boardRoom.setName(board.id);
  addUpscale(boardRoom, { upscaler: 'topaz', scale: 4 });
  const queue = 'https://queue.fal.run/fal-ai/topaz/requests/job-1', calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', auth: init.headers?.Authorization, body: init.body && JSON.parse(init.body) });
    if (String(url) === 'https://queue.fal.run/fal-ai/topaz/upscale/image') return Response.json({ request_id: 'job-1', status_url: `${queue}/status`, response_url: queue, cancel_url: `${queue}/cancel` });
    if (String(url) === `${queue}/status/stream`) return new Response('data: {"status":"IN_PROGRESS"}\n\ndata: {"status":"COMPLETED"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    if (String(url) === `${queue}/status`) return Response.json({ status: 'COMPLETED' });
    if (String(url) === queue) return Response.json({ image: { url: 'https://v3.fal.media/files/out.png', content_type: 'image/png' } });
    if (String(url) === 'https://v3.fal.media/files/out.png') return new Response(png(2560, 1920));
    return new Response('unexpected', { status: 500 });
  });
  const result = await boardRoom.startNano({ nodeId: 'u', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  assert.ok(result.run.id);
  await settle();
  const [submit] = calls;
  assert.equal(submit.method, 'POST'); assert.equal(submit.auth, 'Key fal-test-key');
  assert.deepEqual({ ...submit.body, image_url: submit.body.image_url.slice(0, 22) }, { image_url: 'data:image/png;base64,', model: 'Standard V2', upscale_factor: 4, output_format: 'jpeg' });
  // The key goes only to fal.ai's queue, never to the image host.
  assert.deepEqual(calls.map(call => [call.url.split('/')[2], call.auth]), [['queue.fal.run', 'Key fal-test-key'], ['queue.fal.run', 'Key fal-test-key'], ['queue.fal.run', 'Key fal-test-key'], ['v3.fal.media', undefined]]);
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(item => item.id === result.run.id), output = graph.nodes.find(node => node.data.runId === result.run.id);
  assert.deepEqual({ status: run.status, model: run.model, task: run.task, scale: run.scale, label: run.label }, { status: 'completed', model: 'fal-ai/topaz/upscale/image', task: 'upscale', scale: 4, label: 'Upscale image' });
  assert.deepEqual(output.data.pixels, { width: 2560, height: 1920 });
  assert.equal(output.data.caption, 'Front view upscaled');
  assert.ok(files.has(`assets/${output.data.asset}`));
  assert.ok(graph.edges.some(edge => edge.source === 'u' && edge.target === output.id));
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 1, spentTodayUsd: .08, teamSpentUsd: .08 });
  // The Spending chart knows the upscale ran on the fal.ai key, not Gemini's.
  assert.deepEqual(directory.ctx.storage.sql.exec('SELECT kind, provider FROM nano_usage').toArray().map(row => ({ ...row })), [{ kind: 'upscale', provider: 'fal' }]);
});

// A 300 × 200 sheet on white with three separate things: a red square, a green circle and a blue bar below them.
function shapesSheet() {
  const width = 300, height = 200, rows = Buffer.alloc((width * 3 + 1) * height);
  const colour = (x, y) => x >= 20 && x < 80 && y >= 30 && y < 90 ? [220, 30, 30] : (x - 170) ** 2 + (y - 60) ** 2 <= 900 ? [30, 170, 60] : x >= 40 && x < 260 && y >= 140 && y < 170 ? [30, 60, 200] : [255, 255, 255];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set(colour(x, y), y * (width * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => { const head = Buffer.alloc(8), tail = Buffer.alloc(4); head.writeUInt32BE(data.length); head.write(type, 4, 'latin1'); tail.writeUInt32BE(zlibCrc32(Buffer.concat([head.subarray(4), data])) >>> 0); return Buffer.concat([head, data, tail]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlibDeflate(rows)), chunk('IEND', Buffer.alloc(0))]));
}
const extractBoard = data => ({ nodes: [{ id: 'x', type: 'text', position: { x: 0, y: 400 }, data: { text: 'shapes', task: 'extract', ...data } }], edges: [{ id: 'ix', source: 'i', target: 'x' }], groups: [], runs: [] });
function addExtract(boardRoom, data) {
  const before = readCloudGraph(boardRoom.document), extra = extractBoard(data);
  applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, ...extra.nodes], edges: [...before.edges, ...extra.edges] }, before, 'seed');
}
// SAM 3 on fal.ai's queue, answering with what the local fake finds on the image sent.
async function fakeSam3(t, sheet, { boxes = true, empty = false } = {}) {
  const found = await findThings(sheet, 16), masks = new Map(found.masks.map((mask, index) => [`https://v3.fal.media/files/mask-${index}.png`, mask.png]));
  const queue = 'https://queue.fal.run/fal-ai/sam-3/requests/job-1', calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    // Gemini first turns the node's text into the thing's name (cloud/extract.mjs extractConcept).
    if (String(url).endsWith('/v1beta/interactions')) return Response.json({ outputs: [{ type: 'text', text: 'Shape' }] });
    calls.push({ url: String(url), auth: init.headers?.Authorization, body: init.body && JSON.parse(init.body) });
    if (String(url) === 'https://queue.fal.run/fal-ai/sam-3/image') return Response.json({ request_id: 'job-1', status_url: `${queue}/status`, response_url: queue, cancel_url: `${queue}/cancel` });
    if (String(url) === `${queue}/status/stream`) return new Response('data: {"status":"COMPLETED"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    if (String(url) === `${queue}/status`) return Response.json({ status: 'COMPLETED' });
    if (String(url) === queue) return Response.json(empty ? { masks: [] } : { masks: [...masks.keys()].map(url => ({ url, content_type: 'image/png' })), ...(boxes ? { boxes: found.boxes, scores: found.scores } : {}) });
    if (masks.has(String(url))) return new Response(masks.get(String(url)));
    return new Response('unexpected', { status: 500 });
  });
  return calls;
}

runtimeTest('Extract cuts every thing SAM 3 finds out of the original pixels, each into its own image node beside the node', async t => {
  const { boardRoom, board, directory, files, settle } = cloudSetup(t, { FAL_KEY: 'fal-test-key' });
  await boardRoom.setName(board.id);
  const sheet = shapesSheet();
  files.set(`assets/${reference}`, { bytes: sheet, size: sheet.length });
  addExtract(boardRoom);
  const calls = await fakeSam3(t, sheet);
  const result = await boardRoom.startNano({ nodeId: 'x', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  assert.ok(result.run.id, JSON.stringify(result));
  await settle();
  const [submit] = calls;
  assert.equal(submit.auth, 'Key fal-test-key');
  assert.deepEqual({ ...submit.body, image_url: submit.body.image_url.slice(0, 22) }, { image_url: 'data:image/png;base64,', prompt: 'shape', apply_mask: false, return_multiple_masks: true, max_masks: 16, include_boxes: true, include_scores: true, output_format: 'png' });
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(item => item.id === result.run.id);
  assert.deepEqual({ status: run.status, task: run.task, model: run.model }, { status: 'completed', task: 'extract', model: 'fal-ai/sam-3/image' });
  // Three things, three image nodes, in reading order: the square and the circle on top, left to right, then the bar.
  const outputs = run.outputIds.map(id => graph.nodes.find(node => node.id === id));
  assert.deepEqual(outputs.map(node => [node.type, node.data.caption]), [['image', 'shapes 1'], ['image', 'shapes 2'], ['image', 'shapes 3']]);
  // Each is the box round the thing with a small margin (a pixel either way for rounding).
  const near = (size, [width, height]) => Math.abs(size.width - width) <= 1 && Math.abs(size.height - height) <= 1;
  assert.ok([[62, 62], [62, 62], [226, 36]].every((size, index) => near(outputs[index].data.pixels, size)), JSON.stringify(outputs.map(node => node.data.pixels)));
  assert.ok(outputs.every(node => graph.edges.some(edge => edge.source === 'x' && edge.target === node.id)));
  const group = graph.groups.find(item => item.nodeIds.includes(outputs[0].id));
  assert.deepEqual([group.nodeIds, group.collapsed, group.slideshow], [outputs.map(node => node.id), true, true]);
  // Cut-outs: the thing in its own pixels, everything else transparent, even inside the box round the circle.
  const pixel = (image, x, y) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];
  const [square, circle, bar] = await Promise.all(outputs.map(async node => pngPixels(files.get(`assets/${node.data.asset}`).bytes)));
  assert.deepEqual([pixel(square, 31, 31), pixel(square, 0, 0)], [[220, 30, 30, 255], [0, 0, 0, 0]]);
  assert.deepEqual([pixel(circle, 31, 31), pixel(circle, 4, 4)], [[30, 170, 60, 255], [0, 0, 0, 0]]);
  assert.deepEqual(pixel(bar, 100, 15), [30, 60, 200, 255]);
  assert.ok(outputs.every(node => /\.png$/.test(node.data.asset) && files.get(`assets/${node.data.asset}`).httpMetadata.contentType === 'image/png'));
  // One request: one daily image and $0.005 on the fal.ai key, shown as Extract in Spending.
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 1, spentTodayUsd: .005, teamSpentUsd: .005 });
  assert.deepEqual(directory.ctx.storage.sql.exec('SELECT kind, provider FROM nano_usage').toArray().map(row => ({ ...row })), [{ kind: 'extract', provider: 'fal' }]);
});

runtimeTest('Extract as rectangles keeps what is behind each thing; masks without boxes are measured; finding nothing fails without a daily image', async t => {
  const { boardRoom, board, directory, files, settle } = cloudSetup(t, { FAL_KEY: 'fal-test-key' });
  await boardRoom.setName(board.id);
  const sheet = shapesSheet();
  files.set(`assets/${reference}`, { bytes: sheet, size: sheet.length });
  addExtract(boardRoom, { extractMode: 'box' });
  await fakeSam3(t, sheet, { boxes: false });
  const first = await boardRoom.startNano({ nodeId: 'x', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  await settle();
  let graph = readCloudGraph(boardRoom.document);
  const run = graph.runs.find(item => item.id === first.run.id), outputs = run.outputIds.map(id => graph.nodes.find(node => node.id === id));
  assert.deepEqual([run.status, run.extractMode, outputs.length], ['completed', 'box', 3]);
  const circle = await pngPixels(files.get(`assets/${outputs[1].data.asset}`).bytes);
  // The corner of the rectangle round the circle keeps the white sheet behind it.
  assert.deepEqual([...circle.data.subarray(0, 4)], [255, 255, 255, 255]);
  t.mock.restoreAll();
  await fakeSam3(t, sheet, { empty: true });
  const second = await boardRoom.startNano({ nodeId: 'x', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  await settle();
  graph = readCloudGraph(boardRoom.document);
  const failed = graph.runs.find(item => item.id === second.run.id);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /Found no “shape” \(from “shapes”\)/);
  // The empty answer was still a paid request, but it uses no daily image.
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 1, spentTodayUsd: .01, teamSpentUsd: .01 });
  // Without text there is nothing to run.
  addExtract(boardRoom, { text: '' });
  assert.match((await boardRoom.startNano({ nodeId: 'x', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } })).error, /what to extract/);
});

test('agents add an Extract node with what to find, switch it to rectangles, and only Extract nodes take extractMode', async () => {
  const { toolByName, runBoardTool } = await import('../cloud/mcp-tools.mjs');
  const graph = { nodes: [{ id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { asset: reference, aspect: 1 } }, { id: 'p', type: 'text', position: { x: 0, y: 500 }, data: { text: 'A shot' } }], edges: [], groups: [], runs: [] };
  const run = (name, args, from = graph) => runBoardTool(toolByName.get(name), { graph: from, args, user: { name: 'Lead', email: 'lead@studio.example' }, prepared: {}, templates: [] });
  const added = run('add_extract_node', { text: ' characters ', imageIds: ['i'] });
  const node = added.graph.nodes.find(item => item.id === added.result.nodeId);
  assert.deepEqual([node.data.task, node.data.text, node.data.extractMode, added.result.mode], ['extract', 'characters', undefined, 'cutout']);
  assert.ok(added.graph.edges.some(edge => edge.source === 'i' && edge.target === node.id));
  const boxed = run('update_node', { nodeId: node.id, extractMode: 'box', text: 'swords' }, added.graph);
  assert.deepEqual(boxed.result, { nodeId: node.id, text: 'swords', mode: 'box', imageIds: ['i'] });
  assert.throws(() => run('update_node', { nodeId: 'p', extractMode: 'box' }, added.graph), /Extract nodes only/);
  assert.throws(() => run('add_extract_node', { text: 'x', imageIds: ['p'] }), /images only/);
});

const controlNode = (id, task, data = {}) => ({ id, type: 'text', position: { x: 100, y: 440 }, data: { task, text: task === 'pose' ? '' : 'A courier robot mid-stride', ...data } });
const feedControl = (graph, node, sources = ['i']) => ({
  ...graph, nodes: [...graph.nodes, node],
  edges: [...graph.edges, ...sources.map(source => ({ id: `${source}-${node.id}`, source, target: node.id }))],
});

test('Pose and ControlNet validate their own fields, require images and use only connected image nodes', () => {
  const pose = feedControl(seed, controlNode('x', 'pose'), ['c', 'i']);
  assert.deepEqual(runInputs(pose, 'x').images.map(item => item.nodeId), ['i']);
  assert.throws(() => imageControlRequest(pose, 'x'), /Create maps/);
  assert.throws(() => runInputs(feedControl(seed, controlNode('x', 'pose'), []), 'x'), /Connect an image/);
  assert.throws(() => runInputs(feedControl(seed, controlNode('x', 'controlnet', { text: '  ' })), 'x'), /Write an image prompt/);
  for (const [task, settings, error] of [
    ['controlnet', { controlModel: 'unknown' }, /ControlNet model/],
    ['pose', { controlModel: 'z-image' }, /ControlNet model/],
    ['pose', { poseHands: 'true' }, /pose hands/],
    ['controlnet', { controlMode: 'edges' }, /ControlNet mode/],
    ['controlnet', { controlMap: 'true' }, /ControlNet ready map/],
    ['pose', { controlMap: false }, /ControlNet ready map/],
    ['controlnet', { controlStrength: 1.01 }, /ControlNet strength/],
    ['controlnet', { controlStrength: '0.75' }, /ControlNet strength/],
    ['controlnet', { controlStrength: -1 }, /ControlNet strength/],
    ['controlnet', { controlCount: 5 }, /ControlNet image count/],
    ['controlnet', { controlCount: 1.5 }, /ControlNet image count/],
    ['pose', { controlCount: 1 }, /ControlNet image count/],
    ['controlnet', { poseHands: true }, /pose hands/],
  ]) assert.throws(() => validateGraph(feedControl(seed, controlNode('x', task, settings))), error);
  const more = Array.from({ length: 10 }, (_, index) => ({ ...seed.nodes[2], id: `image-${index}` }));
  const crowded = feedControl({ ...seed, nodes: [...seed.nodes, ...more] }, controlNode('x', 'controlnet'), ['i', ...more.map(node => node.id)]);
  assert.throws(() => runInputs(crowded, 'x'), /at most 10 images/);
  assert.equal(usesSiteGenerator({ task: 'pose' }), true);
  assert.equal(usesSiteGenerator({ task: 'controlnet' }), true);
});

test('Z-Image accepts individual ready maps and photos, preserves strengths, and refuses unsupported inputs', () => {
  const graph = structuredClone(seed);
  graph.nodes.push({ ...graph.nodes.find(n => n.id === 'i'), id:'depth' });
  const sourceIds = ['i', 'depth'];
  const request = settings => imageControlRequest(feedControl(graph, controlNode('x', 'controlnet', {
    controlModel:'z-image', controlCount:2, controlStrength:0, controlRoles:{ i:'pose', depth:'extract-depth' }, ...settings,
  }), sourceIds), 'x');
  const separate = request({});
  assert.equal(separate.model, 'fal-ai/z-image/turbo/controlnet');
  const ref = { mimeType:'image/png', data:'cG5n' };
  for (const [index, preprocess] of ['none', 'depth'].entries()) {
    assert.deepEqual(imageControlInput(separate, index, ref), {
      prompt: separate.prompt, image_size:{ width:992, height:992 }, num_images:2, output_format:'png',
      image_url:'data:image/png;base64,cG5n', control_scale:0, preprocess, num_inference_steps:8, enable_prompt_expansion:false,
    });
    assert.equal(imageControlEstimate(separate, index), .013);
  }
  assert.equal(imageControlEstimate(request({controlRoles:{ i:'extract-pose' }}), 0), .013);
  assert.equal(imageControlInput(request({controlSeed:0}), 0, ref).seed, 0);
  assert.throws(() => request({controlCombine:true}), /one map per image/);
  assert.throws(() => request({controlRoles:{ i:'normal' }}), /skeletons, depth and edges/);
});

test('ControlNet builds a FLUX Union input and rounds or clamps the stored or decoded aspect', () => {
  const graph = feedControl(structuredClone(seed), controlNode('x', 'controlnet', { controlMode: 'depth', controlMap: true, controlStrength: .71, controlCount: 4 }));
  const image = graph.nodes.find(node => node.id === 'i');
  image.data.pixels = { width: 1600, height: 900 };
  const referenceData = { mimeType: 'image/png', data: 'cG5n', size: { width: 100, height: 900 } };
  const request = imageControlRequest(graph, 'x');
  assert.equal(request.model, 'fal-ai/flux-general');
  assert.deepEqual(imageControlInput(request, 0, referenceData), {
    prompt: 'A courier robot mid-stride', image_size: { width: 1360, height: 768 }, num_images: 4,
    num_inference_steps: 28, guidance_scale: 3.5, output_format: 'png',
    controlnet_unions: [{ path: 'Shakker-Labs/FLUX.1-dev-ControlNet-Union-Pro-2.0', controls: [
      { control_image_url: 'data:image/png;base64,cG5n', control_mode: 'depth', conditioning_scale: .71, end_percentage: .8 },
    ] }],
  });
  delete image.data.pixels;
  const decoded = imageControlRequest(graph, 'x');
  assert.deepEqual(imageControlInput(decoded, 0, referenceData).image_size, { width: 512, height: 2048 });
  assert.deepEqual(imageControlInput(decoded, 0, { ...referenceData, size: { width: 900, height: 100 } }).image_size, { width: 2048, height: 512 });
});

test('ControlNet queues the selected preprocessor once, passes its URL directly and accepts legacy ready maps', async () => {
  const cdn = 'https://v3.fal.media', queue = 'https://queue.fal.run', map = `${cdn}/map.png`, output = `${cdn}/output.png`;
  const referenceData = { mimeType: 'image/png', data: 'cG5n', size: { width: 640, height: 480 } };
  const dataUrl = 'data:image/png;base64,cG5n';
  for (const [settings, fromPose, preprocessor, expectedInput, mode] of [
    [{}, false, 'fal-ai/dwpose', { image_url: dataUrl, draw_mode: 'body-pose' }, 'pose'],
    [{}, true, null, null, 'pose'],
    [{ controlMap: true }, false, null, null, 'pose'],
    [{ controlMode: 'none' }, false, null, null, 'pose'],
    [{ controlMode: 'depth' }, true, 'fal-ai/image-preprocessors/depth-anything/v2', { image_url: dataUrl }, 'depth'],
    [{ controlMode: 'canny' }, false, 'fal-ai/image-preprocessors/lineart', { image_url: dataUrl, coarse: false }, 'canny'],
    [{ controlMode: 'canny', controlMap: true }, false, null, null, 'canny'],
  ]) {
    const graph = feedControl(structuredClone(seed), controlNode('x', 'controlnet', settings));
    if (fromPose) {
      graph.nodes.find(node => node.id === 'i').data.runId = 'pose-run';
      graph.runs.push({ id: 'pose-run', task: 'pose' });
    }
    const posts = [], downloads = [], costs = [];
    await falImageControl(imageControlRequest(graph, 'x'), 0, referenceData, {
      key: 'fake', onCost: usd => costs.push(usd), place: () => {},
      fetcher: async (url, init) => {
        if (init?.method === 'POST') {
          posts.push([url.slice(queue.length + 1), JSON.parse(init.body)]);
          const job = url.endsWith('/flux-general') ? 'generate' : 'preprocess';
          return Response.json({ status_url: `${queue}/${job}/status`, response_url: `${queue}/${job}` });
        }
        if (url.endsWith('/status/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
        if (url === `${queue}/preprocess`) return Response.json({ image: { url: map } });
        if (url === `${queue}/generate`) return Response.json({ images: [{ url: output, width: 800, height: 1000 }] });
        downloads.push(url);
        return new Response(png(800, 1000));
      },
    });
    assert.deepEqual(posts.map(([model]) => model), [...(preprocessor ? [preprocessor] : []), 'fal-ai/flux-general']);
    if (preprocessor) assert.deepEqual(posts[0][1], expectedInput);
    assert.deepEqual(posts.at(-1)[1].controlnet_unions[0].controls[0], {
      control_image_url: preprocessor ? map : dataUrl, control_mode: mode, conditioning_scale: .75, end_percentage: mode === 'pose' ? .65 : .8,
    });
    assert.deepEqual(downloads, [output]);
    assert.equal(costs.at(-1), preprocessor === 'fal-ai/dwpose' ? .062 : .06);
  }
});

test('ControlNet keeps the DWPose cost if FLUX refuses to queue', async () => {
  const graph = feedControl(seed, controlNode('x', 'controlnet'));
  const queue = 'https://queue.fal.run', costs = [];
  await assert.rejects(falImageControl(imageControlRequest(graph, 'x'), 0, { mimeType: 'image/png', data: 'cG5n' }, {
    key: 'fake', onCost: usd => costs.push(usd), place: () => assert.fail('No output was generated'),
    fetcher: async url => {
      if (url.endsWith('/dwpose')) return Response.json({ status_url: `${queue}/pose/status`, response_url: `${queue}/pose` });
      if (url.endsWith('/status/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
      if (url === `${queue}/pose`) return Response.json({ image: { url: 'https://v3.fal.media/map.png' } });
      assert.equal(url, `${queue}/fal-ai/flux-general`);
      return Response.json({ detail: 'Refused' }, { status: 422 });
    },
  }), /Refused/);
  assert.deepEqual(costs, [.002]);
});

runtimeTest('ControlNet reserves the decoded aspect when an old reference has no pixels and its first range has no size', async t => {
  const { boardRoom, env } = cloudSetup(t);
  const webp = Buffer.alloc(300 * 1024);
  webp.write('RIFF', 0); webp.writeUInt32LE(webp.length - 8, 4);
  webp.write('WEBPVP8L', 8); webp.writeUInt32LE(webp.length - 20, 16);
  webp[20] = 0x2f; webp.writeUInt32LE((900 - 1) << 14 | (1600 - 1), 21);
  const reads = [];
  t.mock.method(env.FILES, 'get', async (key, options) => {
    assert.equal(key, `assets/${reference}`);
    const length = options?.range?.length;
    reads.push(length);
    return { size: webp.length, arrayBuffer: async () => Uint8Array.from(webp.subarray(0, length)).buffer };
  });
  const request = imageControlRequest(feedControl(seed, controlNode('x', 'controlnet', { controlMap: true })), 'x');
  assert.equal(await boardRoom.referencesProblem(request, false, 'ControlNet'), null);
  assert.deepEqual(reads, [256 * 1024, undefined]);
  assert.deepEqual(request.inspected[0].size, { width: 1600, height: 900 });
  assert.equal(imageControlEstimate(request, 0), 1360 * 768 / 1e6 * .075);
});

test('agents can create and edit both image control nodes, with validated options', async () => {
  const { toolByName, runBoardTool, checkArgs } = await import('../cloud/mcp-tools.mjs');
  const run = (name, args, graph = seed) => {
    const tool = toolByName.get(name);
    checkArgs({ boardId: '12345678-1234-1234-1234-123456789abc', ...args }, tool.inputSchema);
    return runBoardTool(tool, { graph, args, user, prepared: {}, templates: [] });
  };
  const pose = run('add_pose_node', { imageIds: ['i'] }), nodeId = pose.result.nodeId;
  assert.deepEqual(pose.result.imageIds, ['i']);
  assert.equal(pose.result.poseDetector, 'dwpose');
  assert.equal(run('update_node', { nodeId, poseDetector:'mediapipe' }, structuredClone(pose.graph)).result.poseDetector, 'mediapipe');
  assert.deepEqual(pose.graph.nodes.find(node => node.id === nodeId).data.text, '');
  assert.equal(run('update_node', { nodeId, poseHands: true }, pose.graph).result.poseHands, true);
  const net = run('add_controlnet_node', { text: '  Robot  ', imageIds: ['i'], controlMode: 'depth', controlMap: true, controlStrength: 0, controlCount: 4 });
  assert.deepEqual(net.result, { nodeId: net.result.nodeId, pageId: 'page-1', text: 'Robot', imageIds: ['i'], controlMode: 'depth', controlMap: true, controlStrength: 0, controlCount: 4 });
  const changed = run('update_node', { nodeId: net.result.nodeId, controlMode: 'canny', controlMap: false, controlStrength: .63, controlCount: 2 }, net.graph);
  assert.deepEqual([changed.result.controlMode, changed.result.controlMap, changed.result.controlStrength, changed.result.controlCount], ['canny', false, .63, 2]);
  const legacy = feedControl(seed, controlNode('x', 'controlnet', { controlMode: 'none' }));
  assert.equal(run('update_node', { nodeId: 'x', controlMode: 'depth' }, legacy).result.controlMap, true);
  const editedLegacy = run('update_node', { nodeId: 'x', controlMap: false }, legacy);
  assert.deepEqual([editedLegacy.result.controlMode, editedLegacy.result.controlMap], ['pose', false]);
  assert.throws(() => run('update_node', { nodeId, controlMap: true }, pose.graph), /ControlNet nodes only/);
  assert.throws(() => run('update_node', { nodeId, controlCount: 2 }, pose.graph), /ControlNet nodes only/);
  assert.throws(() => run('update_node', { nodeId: net.result.nodeId, controlStrength: 1.01 }, net.graph), /valid number/);
  assert.throws(() => run('add_controlnet_node', { text: 'Robot', controlMode: 'none' }), /controlMode is invalid/);
  assert.throws(() => run('add_controlnet_node', { text: 'Robot', controlMap: 'true' }), /controlMap/);
  assert.throws(() => run('add_controlnet_node', { text: '  ' }), /Write an image prompt/);
  assert.throws(() => run('add_pose_node', { imageIds: ['p'] }), /images only/);
});

runtimeTest('Preprocessor runs only in the browser, including on legacy boards, without charging the team', async t => {
  const requester = { ...user, email:'lead@studio.example' };
  const maps = ['pose','depth','canny','normal'];
  for (const key of ['', 'configured-test-key']) {
    const { boardRoom, board, directory } = cloudSetup(t, { FAL_KEY:key });
    await boardRoom.setName(board.id);
    const mcp = (tool, args) => boardRoom.mcp({tool, args, user:requester});
    const { value:node } = await mcp('add_pose_node', {imageIds:['i'], poseHands:true, outputMaps:maps});
    assert.deepEqual(node.outputMaps, maps);
    for (const saved of [{}, {preprocessProvider:'fal',outputMaps:maps}, {preprocessProvider:'browser',outputMaps:maps}]) {
      const current = readCloudGraph(boardRoom.document);
      const nodes = current.nodes.map(n => n.id === node.nodeId ? {...n,data:{task:'pose',text:'',...saved}} : n);
      applyLocalGraph(boardRoom.document, {...current,nodes}, current, 'import');
      const started = await boardRoom.startNano({nodeId:node.nodeId,requester});
      assert.equal(started.status, 400);
      assert.match(started.error, /Create maps.*browser/);
      assert.equal((await mcp('start_run',{nodeId:node.nodeId})).error, started.error);
    }
    assert.equal(readCloudGraph(boardRoom.document).runs.length, 0);
    assert.deepEqual(directory.nanoUsage(requester.email), {usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0});
  }
});

runtimeTest('ControlNet accepts an existing Pose output and a photo with real megapixel settlement and durable links', async t => {
  const email = 'lead@studio.example', requester = { ...user, email };
  const { boardRoom, board, cookie, request, directory, files, settle } = cloudSetup(t, { FAL_KEY: 'fal-test-key', GEMINI_API_KEY: '', NANO_BANANA_DAILY_USD: '4' });
  await boardRoom.setName(board.id);
  const status = await (await request('/api/nano', { cookie: await cookie(email) })).json();
  assert.equal(status.configured, false);
  assert.equal(imageControlState(status).ready, true);
  const add = (name, args) => boardRoom.mcp({ tool: name, args, user: requester });
  const start = nodeId => add('start_run', { nodeId });
  const submissions = [], release = gate(), sizes = [[1000, 1000], [2000, 1000]];
  t.after(() => release.open());
  const queue = 'https://queue.fal.run', mapUrl = 'https://v3.fal.media/control-map.png';
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init?.method === 'POST' && url.startsWith(queue)) {
      const body = JSON.parse(init.body), job = submissions.length;
      submissions.push({ url, body, auth: init.headers.Authorization });
      return Response.json({ status_url: `${queue}/job/${job}/status`, response_url: `${queue}/job/${job}` });
    }
    if (url.endsWith('/status/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url === `${queue}/job/1`) return Response.json({ image: { url: mapUrl } });
    if (url.startsWith(`${queue}/job/`)) {
      await release.promise;
      return Response.json({ images: sizes.map(([width, height], index) => ({ url: `https://v3.fal.media/control-${index}.png`, width, height })) });
    }
    const match = /\/control-([01])\.png$/.exec(url);
    if (match) return new Response(png(...sizes[Number(match[1])]));
    throw new Error(`Unexpected request ${url}`);
  });
  const { value: pose } = await add('add_pose_node', { imageIds: ['i'], poseHands: true });
  const before = readCloudGraph(boardRoom.document), poseId = 'saved-pose';
  const asset = '11111111-1111-4111-8111-111111111111.png', bytes = png(512,512);
  files.set('assets/'+asset, {bytes, size:bytes.byteLength});
  const image = {id:poseId,type:'image',position:{x:400,y:440},data:{asset,caption:'Front view pose',runId:'old-pose'}};
  const oldRun = {id:'old-pose',nodeId:pose.nodeId,task:'pose',status:'completed',outputIds:[poseId]};
  applyLocalGraph(boardRoom.document, {...before,nodes:[...before.nodes,image],
    edges:[...before.edges,{id:'pose-output',source:pose.nodeId,target:poseId}]}, before, 'import');
  boardRoom.document.getMap('runs').set(oldRun.id,oldRun);

  const { value: control } = await add('add_controlnet_node', { text: 'Robot', imageIds: [poseId, 'i'], controlStrength: .4, controlCount: 2 });
  const controlStart = await start(control.nodeId);
  assert.equal(controlStart.value.generator, 'fal');
  assert.equal(directory.nanoUsage(email).usedToday, 4);
  const squareCost = 2 * .075 * 1024 * 1024 / 1e6, wideCost = 2 * .075 * 1184 * 880 / 1e6;
  assert.ok(Math.abs(directory.nanoUsage(email).teamSpentUsd - (squareCost + wideCost + .002)) < 1e-10);
  const activeGraph = readCloudGraph(boardRoom.document);
  const pending = activeGraph.runs.find(run => run.id === controlStart.value.runId);
  assert.equal(expectedOutputs(activeGraph, pending).length, 4);
  assert.match((await boardRoom.startNano({ nodeId: pose.nodeId, requester })).error, /Create maps/);
  release.open();
  await settle();
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(item => item.id === controlStart.value.runId);
  assert.deepEqual([run.task, run.status, run.model, run.count, run.controlMode, run.controlMap], ['controlnet', 'completed', 'fal-ai/flux-general', 4, 'pose', false]);
  assert.deepEqual(submissions.map(({ url, auth }) => [url, auth]), ['fal-ai/flux-general', 'fal-ai/dwpose', 'fal-ai/flux-general']
    .map(model => [`${queue}/${model}`, 'Key fal-test-key']));
  assert.deepEqual(submissions[1].body, { image_url: `data:image/png;base64,${b64(png(640, 480))}`, draw_mode: 'body-pose' });
  assert.deepEqual([submissions[0], submissions[2]].map(({ body }) => [body.image_size, body.controlnet_unions[0].controls[0]]), [
    [{ width: 1024, height: 1024 }, { control_image_url: `data:image/png;base64,${b64(png(512, 512))}`, control_mode: 'pose', conditioning_scale: .4, end_percentage: .65 }],
    [{ width: 1184, height: 880 }, { control_image_url: mapUrl, control_mode: 'pose', conditioning_scale: .4, end_percentage: .65 }],
  ]);
  const outputs = run.outputIds.map(id => graph.nodes.find(node => node.id === id));
  assert.deepEqual(outputs.map(node => node.data.caption), ['Robot 1', 'Robot 2', 'Robot 3', 'Robot 4']);
  assert.ok(outputs.every(node => files.get(`assets/${node.data.asset}`).httpMetadata.contentType === 'image/png'));
  assert.deepEqual(graph.groups.find(group => group.id === run.autoGroupId).nodeIds, run.outputIds);
  const { usedToday, teamSpentUsd } = directory.nanoUsage(email);
  assert.equal(usedToday, 4);
  assert.ok(Math.abs(teamSpentUsd - .452) < 1e-10);
  assert.deepEqual(directory.ctx.storage.sql.exec('SELECT kind, provider, images FROM nano_usage ORDER BY rowid').toArray(),
    [{ kind: 'controlnet', provider: 'fal', images: 2 }, { kind: 'controlnet', provider: 'fal', images: 2 }]);
  const reload = new Y.Doc();
  t.after(() => reload.destroy());
  Y.applyUpdate(reload, Y.encodeStateAsUpdate(boardRoom.document));
  const saved = readCloudGraph(reload);
  for (const [target, source] of [[poseId, pose.nodeId], ...run.outputIds.map(id => [id, control.nodeId])]) {
    assert.ok(saved.edges.some(edge => edge.target === target && edge.source === source));
  }
  const view = canvasView(saved.nodes.map(node => ({ ...node, selected: node.id === poseId })), saved.edges, []);
  assert.ok(view.nodes.find(node => node.id === poseId).handles.some(handle => handle.type === 'target'));
  const withoutRunIds = { ...saved, nodes: saved.nodes.map(node => {
    if (node.type !== 'image') return node;
    const { runId, ...data } = node.data;
    return { ...node, data };
  }) };
  applyLocalGraph(reload, withoutRunIds, saved, 'import');
  const imported = readCloudGraph(reload), importedView = canvasView(imported.nodes.map(node => ({ ...node, selected: true })), imported.edges, []);
  for (const id of [poseId, ...run.outputIds]) {
    assert.ok(imported.edges.some(edge => edge.target === id));
    assert.ok(importedView.nodes.find(node => node.id === id).handles.some(handle => handle.type === 'target'));
  }
  const changed = { ...saved, nodes: saved.nodes.map(node => node.id === control.nodeId ? { ...node, data: { ...node.data, controlMode: 'depth' } } : node) };
  assert.deepEqual(imageControlRequest(changed, control.nodeId).sources.map(input => input.preprocessor), Array(2).fill('fal-ai/image-preprocessors/depth-anything/v2'));
  assert.deepEqual(imageControlRequest({ ...saved, runs: [] }, control.nodeId).sources.map(input => input.preprocessor), Array(2).fill('fal-ai/dwpose'));
});

runtimeTest('combined pose and depth freeze both weights and reserve, request and settle one image', async t => {
  const email = 'lead@studio.example', requester = {...user, email};
  const {boardRoom, board, directory, settle} = cloudSetup(t, {FAL_KEY:'test-key', NANO_BANANA_DAILY_USD:'1'});
  await boardRoom.setName(board.id);
  const before = readCloudGraph(boardRoom.document), position = {x:0, y:0};
  const inputs = [
    {id:'pose-map', type:'image', position, data:{asset:reference}},
    {id:'depth-map', type:'image', position, data:{asset:reference}},
  ];
  applyLocalGraph(boardRoom.document, {...before,nodes:[...before.nodes,...inputs]}, before, 'test');
  const controlWeights = {'pose-map':0, 'depth-map':.62};
  const controlRoles = {'pose-map':'pose', 'depth-map':'depth'};
  const added = await boardRoom.mcp({tool:'add_controlnet_node',args:{text:'A knight',imageIds:inputs.map(n=>n.id),controlCombine:true,controlWeights,controlRoles},user:requester});
  const queue = 'https://queue.fal.run', imageUrl = 'https://v3.fal.media/combined.png', gateResult = gate(), posts = [];
  t.after(() => gateResult.open());
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init?.method === 'POST' && url === `${queue}/fal-ai/flux-general`) {
      posts.push(JSON.parse(init.body));
      return Response.json({request_id:'joined', status_url:`${queue}/job/joined/status`, response_url:`${queue}/job/joined`});
    }
    if (url === `${queue}/job/joined/status/stream`) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url === `${queue}/job/joined`) { await gateResult.promise; return Response.json({images:[{url:imageUrl,width:992,height:992}]}); }
    if (url === imageUrl) return new Response(png(992,992));
    throw new Error(`Unexpected request: ${url}`);
  });
  const start = await boardRoom.startNano({nodeId:added.value.nodeId,requester});
  assert.ok(start.run?.id, start.error);
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(r=>r.id===start.run.id);
  assert.equal(run.outputCount,1); assert.equal(expectedOutputs(graph, run).length,1);
  assert.deepEqual(run.controlWeights,controlWeights);
  assert.deepEqual(run.controlRoles,controlRoles);
  assert.deepEqual(directory.nanoUsage(email),{usedToday: 1, spentTodayUsd: .075, teamSpentUsd: .075});
  gateResult.open(); await settle();
  assert.equal(posts.length,1);
  assert.equal(posts[0].num_images,1);
  const [union] = posts[0].controlnet_unions;
  assert.equal(union.path, 'Shakker-Labs/FLUX.1-dev-ControlNet-Union-Pro-2.0');
  assert.deepEqual(union.controls.map(c=>[c.control_mode,c.conditioning_scale,c.end_percentage]),[['pose',0,.65],['depth',.62,.8]]);
  const finished = readCloudGraph(boardRoom.document).runs.find(r=>r.id===run.id);
  assert.deepEqual([finished.status,finished.outputIds.length],['completed',1]);
  assert.deepEqual(directory.nanoUsage(email),{usedToday: 1, spentTodayUsd: .075, teamSpentUsd: .075});
});

test('fake fal serves control maps and distinct sized FLUX PNGs and logs preprocessing without opening a socket', async t => {
  const { fakeFalHandler } = await import('../scripts/fake-fal.mjs'), handler = fakeFalHandler({ delay: 0 });
  const logs = [];
  t.mock.method(console, 'log', line => logs.push(line));
  const request = async (url, input) => {
    const method = input ? 'POST' : 'GET', chunks = input ? [Buffer.from(JSON.stringify(input))] : [];
    const req = Object.assign(Readable.from(chunks), { method, url: new URL(url, 'http://localhost').pathname, headers: { host: 'localhost', authorization: 'Key fake' } });
    let status, body;
    await handler(req, { writeHead: code => { status = code; }, end: value => { body = value; } });
    assert.equal(status, 200);
    return body;
  };
  const image_url = `data:image/png;base64,${b64(png())}`;
  const pose = JSON.parse(await request('/fal-ai/dwpose', { image_url, draw_mode: 'body-pose' }));
  const { image } = JSON.parse(await request(pose.response_url));
  const skeleton = await pngPixels(await request(image.url));
  assert.deepEqual([skeleton.width, skeleton.height, ...skeleton.data.subarray(0, 4)], [128, 128, 0, 0, 0, 255]);
  assert.ok(skeleton.data.some((value, index) => index % 4 !== 3 && value > 0));
  const depth = JSON.parse(await request('/fal-ai/image-preprocessors/depth-anything/v2', { image_url }));
  const edges = JSON.parse(await request('/fal-ai/image-preprocessors/lineart', { image_url, coarse: false }));
  const depthMap = JSON.parse(await request(depth.response_url)).image, edgeMap = JSON.parse(await request(edges.response_url)).image;
  const [grey, lines] = await Promise.all([depthMap, edgeMap].map(async file => pngPixels(await request(file.url))));
  assert.deepEqual([...grey.data.subarray(128 * 64 * 4, 128 * 64 * 4 + 4)], [129, 129, 129, 255]);
  assert.deepEqual([...lines.data.subarray(0, 8)], [255, 255, 255, 255, 0, 0, 0, 255]);
  const control = JSON.parse(await request('/fal-ai/flux-general', {
    prompt: 'Robot', num_images: 4, image_size: { width: 1184, height: 880 },
    controlnet_unions: [{ path: 'Shakker-Labs/FLUX.1-dev-ControlNet-Union-Pro-2.0', controls: [{ control_image_url: edgeMap.url, control_mode: 'canny' }] }],
  }));
  const { images } = JSON.parse(await request(control.response_url));
  const files = await Promise.all(images.map(output => request(output.url)));
  assert.equal(new Set(files.map(b64)).size, 4);
  assert.ok(images.every(({ width, height }) => width === 1184 && height === 880));
  assert.deepEqual(files.map(imageSize), images.map(({ width, height }) => ({ width, height })));
  assert.match(logs.at(-1), /queued fal-ai\/flux-general .*"control_mode":"canny","preprocessor":"fal-ai\/image-preprocessors\/lineart","image_size":\{"width":1184,"height":880\}/);
});


runtimeTest('a fal.ai answer pointing elsewhere is refused, and Topaz without the fal.ai key is not offered', async t => {
  const { boardRoom, board, settle, directory } = cloudSetup(t, { FAL_KEY: 'fal-test-key' });
  await boardRoom.setName(board.id);
  addUpscale(boardRoom, { upscaler: 'seedvr', scale: 2 });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    calls.push(String(url));
    return Response.json({ request_id: 'x', status_url: 'https://attacker.example/status', response_url: 'https://attacker.example/result' });
  });
  const result = await boardRoom.startNano({ nodeId: 'u', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  await settle();
  assert.deepEqual(calls, ['https://queue.fal.run/fal-ai/seedvr/upscale/image']);
  const run = boardRoom.document.getMap('runs').get(result.run.id);
  assert.deepEqual([run.status, run.error], ['failed', 'The upscaler returned an unreadable response. Try again.']);
  assert.deepEqual(directory.nanoUsage('lead@studio.example'), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  delete boardRoom.env.FAL_KEY;
  assert.deepEqual(await boardRoom.startNano({ nodeId: 'u', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } }), { error: 'Topaz and SeedVR2 aren’t set up on this site yet. Choose Nano Banana, or ask the site owner to add a fal.ai key.', status: 503 });
});

runtimeTest('Nano Banana upscales through an image-only direct request', async t => {
  const { boardRoom, board, settle } = cloudSetup(t);
  await boardRoom.setName(board.id);
  addUpscale(boardRoom, { upscaler: 'nano-banana', scale: 4 });
  const calls = fakeGemini(t, () => Response.json(interaction([png(4096, 3072)])));
  const result = await boardRoom.startNano({ nodeId: 'u', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  await settle();
  assert.equal(calls.length, 1);
  const { body } = calls[0];
  assert.deepEqual(body.response_format, { type: 'image', image_size: '4K' });
  assert.deepEqual(body.generation_config, { image_config: { task: 'upscale' } }); assert.deepEqual(body.input.map(item => item.type), ['image']); assert.equal(body.model, 'gemini-nano-banana-3');
  const graph = readCloudGraph(boardRoom.document), output = graph.nodes.find(node => node.data.runId === result.run.id);
  assert.deepEqual(output.data.pixels, { width: 4096, height: 3072 });
  assert.equal(graph.runs.find(run => run.id === result.run.id).status, 'completed');
});

test('agents add an upscale node fed by images on one page', async () => {
  const { toolByName, runBoardTool } = await import('../cloud/mcp-tools.mjs');
  const graph = { nodes: [{ id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { asset: reference } }, { id: 'p', type: 'text', position: { x: 0, y: 400 }, data: { text: 'A robot' } }], edges: [], groups: [], runs: [] };
  const run = (args, fal = true) => runBoardTool(toolByName.get('add_upscale_node'), { graph, args, user: { name: 'Lead', email: 'lead@studio.example' }, prepared: { fal }, templates: [] });
  const { result, graph: next } = run({ imageIds: ['i'], upscaler: 'seedvr', scale: 4 });
  const added = next.nodes.find(node => node.id === result.nodeId);
  assert.deepEqual({ ...added.data, createdAt: 0 }, { text: '', task: 'upscale', upscaler: 'seedvr', scale: 4, createdAt: 0 });
  assert.deepEqual(next.edges.map(edge => [edge.source, edge.target]), [['i', result.nodeId]]);
  assert.equal(run({ imageIds: ['i'] }).graph.nodes.at(-1).data.upscaler, 'topaz');
  // While the site's fal.ai upscalers are off, agents get Nano Banana and are told why Topaz is refused.
  assert.equal(run({ imageIds: ['i'] }, false).graph.nodes.at(-1).data.upscaler, 'nano-banana');
  assert.throws(() => run({ imageIds: ['i'], upscaler: 'topaz' }, false), /off on this site/);
  assert.throws(() => run({ imageIds: ['p'] }), /Upscale images only/);
  assert.throws(() => run({ imageIds: ['i'], scale: 3 }), /Invalid upscale size/);
});

// A real RGB PNG, every pixel (x mod 256, y mod 256, 90), for upscales that are padded and cut back.
async function realPng(width, height) {
  const { deflateSync } = await import('node:zlib');
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = bytes => { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data]))); return Buffer.concat([head, data, tail]); };
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set([x & 255, y & 255, 90], y * (width * 3 + 1) + 1 + x * 3);
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

// Cloudflare Images as the IMAGES binding: records each transformation and answers with what `produce` makes of it.
function fakeImages(produce) {
  const calls = [];
  return { calls, binding: { input(stream) {
    const transforms = [];
    const chain = { transform(options) { transforms.push(options); return chain; }, async output(options) {
      const call = { transforms, output: options, bytes: new Uint8Array(await new Response(stream).arrayBuffer()) };
      calls.push(call);
      const bytes = await produce(call);
      return { response: () => new Response(bytes), contentType: () => options.format };
    } };
    return chain;
  } } };
}
// Just enough of a JPEG for its format and size to be read.
const jpeg = (width, height) => new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);

runtimeTest('a Nano Banana upscale of a 2:1 image sends the source shape unpadded and corrects a mismatched JPEG ratio', async t => {
  const images = fakeImages(({ transforms }) => { const { trim } = transforms[0]; return jpeg(320 - trim.left - trim.right, 180 - trim.top - trim.bottom); });
  const { boardRoom, board, files, settle } = cloudSetup(t, { IMAGES: images.binding });
  await boardRoom.setName(board.id);
  files.set(`assets/${reference}`, { bytes: await realPng(200, 100), size: 1 });
  addUpscale(boardRoom, { upscaler: 'nano-banana', scale: 2 });
  const calls = fakeGemini(t, () => Response.json({ ...interaction([]), steps: [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/jpeg', data: b64(jpeg(320, 180)) }] }] }));
  const result = await boardRoom.startNano({ nodeId: 'u', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  await settle();
  const { body } = calls[0], sent = Buffer.from(body.input[0].data, 'base64');
  assert.equal(body.response_format.aspect_ratio, undefined);
  assert.equal(body.input[0].mime_type, 'image/png');
  assert.deepEqual(imageSize(sent), { width: 200, height: 100 });
  assert.deepEqual(images.calls.map(call => [call.transforms, call.output]), [[[{ trim: { top: 10, left: 0, bottom: 10, right: 0 } }], { format: 'image/jpeg', quality: 95 }]]);
  const output = readCloudGraph(boardRoom.document).nodes.find(node => node.data.runId === result.run.id);
  assert.deepEqual(output.data.pixels, { width: 320, height: 160 }); assert.match(output.data.asset, /\.jpg$/);
});

runtimeTest('the ratio of a PNG upscale answer is corrected without Cloudflare Images', async t => {
  const images = fakeImages(({ transforms }) => realPng(transforms[0].width, transforms[0].height));
  const { boardRoom, board, files, settle, env } = cloudSetup(t, { IMAGES: images.binding });
  await boardRoom.setName(board.id);
  files.set(`assets/${reference}`, { bytes: await realPng(200, 100), size: 1 });
  addUpscale(boardRoom, { upscaler: 'nano-banana', scale: 2 });
  const answer = await realPng(320, 180);
  let calls = fakeGemini(t, () => Response.json(interaction([answer])));
  let result = await boardRoom.startNano({ nodeId: 'u', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  await settle();
  assert.deepEqual(readCloudGraph(boardRoom.document).nodes.find(node => node.data.runId === result.run.id).data.pixels, { width: 320, height: 160 });
  assert.equal(images.calls.length, 0);
  // A JPEG reference also goes in at its original shape.
  const photo = '87654321-4321-4321-4321-cba987654321.jpg';
  files.set(`assets/${photo}`, { bytes: jpeg(200, 100), size: 1 });
  const before = readCloudGraph(boardRoom.document);
  applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, { id: 'j', type: 'image', position: { x: 0, y: 900 }, data: { asset: photo } }, { id: 'v', type: 'text', position: { x: 400, y: 900 }, data: { text: '', task: 'upscale', upscaler: 'nano-banana', scale: 2 } }], edges: [...before.edges, { id: 'jv', source: 'j', target: 'v' }] }, before, 'seed');
  result = await boardRoom.startNano({ nodeId: 'v', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  await settle();
  assert.equal(images.calls.length, 0);
  assert.equal(calls.at(-1).body.input[0].mime_type, 'image/jpeg');
  assert.equal(readCloudGraph(boardRoom.document).runs.find(run => run.id === result.run.id).status, 'completed');
  // The PNG correction also works when the binding is unavailable.
  delete env.IMAGES; t.mock.restoreAll();
  calls = fakeGemini(t, () => Response.json(interaction([answer])));
  boardRoom.document.getMap('runs').forEach((run, id) => { if (run.nodeId === 'u') boardRoom.document.getMap('runs').delete(id); });
  result = await boardRoom.startNano({ nodeId: 'u', requester: { name: 'Lead', email: 'lead@studio.example', color: user.color } });
  await settle();
  assert.deepEqual(imageSize(new Uint8Array(Buffer.from(calls[0].body.input[0].data, 'base64'))), { width: 200, height: 100 });
  assert.deepEqual(readCloudGraph(boardRoom.document).nodes.find(node => node.data.runId === result.run.id).data.pixels, { width: 320, height: 160 });
});

runtimeTest('3D runs use each fal model and its exact budget, place GLBs/posters sequentially and refund unstarted work', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs'), { model3dModels } = await import('../graph.mjs');
  const { boardRoom, board, directory, files, settle } = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'fal-test-key' }); await boardRoom.setName(board.id);
  const model3dPrices = { hunyuan: .375, trellis: .30, rodin: .40, tripo: .30, tripoSmart: 1.10, meshy: 1.20, meshySmart: .60 }; let pendingModel = null, activeDownloads = 0, maxDownloads = 0, calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') {
      const modeler = Object.keys(model3dModels).find(key => String(url).endsWith(model3dModels[key])); assert.ok(modeler);
      assert.equal(activeDownloads, 0); pendingModel = modeler; calls.push({ modeler, input: JSON.parse(init.body) });
      return Response.json({ status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result', cancel_url: 'https://queue.fal.run/cancel' });
    }
    if (url === 'https://queue.fal.run/status/stream') return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url === 'https://queue.fal.run/status') return Response.json({ status: 'COMPLETED' });
    if (url === 'https://queue.fal.run/result') return Response.json({ [['rodin', 'tripo', 'tripoSmart'].includes(pendingModel) ? 'model_mesh' : 'model_glb']: { url: 'https://media.example/cube.glb' }, ...(pendingModel === 'hunyuan' ? { thumbnail: { url: 'https://media.example/poster.png' } } : pendingModel.startsWith('tripo') ? { rendered_image: { url: 'https://media.example/poster.png' } } : {}) });
    assert.equal(init.headers, undefined);
    if (url.endsWith('.png')) return new Response(png(640, 480));
    if (url.endsWith('.glb')) {
      activeDownloads++; maxDownloads = Math.max(maxDownloads, activeDownloads);
      return new Response(new ReadableStream({ start(controller) { controller.enqueue(cubeGlb()); controller.close(); activeDownloads--; } }));
    }
    throw new Error('Unexpected: ' + url);
  });
  const requester = { ...user, email: 'lead@studio.example' }; let spent = 0;
  for (const modeler of Object.keys(model3dModels)) {
    const before = readCloudGraph(boardRoom.document), id = '3d-' + modeler;
    applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, { id, type: 'text', position: { x: 0, y: 500 }, data: { text: '', task: 'model3d', modeler } }], edges: [...before.edges, { id: 'e-' + modeler, source: 'i', target: id }] }, before, 'seed');
    const started = await boardRoom.startNano({ nodeId: id, requester }); assert.ok(started.run); await settle();
    const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(r => r.id === started.run.id), model = graph.nodes.find(n => n.data.runId === run.id);
    assert.deepEqual([run.status, run.task, run.model, run.label], ['completed', 'model3d', model3dModels[modeler], '3D model']);
    assert.equal(model.type, 'model'); assert.match(model.data.asset, /\.glb$/); assert.ok(files.has('assets/' + model.data.asset));
    assert.equal(model.data.modeler, modeler); assert.deepEqual(model.data.source, { nodeId: 'i', name: 'Front view' });
    assert.equal(model.data.bytes, cubeGlb().length); assert.equal(model.data.usd, model3dPrices[modeler]);
    assert.equal(model.data.author.name, requester.name); assert.ok(Number.isFinite(Date.parse(model.data.createdAt))); validateGraph(graph);
    assert.equal(model.data.name, calls.length === 1 ? 'Front view 3D' : 'Front view 3D ' + calls.length);
    assert.equal(['hunyuan', 'tripo', 'tripoSmart'].includes(modeler) ? model.data.poster !== reference : model.data.poster === reference, true);
    assert.equal(files.get('assets/' + model.data.asset).httpMetadata.contentType, 'model/gltf-binary');
    assert.ok(graph.edges.some(e => e.source === id && e.target === model.id)); spent += model3dPrices[modeler];
    assert.ok(Math.abs(directory.nanoUsage(requester.email).teamSpentUsd - spent) < 1e-9);
  }
  assert.equal(maxDownloads, 1); assert.equal(calls.length, Object.keys(model3dPrices).length); assert.equal(directory.nanoUsage(requester.email).usedToday, calls.length);
  delete boardRoom.env.FAL_KEY;
  assert.equal((await boardRoom.startNano({ nodeId: '3d-hunyuan', requester })).status, 503);
});

runtimeTest('3D rejects invalid files after billing, keeps successful partial outputs, and enforces access/daily/monthly limits', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs');
  const app = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'key', NANO_BANANA_DAILY_USD: '2', NANO_BANANA_MONTHLY_USD: '1' }); await app.boardRoom.setName(app.board.id);
  const before = readCloudGraph(app.boardRoom.document), generator = { id: '3d', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'model3d' } };
  const second = { id: 'i2', type: 'image', position: { x: 0, y: 500 }, data: { asset: reference, caption: 'Side view' } };
  applyLocalGraph(app.boardRoom.document, { ...before, nodes: [...before.nodes, generator, second], edges: [...before.edges, { id: '3di', source: 'i', target: '3d' }, { id: '3di2', source: 'i2', target: '3d' }] }, before, 'seed');
  let submissions = 0;
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') { const id = ++submissions; return Response.json({ status_url: 'https://queue.fal.run/' + id + '/status', response_url: 'https://queue.fal.run/' + id + '/result' }); }
    if (url.endsWith('/status')) return Response.json({ status: 'COMPLETED' });
    if (url.endsWith('/result')) return Response.json({ model_glb: { url: 'https://media.example/' + new URL(url).pathname.split('/')[1] + '.glb' } });
    return new Response(url.endsWith('/1.glb') ? cubeGlb() : new Uint8Array(12));
  });
  const requester = { ...user, email: 'lead@studio.example' };
  assert.equal((await app.boardRoom.startNano({ nodeId: '3d', requester: { ...requester, email: 'outsider@example.com' } })).status, 403);
  app.directory.changeTeamAccess(requester.email, { model3d: { email: requester.email, allowed: false } });
  assert.equal(app.directory.nanoAllowed(requester.email), true);
  const denied = await app.boardRoom.startNano({ nodeId: '3d', requester });
  assert.equal(denied.status, 403); assert.equal(denied.error, '3D generation isn’t available for your account. Ask a site admin for access.');
  assert.equal(submissions, 0); assert.deepEqual(app.directory.nanoUsage(requester.email), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  app.directory.changeTeamAccess(requester.email, { model3d: { email: requester.email, allowed: true } });
  app.directory.changeTeamAccess(requester.email, { nano: { entry: '@studio.example', allowed: false } });
  assert.equal(app.directory.nanoAllowed(requester.email), false);
  const run = await app.boardRoom.startNano({ nodeId: '3d', requester }); assert.ok(run.run); await app.settle();
  const saved = app.boardRoom.document.getMap('runs').get(run.run.id);
  assert.equal(saved.status, 'completed'); assert.equal(saved.count, 1); assert.match(saved.error, /1 of 2 models failed/);
  assert.deepEqual(app.directory.nanoUsage(requester.email), { usedToday: 1, spentTodayUsd: .75, teamSpentUsd: .75 });
  const rejected = await app.boardRoom.startNano({ nodeId: '3d', requester }); assert.equal(rejected.status, 429); assert.match(rejected.error, /budget|limit/); assert.equal(submissions, 2);
});

runtimeTest('3D shrinks large images via IMAGES and fails before billing when resize is unavailable', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs'), app = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'key' }); await app.boardRoom.setName(app.board.id);
  const before = readCloudGraph(app.boardRoom.document);
  applyLocalGraph(app.boardRoom.document, { ...before, nodes: [...before.nodes, { id: '3d', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'model3d' } }], edges: [...before.edges, { id: '3di', source: 'i', target: '3d' }] }, before, 'seed');
  app.files.set('assets/' + reference, { bytes: png(5000, 4500), size: 33 });
  const requester = { ...user, email: 'lead@studio.example' };
  const failed = await app.boardRoom.startNano({ nodeId: '3d', requester }); await app.settle();
  assert.equal(failed.status, 400); assert.match(failed.error, /needs resizing/); assert.equal(failed.run, undefined); assert.equal(app.directory.nanoUsage(requester.email).usedToday, 0);
  const transforms = []; let submitted;
  app.boardRoom.env.IMAGES = { input: () => ({ transform: value => { transforms.push(value); return { output: async ({ format }) => { assert.equal(format, 'image/jpeg'); return { response: () => new Response(jpeg(2048, 1843)) }; } }; } }) };
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') { submitted = JSON.parse(init.body); return Response.json({ status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result' }); }
    if (url.endsWith('/status')) return Response.json({ status: 'COMPLETED' }); if (url.endsWith('/result')) return Response.json({ model_glb: { url: 'https://media.example/model.glb' } }); return new Response(cubeGlb());
  });
  const success = await app.boardRoom.startNano({ nodeId: '3d', requester }); await app.settle();
  assert.equal(app.boardRoom.document.getMap('runs').get(success.run.id).status, 'completed'); assert.match(submitted.input_image_url, /^data:image\/jpeg;base64,/); assert.equal(transforms[0].width, 2048); assert.equal(transforms[0].height, 2048);
});

runtimeTest('concurrent 3D runs share one room lane; cancelling a queued run starts no extra paid call', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs'), app = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'key' }); await app.boardRoom.setName(app.board.id);
  const before = readCloudGraph(app.boardRoom.document), generators = ['3da', '3db'].map(id => ({ id, type: 'text', position: { x: 0, y: 500 }, data: { text: '', task: 'model3d' } }));
  applyLocalGraph(app.boardRoom.document, { ...before, nodes: [...before.nodes, ...generators], edges: [...before.edges, ...generators.map(n => ({ id: 'e' + n.id, source: 'i', target: n.id }))] }, before, 'seed');
  const entered = gate(), release = gate(); let submissions = 0;
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') { submissions++; entered.open(); await release.promise; return Response.json({ status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result', cancel_url: 'https://queue.fal.run/cancel' }); }
    if (url.endsWith('/status')) return Response.json({ status: 'COMPLETED' }); if (url.endsWith('/result')) return Response.json({ model_glb: { url: 'https://media.example/model.glb' } }); return new Response(cubeGlb());
  });
  const requester = { ...user, email: 'lead@studio.example' }, first = await app.boardRoom.startNano({ nodeId: '3da', requester }); await entered.promise;
  const second = await app.boardRoom.startNano({ nodeId: '3db', requester }); assert.equal(submissions, 1);
  await app.boardRoom.cancelNano({ runId: second.run.id, email: requester.email }); release.open(); await app.settle();
  assert.equal(submissions, 1); assert.equal(app.boardRoom.document.getMap('runs').get(first.run.id).status, 'completed'); assert.equal(app.boardRoom.document.getMap('runs').get(second.run.id).status, 'cancelled');
  assert.deepEqual(app.directory.nanoUsage(requester.email), { usedToday: 1, spentTodayUsd: .375, teamSpentUsd: .375 });
});

runtimeTest('sixteen 3D jobs submit before any completes, bound status waits and downloads, and place one model per call', { timeout: 3000 }, async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs'), app = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'key', NANO_BANANA_DAILY_USD: '16', NANO_BANANA_MONTHLY_USD: '4.80' });
  const { boardRoom, board, directory } = app; await boardRoom.setName(board.id);
  const before = readCloudGraph(boardRoom.document), generator = { id: '3d', type: 'text', position: { x: 0, y: 500 }, data: { text: '', task: 'model3d', modeler: 'trellis', meshCount: 4 } };
  const others = ['Side', 'Back', 'Top'].map(name => ({ id: name, type: 'image', position: { x: 0, y: 300 }, data: { asset: reference, caption: name } }));
  applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, generator, ...others], edges: [...before.edges, ...['i', ...others.map(node => node.id)].map(source => ({ id: `3d-${source}`, source, target: '3d' }))] }, before, 'seed');
  const submitted = gate(), finish = gate(), seeds = [];
  let streams = 0, maxStreams = 0, downloads = 0, maxDownloads = 0;
  t.after(() => finish.open());
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') {
      assert.equal(url, 'https://queue.fal.run/fal-ai/trellis-2');
      seeds.push(JSON.parse(init.body).seed);
      if (seeds.length === 16) submitted.open();
      const job = 'https://queue.fal.run/jobs/' + seeds.length;
      return Response.json({ status_url: job + '/status', response_url: job + '/result' });
    }
    if (url.endsWith('/stream')) {
      maxStreams = Math.max(maxStreams, ++streams);
      await finish.promise; streams--;
      return new Response('data: {"status":"COMPLETED"}\n\n');
    }
    if (url.endsWith('/result')) return Response.json({ model_glb: { url: 'https://media.example/cube.glb' } });
    maxDownloads = Math.max(maxDownloads, ++downloads);
    return new Response(new ReadableStream({ async pull(controller) { await new Promise(resolve => setImmediate(resolve)); controller.enqueue(cubeGlb()); controller.close(); downloads--; } }));
  });
  const requester = { ...user, email: 'lead@studio.example' }, started = await boardRoom.startNano({ nodeId: '3d', requester });
  assert.ok(started.run);
  await submitted.promise;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(streams, 4); assert.equal(new Set(seeds).size, 16); assert.ok(seeds.every(seed => Number.isInteger(seed) && seed >= 0 && seed <= 65535));
  assert.equal(boardRoom.memory.used, 0);
  const waiting = readCloudGraph(boardRoom.document), run = waiting.runs.find(run => run.id === started.run.id);
  assert.equal(run.outputCount, 16); assert.equal(runPlaceholders(waiting, [run], 'page-1').nodes.length, 16);
  finish.open(); await app.settle();
  const complete = readCloudGraph(boardRoom.document), models = complete.nodes.filter(node => node.data.runId === run.id);
  assert.equal(complete.runs.find(item => item.id === run.id).status, 'completed');
  assert.equal(models.length, 16); assert.equal(maxStreams, 4); assert.equal(maxDownloads, 1);
  assert.deepEqual(models.filter(model => model.data.source.nodeId === 'i').map(model => model.data.name).sort(), ['Front view 3D', 'Front view 3D 2', 'Front view 3D 3', 'Front view 3D 4']);
  assert.deepEqual(new Set(models.map(model => model.data.meshSettings.seed)), new Set(seeds));
  const usage = directory.nanoUsage(requester.email);
  assert.equal(usage.usedToday, 16); assert.ok(Math.abs(usage.teamSpentUsd - 4.80) < 1e-9);
});

runtimeTest('3D timeout cancels paid jobs including ones still waiting for a status slot', { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'key' });
  const { boardRoom, board, directory } = app; await boardRoom.setName(board.id);
  const before = readCloudGraph(boardRoom.document), other = { ...before.nodes.find(node => node.id === 'i'), id: 'other' };
  const generator = { id: '3d', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'model3d', modeler: 'tripo', meshCount: 4 } };
  applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, other, generator], edges: [...before.edges, ...['i', 'other'].map(source => ({ id: `3d-${source}`, source, target: '3d' }))] }, before, 'seed');
  const submitted = gate(), cancelled = new Set();
  let posts = 0, streams = 0;
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') {
      const job = 'https://queue.fal.run/jobs/' + ++posts;
      if (posts === 8) submitted.open();
      return Response.json({ status_url: job + '/status', response_url: job + '/result', cancel_url: job + '/cancel' });
    }
    if (init.method === 'PUT') { cancelled.add(url); return Response.json({}); }
    assert.match(url, /\/status\/stream$/); streams++;
    return hanging(init);
  });
  const requester = { ...user, email: 'lead@studio.example' }, started = await boardRoom.startNano({ nodeId: '3d', requester });
  assert.ok(started.run);
  await submitted.promise;
  await new Promise(resolve => setImmediate(resolve));
  const runs = boardRoom.document.getMap('runs');
  t.mock.timers.tick(14 * 60 * 1000 - 1);
  assert.equal(streams, 4); assert.equal(runs.get(started.run.id).status, 'running');
  t.mock.timers.tick(1); await app.settle();
  assert.equal(cancelled.size, 8); assert.equal(boardRoom.memory.used, 0);
  assert.match(runs.get(started.run.id).error, /14 minutes/); assert.equal(runs.get(started.run.id).status, 'failed');
  const usage = directory.nanoUsage(requester.email);
  assert.equal(usage.usedToday, 0); assert.ok(Math.abs(usage.teamSpentUsd - 2.4) < 1e-9);
});

runtimeTest('Tripo multiview blocks unsupported models before spending and puts each FBX beside the front view source', async t => {
  const app = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'key', NANO_BANANA_DAILY_USD: '2', NANO_BANANA_MONTHLY_USD: '.50' });
  const { boardRoom, board, directory, files } = app; await boardRoom.setName(board.id);
  const before = readCloudGraph(boardRoom.document), front = { id: 'front', type: 'image', position: { x: 0, y: 400 }, data: { asset: '77777777-7777-7777-7777-777777777777.png', caption: 'New front' } };
  const generator = { id: '3d', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'model3d', modeler: 'tripoSmart', meshInputs: 'views', meshViews: { i: 'back', front: 'front' }, meshCount: 2, meshQuad: true, meshTexture: 'none', meshFaces: 500 } };
  const seed = { ...before, nodes: [...before.nodes, generator, front], edges: [...before.edges, { id: '3di', source: 'i', target: '3d' }, { id: '3df', source: front.id, target: '3d' }] };
  const frontBytes = png(400, 350), fixture = await readFile(new URL('./fixtures/quad-cube.fbx', import.meta.url));
  files.set('assets/' + front.data.asset, { bytes: frontBytes, size: frontBytes.length });
  applyLocalGraph(boardRoom.document, seed, before, 'seed');
  const requester = { ...user, email: 'lead@studio.example' }, calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') { calls.push({ url, input: JSON.parse(init.body) }); return Response.json({ status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result' }); }
    if (url.endsWith('/status/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url.endsWith('/result')) return Response.json({ model_mesh: { url: 'https://media.example/wrong.glb' }, model_urls: { fbx: { url: 'https://media.example/cube' } } });
    assert.equal(url, 'https://media.example/cube');
    return new Response(fixture);
  });
  const blocked = await boardRoom.startNano({ nodeId: '3d', requester });
  assert.equal(blocked.status, 400); assert.match(blocked.error, /no Tripo API key/);
  assert.equal(calls.length, 0); assert.deepEqual(directory.nanoUsage(requester.email), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  applyLocalGraph(boardRoom.document, { ...seed, nodes: seed.nodes.map(node => node.id === '3d' ? { ...node, data: { ...node.data, modeler: 'tripo' } } : node) }, seed, 'tripo');
  const started = await boardRoom.startNano({ nodeId: '3d', requester }); assert.ok(started.run); await app.settle();
  assert.equal(calls.length, 2);
  for (const { url, input } of calls) {
    assert.equal(url, 'https://queue.fal.run/tripo3d/h3.1/multiview-to-3d');
    assert.equal(input.image_urls[0], 'data:image/png;base64,' + Buffer.from(frontBytes).toString('base64'));
    assert.equal(input.image_urls[1], ''); assert.match(input.image_urls[2], /^data:image\/png;base64,/);
    assert.equal(input.face_limit, 1000); assert.equal(input.quad, true); assert.equal(input.texture, false);
  }
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(run => run.id === started.run.id), models = graph.nodes.filter(node => node.data.runId === run.id);
  assert.equal(run.status, 'completed'); assert.equal(run.model, 'tripo3d/h3.1/multiview-to-3d'); assert.equal(run.outputCount, 2);
  assert.equal(run.settings.requested.meshFaces, 500); assert.equal(run.settings.applied.meshFaces, 1000); assert.equal(run.settings.unsupported.meshFaces, 'clamped');
  assert.deepEqual(run.settings.applied.meshViews, { i: 'back', front: 'front' });
  assert.deepEqual(models.map(node => node.data.name).sort(), ['New front 3D', 'New front 3D 2']);
  for (const model of models) {
    assert.match(model.data.asset, /\.fbx$/); assert.equal(model.data.poster, front.data.asset);
    assert.deepEqual(model.data.source, { nodeId: front.id, name: 'New front' });
    assert.equal(model.data.meshSettings.views, 2); assert.equal(model.data.meshSettings.faces, 1000);
    assert.equal(files.get('assets/' + model.data.asset).httpMetadata.contentType, 'application/octet-stream');
  }
  assert.deepEqual(directory.nanoUsage(requester.email), { usedToday: 2, spentTodayUsd: .50, teamSpentUsd: .50 });
});

runtimeTest('fal-only sites report the separate 3D access and shared allowance without requiring Gemini configuration', async t => {
  const app = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'key', GEMINI_API_KEY: '' }), cookie = await app.cookie('lead@studio.example');
  const status = await (await app.request('/api/nano', { cookie })).json();
  assert.equal(status.configured, false); assert.equal(status.model3d.configured, true); assert.equal(status.model3d.allowed, true); assert.equal(status.model3d.dailyUsd, 100); assert.equal(status.model3d.tripo, false);
});

runtimeTest('Smart Mesh uses direct Tripo with two uploads, overlapping tasks, actual credits and an isolated key pause', { timeout: 3000 }, async t => {
  const origin = 'http://127.0.0.1:8840', app = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', TRIPO_API_KEY: 'fake', TRIPO_ENDPOINT: origin, FAL_KEY: '' });
  const { boardRoom, board, directory, files, env } = app, email = 'lead@studio.example'; await boardRoom.setName(board.id);
  const cookie = await app.cookie(email), status = async () => (await (await app.request('/api/nano', { cookie })).json()).model3d;
  const setup = await status(); assert.equal(setup.tripo, true); assert.equal(setup.configured, true);
  const before = readCloudGraph(boardRoom.document), back = { id: 'back', type: 'image', position: { x: 0, y: 400 }, data: { asset: '77777777-7777-7777-7777-777777777777.webp', caption: 'Rear' } };
  const generator = { id: '3d', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'model3d', modeler: 'tripoSmart', meshInputs: 'views', meshViews: { i: 'front', back: 'back' }, meshCount: 2, meshQuad: true, meshTexture: 'none' } };
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8X'), Buffer.from([10, 0, 0, 0, 0, 0, 0, 0, 99, 0, 0, 99, 0, 0])]);
  const fixture = await readFile(new URL('./fixtures/quad-cube.fbx', import.meta.url));
  files.set('assets/' + back.data.asset, { bytes: new Uint8Array(webp), size: webp.length });
  applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, back, generator], edges: [...before.edges, { id: 'back3d', source: 'back', target: '3d' }, { id: 'front3d', source: 'i', target: '3d' }] }, before, 'seed');
  const start = () => boardRoom.startNano({ nodeId: '3d', requester: { ...user, email } });
  assert.match((await start()).error, /needs PNG or JPEG/);
  assert.deepEqual(directory.nanoUsage(email), { usedToday: 0, spentTodayUsd: 0, teamSpentUsd: 0 });
  let converted = 0;
  env.IMAGES = { input: () => ({ transform: () => ({ output: ({ format }) => {
    assert.equal(format, 'image/jpeg'); converted++;
    return { response: () => new Response(jpeg(100, 100)) };
  } }) }) };
  const uploads = [], inputs = [], polls = gate(), finish = gate();
  let queried = 0, outOfCredits = false, stopWaiting = false;
  const waiting = gate();
  t.after(() => finish.open());
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url.startsWith(origin + '/v3/')) assert.equal(init.headers.Authorization, 'Bearer fake');
    if (url === origin + '/v3/files') {
      const file = init.body.get('file'); uploads.push(file.type);
      return Response.json({ code: 0, data: { file_token: file.type } });
    }
    if (url === origin + '/v3/generation/multiview-to-model') {
      if (outOfCredits) return Response.json({ code: 2010 }, { status: 403 });
      inputs.push(JSON.parse(init.body));
      return Response.json({ code: 0, data: { task_id: String(inputs.length) } });
    }
    if (url.startsWith(origin + '/v3/tasks/')) {
      if (stopWaiting) { waiting.open(); return hanging(init); }
      if (++queried === 2) polls.open();
      await finish.promise;
      return Response.json({ code: 0, data: { status: 'success', credits_consumed: 82, output: { model_url: origin + '/cube', rendered_image_url: origin + '/render' } } });
    }
    assert.equal(init.headers, undefined);
    if (url === origin + '/cube') return new Response(fixture);
    assert.equal(url, origin + '/render'); return new Response(png(128, 128));
  });
  const started = await start(); assert.ok(started.run);
  await polls.promise;
  assert.equal(boardRoom.memory.used, 0); assert.equal(converted, 1);
  assert.deepEqual(uploads, ['image/png', 'image/jpeg']);
  assert.equal(inputs.length, 2); assert.equal(new Set(inputs.map(input => input.model_seed)).size, 2);
  for (const { model_seed, ...input } of inputs) assert.deepEqual(input, { model: 'P2-20260801', inputs: [{ front: 'image/png' }, { back: 'image/jpeg' }], texture: false, pbr: false, quad: true });
  finish.open(); await app.settle();
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(run => run.id === started.run.id);
  assert.equal(run.status, 'completed'); assert.equal(run.model, 'tripo/P2-20260801/multiview-to-model'); assert.equal(run.count, 2);
  for (const { data } of graph.nodes.filter(node => node.data.runId === run.id)) {
    assert.equal(data.source.nodeId, 'i'); assert.equal(data.usd, .82);
    assert.match(data.asset, /\.fbx$/); assert.notEqual(data.poster, reference);
    assert.equal(files.get('assets/' + data.poster).httpMetadata.contentType, 'image/png');
  }
  assert.deepEqual(directory.nanoUsage(email), { usedToday: 2, spentTodayUsd: 1.64, teamSpentUsd: 1.64 });
  assert.deepEqual(directory.spending(email).daily.map(({ provider, usd }) => [provider, usd]), [['tripo', 1.64]]);
  stopWaiting = true;
  const cancelled = await start(); await waiting.promise; await new Promise(resolve => setImmediate(resolve));
  await boardRoom.cancelNano({ runId: cancelled.run.id, email }); await app.settle();
  assert.equal(boardRoom.document.getMap('runs').get(cancelled.run.id).status, 'cancelled');
  assert.equal((await status()).teamSpentUsd, 3.64);
  outOfCredits = true;
  assert.ok((await start()).run); await app.settle(); await app.settle();
  const pause = directory.keyPaused('tripo');
  assert.equal(pause.reason, unavailable); assert.equal(directory.keyPaused('fal'), undefined);
  assert.equal((await start()).status, 503); assert.equal((await status()).tripoPaused.reason, pause.reason);
  assert.equal((await status()).spentTodayUsd, 3.64); assert.equal((await status()).teamSpentUsd, 3.64);
});

runtimeTest('Tripo lighting removal uploads each separate photo once and sends its token for each variant', async t => {
  const origin = 'http://127.0.0.1:8840', email = 'lead@studio.example';
  const app = cloudSetup(t, { SITE_OWNER_EMAIL: email, TRIPO_API_KEY: 'test', TRIPO_ENDPOINT: origin });
  const { boardRoom, board, files } = app, { cubeGlb } = await import('./fixtures/cube-glb.mjs');
  await boardRoom.setName(board.id);
  const before = readCloudGraph(boardRoom.document), bytes = png(320, 320);
  const second = { id: 'second', type: 'image', position: { x: 0, y: 200 }, data: { asset: '77777777-7777-7777-7777-777777777777.png' } };
  files.set('assets/' + second.data.asset, { bytes, size: bytes.length });
  const generator = { id: 'mesh', type: 'text', position: { x: 400, y: 0 }, data: { task: 'model3d', text: '', modeler: 'tripo', meshDelight: true, meshCount: 2 } };
  const edges = ['i', second.id].map(source => ({ id: source + '-mesh', source, target: generator.id }));
  applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, second, generator], edges: [...before.edges, ...edges] }, before, 'seed');
  const uploads = [], inputs = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url === origin + '/v3/files') {
      const file = await init.body.get('file').arrayBuffer(), token = 'photo-' + new DataView(file).getUint32(16);
      uploads.push(token);
      return Response.json({ code: 0, data: { file_token: token } });
    }
    if (url === origin + '/v3/generation/image-to-model') {
      inputs.push(JSON.parse(init.body));
      return Response.json({ code: 0, data: { task_id: String(inputs.length) } });
    }
    if (url.startsWith(origin + '/v3/tasks/')) return Response.json({ code: 0, data: { status: 'success', credits_consumed: 30, output: { model_url: origin + '/cube' } } });
    assert.equal(url, origin + '/cube'); return new Response(cubeGlb());
  });
  const started = await boardRoom.startNano({ nodeId: generator.id, requester: { ...user, email } });
  assert.ok(started.run); await app.settle();
  const graph = readCloudGraph(boardRoom.document), outputs = graph.nodes.filter(node => node.data.runId === started.run.id);
  assert.equal(graph.runs.find(run => run.id === started.run.id).status, 'completed');
  assert.deepEqual(uploads.sort(), ['photo-320', 'photo-640']);
  assert.deepEqual(inputs.map(input => input.input).sort(), ['photo-320', 'photo-320', 'photo-640', 'photo-640']);
  assert.equal(outputs.length, 4);
  for (const { data } of outputs) {
    const request = inputs.find(input => input.model_seed === data.meshSettings.seed);
    assert.equal(request.input, data.source.nodeId === second.id ? 'photo-320' : 'photo-640');
    assert.equal(request.delight, true); assert.equal(data.meshSettings.delight, true);
    assert.equal(request.texture_version, 'v3.5-20260815');
  }
});

runtimeTest('a 3D thumbnail that fails to store falls back to the source poster', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs'), app = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'key' }); await app.boardRoom.setName(app.board.id);
  const before = readCloudGraph(app.boardRoom.document);
  applyLocalGraph(app.boardRoom.document, { ...before, nodes: [...before.nodes, { id: '3d', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'model3d' } }], edges: [...before.edges, { id: '3di', source: 'i', target: '3d' }] }, before, 'seed');
  const put = app.env.FILES.put.bind(app.env.FILES);
  t.mock.method(app.env.FILES, 'put', async (key, ...args) => { if (key.endsWith('.png')) throw new Error('thumbnail write failed'); return put(key, ...args); });
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') return Response.json({ status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result' });
    if (url.endsWith('/status')) return Response.json({ status: 'COMPLETED' });
    if (url.endsWith('/result')) return Response.json({ model_glb: { url: 'https://media.example/model.glb' }, thumbnail: { url: 'https://media.example/poster.png' } });
    return new Response(url.endsWith('.glb') ? cubeGlb() : png(256, 256));
  });
  const started = await app.boardRoom.startNano({ nodeId: '3d', requester: { ...user, email: 'lead@studio.example' } }); await app.settle();
  const graph = readCloudGraph(app.boardRoom.document); assert.equal(graph.runs.find(run => run.id === started.run.id).status, 'completed'); assert.equal(graph.nodes.find(node => node.data.runId === started.run.id).data.poster, reference);
});

test('a stale page’s refusal follows the browser’s language, preferring Ukrainian or English by weight, and matches the translation', async () => {
  const { default: uk } = await import('../src/locales/uk.mjs');
  assert.equal(uk[staleSettings.en], staleSettings.uk);
  const both = `${staleSettings.en} ${staleSettings.uk}`;
  for (const [header, expected] of [['uk', staleSettings.uk], ['uk-UA,uk;q=0.9,en;q=0.8', staleSettings.uk], ['ru-RU,ru;q=0.9,uk;q=0.8,en;q=0.7', staleSettings.uk],
    ['en-US,en;q=0.9,uk;q=0.8', both], ['en;q=0.5,uk;q=0.8', staleSettings.uk], ['uk;q=0,en', both], ['de-DE', both], ['', both], [null, both], ['*', both]]) assert.equal(staleSettingsError(header), expected, String(header));
});

runtimeTest('Nano Banana gets the chosen shape, size and thinking, reserves for them, and stale pages are asked to reload', async t => {
  const { request, cookie, board, boardRoom, settle, directory } = cloudSetup(t), lead = await cookie('lead@studio.example'), path = `/api/boards/${board.id}/nano`;
  const set = changes => { const before = readCloudGraph(boardRoom.document), next = structuredClone(before); Object.assign(next.nodes.find(node => node.id === 'p').data, changes); applyLocalGraph(boardRoom.document, next, before, 'edit'); };
  set({ background: 'transparent' });
  const calls = fakeGemini(t, async () => Response.json(interaction([png(100, 100)])));
  assert.equal((await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p' } })).status, 409);
  assert.equal((await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p', settings: 1 } })).status, 202); await settle();
  assert.deepEqual(calls[0].body.response_format, { type: 'image', background: 'transparent', mime_type: 'image/png' });
  assert.equal(calls[0].body.generation_config, undefined);
  assert.deepEqual(readCloudGraph(boardRoom.document).runs[0].settings, { requested: { background: 'transparent' }, applied: { background: 'transparent' } });
  set({ aspectRatio: '9:16', imageSize: '4K', nanoThinking: 'minimal', variants: 2 });
  const stale = await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p' } });
  // Such a page cannot translate the refusal, so it comes in the browser's language, or in both without a clear choice.
  assert.equal(stale.status, 409); assert.equal((await stale.json()).error, `${staleSettings.en} ${staleSettings.uk}`);
  const ukrainian = await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p' }, headers: { 'Accept-Language': 'uk-UA,uk;q=0.9,en-US;q=0.8' } });
  assert.equal(ukrainian.status, 409); assert.equal((await ukrainian.json()).error, staleSettings.uk);
  assert.equal(calls.length, 1);
  t.mock.restoreAll();
  const held = gate(), waiting = fakeGemini(t, async () => { await held.promise; return Response.json(interaction([png(100, 100)])); });
  const spentBefore = directory.nanoUsage('lead@studio.example').teamSpentUsd;
  assert.equal((await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p', settings: 1 } })).status, 202);
  await new Promise(resolve => setImmediate(resolve));
  // Both variants are held at the 4K, minimal-thinking estimate while they run.
  const estimate = nanoEstimate({ promptLength: nanoPrompt(readCloudGraph(boardRoom.document), 'p').prompt.length, references: 1, imageSize: '4K', thinking: 'minimal' });
  assert.equal(Math.round((directory.nanoUsage('lead@studio.example').teamSpentUsd - spentBefore) * 1e6), Math.round(2 * estimate * 1e6));
  held.open(); await settle();
  assert.equal(waiting.length, 2);
  for (const call of waiting) { assert.deepEqual(call.body.response_format, { type: 'image', aspect_ratio: '9:16', image_size: '4K', background: 'transparent', mime_type: 'image/png' }); assert.deepEqual(call.body.generation_config, { thinking_level: 'minimal' }); }
  const run = readCloudGraph(boardRoom.document).runs.find(item => item.variants === 2);
  assert.deepEqual(run.settings.applied, { aspectRatio: '9:16', imageSize: '4K', nanoThinking: 'minimal', background: 'transparent' });
  // Agents never come from an old page, so their runs use the settings too.
  assert.equal((await boardRoom.mcp({ tool: 'start_run', args: { nodeId: 'p' }, user: { name: 'Lead', email: 'lead@studio.example' } })).error, undefined);
});

// Dec 18 2026: noisy 2K images passed the 5 MB their call reserved, and the paid answers were thrown away.
runtimeTest('an image heavier than its call reserved lands while the room has memory and is refused as busy when it has none', async t => {
  const { request, cookie, board, boardRoom, settle } = cloudSetup(t), lead = await cookie('lead@studio.example'), path = `/api/boards/${board.id}/nano`, mb = 1024 * 1024;
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  Object.assign(next.nodes.find(node => node.id === 'p').data, { imageSize: '2K', variants: 2 });
  applyLocalGraph(boardRoom.document, next, before, 'edit');
  fakeGemini(t, async () => Response.json(interaction([largePng(7 * mb, 2048, 2048)])));
  const start = async () => { assert.equal((await request(path, { method: 'POST', cookie: lead, data: { nodeId: 'p', settings: 1 } })).status, 202); await settle(); return readCloudGraph(boardRoom.document).runs; };
  const landed = (await start()).find(run => run.variants === 2);
  assert.deepEqual([landed.status, landed.error, landed.outputIds.length], ['completed', undefined, 2]);
  assert.equal(boardRoom.memory.used, 0);
  boardRoom.memory.limit = 6 * mb;
  const refused = (await start()).find(run => run.id !== landed.id && run.variants === 2);
  assert.deepEqual([refused.status, refused.error, refused.failure.answer, refused.failure.limit], ['failed', roomBusy, 'memory', 20 * mb]);
  assert.equal(boardRoom.memory.used, 0);
});

runtimeTest('site runs record the images they were given: prompts with masks and custom node references, descriptions, upscales and 3D', async t => {
  const { boardRoom, board, files, settle } = cloudSetup(t, { SITE_OWNER_EMAIL: 'lead@studio.example', FAL_KEY: 'fal-test-key' });
  await boardRoom.setName(board.id);
  const marked = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png', style = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.png';
  for (const asset of [marked, style]) files.set(`assets/${asset}`, { bytes: png(640, 480), size: 33 });
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  next.nodes.find(node => node.id === 'c').data.template.assets = [style];
  next.nodes.find(node => node.id === 'i').data.mask = { asset: reference, marked, base: reference, source: reference };
  for (const task of ['describe', 'upscale', 'model3d']) {
    next.nodes.push({ id: task, type: 'text', position: { x: 0, y: 600 }, data: { text: '', task } });
    next.edges.push({ id: `i-${task}`, source: 'i', target: task });
  }
  applyLocalGraph(boardRoom.document, next, before, 'seed');
  // Every outside call fails; the list is written when the run starts.
  t.mock.method(globalThis, 'fetch', async () => new Response('offline', { status: 503 }));
  const requester = { ...user, email: 'lead@studio.example' }, front = { nodeId: 'i', asset: reference, label: 'Front view' }, recorded = {};
  for (const nodeId of ['p', 'describe', 'upscale', 'model3d']) {
    const started = await boardRoom.startNano({ nodeId, requester });
    assert.ok(started.run, `${nodeId}: ${started.error}`);
    recorded[nodeId] = boardRoom.document.getMap('runs').get(started.run.id).inputs;
  }
  // Upscales and 3D models take no prompt, so their images carry no number.
  assert.deepEqual(recorded, { p: [{ asset: style, template: 'Style' }, { ...front, number: 1, mask: true }], describe: [{ ...front, number: 1 }], upscale: [front], model3d: [front] });
  await settle();
  // The list survives the run's later writes.
  for (const run of boardRoom.document.getMap('runs').values()) assert.deepEqual(run.inputs, recorded[run.nodeId]);
});

test('one prompt offers every model, and a model its references exceed is disabled with the reason', async () => {
  const { withReferenceCaps } = await import('../src/generator.mjs');
  const models = [{ generator: 'codex', name: 'Codex', disabled: false, note: '' }, { generator: 'nano-banana', name: 'Nano Banana', disabled: false, note: '' }, { generator: 'gpt-image', name: 'GPT Image', disabled: false, note: '' }];
  const state = count => withReferenceCaps(models, count).map(model => [model.generator, model.disabled]);
  assert.deepEqual(state(10), [['codex', false], ['nano-banana', false], ['gpt-image', false]]);
  assert.deepEqual(state(12), [['codex', true], ['nano-banana', false], ['gpt-image', false]]);
  assert.deepEqual(state(15), [['codex', true], ['nano-banana', true], ['gpt-image', false]]);
  assert.deepEqual(state(17), [['codex', true], ['nano-banana', true], ['gpt-image', true]]);
  assert.equal(withReferenceCaps(models, 12)[0].note, 'Takes at most 10 reference images; this prompt has 12');
  // A model already disabled for another reason keeps it while it fits.
  assert.deepEqual(withReferenceCaps([{ ...models[1], disabled: true, note: 'Daily limit reached' }], 3)[0], { ...models[1], disabled: true, note: 'Daily limit reached' });
});

runtimeTest('Nano Banana uses an opaque binary mask and falls back for small, alpha or invalid source pairs', async t => {
  const { rgbPng, picture } = await import('../scripts/fake-image.mjs');
  const app = cloudSetup(t), { boardRoom, files, settle } = app;
  await boardRoom.setName(app.board.id);
  const mask = '11111111-1111-1111-1111-111111111111.png', marked = '22222222-2222-2222-2222-222222222222.png';
  const save = (asset, bytes) => files.set(`assets/${asset}`, { bytes: new Uint8Array(bytes), size: bytes.length });
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  next.nodes.find(n => n.id === 'i').data.mask = { asset: mask, marked, base: reference, source: reference };
  applyLocalGraph(boardRoom.document, next, before, 'mask');
  const rgba = Buffer.alloc((512 * 4 + 1) * 512, 255);
  for (let y = 0; y < 512; y++) rgba[y * (512 * 4 + 1)] = 0;
  rgba[4] = 0;
  const maskPng = rgbPng(512, 512, rgba, 6), original = picture('opaque base', 512, 512);
  save(reference, original); save(mask, maskPng); save(marked, original);
  const calls = fakeGemini(t, () => Response.json(interaction([png()])));
  const start = async () => {
    const result = await boardRoom.startNano({ nodeId: 'p', requester: { ...user, email: 'lead@studio.example' }, settings: true });
    assert.ok(result.run, result.error);
    await settle();
    assert.equal(boardRoom.document.getMap('runs').get(result.run.id).status, 'completed');
    return calls.at(-1).body.input;
  };
  const hard = await start();
  assert.deepEqual(hard.slice(0, 2).map(item => item.annotations[0]), [
    { type: 'image_metadata', reference_type: 'base_image' }, { type: 'image_metadata', reference_type: 'mask' },
  ]);
  assert.match(hard[2].text, /Edit only the masked area/);
  const binary = await pngPixels(Buffer.from(hard[1].data, 'base64'));
  assert.deepEqual([binary.width, binary.height, ...binary.data.slice(0, 8)], [512, 512, 255, 255, 255, 255, 0, 0, 0, 255]);
  for (const [asset, fallback] of [[reference, picture('small', 511, 512)], [reference, maskPng], [mask, png(511, 512)], [mask, png(512, 512)]]) {
    save(reference, original); save(mask, maskPng); save(asset, fallback);
    const input = await start();
    assert.match(input[0].text, /highlighted area/);
    assert.equal(input.some(item => item.annotations), false);
  }
});

runtimeTest('Nano Banana direct 8K holds the room alone and bills its 2K and 8K passes', async t => {
  const { board, boardRoom, directory, files, settle } = cloudSetup(t);
  await boardRoom.setName(board.id);
  const source = await realPng(640, 480);
  files.set(`assets/${reference}`, { bytes: source, size: source.length });
  addUpscale(boardRoom, { upscaler: 'nano-banana', scale: 8 });
  const calls = fakeGemini(t, (_, index) => {
    assert.ok(boardRoom.memory.used >= roomMemoryBudget);
    const imageTokens = index === 1 ? 1680 : 11340;
    return Response.json(interaction([index === 1 ? png(2048, 1536) : jpeg(8192, 6144)], {
      usage: { total_input_tokens: 1120, total_output_tokens: imageTokens, output_tokens_by_modality: [{ modality: 'image', tokens: imageTokens }] },
    }));
  });
  const result = await boardRoom.startNano({ nodeId: 'u', requester: { ...user, email: 'lead@studio.example' } });
  await settle();
  assert.deepEqual(calls.map(call => call.body.response_format), [{ type: 'image', image_size: '2K' }, { type: 'image', image_size: '8K', mime_type: 'image/jpeg' }]);
  assert.deepEqual(imageSize(Buffer.from(calls[1].body.input[0].data, 'base64')), { width: 2048, height: 1536 });
  const graph = readCloudGraph(boardRoom.document);
  assert.deepEqual(graph.nodes.find(node => node.data.runId === result.run.id).data.pixels, { width: 8192, height: 6144 });
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 1);
  assert.ok(Math.abs(directory.nanoUsage('lead@studio.example').teamSpentUsd - .39396) < 1e-8);
  assert.equal(boardRoom.memory.used, 0);
});

runtimeTest('Layers frames each source, reserves six PNGs and folds each source in z-order', async t => {
  const { board, boardRoom, directory, files, settle } = cloudSetup(t);
  await boardRoom.setName(board.id);
  const source = await realPng(80, 40);
  files.set(`assets/${reference}`, { bytes: source, size: source.length });
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  next.nodes.push({ id: 'layers', type: 'text', position: { x: 0, y: 1200 }, data: { task: 'layers', text: 'lettering' } },
    { id: 'i2', type: 'image', position: { x: -300, y: 1300 }, data: { asset: reference, caption: 'Back view' } });
  next.edges.push({ id: 'il', source: 'i', target: 'layers', order: 1 }, { id: 'i2l', source: 'i2', target: 'layers', order: 2 });
  applyLocalGraph(boardRoom.document, next, before, 'layers');
  const { fakeImages } = await import('../scripts/fake-gemini.mjs');
  const other = await boardRoom.memory.acquire(1), held = gate(), calls = fakeGemini(t, async init => {
    assert.ok(boardRoom.memory.used >= roomMemoryBudget);
    await held.promise;
    const body = JSON.parse(init.body), images = fakeImages({ ...body, response_format: { ...body.response_format, image_size: undefined } }, body.input, body.input[1].text);
    return Response.json(interaction([], { steps: [{ type: 'model_output', content: images }] }));
  });
  const result = await boardRoom.startNano({ nodeId: 'layers', requester: { ...user, email: 'lead@studio.example' } });
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 12);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 0);
  assert.equal(boardRoom.memory.queue.length, 1);
  other.release();
  held.open(); await settle();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body.response_format, { type: 'image', mime_type: 'image/png', image_size: '1K', aspect_ratio: '16:9' });
  assert.deepEqual(calls[0].body.generation_config, { thinking_level: 'high' });
  assert.match(calls[0].body.input[1].text, /Separate: lettering\./);
  assert.deepEqual(imageSize(Buffer.from(calls[0].body.input[0].data, 'base64')), { width: 80, height: 45 });
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(r => r.id === result.run.id), groups = graph.groups.filter(g => g.id.startsWith(run.id));
  assert.deepEqual([run.status, run.count, directory.nanoUsage('lead@studio.example').usedToday], ['completed', 6, 6]);
  assert.deepEqual(groups.map(group => group.name), ['Front view layers', 'Back view layers']);
  for (const group of groups) {
    assert.ok(group.collapsed && group.slideshow);
    const outputs = group.nodeIds.map(id => graph.nodes.find(node => node.id === id));
    assert.deepEqual(outputs.map(node => node.data.caption.match(/layer (.+)$/)[1]), ['1 (background)', '2', '3']);
    assert.ok(outputs.every(node => node.data.pixels.width === 2 * node.data.pixels.height));
    assert.ok(outputs.every(node => graph.edges.some(edge => edge.source === 'layers' && edge.target === node.id)));
    assert.equal(files.get(`assets/${outputs[0].data.asset}`).bytes[25], 2);
    assert.equal(files.get(`assets/${outputs[1].data.asset}`).bytes[25], 6);
  }
  validateGraph(graph);
});

runtimeTest('a Layers response over the aggregate byte cap fails only its own run', async t => {
  const { board, boardRoom, files, settle } = cloudSetup(t);
  await boardRoom.setName(board.id);
  const source = await realPng(48, 36);
  files.set(`assets/${reference}`, { bytes: source, size: source.length });
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  next.nodes.push({ id: 'layers', type: 'text', position: { x: 0, y: 1200 }, data: { task: 'layers', text: '' } });
  next.edges.push({ id: 'il', source: 'i', target: 'layers', order: 1 });
  applyLocalGraph(boardRoom.document, next, before, 'layers');
  const providerCall = boardRoom.providerCall.bind(boardRoom);
  t.mock.method(boardRoom, 'providerCall', (url, init, signal, gpt) => providerCall(url, init, signal, gpt, { maxBytes: 10000 }));
  fakeGemini(t, async (_, call) => call === 1
    ? chunkedReply(JSON.stringify(interaction([largePng(4200), largePng(4201), largePng(4202)])), 128)
    : Response.json(interaction([source, source, source])));
  const request = { nodeId: 'layers', requester: { ...user, email: 'lead@studio.example' } };
  const failed = await boardRoom.startNano(request);
  await settle();
  const runs = boardRoom.document.getMap('runs');
  assert.equal(runs.get(failed.run.id).status, 'failed');
  assert.equal(runs.get(failed.run.id).error, 'Nano Banana returned more than the board can hold. Try a smaller size.');
  assert.equal(boardRoom.memory.used, 0);
  const retried = await boardRoom.startNano(request);
  await settle();
  assert.equal(runs.get(retried.run.id).status, 'completed');
  assert.equal(runs.get(retried.run.id).count, 3);
});

runtimeTest('Layered SVG saves the preview as the image and stores a separate attachment', async t => {
  const { board, boardRoom, files, settle } = cloudSetup(t);
  await boardRoom.setName(board.id);
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  Object.assign(next.nodes.find(n => n.id === 'p').data, { nanoOutput: 'svg', nanoBackground: 'transparent', nanoImageSize: '8K' });
  applyLocalGraph(boardRoom.document, next, before, 'svg');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><g id="title"><text>${'A'.repeat(5000)}</text></g></svg>`);
  const answer = interaction([png(2048, 2048)]);
  answer.steps.at(-1).content.unshift({ type: 'image', mime_type: 'image/svg+xml', data: b64(svg) });
  const calls = fakeGemini(t, () => Response.json(answer));
  const result = await boardRoom.startNano({ nodeId: 'p', requester: { ...user, email: 'lead@studio.example' }, settings: true });
  await settle();
  const graphSettings = () => readCloudGraph(boardRoom.document).runs.find(r => r.id === result.run.id).settings;
  const body = calls[0].body;
  assert.deepEqual(body.response_format, { type: 'image' });
  assert.equal(graphSettings().applied.imageSize, undefined);
  assert.deepEqual(body.generation_config, { image_config: { task: 'svg_layering' } });
  const graph = readCloudGraph(boardRoom.document), run = graph.runs.find(r => r.id === result.run.id), output = graph.nodes.find(node => node.id === run.outputIds[0]);
  assert.equal(run.status, 'completed');
  assert.match(output.data.asset, /\.png$/);
  assert.match(output.data.svg.asset, /\.svg$/);
  assert.equal(output.data.svg.bytes, svg.length);
  assert.deepEqual(Buffer.from(files.get(`assets/${output.data.svg.asset}`).bytes), svg);
  validateGraph(graph);
});

test('the fake Gemini exercises transparent PNG, direct upscale validation and large 8K JPEGs without a port', async () => {
  const { fakeImages } = await import('../scripts/fake-gemini.mjs');
  const source = (width, height) => ({ type: 'image', mime_type: 'image/png', data: b64(png(width, height)) });
  const upscale = (size, aspect_ratio) => ({ generation_config: { image_config: { task: 'upscale' } }, response_format: { image_size: size, aspect_ratio } });
  assert.throws(() => fakeImages(upscale('8K'), [source(1024, 1024)], ''), /2K input/);
  assert.throws(() => fakeImages(upscale('4K', '1:1'), [source(512, 512)], ''), /no aspect ratio or text/);
  assert.throws(() => fakeImages(upscale('4K'), [source(512, 512), { type: 'text', text: 'upscale' }], 'upscale'), /no aspect ratio or text/);
  const [big] = fakeImages(upscale('8K'), [source(2048, 1536)], ''), bigBytes = Buffer.from(big.data, 'base64');
  assert.equal(big.mime_type, 'image/jpeg');
  assert.ok(bigBytes.length > 6 * 1024 * 1024);
  assert.deepEqual(imageSize(bigBytes), { width: 8192, height: 6144 });
  const [clear] = fakeImages({ response_format: { background: 'transparent', mime_type: 'image/png' } }, [], 'a cutout');
  assert.equal(clear.mime_type, 'image/png');
  const pixels = await pngPixels(Buffer.from(clear.data, 'base64'));
  assert.equal(pixels.data[3], 0);
  assert.ok(pixels.data.some((value, i) => i % 4 === 3 && value === 255));
  const mask = (mime, width, height, reference_type) => ({ ...source(width, height), mime_type: mime, annotations: [{ type: 'image_metadata', reference_type }] });
  const base = mask('image/png', 512, 512, 'base_image');
  assert.throws(() => fakeImages({}, [base, mask('image/jpeg', 512, 512, 'mask')], 'edit'), /PNG mask/);
  assert.throws(() => fakeImages({}, [base, mask('image/png', 511, 512, 'mask')], 'edit'), /matching/);
});

runtimeTest('a 2K panorama below the upscale patch minimum is padded for 8K, then cropped to its aspect', async t => {
  const images = fakeImages(({ transforms }) => {
    const { top, bottom } = transforms[0].trim;
    return jpeg(512, 264 - top - bottom);
  });
  const { board, boardRoom, files, settle } = cloudSetup(t, { IMAGES: images.binding });
  await boardRoom.setName(board.id);
  const source = await realPng(512, 256);
  files.set(`assets/${reference}`, { bytes: source, size: source.length });
  addUpscale(boardRoom, { upscaler: 'nano-banana', scale: 8 });
  const intermediate = await realPng(2048, 1024), final = jpeg(512, 264);
  const calls = fakeGemini(t, (_, index) => Response.json(interaction([index === 1 ? intermediate : final])));
  const started = await boardRoom.startNano({ nodeId: 'u', requester: { ...user, email: 'lead@studio.example' } });
  await settle();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body.response_format, { type: 'image', image_size: '8K', mime_type: 'image/jpeg' });
  assert.deepEqual(imageSize(Buffer.from(calls[1].body.input[0].data, 'base64')), { width: 2048, height: 1056 });
  const graph = readCloudGraph(boardRoom.document);
  assert.deepEqual(graph.nodes.find(node => node.data.runId === started.run.id).data.pixels, { width: 512, height: 256 });
});

runtimeTest('an alpha source rejects 8K before reserving credits or sending a provider request', async t => {
  const { boardRoom, board, directory } = cloudSetup(t);
  await boardRoom.setName(board.id);
  addUpscale(boardRoom, { upscaler: 'nano-banana', scale: 8 });
  const calls = fakeGemini(t, () => { throw new Error('Unexpected request'); });
  const result = await boardRoom.startNano({ nodeId: 'u', requester: { ...user, email: 'lead@studio.example' } });
  assert.equal(result.status, 400);
  assert.match(result.error, /8K requires an opaque image/);
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 0);
  assert.equal(calls.length, 0);
});

runtimeTest('segment gates board editors and fal access, scales the point, and bills the team without daily images', async t => {
  const { greyPng } = await import('../scripts/fake-sam3.mjs');
  const { env, request, cookie, board, directory, files } = cloudSetup(t);
  const lead = await cookie('lead@studio.example'), outsider = await cookie('guest@gmail.example'), viewer = await cookie('viewer@studio.example');
  const point = { asset: reference, x: 2003, y: 29 }, path = `/api/boards/${board.id}/segment`;
  const post = (who = lead, data = point, headers) => request(path, { method: 'POST', cookie: who, data, headers });
  const readOnly = directory.createBoard('View-only', { email: 'lead@studio.example', name: 'Lead' });
  directory.changeSharing(readOnly.id, 'lead@studio.example', { member: { email: 'viewer@studio.example', role: 'view' } });
  assert.equal((await request(`/api/boards/${readOnly.id}/segment`, { method: 'POST', cookie: viewer, data: point })).status, 403);
  assert.equal((await request(path, { method: 'POST', data: point })).status, 401);
  assert.equal((await request(path, { cookie: lead })).status, 405);
  assert.equal((await post(lead, point, { Origin: 'https://other.example' })).status, 403);
  assert.equal((await post()).status, 503);
  env.FAL_KEY = 'fal-test';
  assert.equal((await post(outsider)).status, 403);
  assert.equal((await post(lead, { ...point, asset: crypto.randomUUID() + '.png' })).status, 404);
  assert.equal((await post(lead, { ...point, x: 1.5 })).status, 400);
  const image = greyPng(4096, 96, (x, y) => x >= 1980 && x < 2030 && y > 10 && y < 50 ? 0 : 255);
  files.set(`assets/${reference}`, { bytes: image, size: image.length });
  const allow = directory.allowSelection.bind(directory);
  let now = 1000;
  t.mock.method(directory, 'allowSelection', email => allow(email, now));
  const queue = 'https://queue.fal.run/fal-ai/sam-3/requests/point', url = 'https://v3.fal.media/files/point.png';
  let sent, answer, miss = false;
  t.mock.method(globalThis, 'fetch', async (address, init = {}) => {
    if (address === 'https://queue.fal.run/fal-ai/sam-3/image') {
      sent = JSON.parse(init.body);
      const bytes = Buffer.from(sent.image_url.split(',')[1], 'base64');
      assert.deepEqual(imageSize(bytes), { width: 1024, height: 24 });
      answer = await findThings(bytes, 1, sent.point_prompts);
      return Response.json({ status_url: `${queue}/status`, response_url: queue });
    }
    if (address === `${queue}/status/stream`) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (address === queue) return Response.json({ masks: miss ? [] : [{ url }], boxes: answer.boxes, scores: answer.scores });
    assert.equal(address, url); assert.equal(init.redirect, 'manual');
    return new Response(answer.masks[0].png);
  });
  assert.equal((await post(lead, { ...point, x: 4096 })).status, 400);
  const response = await post(); assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(sent.point_prompts, [{ x: 500, y: 7, label: 1, object_id: 1 }]);
  assert.deepEqual({ ...sent, image_url: sent.image_url.slice(0, 22) }, { image_url: 'data:image/png;base64,', prompt: '',
    point_prompts: [{ x: 500, y: 7, label: 1, object_id: 1 }], apply_mask: false, return_multiple_masks: false, max_masks: 1, include_boxes: true, include_scores: true, output_format: 'png' });
  assert.deepEqual(Object.keys(result).sort(), ['box', 'height', 'mask', 'score', 'width']);
  assert.deepEqual([result.width, result.height, result.score], [1024, 24, 1]);
  assert.ok(result.box.x <= 500 / 1024 && result.box.y <= 7 / 24);
  const pixels = await pngPixels(Buffer.from(result.mask, 'base64'));
  assert.deepEqual([...pixels.data.slice(0, 4)], [0, 0, 0, 255]);
  assert.equal(pixels.data[(7 * result.width + 500) * 4], 255);
  miss = true;
  const empty = await post(); assert.equal(empty.status, 422); assert.match((await empty.json()).error, /Nothing found/);
  assert.equal((await post()).status, 429);
  now += 1000;
  env.NANO_BANANA_MONTHLY_USD = '0.01';
  const capped = await post(); assert.equal(capped.status, 429); assert.match((await capped.json()).error, /Team budget/);
  assert.deepEqual(directory.ctx.storage.sql.exec('SELECT kind, provider, images, usd, open FROM nano_usage').toArray(),
    Array(2).fill({ kind: 'select', provider: 'fal', images: 0, usd: .005, open: 0 }));
  // An account only the owner can top up: the person reads that it does not work now, the owner hears why.
  env.NANO_BANANA_MONTHLY_USD = '10'; now += 1000;
  const told = []; t.mock.method(directory, 'reportProblem', async problem => { told.push([problem.kind, problem.error]); }); t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => Response.json({ detail: 'Exhausted balance' }, { status: 402 }));
  const broke = await post(); assert.deepEqual([broke.status, (await broke.json()).error], [503, unavailable]);
  assert.deepEqual(told, [['billing', 'The site’s fal.ai account is out of credit.']]); assert.equal(directory.keyPaused('fal').reason, unavailable);
});

runtimeTest('Nano sends the object-edit base and binary mask, falls back to the marked composite, and refuses stale sources', async t => {
  const { greyPng } = await import('../scripts/fake-sam3.mjs'), { picture, rgbPng } = await import('../scripts/fake-image.mjs');
  const { board, boardRoom, files, settle } = cloudSetup(t);
  await boardRoom.setName(board.id);
  const [mask, marked, base] = [1, 2, 3].map(() => crypto.randomUUID() + '.png');
  const before = readCloudGraph(boardRoom.document), next = structuredClone(before);
  const image = next.nodes.find(n => n.id === 'i'), prompt = next.nodes.find(n => n.id === 'p');
  image.data.mask = { asset: mask, marked, base, source: base };
  prompt.data.objectEdit = { action: 'move', source: reference, mask, marked, base };
  prompt.data.nanoImageSize = '1K';
  const replace = () => applyLocalGraph(boardRoom.document, next, readCloudGraph(boardRoom.document), 'object-edit');
  replace();
  const original = picture('original', 512, 512), composite = picture('composite', 512, 512), highlighted = picture('highlight', 512, 512);
  const binary = greyPng(512, 512, (x, y) => x === 0 && y === 0 ? 255 : 0);
  const save = (asset, bytes) => files.set(`assets/${asset}`, { bytes: new Uint8Array(bytes), size: bytes.length });
  save(reference, original); save(base, composite); save(mask, binary); save(marked, highlighted);
  const calls = fakeGemini(t, () => Response.json(interaction([png()])));
  const start = generator => boardRoom.startNano({ nodeId: 'p', generator, requester: { ...user, email: 'lead@studio.example' }, settings: true });
  const started = await start(); assert.ok(started.run, started.error); await settle();
  let input = calls.at(-1).body.input;
  assert.equal(input[0].data, b64(composite));
  assert.deepEqual(input.slice(0, 2).map(item => item.annotations[0].reference_type), ['base_image', 'mask']);
  assert.deepEqual([...(await pngPixels(Buffer.from(input[1].data, 'base64'))).data.slice(0, 8)], [255, 255, 255, 255, 0, 0, 0, 255]);
  const rgba = Buffer.alloc((512 * 4 + 1) * 512, 0), alpha = rgbPng(512, 512, rgba, 6);
  for (const [asset, fallback] of [[base, picture('small', 511, 512)], [base, alpha], [mask, greyPng(511, 512, () => 255)]]) {
    save(base, composite); save(mask, binary); save(asset, fallback);
    assert.ok((await start()).run); await settle();
    input = calls.at(-1).body.input;
    assert.deepEqual(input.filter(item => item.type === 'image').map(item => item.data), [b64(files.get(`assets/${base}`).bytes), b64(highlighted)]);
    assert.match(input[0].text, /highlighted area/); assert.ok(input.every(item => !item.annotations));
  }
  assert.match((await start('gpt-image')).error, /Object edits run on Nano Banana/);
  image.data.asset = base; replace();
  assert.equal((await start()).error, 'The object selection no longer matches the image. Select it again.');
  assert.equal(calls.length, 4);
});

runtimeTest('MCP Vectorize runs Baidu one input at a time, settles tokens and keeps PNG and SVG with their links', async t => {
  const email = 'lead@studio.example', requester = { ...user, email }, transforms = [];
  const IMAGES = { input: () => ({ transform(shape) {
    transforms.push(shape);
    return { async output() { return { response: () => new Response(png(343, 257)) }; } };
  } }) };
  const { env, boardRoom, board, cookie, request, directory, files, settle } = cloudSetup(t, { GEMINI_API_KEY: '', NANO_BANANA_DAILY_USD: '100', IMAGES });
  await boardRoom.setName(board.id);
  const existing = readCloudGraph(boardRoom.document), small = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png';
  files.set('assets/' + small, { bytes: png(256, 192), size: 33 });
  applyLocalGraph(boardRoom.document, { ...existing, nodes: [...existing.nodes,
    { id: 'small', type: 'image', data: { asset: small, caption: 'Small sketch' }, position: { x: -300, y: 430 } }] }, existing, 'seed');
  const mcp = (tool, args) => boardRoom.mcp({ tool, args, user: requester });
  const { value: added } = await mcp('add_vectorize_node', { imageIds: ['i', 'small'], vectorizer: 'baidu' });
  assert.equal((await mcp('start_run', { nodeId: added.nodeId })).error, 'Vectorize isn’t set up on this site. Ask the site owner to add a fal.ai key.');
  env.FAL_KEY = 'fal-test-key';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><circle cx="32" cy="24" r="20" fill="orange"/></svg>';
  const svgBytes = new TextEncoder().encode(svg);
  const { rasterSvg } = await import('../cloud/svg-raster.mjs');
  await rasterSvg(svgBytes, { width: 64, height: 48 }, { module: await WebAssembly.compile(await readFile(new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm')))) });
  const timers = [], schedule = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (callback, ms, ...args) => { timers.push(ms); return schedule(callback, ms, ...args); });
  const queue = 'https://queue.fal.run', svgUrl = 'https://v3.fal.media/vector.svg', submits = [], held = gate(), queued = gate();
  t.after(() => held.open());
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === queue + '/baidu/unlimited-svg') {
      const job = queue + '/requests/' + submits.length;
      submits.push(await new Response(init.body).json());
      assert.equal(init.headers.Authorization, 'Key fal-test-key');
      return Response.json({ status_url: job + '/status', response_url: job });
    }
    if (url.endsWith('/status/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url.startsWith(queue + '/requests/')) {
      queued.open();
      await held.promise;
      return Response.json({ image: { url: svgUrl }, output_tokens: url.endsWith('/0') ? 1200 : 800 });
    }
    if (url === svgUrl) return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } });
    throw new Error('Unexpected request ' + url);
  });
  const started = (await mcp('start_run', { nodeId: added.nodeId })).value;
  assert.equal(started.generator, 'fal');
  assert.deepEqual(directory.nanoUsage(email), { usedToday: 2, spentTodayUsd: 6.144, teamSpentUsd: 6.144 });
  const real = readCloudGraph(boardRoom.document);
  assert.equal(expectedOutputs(real, real.runs.find(run => run.id === started.runId)).length, 2);
  await queued.promise;
  assert.equal(submits.length, 1);
  assert.equal(timers.filter(ms => ms === 14 * 60_000).length, 1);
  assert.equal(boardRoom.memory.used, 0);
  const otherRun = await boardRoom.memory.acquire(roomMemoryBudget, AbortSignal.timeout(100));
  otherRun.release();
  held.open();
  await settle();
  assert.deepEqual(submits, [png(640, 480), png(343, 257)].map(bytes => ({ image_url: 'data:image/png;base64,' + b64(bytes), max_tokens: 30720 })));
  assert.deepEqual(transforms, [{ width: 343, height: 343, fit: 'contain' }]);
  assert.deepEqual(directory.nanoUsage(email), { usedToday: 2, spentTodayUsd: .20, teamSpentUsd: .20 });
  assert.deepEqual(directory.ctx.storage.sql.exec('SELECT kind, provider, images FROM nano_usage ORDER BY rowid').toArray(),
    [{ kind: 'vectorize', provider: 'fal', images: 1 }, { kind: 'vectorize', provider: 'fal', images: 1 }]);

  const reload = new Y.Doc();
  t.after(() => reload.destroy());
  Y.applyUpdate(reload, Y.encodeStateAsUpdate(boardRoom.document));
  const saved = readCloudGraph(reload), run = saved.runs.find(item => item.id === started.runId);
  assert.deepEqual([run.status, run.task, run.model, run.count, run.usd], ['completed', 'vectorize', 'baidu/unlimited-svg', 2, .20]);
  const { recordedKind } = await import('../src/generation-analytics.mjs');
  assert.deepEqual(recordedKind(run), { generator: 'fal', model: run.model, task: 'vectorize', variants: 2 });
  const outputs = run.outputIds.map(id => saved.nodes.find(node => node.id === id));
  assert.deepEqual(outputs.map(node => [node.data.caption, node.data.pixels]), [
    ['Front view vector', { width: 640, height: 480 }], ['Small sketch vector', { width: 256, height: 192 }],
  ]);
  const view = canvasView(saved.nodes.map(node => ({ ...node, selected: true })), saved.edges, []);
  for (const output of outputs) {
    assert.ok(saved.edges.some(edge => edge.source === added.nodeId && edge.target === output.id));
    assert.ok(view.edges.some(edge => edge.source === added.nodeId && edge.target === output.id));
    assert.ok(view.nodes.find(node => node.id === output.id).handles.some(handle => handle.type === 'target'));
    assert.equal(files.get('assets/' + output.data.asset).httpMetadata.contentType, 'image/png');
    assert.equal(files.get('assets/' + output.data.svg.asset).httpMetadata.contentType, 'image/svg+xml');
    assert.equal(output.data.svg.bytes, svgBytes.length);
  }
  const download = await request('/assets/' + outputs[0].data.svg.asset, { cookie: await cookie(email) });
  assert.match(download.headers.get('Content-Disposition'), /^attachment/);
  assert.match(download.headers.get('Content-Security-Policy'), /sandbox/);
  assert.equal(await download.text(), svg);
  const { mcpApi } = await import('../cloud/mcp.mjs');
  const links = await mcpApi.fetch(new Request('http://localhost:8787/mcp', { method: 'POST', body: JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_file_links', arguments: { boardId: board.id, assets: [outputs[0].data.svg.asset] } },
  }) }), env, { props: requester });
  const [{ url }] = JSON.parse((await links.json()).result.content[0].text).files;
  const link = new URL(url), signed = await request(link.pathname + link.search);
  assert.match(signed.headers.get('Content-Disposition'), /^attachment/);
  assert.equal(await signed.text(), svg);

  const imported = { ...saved, nodes: saved.nodes.map(node => {
    if (!run.outputIds.includes(node.id)) return node;
    const { runId, ...data } = node.data;
    return { ...node, data };
  }) };
  applyLocalGraph(reload, imported, saved, 'import');
  const withoutHistory = readCloudGraph(reload);
  assert.equal(withoutHistory.edges.filter(edge => edge.source === added.nodeId).length, 2);
});

runtimeTest('Vectorize retries preview sizes and keeps the paid SVG attached if all sizes fail', async t => {
  const size = { width: 3072, height: 2304 }, queue = 'https://queue.fal.run', svgUrl = 'https://v3.fal.media/vector.svg';
  const module = await WebAssembly.compile(await readFile(new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm'))));
  const { rasterSvg } = await import('../cloud/svg-raster.mjs');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><circle cx="32" cy="24" r="20" fill="orange"/></svg>';
  const svgBytes = new TextEncoder().encode(svg);
  await rasterSvg(svgBytes, { width: 64, height: 48 }, { module });
  const forSide = side => vectorizeRenderBytes(svgBytes.length, size, side);

  for (const [label, { budget, throws, attempts, pixels }] of Object.entries({
    'render throws at 2048 and 1024': { budget: roomMemoryBudget, throws: 2, attempts: [2048, 1024, 512], pixels: { width: 512, height: 384 } },
    '2048 estimate exceeds the budget': { budget: forSide(1024), throws: 0, attempts: [1024], pixels: { width: 1024, height: 768 } },
    'all raster attempts throw': { budget: roomMemoryBudget, throws: 3, attempts: [2048, 1024, 512], pixels: size },
    'even 512 estimate exceeds the budget': { budget: forSide(512) - 1, throws: 0, attempts: [], pixels: size },
  })) await t.test(label, async sub => {
    const { board, boardRoom, files, directory, settle } = cloudSetup(sub, { FAL_KEY: 'fal-test-key' });
    await boardRoom.setName(board.id);
    boardRoom.memory.limit = budget;
    boardRoom.onSave = BoardRoom.prototype.onSave.bind(boardRoom);
    files.set('assets/' + reference, { bytes: png(size.width, size.height), size: 33 });
    const requester = { ...user, email: 'lead@studio.example' };
    const { value: added } = await boardRoom.mcp({ tool: 'add_vectorize_node', args: { imageIds: ['i'] }, user: requester });
    const acquire = boardRoom.memory.acquire.bind(boardRoom.memory), weights = [];
    sub.mock.method(boardRoom.memory, 'acquire', (weight, signal) => { weights.push(weight); return acquire(weight, signal); });

    const instantiate = WebAssembly.instantiate, rendered = [];
    sub.mock.method(WebAssembly, 'instantiate', (...args) => {
      rendered.push(boardRoom.memory.used);
      const persisted = new Y.Doc();
      try {
        Y.applyUpdate(persisted, boardRoom.storedUpdate());
        const output = readCloudGraph(persisted).nodes.find(node => node.data.svg);
        assert.equal(output.data.asset, reference, 'the SVG is already attached and durable before rasterizing');
        assert.deepEqual(files.get('assets/' + output.data.svg.asset).bytes, svgBytes);
      } finally { persisted.destroy(); }
      if (rendered.length <= throws) throw new Error('injected raster failure');
      return instantiate(...args);
    });
    sub.mock.method(console, 'error', (message) => assert.equal(message, 'Could not rasterize a vector preview:'));
    const job = queue + '/requests/vector';
    sub.mock.method(globalThis, 'fetch', async (url) => {
      if (url === queue + '/recraft/vectorize/pro') return Response.json({ status_url: job + '/status', response_url: job });
      if (url === job + '/status/stream') return new Response('data: {"status":"COMPLETED"}\n\n');
      if (url === job) return Response.json({ image: { url: svgUrl } });
      if (url === svgUrl) return new Response(svg, { headers: { 'Content-Length': svgBytes.length } });
      throw new Error('Unexpected request ' + url);
    });
    const { run } = await boardRoom.startNano({ nodeId: added.nodeId, requester });
    await settle();
    const saved = readCloudGraph(boardRoom.document), current = saved.runs.find(item => item.id === run.id);
    const output = saved.nodes.find(node => node.id === current.outputIds[0]);
    assert.deepEqual(weights, [vectorizeTransferBytes(), vectorizeTransferBytes(svgBytes.length), ...attempts.map(forSide)]);
    assert.deepEqual(rendered, attempts.map(forSide));
    assert.equal(boardRoom.memory.used, 0);
    assert.deepEqual(output.data.pixels, pixels);
    assert.equal(output.data.asset === reference, pixels === size);
    assert.deepEqual(files.get('assets/' + output.data.svg.asset).bytes, svgBytes);
    assert.equal(current.error, pixels === size ? 'The SVG could not be drawn. Download it from the result.' : undefined);
    assert.deepEqual([current.status, current.count, current.usd], ['completed', 1, .04]);
    assert.deepEqual(directory.nanoUsage(requester.email), { usedToday: 1, spentTodayUsd: .04, teamSpentUsd: .04 });
  });
});

runtimeTest('Ideogram fetches signed originals and prepared copies without a room upload buffer', async t => {
  const original = largePng(1_780_000, 1254, 1254), converted = png(480, 320), transforms = [];
  const IMAGES = { input: () => ({ transform(shape) {
    transforms.push(shape);
    return { async output() { return { response: () => new Response(converted) }; } };
  } }) };
  const { env, board, boardRoom, files, settle } = cloudSetup(t, { FAL_KEY: 'fal-test-key', IMAGES });
  await boardRoom.setName(board.id);
  const clip = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.gif', gif = Uint8Array.of(71, 73, 70, 56, 57, 97, 224, 1, 64, 1);
  files.set('assets/' + reference, { bytes: original, size: original.length });
  files.set('assets/' + clip, { bytes: gif, size: gif.length });
  const graph = readCloudGraph(boardRoom.document);
  applyLocalGraph(boardRoom.document, { ...graph, nodes: [...graph.nodes,
    { id: 'gif', type: 'image', data: { asset: clip }, position: { x: 0, y: 460 } }] }, graph, 'seed');
  const requester = { ...user, email: 'lead@studio.example' }, siteOrigin = 'https://board.example';
  const mcp = (tool, args) => boardRoom.mcp({ tool, args, user: requester, siteOrigin });
  const { value: added } = await mcp('add_vectorize_node', { imageIds: ['i', 'gif'], vectorizer: 'ideogram', vectorizeDetail: 'simple' });
  assert.match((await boardRoom.startNano({ nodeId: added.nodeId, requester, siteOrigin: 'http://localhost:8787' })).error, /HTTPS/);

  const queue = 'https://queue.fal.run', svgUrl = 'https://v3.fal.media/vector.svg';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><circle cx="32" cy="24" r="20" fill="orange"/></svg>';
  const svgBytes = new TextEncoder().encode(svg), { rasterSvg } = await import('../cloud/svg-raster.mjs');
  await rasterSvg(svgBytes, { width: 64, height: 48 }, { module: await WebAssembly.compile(await readFile(new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm')))) });
  const { signVectorizeInput, verifyVectorizeInput, signVideoInput } = await import('../cloud/auth.mjs');
  const signedFetch = (url, method = 'GET') => worker.fetch(new Request(url, { method }), env, { waitUntil() {} });
  const get = env.FILES.get.bind(env.FILES), roomReads = [], sources = [];
  t.mock.method(env.FILES, 'get', (key, options) => { if (!options?.range) roomReads.push(key); return get(key, options); });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === queue + '/ideogram/vector/image-to-vector') {
      assert.equal(typeof init.body, 'string');
      assert.equal(boardRoom.memory.used, 0);
      const input = JSON.parse(init.body), link = new URL(input.image_url), index = sources.length;
      const key = index ? 'derived/' + clip + '/vector-480x320.png' : 'assets/' + reference;
      assert.equal(link.origin, siteOrigin);
      assert.equal(link.pathname, '/api/vectorize-inputs/' + key);
      assert.equal(input.mode, 'simple');
      assert.ok(!roomReads.includes(key), 'the room did not open the signed file body');
      const now = Date.now(), token = link.searchParams.get('token');
      assert.equal(await verifyVectorizeInput(token, key, env.SESSION_SECRET, now + 14 * 60_000), true);
      assert.equal(await verifyVectorizeInput(token, key, env.SESSION_SECRET, now + 20 * 60_000), false);
      const download = await signedFetch(link);
      assert.equal(download.status, 200);
      assert.equal(download.headers.get('Content-Type'), 'image/png');
      assert.equal(download.headers.get('Cache-Control'), 'no-store');
      assert.deepEqual(new Uint8Array(await download.arrayBuffer()), index ? converted : original);
      assert.equal((await signedFetch(link, 'HEAD')).headers.get('Content-Length'), String(index ? converted.length : original.length));
      sources.push({ key, url: link.href });
      const job = queue + '/requests/' + index;
      return Response.json({ status_url: job + '/status', response_url: job });
    }
    if (url.endsWith('/status/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url.startsWith(queue + '/requests/')) return Response.json({ images: [{ url: svgUrl }] });
    if (url === svgUrl) return new Response(svg);
    throw new Error('Unexpected request ' + url);
  });
  const { value: started } = await mcp('start_run', { nodeId: added.nodeId });
  await settle();
  const run = readCloudGraph(boardRoom.document).runs.find(job => job.id === started.runId);
  assert.deepEqual([run.status, run.count, run.error], ['completed', 2, undefined]);
  assert.deepEqual(transforms, [{ width: 480, height: 480, fit: 'scale-down', anim: false }]);

  const originalLink = new URL(sources[0].url), derivedLink = new URL(sources[1].url);
  const token = derivedLink.searchParams.get('token');
  originalLink.searchParams.set('token', token);
  assert.equal((await signedFetch(originalLink)).status, 403);
  derivedLink.searchParams.delete('token');
  assert.equal((await signedFetch(derivedLink)).status, 403);
  derivedLink.searchParams.set('token', await signVectorizeInput(sources[1].key, env.SESSION_SECRET, Date.now() - 21 * 60_000));
  assert.equal((await signedFetch(derivedLink)).status, 403);
  originalLink.searchParams.set('token', await signVideoInput(reference, env.SESSION_SECRET));
  assert.equal((await signedFetch(originalLink)).status, 403);
});
