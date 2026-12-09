import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEdges } from '../src/history.mjs';

test('a GPT Image prompt has one input dot like any prompt, and an image once wired to its Main image port draws to it', () => {
  // Until Nov 27 2026 such a prompt had a second dot, Main image; boards still store which image was wired there.
  const prompt = { id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: 'Edit', generator: 'gpt-image', mainImage: 'i' } };
  const image = { id: 'i', type: 'image', position: { x: 400, y: 0 }, data: {} }, edge = { id: 'ip', source: 'i', target: 'p' }, cache = createViewCache();
  let view = canvasView([prompt, image], [edge], [], cache);
  assert.equal(view.edges[0].targetHandle, undefined); assert.deepEqual(cleanEdges(view.edges), [edge]);
  for (const collapsed of [false, true]) {
    const gpt = nodeHandles({ ...prompt, data: { ...prompt.data, collapsed } }, { width: 72, height: 72 });
    assert.deepEqual(gpt.filter(handle => handle.type === 'target').map(handle => handle.id), [null]);
    assert.deepEqual(gpt, nodeHandles({ ...prompt, data: { text: 'Edit', generator: 'nano-banana', collapsed } }, { width: 72, height: 72 }));
  }
  view = canvasView([prompt, image], [edge], [{ id: 'g', name: 'Folded', nodeIds: ['p'], collapsed: true }], cache);
  assert.equal(view.edges[0].target, 'g'); assert.equal(view.edges[0].targetHandle, undefined);
});
import { boardExtent, slideshowState, steppedSlide, slideshowOf, frameBox, foldedShift, cleanGroups, canvasView, createViewCache, visibleTitles, lodHandleProps, estimatedSize, nodeHandles, alignNodes, alignSelection, moveGroup, groupBounds, pruneGroups, connectionColor, freshOutputNodes, mergeAddedGroups, preserveFreshOutputGroups, preserveRemoteImageCaptions, mergeRemoteImageCaptions, boxTouches, boxSelection, reselect, selectionBounds } from '../src/canvas.mjs';

test('server result placement clears the same multiline prompt bounds the canvas draws', () => {
  const source = { id: 'source', type: 'text', position: { x: 0, y: 0 }, data: { text: 'A bird' } };
  const prompt = { id: 'prompt', type: 'text', position: { x: 390, y: -300 }, data: { text: 'A long prompt. '.repeat(150) } };
  const output = { id: 'output', type: 'image', position: { x: 0, y: 0 }, data: {} };
  positionRunOutput(output, { nodes: [source, prompt], edges: [], groups: [] }, { id: 'run', nodeId: 'source', outputIds: [] });
  const size = estimatedSize(prompt);
  assert.equal(size.height, 310);
  // The long prompt reaches down beside the source, so its result goes under it (caption included), never above the source.
  assert.ok(output.position.y >= source.position.y);
  assert.ok(output.position.x >= prompt.position.x + size.width || output.position.y - 24 >= prompt.position.y + size.height);
});

test('undo preserves only a subsequently merged generation caption, without undoing manual edits', () => {
  const image = caption => ({ id: 'image', type: 'image', data: { runId: 'run', ...(caption === undefined ? {} : { caption }) } });
  const snapshot = [image(undefined)], merged = mergeRemoteImageCaptions(snapshot, [image('Front view')], snapshot);
  assert.notEqual(merged[0], snapshot[0]);
  const changes = new Map([['image', { version: 2, before: undefined, after: 'Front view' }]]);
  const restore = (nodes, current, version = 1) => preserveRemoteImageCaptions(nodes, current, changes, version);
  assert.equal(restore(snapshot, merged)[0].data.caption, 'Front view');
  assert.equal(restore(snapshot, merged, 2)[0].data.caption, undefined);
  assert.equal(restore(snapshot, [image('')])[0].data.caption, undefined);
  assert.equal(restore(snapshot, [image('My caption')])[0].data.caption, undefined);
  assert.equal(restore([image('Earlier caption')], merged)[0].data.caption, 'Earlier caption');
  assert.equal(restore(snapshot, [])[0].data.caption, undefined);
  const localEdit = image('Locally edited');
  assert.equal(mergeRemoteImageCaptions([localEdit], [image('Front view')], snapshot)[0], localEdit);
  assert.equal(preserveRemoteImageCaptions(snapshot, [localEdit], new Map(), 1)[0].data.caption, undefined);
});
import { validateGraph, collectInputs, groupRunOutputs, commitGraph, captionHeight } from '../graph.mjs';
import { positionRunOutput } from '../src/output-placement.mjs';

const text = (id, x, y) => ({ id, type: 'text', position: { x, y }, data: { text: id }, measured: { width: 310, height: 170 } });
const image = (id, x, y) => ({ id, type: 'image', position: { x, y }, data: { asset: '12345678-1234-1234-1234-123456789abc.png' }, measured: { width: 310, height: 620 } });
const edge = (source, target) => ({ id: `${source}-${target}`, source, target });
const group = (nodeIds, collapsed = true) => ({ id: 'group', name: 'Group 1', nodeIds, collapsed });

test('folding preserves generation inputs and routes visible connections through the group', () => {
  const nodes = [text('a', 0, 0), image('b', 400, 0), text('c', 800, 0)];
  const edges = [edge('a', 'b'), edge('b', 'c')], groups = [group(['a', 'b'])];
  const before = structuredClone({ nodes, edges, groups });
  const folded = canvasView(nodes, edges, groups);
  assert.ok(folded.nodes.find(node => node.id === 'a').hidden);
  assert.ok(folded.edges[0].hidden);
  assert.equal(folded.edges[1].source, 'group');
  assert.equal(folded.edges[1].target, 'c');
  assert.equal(folded.edges[1].style.stroke, 'var(--purple)');
  assert.equal(connectionColor('text'), 'var(--blue)');
  assert.deepEqual(collectInputs({ nodes, edges, groups }, 'c'), collectInputs({ nodes, edges }, 'c'));
  assert.deepEqual({ nodes, edges, groups }, before);
  const expanded = canvasView(nodes, edges, [{ ...groups[0], collapsed: false }]);
  assert.ok(expanded.nodes.filter(node => node.type !== 'group').every(node => !node.hidden));
  assert.deepEqual(expanded.edges.map(({ source, target }) => ({ source, target })), edges.map(({ source, target }) => ({ source, target })));
});

test('moving or aligning groups preserves member offsets, content and edges without overlaps', () => {
  const nodes = [text('a', 90, 50), image('b', 480, 60), text('c', 300, 10), image('d', 80, 20)];
  const edges = [edge('a', 'b'), edge('b', 'c'), edge('d', 'c')];
  for (const collapsed of [false, true]) {
    const groups = [group(['a', 'b'], collapsed)];
    const moved = moveGroup(nodes, groups[0], { x: 200, y: 300 });
    assert.equal(moved[1].position.x - moved[0].position.x, 390);
    assert.equal(moved[1].position.y - moved[0].position.y, 10);
    assert.deepEqual(moved[2], nodes[2]);
    const aligned = alignNodes(nodes, edges, groups);
    assert.equal(aligned[1].position.x - aligned[0].position.x, 390);
    assert.equal(aligned[1].position.y - aligned[0].position.y, 10);
    assert.deepEqual(aligned.map(node => node.data), nodes.map(node => node.data));
    const view = canvasView(aligned, edges, groups).nodes.filter(node => !node.hidden && !groups[0].nodeIds.includes(node.id));
    const rects = view.map(node => ({ ...node.position, ...(node.type === 'group' ? node.style : node.measured) }));
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
    }
    assert.deepEqual(alignNodes(aligned, edges, groups), aligned);
  }
});

test('grouped display cycles remain finite; removing members never removes surviving nodes', () => {
  const nodes = [text('a', 0, 0), image('b', 300, 0), text('c', 600, 0)];
  const groups = [group(['a', 'c'])], edges = [edge('a', 'b'), edge('b', 'c')];
  const aligned = alignNodes(nodes, edges, groups);
  assert.ok(aligned.every(node => Number.isFinite(node.position.x) && Number.isFinite(node.position.y)));
  assert.deepEqual(pruneGroups(groups, [nodes[0]]), [group(['a'])]);
  assert.deepEqual(pruneGroups(groups, []), []);
  assert.equal(groupBounds(groups[0], nodes).x, -24);
});

test('group bounds make room above every expanded image without changing their positions or connections', () => {
  const node = image('a', 100, 200), groups = [group(['a'], false)];
  const plain = groupBounds(groups[0], [node]);
  const captioned = { ...node, data: { ...node.data, caption: 'Front view' } };
  const withCaption = groupBounds(groups[0], [captioned]);
  assert.equal(plain.y, node.position.y - 24 - 48);
  assert.deepEqual(withCaption, plain);
  assert.equal(withCaption.y + withCaption.height, plain.y + plain.height);
  assert.deepEqual(canvasView([captioned], [], groups).nodes.find(n => n.id === 'a').position, node.position);
});

test('new remote generation groups respect local grouping, deletion, and ungrouping', () => {
  const nodes = ['a', 'b', 'c', 'd'].map((id, i) => image(id, i * 320, 0));
  const remote = [{ id: 'new', name: 'Generation', nodeIds: ['a', 'b', 'c'], collapsed: false }];
  assert.deepEqual(mergeAddedGroups([], remote, [], nodes), remote);
  const local = [{ id: 'manual', name: 'Manual', nodeIds: ['a', 'd'], collapsed: false }];
  assert.deepEqual(mergeAddedGroups(local, remote, [], nodes).map(g => g.nodeIds), [['a', 'd'], ['b', 'c']]);
  assert.deepEqual(mergeAddedGroups(local, remote, [], nodes.filter(n => n.id !== 'c')), local);
  assert.deepEqual(mergeAddedGroups([], remote, remote, nodes), []);
});

test('generation groups contain only existing, ungrouped outputs and ignore single images', () => {
  const nodes = ['a', 'b', 'c', 'other'].map((id, i) => image(id, i * 320, 0));
  const graph = { revision: 1, nodes, groups: [{ id: 'manual', name: 'Group 1', nodeIds: ['a', 'other'], collapsed: false }] };
  assert.equal(groupRunOutputs(graph, { outputIds: ['a', 'missing', 'b'] }), false);
  assert.equal(groupRunOutputs(graph, { outputIds: ['a', 'missing', 'b', 'c'] }), true);
  assert.equal(graph.revision, 2);
  assert.equal(graph.groups[1].name, 'Group 2');
  assert.deepEqual(graph.groups[1].nodeIds, ['b', 'c']);
  assert.equal(groupRunOutputs(graph, { outputIds: ['a', 'b', 'c'] }), false);
});

test('a save returns its assigned revision even when generation changes the graph during persistence', async () => {
  const graph = { revision: 3, nodes: [], edges: [], groups: [], viewport: { x: 0, y: 0, zoom: 1 } };
  let finish;
  const saving = commitGraph(graph, { nodes: [], edges: [], groups: [] }, () => new Promise(resolve => { finish = resolve; }));
  assert.equal(graph.revision, 4);
  graph.revision++;
  finish();
  assert.equal(await saving, 4);
  assert.equal(graph.revision, 5);
});

test('first output chooses nearby free columns clear of existing content and group frames', () => {
  const prompt = { id: 'prompt', type: 'text', position: { x: 10, y: 0 }, data: { text: '' } }, run = { id: 'run', nodeId: 'prompt', outputIds: [] };
  const output = image('out', 0, 0);
  const graph = { nodes: [prompt, image('a', 400, 200), image('b', 800, 900)], edges: [], groups: [] };
  positionRunOutput(output, graph, run);
  assert.deepEqual(output.position, { x: 734, y: 0 });
  const grouped = image('next', 0, 0);
  graph.groups = [{ id: 'group', name: 'Group', nodeIds: ['a', 'b'], collapsed: false }];
  positionRunOutput(grouped, graph, run);
  assert.deepEqual(grouped.position, { x: 1158, y: 0 });
  const nearby = image('nearby', 0, 0);
  positionRunOutput(nearby, { nodes: [prompt, image('far', 400, 1000000)], edges: [], groups: [] }, run);
  assert.deepEqual(nearby.position, { x: 400, y: 0 });
});

test('undo retains the group of outputs that arrived after its snapshot', () => {
  const nodes = ['a', 'b', 'c'].map((id, i) => image(id, i * 320, 0));
  const current = [{ id: 'new', name: 'Generation', nodeIds: ['a', 'b', 'c'], collapsed: false }];
  assert.deepEqual(preserveFreshOutputGroups([], current, nodes, [nodes[1], nodes[2]]), current);
  const oldGroup = [{ id: 'manual', name: 'Manual', nodeIds: ['a'], collapsed: false }];
  assert.deepEqual(preserveFreshOutputGroups(oldGroup, current, nodes, [nodes[1], nodes[2]]).map(g => g.nodeIds), [['a'], ['b', 'c']]);
  assert.deepEqual(preserveFreshOutputGroups([], current, nodes, []), []);
  assert.deepEqual(preserveFreshOutputGroups([], current, nodes, [], new Set(['new'])), current);
});

test('undo preserves generated outputs created in the same millisecond as a checkpoint', () => {
  const capturedAt = '2026-11-01T10:00:00.000Z';
  const existing = image('existing', 0, 0), same = image('same-ms', 0, 0), newer = image('newer', 0, 0), older = image('older', 0, 0);
  existing.data = { ...existing.data, runId: 'run', createdAt: capturedAt };
  same.data = { ...same.data, runId: 'run', createdAt: capturedAt };
  newer.data = { ...newer.data, runId: 'run', createdAt: '2026-11-01T10:00:00.001Z' };
  older.data = { ...older.data, runId: 'run', createdAt: '2026-11-01T09:59:59.999Z' };
  assert.deepEqual(freshOutputNodes([existing, same, newer, older], { nodes: [existing], capturedAt }).map(node => node.id), ['same-ms', 'newer']);
});

test('saved groups reject missing, duplicate, nested and multiply grouped nodes', () => {
  const nodes = [text('a', 0, 0), text('b', 0, 0)], graph = { nodes, edges: [] };
  assert.equal(validateGraph({ ...graph, groups: [group(['a', 'b'])] }).groups.length, 1);
  for (const groups of [[group(['missing'])], [group(['a', 'a'])], [group(['group'])], [group(['a']), { ...group(['a']), id: 'other' }]]) {
    assert.throws(() => validateGraph({ ...graph, groups }), /group/);
  }
});

const assertSeparated = nodes => {
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j];
    assert.ok(a.position.x + a.measured.width <= b.position.x || b.position.x + b.measured.width <= a.position.x
      || a.position.y + a.measured.height <= b.position.y || b.position.y + b.measured.height <= a.position.y, `${a.id} overlaps ${b.id}`);
  }
};
const assertCentered = (nodes, parent, children) => {
  const byId = new Map(nodes.map(node => [node.id, node])), p = byId.get(parent), targets = children.map(id => byId.get(id));
  const center = (Math.min(...targets.map(n => n.position.y)) + Math.max(...targets.map(n => n.position.y + n.measured.height))) / 2;
  assert.equal(p.position.y + p.measured.height / 2, center, `${parent} must sit halfway down its children`);
};

test('left-to-right alignment centers parents against children of different heights at every generation', () => {
  const nodes = [text('root', 400, 500), image('a', 10, 20), text('b', 0, 0), image('c', 20, 20),
    text('a1', 70, 90), image('b1', 0, 0), text('b2', 0, 0), text('separate', 20, 30)];
  const edges = [edge('root', 'a'), edge('root', 'b'), edge('root', 'c'), edge('a', 'a1'), edge('b', 'b1'), edge('b', 'b2')];
  const before = structuredClone({ nodes, edges }), result = alignNodes(nodes, edges, []);
  assertCentered(result, 'root', ['a', 'b', 'c']);
  assertCentered(result, 'a', ['a1']);
  assertCentered(result, 'b', ['b1', 'b2']);
  for (const e of edges) {
    const from = result.find(n => n.id === e.source), to = result.find(n => n.id === e.target);
    assert.ok(from.position.x + from.measured.width < to.position.x);
  }
  assertSeparated(result);
  assert.deepEqual({ nodes, edges }, before);
  assert.deepEqual(alignNodes(result, edges, []), result);
});

test('shared references and skipped generations keep every node once, remain separated and center the root', () => {
  const nodes = [text('root', 0, 0), image('reference', 0, 0), text('a', 0, 0), text('b', 0, 0), image('out', 0, 0)];
  const edges = [edge('root', 'reference'), edge('root', 'a'), edge('root', 'b'), edge('reference', 'a'), edge('reference', 'b'), edge('a', 'out'), edge('b', 'out')];
  const result = alignNodes(nodes, edges, []);
  assertCentered(result, 'root', ['reference', 'a', 'b']);
  assertCentered(result, 'reference', ['a', 'b']);
  assertSeparated(result);
  assert.deepEqual(result.map(n => n.id), nodes.map(n => n.id));
  assert.deepEqual(result.map(n => n.data), nodes.map(n => n.data));
  assert.deepEqual(alignNodes(result, edges, []), result);
  for (const e of edges) assert.ok(result.find(n => n.id === e.source).position.x < result.find(n => n.id === e.target).position.x);
  assert.deepEqual(alignNodes([], [], []), []);
});

test('branches stay next to their parents; age orders only sibling branches and separate trees', () => {
  const dated = (id, day) => ({ ...text(id, 0, 0), data: { text: id, createdAt: `2026-01-${String(day).padStart(2, '0')}T00:00:00.000Z` } });
  const nodes = [dated('new-root', 9), dated('new-child', 8), dated('old-child', 2), dated('old-root', 1), dated('middle-child', 4)];
  const edges = [edge('new-root', 'old-child'), edge('old-root', 'new-child'), edge('old-root', 'middle-child')];
  const result = alignNodes(nodes, edges, []), byId = new Map(result.map(node => [node.id, node]));
  assert.ok(byId.get('old-root').position.y < byId.get('new-root').position.y);
  assert.ok(byId.get('middle-child').position.y < byId.get('new-child').position.y);
  // old-child belongs to the newer tree, so structure keeps it below old-root's branch despite its age.
  assert.ok(byId.get('new-child').position.y < byId.get('old-child').position.y);
  for (const item of edges) assert.ok(byId.get(item.source).position.x < byId.get(item.target).position.x);
  assertSeparated(result); assert.deepEqual(alignNodes(result, edges, []), result);
  const legacy = [text('z', 0, 300), text('a', 0, 0), text('m', 0, -200)];
  const fallback = alignNodes(legacy, [], []);
  assert.ok(fallback[0].position.y < fallback[1].position.y && fallback[1].position.y < fallback[2].position.y);
});

test('group chronology uses its oldest member while preserving internal offsets in both states', () => {
  const nodes = [text('new', 0, 0), text('member-new', 400, 50), text('member-old', 400, 250)];
  ['2026-02-01', '2026-01-20', '2026-01-01'].forEach((date, i) => { nodes[i].data.createdAt = `${date}T00:00:00.000Z`; });
  for (const collapsed of [false, true]) {
    const groups = [group(['member-new', 'member-old'], collapsed)], result = alignNodes(nodes, [], groups);
    const bounds = groupBounds(groups[0], result);
    assert.ok(bounds.y < result[0].position.y);
    assert.equal(result[2].position.y - result[1].position.y, 200);
    assert.deepEqual(alignNodes(result, [], groups), result);
  }
});

test('undo treats freshly dated image duplicates as local edits and preserves only real generated output IDs', () => {
  const createdAt = '2026-01-01T00:00:01.000Z';
  const nodes = ['output', 'duplicate'].map(id => ({ id, type: 'image', data: { runId: 'run', createdAt } }));
  assert.deepEqual(freshOutputNodes(nodes, { nodes: [], capturedAt: '2026-01-01T00:00:00.000Z' }, [{ id: 'run', outputIds: ['output'] }]).map(node => node.id), ['output']);
});

test('an uploaded reference sits in the column just before the prompt that first uses it, beside it', () => {
  const nodes = [text('wolf', 0, 0), image('model', 0, 0), text('style', 0, 0), image('styled', 0, 0), text('mix', 0, 0), image('reference', 0, 0), image('early', 0, 0), text('first', 0, 0)];
  const edges = [edge('wolf', 'model'), edge('model', 'style'), edge('style', 'styled'), edge('styled', 'mix'), edge('reference', 'mix'), edge('early', 'first')];
  const result = alignNodes(nodes, edges, []), byId = new Map(result.map(node => [node.id, node]));
  // mix is in column 4, so the reference moves to column 3 next to styled instead of column 0.
  assert.equal(byId.get('reference').position.x, byId.get('styled').position.x);
  assert.ok(byId.get('reference').position.x < byId.get('mix').position.x);
  const center = id => byId.get(id).position.y + (byId.get(id).measured.height / 2);
  assert.ok(Math.abs(center('reference') - center('mix')) < 700);
  // A source already right before its consumer stays in column 0, and the main chain keeps its parent links.
  assert.equal(byId.get('early').position.x, byId.get('wolf').position.x);
  assert.ok(byId.get('styled').position.x < byId.get('mix').position.x);
  assertSeparated(result); assert.deepEqual(alignNodes(result, edges, []), result);
});

test('a prompt made only from a moved reference follows it instead of pulling it back to column 0', () => {
  const nodes = [text('wolf', 0, 0), image('model', 0, 0), text('style', 0, 0), image('styled', 0, 0), text('mix', 0, 0), image('reference', 0, 0), text('own', 0, 0)];
  const edges = [edge('wolf', 'model'), edge('model', 'style'), edge('style', 'styled'), edge('styled', 'mix'), edge('reference', 'mix'), edge('reference', 'own')];
  const result = alignNodes(nodes, edges, []), byId = new Map(result.map(node => [node.id, node]));
  assert.equal(byId.get('reference').position.x, byId.get('styled').position.x);
  assert.equal(byId.get('own').position.x, byId.get('mix').position.x);
  // The reference sits between the two prompts it feeds.
  const center = id => byId.get(id).position.y + byId.get(id).measured.height / 2;
  const [low, high] = [center('mix'), center('own')].sort((a, b) => a - b);
  assert.ok(center('reference') >= low - 1 && center('reference') <= high + 1);
  assertSeparated(result); assert.deepEqual(alignNodes(result, edges, []), result);
});

test('auto-align leaves a gutter between a long prompt and the next image caption in column four', () => {
  const prompt = 'A flowering cherry branch in soft daylight. '.repeat(15);
  const card = (id, type, data) => ({ id, type, position: { x: 0, y: 0 }, data });
  const nodes = [card('source', 'image', {}), card('pose', 'text', { task: 'pose', text: '' }),
    card('describe', 'text', { task: 'describe', text: '' }), card('skeleton', 'image', {}),
    card('branch', 'text', { text: prompt }), card('prompt', 'text', { text: prompt }),
    card('wide', 'image', { aspect: 9 / 16 }), card('portrait', 'image', { aspect: 4 / 3 })];
  const edges = [edge('source', 'pose'), edge('source', 'describe'), edge('pose', 'skeleton'), edge('skeleton', 'prompt'),
    edge('describe', 'prompt'), edge('describe', 'branch'), edge('branch', 'wide'), edge('prompt', 'portrait')];
  const ids = new Set(nodes.map(node => node.id));
  // Both server-side layout and a canvas with a taller measured card must clear the visible caption.
  const measured = node => node.id === 'prompt' ? { width: 310, height: 420 } : estimatedSize(node, true);
  for (const measure of [undefined, measured]) {
    const layout = items => alignSelection(items, edges, [], ids, measure);
    const result = layout(nodes), upper = result.find(node => node.id === 'prompt'), lower = result.find(node => node.id === 'wide');
    const bottom = upper.position.y + (measure || estimatedSize)(upper).height;
    assert.equal(upper.position.x, lower.position.x);
    assert.ok(lower.position.y - captionHeight(lower) - bottom >= 60 - 1e-8);
    assert.deepEqual(layout(result), result);
  }
});

test('auto-align moves only the selection and keeps its top-left corner', () => {
  const text = (id, x, y) => ({ id, type: 'text', position: { x, y }, data: { text: id } });
  const nodes = [text('a', 500, 300), text('b', 100, 900), text('c', -50, -50), { id: 'd', type: 'drawing', position: { x: 520, y: 320 }, data: { points: [[0, 0], [10, 10]], color: '#25243d', width: 4 } }];
  const edges = [{ id: 'e', source: 'a', target: 'b' }];
  const result = alignSelection(nodes, edges, [], new Set(['a', 'b', 'd']));
  const byId = new Map(result.map(node => [node.id, node]));
  assert.deepEqual(byId.get('c').position, { x: -50, y: -50 });
  assert.deepEqual(byId.get('d').position, { x: 520, y: 320 });
  assert.equal(Math.min(byId.get('a').position.x, byId.get('b').position.x), 100);
  assert.ok(byId.get('b').position.x > byId.get('a').position.x);
  assert.equal(alignSelection(nodes, edges, [], new Set(['a', 'd'])), nodes);
});

test('canvas view keeps unchanged objects and lists, so React Flow re-adopts only what changed', () => {
  const nodes = [text('a', 0, 0), image('b', 400, 0), text('c', 800, 0)], edges = [edge('a', 'b'), edge('b', 'c')];
  const groups = [{ id: 'g', name: 'G', nodeIds: ['a', 'b'], collapsed: false }], cache = createViewCache();
  const first = canvasView(nodes, edges, groups, cache);
  const again = canvasView([...nodes], [...edges], [...groups], cache);
  assert.equal(again.nodes, first.nodes);
  assert.equal(again.edges, first.edges);
  const moved = nodes.map(node => node.id === 'c' ? { ...node, position: { x: 900, y: 0 } } : node);
  const next = canvasView(moved, edges, groups, cache);
  assert.notEqual(next.nodes, first.nodes);
  assert.deepEqual(next.nodes.map((node, index) => node === first.nodes[index]), [true, true, true, false]);
  assert.equal(next.edges, first.edges);
  // Moving a member changes only its own card and its frame.
  const inside = canvasView(moved.map(node => node.id === 'a' ? { ...node, position: { x: -50, y: 0 } } : node), edges, groups, cache);
  assert.deepEqual(inside.nodes.map((node, index) => node === next.nodes[index]), [false, false, true, true]);
  // Connections of one kind share a single style object, across views and editors.
  const other = canvasView(moved, [edge('c', 'b'), edge('a', 'c')], [], createViewCache()).edges;
  assert.equal(other[0].style, other[1].style);
  assert.equal(other[0].style, next.edges[0].style);
  assert.equal(canvasView(moved, edges, groups, createViewCache()).edges[1].style, next.edges[1].style);
  assert.equal(next.edges[1].style.stroke, 'var(--purple)');
});

test('unmeasured cards get estimated sizes and handles; measured ones keep their size, also after undo drops it', () => {
  const prompt = { id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: 'x'.repeat(100) } };
  const upload = { id: 'u', type: 'image', position: { x: 400, y: 0 }, data: { asset: 'a.png' } };
  const output = { id: 'o', type: 'image', position: { x: 800, y: 0 }, data: { asset: 'b.png', runId: 'r', aspect: .5 } };
  const note = { id: 's', type: 'sticky', position: { x: 0, y: 400 }, data: { text: '', color: '#fff3ad' } };
  const cache = createViewCache(), view = canvasView([prompt, upload, output, note], [], [], cache), byId = new Map(view.nodes.map(node => [node.id, node]));
  // An image prompt's card includes its 28px settings row under the text.
  assert.deepEqual(byId.get('p').measured, { width: 310, height: 191 });
  assert.deepEqual(byId.get('p').handles.map(({ type, position, x, y }) => [type, position, x, y]), [['target', 'left', -9, 90.5], ['source', 'right', 309, 90.5]]);
  assert.deepEqual(byId.get('u').handles.map(handle => handle.type), ['source']);
  assert.deepEqual(byId.get('o').measured, { width: 310, height: 155 });
  assert.deepEqual(byId.get('o').handles.map(handle => handle.type), ['target', 'source']);
  assert.deepEqual(byId.get('s').handles, []);
  // An empty image prompt draws its two-line placeholder (190px on the live site with the Inputs row).
  assert.deepEqual(estimatedSize({ id: 'e', type: 'text', data: { text: '' } }), { width: 310, height: 169 });
  // A fed prompt also shows its "Inputs" row (the card measures 168.5 px with text, settings and model buttons).
  assert.deepEqual(estimatedSize({ id: 'e', type: 'text', data: { text: 'one line' } }, true), { width: 310, height: 169 });
  // Describe nodes have no settings row.
  assert.deepEqual(estimatedSize({ id: 'e', type: 'text', data: { text: '', task: 'describe' } }), { width: 310, height: 119 });
  assert.deepEqual(nodeHandles({ type: 'text', data: { template: { name: 'T' } } }, { width: 310, height: 100 }).map(handle => handle.x), [-8, 308]);
  // Once measured, a node keeps that size even when undo hands back a copy without it.
  const measured = { ...prompt, measured: { width: 310, height: 210 } };
  assert.deepEqual(canvasView([measured], [], [], cache).nodes[0].measured, measured.measured);
  const restored = canvasView([{ ...prompt, data: { text: 'old' } }], [], [], cache).nodes[0];
  assert.deepEqual(restored.measured, { width: 310, height: 210 });
  assert.equal(restored.handles[0].y, 100);
});

test('group bounds by id map match the scan over all nodes', () => {
  const nodes = [text('a', 90, 50), image('b', 480, 60), text('c', 300, 10)], group = { id: 'g', name: 'G', nodeIds: ['b', 'a', 'missing'], collapsed: false };
  const byId = new Map(nodes.map(node => [node.id, node]));
  assert.deepEqual(groupBounds(group, nodes, byId), groupBounds(group, nodes));
  assert.deepEqual(groupBounds(group, nodes), { x: 66, y: -12, width: 748, height: 716 });
  const frame = canvasView(nodes, [], [{ ...group, collapsed: true }]).nodes[0];
  assert.deepEqual(frame.handles.map(({ type, x, y }) => [type, x, y]), [['target', -10, 31], ['source', 240, 31]]);
  assert.deepEqual(canvasView(nodes, [], [group]).nodes[0].handles, []);
});

test('a folded card is 72px square whatever it last measured, and unfolding uses its last unfolded size', () => {
  const card = { id: 'c', type: 'text', position: { x: 0, y: 0 }, data: { text: 'hi' }, measured: { width: 310, height: 190 } }, cache = createViewCache();
  canvasView([card], [], [], cache);
  const shut = canvasView([{ ...card, data: { ...card.data, collapsed: true } }], [], [], cache).nodes[0];
  assert.deepEqual(shut.measured, { width: 72, height: 72 });
  assert.deepEqual(shut.handles.map(({ x, y }) => [x, y]), [[-9, 31], [71, 31]]);
  const { measured, ...unmeasured } = card;
  assert.deepEqual(canvasView([unmeasured], [], [], cache).nodes[0].measured, measured);
});

test('zoomed-out section titles never overlap: the selected and larger sections keep theirs', () => {
  const frame = (id, x, y, width, height, selected = false, name = 'Section 12') => ({ id, position: { x, y }, width, height, selected, data: { name } });
  const frames = [frame('small', 0, 0, 300, 300), frame('big', 100, 0, 2000, 900), frame('far', 0, 5000, 300, 300), frame('picked', 50, 10, 400, 300, true)];
  assert.deepEqual([...visibleTitles(frames, .3)].sort(), ['far', 'picked']);
  // As in FigJam, a section too small on screen shows no title rather than one wider or taller than itself.
  assert.deepEqual([...visibleTitles(frames, .05)].sort(), ['big']);
  assert.deepEqual([...visibleTitles([frame('flat', 0, 0, 2000, 300)], .1)], []);
  // Close enough, every title fits.
  const apart = [frame('a', 0, 0, 1000, 600), frame('b', 1400, 0, 1000, 600), frame('c', 0, 1000, 1000, 600)];
  assert.deepEqual([...visibleTitles(apart, .3)].sort(), ['a', 'b', 'c']);
});

test('light cards expose connection dots on the same sides as full cards', () => {
  // React Flow reads the side from data-handlepos; a missing one bends links to the bottom and top when zoomed out.
  assert.deepEqual(lodHandleProps('source'), { className: 'lod-handle source', 'data-handlepos': 'right' });
  assert.deepEqual(lodHandleProps('target'), { className: 'lod-handle target', 'data-handlepos': 'left' });
  // A named dot keeps its name, or the link to GPT Image's main image disappears when zoomed out.
  assert.deepEqual(lodHandleProps('target', 'main'), { className: 'lod-handle target', 'data-handlepos': 'left', 'data-handleid': 'main' });
});

test('a folded slideshow shows one image of the group, steps through its images and connects from the card', () => {
  const tall = id => ({ ...image(id, 400, 100), data: { asset: '12345678-1234-1234-1234-123456789abc.png', aspect: 1.5 } });
  const nodes = [text('prompt', 0, 0), tall('one'), { ...tall('two'), position: { x: 400, y: 600 } }, text('next', 900, 0)];
  const edges = [edge('prompt', 'one'), edge('prompt', 'two'), edge('two', 'next')];
  const show = { id: 'show', name: 'Group 1', nodeIds: ['one', 'two'], collapsed: true, slideshow: true, slide: 'two' };
  const byId = new Map(nodes.map(node => [node.id, node]));
  const frame = canvasView(nodes, edges, [show]).nodes.find(node => node.id === 'show');
  assert.deepEqual({ width: frame.width, height: frame.height }, { width: 310, height: 40 + 465 });
  assert.deepEqual(frame.data.slide, { id: 'two', asset: nodes[2].data.asset, aspect: 1.5 });
  assert.equal(frame.data.index, 1); assert.equal(frame.data.images, 2);
  assert.deepEqual(frame.handles.map(handle => [handle.x, handle.y]), [[-10, 505 / 2 - 5], [310, 505 / 2 - 5]]);
  // It grows about a fixed middle (a square image's), so stepping between images leaves the arrows where they were.
  const bounds = groupBounds(show, nodes), middle = (40 + 310) / 2;
  assert.deepEqual(frameBox(show, nodes), { ...bounds, y: bounds.y + Math.round(middle - 505 / 2), width: 310, height: 505 });
  assert.deepEqual(frame.position, { x: bounds.x, y: bounds.y + Math.round(middle - 505 / 2) });
  const wide = nodes.map(node => node.id === 'one' ? { ...node, data: { ...node.data, aspect: .5 } } : node), first = canvasView(wide, edges, [{ ...show, slide: 'one' }]).nodes.find(node => node.id === 'show');
  assert.equal(first.position.y + first.height / 2, frame.position.y + frame.height / 2);
  assert.equal(foldedShift(show, byId), frame.position.y - bounds.y); assert.equal(foldedShift({ ...show, collapsed: false }, byId), 0);
  assert.equal(steppedSlide(show, byId, 1), 'one'); assert.equal(steppedSlide(show, byId, -1), 'one');
  // A slide that left the group falls back to the first image, and saving drops it.
  const stale = { ...show, slide: 'gone' };
  assert.equal(slideshowState(stale, byId).node.id, 'one');
  assert.deepEqual(cleanGroups([stale]), [{ id: 'show', name: 'Group 1', nodeIds: ['one', 'two'], collapsed: true, slideshow: true }]);
  assert.deepEqual(cleanGroups([show]), [{ ...show }]);
  // An image stored without proportions takes those learned from its loaded picture, not a square.
  const plain = nodes.map(node => node.id === 'two' ? { ...node, data: { asset: 'abcdef12-1234-1234-1234-123456789abc.png' } } : node), learned = createViewCache();
  assert.equal(canvasView(plain, edges, [show], learned).nodes.find(node => node.id === 'show').height, 40 + 310);
  learned.aspects = new Map([['abcdef12-1234-1234-1234-123456789abc.png', 1.25]]);
  assert.equal(canvasView(plain, edges, [show], learned).nodes.find(node => node.id === 'show').height, 40 + Math.round(310 * 1.25));
  // Without images, or expanded, it is drawn like any group.
  assert.equal(canvasView(nodes, edges, [{ ...show, nodeIds: ['prompt', 'next'] }]).nodes.find(node => node.id === 'show').width, 240);
  const open = canvasView(nodes, edges, [{ ...show, collapsed: false }]);
  assert.equal(open.nodes.find(node => node.id === 'show').height, groupBounds(show, nodes).height);
  assert.ok(open.nodes.every(node => !node.hidden));
  // Folded, the members' links run to and from the card.
  assert.equal(canvasView(nodes, edges, [show]).edges.find(item => item.id === 'two-next').source, 'show');
  const board = groups => ({ revision: 1, nodes, edges, groups });
  validateGraph(board([show]));
  for (const bad of [{ slideshow: 'yes' }, { slide: 7 }, { slide: '' }]) assert.throws(() => validateGraph(board([{ ...show, ...bad }])), /Invalid group/);
});

test('the canvas pans only around the page content, with a margin that grows with it', () => {
  assert.deepEqual(boardExtent({ nodes: [] }), [[-2000, -2000], [2000, 2000]]);
  const nodes = [text('a', 0, 0), image('b', 1000, 500)];
  assert.deepEqual(boardExtent({ nodes }, undefined, 100), [[-100, -100], [1410, 1220]]);
  assert.deepEqual(boardExtent({ nodes, sections: [{ x: -500, y: -300, width: 200, height: 200 }] }, undefined, 100), [[-600, -400], [1410, 1220]]);
});

test('a prompt is drawn at most as a square unless its bottom edge was dragged to a height', () => {
  const long = { id: 'long', type: 'text', position: { x: 0, y: 0 }, data: { text: 'word '.repeat(2000) } };
  assert.deepEqual(estimatedSize(long), { width: 310, height: 310 });
  assert.deepEqual(estimatedSize({ ...long, data: { ...long.data, height: 520 } }), { width: 310, height: 520 });
  assert.equal(estimatedSize({ ...long, data: { text: 'Short' } }).height, 147);
  validateGraph({ nodes: [{ ...long, data: { ...long.data, height: 520 } }], edges: [] });
  for (const height of [10, 5000, '400']) assert.throws(() => validateGraph({ nodes: [{ ...long, data: { ...long.data, height } }], edges: [] }), /Invalid prompt height/);
});

test('ControlNet layout caps a long prompt and honors its saved vertical resize', () => {
  const size = (prompt, height) => estimatedSize({ type:'text', data:{task:'controlnet', text:prompt, height} });
  const long = 'a line\n'.repeat(100);
  assert.ok(size(long).height > size('short').height);
  assert.deepEqual(size(long), size(long.repeat(10)));
  assert.deepEqual(size(long, 425), {width:310, height:425});
});

test('the selection box takes what it touches, as in FigJam, but only the lines of arrows and drawings', () => {
  const at = (id, type, x, y, width, height, extra = {}) => ({ id, type, position: { x, y }, measured: { width, height }, data: {}, ...extra });
  const nodes = [at('card', 'text', 0, 0, 100, 100), at('far', 'image', 500, 500, 100, 100), at('folded', 'text', 40, 40, 50, 50, { hidden: true }),
    at('arrow', 'arrow', 200, 0, 232, 232, { data: { line: { x1: 16, y1: 16, x2: 216, y2: 216 } } }),
    at('drawing', 'drawing', 0, 200, 106, 106, { data: { width: 4, points: [[3, 3], [103, 103]] } })];
  const touched = (x, y, width, height, start = { x, y }) => [...boxTouches(nodes, { x, y, width, height }, start)].sort();
  assert.deepEqual(touched(90, 90, 20, 20), ['card'], 'a corner is enough; a folded card is never picked');
  assert.deepEqual(touched(-50, -50, 300, 300), ['arrow', 'card', 'drawing'].sort());
  // Inside the arrow's bounding box but off its line, and then across the line.
  assert.deepEqual(touched(380, 20, 40, 40), []);
  assert.deepEqual(touched(300, 90, 20, 20), ['arrow']);
  // A drawing counts within half its stroke of the line, not across its bounding box.
  assert.deepEqual(touched(70, 210, 20, 20), []);
  assert.deepEqual(touched(55, 245, 10, 10), ['drawing']);
  assert.deepEqual(touched(55, 230, 5, 5), [], 'beside the stroke');
  assert.deepEqual(touched(60, 259, 1, .5), ['drawing'], 'off the centre line but within the stroke');
});

test('a section is picked when the box touches it, but not when the box starts inside it', () => {
  const section = { id: 'section', type: 'section', position: { x: 0, y: 0 }, measured: { width: 400, height: 300 }, width: 400, height: 300 };
  const sticky = { id: 'sticky', type: 'sticky', position: { x: 50, y: 50 }, measured: { width: 200, height: 200 } };
  const touched = (box, start) => [...boxTouches([section, sticky], box, start)].sort();
  assert.deepEqual(touched({ x: -50, y: -50, width: 120, height: 120 }, { x: -50, y: -50 }), ['section', 'sticky']);
  assert.deepEqual(touched({ x: 20, y: 20, width: 60, height: 60 }, { x: 80, y: 80 }), ['sticky']);
  assert.deepEqual(touched({ x: 300, y: 20, width: 200, height: 40 }, { x: 300, y: 60 }), [], 'leaving the section from inside');
  assert.deepEqual(touched({ x: 300, y: 260, width: 50, height: 80 }, { x: 350, y: 340 }), ['section'], 'entering from below');
});

test('Shift flips what the box touches against the starting selection, and only the open page changes', () => {
  assert.deepEqual([...boxSelection(new Set(['a', 'b']), null)], ['a', 'b']);
  assert.deepEqual([...boxSelection(new Set(['b', 'c']), new Set(['a', 'b']))].sort(), ['a', 'c']);
  assert.deepEqual([...boxSelection(new Set(), new Set(['a']))], ['a'], 'shrinking the box back restores the start');
  const items = [{ id: 'a', selected: true }, { id: 'b' }, { id: 'elsewhere', selected: true }], page = new Set(['a', 'b']);
  assert.equal(reselect(items, new Set(['a']), page), items, 'nothing to change keeps the list');
  const next = reselect(items, new Set(['b']), page);
  assert.deepEqual(next.map(item => !!item.selected), [false, true, true]);
  assert.equal(next[2], items[2]);
});

test('two or more selected items share one FigJam-style box, whatever selected them', () => {
  const at = (id, type, x, y, width, height, extra = {}) => ({ id, type, position: { x, y }, measured: { width, height }, data: {}, selected: true, ...extra });
  const sticky = at('sticky', 'sticky', 0, 100, 200, 200), image = at('image', 'image', 300, 100, 310, 200, { data: { caption: 'Hero' } });
  assert.equal(selectionBounds([sticky]), null, 'one item shows its own outline');
  assert.equal(selectionBounds([sticky, { ...image, selected: false }]), null);
  assert.deepEqual(selectionBounds([sticky, image]), { x: 0, y: 76, width: 610, height: 224 }, 'an image counts with its caption above it');
  const arrow = at('arrow', 'arrow', 600, 400, 232, 132, { data: { line: { x1: 16, y1: 16, x2: 216, y2: 116 } } });
  assert.deepEqual(selectionBounds([sticky, arrow]), { x: 0, y: 100, width: 816, height: 416 }, 'an arrow counts by its line, not its padded box');
  assert.equal(selectionBounds([sticky, { ...image, hidden: true }]), null, 'a card folded into a group is left out');
});

test('a folded group is a card above the connections, at its top member’s layer; an open group’s frame sits just under its own images', () => {
  const asset = '12345678-1234-1234-1234-123456789abc.png';
  const nodes = [{ id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: 'A bird' }, z: 1 },
    { id: 'a', type: 'image', position: { x: 400, y: 0 }, data: { asset }, z: 2 }, { id: 'b', type: 'image', position: { x: 400, y: 400 }, data: { asset }, z: 5 }];
  const group = collapsed => ({ id: 'g', name: 'Group 1', nodeIds: ['a', 'b'], collapsed, slideshow: true });
  const frame = collapsed => canvasView(nodes, [{ id: 'e', source: 'p', target: 'a' }], [group(collapsed)], createViewCache()).nodes.find(node => node.id === 'g');
  assert.ok(frame(true).zIndex >= 1); assert.ok(frame(true).zIndex >= Math.max(...canvasView(nodes, [], [], createViewCache()).nodes.filter(node => ['a', 'b'].includes(node.id)).map(node => node.zIndex)));
  // Open: above the connections and the prompt (layer 1), below both its images (layers 2 and 5).
  const members = canvasView(nodes, [], [group(false)], createViewCache()).nodes.filter(node => ['a', 'b'].includes(node.id)).map(node => node.zIndex);
  const prompt = canvasView(nodes, [], [], createViewCache()).nodes.find(node => node.id === 'p').zIndex;
  assert.ok(frame(false).zIndex > 0 && frame(false).zIndex > prompt && frame(false).zIndex < Math.min(...members));
});

test('a card lying on another draws its links again over each card it covers, cut to that card; nowhere else', () => {
  const size = { width: 300, height: 300 }, asset = '12345678-1234-1234-1234-123456789abc.png';
  const card = (id, x, y, z, extra = {}) => ({ id, type: 'image', position: { x, y }, data: { asset, runId: 'r' }, measured: size, z, ...extra });
  const prompt = { id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: 'A bird' }, measured: { width: 310, height: 200 }, z: 1 };
  const edges = [{ id: 'pl', source: 'p', target: 'low' }, { id: 'pt', source: 'p', target: 'top' }];
  const layer = (view, id) => view.nodes.find(node => node.id === id).zIndex, copiesOf = (view, id) => view.copies.filter(copy => copy.data.edge === id);
  // 'top' covers 'low' but not 'side', which lies lower still: the link to 'top' is copied over 'low' only.
  const nodes = [prompt, card('side', 400, 600, 2), card('low', 400, 0, 3), card('top', 500, 100, 5)];
  let view = canvasView(nodes, edges, [], createViewCache());
  assert.ok(view.edges.every(edge => edge.zIndex === undefined), 'the links themselves stay under every card');
  const [over] = copiesOf(view, 'pt');
  assert.equal(copiesOf(view, 'pt').length, 1);
  assert.deepEqual(over.data.clip, { x: 400, y: 0, width: 300, height: 300 });
  assert.ok(over.zIndex > layer(view, 'low') && over.zIndex <= layer(view, 'top'), 'over the covered card, under its own card');
  assert.equal(over.selectable, false); assert.equal(over.deletable, false); assert.equal(over.source, 'p'); assert.equal(over.target, 'top');
  assert.deepEqual(copiesOf(view, 'pl'), [], 'the covered card’s own link gets no copy');
  // Moving the covering card keeps the same copies; side by side there are none.
  const cache = createViewCache(), first = canvasView(nodes, edges, [], cache).copies;
  assert.equal(canvasView(nodes.map(node => node.id === 'top' ? { ...node, position: { x: 520, y: 100 } } : node), edges, [], cache).copies, first);
  assert.deepEqual(canvasView([prompt, card('low', 400, 0, 3), card('top', 800, 0, 5)], edges, [], createViewCache()).copies, []);
  // An open group’s frame under its own images gets no copy; a folded card over another card does.
  const open = { id: 'g', name: 'Group 1', nodeIds: ['a', 'b'], collapsed: false, slideshow: true }, into = [{ id: 'pa', source: 'p', target: 'a' }];
  assert.deepEqual(canvasView([prompt, card('a', 400, 0, 6), card('b', 400, 400, 7)], into, [open], createViewCache()).copies, []);
  view = canvasView([prompt, card('under', 450, 50, 2), card('a', 400, 0, 6), card('b', 400, 400, 7)], into, [{ ...open, collapsed: true }], createViewCache());
  assert.equal(view.edges[0].target, 'g');
  assert.deepEqual(view.copies.map(copy => [copy.data.edge, copy.target, copy.data.clip.x]), [['pa', 'g', 450]]);
});

test('an image of a slideshow pages through its finished images fullscreen; other images do not page', () => {
  const image = (id, asset = `${id}.png`) => ({ id, type: 'image', data: asset ? { asset } : {} });
  const nodes = [image('a'), { id: 'note', type: 'text', data: {} }, image('b'), image('pending', null), image('c'), image('loose')], byId = new Map(nodes.map(node => [node.id, node]));
  const show = { id: 'show', nodeIds: ['c', 'note', 'a', 'pending', 'b'], slideshow: true, collapsed: true }, plain = { id: 'plain', nodeIds: ['loose', 'a'] };
  const pages = slideshowOf([plain, show], byId, 'a');
  assert.equal(pages.group, show); assert.deepEqual(pages.images.map(node => node.id), ['c', 'a', 'b']); assert.equal(pages.index, 1);
  assert.equal(slideshowOf([plain, show], byId, 'loose'), null);
  assert.equal(slideshowOf([{ ...show, nodeIds: ['a', 'pending'] }], byId, 'a'), null);
  assert.deepEqual(slideshowOf([show], byId, 'pending').images.map(node => node.id), ['c', 'a', 'pending', 'b']);
});

test('a panel cut by a Split grid node keeps its input handle, so its link still draws once the panel is selected', () => {
  // Nov 27 2026: selecting a panel redrew it with only an output handle and its link from the Split node vanished.
  const split = { id: 's', type: 'text', position: { x: 0, y: 0 }, measured: { width: 280, height: 200 }, data: { text: '', task: 'split' } };
  const panel = { id: 'p1', type: 'image', position: { x: 400, y: 0 }, measured: { width: 310, height: 155 }, data: { asset: 'p1.png' } };
  const edge = { id: 'sp', source: 's', target: 'p1' }, cache = createViewCache();
  const inputs = view => view.nodes.find(node => node.id === 'p1').handles.filter(handle => handle.type === 'target').length;
  assert.equal(inputs(canvasView([split, panel], [edge], [], cache)), 1);
  assert.equal(inputs(canvasView([split, { ...panel, selected: true }], [edge], [], cache)), 1);
  // An image nothing feeds still has no input dot.
  assert.equal(canvasView([split, panel], [], [], createViewCache()).nodes.find(node => node.id === 'p1').handles.filter(handle => handle.type === 'target').length, 0);
});

test('a selection box picks a connection by its curve, not by the box round it', async () => {
  const { curveTouches } = await import('../src/canvas.mjs');
  // From (0, 0) to (400, 200), bowing right then left like a React Flow link.
  const curve = [0, 0, 200, 0, 200, 200, 400, 200];
  assert.equal(curveTouches(curve, { x: 180, y: 80, width: 40, height: 40 }), true);
  // Inside the curve's bounds but off the line.
  assert.equal(curveTouches(curve, { x: 20, y: 150, width: 40, height: 40 }), false);
  assert.equal(curveTouches(curve, { x: 500, y: 0, width: 40, height: 40 }), false);
  // A box the line passes straight through, with no curve point inside it.
  assert.equal(curveTouches([0, 100, 0, 100, 400, 100, 400, 100], { x: 199, y: 90, width: 1, height: 20 }), true);
});
