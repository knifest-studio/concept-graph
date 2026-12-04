import { runInputs } from '../graph.mjs';
import { maxModelBytes } from '../src/model-assets.mjs';
import { meshyTaskUsable, resolveRetopo, retopoInput } from '../src/retopo-generation.mjs';
import { signModelInput } from './auth.mjs';
import { falQueue, falResultUrl, safeFalEndpoint } from './fal-queue.mjs';
import { model3dFile } from './model3d.mjs';
import { NanoError } from './nano-banana.mjs';
import { meshyClient } from './meshy.mjs';
import { tripoClient } from './tripo.mjs';
import { upscaleSettings } from './upscale.mjs';

export function retopoRequest(graph, nodeId, { tripoApi, meshyApi = false }) {
  const { target, images, models } = runInputs(graph, nodeId), resolved = resolveRetopo(target, models, { tripoApi, meshyApi });
  if (resolved.blocked) throw new NanoError('bad_request', resolved.issues[0].reason);
  return { model3d: true, retopo: true, target, images, resolved };
}

export async function retopoSourceProblem(resolved, files) {
  const objects = await Promise.all(resolved.inputs.map(model => files.head(`assets/${model.asset}`)));
  for (const [index, model] of resolved.inputs.entries()) {
    const object = objects[index];
    if (!object) return `The model “${model.label}” is missing from storage.`;
    if (object.size > maxModelBytes) return '3D models can be at most 80 MB.';
  }
}

export async function generateRetopo({ env, resolved, source, siteOrigin, signal, started, onQueued, onCost, waitForSlot }) {
  const token = await signModelInput(source.asset, env.SESSION_SECRET), link = `${siteOrigin}/api/model-inputs/${source.asset}?token=${token}`;
  try {
    if (resolved.provider === 'tripo') {
      const tripo = tripoClient({ key: env.TRIPO_API_KEY, endpoint: env.TRIPO_ENDPOINT, signal });
      started();
      const id = await tripo.decimate(retopoInput(resolved, link));
      onQueued();
      return { ...await tripo.wait(id, onCost), getFile: tripo.file };
    }
    if (resolved.provider === 'meshy') {
      // A model Meshy's API made in the last three days goes by its task, so Meshy remeshes its own full-detail copy; a
      // task it no longer has (or another account's) falls back to the link, which a refused create leaves unbilled.
      const meshy = meshyClient({ key: env.MESHY_API_KEY, endpoint: env.MESHY_ENDPOINT, signal }), taskId = meshyTaskUsable(source.meshyTask) ? source.meshyTask.id : undefined;
      started();
      let id;
      try { id = await meshy.create('remesh', retopoInput(resolved, link, { taskId })); }
      catch (cause) { if (!taskId || !cause.code?.startsWith('input_task_')) throw cause; id = await meshy.create('remesh', retopoInput(resolved, link)); }
      onQueued();
      return { ...await meshy.wait(id, onCost, { format: resolved.applied.retopoTopology === 'quad' ? 'fbx' : 'glb' }), getFile: meshy.file };
    }
    const options = { endpoint: upscaleSettings(env).endpoint, signal };
    const result = await falQueue({ ...options, key: env.FAL_KEY, model: resolved.endpoint, name: 'retopology provider', inputKind: 'model',
      submit: send => { started(); return send(retopoInput(resolved, link)); }, onQueued, waitForSlot });
    // Rodin embeds textures in its primary FBX/GLB. Keep the FBX intact to preserve polygon faces.
    const url = result?.model_mesh?.url, thumbnail = result?.rendered_image?.url || result?.thumbnail?.url;
    const endpoint = safeFalEndpoint(options.endpoint);
    if (!falResultUrl(url, endpoint)) throw new NanoError('upstream', 'Rodin Low Poly returned an unreadable model. Try again.');
    return { url, thumbnail: falResultUrl(thumbnail, endpoint) ? thumbnail : undefined, getFile: url => model3dFile(url, options) };
  } catch (cause) {
    // A provider validation error can echo the private input link into the shared run record.
    if (cause instanceof NanoError) cause.message = cause.message.replaceAll(token, '[redacted]');
    throw cause;
  }
}
