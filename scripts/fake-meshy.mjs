// Local stand-in for Meshy's API v2 (https://docs.meshy.ai/en/api/v2, read 2026-12-04): Image to 3D, Multi-Image to 3D,
// Text to 3D, Remesh, Model Edit, Retexture, Rigging (and its check), Animation with its library, Text to Motion and
// the task routes, checked as strictly as the real API so a wrong body fails here first.
// node scripts/fake-meshy.mjs (PORT changes the port, FAKE_DELAY_MS how long a task runs, FAKE_MESHY_CREDITS the balance),
// then set MESHY_API_KEY to anything and MESHY_ENDPOINT=http://127.0.0.1:8791.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { cubeGlb, editCubeGlb } from '../tests/fixtures/cube-glb.mjs';
import { picture } from './fake-image.mjs';
import { meshyCredits, meshyVersions } from '../src/model3d-generation.mjs';

const aiModels = { latest: 'v7.1', 'meshy-standard-latest': 'v7.1', 'meshy-smart-topology-latest': 't2.5',
  ...Object.fromEntries(Object.entries(meshyVersions).map(([version, spec]) => [spec.meshyModel, version])) };
const smart = version => ['t2.5', 't2'].includes(version);
const formats = ['glb', 'obj', 'fbx', 'stl', 'usdz', '3mf'], remeshFormats = [...formats, 'blend'];
const imageFields = ['image_url', 'input_task_id', 'ai_model', 'geometry_resolution', 'should_texture', 'texture_model', 'enable_pbr', 'texture_resolution', 'texture_prompt', 'texture_image_url',
  'target_formats', 'should_remesh', 'topology', 'decimation_mode', 'save_pre_remeshed_model', 'target_polycount', 'auto_polycount', 'pose_mode', 'image_enhancement', 'remove_lighting', 'moderation',
  'auto_size', 'origin_at', 'multi_view_thumbnails', 'thumbnail_resolution'];
const multiFields = [...imageFields.filter(key => !['image_url', 'input_task_id', 'auto_polycount'].includes(key)), 'image_urls'];
const remeshFields = ['input_task_id', 'model_url', 'topology', 'target_polycount', 'decimation_mode', 'target_formats', 'thumbnail_resolution'];
const textFields = ['prompt', 'ai_model', 'geometry_resolution', 'should_texture', 'texture_model', 'texture_prompt', 'texture_image_url', 'enable_pbr', 'texture_resolution', 'remove_lighting',
  'target_formats', 'should_remesh', 'topology', 'decimation_mode', 'target_polycount', 'pose_mode', 'alpha_thumbnail', 'thumbnail_resolution', 'moderation', 'auto_size', 'origin_at'];

// Meshy tools (src/meshy-tools.mjs): fields each route takes, its task type and its credits.
const toolRoutes = {
  'model-edit': { type: 'model-edit', fields: ['input_task_id', 'model_url', 'prompt', 'selection_face_indices', 'reference_image_urls'] },
  retexture: { type: 'retexture', fields: ['input_task_id', 'model_url', 'texture_prompt', 'texture_image_url', 'multiview_image_urls', 'texture_model', 'uv_mode', 'enable_pbr', 'texture_resolution', 'remove_lighting', 'target_formats', 'thumbnail_resolution'] },
  rigging: { type: 'rig', fields: ['input_task_id', 'model_url', 'animation_type', 'height_meters', 'skeleton_template', 'include_fingers'] },
  'rigging/check': { type: 'rig-check', fields: ['input_task_id'] },
  animations: { type: 'animate', fields: ['rig_task_id', 'action_id', 'action_ids', 'motion_task_id', 'post_process'] },
  'text-to-motion': { type: 'text-to-motion', fields: ['prompt', 'duration', 'mode'] },
  'uv-unwrap': { type: 'uv-unwrap', fields: ['input_task_id', 'model_url'] },
  'print/split': { type: 'print-split', fields: ['input_task_id', 'mode', 'prompt', 'target_formats', 'layout', 'keep_texture', 'connectors', 'connector_type', 'connector_size', 'connector_height'] },
  'print/repair': { type: 'print-repair', fields: ['input_task_id', 'model_url', 'printer_type', 'intended_print_height_mm', 'intended_print_longest_side_mm', 'thumbnail_resolution'] },
  'print/analyze': { type: 'print-analyze', fields: ['input_task_id', 'model_url', 'printer_type', 'intended_print_height_mm', 'intended_print_longest_side_mm'] },
  relief: { type: 'relief', fields: ['image_url', 'variant', 'should_generate_model', 'size_mm', 'carving_mode', 'carving_depth_mm', 'remove_base', 'removal_threshold', 'base_thickness_mm', 'bend_mode', 'bend_axis', 'bend_angle', 'mesh_resolution', 'target_formats', 'color_mapping'] },
  convert: { type: 'convert', fields: ['input_task_id', 'model_url', 'target_formats'] },
};
// Auto Split's answer: one GLB with two parts, as two named root nodes.
// A cube turning about its vertical axis once a second: an animated GLB like Meshy's walking and running clips.
export const spinGlb = () => editCubeGlb((document, geometry) => {
  const times = new Float32Array([0, .5, 1]), turns = new Float32Array([0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, -1]);
  const offset = geometry.length;
  document.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: times.byteLength }, { buffer: 0, byteOffset: offset + times.byteLength, byteLength: turns.byteLength });
  document.accessors.push({ bufferView: 2, componentType: 5126, count: 3, type: 'SCALAR', min: [0], max: [1] }, { bufferView: 3, componentType: 5126, count: 3, type: 'VEC4' });
  document.animations = [{ name: 'Spin', samplers: [{ input: 2, output: 3, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }] }];
  return Buffer.concat([Buffer.from(times.buffer), Buffer.from(turns.buffer)]);
});
export const partsGlb = () => editCubeGlb(document => { document.nodes = [{ mesh: 0, name: 'Body' }, { mesh: 0, name: 'Arm', translation: [3, 0, 0] }]; document.scenes = [{ nodes: [0, 1] }]; });
const skeletons = ['meshyrig', 'mixamo', 'ue5_mannequin', 'max_biped', 'unity_humanoid', 'maya_human_ik', 'blender_rigify_basic_human', 'cc5_hd_neutral_base', 'daz_genesis9'];
// A few library moves, in Meshy's shape (https://docs.meshy.ai/api/v2/animation#list-animations).
export const fakeLibrary = Object.freeze([
  { action_id: 0, name: 'Idle', key: 'Idle', category: 'DailyActions', sub_category: 'Idle', rig_type: 'biped' },
  { action_id: 1, name: 'Walking', key: 'Walking', category: 'WalkAndRun', sub_category: 'Walking', rig_type: 'biped' },
  { action_id: 28, name: 'Big Wave Hello', key: 'Big_Wave_Hello', category: 'DailyActions', sub_category: 'Interacting', rig_type: 'biped' },
  { action_id: 92, name: 'Hip Hop Dance', key: 'Hip_Hop_Dance', category: 'Dancing', sub_category: 'Dancing', rig_type: 'biped' },
  { action_id: 300, name: 'Dog Trot', key: 'Dog_Trot', category: 'dog', sub_category: 'Walking', rig_type: 'quadruped' },
].map(move => ({ ...move, preview_url: `https://assets.meshy.ai/animations/${move.key}.gif` })));
const withPreview = new Set(['text-to-3d', 'image-to-3d', 'multi-image-to-3d', 'remesh', 'retexture', 'model-edit', 'uv-unwrap', 'print-repair']);
const succeeded = (tasks, id, types) => { const task = tasks.get(id); return !task ? 'input_task_not_found' : task.status !== 'SUCCEEDED' ? 'input_task_not_ready' : types && !types(task) ? 'input_task_unsupported' : null; };
// What a Meshy tools body breaks, as [code, message], or null; and its credits.
function toolProblem(route, input, tasks) {
  const spec = toolRoutes[route], unknown = Object.keys(input).find(key => !spec.fields.includes(key));
  if (unknown) return ['parameter_unknown', `Unknown parameter ${unknown}.`];
  const oneModel = () => (input.input_task_id === undefined) === (input.model_url === undefined) ? ['parameter_missing', 'Send input_task_id or model_url, not both.'] : null;
  const byTask = types => input.input_task_id !== undefined && succeeded(tasks, input.input_task_id, types);
  const image = value => typeof value === 'string' && /^(data:image\/(png|jpeg|webp);base64,|https?:\/\/)/.test(value);
  if (route === 'model-edit') {
    const editable = task => ['model-edit', 'print-repair'].includes(task.type) || (['image-to-3d', 'multi-image-to-3d'].includes(task.type) && task.input.should_texture === false
      && ['latest', 'meshy-7.1', 'meshy-6', undefined].includes(task.input.ai_model) && task.input.geometry_resolution !== '4k');
    const code = oneModel()?.[0] || byTask(editable);
    if (code) return [code, 'The model can’t be edited.'];
    if (input.model_url !== undefined && !/^https?:\/\/[^?#]+\.glb(\?|$)/.test(input.model_url)) return ['input_download_failed', 'model_url must be a GLB.'];
    if (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 600) return ['request_invalid', 'prompt must be 1–600 characters.'];
    if (input.reference_image_urls !== undefined && (!Array.isArray(input.reference_image_urls) || input.reference_image_urls.length > 5 || !input.reference_image_urls.every(image))) return ['request_invalid', 'Up to 5 reference images.'];
    return [null, 20];
  }
  if (route === 'retexture') {
    const code = oneModel()?.[0] || byTask(task => withPreview.has(task.type));
    if (code) return [code, 'The model can’t be retextured.'];
    if (input.model_url !== undefined && !/^https?:\/\/[^?#]+\.(glb|gltf|obj|fbx|stl)(\?|$)/.test(input.model_url)) return ['input_download_failed', 'Unsupported model_url.'];
    const sources = ['texture_prompt', 'texture_image_url', 'multiview_image_urls'].filter(key => input[key] !== undefined);
    if (sources.length !== 1) return ['parameters_conflict', 'Send one of texture_prompt, texture_image_url and multiview_image_urls.'];
    if (!['meshy-7', 'meshy-n1', 'meshy-6-lite'].includes(input.texture_model)) return ['parameter_missing', 'texture_model is required.'];
    const n1 = input.texture_model === 'meshy-n1';
    if (input.texture_prompt !== undefined && (typeof input.texture_prompt !== 'string' || !input.texture_prompt.trim() || input.texture_prompt.length > 800 || n1)) return ['parameter_invalid_value', 'texture_prompt is 1–800 characters, not with meshy-n1.'];
    if (input.texture_image_url !== undefined && !image(input.texture_image_url)) return ['parameter_invalid_value', 'texture_image_url is invalid.'];
    if (input.multiview_image_urls !== undefined && (!Array.isArray(input.multiview_image_urls) || !input.multiview_image_urls.length || input.multiview_image_urls.length > 4 || !input.multiview_image_urls.every(image) || input.texture_model === 'meshy-6-lite')) return ['parameter_invalid_value', 'multiview_image_urls is 1–4 images, not with meshy-6-lite.'];
    if (input.enable_pbr === true && n1) return ['parameters_conflict', 'meshy-n1 has no PBR maps.'];
    if (input.texture_resolution !== undefined && (!['2k', '4k', '8k'].includes(input.texture_resolution) || (input.texture_resolution !== '2k' && input.texture_model !== 'meshy-7'))) return ['parameter_invalid_value', 'texture_resolution is 2k, or 4k/8k with meshy-7.'];
    if (input.uv_mode !== undefined && !['auto', 'preserve', 'regenerate'].includes(input.uv_mode)) return ['parameter_invalid_value', 'uv_mode is auto, preserve or regenerate.'];
    return [null, input.texture_resolution === '8k' ? 15 : 10];
  }
  if (route === 'rigging') {
    const code = oneModel()?.[0] || byTask(task => withPreview.has(task.type));
    if (code) return [code, 'The model can’t be rigged.'];
    if (input.model_url !== undefined && !/^https?:\/\/[^?#]+\.glb(\?|$)/.test(input.model_url)) return ['input_download_failed', 'model_url must be a GLB.'];
    const body = input.animation_type ?? 'biped';
    if (!['biped', 'quadruped'].includes(body)) return ['parameter_invalid_value', 'animation_type is biped or quadruped.'];
    if (input.skeleton_template !== undefined && (!skeletons.includes(input.skeleton_template) || body !== 'biped')) return ['parameter_invalid_value', 'skeleton_template is a biped template.'];
    if (input.include_fingers === true && body !== 'biped') return ['parameters_conflict', 'Fingers need a biped rig.'];
    if (input.height_meters !== undefined && !(typeof input.height_meters === 'number' && input.height_meters >= 0)) return ['parameter_invalid_value', 'height_meters must be 0 or more.'];
    return [null, 5];
  }
  if (route === 'rigging/check') {
    const code = typeof input.input_task_id !== 'string' ? 'parameter_missing' : succeeded(tasks, input.input_task_id, task => withPreview.has(task.type));
    return code ? [code, 'The check needs a finished model task.'] : [null, 1];
  }
  if (route === 'animations') {
    const rig = succeeded(tasks, input.rig_task_id, task => task.type === 'rig');
    if (typeof input.rig_task_id !== 'string' || rig) return [rig || 'parameter_missing', 'rig_task_id must be a finished Rigging task.'];
    const sources = ['action_id', 'action_ids', 'motion_task_id'].filter(key => input[key] !== undefined);
    if (sources.length !== 1) return ['parameters_conflict', sources.length ? 'Send one of action_id, action_ids and motion_task_id.' : 'action_id is required'];
    const ids = input.action_ids ?? (input.action_id !== undefined ? [input.action_id] : []), rigType = tasks.get(input.rig_task_id).input.animation_type ?? 'biped';
    if (ids.length > 10 || new Set(ids).size !== ids.length || ids.some(id => !fakeLibrary.some(move => move.action_id === id && move.rig_type === rigType))) return ['parameter_invalid_value', 'Up to 10 distinct library moves of the rig’s type.'];
    if (input.motion_task_id !== undefined) {
      const motion = succeeded(tasks, input.motion_task_id, task => task.type === 'text-to-motion');
      if (motion) return [motion, 'motion_task_id must be a finished Text to Motion task.'];
      if (rigType !== 'biped' || input.post_process !== undefined) return ['parameters_conflict', 'A motion clip plays on a biped rig, without post_process.'];
    }
    const post = input.post_process;
    if (post !== undefined && (!['change_fps', 'fbx2usdz', 'extract_armature'].includes(post?.operation_type) || (post.fps !== undefined && ![24, 25, 30, 60].includes(post.fps)))) return ['parameter_invalid_value', 'Invalid post_process.'];
    return [null, 3 * Math.max(1, ids.length)];
  }
  if (route === 'uv-unwrap') {
    const code = oneModel()?.[0] || byTask(task => withPreview.has(task.type));
    if (code) return [code, 'The model can’t be unwrapped.'];
    if (input.model_url !== undefined && !/^https?:\/\/[^?#]+\.glb(\?|$)/.test(input.model_url)) return ['input_file_invalid', 'UV Unwrap takes a GLB.'];
    return [null, 5];
  }
  if (route === 'print/split') {
    const meshy67 = task => ['image-to-3d', 'multi-image-to-3d', 'text-to-3d'].includes(task.type) ? !['meshy-t2', 'meshy-t2.5', 'meshy-smart-topology-latest'].includes(task.input.ai_model)
      : ['retexture', 'remesh'].includes(task.type) && task.input.input_task_id !== undefined && meshy67(tasks.get(task.input.input_task_id) || { type: '' });
    const code = typeof input.input_task_id !== 'string' ? 'parameter_missing' : succeeded(tasks, input.input_task_id, meshy67);
    if (code) return [code, 'Auto Split takes a Meshy 6 or 7 model task.'];
    if (input.mode !== undefined && !['auto', 'by_parts', 'by_color'].includes(input.mode)) return ['parameter_invalid_value', 'mode is auto, by_parts or by_color.'];
    if (['by_parts', 'by_color'].includes(input.mode) && (typeof input.prompt !== 'string' || !input.prompt.trim())) return ['parameter_missing', 'by_parts needs a prompt.'];
    if (input.prompt !== undefined && (typeof input.prompt !== 'string' || input.prompt.length > 600)) return ['parameter_out_of_range', 'prompt is at most 600 characters.'];
    if (input.layout !== undefined && !['assembled', 'on_plate'].includes(input.layout)) return ['parameter_invalid_value', 'layout is assembled or on_plate.'];
    return [null, 10];
  }
  if (route === 'print/repair' || route === 'print/analyze') {
    const code = oneModel()?.[0] || byTask(task => withPreview.has(task.type) || task.type === 'print-analyze');
    if (code) return [code, 'The model can’t be checked.'];
    if (input.model_url !== undefined && !/^https?:\/\/[^?#]+\.(glb|gltf|obj|fbx|stl)(\?|$)/.test(input.model_url)) return ['input_file_invalid', 'Unsupported model_url.'];
    if (input.printer_type !== undefined && !['fdm', 'sla', 'full_color'].includes(input.printer_type)) return ['parameter_invalid_value', 'printer_type is fdm, sla or full_color.'];
    if (input.intended_print_height_mm !== undefined && input.intended_print_longest_side_mm !== undefined) return ['parameters_conflict', 'Send a height or a longest side, not both.'];
    for (const key of ['intended_print_height_mm', 'intended_print_longest_side_mm']) if (input[key] !== undefined && !(typeof input[key] === 'number' && input[key] >= 1 && input[key] <= 1000)) return ['parameter_out_of_range', `${key} is 1–1000.`];
    return [null, route === 'print/repair' ? 10 : 0];
  }
  if (route === 'relief') {
    if (!image(input.image_url)) return ['parameter_missing', 'Relief needs an image_url.'];
    if (input.variant !== undefined && !['low', 'high'].includes(input.variant)) return ['parameter_invalid_value', 'variant is low or high.'];
    if (input.size_mm !== undefined && !(typeof input.size_mm === 'number' && input.size_mm >= 20 && input.size_mm <= 250)) return ['parameter_out_of_range', 'size_mm is 20–250.'];
    if (input.carving_mode !== undefined && !['emboss', 'engrave'].includes(input.carving_mode)) return ['parameter_invalid_value', 'carving_mode is emboss or engrave.'];
    if (input.bend_mode !== undefined && !['off', 'convex', 'concave'].includes(input.bend_mode)) return ['parameter_invalid_value', 'bend_mode is off, convex or concave.'];
    return [null, 20];
  }
  if (route === 'convert') {
    const code = oneModel()?.[0] || byTask(task => withPreview.has(task.type) || ['rig', 'animate'].includes(task.type));
    if (code) return [code, 'The model can’t be converted.'];
    if (!Array.isArray(input.target_formats) || !input.target_formats.length || input.target_formats.some(format => !['glb', 'obj', 'fbx', 'stl', 'usdz', 'blend', '3mf'].includes(format))) return ['parameter_invalid_value', 'target_formats is required.'];
    return [null, 1];
  }
  if (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 400) return ['parameter_out_of_range', 'prompt is 1–400 characters.'];
  if (typeof input.duration !== 'number' || input.duration < 2 || input.duration > 10 || !Number.isInteger(input.duration * 2)) return ['parameter_out_of_range', 'duration is 2–10 in 0.5 steps.'];
  if (input.mode !== undefined && !['prime', 'swift'].includes(input.mode)) return ['parameter_invalid_value', 'mode is prime or swift.'];
  return [null, input.mode === 'swift' ? 3 : 10];
}

async function readJson(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) { size += part.length; if (size > 120 * 1024 * 1024) return undefined; parts.push(part); }
  try { const value = JSON.parse(Buffer.concat(parts)); return value && typeof value === 'object' && !Array.isArray(value) ? value : null; } catch { return null; }
}
const logged = input => JSON.stringify(input, (key, value) => typeof value === 'string' && value.startsWith('data:') ? value.slice(0, 30) + '…'
  : key === 'model_url' ? value.replace(/([?&]token=)[^&]+/, '$1redacted') : value);

// What a create body breaks, as Meshy's { code, message }, or null.
function problem(kind, input, tasks) {
  const allowed = kind === 'remesh' ? remeshFields : kind === 'text-to-3d' ? textFields : kind === 'multi-image-to-3d' ? multiFields : imageFields;
  const unknown = Object.keys(input).find(key => !allowed.includes(key));
  if (unknown) return ['parameter_unknown', `Unknown parameter ${unknown}.`];
  const range = (key, low, high) => input[key] !== undefined && (!Number.isInteger(input[key]) || input[key] < low || input[key] > high) && ['parameter_out_of_range', `${key} must be ${low}–${high}.`];
  if (input.target_formats !== undefined && (!Array.isArray(input.target_formats) || input.target_formats.some(format => !(kind === 'remesh' ? remeshFormats : formats).includes(format)))) return ['parameter_invalid_value', 'Unsupported target_formats.'];
  if (input.topology !== undefined && !['triangle', 'quad'].includes(input.topology)) return ['parameter_invalid_value', 'topology must be triangle or quad.'];
  if (input.decimation_mode !== undefined && ![1, 2, 3, 4].includes(input.decimation_mode)) return ['parameter_invalid_value', 'decimation_mode must be 1–4.'];
  if (kind === 'remesh') {
    if ((input.input_task_id === undefined) === (input.model_url === undefined)) return ['parameter_missing', 'Send input_task_id or model_url, not both.'];
    if (input.input_task_id !== undefined && tasks.get(input.input_task_id)?.status !== 'SUCCEEDED') return [tasks.has(input.input_task_id) ? 'input_task_not_ready' : 'input_task_not_found', 'The input task is not a finished task of this account.'];
    if (input.model_url !== undefined && !/^https?:\/\/[^?#]+\.(glb|gltf|obj|fbx|stl)(\?|$)/.test(input.model_url)) return ['input_download_failed', 'Could not download model_url.'];
    return range('target_polycount', 100, 300000) || null;
  }
  const version = aiModels[input.ai_model ?? 'latest'];
  if (!version) return ['parameter_invalid_value', 'Unknown ai_model.'];
  if (input.texture_prompt !== undefined && (typeof input.texture_prompt !== 'string' || input.texture_prompt.length > 800)) return ['parameter_out_of_range', 'texture_prompt is at most 800 characters.'];
  if (input.texture_prompt !== undefined && input.texture_image_url !== undefined) return ['parameters_conflict', 'Send texture_prompt or texture_image_url, not both.'];
  if (input.texture_prompt !== undefined && input.texture_model === 'meshy-n1') return ['parameters_conflict', 'meshy-n1 takes no texture prompt.'];
  if (kind === 'text-to-3d') {
    if (typeof input.prompt !== 'string' || !input.prompt.trim()) return ['parameter_missing', 'Text to 3D needs a prompt.'];
    if (input.prompt.length > 800) return ['parameter_out_of_range', 'prompt is at most 800 characters.'];
    if (input.remove_lighting !== undefined && version === 'v6-lite') return ['parameters_conflict', 'meshy-6-lite takes no remove_lighting.'];
    if (input.should_texture !== false && input.texture_model === 'meshy-n1' && ['v6', 'v6-lite'].includes(version) && input.texture_image_url === undefined) return ['parameter_missing', 'meshy-n1 with Meshy 6 needs texture_image_url.'];
  }
  const images = kind === 'multi-image-to-3d' ? input.image_urls : [input.image_url];
  if (kind !== 'text-to-3d' && (!Array.isArray(images) || !images.length || images.length > 4 || images.some(image => typeof image !== 'string' || !/^(data:image\/(png|jpeg|webp);base64,|https?:\/\/)/.test(image)))) return ['parameter_invalid_value', 'Expected 1–4 image URLs or data URIs.'];
  if (kind === 'multi-image-to-3d' && smart(version)) return ['model_not_available', 'Smart Topology models do not take several images.'];
  if (input.geometry_resolution !== undefined) {
    if (!['standard', '2k', '4k'].includes(input.geometry_resolution) || (kind === 'multi-image-to-3d' && input.geometry_resolution === '4k')) return ['parameter_invalid_value', 'Unsupported geometry_resolution.'];
    if (input.geometry_resolution !== 'standard' && version !== 'v7.1') return ['parameters_conflict', 'Ultra geometry needs meshy-7.1.'];
  }
  if (input.should_texture !== false) {
    if (!['meshy-7', 'meshy-n1', 'meshy-6-lite'].includes(input.texture_model) || (kind === 'multi-image-to-3d' && input.texture_model === 'meshy-6-lite')) return ['parameter_missing', 'A textured model needs texture_model.'];
    if (['4k', '8k'].includes(input.texture_resolution) && input.texture_model !== 'meshy-7') return ['parameters_conflict', '4K and 8K textures need meshy-7.'];
    if (input.enable_pbr === true && input.texture_model === 'meshy-n1') return ['parameters_conflict', 'meshy-n1 has no PBR maps.'];
  }
  if (input.texture_resolution !== undefined && !['2k', '4k', '8k'].includes(input.texture_resolution)) return ['parameter_invalid_value', 'Unsupported texture_resolution.'];
  if (input.topology === 'quad' && smart(version)) return ['parameters_conflict', 'Smart Topology makes triangles only.'];
  if (input.pose_mode !== undefined && !['a-pose', 't-pose'].includes(input.pose_mode)) return ['parameter_invalid_value', 'pose_mode must be a-pose or t-pose.'];
  return range('target_polycount', 100, version === 't2' ? 15000 : version === 't2.5' ? 30000 : 300000) || null;
}

// `rigCheck` may answer the rigging check for a task ({ riggable, animation_type, animatable, reasons }); `rigClips` may
// replace a rig's `basic_animations`, given the file links ({ glb, spin, fbx }).
export function fakeMeshyHandler({ delay = 2000, credits = Infinity, rigCheck, rigClips } = {}) {
  const tasks = new Map();
  let balance = credits;
  return async (request, response) => {
    const origin = `http://${request.headers.host}`, url = new URL(request.url, origin), path = url.pathname;
    const reply = (status, value, headers = {}) => { response.writeHead(status, { 'Content-Type': 'application/json', ...headers }); response.end(value === undefined ? '' : JSON.stringify(value)); };
    const error = (status, type, code, message) => reply(status, { type, code, message, doc_url: null });
    const file = /^\/files\/[\w-]+\/(cube\.glb|spin\.glb|parts\.glb|quad-cube\.fbx|thumbnail\.png|model\.(obj|stl|usdz|blend|3mf))$/.exec(path)?.[1];
    if (request.method === 'GET' && file?.startsWith('model.')) { const bytes = Buffer.from(`fake ${file}`); response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length }); return response.end(bytes); }
    if (request.method === 'GET' && file) {
      const bytes = file === 'cube.glb' ? cubeGlb() : file === 'spin.glb' ? spinGlb() : file === 'parts.glb' ? partsGlb() : file === 'quad-cube.fbx' ? await readFile(new URL('../tests/fixtures/quad-cube.fbx', import.meta.url)) : picture('Concept Graph Meshy fake');
      response.writeHead(200, { 'Content-Type': file.endsWith('.png') ? 'image/png' : file.endsWith('.glb') ? 'model/gltf-binary' : 'application/octet-stream', 'Content-Length': bytes.length });
      return response.end(bytes);
    }
    if (!path.startsWith('/openapi/v2/')) return error(404, 'not_found', 'route_not_found', 'No such route.');
    if (!request.headers.authorization?.startsWith('Bearer ') || request.headers.authorization.length < 8) return error(401, 'authentication_error', 'api_key_invalid', 'Invalid API key.');
    if (request.method === 'GET' && path === '/openapi/v2/animations/library') {
      const words = (url.searchParams.get('search') || '').toLowerCase();
      return reply(200, fakeLibrary.filter(move => !words || `${move.name} ${move.key}`.toLowerCase().includes(words)));
    }
    const route = /^\/openapi\/v2\/(model-edit|retexture|rigging|rigging\/check|animations|text-to-motion|uv-unwrap|print\/split|print\/repair|print\/analyze|relief|convert)$/.exec(path)?.[1];
    if (request.method === 'POST' && route) {
      const input = await readJson(request);
      if (!input) return error(400, 'invalid_input', 'request_body_invalid', 'Send a JSON object.');
      const [code, detail] = toolProblem(route, input, tasks);
      if (code) return error(code === 'input_task_not_found' ? 404 : 400, 'invalid_input', code, detail);
      if (detail > balance) return error(402, 'insufficient_credits', 'insufficient_credits', 'Not enough credits.');
      balance -= detail;
      const id = randomUUID(), task = { id, type: toolRoutes[route].type, status: 'PENDING', progress: 0, created_at: Date.now(), started_at: null, finished_at: null, expires_at: null, preceding_tasks: 1, consumed_credits: detail, task_error: null, input, output: null };
      tasks.set(id, task);
      console.log(`${new Date().toISOString()} queued Meshy ${route} ${id} ${logged(input)}`);
      return reply(202, view(task, origin), { Location: `/openapi/v2/tasks/${id}`, 'Retry-After': '1' });
    }
    const kind = /^\/openapi\/v2\/(image-to-3d|multi-image-to-3d|text-to-3d|remesh)$/.exec(path)?.[1];
    if (request.method === 'POST' && kind) {
      const input = await readJson(request);
      if (!input) return error(400, 'invalid_input', 'request_body_invalid', 'Send a JSON object.');
      const wrong = problem(kind, input, tasks);
      if (wrong) return error(wrong[0].startsWith('input_task_not_found') ? 404 : 400, 'invalid_input', ...wrong);
      const version = aiModels[input.ai_model ?? 'latest'], textured = input.should_texture !== false;
      const cost = kind === 'remesh' ? 5 : meshyCredits({ meshVersion: version, meshTexture: textured ? 'standard' : 'none', meshTextureResolution: input.texture_resolution || '2k', meshDetail: input.geometry_resolution || 'standard' });
      if (cost > balance) return error(402, 'insufficient_credits', 'insufficient_credits', 'Not enough credits.');
      balance -= cost;
      const id = randomUUID(), created = Date.now();
      const task = { id, type: kind, status: 'PENDING', progress: 0, created_at: created, started_at: null, finished_at: null, expires_at: null, preceding_tasks: 1, consumed_credits: cost, task_error: null, input, output: null };
      tasks.set(id, task);
      console.log(`${new Date().toISOString()} queued Meshy ${kind} ${id} ${logged(input)}`);
      return reply(202, view(task, origin), { Location: `/openapi/v2/tasks/${id}`, 'Retry-After': '1' });
    }
    const id = /^\/openapi\/v2\/tasks\/([\w-]+)$/.exec(path)?.[1], task = id && tasks.get(id);
    if (!task) return error(404, 'not_found', 'task_not_found', 'Task not found.');
    if (request.method === 'DELETE') {
      if (advance(task).status === 'IN_PROGRESS') return error(409, 'conflict', 'task_in_progress', 'The task is running.');
      if (task.status === 'PENDING') balance += task.consumed_credits;
      tasks.delete(id);
      return reply(200);
    }
    if (request.method !== 'GET') return error(404, 'not_found', 'route_not_found', 'Use GET or DELETE.');
    const shown = view(advance(task), origin);
    return reply(200, shown, ['PENDING', 'IN_PROGRESS'].includes(shown.status) ? { 'Retry-After': '1' } : {});
  };

  // A task is queued for a third of the delay, then runs until the delay has passed.
  function advance(task) {
    const elapsed = Date.now() - task.created_at;
    if (task.status !== 'SUCCEEDED' && elapsed >= delay) Object.assign(task, { status: 'SUCCEEDED', progress: 100, started_at: task.started_at ?? task.created_at, finished_at: task.created_at + delay, expires_at: task.created_at + delay + 3 * 86400000, preceding_tasks: 0 });
    else if (task.status === 'PENDING' && elapsed >= delay / 3) Object.assign(task, { status: 'IN_PROGRESS', progress: 50, started_at: task.created_at + Math.round(delay / 3), preceding_tasks: 0 });
    return task;
  }
  function view(task, origin) {
    if (task.status !== 'SUCCEEDED') return { ...task, consumed_credits: task.status === 'PENDING' ? null : task.consumed_credits };
    const files = `${origin}/files/${task.id}`, expires = `?Expires=${Math.floor(task.expires_at / 1000)}`, wanted = task.input.target_formats?.length ? task.input.target_formats : ['glb'];
    const glb = `${files}/cube.glb${expires}`, spin = `${files}/spin.glb${expires}`, fbx = `${files}/quad-cube.fbx${expires}`;
    if (task.type === 'rig') return { ...task, output: { rigged_character_glb_url: glb, rigged_character_fbx_url: fbx,
      basic_animations: rigClips?.({ glb, spin, fbx }) || { walking_glb_url: spin, walking_fbx_url: fbx, walking_armature_glb_url: glb, running_glb_url: spin, running_fbx_url: fbx, running_armature_glb_url: glb } } };
    if (task.type === 'rig-check') return { ...task, output: rigCheck?.(tasks.get(task.input.input_task_id)) || { riggable: true, animation_type: 'biped', animatable: true, reasons: [] } };
    if (task.type === 'animate') return { ...task, output: { animation_glb_url: glb, animation_fbx_url: task.input.motion_task_id ? null : fbx,
      processed_animation_fps_fbx_url: task.input.post_process?.operation_type === 'change_fps' ? fbx : null, processed_usdz_url: null, processed_armature_fbx_url: null } };
    if (task.type === 'print-split') return { ...task, output: { model_urls: { glb: `${files}/parts.glb${expires}` }, thumbnail_url: `${files}/thumbnail.png${expires}`, part_count: 2 } };
    if (task.type === 'print-repair') return { ...task, output: { model_urls: { [/\.fbx(\?|$)/.test(task.input.model_url || '') ? 'fbx' : 'glb']: /\.fbx(\?|$)/.test(task.input.model_url || '') ? fbx : glb }, thumbnail_url: `${files}/thumbnail.png${expires}`,
      print_repair_report: { route: 'thin_wall', applied: true, thin_area_ratio_before: .12, thin_area_ratio_after: .01 } } };
    if (task.type === 'print-analyze') return { ...task, output: { printability: { status: 'warning', error_count: 0, warning_count: 1, issue_count: 1, metrics: { is_watertight: true, volume: 8, non_manifold_edges: 0, degenerate_faces: 0, holes: 0 },
      intended_print: { printer_type: task.input.printer_type || 'fdm', height_mm: task.input.intended_print_height_mm ?? null, longest_side_mm: 60, wall_thickness_mm: 1, dimensions_mm: [40.2, 30.6, 60] }, thin_walls: { thin_area_ratio: .02, has_thin_walls: true, status: 'healthy' }, evaluated_at: task.finished_at } } };
    if (task.type === 'relief') return { ...task, output: { model_urls: { glb }, thumbnail_url: `${files}/thumbnail.png${expires}`, depth_map_url: `${files}/thumbnail.png${expires}`, texture_urls: [] } };
    if (task.type === 'convert') return { ...task, output: { model_urls: Object.fromEntries(task.input.target_formats.map(format => [format, format === 'glb' ? glb : format === 'fbx' ? fbx : `${files}/model.${format}${expires}`])), texture_urls: [] } };
    if (task.type === 'text-to-motion') return { ...task, output: { motion_url: fbx, motion_format: task.input.mode === 'swift' ? 'bvh' : 'fbx', duration_ms: task.input.duration * 1000, mode: task.input.mode || 'prime' } };
    const model_urls = Object.fromEntries(wanted.filter(format => ['glb', 'fbx'].includes(format)).map(format => [format, `${files}/${format === 'fbx' ? 'quad-cube.fbx' : 'cube.glb'}${expires}`]));
    return { ...task, output: { model_urls, thumbnail_url: `${files}/thumbnail.png${expires}`, texture_urls: [] } };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8791, delay = Number(process.env.FAKE_DELAY_MS ?? 2000), credits = Number(process.env.FAKE_MESHY_CREDITS ?? Infinity);
  createServer(fakeMeshyHandler({ delay, credits })).listen(port, '127.0.0.1', () => console.log(`Fake Meshy listening on http://127.0.0.1:${port}`));
}
