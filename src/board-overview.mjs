import { stamps, strokePath, textboxSize } from './annotations.mjs';
import { canvasThumbnailCache, sharedPreviews, thumbnailWidths } from './canvas-thumbnails.mjs';

// Far out on a big page every card is on screen at once, and thousands of card elements make panning and zooming
// stutter. There the page is drawn as one picture instead: cards from small copies of their images, no elements.
export const overviewNodes = 1500, overviewZoom = .15;

// Whether the page is drawn as the overview. Going in is immediate. Coming out has to build the cards on screen, so it
// waits for the gesture to rest, unless the board is already close enough for the picture to look soft.
export function overviewAt(count, zoom, previous = false, resting = true) {
  if (count <= overviewNodes) return false;
  if (!previous) return zoom < overviewZoom;
  return zoom < overviewZoom + .01 || (!resting && zoom < .3);
}

const cell = 64, side = 2048, perSheet = (side / cell) ** 2;
// Small copies of the page's pictures, packed into shared sheets so that thousands draw quickly. Only previews that
// already exist are used: looking at a board from afar never downloads its originals.
export class PictureSheets {
  constructor({ url, changed, concurrency = 16 }) { Object.assign(this, { url, changed, concurrency }); this.clear(); }
  clear() { this.sheets = []; this.pictures = new Map(); this.queue = []; this.running = 0; this.used = 0; this.generation = (this.generation || 0) + 1; }
  get(asset) {
    if (!this.pictures.has(asset)) { this.pictures.set(asset, null); this.queue.push(asset); this.pump(); }
    return this.pictures.get(asset);
  }
  // Previews that did not exist yet are looked for again the next time the overview opens.
  retry() { for (const [asset, picture] of this.pictures) if (!picture && !this.queue.includes(asset)) this.pictures.delete(asset); }
  async load(asset) {
    const source = this.url(asset), made = canvasThumbnailCache.peek(source, thumbnailWidths.small) || canvasThumbnailCache.peek(source);
    const from = made?.generated ? made.src : sharedPreviews.enabled ? `${source}/thumb` : null, response = from && await fetch(from);
    return response?.status === 200 ? createImageBitmap(await response.blob()) : null;
  }
  pump() {
    const generation = this.generation;
    while (this.running < this.concurrency && this.queue.length) {
      const asset = this.queue.shift();
      this.running++;
      this.load(asset).catch(() => null).then(bitmap => {
        if (generation !== this.generation) { bitmap?.close(); return; }
        this.running--;
        if (bitmap) { this.pictures.set(asset, this.place(bitmap)); bitmap.close(); this.changed(); }
        this.pump();
      });
    }
  }
  place(bitmap) {
    const index = this.used++, slot = index % perSheet, scale = Math.min(1, cell / Math.max(bitmap.width, bitmap.height));
    if (!slot) { const sheet = document.createElement('canvas'); sheet.width = sheet.height = side; this.sheets.push(sheet); }
    const sheet = this.sheets.at(-1), x = slot % (side / cell) * cell, y = Math.floor(slot / (side / cell)) * cell;
    const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale)), context = sheet.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, x, y, width, height);
    return { sheet, x, y, width, height };
  }
}

const pictureOf = node => node.type === 'image' ? node.data.asset : node.type === 'group' ? node.data.slide?.asset : ['model', 'video'].includes(node.type) ? node.data.poster : undefined;
const boxOf = node => ({ x: node.position.x, y: node.position.y, width: node.measured?.width ?? node.width ?? 0, height: node.measured?.height ?? node.height ?? 0 });

// The page as a flat list, bottom to top, prepared once per change rather than once per frame. `view` is canvasView's.
export function overviewItems({ nodes, edges }) {
  const byId = new Map(), items = [];
  for (const node of nodes) {
    if (node.hidden) continue;
    byId.set(node.id, node);
    items.push({ node, ...boxOf(node), z: node.zIndex ?? 0, asset: pictureOf(node) });
  }
  items.sort((a, b) => a.z - b.z);
  const port = (node, type) => { const at = node.handles?.find(handle => handle.type === type), box = boxOf(node); return at ? [box.x + at.x + at.width / 2, box.y + at.y + at.height / 2] : [box.x + (type === 'source' ? box.width : 0), box.y + box.height / 2]; };
  const links = [];
  for (const edge of edges) {
    const source = !edge.hidden && byId.get(edge.source), target = source && byId.get(edge.target);
    if (!target) continue;
    const [x1, y1] = port(source, 'source'), [x2, y2] = port(target, 'target'), dx = x2 - x1, bend = dx >= 0 ? dx / 2 : 6.25 * Math.sqrt(-dx);
    links.push({ image: source.type === 'image' || (source.type === 'group' && !!source.data.slide), selected: !!edge.selected, curve: [x1, y1, x1 + bend, y1, x2 - bend, y2, x2, y2] });
  }
  return { items, links, under: items.findIndex(item => item.z >= 0) < 0 ? items.length : items.findIndex(item => item.z >= 0) };
}

// The topmost item under a point, as a click would pick it up close. A section is picked by its name (drawn above) or
// border only, so its empty inside stays a place to start a selection from.
export function overviewHit(nodes, point, edge = 0) {
  let best = null;
  for (const node of nodes) {
    if (node.hidden || node.selectable === false) continue;
    const { x, y, width, height } = boxOf(node);
    if (point.x < x || point.y < y || point.x > x + width || point.y > y + height) continue;
    if (node.type === 'section' && point.x > x + edge && point.y > y + edge && point.x < x + width - edge && point.y < y + height - edge) continue;
    if (!best || (node.zIndex ?? 0) >= (best.zIndex ?? 0)) best = node;
  }
  return best;
}

const strokes = new WeakMap();
const strokeOf = data => { let path = strokes.get(data); if (!path) strokes.set(data, path = new Path2D(strokePath(data.points))); return path; };
function shapePath(context, kind, { x, y, width, height }) {
  context.beginPath();
  if (kind === 'ellipse') context.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, 2 * Math.PI);
  else if (kind === 'diamond') { context.moveTo(x + width / 2, y); context.lineTo(x + width, y + height / 2); context.lineTo(x + width / 2, y + height); context.lineTo(x, y + height / 2); context.closePath(); }
  else if (kind === 'triangle') { context.moveTo(x + width / 2, y); context.lineTo(x + width, y + height); context.lineTo(x, y + height); context.closePath(); }
  else context.rect(x, y, width, height);
}

export function drawOverview(context, { items, links, under }, { x, y, zoom }, { width, height, ratio, colors, dark, pictures }) {
  const px = 1 / zoom, left = -x * px, top = -y * px, right = left + width * px, bottom = top + height * px;
  context.setTransform(ratio, 0, 0, ratio, 0, 0); context.clearRect(0, 0, width, height);
  context.setTransform(ratio * zoom, 0, 0, ratio * zoom, ratio * x, ratio * y);
  context.imageSmoothingEnabled = true; context.lineJoin = context.lineCap = 'round';
  const draw = item => {
    if (item.x > right || item.y > bottom || item.x + item.width < left || item.y + item.height < top) return;
    const { node } = item, { data } = node;
    if (node.type === 'section') {
      const radius = Math.min(10 * px, item.width / 2, item.height / 2);
      context.beginPath(); context.roundRect(item.x, item.y, item.width, item.height, radius);
      context.globalAlpha = data.color ? dark ? .22 : 1 : .78; context.fillStyle = data.color || colors.card; context.fill();
      context.globalAlpha = 1; context.lineWidth = px; context.strokeStyle = data.color ? colors.muted : colors.border; context.stroke();
    } else if (node.type === 'drawing') {
      context.translate(item.x, item.y); context.lineWidth = Math.max(data.width, px); context.strokeStyle = data.color; context.stroke(strokeOf(data)); context.translate(-item.x, -item.y);
    } else if (node.type === 'arrow') {
      context.beginPath(); context.moveTo(item.x + data.line.x1, item.y + data.line.y1); context.lineTo(item.x + data.line.x2, item.y + data.line.y2);
      context.lineWidth = Math.max(3, px); context.strokeStyle = data.color || colors.muted; context.stroke();
    } else if (node.type === 'shape') { shapePath(context, data.shape, item); context.fillStyle = data.color; context.fill(); }
    else if (node.type === 'sticky') { context.fillStyle = data.color; context.fillRect(item.x, item.y, item.width, item.height); }
    else if (node.type === 'stamp') { if (48 * zoom >= 3) { context.font = '36px sans-serif'; context.textBaseline = 'middle'; context.textAlign = 'center'; context.fillStyle = colors.text; context.fillText(stamps[data.kind] || '', item.x + item.width / 2, item.y + item.height / 2); } }
    else if (node.type === 'textbox') {
      // Headings stay readable; text too small to read is left out, as a map leaves out street names.
      const size = data.size || textboxSize;
      if (size * zoom >= 4) {
        context.font = `600 ${size}px Inter,-apple-system,sans-serif`; context.textBaseline = 'top'; context.textAlign = 'left'; context.fillStyle = data.color || colors.text;
        String(data.text || '').slice(0, 300).split('\n').forEach((line, index) => context.fillText(line, item.x + 4, item.y + 4 + index * size * 1.3, data.width ? item.width : undefined));
      }
    } else if (node.type === 'group' && !data.collapsed) { context.lineWidth = px; context.strokeStyle = colors.border; context.strokeRect(item.x, item.y, item.width, item.height); }
    else {
      const picture = item.asset && pictures.get(item.asset);
      if (picture) context.drawImage(picture.sheet, picture.x, picture.y, picture.width, picture.height, item.x, item.y, item.width, item.height);
      else {
        context.fillStyle = node.type === 'text' ? colors.card : colors.placeholder; context.fillRect(item.x, item.y, item.width, item.height);
        if (node.type === 'text') { context.lineWidth = px; context.strokeStyle = colors.blue; context.globalAlpha = .45; context.strokeRect(item.x, item.y, item.width, item.height); context.globalAlpha = 1; }
      }
    }
    if (node.selected) { context.lineWidth = 2 * px; context.strokeStyle = colors.purple; context.strokeRect(item.x, item.y, item.width, item.height); }
  };
  for (let index = 0; index < under; index++) draw(items[index]);
  for (const kind of [true, false]) for (const selected of [false, true]) {
    context.beginPath();
    let any = false;
    for (const link of links) if (link.image === kind && link.selected === selected) {
      const [x1, y1, x2, y2, x3, y3, x4, y4] = link.curve;
      if (Math.min(x1, x3, x4) > right || Math.max(x1, x2, x4) < left || Math.min(y1, y4) > bottom || Math.max(y1, y4) < top) continue;
      context.moveTo(x1, y1); context.bezierCurveTo(x2, y2, x3, y3, x4, y4); any = true;
    }
    if (!any) continue;
    context.lineWidth = Math.max(2, (selected ? 1.5 : .5) * px); context.strokeStyle = kind ? colors.purple : colors.blue; context.globalAlpha = selected ? 1 : .6; context.stroke(); context.globalAlpha = 1;
  }
  for (let index = under; index < items.length; index++) draw(items[index]);
}
