import { runInputs } from '../graph.mjs';
import { maxModelBytes } from '../src/model-assets.mjs';
import { meshyMotionInput, meshyRigOf, meshyToolInput, resolveMeshyTool } from '../src/meshy-tools.mjs';
import { signModelInput, signVideoInput } from './auth.mjs';
import { meshyClient, meshyTaskOf } from './meshy.mjs';
import { NanoError } from './nano-banana.mjs';

// A Meshy tools run (src/meshy-tools.mjs) on the site's MESHY_API_KEY. The model goes by its Meshy task when the card has
// one Meshy still keeps, else as a one-hour signed link, like Retopology's; images go as signed links, like a Video's.
export function meshyToolRequest(graph, nodeId, { meshyApi = false } = {}) {
  const { target, models, images } = runInputs(graph, nodeId), resolved = resolveMeshyTool(target, models, images, { meshyApi });
  if (resolved.blocked) throw new NanoError('bad_request', resolved.issues[0].reason);
  return { model3d: true, tool: true, target, images: [], models, resolved };
}

export async function meshyToolSourceProblem(resolved, files) {
  const model = resolved.model, object = await files.head(`assets/${model.asset}`);
  if (!object) return `The model “${model.label}” is missing from storage.`;
  if (object.size > maxModelBytes) return '3D models can be at most 80 MB.';
  for (const image of resolved.images) {
    const stored = await files.head(`assets/${image.asset}`);
    if (!stored) return `The image “${image.label}” is missing from storage.`;
    if (stored.size > 20 * 1024 * 1024) return 'Meshy takes images up to 20 MB each.';
  }
}

// Rigging Check's reasons (https://docs.meshy.ai/api/v2/rigging-check#rigging-check-output) as one short line.
const rigReasons = {
  not_a_character: 'Meshy can’t rig this: it isn’t a character.',
  unsupported_body_type: 'Meshy rigs only humanoids and four-legged animals.',
  multiple_subjects: 'Meshy can’t rig this: it holds more than one character.',
  has_base: 'Meshy can’t rig a character standing on a base.',
  not_standing: 'Meshy can’t rig this: the character must stand.',
  limbs_not_separated: 'Meshy can’t rig this: arms and legs must be clear of the body.',
  facing_away: 'Meshy can’t rig this: the character must face the front.',
  too_many_faces: 'Rigging takes up to 380,000 triangles. Optimize or Remesh the model first.',
};
export const rigCheckMessage = reasons => rigReasons[reasons?.find(reason => rigReasons[reason?.code])?.code] || 'Meshy can’t rig this model.';
const bodyNames = { biped: 'Meshy sees a humanoid. Choose Biped.', quadruped: 'Meshy sees a four-legged animal. Choose Quadruped.' };

// Runs the operation and returns the cards to place: { url, fbx?, thumbnail?, animated?, meshyTask, meshyRig?, suffix }.
// `onCost` gets the run's charge so far in dollars (a check or a motion clip is billed apart from the main task).
export async function runMeshyTool({ env, resolved, siteOrigin, signal, started, onQueued, onCost, fetcher }) {
  const meshy = meshyClient({ key: env.MESHY_API_KEY, endpoint: env.MESHY_ENDPOINT, signal, ...(fetcher ? { fetcher } : {}) });
  const { op, model, applied } = resolved, secrets = [];
  const sign = async (path, asset, signer) => { const token = await signer(asset, env.SESSION_SECRET); secrets.push(token); return `${siteOrigin}/api/${path}/${asset}?token=${token}`; };
  const url = await sign('model-inputs', model.asset, signModelInput), images = [];
  for (const image of resolved.images) images.push(await sign('video-inputs', image.asset, signVideoInput));
  const charges = new Map(), charge = name => usd => { charges.set(name, usd); onCost([...charges.values()].reduce((sum, value) => sum + value, 0)); };
  const pick = value => { if (!meshy.safe(value)) throw new NanoError('upstream', 'Meshy returned an unsafe or missing model URL.'); return value; };
  const optional = value => value && meshy.safe(value) ? value : undefined;
  // Meshy refuses a task it no longer has (or another account's) before creating anything, so the link is tried next.
  const byTaskOrLink = async (route, body) => {
    const taskId = resolved.input.byTask ? model.meshyTask.id : undefined;
    try { return await meshy.create(route, body(taskId ? { taskId } : { url })); }
    catch (cause) { if (!taskId || !cause.code?.startsWith('input_task_')) throw cause; return meshy.create(route, body({ url })); }
  };
  try {
    started();
    if (op === 'rig' && resolved.input.check) {
      const check = await meshy.task(await meshy.create('rigging/check', { input_task_id: model.meshyTask.id }), charge('check'));
      const found = check.output || {};
      if (found.riggable === false) throw new NanoError('bad_request', rigCheckMessage(found.reasons));
      if (['biped', 'quadruped'].includes(found.animation_type) && found.animation_type !== applied.toolBody) throw new NanoError('bad_request', bodyNames[found.animation_type]);
    }
    if (op === 'edit' || op === 'retexture') {
      const id = await byTaskOrLink(op === 'edit' ? 'model-edit' : 'retexture', source => meshyToolInput(resolved, { ...source, images }));
      onQueued();
      const made = await meshy.wait(id, charge('main'));
      return { outputs: [{ ...made, suffix: op === 'edit' ? ' Edit' : ' Retextured' }], getFile: meshy.file };
    }
    if (op === 'rig') {
      const id = await byTaskOrLink('rigging', source => meshyToolInput(resolved, source));
      onQueued();
      const task = await meshy.task(id, charge('main')), output = task.output || {}, clips = output.basic_animations || {}, rig = meshyTaskOf(task, id);
      const outputs = [{ url: pick(output.rigged_character_glb_url), fbx: optional(output.rigged_character_fbx_url), meshyTask: rig, suffix: ' Rigged' }];
      for (const [name, suffix] of [['walking', ' Walk'], ['running', ' Run']]) {
        const clip = optional(clips[`${name}_glb_url`]);
        if (clip) outputs.push({ url: clip, fbx: optional(clips[`${name}_fbx_url`]), animated: true, meshyTask: rig, suffix });
      }
      return { outputs, getFile: meshy.file };
    }
    let motionTaskId;
    if (applied.toolMotion === 'text') {
      // The motion clip first (https://docs.meshy.ai/api/v2/text-to-motion), then the Animation task plays it on the rig.
      const motion = await meshy.create('text-to-motion', meshyMotionInput(resolved));
      onQueued();
      motionTaskId = (await meshy.task(motion, charge('motion'))).id || motion;
    }
    const id = await meshy.create('animations', meshyToolInput(resolved, { motionTaskId }));
    onQueued();
    const task = await meshy.task(id, charge('main')), output = task.output || {}, rig = meshyRigOf(model);
    return { outputs: [{ url: pick(output.animation_glb_url), fbx: optional(output.processed_animation_fps_fbx_url) || optional(output.animation_fbx_url), animated: true,
      meshyTask: meshyTaskOf(task, id), meshyRig: { id: rig.id, at: rig.at, ...(rig.kind ? { kind: rig.kind } : {}) }, suffix: ' Animated' }], getFile: meshy.file };
  } catch (cause) {
    // A provider error can echo a private input link into the shared run record.
    if (cause instanceof NanoError) for (const token of secrets) cause.message = cause.message.replaceAll(token, '[redacted]');
    throw cause;
  }
}

// Meshy's animation library for the card's move picker and MCP, cached for an hour per Worker isolate: it is free, but
// the whole list comes in one answer (https://docs.meshy.ai/api/v2/animation#list-animations, read 2026-12-04).
let library, libraryAt = 0;
export async function meshyAnimations(env, { search = '', rig } = {}, { fetcher, now = Date.now() } = {}) {
  if (!library || now - libraryAt > 3600000 || fetcher) {
    const list = await meshyClient({ key: env.MESHY_API_KEY, endpoint: env.MESHY_ENDPOINT, signal: AbortSignal.timeout(20000), ...(fetcher ? { fetcher } : {}) }).library();
    library = list.filter(item => Number.isSafeInteger(item?.action_id) && typeof item.name === 'string').map(item => ({ id: item.action_id, name: item.name.slice(0, 120),
      ...(typeof item.category === 'string' ? { category: item.category.slice(0, 60) } : {}), ...(typeof item.sub_category === 'string' ? { subCategory: item.sub_category.slice(0, 60) } : {}),
      rig: item.rig_type === 'quadruped' ? 'quadruped' : 'biped', ...(typeof item.preview_url === 'string' && /^https:\/\//.test(item.preview_url) ? { preview: item.preview_url } : {}) }));
    libraryAt = now;
  }
  const words = String(search).toLowerCase().trim().split(/\s+/).filter(Boolean);
  return library.filter(item => (!rig || item.rig === rig) && words.every(word => `${item.name} ${item.category || ''} ${item.subCategory || ''}`.toLowerCase().includes(word)));
}
