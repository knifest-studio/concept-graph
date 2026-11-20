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
