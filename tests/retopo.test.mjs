import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { collectInputs, modelNames, runInputList, runInputRecord, runInputs, textNodeSize, validateGraph, validateRunInputs } from '../graph.mjs';
import { resolveRetopo, retopoEndpoints, retopoInput, retopoOutputSettings, retopoReasons } from '../src/retopo-generation.mjs';
import { expectedOutputs } from '../src/output-placement.mjs';
import { modelInfo } from '../src/model-info.mjs';
import { fakeFalHandler } from '../scripts/fake-fal.mjs';
import { tripoClient } from '../cloud/tripo.mjs';
import { falQueue } from '../cloud/fal-queue.mjs';

const id = '11111111-1111-1111-1111-111111111111';
const model = { id: 'source', type: 'model', position: { x: 0, y: 0 }, data: { asset: id + '.fbx', name: 'Dense' } };
const prompt = data => ({ id: 'retopo', type: 'text', position: { x: 400, y: 0 }, data: { task: 'retopo', text: '', ...data } });
const sources = [{ nodeId: model.id, asset: model.data.asset, label: model.data.name }];
const resolve = (data, inputs = sources, options) => resolveRetopo(prompt(data), inputs, options);
const url = 'https://board.example/api/model-inputs/' + model.data.asset + '?token=private';

test('retopology resolves per-model prices, clamps and provider-specific bodies', () => {
  const defaults = resolve({}, [...sources, { ...sources[0], nodeId: 'second' }]);
  assert.equal(defaults.callUsd, .40);
  assert.equal(defaults.usd, .80);
  assert.deepEqual(defaults.calls.map(([source]) => source.nodeId), ['source', 'second']);
  assert.deepEqual(retopoInput(defaults, url), { input: url, model: 'v3.0', quad: true, smart_uv: true, bake: true });
  const triangles = resolve({ retopoTopology: 'triangle', retopoFaces: 100000 });
  assert.equal(triangles.usd, .35);
  assert.equal(retopoInput(triangles, url).face_limit, 20000);
  const basic = resolve({ retopoVersion: 'v1.0', retopoTopology: 'ngon', retopoFaces: 1, retopoUv: true, retopoBake: true });
  assert.equal(basic.usd, .10);
  assert.deepEqual(basic.unsupported, { retopoTopology: 'clamped', retopoFaces: 'clamped', retopoUv: 'unsupported', retopoBake: 'unsupported' });
  assert.deepEqual(retopoInput(basic, url), { input: url, model: 'v1.0', quad: false, face_limit: 500 });
  const smart = resolve({ retopoVersion: 'v2.0', retopoFaces: 12000, retopoBake: false });
  assert.equal(smart.usd, .30);
  assert.deepEqual(retopoInput(smart, url), { input: url, model: 'v2.0', quad: true, face_limit: 10000, bake: false });
  const rodin = resolve({ retopoProvider: 'rodin', retopoTopology: 'ngon', retopoUv: false, retopoResolution: 'High' }, sources, { tripoApi: false });
  assert.equal(rodin.usd, .20);
  assert.deepEqual(rodin.unsupported, { retopoUv: 'unsupported' });
  assert.deepEqual(retopoInput(rodin, url), { model_url: url, face_count: 4000, mesh_mode: 'NGon', resolution: 'High', transfer_texture: true, geometry_file_format: 'fbx' });
  assert.deepEqual(retopoInput(resolve({ retopoProvider: 'rodin', retopoTopology: 'triangle', retopoFaces: 1, retopoBake: false }), url),
    { model_url: url, face_count: 200, mesh_mode: 'Raw', resolution: 'Basic', transfer_texture: false, geometry_file_format: 'glb' });
});

test('retopology reports missing connections, overfull input and an unavailable Tripo key', () => {
  const missing = resolve({}, [], { tripoApi: false });
  assert.deepEqual(missing.issues.map(issue => issue.reason), [retopoReasons.none, retopoReasons.tripoKey]);
  assert.throws(() => retopoInput(missing, url), /Connect a 3D model/);
  const many = Array.from({ length: 5 }, (_, i) => ({ nodeId: 'source-' + i }));
  assert.deepEqual(resolve({}, many).issues, [{ reason: retopoReasons.many, nodeIds: many.map(item => item.nodeId) }]);
});

test('graph and run history preserve typed model inputs and validate retopology outputs', () => {
  const target = prompt(), edge = { id: 'in', source: model.id, target: target.id };
  const graph = { nodes: [target, model], edges: [edge] };
  assert.equal(validateGraph(graph), graph);
  assert.deepEqual(runInputs(graph, target.id).models, [{ ...sources[0], kind: 'model' }]);
  assert.equal(collectInputs(graph, target.id).task, 'retopo');
  const inputs = runInputRecord(graph, target.id);
  validateRunInputs(inputs);
  assert.deepEqual(runInputList({ inputs }), [{ ...sources[0], kind: 'model' }]);
  assert.throws(() => validateRunInputs([{ ...inputs[0], asset: id + '.png' }]), /Invalid generation inputs/);
  assert.throws(() => validateGraph({ ...graph, nodes: [target, { ...model, type: 'image', data: { asset: id + '.png' } }] }), /Retopology inputs must be 3D models/);
  for (const data of [{ retopoProvider: 'x' }, { retopoVersion: 'v4.0' }, { retopoTopology: 'bad' }, { retopoFaces: 1.2 }, { retopoUv: 'yes' }, { retopoResolution: 10 }, { settingsHidden: 'yes' }]) {
    assert.throws(() => validateGraph({ ...graph, nodes: [prompt(data), model] }), /Invalid retopology/);
  }
  const retopoSettings = retopoOutputSettings(resolve({ retopoProvider: 'rodin', retopoFaces: 9000 }));
  const output = { ...model, data: { ...model.data, retopoSettings, source: { nodeId: model.id, name: 'Dense' } } };
  validateGraph({ nodes: [output], edges: [] });
  for (const invalid of [[], {}, { ...retopoSettings, extras: true }, { ...retopoSettings, topology: 'point' }]) {
    assert.throws(() => validateGraph({ nodes: [{ ...output, data: { ...output.data, retopoSettings: invalid } }], edges: [] }), /Invalid retopology/);
  }
  assert.equal(modelNames[retopoEndpoints.tripo], 'Tripo Retopology');
  assert.equal(modelInfo(output).find(row => row.key === 'model').value, modelNames[retopoEndpoints.rodin]);
  assert.equal(modelInfo(output).find(row => row.key === 'source').nodeId, model.id);
  assert.ok(textNodeSize(prompt({ settingsHidden: true })).height < textNodeSize(target).height);
  assert.deepEqual(expectedOutputs(graph, { nodeId: target.id, outputCount: 2 }).map(slot => slot.type), ['model', 'model']);
});

test('local fake supports Tripo and Rodin retopology over their normal clients without a listener', async t => {
  const log = t.mock.method(console, 'log', () => {}), handler = fakeFalHandler({ delay: 0 }), endpoint = 'http://127.0.0.1:8840';
  const fetcher = async (url, { method = 'GET', headers = {}, body } = {}) => {
    const req = Readable.from(body ? [Buffer.from(body)] : []);
    Object.assign(req, { url, method, headers: { host: new URL(url).host, authorization: headers.Authorization } });
    const chunks = [];
    let status;
    await handler(req, { writeHead: code => { status = code; }, write: chunk => chunks.push(chunk), end: chunk => { if (chunk) chunks.push(chunk); } });
    return new Response(Buffer.concat(chunks.map(chunk => Buffer.from(chunk))), { status });
  };
  const tripo = tripoClient({ key: 'tripo', endpoint, fetcher }), costs = [];
  const id = await tripo.decimate(retopoInput(resolve({ retopoTopology: 'triangle' }), url));
  assert.deepEqual(await tripo.wait(id, usd => costs.push(usd)), { url: endpoint + '/cube.glb', thumbnail: endpoint + '/thumbnail.png' });
  assert.deepEqual(costs, [.35]);
  const rodin = resolve({ retopoProvider: 'rodin' });
  const result = await falQueue({ key: 'fal', endpoint, fetcher, model: rodin.endpoint, input: retopoInput(rodin, url) });
  assert.equal(result.model_mesh.url, endpoint + '/quad-cube.fbx');
  assert.ok(log.mock.calls.every(call => call.arguments[0].includes('token=redacted') && !call.arguments[0].includes('token=private')));
});
