import { controlnetCost, controlnetEstimate, controlnetModel, controlnetSize, controlnetUnion, controlPreprocessor, controlPreprocessors, controlSettings, imageSize, isPose, poseModel, poseTask, poseUsd, runInputs } from '../graph.mjs';
import { imageFormat, imageTypes, readBody } from './assets.mjs';
import { falQueue, falResultUrl, safeFalEndpoint } from './fal-queue.mjs';
import { NanoError } from './nano-banana.mjs';

export function imageControlRequest(graph, nodeId) {
  const { target, images, ordered } = runInputs(graph, nodeId), pose = isPose(target);
  if (pose) return { imageControl: true, target, images, pose, count: 1, model: poseModel, prompt: '' };
  const settings = controlSettings(target.data);
  const poseRuns = new Set((graph.runs || []).filter(run => run?.task === poseTask).map(run => run.id));
  const sources = ordered.filter(node => node.type === 'image').map(node => ({
    pixels: node.data.pixels, preprocessor: controlPreprocessor(settings, poseRuns.has(node.data.runId)),
  }));
  return {
    imageControl: true, target, images, pose, sources, ...settings,
    model: controlnetModel, prompt: target.data.text.trim(),
  };
}

const dataUrl = reference => `data:${reference.mimeType};base64,${reference.data}`;
const poseInput = (image_url, hands) => ({ image_url, draw_mode: hands ? 'full-pose' : 'body-pose' });
const outputSize = (request, index, reference) => controlnetSize(request.sources[index].pixels ?? request.inspected?.[index]?.size ?? reference?.size);
export const imageControlEstimate = (request, index) => request.pose ? poseUsd : controlnetEstimate(outputSize(request, index), request.count, request.sources[index].preprocessor);

export function imageControlInput(request, index, reference, control_image_url = dataUrl(reference)) {
  if (request.pose) return poseInput(control_image_url, request.target.data.poseHands);
  return {
    prompt: request.prompt, image_size: outputSize(request, index, reference), num_images: request.count,
    num_inference_steps: 28, guidance_scale: 3.5, output_format: 'png',
    controlnet_unions: [{ path: controlnetUnion, controls: [{ control_image_url, control_mode: request.mode, conditioning_scale: request.strength }] }],
  };
}

const hasSize = image => Number.isSafeInteger(image?.width) && Number.isSafeInteger(image?.height) && image.width > 0 && image.height > 0;

export async function falImageControl(request, index, reference, { endpoint, signal, fetcher = fetch, key, onCost, place }) {
  const name = request.pose ? 'Pose' : 'ControlNet', queue = { key, endpoint, signal, fetcher };
  const preprocessor = request.sources?.[index].preprocessor, poseCost = preprocessor === poseModel ? poseUsd : 0;
  let controlUrl = dataUrl(reference);
  if (preprocessor) {
    const input = preprocessor === poseModel ? poseInput(controlUrl, false)
      : { image_url: controlUrl, ...(preprocessor === controlPreprocessors.canny ? { coarse: false } : {}) };
    const result = await falQueue({ ...queue, model: preprocessor, input, name, onQueued: () => onCost(poseCost) });
    controlUrl = result?.image?.url;
    if (!falResultUrl(controlUrl, safeFalEndpoint(endpoint))) throw new NanoError('upstream', `${name} returned an unreadable image URL. Try again.`);
    signal?.throwIfAborted();
  }
  const input = imageControlInput(request, index, reference, controlUrl);
  const result = await falQueue({ ...queue, model: request.model, input, name,
    onQueued: () => onCost(request.pose ? poseUsd : controlnetEstimate(input.image_size, request.count, preprocessor)),
  });
  const images = request.pose ? result?.image && [result.image] : result?.images;
  if (!Array.isArray(images) || !images.length || images.length > request.count) throw new NanoError('upstream', `${name} returned an unexpected number of images. Try again.`);
  const costs = request.pose ? [] : images.map(image => controlnetCost(hasSize(image) ? image : input.image_size));
  const reportCost = () => onCost(request.pose ? poseUsd : costs.reduce((sum, cost) => sum + cost, poseCost));
  reportCost();
  let failure;
  for (const [slot, image] of images.entries()) {
    signal?.throwIfAborted();
    try {
      if (!falResultUrl(image?.url, safeFalEndpoint(endpoint))) throw new NanoError('upstream', `${name} returned an unreadable image URL. Try again.`);
      const file = await fetcher(image.url, { signal });
      if (!file.ok) { await file.body?.cancel(); throw new NanoError('upstream', `Could not download an image from ${name}. Try again.`); }
      const bytes = await readBody(file);
      let format;
      try { format = imageFormat(bytes); } catch { throw new NanoError('upstream', `${name} returned an image format the board cannot show.`); }
      const pixels = imageSize(bytes);
      if (!request.pose && !hasSize(image) && hasSize(pixels)) { costs[slot] = controlnetCost(pixels); reportCost(); }
      if (!hasSize(pixels)) throw new NanoError('upstream', `${name} returned an image format the board cannot show.`);
      await place({ bytes, format, contentType: imageTypes[format], pixels });
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure) throw failure;
}
