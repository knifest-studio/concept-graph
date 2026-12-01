import test from 'node:test';
import assert from 'node:assert/strict';
import { peerStroke, peerTool, sharedStroke, sharedStrokeLimit } from '../src/peer-drawing.mjs';

test('a stroke shared while drawing is simplified, capped and rounded to a tenth of a pixel', () => {
  const long = Array.from({ length: 5000 }, (_, i) => [i * .37 + .123, Math.sin(i / 7) * 40 + .456]);
  const shared = sharedStroke(long, { color: '#e63946', width: 4 });
  assert.equal(shared.color, '#e63946');
  assert.equal(shared.width, 4);
  assert.ok(shared.points.length <= sharedStrokeLimit);
  assert.deepEqual(shared.points[0], [.1, .5]);
  assert.ok(shared.points.flat().every(value => Math.abs(value * 10 - Math.round(value * 10)) < 1e-9));
  assert.ok(JSON.stringify(shared).length < 12000);
  assert.deepEqual(sharedStroke([[1, 2]], { color: '#25243d', width: 2 }).points, [[1, 2]]);
  assert.equal(sharedStroke([], { color: '#25243d', width: 2 }), null);
});

test('only a well-formed teammate stroke is drawn, and only known tools show on a cursor', () => {
  const stroke = { points: [[0, 0], [10.5, 3]], color: '#2563eb', width: 8 };
  assert.deepEqual(peerStroke(stroke), stroke);
  assert.equal(peerStroke(null), null);
  assert.equal(peerStroke({ ...stroke, points: [] }), null);
  assert.equal(peerStroke({ ...stroke, points: [[0, 'x']] }), null);
  assert.equal(peerStroke({ ...stroke, points: [[0, Infinity]] }), null);
  assert.equal(peerStroke({ ...stroke, points: Array.from({ length: sharedStrokeLimit + 1 }, () => [0, 0]) }), null);
  assert.equal(peerStroke({ ...stroke, color: 'url(#x)' }), null);
  assert.equal(peerStroke({ ...stroke, width: 500 }), null);
  assert.equal(peerTool('pen'), 'pen');
  assert.equal(peerTool('stamp'), 'stamp');
  assert.equal(peerTool('select'), null);
  assert.equal(peerTool('<img>'), null);
  assert.equal(peerTool(undefined), null);
});
