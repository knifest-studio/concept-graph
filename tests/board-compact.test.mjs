import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import { compactEvery, compactFrom, compactionDue, diedWait, holds, legacyWait, lightAfter, memoryEstimate, NotRebuildable, quietFor, rebuild, staleEpoch, structCount, takeApart, urgentBytes, warnBytes, weigh } from '../cloud/compact.mjs';
import { unpack } from '../cloud/versions.mjs';
import { cardsFormat, hasLightCards } from '../src/board-cards.mjs';
import { applyLocalGraph, readCloudGraph } from '../src/cloud-sync.mjs';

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
const hour = 60 * 60 * 1000, day = 24 * hour, mb = 1024 * 1024;

// A board as people leave it: every card moved many times, some removed. Each move leaves two dead records behind.
function busyBoard(doc, { cards = 600, moves = 8, text = 'x'.repeat(1800) } = {}) {
  const nodes = doc.getMap('nodes');
  doc.transact(() => {
    for (let index = 0; index < cards; index++) {
      const node = new Y.Map(), data = new Y.Map();
      nodes.set(`n${index}`, node);
      node.set('type', 'text'); node.set('x', 0); node.set('y', 0); node.set('page', 'page-1'); node.set('data', data);
      data.set('text', `${index} ${text}`);
    }
  });
  for (let move = 1; move <= moves; move++) doc.transact(() => { for (const node of nodes.values()) { node.set('x', move); node.set('y', -move); } });
  doc.transact(() => { for (let index = 0; index < cards; index += 10) nodes.delete(`n${index}`); });
  doc.getMap('runs').set('r1', { id: 'r1', status: 'completed', outputIds: ['a', 'b'], settings: { requested: { imageSize: '2K' } } });
  doc.getMap('edges').set('e1', { source: 'n1', target: 'n2' });
  doc.getMap('meta').set('libraryCopied', true);
}
const contents = doc => { for (const name of ['nodes', 'edges', 'groups', 'pages', 'sections', 'templates', 'runs', 'archive', 'meta']) doc.getMap(name); return doc.toJSON(); };

test('a rebuilt document holds the same board, shared types and odd values included, and none of its history', () => {
  const doc = new Y.Doc(), fresh = new Y.Doc();
  busyBoard(doc, { cards: 40, moves: 5 });
  const odd = new Y.Map(), list = new Y.Array(), words = new Y.Text();
  doc.getMap('groups').set('g1', odd);
  odd.set('nodeIds', list); list.push(['n1', 'n2']); list.push([new Y.Map([['deep', 1]])]);
  odd.set('title', words); words.insert(0, 'bold plain'); words.format(0, 4, { bold: true });
  odd.set('missing', undefined); odd.set('nan', NaN); odd.set('bytes', new Uint8Array([1, 2, 255])); odd.set('2', 'second'); odd.set('1', 'first');
  odd.set('nested', { b: 1, a: [null, { c: undefined }], '': 'empty key' });
  odd.set('gone', 'x'); odd.delete('gone');
  const before = weigh(doc, Y.encodeStateAsUpdate(doc).length), expected = contents(doc);
  assert.ok(before.dead > before.structs / 2);

  const roots = takeApart(doc);
  assert.equal(holds(doc, roots), true);
  rebuild(fresh, roots);
  assert.equal(holds(fresh, roots), true);
  assert.deepEqual(contents(fresh), expected);
  const group = fresh.getMap('groups').get('g1'), node = fresh.getMap('nodes').get('n1');
  assert.ok(node instanceof Y.Map && node.get('data') instanceof Y.Map && group.get('nodeIds') instanceof Y.Array && group.get('nodeIds').get(2) instanceof Y.Map && group.get('title') instanceof Y.Text);
  assert.deepEqual(group.get('title').toDelta(), [{ insert: 'bold', attributes: { bold: true } }, { insert: ' plain' }]);
  assert.deepEqual([...group.keys()], [...odd.keys()]);
  assert.ok(group.has('missing') && group.get('missing') === undefined && Number.isNaN(group.get('nan')) && !group.has('gone'));
  assert.deepEqual([...group.get('bytes')], [1, 2, 255]);
  // One author wrote it once: no dead records, and far fewer of them.
  const after = weigh(fresh, Y.encodeStateAsUpdate(fresh).length);
  assert.equal(after.dead, 0); assert.equal(fresh.store.clients.size, 1);
  assert.ok(after.structs < before.structs / 2 && after.bytes < before.bytes);
  assert.equal(structCount(fresh), after.structs); assert.equal(memoryEstimate(after.structs, 10), after.structs * 175 + 40);

  // Any difference is noticed: a changed value, a missing or an extra entry, something at another root.
  fresh.getMap('nodes').get('n1').get('data').set('text', 'other');
  assert.equal(holds(fresh, roots), false);
  const again = () => { const copy = new Y.Doc(); rebuild(copy, roots); return copy; };
  const less = again(); less.getMap('edges').delete('e1'); assert.equal(holds(less, roots), false);
  const more = again(); more.getMap('runs').set('r2', {}); assert.equal(holds(more, roots), false);
  const elsewhere = again(); elsewhere.getArray('extra').push([1]); assert.equal(holds(elsewhere, roots), false);
  const typed = again(); typed.getMap('groups').get('g1').set('nodeIds', ['n1', 'n2', { deep: 1 }]); assert.equal(holds(typed, roots), false);
});

test('a document with anything the board does not keep is never rebuilt', () => {
  const unknown = new Y.Doc(); unknown.getMap('nodes').set('n', 1); unknown.getArray('comments').push(['hello']);
  assert.throws(() => takeApart(unknown), NotRebuildable);
  const list = new Y.Doc(); list.getArray('nodes').push([1]);
  assert.throws(() => takeApart(Object.assign(new Y.Doc(), {}) && (() => { const loaded = new Y.Doc(); Y.applyUpdate(loaded, Y.encodeStateAsUpdate(list)); return loaded; })()), NotRebuildable);
  const xml = new Y.Doc(); xml.getMap('nodes').set('n', new Y.XmlFragment());
  assert.throws(() => takeApart(xml), NotRebuildable);
  const embedded = new Y.Doc(), text = new Y.Text(); embedded.getMap('nodes').set('n', text); text.insertEmbed(0, new Y.Map());
  assert.throws(() => takeApart(embedded), NotRebuildable);
  // A root that was only ever named holds nothing and is no obstacle.
  const named = new Y.Doc(); named.getMap('nodes').set('n', 1); named.getText('document');
  assert.deepEqual(takeApart(named).map(([name, entries]) => [name, entries.length]), [['nodes', 1]]);
});

test('a rebuild waits for real history, a day since the last, an empty and quiet room and old tabs to be gone', () => {
  const now = 100 * day, heavy = () => ({ structs: 1000, dead: 600, bytes: 20 * mb }), facts = { storedBytes: 2 * mb, sockets: 0, last: now - 2 * day, first: now - 5 * day, tabsAt: now - 2 * hour, now };
  let weighed = 0;
  const due = (extra, weight = heavy) => compactionDue({ ...facts, ...extra }, () => { weighed++; return weight(); });
  assert.deepEqual(due({}), { weight: heavy(), light: false });
  assert.deepEqual(due({ last: undefined, tabsAt: undefined, hold: now }), { weight: heavy(), light: false });
  // A small board and one rebuilt lately are not even weighed.
  weighed = 0;
  assert.equal(due({ storedBytes: compactFrom - 1 }).wait, 'small');
  assert.equal(due({ last: now - compactEvery + 1 }).wait, 'rebuilt recently');
  assert.equal(due({ hold: now + 1 }).wait, 'rebuilt recently');
  assert.equal(weighed, 0);
  assert.equal(due({}, () => ({ structs: 1000, dead: 249, bytes: 20 * mb })).wait, 'little history');
  assert.ok(due({}, () => ({ structs: 1000, dead: 250, bytes: 20 * mb })).weight);
  assert.equal(due({ sockets: 1 }).wait, 'tabs are attached');
  assert.equal(due({ tabsAt: now - quietFor + 1 }).wait, 'tabs were here a moment ago');
  assert.equal(due({ first: now - legacyWait + 1 }).wait, 'old tabs may return');
  assert.equal(due({ first: undefined }).wait, 'old tabs may return');
  // A board close to the room's limit waits for none of them, only for a day since the last attempt.
  const urgent = () => ({ structs: 1000, dead: 600, bytes: urgentBytes });
  assert.deepEqual(due({ light: true, sockets: 3, tabsAt: now, first: now }, urgent), { weight: urgent(), light: true, urgent: true });
  assert.equal(due({ last: now - hour }, urgent).wait, 'rebuilt recently');
  assert.equal(due({ light: true }, () => ({ structs: 1000, dead: 200, bytes: urgentBytes })).wait, 'little history');
  assert.ok(warnBytes < urgentBytes && urgentBytes < 128 * mb && diedWait > compactEvery);

  // Light cards are reason enough by themselves, however little history there is, but only when no tab from before them has
  // been here for a day; until then a rebuild that is due anyway leaves the cards as they are.
  const calm = () => ({ structs: 1000, dead: 0, bytes: 20 * mb });
  assert.equal(due({ oldTabsAt: undefined }, calm).wait, 'little history'); assert.equal(due({ oldTabsAt: now - lightAfter + 1 }, calm).wait, 'little history');
  assert.deepEqual(due({ oldTabsAt: now - lightAfter + 1 }), { weight: heavy(), light: false });
  assert.deepEqual(due({ oldTabsAt: now - lightAfter }, calm), { weight: calm(), light: true });
  // It waits for the same quiet as any other rebuild, except on a board close to the limit.
  assert.equal(due({ oldTabsAt: now - day, sockets: 1 }, calm).wait, 'tabs are attached'); assert.equal(due({ oldTabsAt: now - day, tabsAt: now }, calm).wait, 'tabs were here a moment ago');
  // That one does not wait for the last old tab either: one forgotten in the background would keep it at the limit.
  const pressed = () => ({ ...calm(), bytes: urgentBytes });
  for (const oldTabsAt of [now - day, now, undefined]) assert.deepEqual(due({ oldTabsAt, sockets: 1 }, pressed), { weight: pressed(), light: true, urgent: true });
  assert.equal(due({ oldTabsAt: now, last: now - hour }, pressed).wait, 'rebuilt recently');
  // A light board is rebuilt for its history only, and stays light.
  assert.equal(due({ light: true, oldTabsAt: now - day }, calm).wait, 'little history'); assert.deepEqual(due({ light: true }), { weight: heavy(), light: true });
});

test('a tab may sync only with the document it holds: none yet, or the one of this epoch', () => {
  // [what the tab sends, the board's epoch, refused]
  for (const [given, epoch, stale] of [[null, 0, false], [null, 1, true], ['new', 0, false], ['new', 7, false], ['0', 0, false], ['3', 3, false], ['2', 3, true], ['4', 3, true], ['0', 1, true],
    ['', 0, true], ['1e0', 1, true], ['-1', 0, true], ['01', 1, false], ['1.0', 1, true], ['NaN', 0, true], ['12345678901', 0, true]]) assert.equal(staleEpoch(given, epoch), stale, `${given} at ${epoch}`);
});

function bucket() {
  const objects = new Map();
  return { objects,
    async put(key, body, { customMetadata = {} } = {}) { objects.set(key, { key, body: new Uint8Array(body), customMetadata, uploaded: new Date() }); },
    async get(key) { const object = objects.get(key); return object ? { ...object, arrayBuffer: async () => object.body.slice().buffer } : null; },
    async list({ prefix }) { return { objects: [...objects.values()].filter(object => object.key.startsWith(prefix)), truncated: false }; },
    async delete(keys) { for (const key of [keys].flat()) objects.delete(key); },
  };
}
function connection() {
  return { id: crypto.randomUUID(), readyState: 1, state: null, sent: [], closed: null,
    setState(update) { this.state = typeof update === 'function' ? update(this.state) : update; return this.state; },
    send(message) { this.sent.push(message); }, close(code, reason) { this.closed = [code, reason]; } };
}
const custom = socket => socket.sent.filter(message => typeof message === 'string').map(message => JSON.parse(message.slice(6)));
const syncUpdate = doc => { const encoder = encoding.createEncoder(); encoding.writeVarUint(encoder, 0); syncProtocol.writeUpdate(encoder, Y.encodeStateAsUpdate(doc)); return encoding.toUint8Array(encoder); };

// One board's storage and bucket, opened as often as a test likes: each `open` is the room starting again.
function board(t) {
  const values = new Map(), files = bucket(), told = [], state = { sockets: [], synced: 0 };
  const storage = { kv: { get: key => values.get(key), put: (key, value) => values.set(key, structuredClone(value)), delete: key => values.delete(key) }, transactionSync: callback => { if (state.diskAway) throw new Error('disk is away'); return callback(); },
    get: async key => values.get(key), put: async (key, value) => { values.set(key, value); }, getAlarm: async () => null, setAlarm: async () => {}, deleteAll: async () => values.clear(), sync: async () => { state.synced++; } };
  const directory = { updateBoardStats() {}, libraryFor: async () => [], reportProblem: async problem => { told.push(problem); } };
  const open = async before => {
    const pending = [], room = new BoardRoom({ storage, id: { name: 'board-1' }, waitUntil: promise => pending.push(promise), blockConcurrencyWhile: callback => callback(), getWebSockets: () => state.sockets },
      { FILES: files, Directory: { idFromName: name => name, get: () => directory } });
    room.getConnections = () => state.sockets;
    before?.(room);
    await room.onStart();
    await Promise.all(pending);
    t.after(() => { room.deleted = true; room.document.destroy(); });
    return room;
  };
  // A tab says which document it holds and, since light cards, which form of them it can read.
  const connect = (room, epoch, cards) => {
    const socket = connection();
    room.onConnect(socket, { request: new Request(`http://localhost/parties/board-room/board-1?_pk=${socket.id}${epoch === undefined ? '' : `&epoch=${epoch}`}${cards === undefined ? '' : `&cards=${cards}`}`, { headers: { 'x-concept-graph-role': 'edit', 'x-concept-graph-email': `${socket.id}@mail.example` } }) });
    return socket;
  };
  const storedBytes = () => { let size = 0; for (let index = 0; index < (values.get('doc:count') || 0); index++) size += values.get(`doc:${index}`).length; return size; };
  // Three days and a quiet hour have passed since this code first opened the board.
  const settle = () => { values.set('compact:first', Date.now() - legacyWait - hour); values.set('tabs:at', Date.now() - quietFor - 1000); };
  return { values, files, told, state, open, connect, storedBytes, settle };
}

runtimeTest('a room that starts quiet and empty rebuilds a board heavy with history and keeps the old one as a version', async t => {
  const { values, files, told, state, open, storedBytes, settle } = board(t), start = Date.now();
  const first = await open();
  busyBoard(first.document);
  await first.onSave();
  // Loading merges some neighbouring dead records, so the board is weighed as the room finds it at its next start.
  const asStored = room => { const doc = new Y.Doc(); Y.applyUpdate(doc, room.storedUpdate()); t.after(() => doc.destroy()); return doc; };
  const expected = contents(first.document), bloated = storedBytes(), before = weigh(asStored(first), bloated);
  assert.ok(bloated >= compactFrom && before.dead > before.structs / 2);
  assert.equal(values.get('doc:epoch'), undefined);
  files.objects.clear();

  // Not while old tabs may still return: this code has known the board for a moment only.
  const early = await open();
  assert.ok(values.get('compact:first') >= start);
  assert.equal(values.get('doc:epoch'), undefined); assert.equal(weigh(early.document, bloated).dead, before.dead); assert.equal(files.objects.size, 0);
  // Not while a tab is attached, awake or asleep.
  settle();
  state.sockets = [connection()];
  await open();
  assert.equal(values.get('doc:epoch'), undefined);
  // Not within an hour of a tab joining or leaving: whoever lost their connection for a moment keeps what they did.
  state.sockets = []; values.set('tabs:at', Date.now() - quietFor + 60000);
  await open();
  assert.equal(values.get('doc:epoch'), undefined); assert.equal(values.get('compact:at'), undefined); assert.equal(state.synced, 0);

  settle();
  const rebuilt = await open();
  assert.equal(values.get('doc:epoch'), 1);
  assert.deepEqual(contents(rebuilt.document), expected);
  const after = weigh(rebuilt.document, storedBytes());
  assert.equal(after.dead, 0); assert.ok(after.structs < before.structs / 2 && storedBytes() < bloated);
  assert.ok(rebuilt.document.getMap('nodes').get('n1').get('data') instanceof Y.Map && rebuilt.document.awareness);
  // The attempt was on disk before the work, and is no longer open.
  assert.equal(state.synced, 1); assert.ok(values.get('compact:at') >= start); assert.equal(values.has('compact:trying'), false);
  // What is stored is the rebuilt document, whole.
  const stored = new Y.Doc(); Y.applyUpdate(stored, rebuilt.storedUpdate());
  assert.deepEqual(contents(stored), expected); assert.equal(weigh(stored, 0).dead, 0);
  // The board as it was is among its versions (the day's backup was taken at its first save).
  const kept = [...files.objects.values()];
  assert.deepEqual(kept.map(object => [object.key.split('/')[0], object.customMetadata.reason]), [['versions', 'auto']]);
  const old = new Y.Doc(); Y.applyUpdate(old, await unpack(kept.find(object => object.key.startsWith('versions/')).body));
  assert.deepEqual(contents(old), expected); assert.equal(weigh(old, 0).dead, before.dead);
  // A board that was far from the limit is rebuilt in silence.
  assert.deepEqual(told, []);

  // Edits after a rebuild are saved and loaded as ever, and the next start leaves a fresh document alone.
  rebuilt.document.getMap('nodes').get('n1').set('x', 500);
  await rebuilt.onSave();
  values.delete('compact:at');
  const next = await open();
  assert.equal(next.document.getMap('nodes').get('n1').get('x'), 500); assert.equal(values.get('doc:epoch'), 1); assert.equal(told.length, 0);
});

runtimeTest('a board that cannot be rebuilt opens as it is, and the owner hears why once a day at most', async t => {
  const { values, files, told, open, settle } = board(t);
  const first = await open();
  busyBoard(first.document);
  first.document.getArray('comments').push(['kept elsewhere']);
  await first.onSave();
  const expected = contents(first.document), dead = (() => { const doc = new Y.Doc(); Y.applyUpdate(doc, first.storedUpdate()); return weigh(doc, 0).dead; })();
  settle();
  const second = await open();
  assert.equal(values.get('doc:epoch'), undefined);
  second.document.getArray('comments');
  assert.deepEqual(contents(second.document), expected); assert.deepEqual(second.document.getArray('comments').toArray(), ['kept elsewhere']); assert.equal(weigh(second.document, 0).dead, dead);
  assert.deepEqual(told.map(({ source, kind, error }) => [source, kind, error]), [['site', 'compact_failed', 'A board’s document could not be rebuilt: Unknown root comments.']]);
  assert.equal(values.has('compact:trying'), false);
  // It is not tried again at every start.
  const versions = files.objects.size;
  await open();
  assert.equal(told.length, 1); assert.equal(files.objects.size, versions);
});

runtimeTest('a rebuild that never finished is not repeated at the next start; the owner hears and it waits a week', async t => {
  const { values, files, told, open, settle } = board(t);
  const first = await open();
  busyBoard(first.document);
  await first.onSave();
  settle();
  // The room went down in the middle of an attempt: its record is all that is left of it.
  const at = Date.now() - 2 * day;
  values.set('compact:at', at); values.set('compact:trying', at);
  const versions = files.objects.size, second = await open();
  assert.equal(values.get('doc:epoch'), undefined); assert.equal(files.objects.size, versions); assert.ok(weigh(second.document, 0).dead > 0);
  assert.deepEqual(told.map(({ source, kind, board }) => [source, kind, board]), [['site', 'compact_died', 'board-1']]);
  assert.equal(values.has('compact:trying'), false);
  assert.ok(Math.abs(values.get('compact:hold') - Date.now() - diedWait) < 5000);
  await open();
  assert.equal(values.get('doc:epoch'), undefined); assert.equal(told.length, 1);
  // A week on it is tried again.
  values.set('compact:hold', Date.now() - 1);
  await open();
  assert.equal(values.get('doc:epoch'), 1); assert.deepEqual(told.map(problem => problem.kind), ['compact_died']);
  // A version that cannot be kept stops the attempt before anything is touched.
  values.delete('compact:at'); values.set('doc:epoch', 0);
  const again = await open();
  busyBoard(again.document, { cards: 600, moves: 8, text: 'y'.repeat(1800) });
  await again.onSave();
  values.delete('compact:at'); settle();
  files.put = async () => { throw new Error('bucket is away'); };
  const kept = await open();
  assert.equal(values.get('doc:epoch'), 0); assert.ok(weigh(kept.document, 0).dead > 0); assert.equal(values.has('compact:trying'), false);
});

runtimeTest('a board close to the room’s limit is rebuilt under open tabs, and each is told to open it anew', async t => {
  const { values, told, state, open, connect, settle } = board(t);
  const first = await open();
  busyBoard(first.document);
  await first.onSave();
  settle();
  // Two tabs are attached when the room starts: one from before epochs, one that follows them.
  const old = connection(), current = connection();
  old.state = { role: 'edit', email: 'old@mail.example', legacy: true }; current.state = { role: 'owner', email: 'current@mail.example' };
  state.sockets = [old, current];
  await open();
  assert.equal(values.get('doc:epoch'), undefined); assert.equal(old.closed, null);
  // The same board weighed as close to the limit: the room's own start rebuilds it under both.
  let pressed;
  const room = await open(starting => { const due = starting.rebuildDue.bind(starting); starting.rebuildDue = (...given) => { due(...given); return { weight: pressed = { ...weigh(starting.document, 0), bytes: urgentBytes } }; }; });
  assert.equal(values.get('doc:epoch'), 1); assert.equal(weigh(room.document, 0).dead, 0);
  assert.deepEqual([old.state.stale, old.state.role, old.closed, custom(old)], [true, 'view', [4429, 'Board document renewed'], []]);
  assert.deepEqual([current.state.stale, current.state.role, current.closed, custom(current)], [true, 'view', [4410, 'Board document renewed'], [{ type: 'renewed', epoch: 1 }]]);
  // The owner was warned about a board this heavy, so hears that it is done: the board's ID and no name.
  assert.deepEqual(told.map(({ source, kind, board }) => [source, kind, board]), [['notice', 'board_compacted', 'board-1']]);
  assert.match(told[0].error, /^A board’s document was rebuilt without its edit history: about 80 → \d+ MiB in memory\.$/);
  assert.deepEqual(told[0].facts, { records: `${pressed.structs} → ${structCount(room.document)}`, epoch: 1 });
  // A tab that was turned away changed nothing: its leaving neither saves the board nor counts as a tab having been here.
  let saves = 0; room.onSave = async () => { saves++; };
  const before = values.get('tabs:at');
  state.sockets = [];
  await room.onClose(current, 4410, 'Board document renewed', true); await room.onClose(old, 4429, 'Board document renewed', true);
  assert.equal(values.get('tabs:at'), before); assert.equal(saves, 0);
  const back = connect(room, 'new');
  assert.equal(back.closed, null);
  await room.onClose(back, 1000, '', true);
  assert.ok(values.get('tabs:at') > before); assert.equal(saves, 1);
});

runtimeTest('people at work keep a board from being rebuilt when its room is stopped under them', async t => {
  const { values, state, open, connect, settle } = board(t);
  const first = await open();
  busyBoard(first.document);
  await first.onSave();
  settle();
  // A tab joined long ago and has been attached since; what it sends shows that it is still here.
  const tab = connect(first, 'new'), edit = new Y.Doc(); t.after(() => edit.destroy());
  settle(); first.tabsNoted = 0;
  edit.getMap('meta').set('touched', 1);
  first.onMessage(tab, syncUpdate(edit));
  const seen = values.get('tabs:at');
  assert.ok(Date.now() - seen < 5000);
  // Noted at most every five minutes, however much arrives.
  values.set('tabs:at', 1); first.onMessage(tab, syncUpdate(edit));
  assert.equal(values.get('tabs:at'), 1);
  first.tabsNoted = 0; values.set('tabs:at', seen - 6 * 60 * 1000); first.onMessage(tab, syncUpdate(edit));
  assert.ok(values.get('tabs:at') >= seen);
  await first.onSave();
  // The room is stopped without a word (a new release, a reset): no socket is left, nothing was closed.
  state.sockets = [];
  await open();
  assert.equal(values.get('doc:epoch'), undefined); assert.equal(values.get('compact:at'), undefined);
  // The same start after a quiet hour does rebuild.
  values.set('tabs:at', Date.now() - quietFor - 1000);
  await open();
  assert.equal(values.get('doc:epoch'), 1);
});

runtimeTest('a rebuilt document that cannot be stored is dropped: the room carries on with the board as it was', async t => {
  const { values, told, state, open, settle } = board(t);
  const first = await open();
  busyBoard(first.document);
  await first.onSave();
  const expected = contents(first.document);
  settle();
  state.diskAway = true;
  const room = await open();
  state.diskAway = false;
  assert.equal(values.get('doc:epoch'), undefined); assert.equal(values.has('compact:trying'), false);
  assert.deepEqual(contents(room.document), expected); assert.ok(weigh(room.document, 0).dead > 0);
  assert.deepEqual(told.map(({ kind, error }) => [kind, error]), [['compact_failed', 'A board’s document could not be rebuilt: disk is away']]);
  // What the room holds is the stored document itself, so edits go on merging with it.
  room.document.getMap('nodes').get('n1').set('x', 77);
  await room.onSave();
  const again = await open();
  assert.equal(again.document.getMap('nodes').get('n1').get('x'), 77);
});

runtimeTest('after a rebuild only tabs holding the new document may sync; the rest are told to open the board anew', async t => {
  const { values, open, connect, settle } = board(t);
  const first = await open();
  // Before any rebuild every tab is let in, and the room notes that a tab was here.
  const legacy = connect(first), fresh = connect(first, 'new'), current = connect(first, 0);
  assert.deepEqual([legacy, fresh, current].map(socket => [socket.closed, socket.state.legacy, custom(socket).find(message => message.type === 'access')?.epoch]), [[null, true, 0], [null, undefined, 0], [null, undefined, 0]]);
  assert.ok(Date.now() - values.get('tabs:at') < 5000);
  assert.equal(connect(first, 1).closed?.[0], 4410);

  busyBoard(first.document);
  await first.onSave();
  settle();
  const room = await open();
  assert.equal(values.get('doc:epoch'), 1);
  const before = Y.encodeStateAsUpdate(room.document).length, seen = values.get('tabs:at');
  // A tab that holds the old document: told why, closed, and nothing it sends is read.
  const held = new Y.Doc(); t.after(() => held.destroy());
  Y.applyUpdate(held, Y.encodeStateAsUpdate(first.document)); held.getMap('nodes').set('late', 'edit made while away');
  for (const socket of [connect(room, 0), connect(room, 2), connect(room, 'old')]) {
    assert.deepEqual(custom(socket), [{ type: 'renewed', epoch: 1 }]);
    assert.deepEqual(socket.closed, [4410, 'Board document renewed']);
    assert.deepEqual([socket.state.stale, socket.state.role, socket.state.email], [true, 'view', undefined]);
    assert.equal(socket.sent.length, 1);
    room.onMessage(socket, syncUpdate(held)); room.onMessage(socket, '__YPS:{"type":"chat-send","text":"hi"}');
  }
  // One from before epochs gets the close code it knows, which parks it while nobody looks at it.
  const stuck = connect(room);
  assert.deepEqual([stuck.closed, stuck.sent, stuck.state.stale], [[4429, 'Board document renewed'], [], true]);
  room.onMessage(stuck, syncUpdate(held));
  assert.equal(room.document.getMap('nodes').has('late'), false); assert.equal(Y.encodeStateAsUpdate(room.document).length, before);
  assert.equal(values.get('tabs:at'), seen);
  // A tab that has just opened, or one that synced in this epoch, works as ever.
  const opened = connect(room, 'new'), back = connect(room, 1);
  assert.deepEqual([opened, back].map(socket => [socket.closed, socket.state.stale, custom(socket).find(message => message.type === 'access')?.epoch]), [[null, undefined, 1], [null, undefined, 1]]);
  const tab = new Y.Doc(); t.after(() => tab.destroy());
  tab.getMap('nodes').set('new', 'from a current tab');
  room.onMessage(back, syncUpdate(tab));
  assert.equal(room.document.getMap('nodes').get('new'), 'from a current tab');
});

runtimeTest('a heavy board leaves generations less of the room, and a rebuilt one gives it back', async t => {
  const { open } = board(t);
  const room = await open();
  room.document.getMap('nodes').set('n', 1);
  assert.equal(room.memory.limit, 64 * mb);
  // A waiting call is let in as soon as the room has more to give.
  const held = await room.memory.acquire(20 * mb); let admitted = false;
  room.fitMemory(21 * mb);
  assert.ok(room.memory.limit > 27 * mb && room.memory.limit < 28 * mb);
  const waiting = room.memory.acquire(20 * mb).then(lease => { admitted = true; return lease; });
  await null; assert.equal(admitted, false);
  room.fitMemory(mb);
  const second = await waiting;
  assert.deepEqual([room.memory.limit, room.memory.used], [64 * mb, 40 * mb]);
  held.release(); second.release();
  // A limit set for the room by hand (tests do) stays while the document's weight class does not change.
  room.memory.limit = 6 * mb; room.fitMemory(2 * mb);
  assert.equal(room.memory.limit, 6 * mb);
});

runtimeTest('the owner hears once a day of a board that takes half of a room’s memory and will not get smaller by itself', async t => {
  const { values, told, open } = board(t);
  const room = await open(), now = Date.now(), said = async (storedBytes, at) => { const from = told.length; room.warnOfSize(storedBytes, 4935, at); await new Promise(resolve => setTimeout(resolve, 0)); return told.slice(from).map(({ error }) => error); };
  // A light board with little history: nothing the site does by itself will help.
  room.document.getMap('meta').set('cards', cardsFormat); room.document.getMap('nodes').set('n', 1);
  assert.deepEqual(await said(warnBytes / 4 - 1000, now), []);
  assert.equal((await said(17 * mb, now)).length, 1); assert.deepEqual(await said(18 * mb, now + day - 1), []);
  assert.deepEqual(told, [{ source: 'warning', kind: 'board_size', name: 'Пам’ять дошки', error: 'A board takes about 68 MiB of the 128 MiB a room has. The site cannot make it smaller: start a new board for new work, or delete what is no longer needed.',
    facts: { nodes: 4935, records: structCount(room.document), history: '0%', storedMiB: 17 }, board: 'board-1' }]);
  // Later most of it is leftovers of edits: the next quiet hour takes them away, so it is no news below the limit.
  for (let move = 0; move < 6; move++) room.document.getMap('nodes').set('n', move);
  assert.deepEqual(await said(17 * mb, now + day), []); assert.equal(values.get('size:warned'), now);
  assert.deepEqual(await said(21 * mb, now + day), ['A board takes about 84 MiB of the 128 MiB a room has. It will be rebuilt without its edit history when its room next starts.']);
  assert.ok(parseInt(told[1].facts.history) >= 25);
  // The same goes for a board whose cards are still to become light, unless its last rebuild did not finish.
  room.document.getMap('meta').delete('cards');
  assert.deepEqual(await said(17 * mb, now + 2 * day), []);
  assert.deepEqual(await said(21 * mb, now + 2 * day), ['A board takes about 84 MiB of the 128 MiB a room has. It will be rebuilt with light cards and without its edit history when its room next starts.']);
  values.set('compact:hold', now + 4 * day);
  assert.match((await said(17 * mb, now + 3 * day))[0], /about 68 MiB .* The site cannot make it smaller/);
});

// Images as the site places them, with nothing edited since: no history, but a dozen records each.
function calmBoard(doc, cards = 2600) {
  applyLocalGraph(doc, { nodes: Array.from({ length: cards }, (_, index) => ({ id: `i${index}`, type: 'image', position: { x: index, y: 0 }, page: 'page-1', z: 1,
    data: { asset: `${String(index).padStart(8, '0')}-1111-1111-1111-111111111111.png`, caption: `A robot at a door ${index} ${'x'.repeat(200)}`, pixels: { width: 4, height: 3 }, aspect: 1.3, createdAt: new Date(index * 1000).toISOString(), runId: `r${index}` } })), edges: [], groups: [], runs: [] }, { nodes: [], edges: [], groups: [], runs: [] }, 'seed');
}

runtimeTest('a large board becomes light in its first quiet hour, once, and stays open to tabs that can read it', async t => {
  const { values, files, told, open, connect, storedBytes, settle } = board(t), start = Date.now();
  const first = await open(); calmBoard(first.document); await first.onSave();
  const expected = readCloudGraph(first.document), before = weigh(first.document, storedBytes()), stats = values.get('doc:stats'); assert.ok(storedBytes() > compactFrom && before.dead * 4 < before.structs);
  files.objects.clear();
  // This release has known the board for a moment only: tabs from before may be about, and it could still be taken back.
  settle(); await open();
  assert.ok(values.get('tabs:old') >= start); assert.equal(values.get('doc:epoch'), undefined);
  values.set('tabs:old', Date.now() - lightAfter);
  const light = await open();
  assert.equal(values.get('doc:epoch'), 1); assert.equal(hasLightCards(light.document), true); assert.deepEqual(readCloudGraph(light.document), expected);
  const after = weigh(light.document, storedBytes()); assert.ok(after.structs * 3 < before.structs && after.bytes * 1.5 < before.bytes, `${before.structs} → ${after.structs}`);
  await light.onSave(); assert.deepEqual(values.get('doc:stats'), stats); assert.deepEqual(told, []);
  assert.deepEqual([...files.objects.keys()].map(key => key.split('/')[0]), ['versions']);
  // It is done once: the next quiet hour finds nothing to do.
  settle(); values.delete('compact:at'); const next = await open(); assert.equal(values.get('doc:epoch'), 1);

  // A tab of this release opens it. One from before cannot read these cards: it gets the close code it knows and no
  // word of a renewed board, which it would answer by opening the board again and again.
  const [fresh, back] = [connect(next, 'new', cardsFormat), connect(next, 1, cardsFormat)];
  assert.deepEqual([fresh, back].map(socket => [socket.closed, socket.state.stale, custom(socket).find(message => message.type === 'access')?.epoch]), [[null, undefined, 1], [null, undefined, 1]]);
  for (const epoch of ['new', 0, 1, undefined]) { const old = connect(next, epoch); assert.deepEqual([old.closed, old.sent, old.state.stale], [[4429, 'Board document renewed'], [], true]); }
  const behind = connect(next, 0, cardsFormat); assert.deepEqual([behind.closed[0], custom(behind)], [4410, [{ type: 'renewed', epoch: 1 }]]);
  // A board whose cards are written out is open to both.
  const plain = board(t), room = await plain.open(); assert.deepEqual([connect(room, 'new'), connect(room, 'new', cardsFormat)].map(socket => socket.closed), [null, null]);
});

runtimeTest('a tab from before light cards keeps its board as it is, and so it does for a day after it left', async t => {
  const { values, state, open, connect, settle } = board(t), ago = time => values.set('tabs:old', Date.now() - time), since = () => Date.now() - values.get('tabs:old');
  const first = await open(); calmBoard(first.document); await first.onSave(); settle(); ago(3 * day);
  // Tabs of this release leave the clock alone, whether they come, work or go.
  const mine = connect(first, 'new', cardsFormat); state.sockets = [mine]; first.tabsNoted = 0; first.onMessage(mine, syncUpdate(new Y.Doc())); await first.onClose(mine, 1000, '', true); assert.ok(since() >= 3 * day);
  // One from before sets it as it comes, while it stays (whoever works on the board), and as it goes.
  const old = connect(first, 'new'); assert.ok(since() < hour); state.sockets = [old, mine];
  ago(3 * day); first.tabsNoted = 0; first.onMessage(mine, syncUpdate(new Y.Doc())); assert.ok(since() < hour);
  ago(3 * day); await first.onClose(old, 1000, '', true); assert.ok(since() < hour);
  // One asleep on the board for days, with nobody saying a word, counts when the room starts again; a sleeping tab of
  // this release does not. Neither holds a board that is close to the limit.
  state.sockets = [mine]; ago(3 * day); const woken = await open(); assert.ok(since() >= 3 * day); assert.equal(woken.rebuildDue(urgentBytes).light, true);
  state.sockets = [old, mine]; await open(); assert.ok(since() < hour); assert.equal(woken.rebuildDue(urgentBytes).light, true); state.sockets = [];
  // It left yesterday evening and is back in the morning: the first quiet hour of the night changed nothing for it.
  settle(); ago(15 * hour); const morning = await open(); assert.equal(values.get('doc:epoch'), undefined); assert.equal(connect(morning, 0).closed, null);
  settle(); ago(lightAfter); await open(); assert.equal(values.get('doc:epoch'), 1);
});

runtimeTest('a board close to the limit becomes light under open tabs, old ones included, and each is told what it can follow', async t => {
  const { values, told, state, open, connect } = board(t), first = await open(); calmBoard(first.document);
  first.document.getMap('meta').set('ballast', 'x'.repeat(20 * mb));
  const [reads, old, older] = [connect(first, 'new', cardsFormat), connect(first, 'new'), connect(first)]; state.sockets = [reads, old, older];
  await first.onSave(); const before = readCloudGraph(first.document); for (const socket of state.sockets) socket.sent = [];
  // People are at work, and tabs from before light cards are among theirs: the next start of the room waits for nobody.
  const room = await open(); assert.equal(values.get('doc:epoch'), 1); assert.equal(hasLightCards(room.document), true); assert.deepEqual(readCloudGraph(room.document), before);
  assert.deepEqual([reads, old, older].map(socket => [socket.closed?.[0], custom(socket).map(message => message.type)]), [[4410, ['renewed']], [4429, []], [4429, []]]);
  assert.deepEqual(told.map(({ kind }) => kind), ['board_size', 'board_compacted']); assert.match(told[0].error, /will be rebuilt with light cards and without its edit history when its room next starts/);
  assert.match(told[1].error, /without its edit history, with light cards: about \d+ → \d+ MiB/);
});

runtimeTest('a light board keeps its cards light: sizes read by the room, new cards, and a restored version', async t => {
  const { values, files, open, settle } = board(t), png = new Uint8Array(33), view = new DataView(png.buffer);
  png.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]); view.setUint32(16, 640); view.setUint32(20, 480);
  const first = await open(); calmBoard(first.document);
  const nodes = room => room.document.getMap('nodes'); nodes(first).get('i7').get('data').delete('pixels'); await first.onSave(); await files.put('assets/00000007-1111-1111-1111-111111111111.png', png);
  settle(); values.set('tabs:old', Date.now() - lightAfter);
  const room = await open(); assert.equal(hasLightCards(room.document), true);
  assert.deepEqual([...nodes(room).get('i7').keys()], ['at', 'card', 'data.pixels']); assert.deepEqual(readCloudGraph(room.document).nodes.find(node => node.id === 'i7').data.pixels, { width: 640, height: 480 });
  const before = readCloudGraph(room.document); applyLocalGraph(room.document, { ...before, nodes: [...before.nodes.slice(5), { id: 'new', type: 'text', position: { x: 1, y: 2 }, data: { text: 'Hello' } }] }, before, 'edit');
  assert.deepEqual([...nodes(room).get('new').keys()], ['at', 'card']);
  const [version] = [...files.objects.keys()].filter(key => key.startsWith('versions/')); assert.ok(version);
  const answer = await room.restoreVersion({ id: version.split('/').pop(), user: { name: 'Lead' } }); assert.equal(answer?.error, undefined);
  assert.equal(nodes(room).has('new'), false); assert.equal(nodes(room).size, 2600); assert.ok([...nodes(room).values()].every(entry => entry.has('card'))); assert.equal(hasLightCards(room.document), true);
});
