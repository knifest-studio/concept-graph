import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { cardDatum, cardsFormat, cardType, copyCard, hasLightCards, lightForm, readCard, setCardDatum } from '../src/board-cards.mjs';
import { applyLocalGraph, CloudGraphReader, readCloudGraph, readCloudNode } from '../src/cloud-sync.mjs';
import { boardStats } from '../cloud/board-stats.mjs';
import { holds, rebuild, structCount, takeApart } from '../cloud/compact.mjs';
import { restoreDocument } from '../cloud/versions.mjs';

const empty = { nodes: [], edges: [], groups: [], runs: [] };
const board = (light, client) => { const doc = new Y.Doc(); if (client) doc.clientID = client; if (light) doc.getMap('meta').set('cards', cardsFormat); return doc; };
const asset = n => `${String(n).padStart(8, '0')}-1111-1111-1111-111111111111.png`;
const image = (id, data = {}) => ({ id, type: 'image', position: { x: 0, y: 0 }, data: { asset: asset(1), caption: 'Front', pixels: { width: 4, height: 3 }, ...data } });
const prompt = (id, data = {}) => ({ id, type: 'text', position: { x: 0, y: 0 }, data: { text: 'A robot', generator: 'nano-banana', ...data } });
const seeded = (light, nodes, client) => { const doc = board(light, client); applyLocalGraph(doc, { ...empty, nodes }, empty, 'seed'); return doc; };
const edit = (doc, id, change, origin = 'edit') => { const before = readCloudGraph(doc), next = structuredClone(before); change(next.nodes.find(node => node.id === id)); applyLocalGraph(doc, next, before, origin); };
const sync = (...docs) => { for (const from of docs) for (const to of docs) if (from !== to) Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to))); };
const node = (doc, id) => readCloudGraph(doc).nodes.find(item => item.id === id);
// The same sequence of numbers every time.
const dice = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

test('a light card is three records, and a change is written beside it', () => {
  const doc = seeded(true, [image('i', { missing: undefined }), prompt('p')]), entry = doc.getMap('nodes').get('i');
  assert.equal(hasLightCards(doc), true); assert.equal(hasLightCards(board(false)), false);
  assert.deepEqual([...entry.keys()], ['at', 'card']);
  assert.deepEqual(entry.get('card'), { type: 'image', data: { asset: asset(1), caption: 'Front', pixels: { width: 4, height: 3 } } }); assert.equal('missing' in entry.get('card').data, false);
  edit(doc, 'i', item => { item.data.caption = 'Back'; });
  edit(doc, 'i', item => { item.position = { x: 5, y: 6 }; });
  edit(doc, 'i', item => { item.page = 'p2'; item.z = 3; });
  assert.deepEqual([...entry.keys()].sort(), ['at', 'card', 'data.caption', 'page', 'z']); assert.equal(entry.get('card').data.caption, 'Front');
  assert.deepEqual(node(doc, 'i'), { ...image('i', { caption: 'Back' }), position: { x: 5, y: 6 }, page: 'p2', z: 3 });
  assert.deepEqual([cardType(entry), cardDatum(entry, 'caption'), cardDatum(entry, 'asset'), cardDatum(entry, 'none')], ['image', 'Back', asset(1), undefined]);
  // A field the card has is taken away by saying so; one that was only ever beside it just goes.
  edit(doc, 'i', item => { delete item.data.pixels; item.data.mask = { a: 1 }; delete item.page; });
  assert.ok(entry.has('data.pixels') && entry.get('data.pixels') === undefined); assert.equal(entry.has('page'), false);
  edit(doc, 'i', item => { delete item.data.mask; });
  assert.equal(entry.has('data.mask'), false);
  assert.deepEqual(node(doc, 'i').data, { asset: asset(1), caption: 'Back' }); assert.equal(cardDatum(entry, 'pixels'), undefined);
  // What is taken away stays away on another tab and after a restart.
  const other = new Y.Doc(); Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  assert.deepEqual(readCloudGraph(other), readCloudGraph(doc)); assert.equal(hasLightCards(other), true);
  setCardDatum(entry, 'pixels', { width: 8, height: 6 }); assert.deepEqual(node(doc, 'i').data.pixels, { width: 8, height: 6 });
  // Values are copied in: whoever wrote them may change their own object afterwards.
  const mine = { width: 1, height: 1 }; setCardDatum(entry, 'pixels', mine); mine.width = 99; assert.equal(cardDatum(entry, 'pixels').width, 1);
});

test('an edit of a light card sends what it changed, not the card', () => {
  const long = 'word '.repeat(4000), light = seeded(true, [prompt('p', { text: long })]), full = seeded(false, [prompt('p', { text: long })]);
  const sent = doc => { let bytes = 0; doc.on('update', update => { bytes += update.length; }); edit(doc, 'p', item => { item.data.model = 'pro'; }); edit(doc, 'p', item => { item.position.x = 90; }); return bytes; };
  const lightBytes = sent(light), fullBytes = sent(full);
  assert.ok(lightBytes < 150 && lightBytes < fullBytes + 40, `${lightBytes} against ${fullBytes}`);
});

for (const light of [false, true]) test(`people who change different fields of one ${light ? 'light ' : ''}card at the same moment both keep their change`, () => {
  const a = seeded(light, [image('i'), prompt('p')], 1), b = board(false, 2), c = board(false, 3);
  sync(a, b); sync(a, c);
  edit(a, 'i', item => { item.data.caption = 'From A'; });
  edit(b, 'i', item => { item.data.width = 700; item.z = 4; });
  edit(c, 'i', item => { item.position = { x: 40, y: 50 }; delete item.data.pixels; });
  edit(a, 'p', item => { item.data.text = 'Typed by A'; }); edit(b, 'p', item => { item.data.variants = 4; }); edit(c, 'p', item => { item.page = 'p2'; });
  sync(a, b, c); sync(a, b, c);
  for (const doc of [a, b, c]) {
    assert.deepEqual(node(doc, 'i'), { id: 'i', type: 'image', position: { x: 40, y: 50 }, data: { asset: asset(1), caption: 'From A', width: 700 }, z: 4 });
    assert.deepEqual(node(doc, 'p'), { ...prompt('p', { text: 'Typed by A', variants: 4 }), page: 'p2' });
  }
  // An edit made from what the board showed a moment ago writes only what the person changed: not the other coordinate,
  // which somebody has moved since, nor any other field.
  const stale = readCloudGraph(a), next = structuredClone(stale), mine = next.nodes.find(item => item.id === 'i'); mine.position.x = 1; mine.type = 'model'; mine.data.width = 800;
  edit(b, 'i', item => { item.position = { x: 60, y: 70 }; item.z = 9; item.data.caption = 'From B'; }); sync(a, b); applyLocalGraph(a, next, stale, 'edit'); sync(a, b, c);
  for (const doc of [a, b, c]) assert.deepEqual(node(doc, 'i'), { id: 'i', type: 'model', position: { x: 1, y: 70 }, data: { asset: asset(1), caption: 'From B', width: 800 }, z: 9 });
  // The same field: one of them wins, the same one for everybody.
  edit(a, 'i', item => { item.data.caption = 'One'; }); edit(b, 'i', item => { item.data.caption = 'Two'; });
  sync(a, b, c); sync(a, b, c);
  assert.equal(new Set([a, b, c].map(doc => node(doc, 'i').data.caption)).size, 1);
});

for (const light of [false, true]) test(`undo of a ${light ? 'light ' : ''}card takes back one’s own field only, and brings a deleted card back as it was`, () => {
  const a = seeded(light, [image('i')], 1), b = board(false, 2), mine = {}; sync(a, b);
  const undo = new Y.UndoManager([a.getMap('nodes'), a.getMap('meta')], { trackedOrigins: new Set([mine]), captureTimeout: 0 });
  edit(a, 'i', item => { item.data.caption = 'Mine'; }, mine);
  edit(b, 'i', item => { item.data.width = 300; item.position = { x: 9, y: 9 }; }); sync(a, b);
  undo.undo(); sync(a, b);
  for (const doc of [a, b]) assert.deepEqual(node(doc, 'i'), { ...image('i', { width: 300 }), position: { x: 9, y: 9 } });
  undo.redo(); sync(a, b); assert.equal(node(b, 'i').data.caption, 'Mine');
  edit(a, 'i', item => { delete item.data.pixels; }, mine); assert.equal('pixels' in node(a, 'i').data, false);
  undo.undo(); assert.deepEqual(node(a, 'i').data.pixels, { width: 4, height: 3 }); undo.redo();
  const before = node(a, 'i'); applyLocalGraph(a, empty, readCloudGraph(a), mine); sync(a, b); assert.equal(node(b, 'i'), undefined);
  undo.undo(); sync(a, b); assert.deepEqual([node(a, 'i'), node(b, 'i')], [before, before]);
  assert.equal(cardType(a.getMap('nodes').get('i')), 'image'); assert.equal(a.getMap('nodes').get('i').has('card'), light);
  undo.destroy();
});

// Everything people and rooms do to cards, at random, on a board of each form: both must always show the same.
function randomEdit(roll, graph, step) {
  const next = structuredClone(graph), pick = list => list[Math.floor(roll() * list.length)], at = () => ({ x: Math.round(roll() * 4000), y: Math.round(roll() * 4000) }), kind = roll();
  const item = pick(next.nodes);
  if (!item || kind < .16) {
    const id = `n${step}`, type = pick(['text', 'image', 'model', 'sticky', 'stamp']), parent = pick(next.nodes.filter(other => ['image', 'model', 'text'].includes(other.type)));
    next.nodes.push({ id, type, position: at(), data: type === 'stamp' ? { stamp: 'heart', ...(parent && roll() < .8 ? { attachedTo: parent.id } : {}) } : type === 'text' ? { text: `Prompt ${step}` } : { asset: asset(step), createdAt: new Date(step * 1000).toISOString() },
      ...(roll() < .4 ? { page: pick(['page-1', 'p2']) } : {}), ...(roll() < .3 ? { z: Math.floor(roll() * 50) } : {}) });
  } else if (kind < .24) next.nodes = next.nodes.filter(other => other !== item);
  else if (kind < .5) item.position = at();
  else if (kind < .58) { if (roll() < .5) item.page = pick(['page-1', 'p2', 'p3']); else delete item.page; }
  else if (kind < .66) { if (roll() < .6) item.z = pick([0, 5, 1e12]); else delete item.z; }
  else if (kind < .74 && item.type === 'stamp') { if (roll() < .5) delete item.data.attachedTo; else item.data.attachedTo = pick(next.nodes).id; }
  else for (let count = 1 + Math.floor(roll() * 3); count > 0; count--) {
    const name = pick(['text', 'caption', 'pixels', 'width', 'settings', 'poster', 'runId']);
    if (roll() < .3) delete item.data[name];
    else item.data[name] = pick([`${name} ${step}`, step, { deep: { step, none: null }, list: [step, { a: 1 }] }, null, false, '']);
  }
  return next;
}
test('light and written-out boards show the same after the same edits, undos, syncs and rebuilds', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const roll = dice(seed), mine = {};
    // Two people on each board, with the same numbers on both, so that Yjs settles their conflicts alike.
    const forms = [false, true].map(light => { const docs = [board(light, 1), board(false, 2)]; sync(...docs); return { light, docs, undo: docs.map(doc => new Y.UndoManager([doc.getMap('nodes')], { trackedOrigins: new Set([mine]), captureTimeout: 0 })), readers: docs.map(doc => new CloudGraphReader(doc)) }; });
    for (let step = 1; step <= 90; step++) {
      const who = roll() < .5 ? 0 : 1, action = roll();
      if (action < .1) for (const form of forms) form.undo[who].undo();
      else if (action < .16) for (const form of forms) form.undo[who].redo();
      else { const before = readCloudGraph(forms[0].docs[who]), next = randomEdit(roll, before, step); for (const form of forms) applyLocalGraph(form.docs[who], structuredClone(next), structuredClone(before), mine); }
      for (const form of forms) sync(...form.docs);
      const shown = readCloudGraph(forms[0].docs[0]);
      for (const form of forms) for (const [index, doc] of form.docs.entries()) {
        assert.deepEqual(readCloudGraph(doc), shown, `seed ${seed}, step ${step}, ${form.light ? 'light' : 'written out'}`);
        assert.deepEqual(form.readers[index].read(), shown);
        assert.deepEqual(boardStats(doc), boardStats(forms[0].docs[0]));
      }
      for (const { id } of shown.nodes.slice(0, 3)) assert.deepEqual(readCloudNode(forms[1].docs[1], id), readCloudNode(forms[0].docs[0], id));
    }
    const shown = readCloudGraph(forms[0].docs[0]), entries = [...forms[1].docs[0].getMap('nodes').values()];
    assert.ok(entries.every(entry => entry.has('card'))); assert.ok(shown.nodes.length > 3);
    // Either board rebuilt as a light one still shows the same, with nothing beside its cards.
    for (const { docs: [doc] } of forms) {
      const roots = takeApart(doc, { light: true }), fresh = new Y.Doc(); rebuild(fresh, roots);
      assert.ok(holds(fresh, roots) && hasLightCards(fresh)); assert.deepEqual(readCloudGraph(fresh), shown);
      for (const entry of fresh.getMap('nodes').values()) assert.deepEqual([...entry.keys()].filter(key => key !== 'stampAttachment'), ['at', 'card']);
      const reloaded = new Y.Doc(); Y.applyUpdate(reloaded, Y.encodeStateAsUpdate(fresh)); assert.deepEqual(readCloudGraph(reloaded), shown);
    }
    for (const form of forms) { form.undo.forEach(undo => undo.destroy()); form.readers.forEach(reader => reader.destroy()); }
  }
});

test('a rebuild keeps a card a light one has no place for as it is, and one that is light stays light', () => {
  const doc = seeded(false, [image('i'), prompt('p'), image('odd'), image('nested'), image('lost'), image('far', {})]), nodes = doc.getMap('nodes');
  nodes.get('odd').set('extra', 1); nodes.get('nested').get('data').set('list', new Y.Array()); nodes.get('lost').delete('x'); nodes.get('far').set('z', 1e12); nodes.set('text', 'not a card');
  nodes.get('i').get('data').set('gone', undefined); nodes.get('i').get('data').set('odd', { nan: NaN, bytes: new Uint8Array([1, 2]), none: undefined });
  assert.deepEqual(['odd', 'nested', 'lost', 'text'].map(id => lightForm(nodes.get(id))), [null, null, null, null]);
  const fresh = new Y.Doc(); rebuild(fresh, takeApart(doc, { light: true }));
  const after = fresh.getMap('nodes');
  assert.deepEqual([...after.keys()].filter(id => after.get(id).has?.('card')), ['i', 'p', 'far']);
  assert.equal(after.get('text'), 'not a card'); assert.equal(after.get('odd').get('extra'), 1); assert.ok(after.get('nested').get('data').get('list') instanceof Y.Array);
  const { odd } = readCard('i', after.get('i')).data; assert.ok(Number.isNaN(odd.nan) && 'none' in odd); assert.deepEqual([...odd.bytes], [1, 2]);
  // A layer out of range is not shown, but nobody drops it from the document either.
  assert.equal('z' in readCard('far', after.get('far')), false); assert.equal(after.get('far').get('card').z, 1e12);
  // Without being asked for light cards a rebuild leaves every card in its form; the mark is the board's own.
  const same = new Y.Doc(); rebuild(same, takeApart(doc)); assert.equal(hasLightCards(same), false); assert.ok(same.getMap('nodes').get('i').has('data'));
  const kept = new Y.Doc(); rebuild(kept, takeApart(fresh, { light: true })); assert.equal(hasLightCards(kept), true); assert.equal(holds(kept, takeApart(fresh)), true);
});

test('a version is restored in the form the board has now, and only cards that differ are written', () => {
  const old = seeded(false, [image('same'), image('moved'), prompt('typed'), image('deleted')]);
  const live = new Y.Doc(); rebuild(live, takeApart(old, { light: true }));
  edit(live, 'moved', item => { item.position = { x: 700, y: 10 }; }); edit(live, 'typed', item => { item.data.text = 'Later'; });
  { const before = readCloudGraph(live); applyLocalGraph(live, { ...before, nodes: [...before.nodes.filter(item => item.id !== 'deleted'), image('new')] }, before, 'edit'); }
  const untouched = live.getMap('nodes').get('same'), expected = readCloudGraph(old);
  assert.equal(restoreDocument(live, old, 'restore'), 4);
  assert.deepEqual(readCloudGraph(live), expected); assert.equal(live.getMap('nodes').get('same'), untouched); assert.ok(['moved', 'typed', 'deleted'].every(id => live.getMap('nodes').get(id).has('card'))); assert.equal(hasLightCards(live), true);
  // The other way round, for a board whose cards are still written out.
  const plain = seeded(false, [image('same'), image('extra')]);
  assert.equal(restoreDocument(plain, live, 'restore'), 4);
  assert.deepEqual(readCloudGraph(plain), expected); assert.ok([...plain.getMap('nodes').values()].every(entry => entry.has('data') && !entry.has('card'))); assert.equal(hasLightCards(plain), false);
  assert.equal(copyCard(plain.getMap('nodes').get('same'), false), null);
});

test('a light board of images takes far fewer records', () => {
  const nodes = Array.from({ length: 200 }, (_, index) => image(`i${index}`, { asset: asset(index), aspect: 1.3, createdAt: '2026-12-22T00:00:00Z', author: { name: 'A' }, runId: 'r' }));
  const full = seeded(false, nodes), fresh = new Y.Doc(); rebuild(fresh, takeApart(full, { light: true }));
  assert.ok(structCount(full) >= 200 * 11); assert.ok(structCount(fresh) <= 200 * 3 + 5, `${structCount(fresh)} records`);
  assert.ok(Y.encodeStateAsUpdate(fresh).length < Y.encodeStateAsUpdate(full).length);
});
