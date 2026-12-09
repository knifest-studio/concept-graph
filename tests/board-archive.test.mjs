import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { exportBoardArchive, importBoardArchive } from '../board-archive.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ioAAAAASUVORK5CYII=', 'base64');
const current = '11111111-1111-1111-1111-111111111111.png', historical = '22222222-2222-2222-2222-222222222222.png';
const unused = '33333333-3333-3333-3333-333333333333.png';
const text = { id: 'prompt', type: 'text', position: { x: -20, y: 75 }, data: { text: 'The exact original request' } };
const input = { id: 'reference', type: 'image', position: { x: -400, y: 10 }, data: { asset: current, label: 'Current reference' } };
const removed = { id: 'removed-reference', type: 'image', position: { x: 10, y: -50 }, data: { asset: historical, label: 'Historical reference' } };
const board = { id: 'original-board', name: 'My saved board', createdAt: '2026-10-15T12:00:00.000Z', graph: {
  revision: 81, nodes: [input, text, { id: 'output', type: 'image', position: { x: 370, y: 75 }, data: { asset: current, label: 'Result 1', runId: 'completed-run' } }],
  edges: [{ id: 'input-edge', source: 'reference', target: 'prompt' }, { id: 'output-edge', source: 'prompt', target: 'output' }],
  groups: [{ id: 'group', name: 'Folded ideas', nodeIds: ['reference', 'prompt'], collapsed: true }], viewport: { x: -10, y: 45, zoom: .72 },
  runs: [{ id: 'completed-run', nodeId: 'prompt', status: 'completed', createdAt: '2026-10-15T12:00:00.000Z', finishedAt: '2026-10-15T12:01:00.000Z',
    outputIds: ['output'], images: [current, historical], snapshot: [input, removed, text], target: text, prompt: 'Immutable full instructions', label: 'Original request' }],
} };

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'concept-archive-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'source'), destination = path.join(directory, 'destination');
  await mkdir(source); await mkdir(destination);
  await writeFile(path.join(source, current), png);
  await writeFile(path.join(source, historical), Buffer.concat([png, Buffer.from('historical-original-bytes')]));
  await writeFile(path.join(source, unused), png);
  return { directory, source, destination };
}
async function collect(stream) { const chunks = []; for await (const chunk of stream) chunks.push(chunk); return Buffer.concat(chunks); }
async function unpack(bytes) {
  const zip = await yauzl.fromBufferPromise(bytes);
  const files = new Map();
  for await (const entry of zip.eachEntry()) files.set(entry.fileName, await collect(await zip.openReadStreamPromise(entry)));
  return files;
}
async function pack(files, options = {}) {
  const zip = new yazl.ZipFile();
  for (const [name, bytes] of files) zip.addBuffer(bytes, name, options);
  zip.end(); return collect(zip.outputStream);
}

test('crop originals, masks, marked copies and historical edits survive archive export and asset remapping', async t => {
  const { source, destination } = await fixture(t), saved = structuredClone(board), data = saved.graph.nodes[0].data;
  data.uncropped = { asset: historical, pixels: { width: 10, height: 10 }, rect: { x: 2, y: 2, width: 6, height: 6 } };
  data.mask = { asset: unused, marked: historical, base: current, source: current };
  saved.graph.runs[0].snapshot[0] = structuredClone(saved.graph.nodes[0]);
  const archive = await collect(await exportBoardArchive(saved, source)), files = await unpack(archive);
  const manifest = JSON.parse(files.get('board.json')); assert.equal(manifest.version, 8);
  for (const asset of [current, historical, unused]) assert.ok(files.has(`assets/${asset}`));
  const imported = await importBoardArchive(archive, destination), result = imported.graph.nodes[0].data;
  assert.notEqual(result.asset, current); assert.equal(result.mask.base, result.asset); assert.equal(result.mask.source, result.asset);
  assert.equal(result.uncropped.asset, result.mask.marked); assert.deepEqual(result.uncropped.rect, data.uncropped.rect);
  assert.deepEqual(imported.graph.runs[0].snapshot[0].data, result);
  assert.deepEqual(await readFile(path.join(destination, result.mask.asset)), png);
  assert.equal(saved.graph.nodes[0].data.asset, current);
  manifest.version = 7; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /image crops or masks/);
});

test('the image before a resize, and its crop, survive archive export and asset remapping', async t => {
  const { source, destination } = await fixture(t), saved = structuredClone(board), data = saved.graph.nodes[0].data;
  data.pixels = { width: 1, height: 1 };
  data.unresized = { asset: historical, pixels: { width: 6, height: 6 }, uncropped: { asset: unused, pixels: { width: 10, height: 10 }, rect: { x: 2, y: 2, width: 6, height: 6 } } };
  const archive = await collect(await exportBoardArchive(saved, source)), files = await unpack(archive);
  const manifest = JSON.parse(files.get('board.json')); assert.equal(manifest.version, 8);
  for (const asset of [current, historical, unused]) assert.ok(files.has(`assets/${asset}`));
  const result = (await importBoardArchive(archive, destination)).graph.nodes[0].data;
  for (const asset of [result.asset, result.unresized.asset, result.unresized.uncropped.asset]) assert.ok(![current, historical, unused].includes(asset));
  assert.deepEqual(await readFile(path.join(destination, result.unresized.asset)), await readFile(path.join(source, historical)));
  assert.deepEqual(await readFile(path.join(destination, result.unresized.uncropped.asset)), png);
  assert.deepEqual(result.unresized.pixels, data.unresized.pixels); assert.deepEqual(result.unresized.uncropped.rect, data.unresized.uncropped.rect);
});

test('format 4 round trips annotations, group fills and author metadata; older versions cannot silently carry them', async t => {
  const { source, destination } = await fixture(t), saved = structuredClone(board);
  saved.graph.groups[0].color = '#e9e2ff';
  const author = { name: 'Artist', color: '#2563eb' }; saved.graph.nodes[2].data.author = author;
  const annotations = [
    { id: 'drawing', type: 'drawing', position: { x: 0, y: 0 }, data: { points: [[4, 4], [40, 30]], color: '#2563eb', width: 4 } },
    { id: 'sticky', type: 'sticky', position: { x: 50, y: 50 }, z: 3, data: { text: 'A note', color: '#fff3ad', author } },
    { id: 'stamp', type: 'stamp', position: { x: 100, y: 200 }, z: -2, data: { kind: 'heart', author, attachedTo: 'sticky' } },
  ];
  saved.graph.nodes.push(...annotations);
  const archive = await collect(await exportBoardArchive(saved, source)), files = await unpack(archive), manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 4);
  const imported = await importBoardArchive(archive, destination);
  assert.deepEqual(imported.graph.nodes.slice(-3), annotations); assert.deepEqual(imported.graph.nodes[2].data.author, author);
  assert.deepEqual(imported.graph.groups, saved.graph.groups);
  manifest.version = 3; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /annotations or author/);
});

test('format 7 round trips shapes and arrows; an older format claiming none is refused', async t => {
  const { source, destination } = await fixture(t), saved = structuredClone(board);
  saved.graph.nodes.push({ id: 'shape', type: 'shape', position: { x: 0, y: 400 }, data: { shape: 'diamond', width: 180, height: 120, color: '#dceaff', text: 'Decide' } },
    { id: 'arrow', type: 'arrow', position: { x: -16, y: 384 }, data: { from: { x: 0, y: 400, node: 'shape' }, to: { x: 300, y: 600 }, color: '#6b6e89', dashed: true } });
  const archive = await collect(await exportBoardArchive(saved, source)), files = await unpack(archive), manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 7);
  const imported = (await importBoardArchive(archive, destination)).graph.nodes;
  assert.deepEqual(imported.filter(node => ['shape', 'arrow'].includes(node.type)).map(node => node.data), saved.graph.nodes.slice(-2).map(node => node.data));
  manifest.version = 6; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /shapes or arrows/);
});

test('format 12 round trips text boxes and resized image cards; an older format claiming neither is refused', async t => {
  const { source, destination } = await fixture(t), saved = structuredClone(board);
  saved.graph.nodes.push({ id: 'words', type: 'textbox', position: { x: 0, y: 400 }, data: { text: 'Read me', size: 40, color: '#e63946', width: 300 } });
  saved.graph.nodes.find(node => node.id === 'reference').data.width = 620;
  const archive = await collect(await exportBoardArchive(saved, source)), files = await unpack(archive), manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 12);
  const imported = (await importBoardArchive(archive, destination)).graph.nodes;
  assert.deepEqual(imported.find(node => node.id === 'words').data, saved.graph.nodes.at(-1).data);
  assert.equal(imported.find(node => node.id === 'reference').data.width, 620);
  manifest.version = 11; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /text boxes or resized images/);
});

test('format 6 round trips sections; an older format claiming no sections is refused', async t => {
  const { source, destination } = await fixture(t), saved = structuredClone(board);
  saved.graph.sections = [{ id: 'section', name: 'References', x: -440, y: -40, width: 1200, height: 600, color: '#dceaff' }];
  const archive = await collect(await exportBoardArchive(saved, source)), files = await unpack(archive), manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 6);
  assert.deepEqual((await importBoardArchive(archive, destination)).graph.sections, saved.graph.sections);
  manifest.version = 5; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /uses sections/);
  // A board without sections keeps its earlier format, so older apps still open it.
  assert.equal(JSON.parse((await unpack(await collect(await exportBoardArchive(board, source)))).get('board.json')).version, 1);
});

test('portable board round trip retains graph/history/groups and original images without overwriting destination assets', async t => {
  const { directory, source, destination } = await fixture(t), before = structuredClone(board);
  const existing = Buffer.concat([png, Buffer.from('another board owns this filename')]);
  await writeFile(path.join(destination, current), existing);
  const archive = await collect(await exportBoardArchive(board, source)), files = await unpack(archive);
  assert.deepEqual([...files.keys()].sort(), ['board.json', `assets/${current}`, `assets/${historical}`].sort());
  const manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 1); assert.equal(manifest.format, 'concept-graph-board');
  assert.deepEqual(manifest.board.graph, board.graph);
  const imported = await importBoardArchive(archive, destination);
  const remap = new Map([[current, imported.graph.nodes[0].data.asset], [historical, imported.graph.runs[0].images[1]]]);
  assert.equal(imported.name, board.name); assert.equal(imported.graph.revision, 0);
  assert.equal(imported.assets.length, 2); assert.equal(new Set(imported.assets).size, 2);
  for (const [oldName, newName] of remap) {
    assert.notEqual(newName, oldName);
    assert.deepEqual(await readFile(path.join(destination, newName)), await readFile(path.join(source, oldName)));
  }
  assert.deepEqual(await readFile(path.join(destination, current)), existing);
  const normalized = structuredClone(imported.graph), reverse = new Map([...remap].map(([a, b]) => [b, a]));
  for (const node of [...normalized.nodes, ...normalized.runs[0].snapshot]) if (node.type === 'image') node.data.asset = reverse.get(node.data.asset);
  normalized.runs[0].images = normalized.runs[0].images.map(asset => reverse.get(asset)); normalized.revision = 81;
  assert.deepEqual(normalized, board.graph); assert.deepEqual(board, before);
  assert.deepEqual((await readdir(directory)).sort(), ['destination', 'source']);
});

test('empty boards round trip and unfinished imported jobs never resume', async t => {
  const { source, destination } = await fixture(t);
  const empty = { ...board, graph: { revision: 0, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 }, runs: [] } };
  assert.deepEqual((await importBoardArchive(await collect(await exportBoardArchive(empty, source)), destination)).graph, empty.graph);
  const pending = structuredClone(board); pending.graph.runs[0].status = 'running'; delete pending.graph.runs[0].finishedAt;
  const imported = await importBoardArchive(await collect(await exportBoardArchive(pending, source)), destination);
  assert.equal(imported.graph.runs[0].status, 'cancelled');
  assert.match(imported.graph.runs[0].message, /unfinished/);
  assert.equal(pending.graph.runs[0].status, 'running');
});

test('recorded generation settings round trip and malformed settings are rejected', async t => {
  const { source, destination } = await fixture(t), recorded = structuredClone(board);
  Object.assign(recorded.graph.runs[0], { model: 'gpt-6-luna', effort: 'low', startedAt: '2026-10-15T12:00:05.000Z' });
  const files = await unpack(await collect(await exportBoardArchive(recorded, source)));
  const imported = await importBoardArchive(await pack(files), destination);
  assert.equal(imported.graph.runs[0].model, 'gpt-6-luna'); assert.equal(imported.graph.runs[0].effort, 'low');
  for (const [key, value] of [['model', '../bad model'], ['effort', 'High!']]) {
    const changed = new Map(files), manifest = JSON.parse(changed.get('board.json'));
    manifest.board.graph.runs[0][key] = value; changed.set('board.json', Buffer.from(JSON.stringify(manifest)));
    await assert.rejects(importBoardArchive(await pack(changed), destination), /Invalid generation settings/);
  }
});

test('invalid archives, missing/history images, checksums and malformed history leave existing data intact', async t => {
  const { directory, source, destination } = await fixture(t);
  await writeFile(path.join(destination, current), png);
  const originalFiles = await unpack(await collect(await exportBoardArchive(board, source)));
  await assert.rejects(importBoardArchive(Buffer.from('not a zip'), destination), /damaged/);
  const invalid = [Buffer.from('not a zip'), Buffer.from('PK')];
  const version = new Map(originalFiles), future = JSON.parse(version.get('board.json')); future.version = 15;
  version.set('board.json', Buffer.from(JSON.stringify(future))); invalid.push(await pack(version));
  const missing = new Map(originalFiles); missing.delete(`assets/${historical}`); invalid.push(await pack(missing));
  const corrupt = new Map(originalFiles); corrupt.set(`assets/${historical}`, Buffer.alloc(corrupt.get(`assets/${historical}`).length)); invalid.push(await pack(corrupt));
  const badHistory = new Map(originalFiles), bad = JSON.parse(badHistory.get('board.json')); bad.board.graph.runs[0].snapshot[1].data.asset = '../../outside.png';
  badHistory.set('board.json', Buffer.from(JSON.stringify(bad))); invalid.push(await pack(badHistory));
  const extra = new Map(originalFiles); extra.set('credentials.json', Buffer.from('{}')); invalid.push(await pack(extra));
  invalid.push(await pack([...originalFiles, ['board.json', originalFiles.get('board.json')]]));
  for (const bytes of invalid) {
    await assert.rejects(importBoardArchive(bytes, destination));
    assert.deepEqual(await readdir(destination), [current]);
    assert.deepEqual(await readFile(path.join(destination, current)), png);
    assert.deepEqual((await readdir(directory)).sort(), ['destination', 'source']);
  }
});

test('caption-aware board archives preserve labels and opt-ins in live nodes and run snapshots', async t => {
  const { source, destination } = await fixture(t), labeled = structuredClone(board);
  labeled.graph.nodes[1].data.labelOutputs = true;
  labeled.graph.nodes[2].data.caption = 'Front view';
  labeled.graph.runs[0].snapshot[1].data.caption = 'Back view';
  labeled.graph.runs[0].target.data.labelOutputs = true;
  const bytes = await collect(await exportBoardArchive(labeled, source)), files = await unpack(bytes);
  const manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 3);
  const imported = await importBoardArchive(bytes, destination);
  assert.equal(imported.graph.nodes[1].data.labelOutputs, true);
  assert.equal(imported.graph.nodes[2].data.caption, 'Front view');
  assert.equal(imported.graph.runs[0].snapshot[1].data.caption, 'Back view');
  assert.equal(imported.graph.runs[0].target.data.labelOutputs, true);
  for (const version of [1, 2]) {
    manifest.version = version; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
    await assert.rejects(importBoardArchive(await pack(files), destination), /image captions.*newer board format/);
  }
  const disabled = structuredClone(board);
  disabled.graph.nodes[1].data.labelOutputs = false;
  disabled.graph.nodes[2].data.caption = '';
  assert.equal(JSON.parse((await unpack(await collect(await exportBoardArchive(disabled, source)))).get('board.json')).version, 1);
  for (const configure of [
    graph => { graph.runs[0].snapshot[1].data.caption = 'Historical only'; },
    graph => { graph.runs[0].target.data.labelOutputs = true; },
    graph => { graph.runs[0].target.data.template = { name: 'Views', instructions: '', assets: [], labelOutputs: true }; },
  ]) {
    const historyOnly = structuredClone(board);
    historyOnly.graph.runs[0].target = structuredClone(historyOnly.graph.runs[0].target);
    historyOnly.graph.runs[0].snapshot = structuredClone(historyOnly.graph.runs[0].snapshot);
    configure(historyOnly.graph);
    assert.equal(JSON.parse((await unpack(await collect(await exportBoardArchive(historyOnly, source)))).get('board.json')).version, 3);
  }
});

test('custom node archives preserve hidden references in live nodes and historical snapshots', async t => {
  const { source, destination } = await fixture(t), custom = structuredClone(board);
  custom.graph.nodes[1] = structuredClone(custom.graph.nodes[1]);
  custom.graph.runs[0].snapshot[2] = structuredClone(custom.graph.runs[0].snapshot[2]);
  custom.graph.runs[0].target = structuredClone(custom.graph.runs[0].target);
  custom.graph.nodes[1].data.template = { name: 'Multiview', instructions: 'Front and back', assets: [unused] };
  custom.graph.runs[0].snapshot[2].data.template = { name: 'Old preset', instructions: 'Earlier instruction', assets: [historical] };
  custom.graph.runs[0].target.data.template = { name: 'Old preset', instructions: 'Earlier instruction', assets: [current] };
  const bytes = await collect(await exportBoardArchive(custom, source)), files = await unpack(bytes), manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 2);
  assert.ok(files.has(`assets/${unused}`) && files.has(`assets/${historical}`) && files.has(`assets/${current}`));
  const imported = await importBoardArchive(bytes, destination), importedNode = imported.graph.nodes[1];
  const live = importedNode.data.template.assets[0], old = imported.graph.runs[0].snapshot[2].data.template.assets[0], target = imported.graph.runs[0].target.data.template.assets[0];
  assert.notEqual(live, unused); assert.notEqual(old, historical); assert.notEqual(target, current);
  assert.deepEqual(await readFile(path.join(destination, live)), await readFile(path.join(source, unused)));
  assert.deepEqual(await readFile(path.join(destination, old)), await readFile(path.join(source, historical)));
  assert.deepEqual(await readFile(path.join(destination, target)), await readFile(path.join(source, current)));
  assert.equal(importedNode.data.template.instructions, 'Front and back');
  assert.equal(imported.graph.runs[0].snapshot[2].data.template.instructions, 'Earlier instruction');
  manifest.version = 1;
  files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /newer board format/);
  custom.graph.nodes[1].data.template.assets = [];
  custom.graph.runs = [];
  assert.equal(JSON.parse((await unpack(await collect(await exportBoardArchive(custom, source)))).get('board.json')).version, 2);
});

test('path traversal, symlinks and oversized entries are rejected before extraction', async t => {
  const { source, destination } = await fixture(t), files = await unpack(await collect(await exportBoardArchive(board, source)));
  const traversal = await pack([['xx/outside.txt', Buffer.from('bad')]]);
  const from = Buffer.from('xx/outside.txt'), to = Buffer.from('../outside.txt'); assert.equal(from.length, to.length);
  for (let offset = traversal.indexOf(from); offset !== -1; offset = traversal.indexOf(from, offset + from.length)) to.copy(traversal, offset);
  await assert.rejects(importBoardArchive(traversal, destination), /path|relative/);
  await assert.rejects(importBoardArchive(await pack(files, { mode: 0o120777 }), destination), /links/);
  const oversized = await pack(files, { compress: true });
  for (let offset = 0; offset < oversized.length - 46; offset++) {
    if (oversized.readUInt32LE(offset) !== 0x02014b50) continue;
    const size = oversized.readUInt16LE(offset + 28), name = oversized.subarray(offset + 46, offset + 46 + size).toString();
    if (name.startsWith('assets/')) { oversized.writeUInt32LE(31 * 1024 * 1024, offset + 24); break; }
  }
  await assert.rejects(importBoardArchive(oversized, destination), /size limit/);
  assert.deepEqual(await readdir(destination), []);
});

test('imports cannot create a board too large for the normal save endpoint', async t => {
  const { source } = await fixture(t);
  const large = structuredClone(board);
  large.graph.nodes = Array.from({ length: 43 }, (_, i) => ({ id: `text-${i}`, type: 'text', position: { x: i * 400, y: 0 }, data: { text: 'x'.repeat(100000) } }));
  large.graph.edges = []; large.graph.groups = []; large.graph.runs = [];
  await assert.rejects(exportBoardArchive(large, source), /editable board content/);
});

test('format 9 round trips model GLBs and posters, including historical snapshots, and rejects malformed GLBs', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs');
  const { source, destination } = await fixture(t), saved = structuredClone(board), glb = '44444444-4444-4444-4444-444444444444.glb';
  const facts = { modeler: 'trellis', source: { nodeId: 'source-image', name: 'Robot' }, bytes: cubeGlb().length, usd: .3 };
  const model = { id: 'model', type: 'model', position: { x: 700, y: 200 }, data: { asset: glb, poster: historical, name: 'Robot 3D', ...facts } };
  saved.graph.nodes.push(model); saved.graph.runs[0].snapshot.push(structuredClone(model));
  await writeFile(path.join(source, glb), cubeGlb());
  const archive = await collect(await exportBoardArchive(saved, source)), files = await unpack(archive), manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 9); assert.ok(files.has('assets/' + glb));
  const imported = await importBoardArchive(archive, destination), output = imported.graph.nodes.find(n => n.type === 'model');
  assert.notEqual(output.data.asset, glb); assert.notEqual(output.data.poster, historical);
  for (const key of Object.keys(facts)) { assert.deepEqual(output.data[key], facts[key]); assert.deepEqual(imported.graph.runs[0].snapshot.at(-1).data[key], facts[key]); }
  assert.deepEqual(await readFile(path.join(destination, output.data.asset)), Buffer.from(cubeGlb()));
  assert.equal(imported.graph.runs[0].snapshot.at(-1).data.asset, output.data.asset); assert.equal(imported.graph.runs[0].snapshot.at(-1).data.poster, output.data.poster);
  manifest.version = 8; files.set('board.json', Buffer.from(JSON.stringify(manifest))); await assert.rejects(importBoardArchive(await pack(files), destination), /3D models/);
  manifest.version = 9;
  manifest.board.graph.nodes.at(-1).data.bytes = -1; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /Invalid model file size/);
  manifest.board.graph.nodes.at(-1).data.bytes = facts.bytes;
  const bad = Buffer.from(cubeGlb()); bad[0] = 0;
  const { createHash } = await import('node:crypto'); manifest.assets[glb].sha256 = createHash('sha256').update(bad).digest('hex'); files.set('assets/' + glb, bad); files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /GLB magic/);
});

test('FBX archives remap the model and poster, retain mesh settings and reject invalid FBX on either end', async t => {
  const { createHash } = await import('node:crypto');
  const { source, destination } = await fixture(t), saved = structuredClone(board), asset = '44444444-4444-4444-4444-444444444444.fbx';
  const bytes = await readFile(new URL('./fixtures/quad-cube.fbx', import.meta.url));
  const meshSettings = { version: 'p2', quad: true, texture: 'none', faces: 500, seed: 0 };
  const model = { id: 'model', type: 'model', position: { x: 700, y: 200 }, data: { asset, poster: historical, name: 'Robot 3D', meshSettings } };
  saved.graph.nodes.push(model); saved.graph.runs[0].snapshot.push(structuredClone(model));
  await writeFile(path.join(source, asset), bytes);
  const archive = await collect(await exportBoardArchive(saved, source));
  const imported = await importBoardArchive(archive, destination), data = imported.graph.nodes.at(-1).data;
  assert.match(data.asset, /\.fbx$/); assert.notEqual(data.asset, asset); assert.notEqual(data.poster, historical); assert.deepEqual(data.meshSettings, meshSettings);
  assert.deepEqual(imported.graph.runs[0].snapshot.at(-1).data, data);
  assert.deepEqual(await readFile(path.join(destination, data.asset)), bytes);
  const bad = Buffer.from(bytes); bad[0] = 0;
  await writeFile(path.join(source, asset), bad); await assert.rejects(exportBoardArchive(saved, source), /Invalid FBX magic/);
  const files = await unpack(archive), manifest = JSON.parse(files.get('board.json'));
  manifest.assets[asset].sha256 = createHash('sha256').update(bad).digest('hex'); files.set('assets/' + asset, bad); files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /Invalid FBX magic/);
});

test('format 10 round trips the images a run lists, remapped with the board, and refuses malformed or older-format lists', async t => {
  const { source, destination } = await fixture(t), saved = structuredClone(board), run = saved.graph.runs[0];
  run.inputs = [{ nodeId: 'reference', asset: current, label: 'Current reference', mask: true }, { asset: unused, template: 'Style' }];
  const archive = await collect(await exportBoardArchive(saved, source)), files = await unpack(archive), manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 10); assert.ok(files.has(`assets/${unused}`));
  const imported = await importBoardArchive(archive, destination), inputs = imported.graph.runs[0].inputs;
  assert.equal(inputs[0].asset, imported.graph.nodes[0].data.asset); assert.notEqual(inputs[1].asset, unused);
  assert.deepEqual(inputs.map(({ asset, ...input }) => input), [{ nodeId: 'reference', label: 'Current reference', mask: true }, { template: 'Style' }]);
  assert.deepEqual(await readFile(path.join(destination, inputs[1].asset)), png);
  manifest.version = 9; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /lists the images its generations used/);
  manifest.version = 10; manifest.board.graph.runs[0].inputs[0].asset = '../outside.png'; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /Invalid generation inputs/);
  // A run without a list (every local run, and cloud runs from before) keeps the older format.
  assert.equal(JSON.parse((await unpack(await collect(await exportBoardArchive(board, source)))).get('board.json')).version, 1);
});


test('format 11 retains video assets, historical posters and roles, and refuses older formats and malformed MP4', async t => {
  const { source, destination } = await fixture(t), video = '44444444-4444-4444-4444-444444444444.mp4';
  const bytes = Buffer.from([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,105,115,111,109]);
  await writeFile(path.join(source, video), bytes);
  const saved = structuredClone(board), node = { id: 'video', type: 'video', position: { x: 800, y: 0 }, data: { asset: video, poster: historical, name: 'Flight', videoModel: 'minimax', videoResolution: '768P', duration: 5.125, width: 1280, height: 720, uploaded: true, fileName: 'Flight.mp4', usd: .3 } };
  saved.graph.nodes.push(node); saved.graph.nodes.find(n => n.id === 'prompt').data = { text: 'Fly #1', task: 'video', videoRoles: { reference: 'start', video: 'reference' } };
  saved.graph.edges.push({ id: 'video-input', source: 'video', target: 'prompt' });
  saved.graph.runs[0].snapshot.push(node); saved.graph.runs[0].inputs = [{ nodeId: 'reference', asset: current, role: 'start', number: 1 }, { nodeId: 'video', asset: video, kind: 'video', role: 'reference', number: 2, duration: 5.125 }];
  const files = await unpack(await collect(await exportBoardArchive(saved, source))), manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 11); assert.ok(files.has('assets/' + video));
  const restored = await importBoardArchive(await pack(files), destination), result = restored.graph.nodes.find(n => n.id === 'video');
  assert.notEqual(result.data.asset, video); assert.notEqual(result.data.poster, historical); assert.deepEqual(await readFile(path.join(destination, result.data.asset)), bytes);
  assert.equal(restored.graph.runs[0].snapshot.find(n => n.id === 'video').data.asset, result.data.asset); assert.equal(restored.graph.runs[0].inputs[0].role, 'start');
  assert.equal(restored.graph.nodes.find(n => n.id === 'prompt').data.videoRoles.reference, 'start');
  assert.equal(restored.graph.nodes.find(n => n.id === 'prompt').data.videoRoles.video, 'reference');
  assert.equal(result.data.uploaded, true); assert.equal(result.data.width, 1280); assert.equal(result.data.duration, 5.125);
  assert.deepEqual(restored.graph.runs[0].inputs[1], { nodeId: 'video', asset: result.data.asset, kind: 'video', role: 'reference', number: 2, duration: 5.125 });
  const old = new Map(files); manifest.version = 10; old.set('board.json', Buffer.from(JSON.stringify(manifest))); await assert.rejects(importBoardArchive(await pack(old), destination), /video.*newer/);
  await writeFile(path.join(source, video), Buffer.from('not an mp4')); const bad = await collect(await exportBoardArchive(saved, source)); await assert.rejects(importBoardArchive(bad, destination), /MP4/);
});

test('board archive v13 round-trips the SVG attachment and remaps its asset', async t => {
  const { source, destination } = await fixture(t), saved = structuredClone(board);
  const svg = '33333333-3333-3333-3333-333333333333.svg', bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>Title</text></svg>');
  await writeFile(path.join(source, svg), bytes);
  saved.graph.nodes.find(node => node.id === 'output').data.svg = { asset: svg, bytes: bytes.length };
  const archive = await collect(await exportBoardArchive(saved, source)), entries = await unpack(archive);
  assert.equal(JSON.parse(entries.get('board.json')).version, 13);
  assert.deepEqual(entries.get(`assets/${svg}`), bytes);
  const restored = await importBoardArchive(archive, destination), attachment = restored.graph.nodes.find(node => node.id === 'output').data.svg;
  assert.notEqual(attachment.asset, svg);
  assert.equal(attachment.bytes, bytes.length);
  assert.deepEqual(await readFile(path.join(destination, attachment.asset)), bytes);
});

test('object-edit archives remap every asset and preserve history even if a prompt is deleted', async t => {
  const { source, destination } = await fixture(t), saved = structuredClone(board);
  const base = '44444444-4444-4444-4444-444444444444.png';
  await writeFile(path.join(source, base), png);
  const objectEdit = { action: 'move', source: current, mask: unused, marked: historical, base };
  saved.graph.nodes[1].data.objectEdit = objectEdit;
  saved.graph.runs[0].target = structuredClone(saved.graph.nodes[1]);
  const archive = await collect(await exportBoardArchive(saved, source)), files = await unpack(archive);
  const manifest = JSON.parse(files.get('board.json'));
  assert.equal(manifest.version, 14);
  const result = await importBoardArchive(archive, destination), remapped = result.graph.nodes[1].data.objectEdit;
  assert.equal(remapped.source, result.graph.nodes[0].data.asset);
  assert.deepEqual(remapped, result.graph.runs[0].target.data.objectEdit);
  assert.ok(result.assets.includes(remapped.base) && result.assets.includes(remapped.mask) && result.assets.includes(remapped.marked));
  assert.notEqual(remapped.base, base);
  assert.deepEqual(await readFile(path.join(destination, remapped.base)), png);
  saved.graph.nodes = saved.graph.nodes.filter(node => node.id !== 'prompt'); saved.graph.edges = []; saved.graph.groups = [];
  const historyOnly = await unpack(await collect(await exportBoardArchive(saved, source)));
  assert.ok(historyOnly.has(`assets/${base}`));
  manifest.version = 13; files.set('board.json', Buffer.from(JSON.stringify(manifest)));
  await assert.rejects(importBoardArchive(await pack(files), destination), /uses object edits/);
});
