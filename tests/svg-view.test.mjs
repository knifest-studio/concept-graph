import test from 'node:test';
import assert from 'node:assert/strict';
import { outlineStyle, outlineSvg, svgShapeCount } from '../src/svg-view.mjs';
import { imageInfo } from '../src/image-info.mjs';

const sample = '<?xml version="1.0"?><!-- <path d="M0 0"/> --><svg xmlns="http://www.w3.org/2000/svg" data-note="a > b" viewBox="0 0 10 10">'
  + '<defs><linearGradient id="g"/></defs><path d="M0 0L5 5"/><rect width="2" height="2"/><circle r="1"/><g><polygon points="0,0 1,1"/><line x1="0" x2="1"/></g><text>Hi</text></svg>';

test('SVG shape count leaves out comments and non-shape elements', () => {
  assert.equal(svgShapeCount(sample), 5);
  assert.equal(svgShapeCount('<svg/>'), 0);
  // pathLength-like names are not shapes.
  assert.equal(svgShapeCount('<svg><paths/><lines/><path/></svg>'), 1);
});

test('outline view adds its style as the first child of the root, past quoted > and comments', () => {
  const outlined = outlineSvg(sample);
  assert.match(outlined, /data-note="a > b" viewBox="0 0 10 10"><style>/);
  assert.ok(outlined.includes(outlineStyle));
  assert.equal(outlined.indexOf('<style>'), outlined.indexOf('viewBox="0 0 10 10">') + 'viewBox="0 0 10 10">'.length);
  assert.ok(!outlined.includes('<!--'));
  assert.equal(svgShapeCount(outlined), 5);
  assert.equal(outlineSvg('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>'), `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><style>${outlineStyle}</style></svg>`);
  assert.equal(outlineSvg('<html><body>no vector</body></html>'), null);
});

test('outline style keeps lines one pixel wide and nothing filled or masked', () => {
  for (const rule of ['fill:none!important', 'vector-effect:non-scaling-stroke!important', 'mask:none!important', 'clip-path:none!important', 'image{display:none!important}']) assert.ok(outlineStyle.includes(rule), rule);
});

test('image info lists the SVG with its shape count and file size', () => {
  const node = { id: 'out', type: 'image', data: { asset: 'a.png', svg: { asset: 'b.svg', bytes: 815209 } } };
  assert.deepEqual(imageInfo(node, [], { svgShapes: 705 }).rows.find(row => row.key === 'svg'), { key: 'svg', label: 'SVG', value: '705 shapes · 796 KB' });
  assert.equal(imageInfo(node).rows.find(row => row.key === 'svg').value, '796 KB');
  assert.equal(imageInfo({ ...node, data: { ...node.data, svg: { asset: 'b.svg', bytes: 3 * 1024 * 1024 } } }, [], { svgShapes: 1 }).rows.find(row => row.key === 'svg').value, '1 shape · 3.0 MB');
  assert.equal(imageInfo({ id: 'plain', type: 'image', data: { asset: 'a.png' } }).rows.some(row => row.key === 'svg'), false);
});
