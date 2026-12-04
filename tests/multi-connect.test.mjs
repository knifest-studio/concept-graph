import test from 'node:test';
import assert from 'node:assert/strict';
import { accepts, connectionPlan, inputLimits, readingOrder } from '../src/multi-connect.mjs';
import { nameImageConnections } from '../graph.mjs';

const image = (id, extra = {}) => ({ id, type: 'image', position: { x: 0, y: 0 }, data: { asset: `${id}.png`, ...extra } });
const prompt = (id, data = {}) => ({ id, type: 'text', position: { x: 0, y: 0 }, data: { text: '', ...data } });
const edge = (source, target) => ({ id: `${source}-${target}`, source, target });
const images = count => Array.from({ length: count }, (_, index) => image(`i${index + 1}`));

test('selected inputs connect in reading order: rows top to bottom, each row left to right', () => {
  const box = (id, x, y, height = 100) => ({ id, x, y, width: 100, height });
  // A 2 × 2 grid whose second column sits a little lower still reads row by row.
  assert.deepEqual(readingOrder([box('d', 200, 230), box('a', 0, 0), box('c', 0, 200), box('b', 200, 30)]), ['a', 'b', 'c', 'd']);
  // A box whose middle is below the first box of the row starts a new row.
  assert.deepEqual(readingOrder([box('low', 0, 60), box('top', 300, 0)]), ['top', 'low']);
  assert.deepEqual(readingOrder([box('right', 300, 10), box('left', 0, 0)]), ['left', 'right']);
});

test('a port takes what one dragged connection may bring', () => {
  const video = prompt('v', { task: 'video' }), retopo = prompt('r', { task: 'retopo' }), plain = prompt('p');
  assert.equal(accepts(image('i'), plain), true);
  assert.equal(accepts(prompt('t'), plain), true);
  assert.equal(accepts({ id: 'c', type: 'video', data: {} }, plain), false);
  assert.equal(accepts({ id: 'c', type: 'video', data: {} }, video), true);
  assert.equal(accepts({ id: 'm', type: 'model', data: {} }, retopo), true);
  assert.equal(accepts(image('i'), retopo), false);
  assert.equal(accepts(image('i'), image('j')), false);
  assert.equal(accepts(plain, plain), false);
});

test('a batch skips images already connected and keeps the given order', () => {
  const target = prompt('p'), nodes = [...images(4), target];
  const plan = connectionPlan({ nodes, edges: [edge('i2', 'p')] }, ['i3', 'i1', 'i2', 'i4'], target);
  assert.deepEqual(plan.sources, ['i3', 'i1', 'i4']);
  assert.equal(plan.connected, 1);
  assert.equal(plan.full, 0);
});

test('image processors accept image nodes and reject text, including prompts with embedded references', () => {
  const reference = image('picture'), text = prompt('p', { text: 'a knight', template: { assets: ['ref.png'] } });
  for (const task of ['pose', 'controlnet', 'extract', 'split', 'upscale', 'model3d']) {
    const target = prompt('target', { task }), plan = connectionPlan({ nodes: [target, text, reference], edges: [] }, ['p', 'picture'], target);
    assert.deepEqual(plan.sources, ['picture'], task);
    assert.match(plan.problem, /images only/, task);
  }
});

test('generated results can be connected independently of their processing nodes', () => {
  for (const target of [prompt('p'), prompt('v', { task: 'video' }), prompt('d', { task: 'describe' })]) {
    assert.equal(accepts(prompt('result', { text: 'a knight', runId: 'describe-run' }), target), true);
    assert.equal(accepts(prompt('focus', { text: 'describe the pose', task: 'describe' }), target), false);
    for (const task of ['pose', 'split', 'upscale', 'retopo', 'model3d']) {
      assert.equal(accepts(prompt('processor', { task }), target), false, task);
    }
    assert.equal(accepts(prompt('empty'), target), true);
  }
});

test('a 3D node takes at most four images, counting the ones it has', () => {
  const target = prompt('m', { task: 'model3d' }), nodes = [...images(6), target];
  const plan = connectionPlan({ nodes, edges: [edge('i1', 'm')] }, ['i2', 'i3', 'i4', 'i5', 'i6'], target);
  assert.deepEqual(plan.sources, ['i2', 'i3', 'i4']);
  assert.equal(plan.full, 2);
  assert.equal(plan.max, 4);
  assert.equal(plan.kind, 'image');
});

test('Split and Extract stop at ten images, Upscale at four', () => {
  for (const [task, max] of [['split', 10], ['extract', 10], ['upscale', 4]]) {
    const target = prompt('n', { task }), nodes = [...images(12), target];
    const plan = connectionPlan({ nodes, edges: [] }, nodes.slice(0, 12).map(node => node.id), target);
    assert.equal(plan.sources.length, max, task);
    assert.equal(plan.full, 12 - max, task);
  }
});

test('a prompt counts references as its run sends them', () => {
  // Nano Banana takes 14: a masked image counts twice, a custom node's own references count too.
  const target = prompt('p', { generator: 'nano-banana', template: { assets: ['t1.png', 't2.png'] } });
  const masked = image('masked', { mask: { base: 'b.png', marked: 'm.png', source: 'masked.png' } });
  const nodes = [...images(12), masked, target];
  const plan = connectionPlan({ nodes, edges: [edge('masked', 'p')] }, nodes.slice(0, 12).map(node => node.id), target);
  assert.equal(plan.sources.length, 10);
  assert.equal(plan.full, 2);
  assert.equal(plan.max, 14);
  // GPT Image sends a masked image once and takes 16.
  assert.equal(inputLimits(prompt('g', { generator: 'gpt-image' }))[0].cost(masked), 1);
  assert.equal(inputLimits(prompt('g', { generator: 'gpt-image' }))[0].max, 16);
  // Codex takes 10.
  assert.equal(inputLimits(prompt('c'))[0].max, 10);
});

test('images a prompt leads to would loop and are left out', () => {
  const target = prompt('p'), result = image('result', { runId: 'run' }), nodes = [...images(2), result, target];
  const plan = connectionPlan({ nodes, edges: [edge('p', 'result')] }, ['i1', 'result', 'i2'], target);
  assert.deepEqual(plan.sources, ['i1', 'i2']);
  assert.equal(plan.loop, 1);
});

test('a Video node takes images and videos; other kinds are refused without a limit notice', () => {
  const target = prompt('v', { task: 'video', videoModel: 'minimax' }), clip = { id: 'clip', type: 'video', position: { x: 0, y: 0 }, data: {} };
  const model = { id: 'model', type: 'model', position: { x: 0, y: 0 }, data: {} };
  const plan = connectionPlan({ nodes: [...images(2), clip, model, target], edges: [] }, ['i1', 'clip', 'model', 'i2'], target);
  assert.deepEqual(plan.sources, ['i1', 'clip', 'i2']);
  assert.equal(plan.refused, 1);
  assert.equal(plan.full, 0);
});

test('Retopology takes up to four 3D models and nothing else', () => {
  const target = prompt('r', { task: 'retopo' }), models = Array.from({ length: 5 }, (_, index) => ({ id: `m${index}`, type: 'model', position: { x: 0, y: 0 }, data: {} }));
  const plan = connectionPlan({ nodes: [...models, image('i'), target], edges: [] }, ['i', ...models.map(model => model.id)], target);
  assert.deepEqual(plan.sources, ['m0', 'm1', 'm2', 'm3']);
  assert.equal(plan.refused, 1);
  assert.equal(plan.full, 1);
  assert.equal(plan.kind, 'model');
});

test('images dragged together into a Video node take Start, End, then Reference in reading order', () => {
  const target = prompt('v', { task: 'video', videoModel: 'minimax' }), nodes = [...images(3), target];
  const plan = connectionPlan({ nodes, edges: [] }, ['i2', 'i1', 'i3'], target);
  const added = plan.sources.map(source => edge(source, 'v'));
  const roles = nameImageConnections(nodes, [], added).find(node => node.id === 'v').data.videoRoles;
  assert.deepEqual(roles, { i2: 'start', i1: 'end', i3: 'reference' });
});
