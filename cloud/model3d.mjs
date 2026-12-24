import { runInputs } from '../graph.mjs';
import { resolveModel3d } from '../src/model3d-generation.mjs';
import { glbLength, isFbx, modelHeaderBytes, maxModelBytes } from '../src/model-assets.mjs';
import { falHost, falQueue, falResultUrl, safeFalEndpoint } from './fal-queue.mjs';
import { assetTypes, imageFormat, readBody } from './assets.mjs';
import { upscaleSettings } from './upscale.mjs';
import { NanoError, nanoSettings, cents } from './nano-banana.mjs';

// fal model schemas and prices read 2026-11-14:
// https://fal.ai/models/fal-ai/hunyuan-3d/v3.1/pro/image-to-3d/api (Normal, no PBR/extra views/custom face count)
// https://fal.ai/models/fal-ai/trellis-2/api (1024) and https://fal.ai/models/fal-ai/hyper3d/rodin/v2.5/api (High, PBR GLB).
// `meshy`: Meshy runs on Meshy's own API (cloud/meshy.mjs) with the site's MESHY_API_KEY, and on fal without it.
export async function model3dStatus(user, env, directory) {
  const fal = upscaleSettings(env).fal, tripo = !!env.TRIPO_API_KEY, meshy = !!env.MESHY_API_KEY, configured = fal || tripo || meshy, allowed = await directory.model3dAllowed(user.email);
  if (!configured || !allowed) return { configured, allowed, tripo, meshy };
  const { dailyUsd, monthlyUsd } = nanoSettings(env), { spentTodayUsd, teamSpentUsd, paused } = await directory.nanoUsage(user.email);
  // A pause stops 3D for everyone only when its key is the site's only 3D key.
  const keys = [fal && 'fal', tripo && 'tripo', meshy && 'meshy'].filter(Boolean), pause = keys.length === 1 ? paused?.[keys[0]] : undefined;
  return { configured, allowed, tripo, meshy, dailyUsd, spentTodayUsd: cents(spentTodayUsd), monthlyUsd, teamSpentUsd: cents(teamSpentUsd),
    ...(pause ? { paused: pause } : {}), ...(fal && paused?.fal ? { falPaused: paused.fal } : {}), ...(tripo && paused?.tripo ? { tripoPaused: paused.tripo } : {}), ...(meshy && paused?.meshy ? { meshyPaused: paused.meshy } : {}) };
}
export function model3dRequest(graph, nodeId, { tripoApi = false, meshyApi = false } = {}) {
  const { target, images } = runInputs(graph, nodeId), resolved = resolveModel3d(target, images, { tripoApi, meshyApi });
  if (resolved.blocked) throw new NanoError('bad_request', resolved.issues[0].reason);
  return { model3d: true, target, images, resolved };
}
export async function falModel3d({ resolved, ...options }) {
  const result = await falQueue({ ...options, model: resolved.endpoint, name: '3D generator' }), endpoint = safeFalEndpoint(options.endpoint);
  const url = resolved.tripo ? result?.model_urls?.[resolved.applied.meshQuad ? 'fbx' : 'glb']?.url || result?.model_mesh?.url
    // Meshy's quads survive only in its FBX (a GLB stores triangles); otherwise its GLB.
    : resolved.modeler === 'meshy' && resolved.applied.meshQuad ? result?.model_urls?.fbx?.url || result?.model_glb?.url
    : (resolved.modeler === 'rodin' ? result?.model_mesh : result?.model_glb)?.url;
  const thumbnail = (resolved.tripo ? result?.rendered_image : result?.thumbnail)?.url;
  if (!falResultUrl(url, endpoint) || (thumbnail !== undefined && !falResultUrl(thumbnail, endpoint))) throw new NanoError('upstream', 'The 3D generator returned an unreadable model or poster. Try again.');
  return { url, ...(thumbnail ? { thumbnail } : {}) };
}
// Result downloads carry no key, so they may follow a CDN redirect; the Worker's strictly-public fetch keeps them off
// private hosts. (Workers reject `redirect: 'error'`, read 2026-11-14 from a local run.)
export async function model3dFile(url, { endpoint = falHost, signal, fetcher = fetch } = {}) {
  if (!falResultUrl(url, safeFalEndpoint(endpoint))) throw new NanoError('upstream', 'The 3D generator returned an unsafe file URL.');
  const file = await fetcher(url, { signal });
  if (!file.ok) { await file.body?.cancel(); throw new NanoError('upstream', 'Could not download the 3D model or poster. Try again.'); }
  return file;
}
export async function model3dPoster(url, options, getFile = model3dFile) {
  const bytes = await readBody(await getFile(url, options), 6 * 1024 * 1024), format = imageFormat(bytes);
  if (!['png', 'jpg', 'webp'].includes(format)) throw new Error('The 3D poster must be PNG, JPEG or WebP.');
  return { bytes, format };
}

// R2 multipart uploads keep only a 5 MiB part in the room, never an 80 MB file or two models at once. No object becomes
// visible until its header and final byte count pass. On failure even uncommitted parts are removed.
export const storeGeneratedModel = (file, files, id, signal) => storeModel(file, files, id, signal, true);
export const storeModelGlb = async (file, files, asset, signal) => (await storeModel(file, files, asset, signal, false)).bytes;

async function storeModel(file, files, id, signal, generated) {
  if (Number(file.headers.get('Content-Length')) > maxModelBytes) { await file.body?.cancel(); throw new Error('3D models can be at most 80 MB.'); }
  if (!file.body) throw new Error('The 3D model is empty.');
  const reader = file.body.getReader(), partSize = 5 * 1024 * 1024;
  let buffer = new Uint8Array(partSize), filled = 0, total = 0, expected, upload, asset, metadata;
  const sniff = () => {
    const header = buffer.subarray(0, filled), format = generated && isFbx(header) ? 'fbx' : 'glb';
    if (format === 'glb') {
      if (generated && !header.subarray(0, 4).every((byte, index) => byte === 'glTF'.charCodeAt(index))) throw new Error('Invalid GLB or FBX magic.');
      expected = glbLength(header);
    }
    asset = generated ? `${id}.${format}` : id;
    metadata = { httpMetadata: { contentType: assetTypes[format] } };
  };
  const parts = [];
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxModelBytes) throw new Error('3D models can be at most 80 MB.');
      let offset = 0;
      while (offset < value.byteLength) {
        const count = Math.min(partSize - filled, value.byteLength - offset);
        buffer.set(value.subarray(offset, offset + count), filled); filled += count; offset += count;
        if (!asset && filled >= (generated ? modelHeaderBytes : 12)) sniff();
        if (expected && total > expected) throw new Error('GLB length does not match the file.');
        if (filled === partSize) {
          upload ||= await files.createMultipartUpload(`assets/${asset}`, metadata);
          parts.push(await upload.uploadPart(parts.length + 1, buffer));
          buffer = new Uint8Array(partSize); filled = 0;
        }
      }
    }
    signal?.throwIfAborted();
    if (!asset) sniff();
    if (expected && total !== expected) throw new Error('GLB length does not match the file.');
    if (upload) {
      if (filled) parts.push(await upload.uploadPart(parts.length + 1, buffer.subarray(0, filled)));
      await upload.complete(parts);
    } else await files.put(`assets/${asset}`, buffer.subarray(0, filled), metadata);
    return { asset, bytes: total };
  } catch (cause) {
    await reader.cancel().catch(() => {});
    if (upload) await upload.abort().catch(() => {});
    throw cause;
  } finally { reader.releaseLock(); }
}
