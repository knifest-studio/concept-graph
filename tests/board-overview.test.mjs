import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewAt, overviewHit, overviewItems, overviewNodes } from '../src/board-overview.mjs';

test('only a big page far out becomes the overview, and it stays one until the zoom rests', () => {
  assert.equal(overviewAt(overviewNodes, .02), false);
  assert.equal(overviewAt(overviewNodes + 1, .149), true);
  assert.equal(overviewAt(overviewNodes + 1, .155), false);
  assert.equal(overviewAt(overviewNodes + 1, .155, true), true);
  assert.equal(overviewAt(overviewNodes + 1, .2, true, false), true);
  assert.equal(overviewAt(overviewNodes + 1, .2, true, true), false);
  assert.equal(overviewAt(overviewNodes + 1, .31, true, false), false);
});

const card = (id, x, zIndex, extra = {}) => ({ id, type: 'image', position: { x, y: 0 }, measured: { width: 100, height: 100 }, zIndex, data: { asset: `${id}.png` }, ...extra });

test('items are ordered bottom to top without hidden cards, and links join the ports of shown cards', () => {
  const section = { id: 's', type: 'section', position: { x: 0, y: 0 }, width: 500, height: 200, zIndex: -2, data: { name: 'S' } };
  const { items, links, under } = overviewItems({ nodes: [card('b', 200, 4), card('a', 0, 2), section, card('gone', 0, 6, { hidden: true })],
    edges: [{ source: 'a', target: 'b' }, { source: 'a', target: 'gone' }, { source: 'a', target: 'b', hidden: true }] });
  assert.deepEqual(items.map(item => item.node.id), ['s', 'a', 'b']);
  assert.equal(under, 1);
  assert.deepEqual(links.map(link => link.curve), [[100, 50, 150, 50, 150, 50, 200, 50]]);
});

test('a click takes the topmost card, and a section only by its border', () => {
  const section = { id: 's', type: 'section', position: { x: 0, y: 0 }, width: 500, height: 200, zIndex: -2, data: {} }, nodes = [card('top', 50, 4), card('low', 0, 2), section];
  assert.equal(overviewHit(nodes, { x: 60, y: 50 }, 5).id, 'top');
  assert.equal(overviewHit(nodes, { x: 20, y: 50 }, 5).id, 'low');
  assert.equal(overviewHit(nodes, { x: 300, y: 150 }, 5), null);
  assert.equal(overviewHit(nodes, { x: 498, y: 150 }, 5).id, 's');
});
