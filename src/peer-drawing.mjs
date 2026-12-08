import { simplifyStroke } from './annotations.mjs';

// What teammates see of a stroke while it is drawn: the board's own simplification, at most 500 points rounded to a tenth of a
// canvas pixel, so a long gesture stays a few kilobytes per presence update.
export const sharedStrokeLimit = 500;
// Teammates see the outline of at most this many selected items: presence travels whole on every change, and the room
// refuses presence larger than maxPresenceBytes (cloud/board-room.mjs).
export const sharedSelectionLimit = 500;
const tenth = value => Math.round(value * 10) / 10;

export function sharedStroke(points, pen) {
  if (!points?.length) return null;
  return { points: simplifyStroke(points, .75, sharedStrokeLimit).map(([x, y]) => [tenth(x), tenth(y)]), color: pen.color, width: pen.width };
}

// A teammate's presence is another person's data: draw it only when it has the shape sharedStroke() gives.
export function peerStroke(value) {
  const points = value?.points;
  if (!Array.isArray(points) || !points.length || points.length > sharedStrokeLimit) return null;
  if (!points.every(point => Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]))) return null;
  if (typeof value.color !== 'string' || !/^#[0-9a-f]{3,8}$/i.test(value.color) || !Number.isFinite(value.width) || value.width < .5 || value.width > 64) return null;
  return { points, color: value.color, width: value.width };
}

// The tool a teammate holds, as shown on their cursor; Select (and anything unknown) shows the plain pointer.
export const peerTools = new Set(['pen', 'laser', 'sticky', 'shape', 'arrow', 'textbox', 'section', 'stamp']);
export const peerTool = value => peerTools.has(value) ? value : null;
