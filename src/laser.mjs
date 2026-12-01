import { simplifyStroke } from './annotations.mjs';

// The Laser, as in tldraw: marks stay while the person keeps pointing, then all fade together once they stop. Nothing is
// saved to the board; teammates see the marks through presence.
// laserFadeMs is the CSS fade (.laser-marks); the marks are removed a moment after it ends.
export const laserIdleMs = 1200, laserFadeMs = 400, laserGoneMs = laserFadeMs + 50;
export const laserFallbackColor = '#ef4444';
// One burst keeps at most this many points on screen; presence carries at most sharedLaserLimit of them.
export const laserPointLimit = 4000, sharedLaserLimit = 500, sharedLaserMarks = 40;
const hex = /^#[0-9a-f]{3,8}$/i;
const tenth = value => Math.round(value * 10) / 10;

export const laserColor = color => typeof color === 'string' && hex.test(color) ? color : laserFallbackColor;

// Keeps a long burst within laserPointLimit by dropping its oldest marks (never the one being drawn).
export function trimLaser(marks) {
  let total = marks.reduce((sum, mark) => sum + mark.length, 0);
  while (total > laserPointLimit && marks.length > 1) total -= marks.shift().length;
  if (total > laserPointLimit) marks[0] = simplifyStroke(marks[0], .75, laserPointLimit);
  return marks;
}

// The newest marks that fit sharedLaserLimit points, each simplified and rounded to a tenth of a canvas pixel.
export function sharedLaser(marks, color) {
  const shared = [];
  let total = 0;
  for (const mark of [...marks].reverse()) {
    const room = sharedLaserLimit - total;
    if (shared.length >= sharedLaserMarks || room < 2) break;
    const points = simplifyStroke(mark, .75, room).map(([x, y]) => [tenth(x), tenth(y)]);
    if (!points.length) continue;
    shared.unshift(points); total += points.length;
  }
  return shared.length ? { marks: shared, color: laserColor(color) } : null;
}

// A teammate's presence is another person's data: draw it only when it has the shape sharedLaser() gives.
export function peerLaser(value) {
  const marks = value?.marks;
  if (!Array.isArray(marks) || !marks.length || marks.length > sharedLaserMarks || typeof value.color !== 'string' || !hex.test(value.color)) return null;
  let total = 0;
  for (const mark of marks) {
    if (!Array.isArray(mark) || !mark.length) return null;
    total += mark.length;
    if (total > sharedLaserLimit || !mark.every(point => Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]))) return null;
  }
  return { marks, color: value.color };
}

// The pointer while the Laser is chosen: a dot in the person's colour inside a white ring and a soft glow, hotspot centred.
export function laserCursor(color) {
  const fill = laserColor(color).replace('#', '%23');
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='12' r='8' fill='${fill}' opacity='.25'/%3E%3Ccircle cx='12' cy='12' r='4.5' fill='${fill}' stroke='white' stroke-width='1.8'/%3E%3C/svg%3E")`;
}
