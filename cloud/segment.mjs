import { extractModel, extractUsd, imageSize } from '../graph.mjs';
import { imageAssetPattern, objectActions, objectPromptData, validObjectValue } from '../src/object-edits.mjs';
import { canEdit } from './access.mjs';
import { MAX_IMAGE_BYTES, readBody } from './assets.mjs';
import { extractElements } from './extract.mjs';
import { falQueue } from './fal-queue.mjs';
import { base64, nanoSettings, NanoError, stopsKey } from './nano-banana.mjs';
import { binaryEditMask, maskBounds, objectEditPngs, readPng, reframePng } from './png-frame.mjs';
import { encoded, pngSheet } from './split-image.mjs';
import { upscaleSettings } from './upscale.mjs';

export const segmentMessages = Object.freeze({
  setup: 'Object selection isn’t set up on this site. Ask the site owner to add a fal.ai key.',
  access: 'Object selection isn’t available for your account. Ask a site admin for access.',
  point: 'Choose a point inside the image.',
  file: 'This image could not be read for object selection.',
  board: 'That image is not used on this board.',
  empty: 'Nothing found at that point. Try another part of the object.',
  busy: 'Object selection is busy. Try again in a moment.',
  failed: 'Could not select the object. Try again.',
});
const fail = (error, status = 400) => Object.assign(new Error(error), { expected: true, status });
const pointCoordinate = n => Number.isSafeInteger(n) && n >= 0;

// SAM 3 API (https://fal.ai/models/fal-ai/sam-3/image/api, read 2026-12-09) leaves the units unstated.
// Assume pixels of the image sent, so a copy reduced to 2048 px on the long side also reduces the point.
export function segmentInput(sheet, size, sent, x, y) {
  const scale = (point, original, reduced) => Math.min(reduced - 1, Math.floor(point * reduced / original));
  return { image_url: `data:image/png;base64,${base64(sheet)}`, prompt: '',
    point_prompts: [{ x: scale(x, size.width, sent.width), y: scale(y, size.height, sent.height), label: 1, object_id: 1 }],
    apply_mask: false, return_multiple_masks: false, max_masks: 1, include_boxes: true, include_scores: true, output_format: 'png' };
}

// The Worker and MCP use the same permission, account-wide rate limit and monthly reservation.
export async function selectObject(env, store, user, { asset, x, y }, { via = 'browser', keepSource = false, fetcher = fetch, signal = AbortSignal.timeout(45_000) } = {}) {
  const settings = upscaleSettings(env);
  if (!settings.fal) throw fail(segmentMessages.setup, 503);
  if (!await store.nanoAllowed(user.email)) throw fail(segmentMessages.access, 403);
  if (typeof asset !== 'string' || !imageAssetPattern.test(asset) || !pointCoordinate(x) || !pointCoordinate(y)) throw fail(segmentMessages.point);
  if (!await store.allowSelection(user.email)) throw fail(segmentMessages.busy, 429);
  const object = await env.FILES.get(`assets/${asset}`);
  if (!object || object.size > MAX_IMAGE_BYTES) throw fail(segmentMessages.file);
  let sheet, size, sent, copy;
  try {
    ({ sheet } = await pngSheet(env, new Uint8Array(await object.arrayBuffer())));
    size = imageSize(sheet);
    if (!size || Math.max(size.width, size.height) > 16384) throw fail(segmentMessages.file);
    if (x >= size.width || y >= size.height) throw fail(segmentMessages.point);
    const scale = Math.min(1, 2048 / Math.max(size.width, size.height));
    sent = { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
    copy = scale === 1 ? sheet : await reframePng(sheet, { ...sent, scale }, MAX_IMAGE_BYTES);
    if (!copy) throw fail(segmentMessages.file);
  } catch (cause) { throw cause.expected && cause.status ? cause : fail(segmentMessages.file); }
  const { dailyImages, monthlyUsd } = nanoSettings(env);
  const { reservation, error, status } = await store.reserveNano(user.email, { dailyImages, monthlyUsd, estimateUsd: extractUsd, images: 0, kind: 'select', via, provider: 'fal' });
  if (error) throw fail(error, status);
  let usd = 0;
  try {
    const result = await falQueue({ key: env.FAL_KEY, endpoint: settings.endpoint, model: extractModel, input: segmentInput(copy, size, sent, x, y),
      signal, fetcher, onQueued: () => { usd = extractUsd; }, name: 'object selector' });
    const [element] = extractElements(result, settings.endpoint);
    if (!element) throw fail(segmentMessages.empty, 422);
    const response = await fetcher(element.url, { signal, redirect: 'manual' });
    if (!response.ok) throw fail(segmentMessages.failed, 502);
    const { width, height } = sent;
    let bytes = await readBody(response, 8 * 1024 * 1024);
    const dimensions = imageSize(bytes);
    if (!dimensions || Math.max(dimensions.width, dimensions.height) > 4096) throw fail(segmentMessages.failed, 502);
    if (!readPng(bytes) && env.IMAGES) bytes = await encoded(env, bytes, 'image/png');
    if (!readPng(bytes)) throw fail(segmentMessages.failed, 502);
    // Accept a smaller provider mask too; normalize it to the sent dimensions and threshold both brightness and alpha.
    const normalized = dimensions.width === width && dimensions.height === height ? bytes : await reframePng(bytes, { ...sent, scale: height / dimensions.height, scaleX: width / dimensions.width });
    const mask = normalized && await binaryEditMask(normalized, sent, true);
    if (!mask) throw fail(segmentMessages.empty, 422);
    return { mask, width, height, box: element.box || await maskBounds(mask, 2048), score: element.score, ...(keepSource ? { sheet, size } : {}) };
  } catch (cause) {
    if (cause.expected && cause.status) throw cause;
    if (cause instanceof NanoError && stopsKey(cause)) {
      await store.pauseKey('fal', cause.message);
      throw fail(cause.message, 503);
    }
    if (signal.aborted || cause.kind === 'busy') throw fail(segmentMessages.busy, 503);
    throw fail(segmentMessages.failed, 502);
  } finally { await store.settleNano(reservation, { images: 0, usd }); }
}

export async function segmentRoute(request, env, user, { boardId, store, room, input, fetcher }) {
  const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'Invalid origin.' }, 403);
  const board = await store.boardFor(boardId, user.email);
  if (!board) return json({ error: 'Board not found.' }, 404);
  if (!canEdit(board.role)) return json({ error: board.role ? 'You can only view this board.' : 'You don’t have access to this board.' }, 403);
  try {
    const point = await input();
    if (typeof point.asset !== 'string' || !imageAssetPattern.test(point.asset) || !pointCoordinate(point.x) || !pointCoordinate(point.y)) throw fail(segmentMessages.point);
    const stamp = /^(\d{1,15}):(\d{1,15})$/.exec(request.headers.get('X-Concept-Graph-Clock') || '');
    const used = await (await room()).usesImageAsset(point.asset, stamp ? Number(stamp[1]) : undefined, stamp ? Number(stamp[2]) : undefined);
    if (used === null) throw fail('Your latest edits have not reached the board yet. Try again in a moment.', 409);
    if (!used) throw fail(segmentMessages.board, 404);
    const result = await selectObject(env, store, user, point, { fetcher });
    return json({ ...result, mask: base64(result.mask) });
  } catch (cause) {
    if (!cause.status) throw cause;
    return json({ error: cause.message }, cause.status);
  }
}

export async function prepareObjectEdit(env, args, source, user) {
  if (source?.type !== 'image') throw fail('Choose an image node on this board.');
  const { action, x, y } = args, value = args.value?.trim(), asset = source.data.asset;
  if (!objectActions.includes(action) || action === 'move' || !validObjectValue(action, value)) throw fail('Choose a valid value for this object edit.');
  if (!nanoSettings(env).configured) throw fail('Nano Banana isn’t set up on this site.', 503);
  const store = env.Directory.get(env.Directory.idFromName('boards'));
  const { mask, sheet, size, box } = await selectObject(env, store, user, { asset, x, y }, { via: 'agent', keepSource: true });
  const ids = [], edit = { action, source: asset, ...(value === undefined ? {} : { value }) };
  try {
    const files = await objectEditPngs(sheet, mask, MAX_IMAGE_BYTES);
    if (!files) throw fail(segmentMessages.file);
    for (const [key, bytes] of Object.entries(files)) {
      const id = `${crypto.randomUUID()}.png`;
      await env.FILES.put(`assets/${id}`, bytes, { httpMetadata: { contentType: 'image/png' } });
      ids.push(id); edit[key] = id;
    }
  } catch (cause) {
    await discardObjectEdit(env, { ids });
    throw cause.expected ? cause : fail(segmentMessages.failed, 502);
  }
  return { data: objectPromptData(edit, size), box, ids };
}

export async function discardObjectEdit(env, { ids }) {
  if (ids.length) await env.FILES.delete(ids.map(asset => `assets/${asset}`)).catch(cause => console.error('Could not remove unused object selection files:', cause));
}
