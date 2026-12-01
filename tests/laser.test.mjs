import test from 'node:test';
import assert from 'node:assert/strict';
import { laserColor, laserCursor, laserFallbackColor, laserGoneMs, laserFadeMs, laserIdleMs, laserPointLimit, peerLaser, sharedLaser, sharedLaserLimit, sharedLaserMarks, trimLaser } from '../src/laser.mjs';

const line = (length, y = 0) => Array.from({ length }, (_, i) => [i * 3.3333, y + Math.sin(i / 4) * 20]);

test('marks fade a while after the person stops, and are removed only once the fade has ended', () => {
  assert.ok(laserIdleMs >= 1000 && laserIdleMs <= 2000);
  assert.ok(laserGoneMs > laserFadeMs);
});

test('a long burst drops its oldest marks first and never the one being drawn', () => {
  const marks = [line(2000), line(1500, 50), line(1000, 100)];
  const newest = marks[2];
  trimLaser(marks);
  assert.equal(marks.length, 2);
  assert.equal(marks.at(-1), newest);
  assert.ok(marks.reduce((sum, mark) => sum + mark.length, 0) <= laserPointLimit);
  const single = [line(laserPointLimit + 500)];
  trimLaser(single);
  assert.ok(single[0].length <= laserPointLimit);
});

test('presence carries the newest marks within the point limit, rounded to a tenth of a pixel', () => {
  const marks = Array.from({ length: 60 }, (_, i) => line(40, i * 30));
  const shared = sharedLaser(marks, '#2563eb');
  assert.equal(shared.color, '#2563eb');
  assert.ok(shared.marks.length <= sharedLaserMarks);
  assert.ok(shared.marks.flat().length <= sharedLaserLimit);
  assert.deepEqual(shared.marks.at(-1).at(-1), marks.at(-1).at(-1).map(value => Math.round(value * 10) / 10));
  assert.ok(shared.marks.flat(2).every(value => Math.abs(value * 10 - Math.round(value * 10)) < 1e-9));
  // A mark that would leave room for a single point is not cut down to a broken one.
  const almostFull = sharedLaser([line(3), line(sharedLaserLimit - 1, 40)], '#2563eb');
  assert.ok(almostFull.marks.every(mark => mark.every(point => point.every(Number.isFinite))));
  assert.equal(sharedLaser([], '#2563eb'), null);
  assert.equal(sharedLaser([line(5)], 'red').color, laserFallbackColor);
});

test('only a well-formed teammate laser is drawn', () => {
  const laser = sharedLaser([line(10), line(5, 30)], '#8d6e63');
  assert.deepEqual(peerLaser(laser), laser);
  for (const bad of [null, {}, { ...laser, marks: [] }, { ...laser, color: 'url(#x)' }, { ...laser, marks: [[[0, 'x']]] }, { ...laser, marks: [[]] },
    { ...laser, marks: Array.from({ length: sharedLaserMarks + 1 }, () => [[0, 0]]) }, { ...laser, marks: [line(sharedLaserLimit + 1)] }]) assert.equal(peerLaser(bad), null);
});

test('the laser cursor takes the person colour, and anything else falls back to red', () => {
  assert.equal(laserColor('#8d6e63'), '#8d6e63');
  assert.equal(laserColor('red'), laserFallbackColor);
  assert.equal(laserColor(undefined), laserFallbackColor);
  assert.match(laserCursor('#8d6e63'), /^url\("data:image\/svg\+xml,.*%238d6e63.*"\)$/);
  assert.ok(!laserCursor('"); background: url(x').includes('background'));
});
