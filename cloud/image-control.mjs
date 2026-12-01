import { controlnetEstimate, controlnetModel, controlnetUsdPerMegapixel, controlSettings, imageSize, isPose, poseModel, poseTask, poseUsd, runInputs } from '../graph.mjs';
import { imageFormat, imageTypes, readBody } from './assets.mjs';
import { falQueue, falResultUrl, safeFalEndpoint } from './fal-queue.mjs';
import { NanoError } from './nano-banana.mjs';

export function imageControlRequest(graph, nodeId) {
  const { target, images, ordered } = runInputs(graph, nodeId), pose = isPose(target);
  const { mode, strength, count } = controlSettings(target.data);
  const poseRuns = new Set((graph.runs || []).filter(run => run?.task === poseTask).map(run => run.id));
  const preprocess = ordered.filter(node => node.type === 'image').map(node => mode === 'pose' && poseRuns.has(node.data.runId) ? 'none' : mode);
  return {
    imageControl: true, target, images, pose, preprocess, strength, count: pose ? 1 : count,
    model: pose ? poseModel : controlnetModel,
    prompt: pose ? '' : target.data.text.trim(),
    estimateUsd: pose ? poseUsd : controlnetEstimate(count),
  };
}

// ControlNet gets the control image as a signed https link when one can be made: on 2026-12-01 every live run with a
// data URI came back the right shape but unguided (pose, depth and fal’s own canny example alike). DWPose reads data URIs.
export function imageControlInput(request, index, reference, imageUrl) {
  const image_url = imageUrl || `data:${reference.mimeType};base64,${reference.data}`;
  if (request.pose) return { image_url, draw_mode: request.target.data.poseHands ? 'full-pose' : 'body-pose' };
  return { prompt: request.prompt, image_url, preprocess: request.preprocess[index], control_scale: request.strength, num_images: request.count, image_size: 'auto', output_format: 'png' };
}

const hasSize = image => Number.isSafeInteger(image?.width) && Number.isSafeInteger(image?.height) && image.width > 0 && image.height > 0;
const costOf = image => hasSize(image) ? image.width * image.height / 1e6 * controlnetUsdPerMegapixel : controlnetEstimate(1);

export async function falImageControl(request, index, reference, { endpoint, signal, fetcher = fetch, key, onCost, place, imageUrl }) {
  const name = request.pose ? 'Pose' : 'ControlNet', input = imageControlInput(request, index, reference, imageUrl);
  const result = await falQueue({ model: request.model, input, name, key, endpoint, signal, fetcher, onQueued: () => onCost(request.estimateUsd) });
  const images = request.pose ? result?.image && [result.image] : result?.images;
  if (!Array.isArray(images) || !images.length || images.length > request.count) throw new NanoError('upstream', `${name} returned an unexpected number of images. Try again.`);
  const costs = images.map(costOf), reportCost = () => onCost(request.pose ? poseUsd : costs.reduce((sum, cost) => sum + cost, 0));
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
      if (!hasSize(image) && hasSize(pixels)) { costs[slot] = costOf(pixels); reportCost(); }
      if (!hasSize(pixels)) throw new NanoError('upstream', `${name} returned an image format the board cannot show.`);
      await place({ bytes, format, contentType: imageTypes[format], pixels });
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure) throw failure;
}
