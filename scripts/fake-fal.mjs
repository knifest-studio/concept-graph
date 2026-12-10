import { readFile } from 'node:fs/promises';
import { videoModels } from '../src/video-generation.mjs';
// Local fal and Tripo fake. Both endpoint overrides may point at http://127.0.0.1:8790 with dummy keys.
// node scripts/fake-fal.mjs (PORT changes the port). Each job stays pending briefly so the board shows its waiting state.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { cubeGlb } from '../tests/fixtures/cube-glb.mjs';
import { picture, rgbPng, send } from './fake-image.mjs';
import { findThings } from './fake-sam3.mjs';
import { baiduMaxTokens, vectorizers, controlModels, controlModes, controlnetModel, controlnetUnion, normalControlnet, controlPreprocessors, imageFormat, maxControlCount, model3dModels, poseModel, topazModel, seedvrModel } from '../graph.mjs';
import { meshViews, model3dCallUsd, model3dNames, tripoVersions } from '../src/model3d-generation.mjs';
import { retopoCallUsd, retopoEndpoints, retopoVersions } from '../src/retopo-generation.mjs';

function loggedModelUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !/\.(glb|fbx)$/.test(url.pathname)) return null;
    if (url.searchParams.has('token')) url.searchParams.set('token', 'redacted');
    return url.toString();
  } catch { return null; }
}

async function readInput(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > 32 * 1024 * 1024) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function posePicture(size, full) {
  const stride = size * 3 + 1, rows = Buffer.alloc(size * stride);
  const lines = [
    [64, 24, 64, 40, [255, 200, 30]], [64, 40, 64, 75, [255, 230, 30]],
    [64, 40, 32, 63, [35, 210, 80]], [64, 40, 94, 60, [40, 145, 255]],
    [64, 75, 43, 107, [245, 60, 170]], [64, 75, 86, 107, [160, 90, 255]],
  ];
  if (full) lines.push([60, 21, 68, 21, [255, 255, 255]], [32, 63, 24, 65, [35, 210, 80]], [94, 60, 103, 62, [40, 145, 255]]);
  for (const [x0, y0, x1, y1, color] of lines) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let step = 0; step <= steps; step++) {
      const x = Math.round(x0 + (x1 - x0) * step / steps), y = Math.round(y0 + (y1 - y0) * step / steps);
      rows.set(color, y * stride + 1 + x * 3);
      rows.set(color, y * stride + 1 + (x + 1) * 3);
    }
  }
  return rgbPng(size, size, rows);
}

function controlMapPicture(size, model) {
  const stride = size * 3 + 1, rows = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tone = model === controlPreprocessors.canny ? (x === y || x + y === size - 1 ? 255 : 0) : Math.round(255 * y / (size - 1));
      const offset = y * stride + 1 + x * 3;
      rows.fill(tone, offset, offset + 3);
    }
  }
  return rgbPng(size, size, rows);
}

const vectorModels = new Map(Object.entries(vectorizers).map(([id, model]) => [model.endpoint, id]));
// FAKE_FAL_SVG names a real SVG file to answer with instead, to try the viewer on real vectorizer output.
const fakeSvg = process.env.FAKE_FAL_SVG ? await readFile(process.env.FAKE_FAL_SVG) : Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><path fill="#246bb3" d="M56 380 205 100l120 180 72-114 187 214Z"/><circle fill="#ffc77a" cx="472" cy="96" r="52"/></svg>');

export function fakeFalHandler({ delay = 2000 } = {}) {
  const videos = new Set(Object.values(videoModels).flatMap(model => ['text', 'image', 'reference'].map(mode => `${model.path}/${mode}-to-video`)));
  videos.add('minimax/h3-max/reference-to-video'); videos.delete('minimax/h3/reference-to-video');
  const preprocessors = new Set(Object.values(controlPreprocessors)), controlMaps = new Map();
  const jobs = new Map(), tripoJobs = new Map(), tokens = new Set(), pngFiles = new Map(), endpoints = new Set([...videos, ...vectorModels.keys(), topazModel, seedvrModel, ...preprocessors, ...Object.values(controlModels).map(spec => spec.endpoint), retopoEndpoints.rodin, 'fal-ai/sam-3/image', ...Object.keys(model3dNames).filter(model => !/^(tripo|meshy-api)\//.test(model))]);
  return async (request, response) => {
    const origin = `http://${request.headers.host}`, path = new URL(request.url, origin).pathname;
    if (request.method === 'GET' && path === '/vector.svg') {
      response.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Content-Length': fakeSvg.length }); return response.end(fakeSvg);
    }
    if (request.method === 'GET' && path === '/video.mp4') {
      const bytes = process.env.FAKE_FAL_VIDEO ? await readFile(process.env.FAKE_FAL_VIDEO) : Buffer.from([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,105,115,111,109]);
      response.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': bytes.length }); return response.end(bytes);
    }
    const pngFile = request.method === 'GET' && /^\/(?:masks|outputs)\/([\da-f-]+)\.png$/.exec(path)?.[1];
    if (pngFile && pngFiles.has(pngFile)) { const bytes = pngFiles.get(pngFile); response.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': bytes.length }); return response.end(bytes); }
    if (request.method === 'GET' && ['/cube.glb', '/quad-cube.fbx', '/thumbnail.png', '/upscaled.png'].includes(path)) {
      const glb = path === '/cube.glb', fbx = path === '/quad-cube.fbx';
      const bytes = glb ? cubeGlb() : fbx ? await readFile(new URL('../tests/fixtures/quad-cube.fbx', import.meta.url)) : picture('Concept Graph fal queue fake');
      response.writeHead(200, { 'Content-Type': glb ? 'model/gltf-binary' : fbx ? 'application/octet-stream' : 'image/png', 'Content-Length': bytes.length }); return response.end(bytes);
    }
    if (path.startsWith('/v3/')) {
      const ok = data => send(response, 200, { code: 0, data });
      const error = (status, code, message) => send(response, status, { code, message });
      if (!request.headers.authorization?.startsWith('Bearer ')) return error(401, 2, 'API key missing.');
      if (request.method === 'POST' && path === '/v3/files') {
        try {
          const bytes = await readInput(request);
          if (!bytes) return error(413, 1004, 'File too large.');
          const form = await new Response(bytes, { headers: { 'Content-Type': request.headers['content-type'] || '' } }).formData(), file = form.get('file');
          if (!file?.size || file.size > 20 * 1024 * 1024 || !['jpg', 'png'].includes(imageFormat(Buffer.from(await file.arrayBuffer())))) return error(400, 2004, 'Expected a PNG or JPEG.');
          const file_token = 'file_' + randomUUID(); tokens.add(file_token);
          return ok({ file_token });
        } catch { return error(400, 1004, 'Expected a multipart file.'); }
      }
      if (request.method === 'POST' && path === '/v3/mesh/decimate') {
        let input;
        try { input = JSON.parse(await readInput(request)); } catch {}
        const url = loggedModelUrl(input?.input);
        if (!url || !retopoVersions.includes(input.model)) return error(400, 1004, 'Expected a GLB or FBX URL and retopology version.');
        const task_id = randomUUID(), quad = input.quad === true;
        const credits = Math.round(retopoCallUsd('tripo', { retopoVersion: input.model, retopoTopology: quad ? 'quad' : 'triangle' }) * 100);
        tripoJobs.set(task_id, { at: Date.now(), quad, credits });
        console.log(`${new Date().toISOString()} queued Tripo Retopology ${task_id} ${JSON.stringify({ ...input, input: url })}`);
        return ok({ task_id });
      }
      if (request.method === 'POST' && ['/v3/generation/multiview-to-model', '/v3/generation/image-to-model'].includes(path)) {
        let input;
        try { input = JSON.parse(await readInput(request)); } catch {}
        const version = Object.keys(tripoVersions).find(key => tripoVersions[key].tripoModel === input?.model);
        if (!version) return error(400, 1004, 'Expected a supported Tripo model.');
        if (path.endsWith('/image-to-model')) {
          if (!tokens.has(input.input)) return error(400, 1004, 'Expected an uploaded image.');
        } else {
          if (!Array.isArray(input.inputs) || input.inputs.length < 2 || input.inputs.length > 4 || input.inputs.some(view => !view || Object.keys(view).length !== 1)) return error(400, 1004, 'Expected 2–4 views.');
          const views = Object.fromEntries(input.inputs.flatMap(Object.entries));
          if (Object.keys(views).length !== input.inputs.length || !views.front || Object.entries(views).some(([view, token]) => !meshViews.includes(view) || !tokens.has(token))) return error(400, 1004, 'Expected distinct uploaded views including front.');
        }
        const task_id = randomUUID(), meshTexture = input.texture === false ? 'none' : input.texture_quality || 'standard';
        const credits = Math.round(model3dCallUsd(version === 'h3.1' ? 'tripo' : 'tripoSmart', { meshVersion: version, meshTexture, meshGeometry:input.geometry_quality, meshQuad:input.quad }) * 100);
        tripoJobs.set(task_id, { at: Date.now(), quad: input.quad === true && version !== 'p1', credits });
        console.log(`${new Date().toISOString()} queued Tripo ${task_id} ${JSON.stringify(input)}`);
        return ok({ task_id });
      }
      const task_id = /^\/v3\/tasks\/([\da-f-]+)$/.exec(path)?.[1], job = tripoJobs.get(task_id);
      if (request.method !== 'GET' || !job) return error(404, 2001, 'Task not found.');
      const elapsed = Date.now() - job.at, status = elapsed >= delay ? 'success' : elapsed >= delay / 3 ? 'running' : 'queued';
      return ok({ task_id, status, ...(status === 'success' ? { credits_consumed: job.credits, output: { model_url: `${origin}/${job.quad ? 'quad-cube.fbx' : 'cube.glb'}`, rendered_image_url: `${origin}/thumbnail.png` } } : {}) });
    }
    if (!request.headers.authorization?.startsWith('Key ')) return send(response, 401, { detail: 'API key missing.' });
    if (request.method === 'POST' && endpoints.has(path.slice(1))) {
      let input;
      try { const bytes = await readInput(request); if (!bytes) return send(response, 413, { detail: 'Input too large.' }); input = JSON.parse(bytes); }
      catch { return send(response, 400, { detail: 'Body is not JSON.' }); }
      const model = path.slice(1), image = input?.input_image_url || input?.image_url || input?.image_urls?.[0], retopo = model === retopoEndpoints.rodin;
      const flux = model === controlnetModel, zImage = model === controlModels['z-image'].endpoint, generation = flux || zImage;
      const modelUrl = retopo && loggedModelUrl(input?.model_url);
      if (retopo && !modelUrl) return send(response, 422, { detail: 'Expected a GLB or FBX URL.' });
      const vectorizer = vectorModels.get(model);
      if (vectorizer === 'ideogram') {
        const url = input?.image_url;
        if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || !URL.canParse(url)) return send(response, 422, { detail: 'Could not download the image, or it exceeds 50MB.' });
      } else if (!retopo && !flux && !videos.has(model) && (typeof image !== 'string' || !image.startsWith('data:image/'))) return send(response, 422, { detail: 'Expected an image data URI.' });
      const id = randomUUID(), url = `${origin}/requests/${id}`;
      if (vectorizer) {
        const { image_url, ...options } = input;
        const valid = vectorizer === 'recraft-pro' ? ['hierarchical', 'cut_out'].includes(options.shape_stacking)
          : vectorizer === 'ideogram' ? ['default', 'simple'].includes(options.mode)
          : vectorizer === 'baidu' ? options.max_tokens === baiduMaxTokens : !Object.keys(options).length;
        if (!valid) return send(response, 422, { detail: 'Expected the vectorizer’s options.' });
        const file = { url: `${origin}/vector.svg`, content_type: 'image/svg+xml', file_size: fakeSvg.length };
        jobs.set(id, { model, at: Date.now(), cancelled: false, result: vectorizer === 'ideogram' ? { images: [file] }
          : { image: file, ...(vectorizer === 'baidu' ? { output_tokens: 640 } : {}) } });
        console.log(`${new Date().toISOString()} queued ${model} ${id} ${JSON.stringify(options)}`);
        return send(response, 200, { request_id: id, status_url: `${url}/status`, response_url: url, cancel_url: `${url}/cancel` });
      }
      // SAM 3: the things on a plain background, found now and answered once the job completes.
      if (model === 'fal-ai/sam-3/image') {
        const found = await findThings(Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'), input.max_masks || 3, input.point_prompts).catch(() => null);
        if (!found) return send(response, 422, { detail: 'The fake SAM 3 reads PNG images only.' });
        const files = found.masks.map(mask => { const file = randomUUID(); pngFiles.set(file, mask.png); return { url: `${origin}/masks/${file}.png`, content_type: 'image/png', width: mask.width, height: mask.height }; });
        jobs.set(id, { model, at: Date.now(), cancelled: false, result: { masks: files, ...(input.include_boxes ? { boxes: found.boxes } : {}), ...(input.include_scores ? { scores: found.scores } : {}), metadata: found.boxes.map((box, index) => ({ index, box, score: found.scores[index] })) } });
        console.log(`${new Date().toISOString()} queued ${model} ${id} ${JSON.stringify({ ...input, image_url: input.image_url.slice(0, 30) + '…' })}: ${files.length} found`);
        return send(response, 200, { request_id: id, status_url: `${url}/status`, response_url: url, cancel_url: `${url}/cancel` });
      }
      if (generation || preprocessors.has(model)) {
        const { width, height } = generation ? input?.image_size || {} : { width: 128, height: 128 };
        const count = generation ? input.num_images ?? 1 : 1;
        if (!Number.isInteger(count) || count < 1 || count > maxControlCount) return send(response, 422, { detail: 'Expected one to four outputs.' });
        if (![width, height].every(side => Number.isInteger(side) && side > 0 && side <= 2048)) return send(response, 422, { detail: 'Expected image_size with width and height up to 2048.' });
        const union = input.controlnet_unions?.[0], normals = input.controlnets || [];
        const controls = [...(union?.controls || []), ...normals.map(c => ({...c, control_mode:'normal'}))];
        const control = controls[0], preprocessor = flux ? controlMaps.get(control?.control_image_url) || 'none' : model;
        if (zImage && (!['none', ...controlModes].includes(input.preprocess) || !Number.isFinite(input.control_scale) || input.control_scale < 0 || input.control_scale > 1 || controls.length)) {
          return send(response, 422, { detail: 'Expected one Z-Image control image and a valid strength.' });
        }
        const appearance = input.reference_image_url;
        if (appearance !== undefined && (!flux || typeof appearance !== 'string' || !appearance.startsWith('data:image/') ||
          !Number.isFinite(input.reference_strength) || input.reference_strength < 0 || input.reference_strength > 1)) {
          return send(response, 422, { detail: 'Expected one FLUX reference image and its strength.' });
        }
        if (flux && ((!controls.length && !appearance) || (union && union.path !== controlnetUnion) || normals.some(c => c.path !== normalControlnet) ||
          controls.some(c => ![...controlModes,'normal'].includes(c.control_mode) || (c.conditioning_scale !== undefined && (!Number.isFinite(c.conditioning_scale) || c.conditioning_scale < 0 || c.conditioning_scale > 1)) ||
          typeof c.control_image_url !== 'string' || (!controlMaps.has(c.control_image_url) && !c.control_image_url.startsWith('data:image/'))))) {
          return send(response, 422, { detail: 'Expected valid ControlNet maps, modes and strengths.' });
        }
        const images = Array.from({ length: count }, (_, index) => {
          const file = randomUUID(), url = `${origin}/outputs/${file}.png`;
          const bytes = generation ? picture(`${input.prompt} ${id} ${index}`, width, height)
            : model === poseModel ? posePicture(width, input.draw_mode === 'full-pose') : controlMapPicture(width, model);
          pngFiles.set(file, bytes);
          if (!generation) controlMaps.set(url, model);
          return { url, content_type: 'image/png', width, height };
        });
        jobs.set(id, { model, at: Date.now(), cancelled: false, result: generation ? { images, seed:input.seed ?? 0 } : { image: images[0] } });
        const details = flux ? { control_mode:control?.control_mode, ...(appearance ? {reference_strength:input.reference_strength} : {}), ...(controls.length > 1 ? {controls:controls.map(c => [c.control_mode,c.conditioning_scale])} : {}), preprocessor, image_size: input.image_size, num_images: count }
          : zImage ? { preprocess: input.preprocess, control_scale: input.control_scale, image_size: input.image_size, num_images: count }
          : { preprocessor, draw_mode: input.draw_mode, coarse: input.coarse };
        console.log(`${new Date().toISOString()} queued ${model} ${id} ${JSON.stringify(details)}`);
        return send(response, 200, { request_id: id, status_url: `${url}/status`, response_url: url, cancel_url: `${url}/cancel` });
      }
      jobs.set(id, { model, quad: retopo ? input.geometry_file_format === 'fbx' : input?.quad === true, at: Date.now(), cancelled: false });
      console.log(`${new Date().toISOString()} queued ${model} ${id} ${JSON.stringify(retopo ? { ...input, model_url: modelUrl } : input)}`);
      return send(response, 200, { request_id: id, status_url: `${url}/status`, response_url: url, cancel_url: `${url}/cancel` });
    }
    const match = path.match(/^\/requests\/([\da-f-]+)(?:\/(status\/stream|status|cancel))?$/), job = match && jobs.get(match[1]);
    if (!job) return send(response, 404, { detail: 'Job not found.' });
    if (request.method === 'PUT' && match[2] === 'cancel') { job.cancelled = true; return send(response, 200, { status: 'CANCELLATION_REQUESTED' }); }
    if (request.method !== 'GET') return send(response, 405, { detail: 'Use GET or PUT cancel.' });
    if (job.cancelled) return send(response, 422, { detail: 'Cancelled.' });
    const complete = Date.now() - job.at >= delay;
    if (match[2] === 'status') return send(response, 200, { status: complete ? 'COMPLETED' : 'IN_PROGRESS' });
    // Server-sent status events until COMPLETED, as fal's `status/stream` does.
    if (match[2] === 'status/stream') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      const tick = () => {
        if (job.cancelled || response.destroyed) return response.end();
        const finished = Date.now() - job.at >= delay;
        response.write(`data: ${JSON.stringify({ status: finished ? 'COMPLETED' : 'IN_PROGRESS' })}\n\n`);
        if (finished) return response.end();
        setTimeout(tick, Math.min(250, delay));
      };
      return tick();
    }
    if (!complete) return send(response, 400, { detail: 'Still running.' });
    if (job.result) return send(response, 200, job.result);
    if ([topazModel, seedvrModel].includes(job.model)) return send(response, 200, { image: { url: `${origin}/upscaled.png` } });
    if (videos.has(job.model)) return send(response, 200, { video: { url: `${origin}/video.mp4` } });
    const file = { url: `${origin}/cube.glb` };
    if (job.model === retopoEndpoints.rodin) return send(response, 200, { model_mesh: job.quad ? { url: `${origin}/quad-cube.fbx` } : file });
    if (job.model.startsWith('tripo3d/')) {
      const format = job.quad ? 'fbx' : 'glb', model = job.quad ? { url: `${origin}/quad-cube.fbx` } : file;
      return send(response, 200, { model_mesh: model, model_urls: { [format]: model }, rendered_image: { url: `${origin}/thumbnail.png` } });
    }
    return send(response, 200, job.model === model3dModels.rodin ? { model_mesh: file } : { model_glb: file, ...(job.model === model3dModels.hunyuan ? { thumbnail: { url: `${origin}/thumbnail.png` } } : {}) });
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8790, delay = Number(process.env.FAKE_DELAY_MS ?? 2000);
  createServer(fakeFalHandler({ delay })).listen(port, '127.0.0.1', () => console.log(`Fake fal and Tripo listening on http://127.0.0.1:${port}`));
}
