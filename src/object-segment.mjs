// Click-to-select in the browser with MediaPipe's MagicTouch interactive segmenter (Google's own "tap an object" model,
// https://ai.google.dev/edge/mediapipe/solutions/vision/interactive_segmenter, model downloaded 2026-12-09 from
// storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/latest/magic_touch.tflite, 6,227,884 bytes,
// sha256 e24338a7…cd25). Live clicks through SAM 3 on fal took 22–45 s and sometimes timed out; this answers in a moment,
// costs nothing, and the server's SAM 3 stays as the fallback and for agents. The model file is kept out of git like the
// pose models (src/segment-model/), so a cloud build must run where it exists.
import { InteractiveSegmenterLegacy } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { objectMaskPixels } from './object-edits.mjs';

const modelAssetPath = new URL('./segment-model/magic_touch.tflite', import.meta.url).href;
// The same long side the server sends SAM 3, so a Shift-click can add a local mask to a server one and back.
export const segmentLongSide = 1024;
let opening = null;

// One segmenter per page, opened on first use (or when the editor opens, to warm it) and closed with the editor.
export function openSegmenter() {
  opening ||= InteractiveSegmenterLegacy.createFromOptions({ wasmLoaderPath, wasmBinaryPath },
    { baseOptions: { modelAssetPath, delegate: 'CPU' }, outputCategoryMask: true, outputConfidenceMasks: false })
    .catch(error => { opening = null; throw error; });
  return opening;
}
export function closeSegmenter() {
  const pending = opening;
  opening = null;
  pending?.then(model => model.close(), () => {});
}

// `image` at its natural size, (x, y) in its natural pixels. Returns what the server's segment route returns:
// { mask: base64 PNG, width, height } at the reduced size, or throws when the model cannot run or found nothing.
export async function segmentLocally(image, x, y) {
  const naturalWidth = image.naturalWidth || image.width, naturalHeight = image.naturalHeight || image.height;
  const scale = Math.min(1, segmentLongSide / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale)), height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  canvas.getContext('2d').drawImage(image, 0, 0, width, height);
  const model = await openSegmenter();
  const result = model.segment(canvas, { keypoint: { x: (x + .5) / naturalWidth, y: (y + .5) / naturalHeight } });
  try {
    const mask = result.categoryMask;
    if (!mask) throw new Error('Nothing found at that point. Try another part of the object.');
    const categories = mask.getAsUint8Array(), w = mask.width, h = mask.height;
    const rgba = objectMaskPixels(categories, w, h, Math.floor((x + .5) / naturalWidth * w), Math.floor((y + .5) / naturalHeight * h));
    if (!rgba) throw new Error('Nothing found at that point. Try another part of the object.');
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    out.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
    return { mask: out.toDataURL('image/png').split(',')[1], width: w, height: h };
  } finally { result.close?.(); }
}
