import test from 'node:test';
import assert from 'node:assert/strict';
import { motionOptions, motionView, takeLabel } from '../src/model-motion.mjs';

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
