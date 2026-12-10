import { isVideo } from './video-generation.mjs';
import { imageNode, descriptionNode, isDescribe, isExtract, isVectorize, isLayers, extractTask, isPose, isControlNet, isUpscale, groupRunOutputs, uniqueImageName, uniqueModelName, isModel3d, isRetopo, isMocap } from '../graph.mjs';
import { boardAuthor } from './annotations.mjs';
import { layerSlot, positionResizedOutput, positionRunOutput } from './output-placement.mjs';
import { imageAspect } from './image-edits.mjs';
import { boardPages, nodePage, pageField, samePage } from './pages.mjs';

export const terminalRun = status => ['completed', 'failed', 'cancelled'].includes(status);
export const runOutputId = (runId, index) => `${runId}-output-${index}`;
export function replaceRunPreview(graph, id, sourceAsset, asset, pixels) {
  const output = graph.nodes.find(node => node.id === id);
  // An edit to the provisional image takes priority over its generated preview.
  if (output?.type !== 'image' || output.data.asset !== sourceAsset || output.data.mask) return null;
  const aspect = imageAspect(pixels), next = { ...output, data: { ...output.data, asset, pixels, aspect } };
  if (aspect > (output.data.aspect || 1)) next.position = positionResizedOutput(next, graph);
  return { ...graph, nodes: graph.nodes.map(node => node.id === id ? next : node) };
}
// What history shows for a run of this prompt: its page, a short label and the custom node it used.
export const runSummary = (graph, target) => ({ ...pageField(nodePage(target, boardPages(graph))), label: (target.data.text.trim() || target.data.template?.name || (isDescribe(target) ? 'Describe image' : isUpscale(target) ? 'Upscale image' : isExtract(target) ? 'Extract' : isVectorize(target) ? 'Vectorize' : isLayers(target) ? 'Layers' : isPose(target) ? 'Preprocessor' : isControlNet(target) ? 'ControlNet' : isVideo(target) ? 'Video' : isModel3d(target) ? '3D model' : isRetopo(target) ? 'Retopology' : isMocap(target) ? 'Mocap' : 'Generation')).slice(0, 120), ...(target.data.template?.name ? { template: target.data.template.name } : {}) });

/**
 * One generated image joins a board the same way for every generator: a node beside its prompt (or below the run's
 * earlier images), a connection from the prompt, a board-unique name, and the run's group.
 * `before` is the board as read from the shared document; returns the next graph to apply against it, or null when
 * the run has finished or already shows this output. `fields` are written over the stored run (Codex reports settings).
 */
export function placeRunOutput(before, { runId, nodeId, run: current, author, fields = {}, output, asset, dimensions, model, video }) {
  const id = runOutputId(runId, output.index);
  if (terminalRun(current?.status) || current?.outputIds?.includes(id)) return null;
  // Copies only what this step changes; untouched nodes stay shared, so the diff skips them.
  const graph = { ...before, nodes: [...before.nodes], edges: [...before.edges], groups: before.groups.map(group => ({ ...group, nodeIds: [...group.nodeIds] })), runs: [...before.runs] };
  // A prompt deleted mid-run leaves placement to start from its earlier results (see positionRunOutput).
  const target = graph.nodes.find(node => node.id === nodeId) || { position: { x: 0, y: 0 } };
  const run = { ...(current || { id: runId, nodeId, label: 'Recovered generation', ...pageField(nodePage(target, boardPages(graph))) }), by: boardAuthor(current?.by || author), ...fields, status: 'running', outputIds: [...(current?.outputIds || [])] };
  let node = graph.nodes.find(node => node.id === id);
  if (!node) {
    node = imageNode({ id: runId, target, by: run.by }, asset, output.index, dimensions);
    if (output.svg) node.data.svg = output.svg;
    if (output.poseMap) node.data.poseMap = output.poseMap;
    else if (output.mapKind) node.data.mapKind = output.mapKind;
    if (model) { node.type = 'model'; node.data = { ...model, asset, name: uniqueModelName(graph.nodes, model.name), runId, createdAt: node.data.createdAt, ...(run.by ? { author: run.by } : {}) }; }
    if (video) { node.type = 'video'; node.data = { ...video, asset, runId, createdAt: node.data.createdAt, ...(run.by ? { author: run.by } : {}) }; }
    node.id = id;
    if (!model && !video) node.data.caption = uniqueImageName(graph.nodes, output.caption);
    positionRunOutput(node, graph, run, undefined, output.layerGroup);
    graph.nodes.push(node);
  }
  run.outputIds.push(id); run.count = run.outputIds.length;
  if (samePage(graph, graph.nodes.find(item => item.id === nodeId), node) && !graph.edges.some(edge => edge.id === `${id}-edge`)) graph.edges.push({ id: `${id}-edge`, source: nodeId, target: id });
  const layers = Number.isInteger(output.layerGroup), groupId = layers ? `${runId}-layers-${output.layerGroup}` : `${runId}-group`;
  const groupRun = layers ? { ...run, outputIds: run.outputIds.filter(id => layerSlot(runId, id) === output.layerGroup) } : run;
  if (layers && groupRun.outputIds.length > 1) groupRun.autoGroupId = groupId;
  const source = layers && run.inputs?.[output.layerGroup]?.label;
  const name = layers ? `${(typeof source === 'string' && source.slice(0, 73).trim() || 'Image')} layers` : undefined;
  const previousGroup = groupRun.autoGroupId;
  groupRunOutputs(graph, groupRun, id, { name, minMembers: layers ? 1 : 2, collapsed: layers || (run.task || target.data?.task) === extractTask });
  // Every replica names the same group, including each Layers source's own slideshow.
  if (!previousGroup && groupRun.autoGroupId) {
    graph.groups.find(group => group.id === groupRun.autoGroupId).id = groupId;
    groupRun.autoGroupId = groupId;
  }
  graph.runs = [...graph.runs.filter(item => item.id !== runId), run];
  return graph;
}

/**
 * A finished description joins the board as one text node beside its describe node, connected from it. Every replica
 * names it the same way, so concurrent placements cannot create two. Returns null when the run already shows it.
 */
export function placeRunText(before, { runId, nodeId, run: current, author, fields = {}, text }) {
  const id = runOutputId(runId, 0);
  if (terminalRun(current?.status) || current?.outputIds?.includes(id) || before.nodes.some(node => node.id === id)) return null;
  const graph = { ...before, nodes: [...before.nodes], edges: [...before.edges], runs: [...before.runs] };
  const target = graph.nodes.find(node => node.id === nodeId) || { position: { x: 0, y: 0 } };
  const run = { ...(current || { id: runId, nodeId, label: 'Recovered description', ...pageField(nodePage(target, boardPages(graph))) }), by: boardAuthor(current?.by || author), ...fields, status: 'running', outputIds: [] };
  const node = descriptionNode({ id: runId, target, by: run.by }, text);
  node.id = id;
  positionRunOutput(node, graph, run);
  graph.nodes.push(node);
  run.outputIds.push(id); run.count = 1;
  if (samePage(graph, graph.nodes.find(item => item.id === nodeId), node)) graph.edges.push({ id: `${id}-edge`, source: nodeId, target: id });
  graph.runs = [...graph.runs.filter(item => item.id !== runId), run];
  return graph;
}
