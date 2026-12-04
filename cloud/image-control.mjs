import { controlnetCost, controlnetEstimate, controlWeight, controlInputGroups, controlModelOf, controlModelProblem, controlModels, controlnetSize, controlnetUnion, normalControlnet, resolveControlInput, controlPreprocessors, controlSettings, imageSize, isPose, poseModel, poseTask, poseUsd, preparedMapKind, runInputs, browserPreprocessorMessage } from '../graph.mjs';
import { imageFormat, imageTypes, readBody } from './assets.mjs';
import { falQueue, falResultUrl, safeFalEndpoint } from './fal-queue.mjs';
import { NanoError } from './nano-banana.mjs';

export function imageControlRequest(graph, nodeId) {
  const { target, images, ordered } = runInputs(graph, nodeId);
  if (isPose(target)) throw new Error(browserPreprocessorMessage);
  const settings = controlSettings(target.data);
  const poseRuns = new Set((graph.runs || []).filter(run => run?.task === poseTask).map(run => run.id));
  const sources = ordered.filter(node => node.type === 'image').map(node => {
    const input = resolveControlInput(settings, target.data.controlRoles?.[node.id], preparedMapKind(node.data), poseRuns.has(node.data.runId));
    const strength = target.data.controlCombine || input.mode === 'reference' ? controlWeight(target.data, node.id) : settings.strength;
    return { strength, pixels:node.data.pixels, ...input };
  });
  const model = controlModelOf(target.data), combined = target.data.controlCombine === true;
  const problem = controlModelProblem(model, combined, sources);
  if (problem) throw new Error(problem);
  return { imageControl: true, target, images, sources, groups:controlInputGroups(sources, combined), combined, ...settings, model:model.endpoint, prompt:target.data.text.trim() };
}

const dataUrl = reference => `data:${reference.mimeType};base64,${reference.data}`;
const poseInput = (image_url, hands) => ({ image_url, draw_mode: hands ? 'full-pose' : 'body-pose' });
const outputSize = (request, index, reference) => controlnetSize(request.sources[index].pixels ?? request.inspected?.[index]?.size ?? reference?.size, request.combined, controlModelOf(request.target.data));
const preprocessingUsd = source => source?.preprocessor === poseModel ? poseUsd : 0;
export function imageControlEstimate(request, index) {
  const group = request.groups[index];
  const preprocessors = group.map(i => request.sources[i].preprocessor);
  const model = controlModelOf(request.target.data);
  return controlnetEstimate(outputSize(request, group[0]), request.count, preprocessors, model, request.combined);
}

export function imageControlInput(request, index, reference, controlUrls) {
  const refs = Array.isArray(reference) ? reference : [reference];
  const urls = controlUrls === undefined ? refs.map(dataUrl) : Array.isArray(controlUrls) ? controlUrls : [controlUrls];
  const group = request.groups[index];
  const common = { prompt: request.prompt, image_size: outputSize(request, group[0], refs[0]), num_images: request.count, output_format: 'png' };
  if (request.model === controlModels['z-image'].endpoint) {
    const source = request.sources[group[0]];
    return { ...common, ...(request.target.data.controlSeed !== undefined ? {seed:request.target.data.controlSeed} : {}),
      image_url:urls[0], control_scale:source.strength, preprocess:source.preprocessor ? source.mode : 'none', num_inference_steps:8, enable_prompt_expansion:false };
  }
  const controls = [], normals = [], appearance = {};
  for (const [offset, url] of urls.entries()) {
    const source = request.sources[group[offset]], mode = source.mode ?? request.mode;
    if (mode === 'reference') {
      appearance.reference_image_url = url;
      appearance.reference_strength = source.strength;
      continue;
    }
    const control = { control_image_url:url, conditioning_scale:source.strength };
    if (mode === 'normal') normals.push({path:normalControlnet, ...control});
    // Union Pro 2.0 guidance from Shakker Labs leaves the final steps for surface detail.
    else controls.push({...control, control_mode:mode, end_percentage:mode === 'pose' ? .65 : .8});
  }
  return {
    ...common, ...appearance, ...(request.target.data.controlSeed !== undefined ? {seed:request.target.data.controlSeed} : {}), num_inference_steps: 28, guidance_scale: 3.5,
    ...(controls.length ? {controlnet_unions:[{path:controlnetUnion, controls}]} : {}),
    ...(normals.length ? {controlnets:normals} : {}),
  };
}

const hasSize = image => Number.isSafeInteger(image?.width) && Number.isSafeInteger(image?.height) && image.width > 0 && image.height > 0;

async function downloadImage(image, name, {endpoint, signal, fetcher}) {
  if (!falResultUrl(image?.url, safeFalEndpoint(endpoint))) throw new NanoError('upstream', `${name} returned an unreadable image URL. Try again.`);
  const file = await fetcher(image.url, { signal });
  if (!file.ok) { await file.body?.cancel(); throw new NanoError('upstream', `Could not download an image from ${name}. Try again.`); }
  const bytes = await readBody(file), pixels = imageSize(bytes);
  let format;
  try { format = imageFormat(bytes); } catch {}
  if (!format || !hasSize(pixels)) throw new NanoError('upstream', `${name} returned an image format the board cannot show.`);
  return { bytes, pixels, format, contentType:imageTypes[format] };
}

export async function falImageControl(request, index, reference, { endpoint, signal, fetcher = fetch, key, onCost, place }) {
  const name = 'ControlNet', queue = { key, endpoint, signal, fetcher };
  const references = Array.isArray(reference) ? reference : [reference];
  const group = request.groups[index];
  if (!group || references.length !== group.length) throw new Error('Missing ControlNet inputs.');
  const urls = [];
  const model = controlModelOf(request.target.data);
  let preprocessingCost = 0;
  for (const [offset, ref] of references.entries()) {
    const source = request.sources[group[offset]];
    let url = dataUrl(ref);
    if (model === controlModels.flux && source?.preprocessor) {
      const input = source.preprocessor === poseModel ? poseInput(url, false)
        : { image_url:url, ...(source.preprocessor === controlPreprocessors.canny ? { coarse:false } : {}) };
      const result = await falQueue({ ...queue, model:source.preprocessor, input, name, onQueued: () => { preprocessingCost += preprocessingUsd(source); onCost(preprocessingCost); } });
      url = result?.image?.url;
      if (!falResultUrl(url, safeFalEndpoint(endpoint))) throw new NanoError('upstream', `${name} returned an unreadable image URL. Try again.`);
      signal?.throwIfAborted();
    }
    urls.push(url);
  }
  const input = imageControlInput(request, index, references, urls);
  const costOf = size => controlnetCost(size, model, request.combined);
  const result = await falQueue({ ...queue, model:request.model, input, name,
    onQueued: () => onCost(preprocessingCost + costOf(input.image_size) * request.count),
  });
  const images = result?.images;
  if (!Array.isArray(images) || !images.length || images.length > request.count) throw new NanoError('upstream', `${name} returned an unexpected number of images. Try again.`);
  const costs = images.map(image => costOf(hasSize(image) ? image : input.image_size));
  const reportCost = () => onCost(costs.reduce((sum, cost) => sum + cost, preprocessingCost));
  reportCost();
  let failure;
  for (const [slot, image] of images.entries()) {
    signal?.throwIfAborted();
    try {
      const file = await downloadImage(image, name, queue);
      if (!hasSize(image)) { costs[slot] = costOf(file.pixels); reportCost(); }
      await place(file);
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure) throw failure;
  return result.seed;
}
