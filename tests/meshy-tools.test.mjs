import test from 'node:test';
import assert from 'node:assert/strict';
import { connectionProblem, runInputRecord, runInputs, validateGraph } from '../graph.mjs';
import { meshyAnimations, rigCheckMessage, runMeshyTool } from '../cloud/meshy-tools.mjs';
import { meshyClient, meshyMessages } from '../cloud/meshy.mjs';
import { unavailable } from '../cloud/nano-banana.mjs';
import { checkArgs, runBoardTool, toolByName } from '../cloud/mcp-tools.mjs';
import { readCloudGraph } from '../src/cloud-sync.mjs';
import { imageAssets } from '../src/image-edits.mjs';
import { modelInfo } from '../src/model-info.mjs';
import { expectedOutputs } from '../src/output-placement.mjs';
import { meshyTaskKind, meshyToolInput, meshyToolOutputSettings, meshyToolReasons, resolveMeshyTool } from '../src/meshy-tools.mjs';
import { fakeLibrary, fakeMeshyHandler } from '../scripts/fake-meshy.mjs';
import { cubeGlb } from './fixtures/cube-glb.mjs';
import { meshyClipName } from '../src/model-assets.mjs';
import { cloudSetup, lead, runtimeTest, stand } from './meshy-harness.mjs';

const origin = 'http://127.0.0.1:8841', site = 'https://board.example', now = Date.UTC(2026, 11, 4);
const glb = '11111111-1111-1111-1111-111111111111.glb', fbx = '22222222-2222-2222-2222-222222222222.fbx';
const tool = data => ({ id: 'tool', type: 'text', position: { x: 400, y: 0 }, data: { text: '', task: 'meshyTool', ...data } });
const card = (data = {}) => ({ nodeId: 'm', asset: glb, label: 'Robot', kind: 'model', ...data });
const fresh = (kind, extra = {}) => ({ id: `task-${kind}`, at: now - 3600000, kind, ...extra });
const resolve = (data, models = [card()], images = [], options = {}) => resolveMeshyTool(tool(data), models, images, { meshyApi: true, now, ...options });
const reasons = resolved => resolved.issues.map(issue => issue.reason);
const link = 'https://board.example/api/model-inputs/x.glb?token=t', picture = n => `https://board.example/api/video-inputs/${n}.png?token=t`;

test('Edit goes by an editable Meshy task or a GLB link, says why a model can’t be edited, and costs 20 credits', () => {
  const untextured = card({ meshyTask: fresh('image-to-3d'), meshSettings: { version: 'v7.1', texture: 'none', detail: 'standard' } });
  const edit = resolve({ meshyOp: 'edit', text: 'Give the robot a backpack' }, [untextured], [{ nodeId: 'i', asset: 'a.png', label: 'Pack' }]);
  assert.deepEqual(edit.issues, []); assert.equal(edit.callUsd, .4); assert.equal(edit.input.byTask, true); assert.equal(edit.kind, 'edit3d');
  assert.deepEqual(meshyToolInput(edit, { taskId: 'task-image-to-3d', images: [picture(1)] }), { input_task_id: 'task-image-to-3d', prompt: 'Give the robot a backpack', reference_image_urls: [picture(1)] });
  // Text to 3D tasks, Ultra 4K and old cards without a stored type go by link; a textured model or an FBX can't be edited.
  assert.equal(resolve({ meshyOp: 'edit', text: 'x' }, [card({ meshyTask: { id: 't', at: now }, meshSettings: { version: 'v7.1', texture: 'none', prompt: 'robot' } })]).input.byTask, false);
  assert.equal(meshyTaskKind({ meshyTask: { id: 't', at: 1 }, meshSettings: { views: 2 } }), 'multi-image-to-3d');
  assert.equal(resolve({ meshyOp: 'edit', text: 'x' }, [card({ meshyTask: fresh('image-to-3d'), meshSettings: { version: 'v7.1', texture: 'none', detail: '4k' } })]).input.byTask, false);
  assert.deepEqual(reasons(resolve({ meshyOp: 'edit', text: 'x' }, [card({ meshSettings: { texture: 'standard' } })])), [meshyToolReasons.editTextured]);
  assert.deepEqual(reasons(resolve({ meshyOp: 'edit', text: 'x' }, [card({ asset: fbx })])), [meshyToolReasons.editFormat]);
  assert.deepEqual(reasons(resolve({ meshyOp: 'edit' })), [meshyToolReasons.editText]);
  assert.deepEqual(reasons(resolve({ meshyOp: 'edit', text: 'x'.repeat(601) })), [meshyToolReasons.long]);
  assert.deepEqual(meshyToolInput(resolve({ meshyOp: 'edit', text: 'Taller' }), { url: link }), { model_url: link, prompt: 'Taller' });
});

test('Retexture takes text, one image or several views, with the texture model’s limits and prices', () => {
  const text = resolve({ text: 'Rusty iron with blue paint', toolTextureResolution: '8k', toolUv: 'regenerate' }, [card({ meshyTask: fresh('remesh') })]);
  assert.equal(text.callUsd, .3); assert.equal(text.kind, 'retexture');
  assert.deepEqual(meshyToolInput(text, { taskId: 'task-remesh' }), { input_task_id: 'task-remesh', texture_prompt: 'Rusty iron with blue paint', texture_model: 'meshy-7', enable_pbr: true, texture_resolution: '8k', uv_mode: 'regenerate', target_formats: ['glb'] });
  const images = [1, 2, 3].map(n => ({ nodeId: `i${n}`, asset: `${n}.png`, label: `View ${n}` }));
  assert.deepEqual(meshyToolInput(resolve({ text: 'ignored' }, [card()], images.slice(0, 1)), { url: link, images: [picture(1)] }).texture_image_url, picture(1));
  assert.deepEqual(meshyToolInput(resolve({}, [card()], images), { url: link, images: images.map((_, n) => picture(n + 1)) }).multiview_image_urls, [1, 2, 3].map(picture));
  const n1 = resolve({ toolTextureModel: 'meshy-n1', toolTextureResolution: '4k', toolPbr: true }, [card()], images.slice(0, 1));
  assert.equal(n1.callUsd, .2); assert.deepEqual(n1.unsupported, { toolTextureResolution: 'clamped', toolPbr: 'unsupported' });
  assert.deepEqual(meshyToolInput(n1, { url: link, images: [picture(1)] }), { model_url: link, texture_image_url: picture(1), texture_model: 'meshy-n1', texture_resolution: '2k', uv_mode: 'auto', target_formats: ['glb'] });
  assert.deepEqual(reasons(resolve({ toolTextureModel: 'meshy-n1', text: 'red' })), [meshyToolReasons.retextureText]);
  assert.equal(resolve({ toolTextureModel: 'meshy-6-lite' }, [card()], images).input.source, 'image');
  assert.deepEqual(reasons(resolve({})), [meshyToolReasons.retextureInput]);
  assert.deepEqual(reasons(resolve({ text: 'red' }, [card()], [{ nodeId: 'g', asset: 'x.gif', label: 'Gif' }])), [meshyToolReasons.images]);
  assert.deepEqual(reasons(resolve({ text: 'red' }, [card(), card({ nodeId: 'm2' })])), [meshyToolReasons.many]);
  assert.deepEqual(reasons(resolve({ text: 'red' }, [card()], [], { meshyApi: false })), [meshyToolReasons.key]);
});

test('Rig checks a Meshy task first for 1 credit, keeps biped-only options off quadrupeds, and Animate needs a recent rig', () => {
  const rig = resolve({ meshyOp: 'rig', toolSkeleton: 'ue5_mannequin', toolHeight: 1.8, toolFingers: true }, [card({ meshyTask: fresh('retexture') })]);
  assert.equal(rig.callUsd, .12); assert.equal(rig.outputs, 1); assert.equal(rig.input.check, true);
  assert.deepEqual(meshyToolInput(rig, { taskId: 'task-retexture' }), { input_task_id: 'task-retexture', animation_type: 'biped', skeleton_template: 'ue5_mannequin', height_meters: 1.8, include_fingers: true });
  const dog = resolve({ meshyOp: 'rig', toolBody: 'quadruped', toolSkeleton: 'mixamo', toolFingers: true });
  assert.equal(dog.callUsd, .1); assert.deepEqual(dog.unsupported, { toolSkeleton: 'unsupported', toolFingers: 'unsupported' });
  assert.deepEqual(meshyToolInput(dog, { url: link }), { model_url: link, animation_type: 'quadruped' });
  assert.deepEqual(reasons(resolve({ meshyOp: 'rig' }, [card({ asset: fbx })])), [meshyToolReasons.rigFormat]);
  assert.equal(rigCheckMessage([{ code: 'has_base' }]), 'Meshy can’t rig a character standing on a base.'); assert.equal(rigCheckMessage([{ code: 'new_code' }]), 'Meshy can’t rig this model.');
  // Animate: from a rigged card or a clip that came from one.
  const rigged = card({ meshyTask: fresh('rig'), toolSettings: { op: 'rig', body: 'biped' } });
  const moves = resolve({ meshyOp: 'animate', toolActions: [28, 92], toolFps: 60 }, [rigged]);
  assert.equal(moves.callUsd, .12); assert.equal(moves.kind, 'animate');
  assert.deepEqual(meshyToolInput(moves), { rig_task_id: 'task-rig', action_ids: [28, 92], post_process: { operation_type: 'change_fps', fps: 60 } });
  assert.deepEqual(meshyToolInput(resolve({ meshyOp: 'animate', toolActions: [1] }, [card({ meshyTask: fresh('animate'), meshyRig: fresh('rig') })])), { rig_task_id: 'task-rig', action_id: 1 });
  const text = resolve({ meshyOp: 'animate', toolMotion: 'text', text: 'A person waves, then bows', toolDuration: 4.5, toolMotionMode: 'swift', toolFps: 30 }, [rigged]);
  assert.equal(text.callUsd, .12); assert.deepEqual(text.unsupported, { toolFps: 'unsupported' });
  assert.deepEqual(meshyToolInput(text, { motionTaskId: 'motion' }), { rig_task_id: 'task-rig', motion_task_id: 'motion' });
  assert.equal(resolve({ meshyOp: 'animate', toolMotion: 'text', text: 'Wave' }, [rigged]).callUsd, .26);
  assert.deepEqual(reasons(resolve({ meshyOp: 'animate', toolActions: [1] }, [card()])), [meshyToolReasons.animateRig]);
  assert.deepEqual(reasons(resolve({ meshyOp: 'animate', toolActions: [1] }, [card({ meshyTask: { ...fresh('rig'), at: now - 4 * 86400000 } })])), [meshyToolReasons.animateRig]);
  assert.deepEqual(reasons(resolve({ meshyOp: 'animate' }, [rigged])), [meshyToolReasons.animateMoves]);
  assert.deepEqual(reasons(resolve({ meshyOp: 'animate', toolMotion: 'text', text: 'Run' }, [card({ meshyTask: fresh('rig'), toolSettings: { op: 'rig', body: 'quadruped' } })])), [meshyToolReasons.animateBiped]);
  assert.deepEqual(meshyToolOutputSettings(text), { op: 'animate', prompt: 'A person waves, then bows', duration: 4.5, mode: 'swift' });
});

test('the board takes Meshy tools nodes, their inputs and animated cards with Meshy’s FBX', () => {
  const model = { id: 'm', type: 'model', position: { x: 0, y: 0 }, data: { asset: glb, name: 'Robot', meshyTask: { id: 'rig-1', at: 1, kind: 'rig' } } };
  const image = { id: 'i', type: 'image', position: { x: 0, y: 300 }, data: { asset: '33333333-3333-3333-3333-333333333333.png' } };
  const node = tool({ meshyOp: 'animate', toolActions: [28] }), graph = { nodes: [model, image, node], edges: [{ id: 'a', source: 'm', target: 'tool' }, { id: 'b', source: 'i', target: 'tool' }] };
  validateGraph(graph);
  assert.deepEqual(runInputs(graph, 'tool').models.map(item => item.meshyTask.kind), ['rig']); assert.equal(runInputs(graph, 'tool').images.length, 1);
  assert.deepEqual(runInputRecord(graph, 'tool').map(item => item.nodeId), ['m', 'i']);
  assert.equal(connectionProblem({ id: 'p', type: 'text', data: { text: 'x' } }, node), 'Meshy tools take a 3D model and images.');
  assert.match(connectionProblem({ id: 'm2', type: 'model', data: {} }, node, [model]), /one 3D model/);
  for (const data of [{ meshyOp: 'paint' }, { toolActions: [1, 1] }, { toolDuration: 4.2 }, { toolFps: 50 }, { toolSkeleton: 'rigify' }]) assert.throws(() => validateGraph({ ...graph, nodes: [model, image, tool(data)] }), /Invalid Meshy/);
  const clip = { id: 'c', type: 'model', position: { x: 0, y: 0 }, data: { asset: glb, fbx, animated: true, name: 'Robot Walk', meshyTask: { id: 'rig-1', at: 1, kind: 'rig' }, toolSettings: { op: 'rig', body: 'biped', skeleton: 'mixamo', fingers: false }, source: { nodeId: 'm', name: 'Robot' } } };
  validateGraph({ nodes: [clip], edges: [] });
  assert.deepEqual(imageAssets(clip), [glb, fbx]);
  for (const data of [{ fbx: glb }, { asset: fbx.replace('22', '44'), fbx }, { toolSettings: { op: 'rig', body: 'bird' } }, { meshyRig: { id: 'x' } }]) assert.throws(() => validateGraph({ nodes: [{ ...clip, data: { ...clip.data, ...data } }], edges: [] }), /Invalid/);
  // A rigged card holds its walking and running clips, each a GLB with Meshy's FBX.
  const glb2 = glb.replace(/^1+/, m => '5'.repeat(m.length)), fbx2 = fbx.replace(/^2+/, m => '6'.repeat(m.length));
  const rigged = { ...clip, data: { ...clip.data, animated: undefined, name: 'Robot Rigged', clips: [{ name: 'Walk', asset: glb2, fbx: fbx2 }, { name: 'Run', asset: glb2.replace('5', '7') }] } };
  delete rigged.data.animated;
  validateGraph({ nodes: [rigged], edges: [] });
  assert.deepEqual(imageAssets(rigged), [glb, fbx, glb2, fbx2, glb2.replace('5', '7')]);
  const one = name => ({ name, asset: glb2 });
  validateGraph({ nodes: [{ ...rigged, data: { ...rigged.data, clips: Array.from({ length: 8 }, (_, index) => one(`Clip ${index}`)) } }], edges: [] });
  for (const clips of [[], [one('')], [one(' Walk')], [one('x'.repeat(41))], [{ name: 'Walk', asset: fbx2 }], [{ name: 'Walk', asset: glb2, fbx: glb2 }], [one('Walk'), one('Walk')], [{ ...one('Walk'), url: 'x' }], [{ kind: 'walk', asset: glb2 }], Array.from({ length: 9 }, (_, index) => one(`Clip ${index}`)), 'walk'])
    assert.throws(() => validateGraph({ nodes: [{ ...rigged, data: { ...rigged.data, clips } }], edges: [] }), /Invalid model clips/);
  const rows = Object.fromEntries(modelInfo(clip).map(row => [row.key, row.value]));
  assert.equal(rows.model, 'Meshy Rig'); assert.equal(rows.operation, 'Rig'); assert.match(rows.file, /GLB · .* \+ FBX · Animated/);
  assert.equal(expectedOutputs({ ...graph }, { nodeId: 'tool', task: 'meshyTool', outputCount: 3 }).length, 3);
});

test('the fake Meshy checks every tool body and the library search, and the client maps tool errors', async t => {
  t.mock.method(console, 'log', () => {});
  const client = meshyClient({ key: 'fake', endpoint: origin, fetcher: stand(fakeMeshyHandler({ delay: 0 })) });
  const made = await client.task(await client.create('image-to-3d', { image_url: 'data:image/png;base64,AA', should_texture: false }));
  for (const [route, input, code] of [['model-edit', { input_task_id: made.id, model_url: 'https://a.example/a.glb', prompt: 'x' }, /parameter_missing/], ['model-edit', { input_task_id: made.id, prompt: 'x'.repeat(601) }, /request_invalid/],
    ['retexture', { input_task_id: made.id, texture_prompt: 'red', texture_image_url: 'https://a.example/a.png', texture_model: 'meshy-7' }, /parameters_conflict/],
    ['retexture', { input_task_id: made.id, multiview_image_urls: ['https://a.example/a.png'], texture_model: 'meshy-6-lite' }, /parameter_invalid_value/],
    ['rigging', { input_task_id: made.id, animation_type: 'quadruped', skeleton_template: 'mixamo' }, /parameter_invalid_value/], ['animations', { rig_task_id: made.id, action_id: 1 }, /input_task_unsupported/],
    ['text-to-motion', { prompt: 'Wave', duration: 4.2 }, /parameter_out_of_range/], ['rigging', { input_task_id: made.id, height_meters: 1, junk: true }, /parameter_unknown/]]) {
    await assert.rejects(client.create(route, input), error => code.test(error.code), route);
  }
  assert.deepEqual((await client.library({ search: 'wave' })).map(move => move.action_id), [28]);
  assert.equal((await meshyAnimations({ MESHY_API_KEY: 'k', MESHY_ENDPOINT: origin }, { search: 'dog walking', rig: 'quadruped' }, { fetcher: stand(fakeMeshyHandler()) }))[0].name, 'Dog Trot');
  assert.equal((await meshyAnimations({ MESHY_API_KEY: 'k', MESHY_ENDPOINT: origin }, { rig: 'biped' }, { fetcher: stand(fakeMeshyHandler()) })).length, fakeLibrary.filter(move => move.rig_type === 'biped').length);
  const failing = meshyClient({ key: 'fake', fetcher: async () => Response.json({ id: 't', status: 'FAILED', consumed_credits: 0, task_error: { type: 'invalid_input', code: 'model_edit_no_shape_edit', message: 'No shape change.' } }) });
  await assert.rejects(failing.task('t'), error => error.message === meshyMessages.shape);
  const watertight = meshyClient({ key: 'fake', fetcher: async () => Response.json({ code: 'input_file_invalid', message: 'model_url: the model is not watertight; repair it first' }, { status: 400 }) });
  await assert.rejects(watertight.create('model-edit', {}), error => error.message === meshyMessages.watertight);
});

runtimeTest('a board edits, retextures, rigs and animates a Meshy model, chaining by task, with one daily image a run', async t => {
  t.mock.method(console, 'log', () => {});
  let check = { riggable: true, animation_type: 'biped', animatable: true, reasons: [] };
  const app = cloudSetup(t, { MESHY_API_KEY: 'fake-meshy', MESHY_ENDPOINT: origin, FAL_KEY: '' }), { boardRoom, board, directory, files } = app;
  await boardRoom.setName(board.id);
  const requests = [], meshy = stand(fakeMeshyHandler({ delay: 0, rigCheck: () => check }), requests);
  t.mock.method(globalThis, 'fetch', async (url, init) => meshy(url, init));
  // An untextured Meshy model to start from.
  app.add([{ id: '3d', type: 'text', position: { x: 400, y: 0 }, data: { text: '', task: 'model3d', modeler: 'meshy', meshTexture: 'none' } }], [{ id: 'i3d', source: 'i', target: '3d' }]);
  const start = async nodeId => { requests.length = 0; const started = await boardRoom.startNano({ nodeId, requester: lead, siteOrigin: site }); assert.ok(started.run, started.error); await app.settle(); return started.run.id; };
  const outputs = runId => readCloudGraph(boardRoom.document).nodes.filter(node => node.data.runId === runId);
  const body = route => requests.find(request => request.path === `/openapi/v2/${route}`)?.body;
  const [base] = outputs(await start('3d'));
  // Edit by its task, with the board's image as a reference.
  app.add([{ id: 'edit', type: 'text', position: { x: 900, y: 0 }, data: { text: 'Give it a satchel', task: 'meshyTool', meshyOp: 'edit' } }], [{ id: 'b-edit', source: base.id, target: 'edit' }, { id: 'i-edit', source: 'i', target: 'edit' }]);
  const editRun = await start('edit'), [edited] = outputs(editRun);
  assert.equal(body('model-edit').input_task_id, base.data.meshyTask.id); assert.equal(body('model-edit').prompt, 'Give it a satchel'); assert.match(body('model-edit').reference_image_urls[0], /\/api\/video-inputs\/.*\.png\?token=/);
  assert.equal(edited.data.meshyTask.kind, 'model-edit'); assert.equal(edited.data.usd, .4); assert.equal(edited.data.name, `${base.data.name} Edit`); assert.equal(edited.data.toolSettings.op, 'edit');
  // Retexture the edit from text, then rig the result.
  app.add([{ id: 'paint', type: 'text', position: { x: 1300, y: 0 }, data: { text: 'Brass and leather', task: 'meshyTool' } }], [{ id: 'e-paint', source: edited.id, target: 'paint' }]);
  const [painted] = outputs(await start('paint'));
  assert.deepEqual(body('retexture'), { input_task_id: edited.data.meshyTask.id, texture_prompt: 'Brass and leather', texture_model: 'meshy-7', enable_pbr: true, texture_resolution: '2k', uv_mode: 'auto', target_formats: ['glb'] });
  assert.equal(painted.data.meshyTask.kind, 'retexture');
  app.add([{ id: 'rig', type: 'text', position: { x: 1700, y: 0 }, data: { text: '', task: 'meshyTool', meshyOp: 'rig', toolHeight: 1.7 } }], [{ id: 'p-rig', source: painted.id, target: 'rig' }]);
  const rigRun = await start('rig'), rigged = outputs(rigRun);
  assert.deepEqual(requests.filter(request => request.method === 'POST').map(request => request.path), ['/openapi/v2/rigging/check', '/openapi/v2/rigging']);
  assert.deepEqual(body('rigging'), { input_task_id: painted.data.meshyTask.id, animation_type: 'biped', skeleton_template: 'mixamo', height_meters: 1.7 });
  // One card: the rigged model, holding Meshy's walking and running clips with their FBX.
  assert.equal(rigged.length, 1); const [walk] = rigged;
  assert.equal(walk.data.name, `${painted.data.name} Rigged`); assert.equal(walk.data.animated, undefined); assert.equal(walk.data.meshyTask.kind, 'rig'); assert.equal(walk.data.poster, painted.data.poster);
  assert.match(walk.data.fbx, /\.fbx$/); assert.ok(files.has('assets/' + walk.data.fbx));
  assert.deepEqual(walk.data.clips.map(clip => clip.name), ['Walk', 'Run']);
  for (const clip of walk.data.clips) { assert.match(clip.asset, /\.glb$/); assert.match(clip.fbx, /\.fbx$/); assert.ok(files.has('assets/' + clip.asset) && files.has('assets/' + clip.fbx)); }
  assert.equal(new Set([walk.data.asset, ...walk.data.clips.map(clip => clip.asset)]).size, 3);
  assert.equal(boardRoom.document.getMap('runs').get(rigRun).outputCount, 1);
  // Animate the rigged card with two library moves at 60 fps, then from text.
  app.add([{ id: 'dance', type: 'text', position: { x: 2100, y: 0 }, data: { text: '', task: 'meshyTool', meshyOp: 'animate', toolActions: [28, 92], toolFps: 60 } }], [{ id: 'w-dance', source: walk.id, target: 'dance' }]);
  const [danced] = outputs(await start('dance'));
  assert.deepEqual(body('animations'), { rig_task_id: walk.data.meshyTask.id, action_ids: [28, 92], post_process: { operation_type: 'change_fps', fps: 60 } });
  assert.equal(danced.data.animated, true); assert.equal(danced.data.meshyRig.id, walk.data.meshyTask.id); assert.equal(danced.data.meshyTask.kind, 'animate'); assert.equal(danced.data.usd, .12);
  app.add([{ id: 'wave', type: 'text', position: { x: 2500, y: 0 }, data: { text: 'A person waves, then bows', task: 'meshyTool', meshyOp: 'animate', toolMotion: 'text' } }], [{ id: 'd-wave', source: danced.id, target: 'wave' }]);
  const [waved] = outputs(await start('wave'));
  const motion = requests.find(request => request.path === '/openapi/v2/text-to-motion').body;
  assert.deepEqual(motion, { prompt: 'A person waves, then bows', duration: 4, mode: 'prime' });
  assert.equal(body('animations').rig_task_id, walk.data.meshyTask.id); assert.ok(body('animations').motion_task_id);
  assert.equal(waved.data.usd, .26); assert.equal(waved.data.fbx, undefined);
  // Spending: one daily image a run, each operation in its own kind on the Meshy key.
  const kinds = Object.fromEntries(directory.spending(lead.email).daily.map(row => [row.kind, Math.round(row.usd * 100) / 100]));
  assert.deepEqual({ edit3d: kinds.edit3d, retexture: kinds.retexture, rig: kinds.rig, animate: kinds.animate }, { edit3d: .4, retexture: .2, rig: .12, animate: .38 });
  assert.equal(directory.nanoUsage(lead.email).usedToday, 6);
  // The rigging check stops a model Meshy can't rig, for its 1 credit.
  check = { riggable: false, animation_type: 'other', animatable: false, reasons: [{ code: 'not_a_character', message: 'A car.' }] };
  requests.length = 0;
  const refused = await boardRoom.startNano({ nodeId: 'rig', requester: lead, siteOrigin: site }); await app.settle();
  const run = boardRoom.document.getMap('runs').get(refused.run.id);
  assert.equal(run.status, 'failed'); assert.equal(run.error, 'Meshy can’t rig this: it isn’t a character.');
  assert.equal(requests.filter(request => request.path === '/openapi/v2/rigging').length, 0);
  check = { riggable: true, animation_type: 'quadruped', animatable: true, reasons: [] };
  const wrongBody = await boardRoom.startNano({ nodeId: 'rig', requester: lead, siteOrigin: site }); await app.settle();
  assert.equal(boardRoom.document.getMap('runs').get(wrongBody.run.id).error, 'Meshy sees a four-legged animal. Choose Quadruped.');
  assert.equal(Math.round(Object.fromEntries(directory.spending(lead.email).daily.map(row => [row.kind, row.usd])).rig * 100) / 100, .16);
  // The move picker's library route, and no Meshy key.
  const cookie = await app.cookie(lead.email);
  const found = await (await app.request('/api/meshy/animations?search=hip&rig=biped', { cookie })).json();
  assert.deepEqual(found.animations.map(move => move.name), ['Hip Hop Dance']); assert.match(found.animations[0].preview, /^https:\/\/assets\.meshy\.ai\//);
  delete app.env.MESHY_API_KEY;
  assert.equal((await app.request('/api/meshy/animations', { cookie })).status, 503);
  const noKey = await boardRoom.startNano({ nodeId: 'paint', requester: lead, siteOrigin: site });
  assert.deepEqual([noKey.status, noKey.error], [400, meshyToolReasons.key]);
});

test('MCP adds and edits Meshy tools nodes and previews their runs', () => {
  const boardId = '11111111-1111-1111-1111-111111111111';
  const model = { id: 'm', type: 'model', position: { x: 0, y: 0 }, data: { asset: glb, name: 'Robot', meshyTask: { id: 'rig-1', at: Date.now(), kind: 'rig' } } };
  const image = { id: 'i', type: 'image', position: { x: 0, y: 300 }, data: { asset: '33333333-3333-3333-3333-333333333333.png' } };
  const graph = { nodes: [model, image], edges: [], groups: [], runs: [] }, run = (name, args, from = graph, prepared = { fal: false, tripo: false, meshy: true }) => {
    const definition = toolByName.get(name), input = { boardId, ...args };
    checkArgs(input, definition.inputSchema);
    return runBoardTool(definition, { graph: from, args: input, prepared, templates: [], revision: 'test' });
  };
  const added = run('add_meshy_tool_node', { modelId: 'm', operation: 'animate', settings: { actions: [28, 92], fps: 30 } });
  const data = added.graph.nodes.find(node => node.id === added.result.nodeId).data;
  assert.deepEqual([data.task, data.meshyOp, data.toolActions, data.toolFps], ['meshyTool', 'animate', [28, 92], 30]);
  assert.equal(added.result.generation.callUsd, .12); assert.deepEqual(added.result.generation.issues, []);
  const edited = run('update_node', { nodeId: added.result.nodeId, operation: 'retexture', text: 'Chrome', toolSettings: { actions: null, fps: null, textureResolution: '8k' } }, added.graph);
  const after = edited.graph.nodes.find(node => node.id === added.result.nodeId).data;
  assert.equal(after.meshyOp, undefined); assert.equal(after.toolActions, undefined); assert.equal(after.toolTextureResolution, '8k'); assert.equal(edited.result.generation.callUsd, .3);
  assert.equal(run('add_meshy_tool_node', { modelId: 'm', imageIds: ['i'], operation: 'edit', text: 'Taller' }).result.generation.inputs.length, 1);
  assert.deepEqual(run('add_meshy_tool_node', { modelId: 'm', text: 'Red' }, graph, { meshy: false }).result.generation.issues.map(issue => issue.reason), [meshyToolReasons.key]);
  assert.throws(() => run('add_meshy_tool_node', { modelId: 'i' }), /3D model card/);
  assert.throws(() => run('update_node', { nodeId: 'm', operation: 'rig' }), /Meshy tools nodes only/);
  for (const name of ['list_meshy_animations', 'add_meshy_tool_node']) assert.ok(toolByName.get(name));
  assert.match(toolByName.get('get_board').description, /Meshy tools/);
  assert.match(toolByName.get('start_run').description, /Meshy tools/);
});

test('phase 2 operations resolve their inputs, prices and bodies, and the splitter cuts a GLB into parts', async () => {
  const { splitGlbParts } = await import('../src/glb-parts.mjs'), { partsGlb } = await import('../scripts/fake-meshy.mjs'), { validateGlb } = await import('../src/model-assets.mjs');
  const made = card({ meshyTask: fresh('image-to-3d'), meshSettings: { version: 'v7.1', texture: 'standard' } });
  const uv = resolve({ meshyOp: 'uv', text: 'leftover text is ignored'.repeat(60) }, [made]);
  assert.deepEqual(uv.issues, []); assert.equal(uv.callUsd, .1); assert.equal(uv.kind, 'uvunwrap'); assert.deepEqual(meshyToolInput(uv, { taskId: 'task-image-to-3d' }), { input_task_id: 'task-image-to-3d' });
  assert.deepEqual(reasons(resolve({ meshyOp: 'uv' }, [card({ asset: fbx })])), [meshyToolReasons.uvFormat]);
  const split = resolve({ meshyOp: 'split', toolSplitMode: 'by_parts', text: 'head, torso, legs', toolLayout: 'on_plate', toolConnectors: true }, [made]);
  assert.equal(split.callUsd, .2); assert.equal(split.kind, 'print3d');
  assert.deepEqual(meshyToolInput(split, { taskId: 't' }), { input_task_id: 't', mode: 'by_parts', prompt: 'head, torso, legs', keep_texture: true, layout: 'on_plate', connectors: true, target_formats: ['glb'] });
  assert.deepEqual(reasons(resolve({ meshyOp: 'split' }, [card()])), [meshyToolReasons.splitTask]);
  assert.deepEqual(reasons(resolve({ meshyOp: 'split' }, [card({ meshyTask: fresh('image-to-3d'), meshSettings: { version: 't2' } })])), [meshyToolReasons.splitTask]);
  assert.deepEqual(reasons(resolve({ meshyOp: 'split', toolSplitMode: 'by_parts' }, [made])), [meshyToolReasons.splitParts]);
  const repair = resolve({ meshyOp: 'repair', toolPrinter: 'sla', toolPrintHeight: 120 }, [card({ asset: fbx })]);
  assert.equal(repair.callUsd, .2); assert.deepEqual(meshyToolInput(repair, { url: link }), { model_url: link, printer_type: 'sla', intended_print_height_mm: 120 });
  const analyze = resolve({ meshyOp: 'analyze' }, [made]);
  assert.equal(analyze.callUsd, 0); assert.equal(analyze.outputs, 0); assert.deepEqual(meshyToolInput(analyze, { taskId: 't' }), { input_task_id: 't', printer_type: 'fdm' });
  const relief = resolve({ meshyOp: 'relief', toolRelief: 'high', toolCarving: 'engrave', toolBend: 'convex', toolReliefSize: 120, toolColor: true }, [], [{ nodeId: 'i', asset: 'photo.jpg', label: 'Photo' }]);
  assert.deepEqual(relief.issues, []); assert.equal(relief.callUsd, .4); assert.deepEqual(relief.calls, [[{ nodeId: 'i', asset: 'photo.jpg', label: 'Photo' }]]);
  assert.deepEqual(meshyToolInput(relief, { images: [picture(1)] }), { image_url: picture(1), variant: 'high', size_mm: 120, carving_mode: 'engrave', bend_mode: 'convex', color_mapping: true, target_formats: ['glb'] });
  assert.deepEqual(reasons(resolve({ meshyOp: 'relief' }, [card()], [{ nodeId: 'i', asset: 'a.png', label: 'A' }])), [meshyToolReasons.reliefImage]);
  // One GLB of two named root nodes becomes two GLBs that keep only what each part uses.
  const parts = splitGlbParts(partsGlb());
  assert.deepEqual(parts.map(part => part.name), ['Body', 'Arm']);
  for (const part of parts) validateGlb(part.bytes);
  assert.equal(splitGlbParts(cubeGlb()), null);
  const arm = JSON.parse(new TextDecoder().decode(parts[1].bytes.subarray(20, 20 + new DataView(parts[1].bytes.buffer, parts[1].bytes.byteOffset).getUint32(12, true))));
  assert.deepEqual(arm.scenes[0].nodes, [0]); assert.deepEqual(arm.nodes[0].translation, [3, 0, 0]); assert.equal(arm.meshes.length, 1); assert.equal(arm.bufferViews.length, 2);
});

runtimeTest('a board unwraps, splits into a card per part, repairs, checks printability, makes a relief and converts a download', async t => {
  t.mock.method(console, 'log', () => {});
  const app = cloudSetup(t, { MESHY_API_KEY: 'fake-meshy', MESHY_ENDPOINT: origin, FAL_KEY: '' }), { boardRoom, board, directory } = app;
  await boardRoom.setName(board.id);
  const requests = [], meshy = stand(fakeMeshyHandler({ delay: 0 }), requests);
  t.mock.method(globalThis, 'fetch', async (url, init) => meshy(url, init));
  app.add([{ id: '3d', type: 'text', position: { x: 400, y: 0 }, data: { text: '', task: 'model3d', modeler: 'meshy' } }], [{ id: 'i3d', source: 'i', target: '3d' }]);
  const start = async nodeId => { requests.length = 0; const started = await boardRoom.startNano({ nodeId, requester: lead, siteOrigin: site }); assert.ok(started.run, started.error); await app.settle(); return started.run.id; };
  const outputs = runId => readCloudGraph(boardRoom.document).nodes.filter(node => node.data.runId === runId);
  const body = route => requests.find(request => request.path === `/openapi/v2/${route}`)?.body;
  const [base] = outputs(await start('3d'));
  const tool = (id, data) => app.add([{ id, type: 'text', position: { x: 900, y: 0 }, data: { text: '', task: 'meshyTool', ...data } }], [{ id: `${id}-in`, source: base.id, target: id }]);
  tool('uv', { meshyOp: 'uv' });
  const [unwrapped] = outputs(await start('uv'));
  assert.deepEqual(body('uv-unwrap'), { input_task_id: base.data.meshyTask.id }); assert.equal(unwrapped.data.meshyTask.kind, 'uv-unwrap'); assert.equal(unwrapped.data.usd, .1);
  tool('split', { meshyOp: 'split' });
  const splitRun = await start('split'), parts = outputs(splitRun);
  assert.deepEqual(body('print/split'), { input_task_id: base.data.meshyTask.id, mode: 'auto', keep_texture: true, layout: 'assembled', target_formats: ['glb'] });
  assert.deepEqual(parts.map(node => node.data.name.split(' ').at(-1)).sort(), ['Arm', 'Body']); assert.deepEqual(parts.map(node => node.data.toolSettings.part).sort(), [1, 2]);
  assert.equal(boardRoom.document.getMap('runs').get(splitRun).outputCount, 2);
  tool('repair', { meshyOp: 'repair', toolPrintHeight: 80 });
  const [repaired] = outputs(await start('repair'));
  assert.deepEqual(body('print/repair'), { input_task_id: base.data.meshyTask.id, printer_type: 'fdm', intended_print_height_mm: 80 }); assert.equal(repaired.data.toolSettings.report, '12% → 1%');
  tool('check', { meshyOp: 'analyze' });
  const checkRun = await start('check'), check = boardRoom.document.getMap('runs').get(checkRun);
  assert.equal(check.status, 'completed'); assert.equal(outputs(checkRun).length, 0);
  assert.deepEqual(check.report, { status: 'warning', errors: 0, warnings: 1, watertight: true, holes: 0, thin: .02, size: [40, 31, 60] });
  app.add([{ id: 'relief', type: 'text', position: { x: 900, y: 600 }, data: { text: '', task: 'meshyTool', meshyOp: 'relief' } }], [{ id: 'i-relief', source: 'i', target: 'relief' }]);
  const [relief] = outputs(await start('relief'));
  assert.match(body('relief').image_url, /\/api\/video-inputs\/.*\.png\?token=/); assert.equal(relief.data.usd, .4); assert.equal(relief.data.source.nodeId, 'i');
  const kinds = Object.fromEntries(directory.spending(lead.email).daily.map(row => [row.kind, Math.round(row.usd * 100) / 100]));
  assert.deepEqual({ uvunwrap: kinds.uvunwrap, print3d: kinds.print3d, relief: kinds.relief }, { uvunwrap: .1, print3d: .4, relief: .4 });
  // Convert as a download: streamed back, stored nowhere, 1 credit on the Meshy key.
  const cookie = await app.cookie(lead.email), files = app.files.size;
  const { default: worker } = await import('../cloud/worker.mjs'), convert = format => worker.fetch(new Request(`http://localhost:8787/api/boards/${board.id}/meshy-convert`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ nodeId: base.id, format }) }), app.env);
  const converted = await convert('stl');
  assert.equal(converted.status, 200, await converted.clone().text()); assert.equal(await converted.text(), 'fake model.stl'); assert.match(converted.headers.get('Content-Disposition'), /\.stl"$/);
  assert.deepEqual(body('convert'), { input_task_id: base.data.meshyTask.id, target_formats: ['stl'] }); assert.equal(app.files.size, files);
  assert.equal(Math.round(Object.fromEntries(directory.spending(lead.email).daily.map(row => [row.kind, row.usd])).convert3d * 100) / 100, .02);
  assert.equal((await convert('exe')).status, 400);
  // An account out of credits: the person reads that it does not work now, the owner hears why.
  const told = []; t.mock.method(directory, 'reportProblem', async problem => { told.push([problem.kind, problem.error]); }); t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: 'insufficient_credits', message: 'Not enough credits.' }, { status: 402 }));
  const broke = await convert('stl');
  assert.deepEqual([broke.status, (await broke.json()).error], [502, unavailable]); assert.deepEqual(told, [['billing', meshyMessages.credits]]);
});

test('a rig keeps every clip Meshy makes under its name, and leaves out one it could not make', async () => {
  const handler = fakeMeshyHandler({ delay: 0, rigClips: ({ glb, spin, fbx }) => ({ walking_glb_url: spin, walking_fbx_url: fbx, walking_armature_glb_url: glb, running_glb_url: '', running_fbx_url: '', running_armature_glb_url: '', jumping_jacks_glb_url: spin }) });
  const made = await runMeshyTool({ env: { MESHY_API_KEY: 'k', MESHY_ENDPOINT: origin, SESSION_SECRET: 'secret' }, resolved: resolve({ meshyOp: 'rig' }), siteOrigin: site, signal: new AbortController().signal,
    started() {}, onQueued() {}, onCost() {}, fetcher: stand(handler) });
  assert.equal(made.outputs.length, 1); assert.equal(made.outputs[0].suffix, ' Rigged');
  assert.deepEqual(made.outputs[0].clips.map(clip => [clip.name, /spin\.glb/.test(clip.url), !!clip.fbx]), [['Walk', true, true], ['Jumping jacks', true, false]]);
  assert.equal(meshyClipName('running'), 'Run'); assert.equal(meshyClipName('x'.repeat(60)).length, 40);
});

test('MCP folds an older rig’s Walk and Run cards into its rigged card', () => {
  const boardId = '11111111-1111-1111-1111-111111111111', task = { id: 'rig-1', at: 1, kind: 'rig' }, settings = { op: 'rig', body: 'quadruped', skeleton: 'mixamo', fingers: false };
  const asset = n => `${String(n).repeat(8)}-1111-1111-1111-111111111111.glb`, fbxOf = n => `${String(n).repeat(8)}-2222-2222-2222-222222222222.fbx`;
  const card = (id, name, n, extra = {}) => ({ id, type: 'model', position: { x: 0, y: n * 420 }, data: { asset: asset(n), fbx: fbxOf(n), name, meshyTask: task, toolSettings: settings, ...extra } });
  const graph = { nodes: [
    tool({ meshyOp: 'rig' }), card('r', 'Dog 3D Rigged', 3), card('w', 'Dog 3D Walk', 4, { animated: true }), card('u', 'Dog 3D Run', 5, { animated: true }),
    card('x', 'Other 3D Walk', 6, { animated: true, meshyTask: { ...task, id: 'rig-2' } }),
    { id: 'retopo', type: 'text', position: { x: 800, y: 0 }, data: { text: '', task: 'retopo' } },
    card('later', 'Dog 3D Walk Animated', 7, { animated: true, meshyTask: { id: 'a', at: 1, kind: 'animate' }, meshyRig: task, toolSettings: { op: 'animate', actions: [1] }, source: { nodeId: 'w', name: 'Dog 3D Walk' } }),
  ], edges: [{ id: 'e1', source: 'tool', target: 'r' }, { id: 'e2', source: 'tool', target: 'w' }, { id: 'e3', source: 'tool', target: 'u' }, { id: 'e4', source: 'w', target: 'retopo' }],
  groups: [{ id: 'g', name: 'Group 1', nodeIds: ['r', 'w', 'u'], collapsed: false }], runs: [] };
  validateGraph(graph);
  const run = args => { const definition = toolByName.get('merge_model_clips'), input = { boardId, ...args }; checkArgs(input, definition.inputSchema); return runBoardTool(definition, { graph, args: input, prepared: {}, templates: [], revision: 'test' }); };
  const { result, graph: merged } = run({ nodeId: 'r', clipIds: ['w', 'u'] });
  validateGraph(merged);
  assert.deepEqual(result, { nodeId: 'r', clips: ['Walk', 'Run'], deleted: 2 });
  const rig = merged.nodes.find(node => node.id === 'r');
  assert.deepEqual(rig.data.clips, [{ name: 'Walk', asset: asset(4), fbx: fbxOf(4) }, { name: 'Run', asset: asset(5), fbx: fbxOf(5) }]);
  assert.deepEqual(imageAssets(rig), [asset(3), fbxOf(3), asset(4), fbxOf(4), asset(5), fbxOf(5)]);
  assert.deepEqual(merged.nodes.map(node => node.id).filter(id => ['w', 'u'].includes(id)), []);
  assert.deepEqual(merged.edges.map(edge => [edge.id, edge.source, edge.target]), [['e1', 'tool', 'r'], ['e4', 'r', 'retopo']]);
  assert.deepEqual(merged.groups[0].nodeIds, ['r']);
  assert.equal(merged.nodes.find(node => node.id === 'later').data.source.nodeId, 'r');
  // Only the rigged card takes clips, only its own rig’s, and never the same name twice.
  assert.throws(() => run({ nodeId: 'w', clipIds: ['u'] }), /rigged/);
  assert.throws(() => run({ nodeId: 'r', clipIds: ['x'] }), /not a clip from this rig/);
  assert.throws(() => run({ nodeId: 'r', clipIds: ['r'] }), /own clips/);
  assert.throws(() => runBoardTool(toolByName.get('merge_model_clips'), { graph: merged, args: { boardId, nodeId: 'r', clipIds: ['later'] }, prepared: {}, templates: [], revision: 'test' }), /not a clip from this rig/);
});
