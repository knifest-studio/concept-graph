import { maxMeshyPrompt, meshyCreditUsd } from './model3d-generation.mjs';
import { meshyTaskUsable } from './retopo-generation.mjs';

// A Meshy tools node runs one of Meshy's model operations on a connected model card, with its own text and connected
// images where the operation takes them. Shared by the card, the board room and MCP, like src/retopo-generation.mjs.
// Meshy API v2, read 2026-12-04 (https://docs.meshy.ai/api/v2/llms-full.txt and https://docs.meshy.ai/api/pricing):
// - Model Edit, POST /openapi/v2/model-edit (https://docs.meshy.ai/api/v2/model-edit), 20 credits: `prompt` ≤600, up
//   to 5 `reference_image_urls`; an untextured, watertight GLB (`model_url`) or an untextured Image/Multi-Image to 3D task
//   made with meshy-6 or 7.x below 4K geometry, a Model Edit or a Repair Printability task (`input_task_id`). Untextured
//   GLB out.
// - Retexture, POST /openapi/v2/retexture (https://docs.meshy.ai/api/v2/retexture), 10 credits (15 at 8K): exactly one
//   of `texture_prompt` ≤800, `texture_image_url` or 1–4 `multiview_image_urls` (not with meshy-6-lite);
//   `texture_model` meshy-7 / meshy-n1 (images only, 2K, no PBR) / meshy-6-lite (2K); `uv_mode` auto / preserve /
//   regenerate; GLB, glTF, OBJ, FBX or STL by URL.
// - Rigging, POST /openapi/v2/rigging (https://docs.meshy.ai/api/v2/rigging), 5 credits: `animation_type` biped /
//   quadruped, `skeleton_template` (biped only), `height_meters`, `include_fingers` (biped, not a quad mesh); at most
//   380,000 triangles; a GLB facing +Z by URL. Out: the rigged character and walking and running clips, GLB and FBX, all kept on one card.
// - Rigging Check, POST /openapi/v2/rigging/check (https://docs.meshy.ai/api/v2/rigging-check), 1 credit, by task only:
//   `riggable`, `reasons[].code`. Run before a Rig from a task, so a car or a bird stops for 1 credit instead of 5.
// - Animation, POST /openapi/v2/animations (https://docs.meshy.ai/api/v2/animation), 3 credits per action: `rig_task_id`
//   and `action_id`, up to 10 `action_ids`, or a `motion_task_id`; `post_process` change_fps 24 / 25 / 30 / 60 (not with
//   a motion clip). The library (GET /openapi/v2/animations/library) is free.
// - Text to Motion, POST /openapi/v2/text-to-motion (https://docs.meshy.ai/api/v2/text-to-motion): `prompt` ≤400,
//   `duration` 2–10 s in 0.5 s steps, `mode` prime (10 credits) or swift (3); biped rigs only.
// - UV Unwrap, POST /openapi/v2/uv-unwrap (https://docs.meshy.ai/api/v2/uv-unwrap), 5 credits: a GLB or a model task;
//   an untextured GLB out, ready for Retexture.
// - Auto Split, POST /openapi/v2/print/split (https://docs.meshy.ai/api/v2/auto-split), 10 credits: only a task of a
//   Meshy 6 or 7 model (not Smart Topology or an upload); `mode` auto or by_parts with a `prompt` naming 1–10 parts (≤600),
//   `keep_texture`, `layout` assembled / on_plate, `connectors`. One GLB holds every part; the board cuts it into a card
//   per part (src/glb-parts.mjs).
// - Repair Printability, POST /openapi/v2/print/repair (https://docs.meshy.ai/api/v2/repair-printability), 10 credits:
//   `printer_type` fdm / sla / full_color, `intended_print_height_mm` 1–1000; the repaired model without textures, in the
//   input's format, and `print_repair_report`.
// - Analyze Printability, POST /openapi/v2/print/analyze (https://docs.meshy.ai/api/v2/analyze-printability), free: the
//   same inputs; a `printability` report and no model, shown as one line on the node.
// - Relief, POST /openapi/v2/relief (https://docs.meshy.ai/api/v2/relief), 20 credits: one connected image (no model);
//   `variant` low / high, `size_mm` 20–250, `carving_mode` emboss / engrave, `bend_mode` off / convex / concave,
//   `color_mapping`. A GLB in meters out.
// Left out: Multi-Color Print (a 3MF only, no preview, which a model card can't show), Text/Image to Image (Nano Banana
// and GPT Image underneath, which the board runs directly), Convert (a download on model cards instead) and Resize.

export const meshyToolTask = 'meshyTool';
export const isMeshyTool = node => node?.type === 'text' && node.data?.task === meshyToolTask;
export const meshyOps = Object.freeze(['edit', 'retexture', 'rig', 'animate', 'uv', 'split', 'repair', 'analyze', 'relief']);
export const meshyPrinters = Object.freeze(['fdm', 'sla', 'full_color']);
export const meshySplitModes = Object.freeze(['auto', 'by_parts']);
export const meshyLayouts = Object.freeze(['assembled', 'on_plate']);
export const meshyReliefs = Object.freeze(['low', 'high']);
export const meshyCarvings = Object.freeze(['emboss', 'engrave']);
export const meshyBends = Object.freeze(['off', 'convex', 'concave']);
export const defaultMeshyOp = 'retexture';
export const meshyOpOf = node => meshyOps.includes(node?.data?.meshyOp) ? node.data.meshyOp : defaultMeshyOp;
export const meshyTextureModels = Object.freeze(['meshy-7', 'meshy-6-lite', 'meshy-n1']);
export const meshyUvModes = Object.freeze(['auto', 'preserve', 'regenerate']);
export const meshyBodies = Object.freeze(['biped', 'quadruped']);
export const meshySkeletons = Object.freeze(['mixamo', 'meshyrig', 'ue5_mannequin', 'unity_humanoid', 'max_biped', 'maya_human_ik', 'blender_rigify_basic_human', 'cc5_hd_neutral_base', 'daz_genesis9']);
export const meshyMotionSources = Object.freeze(['library', 'text']);
export const meshyMotionModes = Object.freeze(['prime', 'swift']);
export const meshyFpsOptions = Object.freeze([24, 25, 30, 60]);
export const maxMeshyActions = 10;
export const maxMeshyEditImages = 5;
export const maxMeshyTextureImages = 4;
const limits = { edit: 600, retexture: maxMeshyPrompt, animate: 400, split: 600 };
export const meshyToolPromptLimit = op => limits[op];
// Whether an operation reads the node's text with these settings, and so whether the card shows the field.
export const meshyToolTakesText = (op, applied = {}) => ['edit', 'retexture'].includes(op) || (op === 'animate' && applied.toolMotion === 'text') || (op === 'split' && applied.toolSplitMode === 'by_parts');
// Defaults are never stored, so a node keeps only what someone chose.
export const meshyToolDefaults = Object.freeze({ toolTextureModel: 'meshy-7', toolTextureResolution: '2k', toolPbr: true, toolUv: 'auto', toolBody: 'biped', toolSkeleton: 'mixamo',
  toolHeight: undefined, toolFingers: false, toolMotion: 'library', toolActions: undefined, toolDuration: 4, toolMotionMode: 'prime', toolFps: undefined,
  toolSplitMode: 'auto', toolKeepTexture: true, toolLayout: 'assembled', toolConnectors: false, toolPrinter: 'fdm', toolPrintHeight: undefined,
  toolRelief: 'low', toolReliefSize: 60, toolCarving: 'emboss', toolBend: 'off', toolColor: false });
export const meshyToolKeys = Object.freeze(Object.keys(meshyToolDefaults));
// What each operation's run is called, for run history, Spending and the output's Info.
export const meshyToolEndpoints = Object.freeze({ edit: 'meshy-api/model-edit', retexture: 'meshy-api/retexture', rig: 'meshy-api/rigging', animate: 'meshy-api/animations',
  uv: 'meshy-api/uv-unwrap', split: 'meshy-api/print/split', repair: 'meshy-api/print/repair', analyze: 'meshy-api/print/analyze', relief: 'meshy-api/relief' });
export const meshyToolNames = Object.freeze({ [meshyToolEndpoints.edit]: 'Meshy Edit', [meshyToolEndpoints.retexture]: 'Meshy Retexture', [meshyToolEndpoints.rig]: 'Meshy Rig', [meshyToolEndpoints.animate]: 'Meshy Animate',
  [meshyToolEndpoints.uv]: 'Meshy UV Unwrap', [meshyToolEndpoints.split]: 'Meshy Auto Split', [meshyToolEndpoints.repair]: 'Meshy Repair for printing', [meshyToolEndpoints.analyze]: 'Meshy Printability check', [meshyToolEndpoints.relief]: 'Meshy Relief' });
// Spending's split by what was made (cloud/directory.mjs spendKinds).
export const meshyToolKinds = Object.freeze({ edit: 'edit3d', retexture: 'retexture', rig: 'rig', animate: 'animate', uv: 'uvunwrap', split: 'print3d', repair: 'print3d', analyze: 'print3d', relief: 'relief' });
// Meshy's create route for each operation (cloud/meshy.mjs).
export const meshyToolRoutes = Object.freeze({ edit: 'model-edit', retexture: 'retexture', rig: 'rigging', uv: 'uv-unwrap', split: 'print/split', repair: 'print/repair', analyze: 'print/analyze', relief: 'relief' });
// Cards an operation places for one model: a rig is one card that also holds Meshy's walking and running clips.
// A split's part count is known once it finishes; a printability check places nothing.
export const meshyToolOutputs = op => op === 'analyze' ? 0 : 1;

const integerIn = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const durationOk = value => typeof value === 'number' && value >= 2 && value <= 10 && Number.isInteger(value * 2);
const checks = {
  toolTextureModel: value => meshyTextureModels.includes(value), toolTextureResolution: value => ['2k', '4k', '8k'].includes(value), toolPbr: value => typeof value === 'boolean',
  toolUv: value => meshyUvModes.includes(value), toolBody: value => meshyBodies.includes(value), toolSkeleton: value => meshySkeletons.includes(value),
  toolHeight: value => typeof value === 'number' && value >= .01 && value <= 1000, toolFingers: value => typeof value === 'boolean', toolMotion: value => meshyMotionSources.includes(value),
  toolActions: value => Array.isArray(value) && value.length >= 1 && value.length <= maxMeshyActions && new Set(value).size === value.length && value.every(id => integerIn(id, 0, 1e9)),
  toolDuration: durationOk, toolMotionMode: value => meshyMotionModes.includes(value), toolFps: value => meshyFpsOptions.includes(value),
  toolSplitMode: value => meshySplitModes.includes(value), toolKeepTexture: value => typeof value === 'boolean', toolLayout: value => meshyLayouts.includes(value),
  toolConnectors: value => typeof value === 'boolean', toolPrinter: value => meshyPrinters.includes(value), toolPrintHeight: value => typeof value === 'number' && value >= 1 && value <= 1000,
  toolRelief: value => meshyReliefs.includes(value), toolReliefSize: value => typeof value === 'number' && value >= 20 && value <= 250, toolCarving: value => meshyCarvings.includes(value),
  toolBend: value => meshyBends.includes(value), toolColor: value => typeof value === 'boolean',
};
export function validateMeshyTool(data) {
  if (data.meshyOp !== undefined && !meshyOps.includes(data.meshyOp)) throw new Error('Invalid Meshy operation.');
  for (const key of meshyToolKeys) if (data[key] !== undefined && !checks[key](data[key])) throw new Error('Invalid Meshy tool setting.');
  if (data.settingsHidden !== undefined && typeof data.settingsHidden !== 'boolean') throw new Error('Invalid Meshy tool setting.');
}

export const meshyToolReasons = Object.freeze({
  key: 'Meshy tools run on Meshy’s own API, and this site has no Meshy API key yet.',
  none: 'Connect a 3D model.',
  many: 'Connect one 3D model to a Meshy tools node.',
  editText: 'Write the change to make.',
  editTextured: 'Edit needs an untextured model. Generate it with Texture: None.',
  editFormat: 'Edit needs a GLB model.',
  editImages: 'Edit takes at most 5 reference images.',
  retextureInput: 'Write the new texture or connect an image.',
  retextureImages: 'Retexture takes at most 4 images.',
  retextureText: 'Meshy N1 textures from images only. Connect an image.',
  rigFormat: 'Rig needs a GLB model or one Meshy made.',
  animateRig: 'Animate needs a model Meshy rigged in the last 3 days. Rig it first.',
  animateMoves: 'Choose a move.',
  animateText: 'Describe the motion.',
  animateBiped: 'Motion from text plays on biped rigs only.',
  long: 'The text is too long for this Meshy operation.',
  uvFormat: 'UV Unwrap needs a GLB model or one Meshy made.',
  splitTask: 'Auto Split needs a model Meshy 6 or 7 made in the last 3 days.',
  splitParts: 'Name the parts to split into.',
  reliefImage: 'Relief turns one connected image into a model. Connect one image and no model.',
  images: 'Meshy takes PNG, JPEG or WebP images.',
});

// The Meshy type of a card's task, also for cards saved before the type was stored.
export function meshyTaskKind(model) {
  if (model?.meshyTask?.kind) return model.meshyTask.kind;
  if (!model?.meshyTask) return undefined;
  if (model.retopoSettings) return 'remesh';
  const mesh = model.meshSettings;
  return mesh?.prompt ? 'text-to-3d' : mesh?.views ? 'multi-image-to-3d' : 'image-to-3d';
}
// Tasks whose model the post-processing operations take by ID (each page's input_task_id; Rigging also needs a preview).
const modelTasks = new Set(['text-to-3d', 'image-to-3d', 'multi-image-to-3d', 'remesh', 'retexture', 'model-edit', 'uv-unwrap', 'print-repair']);
const textured = model => model?.meshSettings ? model.meshSettings.texture !== undefined && model.meshSettings.texture !== 'none' : model?.toolSettings?.op === 'retexture';
// Model Edit takes only untextured Image/Multi-Image to 3D tasks from meshy-6 or 7.x below 4K, its own and repaired ones.
function editableTask(model) {
  const kind = meshyTaskKind(model), mesh = model.meshSettings || {};
  if (['model-edit', 'print-repair'].includes(kind)) return true;
  return ['image-to-3d', 'multi-image-to-3d'].includes(kind) && mesh.texture === 'none' && ['v7.1', 'v6'].includes(mesh.version) && mesh.detail !== '4k';
}
// The rig a card can be animated with: its own Rigging task, or the one an animated card came from.
export const meshyRigOf = model => meshyTaskKind(model) === 'rig' ? model.meshyTask : model?.meshyRig;

// `models` are connected model cards ({ nodeId, asset, label, meshyTask, meshyRig, meshSettings, … }; graph.mjs
// modelSource); `images` the connected image cards. `meshyApi`: whether the site has a Meshy key.
export function resolveMeshyTool(node, models = [], images = [], { meshyApi = false, now = Date.now() } = {}) {
  const op = meshyOpOf(node), data = node.data, text = typeof data.text === 'string' ? data.text.trim() : '', model = models[0];
  const requested = { ...meshyToolDefaults, ...Object.fromEntries(meshyToolKeys.filter(key => data[key] !== undefined).map(key => [key, data[key]])) };
  const applied = {}, issues = [], issue = (reason, list = []) => issues.push({ reason, nodeIds: list.map(item => item.nodeId) });
  let input = {}, credits = 0, kind = meshyToolKinds[op];
  const taskUsable = model?.meshyTask && meshyTaskUsable(model.meshyTask, now) && modelTasks.has(meshyTaskKind(model));
  if (!meshyApi) issue(meshyToolReasons.key);
  if (op === 'relief') { if (models.length || images.length !== 1) issue(meshyToolReasons.reliefImage, [...models, ...images]); }
  else if (!models.length) issue(meshyToolReasons.none);
  if (models.length > 1 && op !== 'relief') issue(meshyToolReasons.many, models);
  const pictures = images.filter(image => /\.(png|jpg|webp)$/.test(image.asset || ''));
  if (pictures.length < images.length) issue(meshyToolReasons.images, images.filter(image => !pictures.includes(image)));
  if (op === 'edit') {
    credits = 20;
    if (!text) issue(meshyToolReasons.editText);
    if (images.length > maxMeshyEditImages) issue(meshyToolReasons.editImages, images);
    if (model && textured(model)) issue(meshyToolReasons.editTextured, [model]);
    const byTask = model && taskUsable && editableTask(model);
    if (model && !byTask && !/\.glb$/.test(model.asset || '')) issue(meshyToolReasons.editFormat, [model]);
    input = { byTask: !!byTask, images: images.length };
  } else if (op === 'retexture') {
    applied.toolTextureModel = requested.toolTextureModel;
    const n1 = applied.toolTextureModel === 'meshy-n1', lite = applied.toolTextureModel === 'meshy-6-lite';
    applied.toolTextureResolution = n1 || lite ? '2k' : requested.toolTextureResolution;
    if (!n1) applied.toolPbr = requested.toolPbr;
    applied.toolUv = requested.toolUv;
    credits = applied.toolTextureResolution === '8k' ? 15 : 10;
    if (images.length > maxMeshyTextureImages) issue(meshyToolReasons.retextureImages, images);
    else if (!images.length && !text) issue(n1 ? meshyToolReasons.retextureText : meshyToolReasons.retextureInput);
    else if (!images.length && n1) issue(meshyToolReasons.retextureText);
    // Images win over text: Meshy takes one of the two. 6 Lite takes one image, not several views.
    input = { byTask: !!taskUsable, source: images.length ? lite || images.length === 1 ? 'image' : 'views' : 'text', images: lite ? Math.min(1, images.length) : images.length };
  } else if (op === 'rig') {
    applied.toolBody = requested.toolBody;
    if (applied.toolBody === 'biped') { applied.toolSkeleton = requested.toolSkeleton; applied.toolFingers = requested.toolFingers; }
    if (requested.toolHeight !== undefined) applied.toolHeight = requested.toolHeight;
    credits = 5 + (taskUsable ? 1 : 0);
    if (model && !taskUsable && !/\.glb$/.test(model.asset || '')) issue(meshyToolReasons.rigFormat, [model]);
    input = { byTask: !!taskUsable, check: !!taskUsable };
  } else if (op === 'uv') {
    credits = 5;
    if (model && !taskUsable && !/\.glb$/.test(model.asset || '')) issue(meshyToolReasons.uvFormat, [model]);
    input = { byTask: !!taskUsable };
  } else if (op === 'split') {
    applied.toolSplitMode = requested.toolSplitMode; applied.toolKeepTexture = requested.toolKeepTexture; applied.toolLayout = requested.toolLayout; applied.toolConnectors = requested.toolConnectors;
    credits = 10;
    const kind = meshyTaskKind(model), version = model?.meshSettings?.version;
    if (model && !(taskUsable && ['text-to-3d', 'image-to-3d', 'multi-image-to-3d', 'remesh', 'retexture'].includes(kind) && !['t2.5', 't2'].includes(version))) issue(meshyToolReasons.splitTask, [model]);
    if (applied.toolSplitMode === 'by_parts' && !text) issue(meshyToolReasons.splitParts);
    input = { byTask: true };
  } else if (op === 'repair' || op === 'analyze') {
    applied.toolPrinter = requested.toolPrinter;
    if (requested.toolPrintHeight !== undefined) applied.toolPrintHeight = requested.toolPrintHeight;
    credits = op === 'repair' ? 10 : 0;
    input = { byTask: !!taskUsable };
  } else if (op === 'relief') {
    applied.toolRelief = requested.toolRelief; applied.toolReliefSize = requested.toolReliefSize; applied.toolCarving = requested.toolCarving; applied.toolBend = requested.toolBend; applied.toolColor = requested.toolColor;
    credits = 20;
    input = {};
  } else {
    applied.toolMotion = requested.toolMotion;
    const rig = model && meshyRigOf(model);
    if (model && !(rig && meshyTaskUsable(rig, now))) issue(meshyToolReasons.animateRig, [model]);
    if (applied.toolMotion === 'text') {
      applied.toolDuration = requested.toolDuration; applied.toolMotionMode = requested.toolMotionMode;
      credits = (applied.toolMotionMode === 'prime' ? 10 : 3) + 3;
      if (!text) issue(meshyToolReasons.animateText);
      if (model?.toolSettings?.body === 'quadruped') issue(meshyToolReasons.animateBiped, [model]);
    } else {
      applied.toolActions = requested.toolActions || [];
      if (requested.toolFps !== undefined) applied.toolFps = requested.toolFps;
      credits = 3 * Math.max(1, applied.toolActions.length);
      if (!applied.toolActions.length) issue(meshyToolReasons.animateMoves);
    }
    input = { rig: rig?.id };
  }
  if (meshyToolTakesText(op, applied) && text.length > limits[op]) issue(meshyToolReasons.long);
  const unsupported = {};
  for (const key of meshyToolKeys) if (data[key] !== undefined) {
    if (applied[key] === undefined) unsupported[key] = 'unsupported';
    else if (JSON.stringify(applied[key]) !== JSON.stringify(requested[key])) unsupported[key] = 'clamped';
  }
  const calls = op === 'relief' ? pictures.length ? [[pictures[0]]] : [] : model ? [[model]] : [], callUsd = Math.round(credits * meshyCreditUsd * 10000) / 10000;
  return { op, kind, provider: 'meshy', endpoint: meshyToolEndpoints[op], text, requested, applied, unsupported, input, model, images: pictures, inputs: models, calls, credits,
    outputs: meshyToolOutputs(op), issues, blocked: !!issues.length, callUsd, usd: Math.round(calls.length * callUsd * 10000) / 10000 };
}

// Meshy's request body. `source` is { taskId } or { url } for the model, `images` signed links of the connected images.
export function meshyToolInput(resolved, { taskId, url, images = [], motionTaskId } = {}) {
  if (resolved.blocked) throw new Error(resolved.issues[0].reason);
  const { op, applied: a, text } = resolved, model = taskId ? { input_task_id: taskId } : { model_url: url };
  if (op === 'edit') return { ...model, prompt: text, ...(images.length ? { reference_image_urls: images.slice(0, maxMeshyEditImages) } : {}) };
  if (op === 'retexture') {
    const source = resolved.input.source, texture = source === 'text' ? { texture_prompt: text } : source === 'image' ? { texture_image_url: images[0] } : { multiview_image_urls: images.slice(0, maxMeshyTextureImages) };
    return { ...model, ...texture, texture_model: a.toolTextureModel, ...(a.toolPbr !== undefined ? { enable_pbr: a.toolPbr } : {}), texture_resolution: a.toolTextureResolution, uv_mode: a.toolUv, target_formats: ['glb'] };
  }
  if (op === 'rig') return { ...model, animation_type: a.toolBody, ...(a.toolSkeleton ? { skeleton_template: a.toolSkeleton } : {}), ...(a.toolHeight !== undefined ? { height_meters: a.toolHeight } : {}),
    ...(a.toolFingers ? { include_fingers: true } : {}) };
  if (op === 'uv') return model;
  if (op === 'split') return { input_task_id: taskId, mode: a.toolSplitMode, ...(a.toolSplitMode === 'by_parts' ? { prompt: text } : {}), keep_texture: a.toolKeepTexture, layout: a.toolLayout,
    ...(a.toolConnectors ? { connectors: true } : {}), target_formats: ['glb'] };
  if (op === 'repair' || op === 'analyze') return { ...model, printer_type: a.toolPrinter, ...(a.toolPrintHeight !== undefined ? { intended_print_height_mm: a.toolPrintHeight } : {}) };
  if (op === 'relief') return { image_url: images[0], variant: a.toolRelief, size_mm: a.toolReliefSize, carving_mode: a.toolCarving, bend_mode: a.toolBend, ...(a.toolColor ? { color_mapping: true } : {}), target_formats: ['glb'] };
  if (a.toolMotion === 'text') return { rig_task_id: resolved.input.rig, motion_task_id: motionTaskId };
  return { rig_task_id: resolved.input.rig, ...(a.toolActions.length === 1 ? { action_id: a.toolActions[0] } : { action_ids: a.toolActions }),
    ...(a.toolFps ? { post_process: { operation_type: 'change_fps', fps: a.toolFps } } : {}) };
}
export const meshyMotionInput = resolved => ({ prompt: resolved.text, duration: resolved.applied.toolDuration, mode: resolved.applied.toolMotionMode });

// What an output card keeps for its Info panel and for the next operation.
export function meshyToolOutputSettings(resolved) {
  const { op, applied: a } = resolved;
  const takesText = ['edit', 'retexture'].includes(op) || (op === 'animate' && a.toolMotion === 'text') || (op === 'split' && a.toolSplitMode === 'by_parts');
  return Object.fromEntries(Object.entries({ op, prompt: takesText && resolved.text || undefined, textureModel: a.toolTextureModel,
    textureResolution: a.toolTextureResolution, pbr: a.toolPbr, uv: a.toolUv, body: a.toolBody, skeleton: a.toolSkeleton, height: a.toolHeight, fingers: a.toolFingers,
    actions: a.toolMotion === 'library' ? a.toolActions : undefined, fps: a.toolFps, duration: a.toolMotion === 'text' ? a.toolDuration : undefined, mode: a.toolMotion === 'text' ? a.toolMotionMode : undefined,
    printer: a.toolPrinter, printHeight: a.toolPrintHeight, relief: a.toolRelief, reliefSize: a.toolReliefSize })
    .filter(([, value]) => value !== undefined));
}
const outputChecks = {
  op: value => meshyOps.includes(value), prompt: value => typeof value === 'string' && !!value.trim() && value.length <= maxMeshyPrompt, textureModel: checks.toolTextureModel,
  textureResolution: checks.toolTextureResolution, pbr: checks.toolPbr, uv: checks.toolUv, body: checks.toolBody, skeleton: checks.toolSkeleton, height: checks.toolHeight,
  fingers: checks.toolFingers, actions: checks.toolActions, fps: checks.toolFps, duration: checks.toolDuration, mode: checks.toolMotionMode,
  printer: checks.toolPrinter, printHeight: checks.toolPrintHeight, relief: checks.toolRelief, reliefSize: checks.toolReliefSize,
  report: value => typeof value === 'string' && !!value.trim() && value.length <= 200, part: value => Number.isSafeInteger(value) && value >= 1 && value <= 50,
};
export function validateMeshyToolSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings) || !Object.hasOwn(settings, 'op')
    || Object.entries(settings).some(([key, value]) => !Object.hasOwn(outputChecks, key) || !outputChecks[key](value))) throw new Error('Invalid Meshy tool output settings.');
}
