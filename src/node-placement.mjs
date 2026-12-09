import { captionHeight, nodeSize as graphNodeSize, textNodeSize } from '../graph.mjs';
import { groupBounds } from './canvas.mjs';

// A card's size before the canvas measures it; an open prompt keeps the size it was last drawn at.
// An unmeasured prompt is as tall as its text lays out, with room for an Inputs row (Dec 9 2026: a flat 150px let a new
// object-edit prompt land over the lower part of the one before it).
export const cardSize = node => node.type === 'text' && !node.data.collapsed ? { width: node.measured?.width || 310, height: node.measured?.height || node.data.height || Math.max(150, textNodeSize(node, true).height) } : graphNodeSize(node);

// Free positions lie at the wanted coordinates or an obstacle's edge. Search columns nearest first.
export function nearestFreePosition(wanted, size, boxes, limits = {}) {
  const { minX = -Infinity, maxX = Infinity, minY = -Infinity, maxY = Infinity } = limits;
  if (minX > maxX || minY > maxY) return null;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const xs = [...new Set([wanted.x, minX, maxX, ...boxes.flatMap(box => [box.x - size.width, box.x + box.width])]
    .filter(Number.isFinite).map(x => clamp(x, minX, maxX)))].sort((a, b) => Math.abs(a - wanted.x) - Math.abs(b - wanted.x) || b - a);
  let best = null, distance = Infinity;
  for (const x of xs) {
    const dx = x - wanted.x;
    if (dx * dx > distance) break;
    const intervals = boxes.filter(box => x < box.x + box.width && x + size.width > box.x)
      .map(box => [box.y - size.height, box.y + box.height]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [];
    for (const interval of intervals) {
      const last = merged.at(-1);
      if (last && interval[0] < last[1]) last[1] = Math.max(last[1], interval[1]);
      else merged.push([...interval]);
    }
    let y = clamp(wanted.y, minY, maxY);
    const blocked = merged.find(([top, bottom]) => y > top && y < bottom);
    if (blocked) {
      const options = blocked.filter(y => y >= minY && y <= maxY).sort((a, b) => Math.abs(a - wanted.y) - Math.abs(b - wanted.y) || b - a);
      if (!options.length) continue;
      y = options[0];
    }
    const score = dx * dx + (y - wanted.y) ** 2;
    if (score < distance || (score === distance && Math.abs(y - wanted.y) < Math.abs(best.y - wanted.y))) {
      best = { x, y }; distance = score;
    }
  }
  return best;
}

export function boundingBox(boxes) {
  const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y));
  return { x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y };
}

// The least zoom a reveal may step out to so a new card and its prompt show together; light cards start below .38.
export const minRevealZoom = .4;
// Keep zoom and move only the axes that hide the new card. Include its source (the prompt) when both fit, zooming out
// as far as minRevealZoom when they fit only that way, and otherwise keeping the prompt in view while moving toward the
// card: the prompt's model buttons carry each run's progress.
// `cover` is a floating panel over the canvas (the generation tray): a card under it counts as hidden.
export function revealViewport(box, viewport, bounds, source, cover) {
  const left = 30, right = bounds.width - 30, top = 60, bottom = bounds.height - 90, card = box;
  let { zoom } = viewport;
  const screen = (box, view) => ({ x: box.x * view.zoom + view.x, y: box.y * view.zoom + view.y, width: box.width * view.zoom, height: box.height * view.zoom });
  const covered = view => { const at = screen(card, view); return !!cover && at.x < cover.x + cover.width && at.x + at.width > cover.x && at.y < cover.y + cover.height && at.y + at.height > cover.y; };
  const visible = box => box.x * zoom + viewport.x >= left && box.y * zoom + viewport.y >= top
    && (box.x + box.width) * zoom + viewport.x <= right && (box.y + box.height) * zoom + viewport.y <= bottom;
  if (visible(box) && !covered(viewport)) return null;
  const axis = (start, size, offset, low, high) => size * zoom > high - low ? low - start * zoom
    : Math.max(low - start * zoom, Math.min(high - (start + size) * zoom, offset));
  let keep = null;
  if (source) {
    const together = boundingBox([box, source]), fit = Math.min((right - left) / (together.width * zoom), (bottom - top) / (together.height * zoom));
    if (fit >= 1 || zoom * fit >= minRevealZoom) { box = together; zoom = Math.min(zoom, zoom * fit); }
    else keep = source;
  }
  const target = { x: axis(box.x, box.width, viewport.x, left, right), y: axis(box.y, box.height, viewport.y, top, bottom), zoom };
  if (keep) {
    // Too far to show with its prompt even zoomed out: the prompt stays in view, since its model buttons carry each
    // run's progress, and the camera moves toward the new card only as far as that allows.
    const hold = (start, size, offset, low, high) => size * zoom > high - low ? offset : Math.min(high - (start + size) * zoom, Math.max(low - start * zoom, offset));
    target.x = hold(keep.x, keep.width, target.x, left, right); target.y = hold(keep.y, keep.height, target.y, top, bottom);
  }
  if (covered(target)) {
    // Slide the card out from under the panel: below it when that still fits, otherwise to its left.
    const at = screen(card, target), down = cover.y + cover.height + 12 - at.y;
    if (at.y + at.height + down <= bottom) target.y += down; else target.x += cover.x - 12 - (at.x + at.width);
  }
  return target;
}

// Prefer a free spot in the visible canvas, then the nearest space outside it.
export function freeSpot(graph, wanted, bounds, size = { width: 310, height: 150 }) {
  const boxes = [...graph.nodes.map(node => { const size = cardSize(node), caption = captionHeight(node); return { x: node.position.x, y: node.position.y - caption, width: size.width, height: size.height + caption }; }), ...(graph.groups || []).map(group => groupBounds(group, graph.nodes))];
  const obstacles = boxes.map(box => ({ x: box.x - 30, y: box.y - 30, width: box.width + 60, height: box.height + 60 }));
  const limits = bounds && { minX: bounds.x, maxX: bounds.x + bounds.width - size.width, minY: bounds.y, maxY: bounds.y + bounds.height - size.height };
  return (bounds && nearestFreePosition(wanted, size, obstacles, limits)) || nearestFreePosition(wanted, size, obstacles);
}
