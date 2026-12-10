import { connectionProblem, isDescribe, isGptImage, isModel3d, isUpscale, isSplit, isExtract, isVectorize, maxVectorizeImages, isLayers, isImageControl, maxModel3dImages, maxUpscaleImages, maxSplitImages, maxExtractImages, maxLayersImages, referenceCap } from '../graph.mjs';
import { isRetopo, maxRetopoModels } from './retopo-generation.mjs';
import { isMocap } from './mocap-generation.mjs';
import { isMeshyTool, maxMeshyEditImages } from './meshy-tools.mjs';
import { isVideo } from './video-generation.mjs';

// Kinds that join a drag from one selected node into a port: several selected images, videos or 3D models.
export const batchKinds = Object.freeze(['image', 'video', 'model']);

// Boxes {id, x, y, width, height} in reading order: rows top to bottom, each row left to right. A box joins the row
// above while its middle is higher than the bottom of that row's first box.
export function readingOrder(boxes) {
  const rows = [];
  for (const box of [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && box.y + box.height / 2 < row.bottom) row.boxes.push(box);
    else rows.push({ bottom: box.y + box.height, boxes: [box] });
  }
  return rows.flatMap(row => row.boxes.sort((a, b) => a.x - b.x || a.y - b.y)).map(box => box.id);
}

export const accepts = (source, target) => !connectionProblem(source, target);

const one = kind => node => node?.type === kind ? 1 : 0;
// The most inputs each kind of node takes, and what each input costs. A prompt or Describe counts its reference images as
// a run sends them (graph.mjs runInputs): a masked image twice, except on GPT Image and Describe, and each custom node's
// own references. A Video node takes 30 images and 50 inputs in all (video-generation.mjs).
export function inputLimits(target) {
  if (isRetopo(target)) return [{ max: maxRetopoModels, kind: 'model', cost: one('model') }];
  if (isMocap(target)) return [{ max: 1, kind: 'video', cost: one('video') }];
  if (isMeshyTool(target)) return [{ max: 1, kind: 'model', cost: one('model') }, { max: maxMeshyEditImages, kind: 'image', cost: one('image') }];
  if (isModel3d(target)) return [{ max: maxModel3dImages, kind: 'image', cost: one('image') }];
  if (isUpscale(target)) return [{ max: maxUpscaleImages, kind: 'image', cost: one('image') }];
  if (isLayers(target)) return [{ max: maxLayersImages, kind: 'image', cost: one('image') }];
  if (isVectorize(target)) return [{ max: maxVectorizeImages, kind: 'image', cost: one('image') }];
  if (isExtract(target) || isImageControl(target)) return [{ max: maxExtractImages, kind: 'image', cost: one('image') }];
  if (isSplit(target)) return [{ max: maxSplitImages, kind: 'image', cost: one('image') }];
  if (isVideo(target)) return [{ max: 30, kind: 'image', cost: one('image') }, { max: 50, kind: 'input', cost: node => ['image', 'video'].includes(node?.type) ? 1 : 0 }];
  const doubled = !isDescribe(target) && !isGptImage(target);
  return [{ max: referenceCap(target)[0], kind: 'image', own: target.data?.template?.assets?.length || 0,
    cost: node => node?.type === 'image' ? (doubled && node.data?.mask ? 2 : 1) : node?.type === 'text' ? node.data?.template?.assets?.length || 0 : 0 }];
}

/**
 * Which of `sourceIds`, in that order, connect into `target`: each the port accepts, not connected yet, not one the target
 * leads to (a loop), and within the target's limits. Counts say why the others were left out; `max` and `kind` name the
 * limit that left some out.
 */
export function connectionPlan(graph, sourceIds, target) {
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  const inputs = new Set(), outgoing = new Map();
  for (const edge of graph.edges) {
    if (edge.target === target.id) inputs.add(edge.source);
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    outgoing.get(edge.source).push(edge.target);
  }
  const downstream = new Set([target.id]), pending = [target.id];
  while (pending.length) for (const next of outgoing.get(pending.pop()) || []) if (!downstream.has(next)) { downstream.add(next); pending.push(next); }
  const limits = inputLimits(target), used = limits.map(limit => (limit.own || 0) + [...inputs].reduce((sum, id) => sum + limit.cost(byId.get(id)), 0));
  const plan = { sources: [], refused: 0, connected: 0, loop: 0, full: 0 };
  for (const sourceId of new Set(sourceIds)) {
    const source = byId.get(sourceId);
    const problem = connectionProblem(source, target);
    if (problem) { plan.problem ??= problem; plan.refused++; continue; }
    if (inputs.has(sourceId)) { plan.connected++; continue; }
    if (downstream.has(sourceId)) { plan.loop++; continue; }
    const costs = limits.map(limit => limit.cost(source)), over = limits.find((limit, index) => costs[index] && used[index] + costs[index] > limit.max);
    if (over) { plan.full++; plan.max = over.max; plan.kind = over.kind; continue; }
    costs.forEach((cost, index) => { used[index] += cost; });
    plan.sources.push(sourceId);
  }
  return plan;
}
