// Extract, run by the board's room like an upscale and paid the same way (the person's daily images, the team's month).
// SAM 3 on fal.ai (https://fal.ai/models/fal-ai/sam-3/image/llms.txt, read 2026-11-27) finds every instance of what the
// node's text names in an image and returns a mask, a box ([cx, cy, w, h] as shares of the image) and a score for each,
// $0.005 a request. Each found thing is then cut out of the original's own pixels: by its mask onto transparency, or as
// the rectangle round it. Nothing is redrawn. Masks are asked for plain (apply_mask false) and read by brightness and
// transparency, so either way they come they work, at any size; the cut follows the mask stretched over the original.
import { extractModeOf, runInputs } from '../graph.mjs';
import { falQueue, falResultUrl, safeFalEndpoint } from './fal-queue.mjs';
import { imageTypes } from './assets.mjs';
import { NanoError, describeModel, describeResult, nanoRequest } from './nano-banana.mjs';
import { maskBounds, maskedPng, readPng, reframePngs } from './png-frame.mjs';
import { encoded, pngSheet } from './split-image.mjs';

// At most this many things per image; ones SAM 3 is less sure of than this are left out.
export const maxExtractElements = 16, minExtractScore = .3;

// What one extract node asks for: its connected images, what to find in them and how to cut it.
export function extractRequest(graph, nodeId) {
  const { target, images } = runInputs(graph, nodeId);
  return { extract: true, target, images, prompt: target.data.text.trim().slice(0, 500), mode: extractModeOf(target) };
}

// SAM 3 finds what a short English noun phrase names ("box", "red car"), but people write requests: "extract boxes",
// "вирізати персонажів". Gemini, on the site's key (a text-only flash-lite call, a fraction of a cent, not counted),
// turns the request into that phrase; without the key or if it fails, leading instruction words are dropped instead.
const instruction = /^(?:please\s+)?(?:extract|cut(?:\s+out)?|crop|find|get|select|isolate|segment|separate|pull(?:\s+out)?|take|grab|show)\s+(?:(?:all|every|each|the)\s+)*/i;
export const plainConcept = prompt => prompt.replace(instruction, '').replace(/[.!?]+$/, '').trim() || prompt.trim();
export const conceptPrompt = request => `Someone wants to cut things out of an image. Their request: "${request}". Reply with only the English noun phrase, 1 to 4 words, singular, that names one such thing for an open-vocabulary segmentation model, for example "box", "red car" or "character".`;
export async function extractConcept(prompt, { key, endpoint, signal, fetcher = fetch }) {
  const plain = plainConcept(prompt);
  if (!key) return plain;
  try {
    const { url, init } = nanoRequest(conceptPrompt(prompt), [], { key, endpoint }, describeModel);
    const response = await fetcher(url, { ...init, signal });
    const phrase = describeResult(response.status, await response.json().catch(() => null)).text.split('\n')[0].replace(/^["'«“\s]+|["'»”.\s]+$/g, '');
    return /^[\p{L}\p{N}][\p{L}\p{N} '-]{0,59}$/u.test(phrase) ? phrase.toLowerCase() : plain;
  } catch (error) {
    if (signal?.aborted) throw error;
    return plain;
  }
}

export const extractInput = (prompt, imageUrl) => ({ image_url: imageUrl, prompt, apply_mask: false, return_multiple_masks: true, max_masks: maxExtractElements,
  include_boxes: true, include_scores: true, output_format: 'png' });

const shareBox = raw => Array.isArray(raw) && raw.length === 4 && raw.every(Number.isFinite) && raw[2] > 0 && raw[3] > 0
  ? { x: Math.max(0, raw[0] - raw[2] / 2), y: Math.max(0, raw[1] - raw[3] / 2), width: Math.min(1, raw[2]), height: Math.min(1, raw[3]) } : null;

// The things SAM 3 found that are worth keeping: each mask's address, with its box and score when given.
export function extractElements(result, endpoint) {
  const masks = Array.isArray(result?.masks) ? result.masks : [], boxes = Array.isArray(result?.boxes) ? result.boxes : [];
  const scores = Array.isArray(result?.scores) ? result.scores : [], metadata = Array.isArray(result?.metadata) ? result.metadata : [];
  return masks.map((mask, index) => {
    const meta = metadata.find(item => item?.index === index) || metadata[index] || {}, score = scores[index] ?? meta.score;
    return { url: mask?.url, box: shareBox(boxes[index] || meta.box), score: Number.isFinite(score) ? score : null };
  }).filter(item => typeof item.url === 'string' && falResultUrl(item.url, safeFalEndpoint(endpoint), true) && (item.score === null || item.score >= minExtractScore)).slice(0, maxExtractElements);
}

// Reading order: rows top to bottom (things overlapping by half their height share a row), left to right within one.
export function readingOrder(items) {
  return [...items].sort((a, b) => {
    const overlap = Math.min(a.box.y + a.box.height, b.box.y + b.box.height) - Math.max(a.box.y, b.box.y);
    return overlap > Math.min(a.box.height, b.box.height) / 2 ? a.box.x - b.box.x : a.box.y - b.box.y;
  });
}

// The rectangle cut round a box on the original, a little wider so the edge of the thing is never clipped.
export function elementFrame(box, size) {
  const pad = Math.min(16, Math.round(.015 * Math.max(box.width * size.width, box.height * size.height)));
  const left = Math.max(0, Math.floor(box.x * size.width) - pad), top = Math.max(0, Math.floor(box.y * size.height) - pad);
  const right = Math.min(size.width, Math.ceil((box.x + box.width) * size.width) + pad), bottom = Math.min(size.height, Math.ceil((box.y + box.height) * size.height) + pad);
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}
// The same area on a mask of another size.
const onMask = (frame, size, mask) => {
  const sx = mask.width / size.width, sy = mask.height / size.height, left = Math.min(mask.width - 1, Math.floor(frame.left * sx)), top = Math.min(mask.height - 1, Math.floor(frame.top * sy));
  return { left, top, width: Math.max(1, Math.min(mask.width, Math.ceil((frame.left + frame.width) * sx)) - left), height: Math.max(1, Math.min(mask.height, Math.ceil((frame.top + frame.height) * sy)) - top) };
};

export async function falExtract({ key, endpoint, prompt, imageUrl, signal, onQueued, fetcher = fetch }) {
  const result = await falQueue({ key, endpoint, model: 'fal-ai/sam-3/image', input: extractInput(prompt, imageUrl), signal, onQueued, fetcher, name: 'extractor' });
  return extractElements(result, endpoint);
}

/**
 * Cuts every found thing out of one stored image and hands each to `place` as soon as it is ready, in reading order:
 * `{ bytes, format, contentType, pixels }`. `fetchMask(url)` downloads a mask. The original is read as a PNG (a JPEG or
 * WebP through the IMAGES binding once); rectangles keep its format, cut-outs are PNGs with transparency.
 */
export async function cutElements(env, asset, elements, mode, { fetchMask, place, signal }) {
  const object = await env.FILES.get(`assets/${asset}`);
  if (!object) throw new NanoError('bad_request', 'An image to extract from is missing from storage. Reconnect it and try again.');
  let source;
  try { source = await pngSheet(env, new Uint8Array(await object.arrayBuffer()), { verb: 'extract', fallback: 'resize it first' }); }
  catch (cause) { throw cause?.expected ? new NanoError('bad_request', cause.message) : cause; }
  const sheet = readPng(source.sheet), size = { width: sheet.width, height: sheet.height }, masks = new Map();
  const maskOf = async element => {
    if (!masks.has(element.url)) {
      let bytes = await fetchMask(element.url);
      if (!readPng(bytes)) {
        if (!env.IMAGES) throw new NanoError('upstream', 'The extractor returned a mask the site cannot read.');
        bytes = await encoded(env, bytes, 'image/png');
      }
      masks.set(element.url, bytes);
    }
    return masks.get(element.url);
  };
  // A mask that came without a box is measured; one that is empty is skipped.
  const found = [];
  for (const element of elements) {
    signal?.throwIfAborted();
    if (element.box) { found.push(element); continue; }
    const box = await maskBounds(await maskOf(element));
    if (box) found.push({ ...element, box });
  }
  const ordered = readingOrder(found);
  if (mode === 'box') {
    const frames = ordered.map(element => elementFrame(element.box, size)), crops = await reframePngs(source.sheet, frames);
    if (!crops) throw new NanoError('bad_request', 'This image could not be read.');
    const type = imageTypes[source.format] && ['jpg', 'webp'].includes(source.format) ? imageTypes[source.format] : 'image/png';
    for (const [index, crop] of crops.entries()) {
      signal?.throwIfAborted();
      const bytes = type === 'image/png' ? crop : await encoded(env, crop, type);
      await place({ bytes, format: type === 'image/png' ? 'png' : source.format, contentType: type, pixels: { width: frames[index].width, height: frames[index].height } });
    }
    return ordered.length;
  }
  for (const element of ordered) {
    signal?.throwIfAborted();
    const maskBytes = await maskOf(element), mask = readPng(maskBytes), frame = elementFrame(element.box, size);
    const bytes = await maskedPng(source.sheet, frame, maskBytes, onMask(frame, size, mask));
    if (!bytes) throw new NanoError('upstream', 'The extractor returned a mask the site cannot read.');
    masks.delete(element.url);
    await place({ bytes, format: 'png', contentType: 'image/png', pixels: { width: frame.width, height: frame.height } });
  }
  return ordered.length;
}
