import test from 'node:test';
import assert from 'node:assert/strict';
import { glbRigged, knownRigged, motionOptions, motionView, takeLabel } from '../src/model-motion.mjs';

const glb = '11111111-1111-1111-1111-111111111111.glb', walk = '55555555-1111-1111-1111-111111111111.glb', fbx = '66666666-2222-2222-2222-222222222222.fbx';

test('a take reads as its name without the exporter’s wrapping', () => {
  assert.equal(takeLabel('Armature|walking_man|baselayer'), 'Walking man');
  assert.equal(takeLabel('mixamo.com'), 'Mixamo.com');
  assert.equal(takeLabel('Take 001'), 'Take 001');
  assert.equal(takeLabel(''), 'Animation');
});

test('a card offers its pose, every take in its file and every clip beside it', () => {
  // A plain model has nothing to switch; a file with takes lists them all, whatever their number.
  assert.deepEqual(motionOptions({ asset: glb }).map(option => option.id), ['pose']);
  const takes = ['Idle', 'Walk', 'Run', 'Jump', 'Wave'];
  assert.deepEqual(motionOptions({ asset: glb }, takes).map(option => option.label), ['Pose', ...takes]);
  // A rig: its pose, then Meshy's clips; a clip's name repeated by a take is told apart.
  const rig = { asset: glb, name: 'Dog Rigged', fbx: '77777777-2222-2222-2222-222222222222.fbx', clips: [{ name: 'Walk', asset: walk, fbx }, { name: 'Run', asset: glb.replace('1', '8') }] };
  assert.deepEqual(motionOptions(rig).map(option => option.label), ['Pose', 'Walk', 'Run']);
  assert.deepEqual(motionOptions(rig, ['Walk']).map(option => option.label), ['Pose', 'Walk', 'Walk 2', 'Run']);
  // Showing a clip swaps the file and its downloads, never the card’s own data.
  const [, walking, running] = motionOptions(rig);
  assert.deepEqual(motionView(rig, walking), { asset: walk, fbx, name: 'Dog Walk' });
  assert.equal(motionView(rig, running).fbx, undefined);
  assert.equal(motionView(rig, motionOptions(rig)[0]), rig);
  assert.deepEqual(motionOptions({ asset: glb, clips: [{ kind: 'walk', asset: walk }, { name: 'Run' }, null] }).map(option => option.id), ['pose']);
  assert.deepEqual(motionOptions({ asset: glb, clips: 'walk' }).map(option => option.id), ['pose']);
});

// A GLB: 12-byte header, then the JSON chunk (length, 'JSON', padded text), then a BIN chunk the reader never needs.
function glbBytes(json) {
  const text = new TextEncoder().encode(JSON.stringify(json)), padded = Math.ceil(text.length / 4) * 4, bin = new Uint8Array(4096);
  const bytes = new Uint8Array(12 + 8 + padded + 8 + bin.length), view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, bytes.length, true);
  view.setUint32(12, padded, true); view.setUint32(16, 0x4e4f534a, true); bytes.fill(0x20, 20, 20 + padded); bytes.set(text, 20);
  view.setUint32(20 + padded, bin.length, true); view.setUint32(24 + padded, 0x004e4942, true);
  return bytes;
}
// Served in small pieces, as a network read gives them; counts how many pieces were read before the reader stopped.
const served = (bytes, piece = 7) => { const stats = { pieces: 0, cancelled: false }; let at = 0;
  const body = new ReadableStream({ pull(controller) { if (at >= bytes.length) return controller.close(); stats.pieces++; controller.enqueue(bytes.slice(at, at += piece)); }, cancel() { stats.cancelled = true; } }, { highWaterMark: 0 });
  return { fetcher: async () => new Response(body), stats };
};

test('a card knows its skeleton from Meshy or from the GLB itself', async () => {
  assert.equal(knownRigged({ meshyTask: { kind: 'rig', id: 'a' } }), true);
  assert.equal(knownRigged({ meshyRig: { id: 'a' } }), true);
  assert.equal(knownRigged({ clips: [{ name: 'Walk', asset: walk }] }), true);
  assert.equal(knownRigged({ meshyTask: { kind: 'text3d', id: 'a' } }), false);
  const rigged = glbBytes({ asset: { version: '2.0' }, skins: [{ joints: [0] }], nodes: [{ name: 'Hips' }] }), still = glbBytes({ asset: { version: '2.0' }, nodes: [{ name: 'Box' }] });
  const one = served(rigged);
  assert.equal(await glbRigged('/a.glb', one.fetcher), true);
  // It stops at the end of the JSON chunk instead of reading the 4 KB of mesh data after it.
  assert.ok(one.stats.cancelled);
  assert.ok(one.stats.pieces * 7 < rigged.length - 4000);
  assert.equal(await glbRigged('/b.glb', served(still).fetcher), false);
  assert.equal(await glbRigged('/c.glb', served(new TextEncoder().encode('not a model at all, just text')).fetcher), false);
  assert.equal(await glbRigged('/d.glb', async () => new Response('missing', { status: 404 })), false);
});
