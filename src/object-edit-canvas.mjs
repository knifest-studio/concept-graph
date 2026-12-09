import { canvasBlob, canvasPixels, imageCanvas, loadEditImage } from './image-edit-canvas.mjs';
import { dilateLine, objectTint, objectTintAlpha, onMask } from './object-edits.mjs';
import { t } from './i18n.mjs';

export async function selectionFromSegment({ mask, width, height }, previous, subtract = false) {
  const image = await loadEditImage(`data:image/png;base64,${mask}`), canvas = imageCanvas(width, height);
  canvas.getContext('2d').drawImage(image, 0, 0, width, height);
  const rgba = canvasPixels(canvas).data;
  const pixels = previous?.width === width && previous.height === height ? previous.pixels.slice() : new Uint8Array(width * height);
  let left = width, top = height, right = 0, bottom = 0, found = false;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (onMask(rgba, i * 4)) { pixels[i] = subtract ? 0 : 1; found = true; }
    if (pixels[i]) { left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1); }
  }
  if (!found) throw new Error(t('Nothing found at that point. Try another part of the object.'));
  // Taking away the last selected part leaves nothing selected; so do the stray edge pixels two masks of the same thing
  // leave behind (MagicTouch often answers an Alt-click inside an object with the whole object again).
  if (subtract) { let left_ = 0; for (let i = 0; i < pixels.length; i++) left_ += pixels[i]; if (left_ < pixels.length * .002) return null; }
  if (right <= left) return null;
  return { pixels, width, height, box: { x: left / width, y: top / height, width: (right - left) / width, height: (bottom - top) / height } };
}

export function paintObjectSelection(canvas, selection, moving) {
  const { pixels, width, height } = selection;
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d'), rgba = ctx.createImageData(width, height);
  const edgeColour = [255, 182, 232, 255], dim = [0, 0, 0, 125], fill = [...objectTint, 95];
  for (let i = 0; i < pixels.length; i++) {
    if (!pixels[i]) continue;
    const edge = i % width === 0 || (i + 1) % width === 0 || !pixels[i - 1] || !pixels[i + 1] || !pixels[i - width] || !pixels[i + width];
    rgba.data.set(edge ? edgeColour : moving ? dim : fill, i * 4);
  }
  ctx.putImageData(rgba, 0, 0);
}

function stencil(selection) {
  const { pixels, width, height } = selection, canvas = imageCanvas(width, height), ctx = canvas.getContext('2d'), rgba = ctx.createImageData(width, height);
  for (let i = 0; i < pixels.length; i++) rgba.data[i * 4 + 3] = 255 * pixels[i];
  ctx.putImageData(rgba, 0, 0);
  return canvas;
}

export function objectCutout(image, selection, width = selection.width, height = selection.height) {
  const canvas = imageCanvas(width, height), ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, width, height);
  ctx.globalCompositeOperation = 'destination-in'; ctx.imageSmoothingEnabled = false;
  ctx.drawImage(stencil(selection), 0, 0, width, height);
  return canvas;
}

// Blur a sample around the old position with the selected pixels removed. Fill any holes remaining after the blur
// with the surrounding colour so the original object does not show through the middle.
function moveBackground(image, selection) {
  const scale = 160 / Math.max(selection.width, selection.height), w = Math.max(1, Math.round(selection.width * scale)), h = Math.max(1, Math.round(selection.height * scale));
  const surroundings = imageCanvas(w, h), ctx = surroundings.getContext('2d');
  ctx.drawImage(image, 0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(stencil(selection), 0, 0, w, h);
  const { x, y, width, height } = selection.box, { data } = canvasPixels(surroundings);
  const rgb = [0, 0, 0]; let count = 0;
  for (let j = Math.max(0, Math.floor(y * h) - 12); j < Math.min(h, (y + height) * h + 12); j++) {
    for (let i = Math.max(0, Math.floor(x * w) - 12); i < Math.min(w, (x + width) * w + 12); i++) {
      const k = (j * w + i) * 4;
      if (data[k + 3] < 128) continue;
      for (let c = 0; c < 3; c++) rgb[c] += data[k + c];
      count++;
    }
  }
  const blurred = imageCanvas(w, h), blur = blurred.getContext('2d');
  blur.fillStyle = `rgb(${rgb.map(value => Math.round(value / (count || 1))).join(',')})`; blur.fillRect(0, 0, w, h);
  blur.filter = 'blur(10px)'; blur.drawImage(surroundings, 0, 0);
  return blurred;
}

function editMask(selection, width, height, dx, dy, radius) {
  const { pixels, width: w, height: h } = selection;
  const row = new Uint8Array(width * height), column = new Uint8Array(height);
  const at = (x, y) => x >= 0 && x < width && y >= 0 && y < height ? pixels[Math.floor((y + .5) * h / height) * w + Math.floor((x + .5) * w / width)] : 0;
  for (let y = 0; y < height; y++) dilateLine(width, radius, x => at(x, y) || at(x - dx, y - dy), (x, on) => { row[y * width + x] = on; });
  const canvas = imageCanvas(width, height), ctx = canvas.getContext('2d'), rgba = ctx.createImageData(width, height);
  for (let x = 0; x < width; x++) {
    dilateLine(height, radius, y => row[y * width + x], (y, on) => { column[y] = on; });
    for (let y = 0; y < height; y++) rgba.data[((y * width + x) * 4) + 3] = column[y] * 255;
  }
  ctx.putImageData(rgba, 0, 0);
  return canvas;
}

function isOpaque(ctx, width, height) {
  for (let y = 0; y < height; y += 128) {
    const { data } = ctx.getImageData(0, y, width, Math.min(128, height - y));
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  }
  return true;
}

export async function saveObjectEdit(image, selection, { source, action, value, offset }, upload) {
  const width = image.naturalWidth, height = image.naturalHeight, moving = action === 'move', [dx, dy] = moving ? offset : [0, 0];
  const base = imageCanvas(width, height), ctx = base.getContext('2d'); ctx.drawImage(image, 0, 0);
  if (moving) {
    const cutout = objectCutout(image, selection, width, height), fill = objectCutout(moveBackground(image, selection), selection, width, height);
    ctx.globalCompositeOperation = 'destination-out'; ctx.imageSmoothingEnabled = false;
    ctx.drawImage(stencil(selection), 0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(fill, 0, 0); ctx.drawImage(cutout, dx, dy);
    cutout.width = fill.width = 0;
  }
  let baseBlob;
  if (moving) {
    // An opaque canvas encodes as RGB even in browsers that otherwise save an all-opaque canvas with an alpha channel.
    if (isOpaque(ctx, width, height)) {
      const opaque = imageCanvas(width, height, { alpha: false });
      opaque.getContext('2d').drawImage(base, 0, 0); baseBlob = await canvasBlob(opaque); opaque.width = 0;
    } else baseBlob = await canvasBlob(base);
  }
  const mask = editMask(selection, width, height, dx, dy, moving ? 12 : 8), maskCtx = mask.getContext('2d');
  maskCtx.globalCompositeOperation = 'source-in'; maskCtx.fillStyle = `rgb(${objectTint.join(',')})`; maskCtx.fillRect(0, 0, width, height);
  ctx.globalAlpha = objectTintAlpha; ctx.drawImage(mask, 0, 0);
  const markedBlob = await canvasBlob(base); base.width = 0;
  maskCtx.fillStyle = 'white'; maskCtx.fillRect(0, 0, width, height);
  maskCtx.globalCompositeOperation = 'destination-over'; maskCtx.fillStyle = 'black'; maskCtx.fillRect(0, 0, width, height);
  const maskBlob = await canvasBlob(mask); mask.width = 0;
  return { source, action, ...(value === undefined ? {} : { value }), mask: await upload(maskBlob), marked: await upload(markedBlob), ...(baseBlob ? { base: await upload(baseBlob) } : {}) };
}
