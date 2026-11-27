import test from 'node:test';
import assert from 'node:assert/strict';
import { gutterColor, panelLayout, panelSpans, scaleRects, splitPresets, splitRects, validSplit } from '../src/storyboard-split.mjs';

const sheet = (width, height, fill = [255, 255, 255, 255]) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < data.length; at += 4) data.set(fill, at);
  return { width, height, data };
};
const paint = (image, { x, y, width, height }, color) => {
  for (let row = y; row < y + height; row++) for (let column = x; column < x + width; column++) image.data.set(typeof color === 'function' ? color(column, row) : color, (row * image.width + column) * 4);
};
// Panels with busy, varied content so no line inside a panel passes for a gutter.
const busy = seed => (x, y) => [(x * 7 + y * 3 + seed * 40) % 200, (x * 3 + y * 11 + seed * 70) % 200, (x * 13 + y * 5 + seed * 90) % 200, 255];
const drawGrid = (image, panels) => panels.forEach((rect, index) => paint(image, rect, busy(index)));
// A sheet with a margin round the edge and gutters between panels, as storyboard generators draw them.
function layout({ rows, columns, panel = [120, 80], margin = 20, gutter = 10 }) {
  const rects = [];
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) rects.push({ x: margin + column * (panel[0] + gutter), y: margin + row * (panel[1] + gutter), width: panel[0], height: panel[1] });
  return { rects, width: 2 * margin + columns * panel[0] + (columns - 1) * gutter, height: 2 * margin + rows * panel[1] + (rows - 1) * gutter };
}

test('presets and custom grids allow 1 to 8 rows and columns, with at least two panels', () => {
  assert.deepEqual(splitPresets, [[2, 2], [3, 3], [2, 3], [3, 2], [4, 4]]);
  assert.ok(validSplit(2, 3) && validSplit(1, 4) && validSplit(8, 8));
  for (const [rows, columns] of [[1, 1], [0, 3], [9, 2], [2.5, 2], ['2', 2]]) assert.equal(validSplit(rows, columns), false);
  assert.throws(() => splitRects(sheet(10, 10), 1, 1));
});

test('without trimming the sheet is cut evenly, in reading order, with no gaps or overlaps', () => {
  const rects = splitRects(sheet(100, 61), 2, 3, false);
  assert.deepEqual(rects.map(rect => [rect.x, rect.y, rect.width, rect.height]), [[0, 0, 33, 31], [33, 0, 34, 31], [67, 0, 33, 31], [0, 31, 33, 30], [33, 31, 34, 30], [67, 31, 33, 30]]);
});

test('trimming drops the margin and the gutters and returns each panel exactly', () => {
  for (const grid of [{ rows: 2, columns: 3 }, { rows: 3, columns: 3, panel: [90, 90], margin: 0, gutter: 6 }, { rows: 4, columns: 4, panel: [60, 34], margin: 31, gutter: 3 }]) {
    const { rects, width, height } = layout(grid), image = sheet(width, height);
    drawGrid(image, rects);
    assert.deepEqual(splitRects(image, grid.rows, grid.columns), rects, JSON.stringify(grid));
  }
});

test('JPEG-like noise in the gutters and dark or transparent gutters still trim', () => {
  const { rects, width, height } = layout({ rows: 2, columns: 2 });
  const noisy = sheet(width, height); paint(noisy, { x: 0, y: 0, width, height }, (x, y) => { const v = 240 + (x * 31 + y * 17) % 16; return [v, v - 2, v - 4, 255]; }); drawGrid(noisy, rects);
  assert.deepEqual(splitRects(noisy, 2, 2), rects);
  const dark = sheet(width, height, [12, 12, 14, 255]); drawGrid(dark, rects.map(rect => rect));
  paint(dark, rects[0], (x, y) => [60 + (x * 7 + y) % 150, 90, 120, 255]);
  assert.deepEqual(splitRects(dark, 2, 2), rects);
  const clear = sheet(width, height, [0, 0, 0, 0]); drawGrid(clear, rects);
  assert.deepEqual(gutterColor(clear, 2, 2), { transparent: true });
  assert.deepEqual(splitRects(clear, 2, 2), rects);
});

test('a plain area inside one panel is kept: only lines plain across the whole sheet are gutters', () => {
  const { rects, width, height } = layout({ rows: 2, columns: 2 }), image = sheet(width, height);
  drawGrid(image, rects);
  paint(image, { ...rects[0], height: 30 }, [255, 255, 255, 255]); paint(image, { ...rects[2], width: 30 }, [255, 255, 255, 255]);
  assert.deepEqual(splitRects(image, 2, 2), rects);
});

test('caption text in a gutter goes with the gutter', () => {
  const { rects, width, height } = layout({ rows: 2, columns: 2, gutter: 24 }), image = sheet(width, height);
  drawGrid(image, rects);
  for (const rect of rects) paint(image, { x: rect.x + 4, y: rect.y + rect.height + 8, width: 70, height: 7 }, [20, 20, 20, 255]);
  assert.deepEqual(splitRects(image, 2, 2).slice(0, 2), rects.slice(0, 2));
});

test('a sheet without gutters, or with the wrong grid, falls back to even cuts', () => {
  const image = sheet(120, 80); paint(image, { x: 0, y: 0, width: 120, height: 80 }, busy(3));
  assert.deepEqual(splitRects(image, 2, 2), splitRects(image, 2, 2, false));
  const { width, height } = layout({ rows: 2, columns: 2 }), wide = sheet(width, height);
  // A single panel filling the sheet: trimming its margin is fine, but no panel may shrink to a sliver.
  paint(wide, { x: 20, y: 20, width: width - 40, height: height - 40 }, busy(1));
  for (const rect of splitRects(wide, 2, 2)) assert.ok(rect.width >= (width / 2) * .4 && rect.height >= (height / 2) * .4);
  assert.deepEqual(panelSpans(100, 2, Array(100).fill(true)), [[0, 50], [50, 100]]);
});

test('panels found on a smaller copy map onto the full image edge to edge', () => {
  const rects = scaleRects([{ x: 0, y: 0, width: 33, height: 20 }, { x: 33, y: 0, width: 34, height: 20 }, { x: 67, y: 0, width: 33, height: 20 }], { width: 100, height: 20 }, { width: 301, height: 61 });
  assert.equal(rects[0].x, 0);
  assert.equal(rects[0].x + rects[0].width, rects[1].x);
  assert.equal(rects[1].x + rects[1].width, rects[2].x);
  assert.equal(rects[2].x + rects[2].width, 301);
  assert.ok(rects.every(rect => rect.height === 61));
});

test('cards keep the sheet layout in reading order, each row as tall as its tallest card', () => {
  const { positions, size } = panelLayout([{ width: 100, height: 100 }, { width: 100, height: 50 }, { width: 100, height: 200 }, { width: 100, height: 100 }], 2);
  assert.deepEqual(positions, [{ x: 0, y: 24 }, { x: 350, y: 24 }, { x: 0, y: 24 + 310 + 40 + 24 }, { x: 350, y: 24 + 310 + 40 + 24 }]);
  assert.deepEqual(size, { width: 660, height: 24 + 310 + 40 + 24 + 620 });
});

test('a Split grid node stores a valid grid only and defaults to 3 × 3 with trimming', async () => {
  const { splitGrid, validateGraph } = await import('../graph.mjs');
  assert.deepEqual(splitGrid({}), { rows: 3, columns: 3, trim: true });
  assert.deepEqual(splitGrid({ splitRows: 2, splitColumns: 4, splitTrim: false }), { rows: 2, columns: 4, trim: false });
  const board = data => ({ nodes: [{ id: 'split', type: 'text', position: { x: 0, y: 0 }, data: { text: '', task: 'split', ...data } }], edges: [], groups: [], runs: [] });
  validateGraph(board({ splitRows: 1, splitColumns: 4 }));
  for (const data of [{ splitRows: 1, splitColumns: 1 }, { splitRows: 9 }, { splitColumns: 2.5 }, { splitTrim: true }, { generator: 'gpt-image' }]) assert.throws(() => validateGraph(board(data)), JSON.stringify(data));
});

test('split panels land right of the node in the sheet layout, one folded slideshow per image, connected from the node', async () => {
  const { splitPlacement, splitSources } = await import('../src/split-node.mjs');
  const image = (id, caption, x, y) => ({ id, type: 'image', position: { x, y }, data: { asset: `${'0'.repeat(35)}${id.length}.png`, caption, aspect: 1 } });
  const split = { id: 'split', type: 'text', position: { x: 400, y: 0 }, data: { text: '', task: 'split' } };
  const board = { nodes: [image('a', 'Board', 0, 0), image('bb', 'Shots', 0, 400), split, image('ccc', 'Board 1', 3000, 0)], edges: [{ id: 'e1', source: 'bb', target: 'split' }, { id: 'e2', source: 'a', target: 'split' }], groups: [] };
  // Connection order, not board order: the edges sort by when they were made (graph.mjs byConnection).
  assert.deepEqual(splitSources(board, 'split').map(node => node.id).sort(), ['a', 'bb']);
  let next = 0;
  const panels = count => Array.from({ length: count }, (_, index) => ({ asset: `panel-${index}.png`, pixels: { width: 160, height: 90 } }));
  const cuts = [{ source: board.nodes[0], panels: panels(4) }, { source: board.nodes[1], panels: panels(4) }];
  const placed = splitPlacement({ nodeId: 'split', box: { x: 400, y: 0, width: 310, height: 196 }, cuts, columns: 2, area: board, names: board.nodes, makeId: () => `id-${next++}`, data: { createdAt: '2026-11-27T00:00:00.000Z' } });
  assert.equal(placed.nodes.length, 8);
  // Names stay unique on the board, as Split into panels names them: "Board 1" is taken by another image.
  assert.deepEqual(placed.nodes.slice(0, 4).map(node => node.data.caption), ['Board 1 2', 'Board 2', 'Board 3', 'Board 4']);
  assert.deepEqual(placed.nodes.slice(4).map(node => node.data.caption), ['Shots 1', 'Shots 2', 'Shots 3', 'Shots 4']);
  assert.ok(placed.nodes.every(node => node.type === 'image' && node.position.x >= 400 + 310 + 90 && node.data.aspect === 90 / 160 && node.data.createdAt));
  // Unfolded, two to a row as on the sheet.
  const [first, second, third] = placed.nodes;
  assert.ok(first.position.y === second.position.y && second.position.x > first.position.x && third.position.x === first.position.x && third.position.y > first.position.y);
  // Folded, the first image's slideshow sits 90px right of the node, level with it, and the second's right below it.
  const { frameBox } = await import('../src/canvas.mjs'), frames = placed.groups.map(group => frameBox(group, placed.nodes));
  assert.deepEqual([frames[0].x, frames[0].y], [800, 0]);
  assert.ok(frames[1].x === 800 && frames[1].y >= frames[0].y + frames[0].height && frames[1].y <= frames[0].y + frames[0].height + 100);
  assert.deepEqual(placed.groups.map(group => [group.name, group.nodeIds, group.collapsed, group.slideshow]), [['Board panels', placed.nodes.slice(0, 4).map(node => node.id), true, true], ['Shots panels', placed.nodes.slice(4).map(node => node.id), true, true]]);
  assert.deepEqual(placed.edges.map(edge => [edge.source, edge.target]), placed.nodes.map(node => ['split', node.id]));
  // Something in the way right of the node pushes the slideshow further right or down, never above the node or left of it.
  // Running again stacks under the node's earlier slideshows, which are in the way only as their cards.
  const blocked = { ...board, nodes: [...board.nodes, image('dddd', 'Wall', 800, 60)] };
  const moved = splitPlacement({ nodeId: 'split', box: { x: 400, y: 0, width: 310, height: 196 }, cuts: cuts.slice(0, 1), columns: 2, area: blocked, names: blocked.nodes, makeId: () => `id-${next++}`, data: {} });
  const movedFrame = frameBox(moved.groups[0], moved.nodes);
  assert.ok(movedFrame.x >= 800 && movedFrame.y >= 0 && (movedFrame.x >= 800 + 310 || movedFrame.y >= 60 + 310));
  const folded = { nodes: [...board.nodes, ...placed.nodes], groups: placed.groups, edges: [...board.edges, ...placed.edges] };
  const beside = splitPlacement({ nodeId: 'split', box: { x: 400, y: 0, width: 310, height: 196 }, cuts: cuts.slice(0, 1), columns: 2, area: folded, names: folded.nodes, makeId: () => `id-${next++}`, data: {} });
  const besideFrame = frameBox(beside.groups[0], beside.nodes);
  assert.ok(besideFrame.x === 800 && besideFrame.y >= frames[1].y + frames[1].height, JSON.stringify(besideFrame));
});

test('a split that cannot reach the site says so instead of the browser’s own text', async () => {
  const { splitError } = await import('../src/split-panels.mjs');
  for (const message of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) assert.equal(splitError(new TypeError(message)), 'Could not reach the site. Check the connection and try again.');
  assert.equal(splitError(new Error('This image’s file is missing.')), 'This image’s file is missing.');
  assert.equal(splitError(new TypeError('x is undefined')), 'x is undefined');
});
