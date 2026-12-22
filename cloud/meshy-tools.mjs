import { runInputs } from '../graph.mjs';
import { maxModelBytes, maxModelClips, meshyClipName } from '../src/model-assets.mjs';
import { meshyMotionInput, meshyRigOf, meshyToolInput, meshyToolRoutes, resolveMeshyTool } from '../src/meshy-tools.mjs';
import { meshyTaskUsable } from '../src/retopo-generation.mjs';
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
  const model = resolved.model, object = model && await files.head(`assets/${model.asset}`);
  if (model && !object) return `The model “${model.label}” is missing from storage.`;
  if (object?.size > maxModelBytes) return '3D models can be at most 80 MB.';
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
  const url = model && await sign('model-inputs', model.asset, signModelInput), images = [];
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
    if (['uv', 'split', 'repair', 'analyze', 'relief'].includes(op)) {
      const route = meshyToolRoutes[op], id = op === 'split' ? await meshy.create(route, meshyToolInput(resolved, { taskId: model.meshyTask.id }))
        : op === 'relief' ? await meshy.create(route, meshyToolInput(resolved, { images })) : await byTaskOrLink(route, source => meshyToolInput(resolved, source));
      onQueued();
      const task = await meshy.task(id, charge('main')), output = task.output || {}, meshyTask = meshyTaskOf(task, id);
      if (op === 'analyze') return { outputs: [], report: printabilityReport(output.printability), getFile: meshy.file };
      const urls = output.model_urls || {}, made = { url: pick(urls.glb || urls.fbx), ...(optional(output.thumbnail_url) ? { thumbnail: output.thumbnail_url } : {}), meshyTask };
      const suffix = { uv: ' UV', split: ' Parts', repair: ' Print-ready', relief: ' Relief' }[op];
      return { outputs: [{ ...made, suffix, ...(op === 'split' ? { split: true } : {}), ...(op === 'repair' ? { report: repairReport(output.print_repair_report) } : {}) }], getFile: meshy.file };
    }
    if (op === 'rig') {
      const id = await byTaskOrLink('rigging', source => meshyToolInput(resolved, source));
      onQueued();
      const task = await meshy.task(id, charge('main')), output = task.output || {}, clips = output.basic_animations || {}, rig = meshyTaskOf(task, id);
      // One card: the rigged model, holding every clip Meshy made with it (today walking and running; an empty URL is one
      // it couldn't make) under a name, switched on the card itself.
      const made = [];
      for (const [key, value] of Object.entries(clips)) {
        const name = /^([a-z][a-z0-9_]*)_glb_url$/.exec(key)?.[1], url = optional(value);
        if (!name || name.endsWith('_armature') || !url || made.length >= maxModelClips) continue;
        made.push({ name: meshyClipName(name), url, fbx: optional(clips[`${name}_fbx_url`]) });
      }
      return { outputs: [{ url: pick(output.rigged_character_glb_url), fbx: optional(output.rigged_character_fbx_url), meshyTask: rig, suffix: ' Rigged', clips: made }], getFile: meshy.file };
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

// Analyze Printability's verdict (https://docs.meshy.ai/api/v2/analyze-printability#analyze-printability-output), kept
// on the run as numbers and words the card translates.
const finite = value => Number.isFinite(value) ? Math.round(value * 1000) / 1000 : undefined;
export function printabilityReport(found = {}) {
  const metrics = found.metrics || {}, size = found.intended_print?.dimensions_mm;
  return Object.fromEntries(Object.entries({ status: ['healthy', 'warning', 'error'].includes(found.status) ? found.status : 'unknown', errors: finite(found.error_count), warnings: finite(found.warning_count),
    watertight: typeof metrics.is_watertight === 'boolean' ? metrics.is_watertight : undefined, holes: finite(metrics.holes), thin: finite(found.thin_walls?.thin_area_ratio),
    size: Array.isArray(size) && size.length === 3 && size.every(Number.isFinite) ? size.map(value => Math.round(value)) : undefined }).filter(([, value]) => value !== undefined));
}
// Repair's thin-wall result as "12% → 1%", or nothing when Meshy only fixed the mesh.
function repairReport(found) {
  const percent = value => `${Math.round(value * 100)}%`;
  return Number.isFinite(found?.thin_area_ratio_before) && Number.isFinite(found?.thin_area_ratio_after) ? `${percent(found.thin_area_ratio_before)} → ${percent(found.thin_area_ratio_after)}` : undefined;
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

// Convert as a download on a model card (https://docs.meshy.ai/api/v2/convert, 1 credit, read 2026-12-04): Meshy writes
// the model as OBJ, STL, USDZ, 3MF or Blend, and the Worker passes the file straight to the person, storing nothing. It
// is a download rather than a node because the board shows GLB and FBX cards only, and a converted file is something to
// take away, not to build on. Resize is left out: Meshy's Resize only rescales, which a slicer or DCC does for free, and
// Repair for printing already takes a print height.
export const meshyExportFormats = Object.freeze(['obj', 'stl', 'usdz', '3mf', 'blend']);
const exportTypes = { obj: 'text/plain', stl: 'model/stl', usdz: 'model/vnd.usdz+zip', '3mf': 'model/3mf', blend: 'application/octet-stream' };
const convertible = new Set(['text-to-3d', 'image-to-3d', 'multi-image-to-3d', 'remesh', 'retexture', 'model-edit', 'uv-unwrap', 'print-repair', 'print-split', 'relief']);
export async function meshyConvert({ env, user, model, format, siteOrigin, directory, limits, signal = AbortSignal.timeout(5 * 60 * 1000), fetcher }) {
  if (!env.MESHY_API_KEY) throw new NanoError('bad_request', 'Meshy tools run on Meshy’s own API, and this site has no Meshy API key yet.');
  if (!meshyExportFormats.includes(format)) throw new NanoError('bad_request', 'Choose OBJ, STL, USDZ, 3MF or Blend.');
  const reserved = await directory.reserveNano(user.email, { ...limits, estimateUsd: .02, images: 0, kind: 'convert3d', via: 'browser', provider: 'meshy' });
  // A paused key was already told to the owner when it failed.
  if (reserved.error) throw new NanoError(reserved.paused ? 'busy' : 'quota', reserved.error);
  let usd = 0;
  try {
    const meshy = meshyClient({ key: env.MESHY_API_KEY, endpoint: env.MESHY_ENDPOINT, signal, ...(fetcher ? { fetcher } : {}) }), task = model.meshyTask;
    const byTask = task && meshyTaskUsable(task) && convertible.has(task.kind || 'image-to-3d') ? task.id : undefined;
    const link = async () => `${siteOrigin}/api/model-inputs/${model.asset}?token=${await signModelInput(model.asset, env.SESSION_SECRET)}`;
    let id;
    try { id = await meshy.create('convert', byTask ? { input_task_id: byTask, target_formats: [format] } : { model_url: await link(), target_formats: [format] }); }
    catch (cause) { if (!byTask || !cause.code?.startsWith('input_task_')) throw cause; id = await meshy.create('convert', { model_url: await link(), target_formats: [format] }); }
    usd = .02;
    const done = await meshy.task(id, cost => { usd = cost; }), url = done.output?.model_urls?.[format];
    if (!meshy.safe(url)) throw new NanoError('upstream', 'Meshy returned no converted file.');
    const file = await meshy.file(url);
    const name = `${String(model.name || 'model').replace(/[^\w .()-]+/g, '_').slice(0, 100)}.${format}`;
    return new Response(file.body, { headers: { 'Content-Type': exportTypes[format], 'Content-Disposition': `attachment; filename="${name}"`, ...(file.headers.get('Content-Length') ? { 'Content-Length': file.headers.get('Content-Length') } : {}) } });
  } finally {
    try { await directory.settleNano(reserved.reservation, { images: 0, usd }); } catch (cause) { console.error('Could not record a Meshy conversion:', cause); }
  }
}
