// Local stand-in for Meshy's API v2 (https://docs.meshy.ai/en/api/v2, read 2026-12-04): Image to 3D, Multi-Image to 3D,
// Text to 3D, Remesh and the task routes, checked as strictly as the real API so a wrong body fails here first.
// node scripts/fake-meshy.mjs (PORT changes the port, FAKE_DELAY_MS how long a task runs, FAKE_MESHY_CREDITS the balance),
// then set MESHY_API_KEY to anything and MESHY_ENDPOINT=http://127.0.0.1:8791.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { cubeGlb } from '../tests/fixtures/cube-glb.mjs';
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

export function fakeMeshyHandler({ delay = 2000, credits = Infinity } = {}) {
  const tasks = new Map();
  let balance = credits;
  return async (request, response) => {
    const origin = `http://${request.headers.host}`, url = new URL(request.url, origin), path = url.pathname;
    const reply = (status, value, headers = {}) => { response.writeHead(status, { 'Content-Type': 'application/json', ...headers }); response.end(value === undefined ? '' : JSON.stringify(value)); };
    const error = (status, type, code, message) => reply(status, { type, code, message, doc_url: null });
    const file = /^\/files\/[\w-]+\/(cube\.glb|quad-cube\.fbx|thumbnail\.png)$/.exec(path)?.[1];
    if (request.method === 'GET' && file) {
      const bytes = file === 'cube.glb' ? cubeGlb() : file === 'quad-cube.fbx' ? await readFile(new URL('../tests/fixtures/quad-cube.fbx', import.meta.url)) : picture('Concept Graph Meshy fake');
      response.writeHead(200, { 'Content-Type': file.endsWith('.png') ? 'image/png' : file.endsWith('.glb') ? 'model/gltf-binary' : 'application/octet-stream', 'Content-Length': bytes.length });
      return response.end(bytes);
    }
    if (!path.startsWith('/openapi/v2/')) return error(404, 'not_found', 'route_not_found', 'No such route.');
    if (!request.headers.authorization?.startsWith('Bearer ') || request.headers.authorization.length < 8) return error(401, 'authentication_error', 'api_key_invalid', 'Invalid API key.');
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
    const model_urls = Object.fromEntries(wanted.filter(format => ['glb', 'fbx'].includes(format)).map(format => [format, `${files}/${format === 'fbx' ? 'quad-cube.fbx' : 'cube.glb'}${expires}`]));
    return { ...task, output: { model_urls, thumbnail_url: `${files}/thumbnail.png${expires}`, texture_urls: [] } };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8791, delay = Number(process.env.FAKE_DELAY_MS ?? 2000), credits = Number(process.env.FAKE_MESHY_CREDITS ?? Infinity);
  createServer(fakeMeshyHandler({ delay, credits })).listen(port, '127.0.0.1', () => console.log(`Fake Meshy listening on http://127.0.0.1:${port}`));
}
