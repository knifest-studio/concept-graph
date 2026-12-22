import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import * as Y from 'yjs';
import { archiveKey, keepFor, keepMost, keepNewest, moveFrom, perFile, readArchive, runsToMove, writeArchive } from '../cloud/run-archive.mjs';
import { legacyWait, lightAfter, quietFor } from '../cloud/compact.mjs';
import { unpack } from '../cloud/versions.mjs';
import { hasLightCards } from '../src/board-cards.mjs';
import { applyLocalGraph, readCloudGraph } from '../src/cloud-sync.mjs';
import { archivedCount, archiveFiles, RunArchive, withArchived } from '../src/run-archive.mjs';

// Only the Cloudflare base class is replaced; the room and Yjs run for real against an in-memory store and bucket.
let BoardRoom;
if (nodeModule.registerHooks) {
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'cloudflare:workers') return nextResolve(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent('export const env = {}; export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }'), shortCircuit: true };
    }
  });
  try { ({ BoardRoom } = await import('../cloud/worker.mjs')); }
  finally { hooks.deregister(); }
}
const runtimeTest = nodeModule.registerHooks ? test : test.skip;
const minute = 60 * 1000, hour = 60 * minute, day = 24 * hour;

const run = (id, ago, extra = {}, now = Date.now()) => ({ id, nodeId: 'p', provider: 'nano-banana', status: 'completed', label: `A robot ${id}`, startedAt: new Date(now - ago).toISOString(), outputIds: [`${id}-output-0`], by: { name: 'Artist' }, ...extra });
// `old` runs older than a week and `fresh` ones of today, a minute apart, oldest first: r0, r1, …
const history = (old, fresh, extra) => Array.from({ length: old + fresh }, (_, index) => run(`r${index}`, index < old ? 30 * day - index * minute : (old + fresh - index) * minute, extra));
const holding = (runs, nodes = ['p']) => { const doc = new Y.Doc(); doc.transact(() => { for (const value of runs) doc.getMap('runs').set(value.id, value); for (const id of nodes) doc.getMap('nodes').set(id, new Y.Map([['type', 'text']])); }); return doc; };
const ids = runs => runs.map(({ id }) => id);

test('runs older than a week leave once there are many, and the newest 500 always stay', () => {
  assert.deepEqual([keepFor, keepNewest, keepMost, moveFrom], [7 * day, 500, 2000, 500]);
  assert.deepEqual(runsToMove(holding(history(999, 0))), []);
  assert.deepEqual(ids(runsToMove(holding(history(1000, 0)))), ids(history(500, 0)));
  // Those of the last week stay, up to 2,000 of all.
  assert.deepEqual(runsToMove(holding(history(499, 900))), []); assert.deepEqual(ids(runsToMove(holding(history(500, 900)))), ids(history(500, 0)));
  assert.deepEqual(runsToMove(holding(history(0, 2499))), []); assert.deepEqual(ids(runsToMove(holding(history(0, 2500)))), Array.from({ length: 500 }, (_, index) => `r${index}`));
  // Exactly a week is not older than a week.
  const now = Date.now(), edge = ago => [...Array.from({ length: 500 }, (_, index) => run(`e${index}`, ago, {}, now)), ...history(0, 500)];
  assert.deepEqual(runsToMove(holding(edge(keepFor)), now), []); assert.equal(runsToMove(holding(edge(keepFor + 1)), now).length, 500);
});

test('what a card still shows of a run stays with it, and so does a run nobody has finished', () => {
  const runs = history(700, 500), change = (index, fields) => { runs[index] = { ...runs[index], ...fields }; };
  change(1, { status: 'running' }); change(2, { status: 'queued' });
  // The last run of a prompt and model failed: the card says so. Earlier failures and those of deleted prompts go.
  change(3, { nodeId: 'q', status: 'failed', error: 'Older' }); change(4, { nodeId: 'q', status: 'failed', error: 'Latest' }); change(5, { nodeId: 'q', provider: undefined, status: 'failed', error: 'Codex' });
  change(6, { nodeId: 'gone', status: 'failed', error: 'Deleted prompt' }); change(7, { status: 'failed', error: 'Answered by later runs' });
  change(8, { nodeId: 'mesh', provider: 'fal', report: { thin: 2 } });
  // A copy of a pose is one by its run too, even when the first image is gone.
  change(9, { nodeId: 'pose', task: 'pose', outputIds: ['gone'] });
  const doc = holding(runs, ['p', 'q', 'mesh']);
  // Values that are no runs at all stay as they are.
  doc.getMap('runs').set('odd', { nodeId: 'p' }); doc.getMap('runs').set('null', null); doc.getMap('runs').set('timeless', { id: 'timeless', nodeId: 'p', status: 'completed' }); doc.getMap('runs').set('other', run('x', 60 * day));
  const moved = new Set(ids(runsToMove(doc)));
  assert.deepEqual(ids(runs.slice(0, 10)).filter(id => !moved.has(id)), ['r1', 'r2', 'r4', 'r5', 'r8', 'r9']);
  assert.equal(moved.size, 700 - 6); assert.ok(['odd', 'null', 'timeless', 'x', 'r700'].every(id => !moved.has(id)));
});

function bucket() {
  const objects = new Map();
  return { objects,
    async put(key, body, { customMetadata = {}, httpMetadata } = {}) { objects.set(key, { key, body: new Uint8Array(body), customMetadata, httpMetadata, uploaded: new Date() }); },
    async get(key) { const object = objects.get(key); return object ? { ...object, arrayBuffer: async () => object.body.slice().buffer } : null; },
    async list({ prefix }) { return { objects: [...objects.values()].filter(object => object.key.startsWith(prefix)), truncated: false }; },
    async delete(keys) { for (const key of [keys].flat()) objects.delete(key); },
  };
}

test('a file holds its runs whole, says how many and from when, and only its own name finds it', async () => {
  const files = bucket(), runs = history(3, 0, { settings: { requested: { imageSize: '2K' }, list: [1, null, 'ї'] }, error: undefined }), now = Date.UTC(2026, 11, 22);
  const [file, entry] = await writeArchive(files, 'board-1', runs, now);
  assert.match(file, /^1797897600000-[\da-f]{8}$/); assert.deepEqual(entry, { runs: 3, from: runs[0].startedAt, to: runs[2].startedAt });
  assert.deepEqual([...files.objects].map(([key, { httpMetadata }]) => [key, httpMetadata]), [[`history/board-1/${file}`, { contentType: 'application/json', contentEncoding: 'gzip' }]]);
  assert.deepEqual(await readArchive(files, 'board-1', file), JSON.parse(JSON.stringify(runs)));
  await assert.rejects(readArchive(files, 'board-2', file), /history is missing/);
  for (const name of ['../versions/x', `${file}/x`, '1797897600000', '1797897600000-ABCDEF01', 'x-12345678', '']) assert.equal(archiveKey('board-1', name), null);
});

// One board's storage and bucket, opened as often as a test likes: each `open` is the room starting again.
function board(t) {
  const values = new Map(), files = bucket(), state = { sockets: [], saves: 0 };
  const storage = { kv: { get: key => values.get(key), put: (key, value) => values.set(key, structuredClone(value)), delete: key => values.delete(key) }, transactionSync: callback => { if (state.diskAway) throw new Error('disk is away'); state.saves++; return callback(); },
    get: async key => values.get(key), put: async (key, value) => { values.set(key, value); }, getAlarm: async () => null, setAlarm: async () => {}, deleteAll: async () => values.clear(), sync: async () => {} };
  const directory = { updateBoardStats() {}, libraryFor: async () => [], reportProblem: async () => {} };
  const open = async () => {
    const pending = [], room = new BoardRoom({ storage, id: { name: 'board-1' }, waitUntil: promise => pending.push(promise), blockConcurrencyWhile: callback => callback(), getWebSockets: () => state.sockets }, { FILES: files, Directory: { idFromName: name => name, get: () => directory } });
    room.getConnections = () => state.sockets;
    await room.onStart(); await Promise.all(pending);
    t.after(() => { room.deleted = true; room.document.destroy(); });
    return room;
  };
  const kept = () => [...files.objects.keys()].filter(key => key.startsWith('history/'));
  // No tab from before this release has been on the board for a day, nor anybody for an hour.
  const settle = () => { values.set('compact:first', Date.now() - legacyWait - hour); values.set('tabs:old', Date.now() - lightAfter); values.set('tabs:at', Date.now() - quietFor - 1000); };
  return { values, files, state, open, kept, settle };
}
const place = (doc, runs) => applyLocalGraph(doc, { nodes: [{ id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: 'A robot' } }], edges: [], groups: [], runs }, { nodes: [], edges: [], groups: [], runs: [] }, 'seed');
const artist = { name: 'Artist', email: 'artist@studio.example', color: '#123456' };
const everyRun = async (room, files) => { const all = readCloudGraph(room.document).runs; for (const { file } of archiveFiles(room.document)) all.push(...await readArchive(files, 'board-1', file)); return ids(all).sort(); };

runtimeTest('a board that becomes light leaves its old runs in files, and none is lost', async t => {
  const { values, files, open, kept, settle } = board(t), runs = history(1700, 600, { prompt: 'x'.repeat(500) }), first = await open();
  place(first.document, runs); await first.onSave();
  // Not while a tab from before this release may be about: it would not show them.
  assert.equal(first.document.getMap('runs').size, 2300); assert.deepEqual(kept(), []);
  settle(); const room = await open(), document = room.document;
  assert.equal(values.get('doc:epoch'), 1); assert.equal(hasLightCards(document), true);
  assert.equal(document.getMap('runs').size, 600); assert.deepEqual([kept().length, archiveFiles(document).map(({ runs }) => runs), archivedCount(document)], [2, [perFile, 700], 1700]);
  assert.deepEqual(await everyRun(room, files), ids(runs).sort());
  // The list is stored with the board, and the board as it was is among its versions with every run.
  const again = await open(); assert.deepEqual(archiveFiles(again.document), archiveFiles(document)); assert.equal(again.document.getMap('runs').size, 600);
  const [version] = [...files.objects.values()].filter(({ key }) => key.startsWith('versions/')), old = new Y.Doc(); Y.applyUpdate(old, await unpack(version.body)); assert.equal(old.getMap('runs').size, 2300);

  // An agent still counts and finds them.
  const ask = async (tool, args = {}) => { const answer = await room.mcp({ tool, args: { boardId: 'board-1', ...args }, user: artist }); return answer.error || answer.value; };
  assert.equal((await ask('list_runs', { limit: 3 })).total, 2300); assert.deepEqual(ids((await ask('list_runs', { limit: 3 })).runs), ['r2297', 'r2298', 'r2299']); assert.equal((await ask('get_board', { runs: 1 })).runCount, 2300);
  assert.deepEqual([(await ask('get_run', { runId: 'r5' })).prompt.length, (await ask('get_run', { runId: 'r2299' })).id, await ask('get_run', { runId: 'nobody' })], [500, 'r2299', 'Generation not found.']);

  // A version from before brings its cards back, not the runs that are in files; one that is nowhere else returns.
  const lost = run('lost', 2 * hour); old.getMap('runs').set('lost', lost); const { pack } = await import('../cloud/versions.mjs'); await files.put(version.key, await pack(Y.encodeStateAsUpdate(old)), version);
  document.getMap('nodes').delete('p');
  // What somebody adds while the files are read is in the version kept before the restore.
  const { get } = files; files.get = key => { if (key.startsWith('history/')) document.getMap('nodes').set('meanwhile', new Y.Map([['type', 'text']])); return get(key); };
  const answer = await room.restoreVersion({ id: version.key.split('/').pop(), user: artist }); assert.equal(answer.error, undefined); files.get = get;
  const before = new Y.Doc(); Y.applyUpdate(before, await unpack([...files.objects.values()].find(({ key, customMetadata }) => key.startsWith('versions/') && customMetadata.reason === 'before-restore').body)); assert.ok(before.getMap('nodes').has('meanwhile'));
  assert.equal(document.getMap('nodes').size, 1); assert.equal(document.getMap('runs').size, 601); assert.ok(document.getMap('runs').has('lost')); assert.equal(archivedCount(document), 1700);
  // A file that cannot be read hides its own runs only.
  await files.delete(kept()[0]); const found = await Promise.all(['r5', 'r1005'].map(runId => ask('get_run', { runId }))); assert.deepEqual(found.map(value => value === 'Generation not found.').sort(), [false, true]);
  await room.destroy(); assert.deepEqual([...files.objects.keys()].filter(key => !key.startsWith('backups/')), []);
});

runtimeTest('a board in use moves its old runs with a save, at most once an hour, and people see them leave together with the list', async t => {
  const { values, files, state, open, kept, settle } = board(t), room = await open(), tab = new Y.Doc(), seen = [];
  settle(); place(room.document, history(900, 500)); Y.applyUpdate(tab, Y.encodeStateAsUpdate(room.document));
  // Not while a tab from before this release is attached, not even one that has said nothing for days.
  state.sockets = [{ state: { cards: true } }, { state: {} }]; await room.onSave(); assert.equal(room.document.getMap('runs').size, 1400); assert.ok(Date.now() - values.get('tabs:old') < minute);
  state.sockets.pop(); settle();
  room.document.on('update', update => Y.applyUpdate(tab, update)); tab.on('afterTransaction', () => seen.push([tab.getMap('runs').size, archivedCount(tab)]));
  let { saves } = state; await room.onSave(); assert.equal(state.saves - saves, 2, 'with them, and once more without');
  assert.deepEqual([...new Set(seen.map(String))], ['500,900']); assert.equal(kept().length, 1); assert.equal(values.get('doc:epoch'), undefined);
  const stored = new Y.Doc(); Y.applyUpdate(stored, room.storedUpdate()); assert.deepEqual([stored.getMap('runs').size, archivedCount(stored)], [500, 900]);
  // More old runs an hour later, not sooner.
  room.document.transact(() => { for (const value of history(600, 0)) room.document.getMap('runs').set(`late-${value.id}`, { ...value, id: `late-${value.id}` }); });
  await room.onSave(); assert.equal(kept().length, 1);
  room.archiveLooked -= hour; await room.onSave(); assert.equal(kept().length, 2); assert.equal(archivedCount(room.document), 1500);
  ({ saves } = state); room.archiveLooked -= hour; await room.onSave(); assert.equal(state.saves - saves, 1, 'nothing left, nothing to store again');
  assert.equal((await everyRun(room, files)).length, 2000);
});

runtimeTest('a move that is cut off or refused loses no run, and one that changed meanwhile stays', async t => {
  const { files, state, open, kept, settle } = board(t), runs = history(900, 500), room = await open(); place(room.document, runs); await room.onSave(); settle();
  // The bucket is away: the board is saved with everything it has, and before anything waits for the bucket.
  const put = files.put, stored = new Y.Doc(); files.put = async (key, ...given) => { if (key.startsWith('history/')) { Y.applyUpdate(stored, room.storedUpdate()); throw new Error('R2 is away'); } return put(key, ...given); };
  room.archiveLooked = 0; room.document.getMap('meta').set('touched', 1); await room.onSave(); assert.equal(stored.getMap('meta').get('touched'), 1);
  assert.equal(room.document.getMap('runs').size, 1400); assert.deepEqual([kept(), archiveFiles(room.document)], [[], []]); files.put = put;
  // The room stops once the file is written and before the board is: the next one still has the runs, and moves them again.
  files.put = (key, ...given) => { if (key.startsWith('history/')) state.diskAway = true; return put(key, ...given); };
  room.archiveLooked = 0; await assert.rejects(room.onSave(), /disk is away/); state.diskAway = false; files.put = put; assert.equal(kept().length, 1);
  const next = await open(); assert.equal(next.document.getMap('runs').size, 1400); await next.onSave();
  assert.equal(kept().length, 2); assert.equal(archiveFiles(next.document).length, 1); assert.deepEqual(await everyRun(next, files), ids(runs).sort());
  // A tab that followed the first room brings its list along: both files count, and each run is shown once.
  const both = new Y.Doc(); Y.applyUpdate(both, Y.encodeStateAsUpdate(next.document)); Y.applyUpdate(both, Y.encodeStateAsUpdate(room.document)); assert.equal(archiveFiles(both).length, 2); assert.equal(both.getMap('runs').size, 500);

  const other = board(t), busy = await other.open(); other.settle(); place(busy.document, runs);
  const write = other.files.put; other.files.put = async (key, ...given) => { if (key.startsWith('history/')) busy.document.getMap('runs').set('r3', { ...runs[3], label: 'Renamed' }); return write(key, ...given); };
  await busy.onSave(); assert.deepEqual([busy.document.getMap('runs').size, busy.document.getMap('runs').get('r3').label], [501, 'Renamed']);
  const archive = new RunArchive({ doc: busy.document, load: file => readArchive(other.files, 'board-1', file), changed() {} }); while (archive.loading) await new Promise(resolve => setTimeout(resolve, 5));
  const shown = withArchived(readCloudGraph(busy.document).runs, archive.runs); assert.equal(shown.length, 1400); assert.deepEqual(ids(shown), ids(runs)); assert.equal(shown[3].label, 'Renamed'); archive.stop();
});

test('a tab shows the runs of every file with the board’s own, in order, and counts them before they arrive', async () => {
  const runs = history(6, 2), doc = new Y.Doc(), files = { a: runs.slice(0, 3), b: runs.slice(3, 6) }, asked = [], waiting = {}; let changes = 0;
  const load = file => { asked.push(file); return new Promise((resolve, reject) => { waiting[file] = { give: () => resolve(structuredClone(files[file])), fail: status => reject(Object.assign(new Error('No'), { status })) }; }); };
  const settled = () => new Promise(resolve => setTimeout(resolve, 5)), own = () => readCloudGraph(doc).runs, shown = () => withArchived(own(), archive.runs);
  place(doc, runs.slice(6)); const archive = new RunArchive({ doc, load, changed: () => { changes++; }, retryDelays: [1, 60000] }), missing = () => archive.missing(shown().length, own().length);
  // Nothing is asked for before the board says there is something.
  assert.deepEqual([asked, shown(), missing()], [[], own(), 0]); assert.equal(withArchived(own().slice(), archive.runs).length, 2);
  doc.transact(() => { doc.getMap('archive').set('b', { runs: 3 }); doc.getMap('archive').set('a', { runs: 3 }); });
  assert.deepEqual(asked, ['a', 'b']); assert.equal(missing(), 6);
  // The editor hears once all that is on its way has arrived.
  waiting.b.give(); await settled(); assert.deepEqual([changes, missing()], [0, 3]);
  waiting.a.fail(500); await settled(); assert.deepEqual([asked, missing()], [['a', 'b', 'a'], 3]);
  const held = archive.runs; waiting.a.give(); await settled(); assert.ok(changes >= 1); assert.notEqual(archive.runs, held);
  assert.deepEqual(ids(shown()), ids(runs)); assert.equal(missing(), 0);

  // Runs that leave while the board is open never vanish from it, not even until their file is here.
  const before = changes; doc.transact(() => { for (const { id } of runs.slice(6, 7)) doc.getMap('runs').delete(id); doc.getMap('archive').set('c', { runs: 1 }); });
  assert.deepEqual([ids(shown()), missing(), asked.at(-1)], [ids(runs), 0, 'c']); assert.equal(own().length, 1);
  // A file that is not there is not asked for again.
  waiting.c.fail(404); await settled(); assert.equal(changes, before + 1); assert.deepEqual([asked.filter(file => file === 'c').length, missing(), shown().length], [1, 0, 8]);
  // A closed board asks for nothing more.
  doc.getMap('archive').set('d', { runs: 1 }); waiting.d.fail(500); archive.stop(); await settled(); doc.getMap('archive').set('e', { runs: 1 });
  assert.equal(asked.at(-1), 'd'); assert.equal(archive.timers.size, 0);
});

test('a run that is in two files is shown as the later one has it, and one that has just left the board as it was there', async () => {
  const [old, left] = history(2, 0), files = { '1797897600000-ffffffff': [old, left], '1797897600001-00000000': [{ ...old, label: 'Renamed' }] };
  for (const order of [Object.keys(files), Object.keys(files).reverse()]) {
    const doc = new Y.Doc(), give = {}; place(doc, [{ ...left, label: 'Now' }]);
    const archive = new RunArchive({ doc, load: file => new Promise(resolve => { give[file] = () => resolve(structuredClone(files[file])); }), changed() {} });
    doc.transact(() => { for (const file of order) doc.getMap('archive').set(file, { runs: files[file].length }); doc.getMap('runs').delete(left.id); });
    for (const file of order) { give[file](); await new Promise(resolve => setTimeout(resolve, 5)); }
    assert.deepEqual([old, left].map(({ id }) => archive.runs.get(id).label), ['Renamed', 'Now']); assert.equal(archive.runs.size, 2); archive.stop();
  }
});

test('an edit made while runs leave the board does not bring them back', () => {
  const room = new Y.Doc(), tab = new Y.Doc(); place(room, history(3, 1)); Y.applyUpdate(tab, Y.encodeStateAsUpdate(room));
  const base = readCloudGraph(tab), edited = { ...base, nodes: base.nodes.map(node => ({ ...node, position: { x: 9, y: 9 } })) };
  room.transact(() => { for (const id of ['r0', 'r1', 'r2']) room.getMap('runs').delete(id); }); Y.applyUpdate(tab, Y.encodeStateAsUpdate(room, Y.encodeStateVector(tab)));
  applyLocalGraph(tab, edited, base, 'edit'); Y.applyUpdate(room, Y.encodeStateAsUpdate(tab, Y.encodeStateVector(room)));
  const after = readCloudGraph(room); assert.deepEqual([ids(after.runs), after.nodes[0].position], [['r3'], { x: 9, y: 9 }]);
});
