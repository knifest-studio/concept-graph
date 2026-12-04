import test from 'node:test';
import assert from 'node:assert/strict';
import { model3dInput, model3dOutputSettings, model3dReasons, rememberModel3d, rememberedModel3d, resolveModel3d } from '../src/model3d-generation.mjs';

const node = (modeler, settings = {}) => ({ data: { modeler, ...settings } });
const images = ['a', 'b', 'c', 'd'].map(nodeId => ({ nodeId }));
const resolve = (modeler, settings, sources = images.slice(0, 1)) => resolveModel3d(node(modeler, settings), sources);

test('Tripo lighting control uses a supported API for each version and input mode', () => {
  for (const [modeler, version] of [['tripo', 'h3.1'], ['tripoSmart', 'p1'], ['tripoSmart', 'p2']]) {
    for (const views of [false, true]) {
      const settings = { meshVersion:version, meshInputs:views ? 'views' : 'separate', meshDelight:true };
      const sources = images.slice(0, views ? 2 : 1), urls = sources.map(source => source.nodeId);
      const result = resolve(modeler, settings, sources), input = model3dInput(result, urls, 0);
      const onFal = version === 'p2' && !views;
      assert.equal(result.provider, onFal ? 'fal' : 'tripo');
      assert.equal(input.delight, true); assert.equal(input.texture_version, 'v3.5-20260815');
      assert.equal(model3dOutputSettings(result).delight, true);
      if (views) assert.deepEqual(input.inputs, [{ front:'a' }, { left:'b' }]);
      else assert.equal(onFal ? input.image_url : input.input, 'a');
      assert.equal(resolveModel3d(node(modeler, settings), sources, {tripoApi:false}).blocked, !onFal);
      const off = resolve(modeler, {...settings, meshDelight:false}, sources);
      assert.equal(model3dInput(off, urls).delight, version === 'p2' || (views && version === 'p1') ? false : undefined);
      const bare = resolve(modeler, {...settings, meshTexture:'none'}, sources);
      assert.equal(bare.applied.meshDelight, undefined); assert.equal(model3dInput(bare, urls).delight, undefined);
    }
  }
  assert.equal(model3dInput(resolve('meshy', {meshDelight:true}), ['a']).delight, undefined);
});

test('3D estimates use each model and applied texture, geometry and quad settings', () => {
  for (const [modeler, price] of [['hunyuan', .375], ['trellis', .30], ['rodin', .40], ['tripo', .30], ['tripoSmart', 1.10]]) assert.equal(resolve(modeler).callUsd, price);
  for (const [texture, hd, p2, p1] of [['none', .20, 1, .40], ['standard', .30, 1.10, .50], ['detailed', .40, 1.20, .50], ['extreme', .40, 1.30, .50]]) {
    assert.equal(resolve('tripo', { meshTexture: texture }).callUsd, hd);
    assert.equal(resolve('tripoSmart', { meshTexture: texture, meshQuad: true }).callUsd, p2);
    assert.equal(resolve('tripoSmart', { meshTexture: texture, meshVersion: 'p1' }).callUsd, p1);
  }
  const detailed = resolve('tripo', { meshTexture: 'detailed', meshGeometry: 'detailed', meshQuad: true, meshCount: 4 });
  assert.equal(detailed.callUsd, .65);
  assert.equal(detailed.usd, 2.60);
  const bare = resolve('tripo', { meshTexture: 'none' });
  assert.deepEqual(model3dInput(bare, ['front'], 0), { image_url: 'front', texture: false, pbr: false, geometry_quality: 'standard', quad: false, model_seed: 0 });
});

test('face limits follow the applied model and topology, and P1 drops unsupported input fields', () => {
  const cases = [['tripo', {}, 500, 1000], ['tripo', {}, 5000000, 2000000], ['tripo', { meshQuad: true }, 2000000, 150000],
    ['tripoSmart', {}, 1, 48], ['tripoSmart', {}, 100000, 50000], ['tripoSmart', { meshQuad: true }, 100000, 25000], ['tripoSmart', { meshVersion: 'p1' }, 100000, 20000]];
  for (const [modeler, settings, requested, applied] of cases) {
    const result = resolve(modeler, { ...settings, meshFaces: requested });
    assert.equal(result.unsupported.meshFaces, 'clamped');
    assert.equal(model3dInput(result, ['front']).face_limit, applied);
  }
  const p1 = resolve('tripoSmart', { meshVersion: 'p1', meshQuad: true, meshPbr: true, meshTexture: 'detailed', meshGeometry: 'detailed' });
  assert.equal(p1.endpoint, 'tripo3d/p1/image-to-3d');
  assert.deepEqual(p1.unsupported, { meshTexture: 'clamped', meshPbr: 'unsupported', meshGeometry: 'unsupported', meshQuad: 'clamped' });
  assert.deepEqual(model3dInput(p1, ['front'], 65535), { image_url: 'front', texture: true, model_seed: 65535 });
  assert.deepEqual(model3dOutputSettings(p1, 65535), { version: 'p1', texture: 'standard', delight: false, quad: false, seed: 65535 });
});

test('multiview puts front first and preserves empty slots even when connections are reversed', () => {
  const settings = { meshInputs: 'views', meshViews: { a: 'back', b: 'front' }, meshQuad: true, meshCount: 2 };
  const resolved = resolve('tripo', settings, images.slice(0, 2));
  assert.equal(resolved.blocked, false);
  assert.equal(resolved.endpoint, 'tripo3d/h3.1/multiview-to-3d');
  assert.deepEqual(resolved.calls.map(call => call.map(image => image.nodeId)), [['b', 'a'], ['b', 'a']]);
  assert.deepEqual(model3dInput(resolved, ['front', 'back'], 1).image_urls, ['front', '', 'back']);
  assert.deepEqual(model3dOutputSettings(resolved, 1), { version: 'h3.1', texture: 'standard', pbr: true, delight: false, geometry: 'standard', quad: true, views: 2, seed: 1 });
  // A model without views keeps the stored choice for later but makes one model per image now.
  const trellis = resolve('trellis', settings, images.slice(0, 2));
  assert.equal(trellis.blocked, false); assert.equal(trellis.views, false); assert.equal(trellis.applied.meshInputs, 'separate');
  assert.deepEqual(trellis.calls.map(call => call.map(image => image.nodeId)), [['a'], ['b'], ['a'], ['b']]);
  assert.equal(resolve('tripo', { ...settings, meshViews: { a: 'back', b: 'back' } }, images.slice(0, 2)).issues[0].reason, model3dReasons.viewsFront);
  assert.equal(resolve('tripo', { ...settings, meshViews: { a: 'front', b: 'front' } }, images.slice(0, 2)).issues[0].reason, model3dReasons.viewsDuplicate);
});

test('Smart Mesh multiview uses direct Tripo with named tokens and its P1-specific limit', () => {
  const views = { meshInputs: 'views', meshViews: { a: 'back', b: 'front' }, meshCount: 2 }, sources = images.slice(0, 2);
  const blocked = resolveModel3d(node('tripoSmart', views), sources, { tripoApi: false });
  assert.equal(blocked.provider, 'tripo'); assert.equal(blocked.issues[0].reason, model3dReasons.viewsTripoKey);
  const p2 = resolveModel3d(node('tripoSmart', { ...views, meshQuad: true, meshTexture: 'detailed' }), sources, { tripoApi: true });
  assert.equal(p2.endpoint, 'tripo/P2-20260801/multiview-to-model');
  assert.deepEqual(model3dInput(p2, ['F', 'B'], 42), { model: 'P2-20260801', inputs: [{ front: 'F' }, { back: 'B' }], texture: true, pbr: true, texture_quality: 'detailed', texture_version: 'v3.5-20260815', delight: false, quad: true, model_seed: 42, texture_seed: 42 });
  const p1 = resolve('tripoSmart', { ...views, meshVersion: 'p1', meshTexture: 'none', meshFaces: 48 }, sources);
  assert.equal(p1.endpoint, 'tripo/P1-20260311/multiview-to-model');
  assert.equal(p1.usd, .8);
  assert.deepEqual(model3dInput(p1, ['F', 'B'], 42), { model: 'P1-20260311', inputs: [{ front: 'F' }, { back: 'B' }], texture: false, pbr: false, face_limit: 50, model_seed: 42 });
  assert.equal(resolve('tripoSmart', { meshVersion: 'p1', meshFaces: 48 }).applied.meshFaces, 48);
  assert.equal(resolveModel3d(node('tripoSmart'), sources, { tripoApi: false }).provider, 'fal');
});

test('separate mode multiplies calls by count and only seeded fixed models receive a seed', () => {
  const resolved = resolve('trellis', { meshCount: 4, meshTexture: 'none' }, images);
  assert.equal(resolved.calls.length, 16);
  assert.equal(resolved.usd, 4.8);
  assert.deepEqual(resolved.calls.map(([image]) => image.nodeId), [...'abcdabcdabcdabcd']);
  assert.deepEqual(resolved.unsupported, { meshTexture: 'unsupported' }, 'TRELLIS has no texture switch');
  assert.deepEqual(model3dInput(resolved, ['front'], 0), { image_url: 'front', resolution: 1024, seed: 0 });
  assert.deepEqual(model3dInput(resolve('rodin'), ['front'], 0), { image_urls: ['front'], geometry_file_format: 'glb', material: 'PBR', tier: 'Gen-2.5-High', seed: 0 });
  assert.deepEqual(model3dInput(resolve('hunyuan'), ['front'], 0), { input_image_url: 'front', generate_type: 'Normal', enable_pbr: false });
});

test('a new 3D node starts with the model and settings this browser last chose, never one node’s views', () => {
  const store = new Map(), storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  assert.deepEqual(rememberedModel3d(storage), { modeler: 'tripo' }, 'nothing remembered yet: Tripo HD defaults');
  rememberModel3d({ task: 'model3d', text: '', modeler: 'tripoSmart', meshVersion: 'p2', meshQuad: true, meshFaces: 5000, meshCount: 4, meshTexture: 'none', meshViews: { a: 'back' }, settingsHidden: true }, storage);
  assert.deepEqual(rememberedModel3d(storage), { modeler: 'tripoSmart', meshVersion: 'p2', meshQuad: true, meshFaces: 5000, meshCount: 4, meshTexture: 'none' });
  store.set('concept-graph-last-model3d', JSON.stringify({ modeler: 'nope', meshCount: 3, meshTexture: 'standard' }));
  assert.deepEqual(rememberedModel3d(storage), { modeler: 'tripo', meshTexture: 'standard' }, 'invalid values are dropped');
  store.set('concept-graph-last-model3d', '{broken');
  assert.deepEqual(rememberedModel3d(storage), { modeler: 'tripo' });
  assert.deepEqual(rememberedModel3d({ getItem() { throw new Error('blocked'); } }), { modeler: 'tripo' }, 'storage may be unavailable');
});

test('Hunyuan, TRELLIS and Rodin take their own fal settings and prices', () => {
  // Hunyuan: views by side, no texture, PBR and a custom face count, each add-on +$0.15.
  const hunyuan = resolve('hunyuan', { meshInputs: 'views', meshViews: { a: 'front', b: 'back' }, meshTexture: 'none', meshFaces: 20000 }, images.slice(0, 2));
  assert.equal(hunyuan.blocked, false);
  assert.equal(hunyuan.callUsd, .675);
  assert.deepEqual(hunyuan.unsupported, { meshFaces: 'clamped' }, '20,000 faces → 40,000');
  assert.deepEqual(model3dInput(hunyuan, ['F', 'B']), { input_image_url: 'F', back_image_url: 'B', generate_type: 'Geometry', enable_pbr: false, face_count: 40000 });
  assert.equal(resolve('hunyuan', { meshPbr: true }).callUsd, .525);
  assert.equal(resolve('hunyuan', { meshQuad: true }).unsupported.meshQuad, 'clamped', 'Hunyuan makes triangles only');
  // TRELLIS: resolution sets the price; its polycount is a vertex target.
  const trellis = resolve('trellis', { meshResolution: 1536, meshFaces: 300000 });
  assert.equal(trellis.callUsd, .35);
  assert.deepEqual(model3dInput(trellis, ['U']), { image_url: 'U', resolution: 1536, decimation_target: 300000 });
  assert.equal(resolve('trellis', { meshResolution: 512 }).callUsd, .25);
  // Rodin: tier, material and the nearest allowed count; several images go together without sides.
  const rodin = resolve('rodin', { meshInputs: 'views', meshQuad: true, meshFaces: 12000, meshTier: 'medium', meshPbr: false }, images.slice(0, 3));
  assert.equal(rodin.blocked, false);
  assert.equal(rodin.callUsd, .40);
  assert.deepEqual(model3dInput(rodin, ['1', '2', '3'], 9), { image_urls: ['1', '2', '3'], geometry_file_format: 'glb', material: 'Shaded', tier: 'Gen-2.5-Medium', quality_mesh_option: '18K Quad', seed: 9 });
  assert.equal(resolve('rodin', { meshFaces: 2000 }).applied.meshFaces, 20000, 'High tier starts at 20K triangles');
  assert.equal(resolve('rodin', { meshFaces: 2000000, meshTier: 'low' }).applied.meshFaces, 1000000, 'lower tiers stop at 1M');
  assert.equal(model3dInput(resolve('rodin', { meshTexture: 'none' }), ['U']).material, 'None');
});

test('Meshy Smart offers Smart Topology T2.5 and the faster T2 as versions', () => {
  const t25 = resolve('meshySmart', { meshFaces: 25000 });
  assert.equal(t25.endpoint, 'meshy/t2.5/image-to-3d'); assert.equal(t25.applied.meshVersion, 't2.5'); assert.equal(t25.applied.meshFaces, 25000);
  const t2 = resolve('meshySmart', { meshVersion: 't2', meshFaces: 25000, meshTexture: 'none' });
  assert.equal(t2.endpoint, 'meshy/t2/image-to-3d'); assert.equal(t2.applied.meshFaces, 15000); assert.equal(t2.callUsd, .20);
  assert.equal(model3dInput(t2, ['a'], 1).target_polycount, 15000);
  assert.equal(model3dOutputSettings(t2, 1).version, 't2');
  // A Tripo version stored on the node doesn't carry over to Meshy Smart.
  assert.equal(resolve('meshySmart', { meshVersion: 'p1' }).applied.meshVersion, 't2.5');
});
