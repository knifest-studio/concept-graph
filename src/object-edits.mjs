export const objectActions = ['font', 'colour', 'material', 'move', 'remove', 'custom'];
export const objectEditNanoOnly = 'Object edits run on Nano Banana';
export const staleObjectEdit = 'The object selection no longer matches the image. Select it again.';
export const objectAssetKeys = ['source', 'mask', 'marked', 'base'];
export const imageAssetPattern = /^[\da-f-]{36}\.(png|jpg|webp|gif)$/;
export const validObjectValue = (action, value) => action === 'move' || action === 'remove'
  ? value === undefined
  : typeof value === 'string' && value.length <= 300 && !!value.trim() && (action !== 'colour' || /^#[0-9a-f]{6}$/i.test(value));

export function validateObjectEdit(edit) {
  const asset = value => typeof value === 'string' && imageAssetPattern.test(value);
  const png = value => asset(value) && value.endsWith('.png');
  if (!edit || typeof edit !== 'object' || Array.isArray(edit) || Object.keys(edit).some(key => ![...objectAssetKeys, 'action', 'value'].includes(key))
    || !objectActions.includes(edit.action) || !asset(edit.source) || !png(edit.mask) || !png(edit.marked)
    || (edit.action === 'move' ? !png(edit.base) : edit.base !== undefined) || !validObjectValue(edit.action, edit.value)) throw new Error('Invalid object edit.');
}

export function objectInstruction(action, value) {
  switch (action) {
    case 'font': return `Change the font of the text inside the masked area to ${value}. Keep the same words, size, position and colour, and keep everything outside the mask identical.`;
    case 'colour': return `Change the colour of the masked object to ${value}. Keep its shape, texture, lighting and shading, and keep everything outside the mask identical.`;
    case 'material': return `Change the material of the masked object to ${value}. Keep its shape, pose and size, match the scene's lighting, and keep everything outside the mask identical.`;
    case 'remove': return 'Remove the masked object and fill its area with the background that would be behind it. Keep everything outside the mask identical.';
    case 'move': return 'The masked object was moved to a new place. Fill the blurred patch where it used to be with the background that belongs there, and blend the object at its new place naturally, with matching lighting and a contact shadow. Keep everything outside the mask identical.';
    case 'custom': return `${value} Change only the masked area and keep everything outside it identical.`;
    default: throw new Error('Invalid object edit.');
  }
}

// Midpoints on a resolution scale: each tier quadruples the pixel count.
export function nanoLayerSize(size) {
  const pixels = size ? size.width * size.height : 1024 ** 2;
  return pixels < 2 * 1024 ** 2 ? '1K' : pixels < 2 * 2048 ** 2 ? '2K' : '4K';
}

export const objectPromptData = (edit, size) => ({
  text: objectInstruction(edit.action, edit.value), generator: 'nano-banana', nanoImageSize: nanoLayerSize(size), objectEdit: edit,
});

export const objectTint = [230, 40, 180], objectTintAlpha = .55;
export const onMask = (rgba, offset) => Math.min(rgba[offset + 3], Math.max(rgba[offset], rgba[offset + 1], rgba[offset + 2])) >= 128;

// Square dilation in two passes: each row/column visits every pixel once, regardless of radius.
export function dilateLine(length, radius, read, write) {
  let count = 0;
  for (let i = 0; i < Math.min(radius, length); i++) count += read(i);
  for (let i = 0; i < length; i++) {
    if (i + radius < length) count += read(i + radius);
    if (i > radius) count -= read(i - radius - 1);
    write(i, count > 0 ? 1 : 0);
  }
}

/**
 * The clicked object as white on black RGBA. MagicTouch answers with a category mask; the object is whichever category the
 * clicked pixel got (so the result does not hang on which number means "object"), unless that category covers almost the
 * whole picture, which means the click found nothing.
 */
export function objectMaskPixels(categories, width, height, px, py) {
  const picked = categories[Math.min(height - 1, Math.max(0, py)) * width + Math.min(width - 1, Math.max(0, px))];
  let count = 0;
  for (let i = 0; i < categories.length; i++) if (categories[i] === picked) count++;
  if (!count || count > categories.length * .97) return null;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < categories.length; i++) {
    const on = categories[i] === picked ? 255 : 0;
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = on; rgba[i * 4 + 3] = 255;
  }
  return rgba;
}
