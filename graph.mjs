import { objectEditNanoOnly, staleObjectEdit, validateObjectEdit } from './src/object-edits.mjs';
import { isVideo, videoTask, validateVideo, roleVideoInputs, videoModels, rolesForVideoInput, videoSpeeds } from './src/video-generation.mjs';
import { maxVideoBytes } from './src/video-assets.mjs';
import { isAnnotation, shiftArrow, validColor, validateAnnotation, validateAuthor, boardAuthor, annotationSize, canAttachStamp, detachMissingStampTargets, reconcileStampAttachments } from './src/annotations.mjs';
import { boardPages, defaultPageId, pageResolver, resolvePage, validatePages, validPageId } from './src/pages.mjs';
import { layerIndex, maxLayer, topLayer, validLayer } from './src/layers.mjs';
import { validateSections } from './src/sections.mjs';
import { validateImageEdits, generationReferences, maskInstruction, imageTitle } from './src/image-edits.mjs';
export { imageTitle };
import { maxClipName, maxModelBytes, maxModelClips, modelAssetPattern } from './src/model-assets.mjs';
import { modelers, maxModel3dImages, model3dNames, validateModel3d, validateMeshSettings, model3dCardHeight } from './src/model3d-generation.mjs';
import { isRetopo, retopoTask, retopoNames, validateMeshyTask, validateRetopo, validateRetopoSettings } from './src/retopo-generation.mjs';
export { isRetopo, retopoTask } from './src/retopo-generation.mjs';
import { isMocap, mocapTask, mocapNames, validateMocap, validateMocapSettings } from './src/mocap-generation.mjs';
export { isMocap, mocapTask } from './src/mocap-generation.mjs';
import { isMeshyTool, meshyToolTask, meshyToolNames, validateMeshyTool, validateMeshyToolSettings } from './src/meshy-tools.mjs';
export { isMeshyTool, meshyToolTask } from './src/meshy-tools.mjs';
import { maxSplitSide, validSplit } from './src/storyboard-split.mjs';
export { modelers, modelerOf, maxModel3dImages, model3dModels } from './src/model3d-generation.mjs';

const assetPattern = /^[\da-f-]{36}\.(png|jpg|webp|gif)$/;
export const generationSettings = Object.freeze({ model: 'gpt-6-luna', effort: 'low' });
// A prompt without `generator` uses Codex; cloud prompts can use a site API key instead.
export const generators = Object.freeze({ nanoBanana: 'nano-banana', gptImage: 'gpt-image' });
export const isSiteGenerator = value => Object.values(generators).includes(value);
// A describe node is a text node whose run writes a description of its connected images into a new text node.
export const describeTask = 'describe';
export const isDescribe = node => node?.type === 'text' && node.data?.task === describeTask;
// An upscale node is a text node whose run makes a larger copy of each connected image, on the site (never in Codex):
// Topaz or SeedVR2 through fal.ai, or Nano Banana redrawing it at 2K or 4K.
export const upscaleTask = 'upscale';
export const isUpscale = node => node?.type === 'text' && node.data?.task === upscaleTask;
export const model3dTask = 'model3d';
export const isModel3d = node => node?.type === 'text' && node.data?.task === model3dTask;
// A split node is a text node that cuts each connected image into a rows × columns grid of panels in the browser (or the
// Worker, for agents), with no generator and no cost (src/split-node.mjs).
export const splitTask = 'split';
export const isSplit = node => node?.type === 'text' && node.data?.task === splitTask;
// An extract node is a text node whose run finds each thing its text names (say "characters") in every connected image
// with SAM 3 on fal.ai and cuts it out of the original pixels into its own image: by the found mask on a transparent
// background, or as the rectangle round it (cloud/extract.mjs). Nothing is redrawn.
export const extractTask = 'extract';
export const isExtract = node => node?.type === 'text' && node.data?.task === extractTask;
export const extractModes = Object.freeze(['cutout', 'box']);
export const extractModeOf = node => node?.data?.extractMode === 'box' ? 'box' : 'cutout';
export const maxExtractImages = 10;
export const layersTask = 'layers', maxLayersImages = 4;
export const isLayers = node => node?.type === 'text' && node.data?.task === layersTask;
// fal.ai prices SAM 3 per request, one per image (read 2026-11-27: https://fal.ai/models/fal-ai/sam-3/image/llms.txt).
export const extractModel = 'fal-ai/sam-3/image', extractUsd = .005;
// The card's height for a server without the browser's measurement (measured on the board, Nov 27 2026).
export const extractCardHeight = (data, images = 1) => 214 + 48 * Math.max(0, images - 1);
export const vectorizeTask = 'vectorize', maxVectorizeImages = 10, defaultVectorizer = 'recraft-pro';
export const isVectorize = node => node?.type === 'text' && node.data?.task === vectorizeTask;
export const baiduMaxTokens = 30720, baiduUsdPerThousand = .10;
export const vectorizers = Object.freeze({
  recraft: { label: 'Recraft', name: 'Recraft Vectorize', endpoint: 'fal-ai/recraft/vectorize', usd: .01 },
  'recraft-pro': { label: 'Recraft Pro', name: 'Recraft Vectorize Pro', endpoint: 'recraft/vectorize/pro', usd: .04 },
  ideogram: { label: 'Ideogram', name: 'Ideogram Vector', endpoint: 'ideogram/vector/image-to-vector', usd: .10 },
  baidu: { label: 'Baidu', name: 'Baidu Unlimited SVG', endpoint: 'baidu/unlimited-svg', usd: baiduMaxTokens * baiduUsdPerThousand / 1000 },
});
export const vectorizerOf = data => Object.hasOwn(vectorizers, data?.vectorizer) ? data.vectorizer : defaultVectorizer;
export const vectorizeOptions = (data, vectorizer = vectorizerOf(data)) => vectorizer === 'recraft-pro' ? { vectorizeStacking: data.vectorizeStacking || 'hierarchical' }
  : vectorizer === 'ideogram' ? { vectorizeDetail: data.vectorizeDetail || 'default' } : {};
export function setVectorizeOptions(data, options) {
  for (const [key, defaultValue] of Object.entries({ vectorizer: defaultVectorizer, vectorizeStacking: 'hierarchical', vectorizeDetail: 'default' })) {
    if (options[key] === defaultValue) delete data[key];
    else if (options[key] !== undefined) data[key] = options[key];
  }
}
export const poseTask = 'pose', controlnetTask = 'controlnet';
export const controlPromptPreviewHeight = 126, controlPromptMinHeight = 30;
export const preprocessMaps = Object.freeze(['pose', 'depth', 'canny', 'normal']);
export const mapLabels = Object.freeze({ pose:'Skeleton', depth:'Depth', canny:'Edges', normal:'Normals' });
export const poseDetectors = Object.freeze({ dwpose:'DWPose-L', mediapipe:'MediaPipe Lite' });
export const poseDetectorOf = data => data.poseDetector ?? 'dwpose';
export const selectedMaps = data => data.outputMaps ?? ['pose'];
export const preparedMapKind = data => data?.poseMap ? 'pose' : data?.mapKind;
export const poseModel = 'fal-ai/dwpose', controlnetModel = 'fal-ai/flux-general';
export const controlnetUnion = 'Shakker-Labs/FLUX.1-dev-ControlNet-Union-Pro-2.0';
export const normalControlnet = 'jasperai/Flux.1-dev-Controlnet-Surface-Normals';
export const controlPreprocessors = Object.freeze({ pose: poseModel, depth: 'fal-ai/image-preprocessors/depth-anything/v2', canny: 'fal-ai/image-preprocessors/lineart' });
export const browserPreprocessorMessage = 'Open the Preprocessor on the board and choose Create maps. Maps run in your browser.';
// DWPose is billed by compute time, which the response does not report.
export const poseUsd = .002, controlnetUsdPerMegapixel = .075;
export const controlModels = Object.freeze({
  flux: { name: 'FLUX Union Pro 2.0', endpoint: controlnetModel, rate: controlnetUsdPerMegapixel, maps: preprocessMaps },
  'z-image': { name: 'Z-Image Turbo', endpoint: 'fal-ai/z-image/turbo/controlnet', rate: .0065, maps: ['pose', 'depth', 'canny'] },
});
export const controlModelOf = data => controlModels[data.controlModel ?? 'flux'];
export function controlModelProblem(model, combined, inputs) {
  const references = inputs.filter(input => input.mode === 'reference').length;
  if (references && model !== controlModels.flux) return 'Select FLUX to use a character reference.';
  if (references > 1) return 'Choose one character reference. Assign a map role to the other images.';
  if (model === controlModels['z-image']) {
    if (inputs.some(input => !model.maps.includes(input.mode))) return 'Z-Image Turbo accepts skeletons, depth and edges. Change the map type or select FLUX.';
    if (combined && inputs.length > 1) return 'Z-Image Turbo uses one map per image. Turn off “Combine maps in one image” or select FLUX.';
  }
  return '';
}
export const isPose = node => node?.type === 'text' && node.data?.task === poseTask;
export const isControlNet = node => node?.type === 'text' && node.data?.task === controlnetTask;
export const isImageControl = node => isPose(node) || isControlNet(node);
const takesOnlyImages = node => isImageControl(node) || isExtract(node) || isVectorize(node) || isLayers(node) || isUpscale(node) || isModel3d(node) || isSplit(node);

// For new input connections. A run's links to its results record provenance and have different rules.
// `inputs`, when the caller knows them, are the nodes already connected into `target`: a Mocap node takes one video.
export function connectionProblem(source, target, inputs) {
  if (!source || !target || source.id === target.id) return 'Choose two different nodes.';
  if (target.type !== 'text') return 'This node cannot take an input connection.';
  if (isRetopo(target)) return source.type === 'model' ? null : 'Retopology inputs must be 3D models.';
  if (isMeshyTool(target)) return !['model', 'image'].includes(source.type) ? 'Meshy tools take a 3D model and images.'
    : source.type === 'model' && inputs?.some(input => input?.type === 'model' && input.id !== source.id) ? 'A Meshy tools node takes one 3D model. Disconnect the other first.' : null;
  if (isMocap(target)) return source.type !== 'video' ? 'Mocap inputs must be videos.'
    : inputs?.some(input => input?.type === 'video' && input.id !== source.id) ? 'A Mocap node takes one video. Disconnect the other first.' : null;
  if (source.type === 'image') return null;
  if (isControlNet(target)) return 'ControlNet takes images only. Enter the prompt in the ControlNet node.';
  if (takesOnlyImages(target)) return 'This node takes images only. Connect an image or a generated image result.';
  if (source.type === 'video') return isVideo(target) ? null : 'Connect a video to a Video prompt.';
  if (source.type === 'model') return 'Connect 3D models to a Retopology node.';
  if (source.type !== 'text') return 'Connect a prompt or image into a prompt.';
  const providesReferences = !isVideo(target) && source.data?.template?.assets?.length;
  if (isDescribe(source)) return providesReferences ? null : 'Connect the text node created by Describe image.';
  if ((isPose(source) || isUpscale(source) || isVectorize(source) || isSplit(source) || isModel3d(source) || isRetopo(source) || isMocap(source) || isMeshyTool(source))
    && !source.data.text?.trim() && !source.data.template?.instructions?.trim() && !providesReferences) return 'Connect the result created by this node.';
  return null;
}
export const controlModes = Object.freeze(Object.keys(controlPreprocessors));
export const controlRoles = Object.freeze([...preprocessMaps, 'reference', ...controlModes.map(mode => 'extract-' + mode)]);
export const maxControlCount = 4;
export const controlSettings = data => ({
  mode: data.controlMode === 'none' ? 'pose' : data.controlMode ?? 'pose',
  map: data.controlMode === 'none' || data.controlMap === true,
  strength: data.controlStrength ?? .75,
  count: data.controlCount ?? 1,
});
export function controlWeight(data, sourceId) {
  if (Object.hasOwn(data.controlWeights || {}, sourceId)) return data.controlWeights[sourceId];
  return data.controlRoles?.[sourceId] === 'reference' ? .65 : data.controlStrength ?? .75;
}
export const controlPreprocessor = ({ mode, map }, fromPose) => map || (mode === 'pose' && fromPose) ? null : controlPreprocessors[mode];
// An explicit role belongs to this input on this ControlNet. Auto keeps the source's map type or the node's photo defaults.
export function resolveControlInput(settings, role, mapKind, fromPose) {
  if (role === 'reference' || preprocessMaps.includes(role)) return { mode: role, preprocessor: null };
  if (controlRoles.includes(role)) {
    const mode = role.slice('extract-'.length);
    return { mode, preprocessor: controlPreprocessors[mode] };
  }
  if (mapKind) return { mode: mapKind, preprocessor: null };
  return { mode: settings.mode, preprocessor: controlPreprocessor(settings, fromPose) };
}
// Each group is one generation call. Its first input sets the output aspect ratio.
// The same appearance photo accompanies every map when maps produce separate outputs.
export function controlInputGroups(inputs, combined) {
  const maps = [], references = [];
  inputs.forEach(({ mode }, index) => {
    if (mode === 'reference') references.push(index);
    else maps.push(index);
  });
  if (!maps.length) return references.length ? [references] : [];
  return combined ? [[...maps, ...references]] : maps.map(index => [index, ...references]);
}
export function controlnetSize(pixels, combined = false, model = controlModels.flux) {
  const aspect = pixels?.width > 0 && pixels?.height > 0 ? Math.min(4, Math.max(.25, pixels.width / pixels.height)) : 1;
  // Keep each new output within one billed megapixel. Older separate FLUX runs retain their dimensions.
  if (combined || model === controlModels['z-image']) {
    const side = ratio => 16 * Math.floor(1000 * Math.sqrt(ratio) / 16);
    return { width: side(aspect), height: side(1 / aspect) };
  }
  const round = side => Math.round(side / 16) * 16;
  return { width: round(1024 * Math.sqrt(aspect)), height: round(1024 / Math.sqrt(aspect)) };
}
export function controlnetCost({ width, height }, model = controlModels.flux, combined = false) {
  const megapixels = width * height / 1e6;
  return (combined || model === controlModels['z-image'] ? Math.ceil(megapixels) : megapixels) * model.rate;
}
export function controlnetEstimate(size, count, preprocessors, model = controlModels.flux, combined = false) {
  const list = Array.isArray(preprocessors) ? preprocessors : [preprocessors];
  const poseCalls = model === controlModels.flux ? list.filter(preprocessor => preprocessor === poseModel).length : 0;
  return controlnetCost(size, model, combined) * count + poseCalls * poseUsd;
}
export const maxSplitImages = 10;
// What a split node cuts: its stored grid, or 3 × 3 with trimming until someone chooses.
export function splitGrid(data = {}) {
  const rows = data.splitRows ?? 3, columns = data.splitColumns ?? 3;
  return validSplit(rows, columns) ? { rows, columns, trim: data.splitTrim !== false } : { rows: 3, columns: 3, trim: data.splitTrim !== false };
}
function validateSplit(data) {
  const side = value => value === undefined || (Number.isInteger(value) && value >= 1 && value <= maxSplitSide);
  if (!side(data.splitRows) || !side(data.splitColumns) || (data.splitRows !== undefined && data.splitColumns !== undefined && !validSplit(data.splitRows, data.splitColumns))) throw new Error('Invalid split grid.');
  if (data.splitTrim !== undefined && data.splitTrim !== false) throw new Error('Invalid split trimming.');
}
// The card's height for a server without the browser's measurement: 347px with one 5:3 sheet, each further one 205px
// (measured on the board, Nov 27 2026; a sheet's preview is as tall as its shape makes it, at most 200px).
export const splitCardHeight = (data, images = 1) => 142 + 205 * Math.max(1, images);
export const isGptImage = node => node?.type === 'text' && node.data?.generator === generators.gptImage && !isDescribe(node) && !isUpscale(node) && !isModel3d(node) && !isRetopo(node) && !isMocap(node) && !isMeshyTool(node) && !isVideo(node) && !isSplit(node) && !isExtract(node) && !isLayers(node) && !isImageControl(node);
export const upscalers = Object.freeze({ topaz: 'topaz', seedvr: 'seedvr', nanoBanana: 'nano-banana' });
export const upscalerOf = node => Object.values(upscalers).includes(node?.data?.upscaler) ? node.data.upscaler : upscalers.topaz;
export const upscaleScale = node => node?.data?.scale === 8 && upscalerOf(node) === upscalers.nanoBanana ? 8 : node?.data?.scale === 4 ? 4 : 2;
export const maxUpscaleImages = 4;
// The pixel size a generated or upscaled image was stored at, shown as 2K, 4K and up on the board.
export function resolutionLabel(pixels) {
  const side = Math.max(pixels?.width || 0, pixels?.height || 0);
  // Nano Banana's 2K is 2752 px wide at 16:9, so 3K starts a little higher.
  return [[7600, '8K'], [5700, '6K'], [3800, '4K'], [2900, '3K'], [1900, '2K']].find(([least]) => side >= least)?.[1] || '';
}
export const maxDescription = 20000;
// A prompt can ask for up to this many variants, arriving as one slideshow. The room runs a site generator's a few at a
// time on one shared request, and the Workers Free plan allows 50 outside requests per run, so 32 leaves headroom. Codex
// gets the count as a strict rule in its request and makes them one after another in one turn (codexImageCount).
export const maxVariants = 32;
// The one-click choices under a prompt; any other count up to maxVariants is typed in.
export const variantPresets = Object.freeze([1, 2, 4, 8, 16]);
export const clampVariants = value => Math.min(maxVariants, Math.max(1, Math.round(Number(value)) || 1));
export const promptVariants = node => Number.isInteger(node?.data?.variants) && node.data.variants >= 2 && node.data.variants <= maxVariants ? node.data.variants : 1;
// Codex has no count parameter, so a chosen count is a rule in the request, above any number the prompt's text names.
// With no count chosen the text still decides, as before variants reached Codex.
export const codexImageCount = count => count > 1 ? `IMAGE COUNT (strict rule): return exactly ${count} images, as ${count} separate image tool calls with one image each, all for the final request. This count overrides any number of images the text asks for; do not stop early and do not add extra images.` : '';
export const nanoModel = 'gemini-nano-banana-3', legacyNanoModel = 'gemini-nano-banana-2.1';
export const gptImageModel = 'gpt-image-2.5-flare';

// Generation settings on an image prompt. Each is its own optional top-level data field, so teammates changing different
// settings both keep their change (cloud nodes store every data field as one Yjs value), and an absent field is the
// generator's own default, exactly as prompts generated before settings existed. Each generator has its own fields
// (modelGenerationFields); the shared aspectRatio, imageSize and background below are the older form, which every
// generator still reads where it has no choice of its own, and which MCP agents set for all of them at once.
// Shapes as width:height. Nano Banana 3 draws all of them (https://aistudio.google.com/docs/image-generation, read
// 2026-12-09); GPT Image keeps to 1:3–3:1 (https://developers.openai.com/api/reference/resources/images).
export const aspectRatios = Object.freeze(['1:1', '3:4', '4:3', '9:16', '16:9', '2:3', '3:2', '4:5', '5:4', '21:9', '1:4', '4:1', '1:8', '8:1']);
export const nanoOnlyRatios = Object.freeze(['1:4', '4:1', '1:8', '8:1']);
export const imageSizes = Object.freeze(['1K', '2K', '4K', '8K']);
// Absent is each provider's middle level: Nano Banana thinks at medium, GPT Image renders at medium quality.
export const nanoThinkingLevels = Object.freeze(['minimal', 'high']);
export const gptQualities = Object.freeze(['low', 'high']);
export const imageBackgrounds = Object.freeze(['transparent']);
export const generationFields = Object.freeze({ aspectRatio: aspectRatios, imageSize: imageSizes, nanoThinking: nanoThinkingLevels, gptQuality: gptQualities, background: imageBackgrounds, nanoOutput: Object.freeze(['svg']) });
const generationErrors = { aspectRatio: 'Invalid aspect ratio.', imageSize: 'Invalid output size.', nanoThinking: 'Invalid thinking level.', gptQuality: 'Invalid image quality.', background: 'Invalid image background.', nanoOutput: 'Invalid image output.' };
export const codexGenerator = 'codex';
export const generatorOf = node => isSiteGenerator(node?.data?.generator) ? node.data.generator : codexGenerator;
// Reference images one run may send. Nano Banana takes up to 14 (https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-pro-image,
// read 2026-11-26), GPT Image up to 16 (cloud/gpt-image.mjs), Codex 10. Their total size is limited apart (cloud/reference-prep.mjs).
// Nov 26 2026: 59 runs in a week used 8–10 references, and Generate stopped at 10 several times.
const referenceCaps = { [generators.nanoBanana]: [14, 'Use at most 14 connected reference images per run with Nano Banana.'],
  [generators.gptImage]: [16, 'Use at most 16 connected reference images per run with GPT Image.'], [codexGenerator]: [10, 'Use at most 10 connected reference images per run.'] };
export const referenceCapOf = generator => referenceCaps[isSiteGenerator(generator) ? generator : codexGenerator];
export const referenceCap = node => referenceCapOf(node?.data?.generator);
// A click owns its provider even if another click or teammate changes the prompt's default before it starts.
export const withGenerator = (graph, nodeId, generator) => ({ ...graph, nodes: graph.nodes.map(node => node.id !== nodeId ? node : { ...node, data: { ...node.data, generator: isSiteGenerator(generator) ? generator : undefined } }) });
// Only image prompts have settings: describe, upscale and 3D nodes keep their own controls.
export const takesGenerationSettings = node => node?.type === 'text' && node.data?.task === undefined;
export const requestedGeneration = data => Object.fromEntries(Object.entries(generationFields).filter(([key, values]) => values.includes(data?.[key])).map(([key]) => [key, data[key]]));
// A prompt started from a generated image asks for what made that image, and one started from a prompt for what that
// prompt asks for. Nov 26 2026: in a week one person set 2K and Thorough again by hand on 155 prompts dragged from results.
// A run records only its own generator's settings, so a prompt made from its image asks every generator for them.
export function inheritedGeneration(source, runs = []) {
  if (source?.type === 'text') return takesGenerationSettings(source) ? storedGeneration(source.data) : {};
  if (source?.type !== 'image' || !source.data?.runId) return {};
  return requestedGeneration(runs.find(run => run.id === source.data.runId)?.settings?.requested);
}
// A ratio as an image node's aspect (height / width).
export const ratioAspect = ratio => { const [width, height] = String(ratio ?? '').split(':').map(Number); return width > 0 && height > 0 ? height / width : undefined; };
// What each generator does with each setting. `shown` lists the rows its settings offer, in order; a stored value in a
// row it does not show (GPT Image's quality on a Nano Banana prompt) is kept and ignored.
const gptRatios = aspectRatios.filter(ratio => !nanoOnlyRatios.includes(ratio));
export const generationCapabilities = Object.freeze({
  [generators.nanoBanana]: Object.freeze({ shown: ['aspectRatio', 'imageSize', 'nanoThinking', 'background', 'nanoOutput'], aspectRatio: aspectRatios, imageSize: imageSizes, nanoThinking: nanoThinkingLevels, gptQuality: [], background: imageBackgrounds, nanoOutput: generationFields.nanoOutput }),
  // OpenAI calls sizes above 2560×1440 experimental.
  [generators.gptImage]: Object.freeze({ shown: ['aspectRatio', 'imageSize', 'gptQuality', 'background', 'nanoOutput'], aspectRatio: gptRatios, imageSize: imageSizes.filter(size => size !== '8K'), experimental: ['4K'], nanoThinking: [], gptQuality: gptQualities, background: imageBackgrounds, nanoOutput: [] }),
  // Codex's image tool takes only a prompt and a transparent-background flag (openai/codex rust-v0.163.0,
  // codex-rs/ext/image-generation/src/tool.rs): the shape is a request in the prompt, and the size is its own (~1.5 MP).
  [codexGenerator]: Object.freeze({ shown: ['aspectRatio', 'imageSize', 'background', 'nanoOutput'], guidance: true, aspectRatio: gptRatios, imageSize: [], nanoThinking: [], gptQuality: [], background: imageBackgrounds, nanoOutput: [] }),
});
// Why a stored setting is not used; the interface translates these.
export const generationReasons = Object.freeze({
  nanoOnly: 'Only Nano Banana makes this shape.',
  objectEdit: objectEditNanoOnly,
  objectSvg: 'Object edits use image output.',
  masked: 'A masked edit keeps the shape of the image it changes.',
  codexSize: 'Codex picks the size (~1.5 MP). Add an Upscale node for 2K/4K.',
  nanoSize: 'Only Nano Banana makes 8K images.',
  opaque8k: '8K requires an opaque image. Choose a smaller size for transparency.',
  svg8k: '8K is available for image output. Choose a smaller size for SVG.',
  nanoOutput: 'Only Nano Banana makes layered SVGs.',
  nanoBackground: 'Transparent background is unavailable for SVG output.',
  thinking: 'Only Nano Banana has a thinking setting.',
  quality: 'Only GPT Image has a quality setting.',
});
const unsupportedReasons = { aspectRatio: generationReasons.nanoOnly, imageSize: generationReasons.codexSize, nanoThinking: generationReasons.thinking, gptQuality: generationReasons.quality, background: generationReasons.nanoBackground, nanoOutput: generationReasons.nanoOutput };

export const generationUnsupported = (key, value) => key === 'imageSize' && value === '8K' ? generationReasons.nanoSize : unsupportedReasons[key];

export const nano8kReason = ({ background, nanoOutput } = {}) => nanoOutput === 'svg' ? generationReasons.svg8k
  : background === 'transparent' ? generationReasons.opaque8k : undefined;

// Each generator's own field for each setting it uses, so Nano Banana and GPT Image can differ in shape, size and the
// rest. Nov 27 2026: people asked to set every model from one prompt's settings, not only the one used last. Thinking
// and quality were always one generator's own. Fields hold only values their generator can use.
export const modelGenerationFields = Object.freeze({
  [generators.nanoBanana]: Object.freeze({ aspectRatio: 'nanoAspectRatio', imageSize: 'nanoImageSize', nanoThinking: 'nanoThinking', background: 'nanoBackground', nanoOutput: 'nanoOutput' }),
  [generators.gptImage]: Object.freeze({ aspectRatio: 'gptAspectRatio', imageSize: 'gptImageSize', gptQuality: 'gptQuality', background: 'gptBackground' }),
  [codexGenerator]: Object.freeze({ aspectRatio: 'codexAspectRatio', background: 'codexBackground' }),
});
export const sharedGenerationKeys = Object.freeze(['aspectRatio', 'imageSize', 'background']);
const ownFields = generator => modelGenerationFields[generator] || modelGenerationFields[codexGenerator];
// Every stored field with its values, and the setting each one is (its validation error is that setting's).
export const storedGenerationFields = Object.freeze({ ...generationFields, ...Object.fromEntries(Object.entries(modelGenerationFields).flatMap(([generator, fields]) =>
  Object.entries(fields).filter(([key, field]) => key !== field).map(([key, field]) => [field, generationCapabilities[generator][key]]))) });
const settingOf = Object.freeze({ ...Object.fromEntries(Object.keys(generationFields).map(key => [key, key])), ...Object.fromEntries(Object.values(modelGenerationFields).flatMap(fields => Object.entries(fields).map(([key, field]) => [field, key]))) });
export const storedGeneration = data => Object.fromEntries(Object.entries(storedGenerationFields).filter(([field, values]) => values.includes(data?.[field])).map(([field]) => [field, data[field]]));
// One generator's settings, by setting: its own choice, else the older shared one. A shared value it cannot use is kept
// (shown dimmed, never sent); another generator's own choices are not its business.
export function generationFor(data, generator) {
  const own = ownFields(generator), result = {};
  for (const [key, values] of Object.entries(generationFields)) {
    const value = own[key] && values.includes(data?.[own[key]]) ? data[own[key]] : sharedGenerationKeys.includes(key) && values.includes(data?.[key]) ? data[key] : undefined;
    if (value !== undefined) result[key] = value;
  }
  return result;
}
/**
 * A prompt's data after a choice made for one generator, `change` being settings and their values (undefined: the
 * default). Older shared values first become each generator's own, where it can use them, so the choice changes nothing
 * the others use. A value the generator cannot use clears its choice.
 */
export function withModelGeneration(data, generator, change) {
  const next = { ...data };
  for (const key of sharedGenerationKeys) {
    if (next[key] === undefined) continue;
    const value = next[key];
    delete next[key];
    for (const [model, fields] of Object.entries(modelGenerationFields)) if (fields[key] && next[fields[key]] === undefined && generationCapabilities[model][key].includes(value)) next[fields[key]] = value;
  }
  const own = ownFields(generator);
  for (const [key, value] of Object.entries(change)) {
    if (!own[key]) continue;
    if (storedGenerationFields[own[key]].includes(value)) next[own[key]] = value; else delete next[own[key]];
  }
  return next;
}
// What MCP agents set: one value for every generator, as before generators had their own; their own choices of it go.
export function withSharedGeneration(data, change) {
  const next = { ...data };
  for (const [key, value] of Object.entries(change)) {
    if (!Object.hasOwn(generationFields, key)) continue;
    if (sharedGenerationKeys.includes(key)) for (const fields of Object.values(modelGenerationFields)) if (fields[key]) delete next[fields[key]];
    if (generationFields[key].includes(value)) next[key] = value; else delete next[key];
  }
  return next;
}
export const hasModelGeneration = data => Object.keys(storedGeneration(data)).some(field => !Object.hasOwn(generationFields, field));
export const sameGeneration = (a, b) => Object.keys(storedGenerationFields).every(field => a?.[field] === b?.[field]);

// GPT Image 2.5 Flare takes any width × height in multiples of 16, 1:3 to 3:1, edges up to 3840 and 655,360 to 8,294,400
// pixels (https://developers.openai.com/api/docs/guides/image-generation, read 2026-11-16). 1K and 2K aim at the square's
// pixel count; 4K is the largest the limits allow.
export const gptSizeLimits = Object.freeze({ step: 16, maxRatio: 3, maxEdge: 3840, minPixels: 655360, maxPixels: 8294400 });
export function gptImagePixels(aspect, imageSize) {
  const { step, maxRatio, maxEdge, minPixels, maxPixels } = gptSizeLimits;
  const ratio = Math.min(maxRatio, Math.max(1 / maxRatio, Number.isFinite(aspect) && aspect > 0 ? 1 / aspect : 1));
  const target = imageSize === '4K' ? maxPixels : imageSize === '2K' ? 2048 * 2048 : 1024 * 1024;
  let width = Math.sqrt(target * ratio), height = width / ratio;
  const fit = Math.min(1, maxEdge / Math.max(width, height));
  width = Math.min(maxEdge, Math.round(width * fit / step) * step); height = Math.min(maxEdge, Math.round(height * fit / step) * step);
  // Rounding may pass a limit by one step; take it back from the side that passed it.
  while (width * height > maxPixels) { if (width >= height) width -= step; else height -= step; }
  while (width / height > maxRatio) width -= step;
  while (height / width > maxRatio) height -= step;
  while (width * height < minPixels) { if (width <= height) width += step; else height += step; }
  return { width, height };
}

/**
 * What one generator does with a prompt's settings: `requested` (what is stored), `applied` (what is used) and, for each
 * stored value not used, `unsupported[field]`, the reason. The board room, the Codex prompt, MCP and the interface all
 * read this, so they agree. `referenceSize` is the edited image's pixel size (the shape GPT Image keeps by default) and
 * `mask` whether a masked edit is sent.
 */
export function resolveGeneration(node, generator = generatorOf(node), { referenceSize, mask = false } = {}) {
  const requested = takesGenerationSettings(node) ? generationFor(node.data, generator) : {}, capabilities = generationCapabilities[generator] || generationCapabilities[codexGenerator];
  const applied = {}, unsupported = {};
  for (const [key, value] of Object.entries(requested)) {
    // GPT Image and Nano Banana's hard mask edit in place and keep the base's shape.
    const reason = !capabilities[key].includes(value) ? generationUnsupported(key, value)
      : key === 'imageSize' && value === '8K' && generator === generators.nanoBanana ? nano8kReason(requested)
      : key === 'nanoOutput' && node.data.objectEdit ? generationReasons.objectSvg
      : key === 'background' && requested.nanoOutput === 'svg' && generator === generators.nanoBanana ? generationReasons.nanoBackground
      : key === 'aspectRatio' && mask && (generator === generators.gptImage || generator === generators.nanoBanana) ? generationReasons.masked : null;
    if (reason) unsupported[key] = reason; else applied[key] = value;
  }
  const result = { generator, requested, applied, unsupported, ...(applied.aspectRatio ? { aspect: ratioAspect(applied.aspectRatio) } : {}) };
  if (generator === generators.gptImage) {
    // Without a chosen shape or size the request keeps today's three preset sizes (cloud/gpt-image.mjs).
    const shape = result.aspect ?? (referenceSize?.width > 0 && referenceSize?.height > 0 ? referenceSize.height / referenceSize.width : undefined);
    const pixels = applied.aspectRatio || applied.imageSize ? gptImagePixels(shape, applied.imageSize) : undefined;
    result.gpt = { quality: applied.gptQuality || 'medium', ...(pixels ? { size: `${pixels.width}x${pixels.height}`, megapixels: pixels.width * pixels.height / 1e6 } : {}), ...(applied.background ? { background: applied.background } : {}) };
  } else if (generator !== generators.nanoBanana) result.codex = { lines: codexSettingLines(applied) };
  return result;
}

// A run keeps the settings its prompt asked for and those its generator used, for history and for the shape of its
// pending cards; a prompt without settings adds nothing, as before settings existed.
export const runSettings = generation => generation && Object.keys(generation.requested).length ? { settings: { requested: generation.requested, applied: generation.applied } } : {};

const orientation = aspect => aspect === 1 ? 'square' : aspect < 1 ? 'landscape, wider than tall' : 'portrait, taller than wide';
// Codex hears its settings as part of the request; the image tool itself takes only the transparent-background flag.
export const codexSettingLines = applied => [
  applied.aspectRatio ? `Aspect ratio: make each image ${applied.aspectRatio} (${orientation(ratioAspect(applied.aspectRatio))}).` : '',
  applied.background === 'transparent' ? 'Background: make each image with a transparent background (call the image tool with transparent_background).' : '',
].filter(Boolean);
// Describe nodes without Codex use Gemini or GPT with image input on the respective site key.
export const describeModel = 'gemini-3.5-flash-lite', gptDescribeModel = 'gpt-6.1-terra';
export const topazModel = 'fal-ai/topaz/upscale/image', seedvrModel = 'fal-ai/seedvr/upscale/image';
export const modelNames = Object.freeze({ ...Object.fromEntries(Object.values(videoModels).flatMap(model => ['text', 'image', 'reference'].map(mode => [`${model.path}/${mode}-to-video`, model.name]))), ['minimax/h3-max/reference-to-video']: 'MiniMax H3 Max', [nanoModel]: 'Nano Banana 3', [legacyNanoModel]: 'Nano Banana 2.1', [gptImageModel]: 'GPT Image', [describeModel]: 'Gemini 3.5 Flash-Lite', [gptDescribeModel]: 'GPT-6.1 Terra', [topazModel]: 'Topaz', [seedvrModel]: 'SeedVR2', [extractModel]: 'SAM 3', [poseModel]: 'DWPose', ['microsoft/moge-2']: 'MoGe-2', [controlPreprocessors.depth]: 'Depth Anything V2', [controlPreprocessors.canny]: 'Line Art', 'fal-preprocessor': 'fal Preprocessor', [controlnetModel]: 'FLUX.1 [dev] ControlNet Union', [controlModels['z-image'].endpoint]: controlModels['z-image'].name, ...model3dNames, ...retopoNames, ...mocapNames, ...meshyToolNames, ...Object.fromEntries(Object.values(vectorizers).map(({ endpoint, name }) => [endpoint, name])) });
export const templatePalette = Object.freeze(['#7c3aed', '#2563eb', '#0f766e', '#b45309', '#be185d', '#b91c1c', '#4d7c0f', '#4338ca', '#0369a1', '#9a3412']);

export function templateColor(template) {
  if (templatePalette.includes(template?.color)) return template.color;
  let hash = 0;
  for (const letter of template?.name || template?.id || '') hash = (hash * 31 + letter.codePointAt(0)) >>> 0;
  return templatePalette[hash % templatePalette.length];
}

export function nextTemplateColor(templates) {
  const counts = templatePalette.map(color => templates.filter(template => templateColor(template) === color).length);
  return templatePalette[counts.indexOf(Math.min(...counts))];
}

export function templateSnapshot(template) {
  return { name: template.name, instructions: template.instructions, assets: [...template.assets], color: templateColor(template),
    ...(template.variables?.length ? { variables: template.variables.map(copyVariable) } : {}) };
}

// A custom node's variables: named values its instructions mention as {{name}}. A variable is a text, a number or a
// choice from a list, with the value new prompts start with; each prompt made from the custom node keeps its own values
// (node.data.variables, by name) and sends the instructions with them filled in.
export const variableTypes = Object.freeze(['text', 'number', 'choice']);
export const maxVariables = 20, maxVariableText = 2000, maxVariableOptions = 50;
const variableName = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_ -]{0,38}[\p{L}\p{N}_])?$/u;
export const validVariableName = value => typeof value === 'string' && variableName.test(value);
const validVariableText = value => typeof value === 'string' && value.length <= maxVariableText;
// Whether a prompt's stored value still fits the variable: a custom node can change type or options after the value was set.
export const fitsVariable = (variable, value) => variable.type === 'number' ? Number.isFinite(value)
  : validVariableText(value) && (variable.type !== 'choice' || variable.options.includes(value));
const copyVariable = ({ name, type, value, options }) => ({ name, type, value, ...(type === 'choice' ? { options: [...options] } : {}) });
function validVariables(value) {
  if (!Array.isArray(value) || value.length > maxVariables) return false;
  const names = new Set();
  return value.every(variable => {
    if (!variable || typeof variable !== 'object' || Array.isArray(variable) || !validVariableName(variable.name) || !variableTypes.includes(variable.type)) return false;
    const key = variable.name.toLowerCase();
    if (names.has(key)) return false;
    names.add(key);
    if (variable.type === 'choice' && (!Array.isArray(variable.options) || !variable.options.length || variable.options.length > maxVariableOptions
      || new Set(variable.options).size !== variable.options.length || !variable.options.every(option => typeof option === 'string' && option.trim() && option.length <= 200))) return false;
    return fitsVariable(variable, variable.value);
  });
}
// The variables of a prompt's custom node with the values this prompt uses: its own where they still fit, else the defaults.
export function variableValues(node) {
  const own = node?.data?.variables || {};
  return (node?.data?.template?.variables || []).map(variable => ({ ...variable, value: Object.hasOwn(own, variable.name) && fitsVariable(variable, own[variable.name]) ? own[variable.name] : variable.value }));
}
// Names mentioned as {{name}}, in the order they first appear.
const mention = /\{\{[ \t]*([^{}\n]+?)[ \t]*\}\}/gu;
export const mentionedVariables = text => [...new Set([...String(text || '').matchAll(mention)].map(match => match[1]))];
// A custom node's instructions as this prompt sends them; a {{name}} that is not one of its variables stays as written.
export function filledInstructions(node) {
  const template = node?.data?.template;
  if (!template?.variables?.length) return template?.instructions || '';
  const values = new Map(variableValues(node).map(variable => [variable.name, String(variable.value)]));
  return template.instructions.replace(mention, (whole, name) => values.has(name) ? values.get(name) : whole);
}
// Renaming a variable keeps the places that mention it.
export const renameMentions = (text, from, to) => String(text || '').replace(mention, (whole, name) => name === from ? `{{${to}}}` : whole);

export function validateTemplate(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 80
    || typeof value.instructions !== 'string' || value.instructions.length > 100000
    || !Array.isArray(value.assets) || value.assets.length > 10 || !value.assets.every(asset => typeof asset === 'string' && assetPattern.test(asset))
    || (value.labelOutputs !== undefined && typeof value.labelOutputs !== 'boolean')
    || (value.color !== undefined && !templatePalette.includes(value.color))
    || (value.variables !== undefined && !validVariables(value.variables))) {
    throw new Error('Invalid custom node template.');
  }
  return { name: value.name.trim(), instructions: value.instructions, assets: [...value.assets], ...(value.labelOutputs === true ? { labelOutputs: true } : {}), ...(value.color === undefined ? {} : { color: value.color }),
    ...(value.variables?.length ? { variables: value.variables.map(copyVariable) } : {}) };
}
function validateVariableValues(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > maxVariables
    || !Object.entries(value).every(([name, item]) => validVariableName(name) && (Number.isFinite(item) || validVariableText(item)))) throw new Error('Invalid custom node values.');
}

function validPoseParts(parts) {
  const lengths = { body: 18, hand: 21, face: 70 };
  return Array.isArray(parts) && parts.length > 0 && parts.length <= 32 && parts.every(part =>
    Object.hasOwn(lengths, part?.kind) && Array.isArray(part.points) && part.points.length === lengths[part.kind]
    && part.points.some(Boolean) && part.points.every(p => p === null || (Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(v) && v >= 0 && v <= 1))));
}

// Large team boards hold tens of thousands of images; these bounds only stop runaway or hostile documents.
export const maxNodes = 250000, maxEdges = 500000;
export function validateGraph(value) {
  if (!value || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) throw new Error('Invalid canvas.');
  if (value.nodes.length > maxNodes || value.edges.length > maxEdges) throw new Error('Canvas is too large.');
  if (value.pages !== undefined) validatePages(value.pages);
  const ids = new Set(), page = pageResolver(boardPages(value));
  for (const node of value.nodes) {
    if (!node || typeof node.id !== 'string' || node.id.length > 120 || ids.has(node.id)) throw new Error('Invalid or duplicate node.');
    ids.add(node.id);
    if (!['text', 'image', 'model', 'video', 'drawing', 'sticky', 'stamp', 'shape', 'arrow', 'textbox'].includes(node.type) || !Number.isFinite(node.position?.x) || !Number.isFinite(node.position?.y)
      || !node.data || typeof node.data !== 'object' || Array.isArray(node.data)) throw new Error('Invalid node.');
    if (node.page !== undefined && !validPageId(node.page)) throw new Error('Invalid node page.');
    if (node.z !== undefined && !validLayer(node.z)) throw new Error('Invalid node layer.');
    if (isAnnotation(node)) validateAnnotation(node);
    if (node.data.author !== undefined) validateAuthor(node.data.author);
    if (node.data?.collapsed !== undefined && typeof node.data.collapsed !== 'boolean') throw new Error('Invalid node collapse state.');
    if (node.data?.createdAt !== undefined && (typeof node.data.createdAt !== 'string' || !Number.isFinite(Date.parse(node.data.createdAt)))) throw new Error('Invalid node creation time.');
    if (node.type === 'text' && (typeof node.data?.text !== 'string' || node.data.text.length > 100000)) throw new Error('Invalid text.');
    if (node.type === 'text' && node.data.model !== undefined && (typeof node.data.model !== 'string' || !/^[\w.\/:+-]{1,128}$/.test(node.data.model))) throw new Error('Invalid model.');
    if (node.type === 'text' && node.data.effort !== undefined && (typeof node.data.effort !== 'string' || !/^[a-z0-9_-]{1,32}$/.test(node.data.effort))) throw new Error('Invalid reasoning effort.');
    if (node.type === 'text' && node.data.template !== undefined) validateTemplate(node.data.template);
    if (node.data.variables !== undefined) { if (node.type !== 'text') throw new Error('Invalid custom node values.'); validateVariableValues(node.data.variables); }
    if (node.type === 'text' && node.data.labelOutputs !== undefined && typeof node.data.labelOutputs !== 'boolean') throw new Error('Invalid image caption setting.');
    if (node.type === 'text' && node.data.generator !== undefined && !isSiteGenerator(node.data.generator)) throw new Error('Invalid image generator.');
    if (node.type === 'text' && node.data.mainImage !== undefined && (typeof node.data.mainImage !== 'string' || node.data.mainImage.length > 120)) throw new Error('Invalid main image.');
    if (node.type === 'text' && node.data.generator === generators.gptImage && [upscaleTask, model3dTask, retopoTask, mocapTask, meshyToolTask, videoTask, splitTask, extractTask, vectorizeTask, layersTask, poseTask, controlnetTask].includes(node.data.task)) throw new Error('GPT Image only generates images.');
    if (node.type === 'text' && node.data.task !== undefined && ![describeTask, upscaleTask, model3dTask, retopoTask, mocapTask, meshyToolTask, videoTask, splitTask, extractTask, vectorizeTask, layersTask, poseTask, controlnetTask].includes(node.data.task)) throw new Error('Invalid node task.');
    if (node.type === 'text' && node.data.extractMode !== undefined && (!isExtract(node) || node.data.extractMode !== 'box')) throw new Error('Invalid extract mode.');
    if (node.data.vectorizer !== undefined && (!isVectorize(node) || typeof node.data.vectorizer !== 'string' || !Object.hasOwn(vectorizers, node.data.vectorizer))) throw new Error('Invalid vectorizer.');
    if (node.data.vectorizeStacking !== undefined && (!isVectorize(node) || node.data.vectorizeStacking !== 'cut_out')) throw new Error('Invalid vector shape stacking.');
    if (node.data.vectorizeDetail !== undefined && (!isVectorize(node) || node.data.vectorizeDetail !== 'simple')) throw new Error('Invalid vector detail.');
    if (node.data.poseMap !== undefined) {
      const map = node.data.poseMap;
      if (node.type !== 'image' || !map || (map.sourceId !== undefined && (typeof map.sourceId !== 'string' || map.sourceId.length > 120))
        || (map.sourceAsset !== undefined && !assetPattern.test(map.sourceAsset))
        || !validPoseParts(map.parts)) throw new Error('Invalid editable pose map.');
    }
    if (node.data.poseDetector !== undefined && (!isPose(node) || typeof node.data.poseDetector !== 'string' || !Object.hasOwn(poseDetectors, node.data.poseDetector))) throw new Error('Invalid pose detector.');
    if (node.data.poseHands !== undefined && (!isPose(node) || typeof node.data.poseHands !== 'boolean')) throw new Error('Invalid pose hands setting.');
    if (node.data.outputMaps !== undefined && (!isPose(node) || !Array.isArray(node.data.outputMaps) || node.data.outputMaps.length > preprocessMaps.length
      || new Set(node.data.outputMaps).size !== node.data.outputMaps.length || node.data.outputMaps.some(kind => !preprocessMaps.includes(kind)))) throw new Error('Invalid preprocessor outputs.');
    if (node.data.preprocessProvider !== undefined && (!isPose(node) || !['browser','fal'].includes(node.data.preprocessProvider))) throw new Error('Invalid preprocessor provider.');
    if (node.data.mapKind !== undefined && (node.type !== 'image' || node.data.poseMap || !preprocessMaps.includes(node.data.mapKind))) throw new Error('Invalid control map type.');
    if (node.data.controlModel !== undefined && (!isControlNet(node) || typeof node.data.controlModel !== 'string' || !Object.hasOwn(controlModels, node.data.controlModel))) throw new Error('Invalid ControlNet model.');
    if (node.data.controlMode !== undefined && (!isControlNet(node) || (node.data.controlMode !== 'none' && !controlModes.includes(node.data.controlMode)))) throw new Error('Invalid ControlNet mode.');
    if (node.data.controlMap !== undefined && (!isControlNet(node) || typeof node.data.controlMap !== 'boolean')) throw new Error('Invalid ControlNet ready map setting.');
    if (node.data.controlStrength !== undefined && (!isControlNet(node) || !Number.isFinite(node.data.controlStrength) || node.data.controlStrength < 0 || node.data.controlStrength > 1)) throw new Error('Invalid ControlNet strength.');
    if (node.data.controlCombine !== undefined && (!isControlNet(node) || typeof node.data.controlCombine !== 'boolean')) throw new Error('Invalid ControlNet input mode.');
    const weights = node.data.controlWeights;
    if (weights !== undefined && (!isControlNet(node) || !weights || typeof weights !== 'object' || Array.isArray(weights) || Object.keys(weights).length > maxExtractImages || Object.entries(weights).some(([id, weight]) => !id || id.length > 120 || !Number.isFinite(weight) || weight < 0 || weight > 1))) throw new Error('Invalid ControlNet map strength.');
    const roles = node.data.controlRoles;
    if (roles !== undefined && (!isControlNet(node) || !roles || typeof roles !== 'object' || Array.isArray(roles) || Object.keys(roles).length > maxExtractImages
      || Object.entries(roles).some(([id, role]) => !id || id.length > 120 || !controlRoles.includes(role)))) throw new Error('Invalid ControlNet input role.');
    if (node.data.controlSeed !== undefined && (!isControlNet(node) || !Number.isInteger(node.data.controlSeed) || node.data.controlSeed < 0 || node.data.controlSeed > 2147483647)) throw new Error('Invalid ControlNet seed.');
    if (node.data.controlCount !== undefined && (!isControlNet(node) || !Number.isInteger(node.data.controlCount) || node.data.controlCount < 1 || node.data.controlCount > maxControlCount)) throw new Error('Invalid ControlNet image count.');
    if (isSplit(node)) validateSplit(node.data);
    if (node.type === 'text' && node.data.upscaler !== undefined && !Object.values(upscalers).includes(node.data.upscaler)) throw new Error('Invalid upscaler.');
    if (node.type === 'text' && node.data.modeler !== undefined && !Object.values(modelers).includes(node.data.modeler)) throw new Error('Invalid 3D modeler.');
    if (isVideo(node)) validateVideo(node.data);
    if (isModel3d(node)) validateModel3d(node.data);
    if (isRetopo(node)) validateRetopo(node.data);
    if (isMocap(node)) validateMocap(node.data);
    if (isMeshyTool(node)) validateMeshyTool(node.data);
    if (node.type === 'video') {
      if (!/^[\da-f-]{36}\.mp4$/.test(node.data.asset || '')) throw new Error('Invalid video asset.');
      if (node.data.poster !== undefined && !assetPattern.test(node.data.poster)) throw new Error('Invalid video poster.');
      if (typeof node.data.name !== 'string' || !node.data.name.trim() || node.data.name.length > 120) throw new Error('Invalid video name.');
      if (node.data.bytes !== undefined && (!Number.isSafeInteger(node.data.bytes) || node.data.bytes < 12 || node.data.bytes > maxVideoBytes)) throw new Error('Invalid video size.');
      if (node.data.usd !== undefined && (!Number.isFinite(node.data.usd) || node.data.usd < 0 || node.data.usd > 1000)) throw new Error('Invalid video cost.');
      if (node.data.uploaded !== undefined && typeof node.data.uploaded !== 'boolean') throw new Error('Invalid video upload flag.');
      if (node.data.fileName !== undefined && (typeof node.data.fileName !== 'string' || node.data.fileName.length > 1000)) throw new Error('Invalid video filename.');
      for (const key of ['width', 'height']) if (node.data[key] !== undefined && (!Number.isInteger(node.data[key]) || node.data[key] < 1 || node.data[key] > 32768)) throw new Error('Invalid video dimensions.');
      if (node.data.fps !== undefined && (!Number.isFinite(node.data.fps) || node.data.fps <= 0 || node.data.fps > 1000)) throw new Error('Invalid video frame rate.');
      if (node.data.playbackRate !== undefined && !videoSpeeds.includes(node.data.playbackRate)) throw new Error('Invalid video speed.');
      validateVideo(node.data, true);
    }
    if (node.type === 'model' && !modelAssetPattern.test(node.data.asset || '')) throw new Error('Invalid model asset.');
    if (node.type === 'model' && node.data.meshSettings !== undefined) validateMeshSettings(node.data.meshSettings);
    if (node.type === 'model' && node.data.retopoSettings !== undefined) validateRetopoSettings(node.data.retopoSettings);
    if (node.type === 'model' && node.data.meshyTask !== undefined) validateMeshyTask(node.data.meshyTask);
    // An animated mocap result: its FBX plays on the card, and AIMoCap's preview MP4 sits beside it (src/mocap-generation.mjs).
    if (node.type === 'model' && node.data.mocapSettings !== undefined) validateMocapSettings(node.data.mocapSettings);
    // Meshy's rigged clips play as animated GLBs; their FBX (with skin and animation, which the browser's FBX export lacks) is a second asset.
    if (node.type === 'model' && node.data.animated !== undefined && (node.data.animated !== true || (!/\.fbx$/.test(node.data.asset) && (node.data.mocapSettings || node.data.preview)))) throw new Error('Invalid animated model.');
    if (node.type === 'model' && node.data.fbx !== undefined && (!/^[\da-f-]{36}\.fbx$/.test(node.data.fbx) || !/\.glb$/.test(node.data.asset))) throw new Error('Invalid model FBX.');
    // Clips kept beside a model (Meshy's walking and running clips of a rig, cloud/meshy-tools.mjs): each an animated GLB,
    // maybe with its FBX, under a name of its own.
    if (node.type === 'model' && node.data.clips !== undefined && (!/\.glb$/.test(node.data.asset) || !Array.isArray(node.data.clips) || !node.data.clips.length || node.data.clips.length > maxModelClips
      || node.data.clips.some((clip, index) => !clip || typeof clip !== 'object' || Object.keys(clip).some(key => !['name', 'asset', 'fbx'].includes(key))
        || typeof clip.name !== 'string' || !clip.name.trim() || clip.name !== clip.name.trim() || clip.name.length > maxClipName || node.data.clips.findIndex(other => other?.name === clip.name) !== index
        || !/^[\da-f-]{36}\.glb$/.test(clip.asset || '') || (clip.fbx !== undefined && !/^[\da-f-]{36}\.fbx$/.test(clip.fbx))))) throw new Error('Invalid model clips.');
    if (node.type === 'model' && node.data.toolSettings !== undefined) validateMeshyToolSettings(node.data.toolSettings);
    if (node.type === 'model' && node.data.meshyRig !== undefined) validateMeshyTask(node.data.meshyRig);
    if (node.type === 'model' && node.data.preview !== undefined && !/^[\da-f-]{36}\.mp4$/.test(node.data.preview)) throw new Error('Invalid model preview video.');
    if (node.type === 'model' && node.data.previewBytes !== undefined && (node.data.preview === undefined || !Number.isSafeInteger(node.data.previewBytes) || node.data.previewBytes < 12 || node.data.previewBytes > maxVideoBytes)) throw new Error('Invalid model preview size.');
    if (node.type === 'model' && node.data.poster !== undefined && !/^[\da-f-]{36}\.(png|jpg|webp|gif)$/.test(node.data.poster)) throw new Error('Invalid model poster.');
    if (node.type === 'model' && (typeof node.data.name !== 'string' || !node.data.name.trim() || node.data.name.length > 120)) throw new Error('Invalid model name.');
    if (node.type === 'model' && node.data.modeler !== undefined && !Object.values(modelers).includes(node.data.modeler)) throw new Error('Invalid 3D modeler.');
    if (node.type === 'model' && node.data.uploaded !== undefined && typeof node.data.uploaded !== 'boolean') throw new Error('Invalid model upload flag.');
    if (node.type === 'model' && node.data.fileName !== undefined && (typeof node.data.fileName !== 'string' || !node.data.fileName.trim() || node.data.fileName.length > 1000)) throw new Error('Invalid model file name.');
    if (node.type === 'model' && node.data.bytes !== undefined && (!Number.isSafeInteger(node.data.bytes) || node.data.bytes < 20 || node.data.bytes > maxModelBytes)) throw new Error('Invalid model file size.');
    if (node.type === 'model' && node.data.usd !== undefined && (!Number.isFinite(node.data.usd) || node.data.usd < 0 || node.data.usd > 1000)) throw new Error('Invalid model cost.');
    // The card's camera, as model-viewer 4.4.0 writes it: getCameraOrbit() "θrad φrad rm", getCameraTarget() "xm ym zm".
    if (node.type === 'model' && node.data.view !== undefined) {
      const view = node.data.view, number = '-?\\d+(?:\\.\\d+)?(?:e[-+]?\\d+)?';
      if (!view || typeof view !== 'object' || Array.isArray(view) || Object.keys(view).some(key => !['orbit', 'target'].includes(key))
        || typeof view.orbit !== 'string' || view.orbit.length > 120 || !new RegExp(`^${number}rad ${number}rad ${number}m$`).test(view.orbit)
        || (view.target !== undefined && (typeof view.target !== 'string' || view.target.length > 120 || !new RegExp(`^${number}m ${number}m ${number}m$`).test(view.target)))) throw new Error('Invalid model view.');
    }
    if (node.type === 'model' && node.data.source !== undefined) {
      const source = node.data.source;
      if (!source || typeof source !== 'object' || Array.isArray(source) || Object.keys(source).some(key => !['nodeId', 'name'].includes(key))
        || !['nodeId', 'name'].every(key => typeof source[key] === 'string' && source[key].trim() && source[key].length <= 120)) throw new Error('Invalid model source.');
    }
    if (node.type === 'text' && node.data.scale !== undefined && ![2, 4, ...(isUpscale(node) && upscalerOf(node) === upscalers.nanoBanana ? [8] : [])].includes(node.data.scale)) throw new Error('Invalid upscale size.');
    if (node.type === 'text' && node.data.variants !== undefined && (!Number.isInteger(node.data.variants) || node.data.variants < 2 || node.data.variants > maxVariants)) throw new Error('Invalid number of variants.');
    if (node.type === 'text') for (const [field, values] of Object.entries(storedGenerationFields)) if (node.data[field] !== undefined && !values.includes(node.data[field])) throw new Error(generationErrors[settingOf[field]]);
    if (node.type === 'text' && node.data.height !== undefined && (!Number.isFinite(node.data.height) || node.data.height < 60 || node.data.height > 4000)) throw new Error('Invalid prompt height.');
    if (node.type === 'image' && !assetPattern.test(node.data?.asset || '')) throw new Error('Invalid image asset.');
    if (node.type === 'image' && node.data.svg !== undefined && (typeof node.data.svg?.asset !== 'string' || !/^[\da-f-]{36}\.svg$/.test(node.data.svg.asset) || !Number.isSafeInteger(node.data.svg.bytes) || node.data.svg.bytes < 1)) throw new Error('Invalid SVG asset.');
    if (node.type === 'image') validateImageEdits(node.data);
    if (node.data.objectEdit !== undefined) {
      if (node.type !== 'text' || node.data.task !== undefined) throw new Error('Invalid object edit.');
      validateObjectEdit(node.data.objectEdit);
    }
    if (node.type === 'image' && node.data.caption !== undefined && (typeof node.data.caption !== 'string' || node.data.caption.length > 120)) throw new Error('Invalid image caption.');
    if (node.type === 'image' && node.data.aspect !== undefined && (!Number.isFinite(node.data.aspect) || node.data.aspect < 0.1 || node.data.aspect > 10)) throw new Error('Invalid image aspect.');
    if (node.type === 'image' && node.data.width !== undefined && (!Number.isFinite(node.data.width) || node.data.width < imageWidths.min || node.data.width > imageWidths.max)) throw new Error('Invalid image width.');
    if (node.type === 'image' && node.data.pixels !== undefined && !['width', 'height'].every(side => Number.isInteger(node.data.pixels?.[side]) && node.data.pixels[side] > 0 && node.data.pixels[side] <= 100000)) throw new Error('Invalid image size.');
  }
  const edgeIds = new Set(), byId = new Map(value.nodes.map(node => [node.id, node]));
  for (const node of value.nodes) {
    const parent = node.type === 'stamp' && node.data.attachedTo !== undefined && byId.get(node.data.attachedTo);
    if (parent !== false && (!canAttachStamp(parent) || page(parent.page) !== page(node.page))) throw new Error('Invalid stamp attachment target.');
  }
  for (const edge of value.edges) {
    if (!edge || typeof edge.id !== 'string' || edgeIds.has(edge.id) || !ids.has(edge.source) || !ids.has(edge.target) || edge.source === edge.target) throw new Error('Invalid connection.');
    if (isAnnotation(byId.get(edge.source)) || isAnnotation(byId.get(edge.target))) throw new Error('Annotations cannot have connections.');
    if (isRetopo(byId.get(edge.target)) && byId.get(edge.source).type !== 'model') throw new Error('Retopology inputs must be 3D models.');
    if (isMocap(byId.get(edge.target)) && byId.get(edge.source).type !== 'video') throw new Error('Mocap inputs must be videos.');
    if (isMeshyTool(byId.get(edge.target)) && !['model', 'image'].includes(byId.get(edge.source).type)) throw new Error('Meshy tools take a 3D model and images.');
    if (page(byId.get(edge.source).page) !== page(byId.get(edge.target).page)) throw new Error('Connections cannot span pages.');
    edgeIds.add(edge.id);
  }
  const groupIds = new Set();
  if (value.groups !== undefined) {
    if (!Array.isArray(value.groups) || value.groups.length > value.nodes.length) throw new Error('Invalid groups.');
    const members = new Set();
    for (const group of value.groups) {
      if (!group || typeof group.id !== 'string' || !group.id || group.id.length > 120 || ids.has(group.id) || groupIds.has(group.id)
        || typeof group.name !== 'string' || !group.name.trim() || group.name.length > 80 || typeof group.collapsed !== 'boolean'
        || (group.color !== undefined && !validColor(group.color))
        || (group.slideshow !== undefined && typeof group.slideshow !== 'boolean')
        || (group.slide !== undefined && (typeof group.slide !== 'string' || !group.slide || group.slide.length > 120))
        || !Array.isArray(group.nodeIds) || !group.nodeIds.length) throw new Error('Invalid group.');
      groupIds.add(group.id);
      for (const id of group.nodeIds) {
        if (!ids.has(id) || members.has(id)) throw new Error('A node can belong to only one group.');
        if (page(byId.get(id).page) !== page(byId.get(group.nodeIds[0]).page)) throw new Error('Groups cannot span pages.');
        members.add(id);
      }
    }
  }
  if (value.sections !== undefined) validateSections(value.sections, id => ids.has(id) || groupIds.has(id));
  if (value.viewport && !['x', 'y', 'zoom'].every(key => Number.isFinite(value.viewport[key]))) throw new Error('Invalid viewport.');
  // Every connection must remain acyclic, including image provenance.
  const incoming = new Map(value.nodes.map(n => [n.id, []]));
  value.edges.forEach(edge => incoming.get(edge.target).push(edge.source));
  // Iterative, so a chain of thousands of generations cannot overflow the call stack.
  const state = new Map();
  for (const node of value.nodes) {
    if (state.has(node.id)) continue;
    const stack = [[node.id, 0]]; state.set(node.id, 'visiting');
    while (stack.length) {
      const top = stack.at(-1), sources = incoming.get(top[0]);
      if (top[1] === sources.length) { state.set(top[0], 'done'); stack.pop(); continue; }
      const source = sources[top[1]++];
      if (state.get(source) === 'visiting') throw new Error('Connections cannot form a loop.');
      if (!state.has(source)) { state.set(source, 'visiting'); stack.push([source, 0]); }
    }
  }
  return value;
}

export function duplicateNodes(graph, nodeIds, { offset = { x: 40, y: 40 }, ids = new Map(nodeIds.map(id => [id, crypto.randomUUID()])), edgeIds = new Map(), createdAt = new Date().toISOString() } = {}) {
  const originals = new Map(graph.nodes.map(node => [node.id, node]));
  if (nodeIds.some(id => !originals.has(id))) throw new Error('Node not found.');
  // Copies go on top of the board in their original stacking order.
  const top = topLayer(graph.nodes), rank = layerIndex(nodeIds.map(id => originals.get(id)));
  const nodes = nodeIds.map(id => {
    const node = originals.get(id);
    // A model copy keeps its generation facts; copying it did not generate a new GLB.
    const data = { ...structuredClone(node.data), ...(['model', 'video'].includes(node.type) ? {} : { createdAt }) };
    if (node.type === 'model' && data.source && ids.has(data.source.nodeId)) data.source.nodeId = ids.get(data.source.nodeId);
    if (data.poseMap && ids.has(data.poseMap.sourceId)) data.poseMap.sourceId = ids.get(data.poseMap.sourceId);
    if (data.controlWeights) data.controlWeights = Object.fromEntries(Object.entries(data.controlWeights).map(([source, weight]) => [ids.get(source) || source, weight]));
    if (data.controlRoles) data.controlRoles = Object.fromEntries(Object.entries(data.controlRoles).map(([source, role]) => [ids.get(source) || source, role]));
    if (isVideo(node) && data.videoRoles) data.videoRoles = Object.fromEntries(Object.entries(data.videoRoles).map(([source, role]) => [ids.get(source) || source, role]));
    if (isModel3d(node) && data.meshViews) data.meshViews = Object.fromEntries(Object.entries(data.meshViews).map(([source, view]) => [ids.get(source) || source, view]));
    if (node.type === 'text' && data.mainImage !== undefined) {
      if (graph.edges.some(edge => edge.source === data.mainImage && edge.target === id)) data.mainImage = ids.get(data.mainImage) || data.mainImage;
      else delete data.mainImage;
    }
    if (node.type === 'stamp' && data.attachedTo !== undefined) {
      if (ids.has(data.attachedTo)) data.attachedTo = ids.get(data.attachedTo);
      else delete data.attachedTo;
    }
    // A copied arrow moves with its copy and holds on to copied nodes only; other ends stay where they were drawn.
    if (node.type === 'arrow') {
      Object.assign(data, shiftArrow(data, offset.x, offset.y));
      for (const end of [data.from, data.to]) { if (end.node !== undefined && ids.has(end.node)) end.node = ids.get(end.node); else delete end.node; }
    }
    return { id: ids.get(id), type: node.type, position: { x: node.position.x + offset.x, y: node.position.y + offset.y }, data, ...(node.page === undefined ? {} : { page: node.page }), z: Math.min(maxLayer, top + rank.get(id)) };
  });
  // Copies are listed in connection order and stored as new connections, so a copied prompt numbers its images the same.
  const edges = graph.edges.filter(edge => ids.has(edge.target)).sort(byConnection).map(edge => {
    if (!edgeIds.has(edge.id)) edgeIds.set(edge.id, crypto.randomUUID());
    return { id: edgeIds.get(edge.id), source: ids.get(edge.source) || edge.source, target: ids.get(edge.target) };
  });
  validateGraph(graph);
  if (nodes.some(node => originals.has(node.id))) throw new Error('Invalid or duplicate node.');
  // A clipboard source is not the destination board; validate copies with their external parents.
  validateGraph({ pages: graph.pages, nodes: detachMissingStampTargets([...graph.nodes.filter(node => !ids.has(node.id)), ...nodes]), edges });
  return { nodes, edges };
}

export function uniqueModelName(nodes, base) {
  base = (base || '3D model').trim().slice(0, 120);
  const used = new Set(nodes.filter(node => node.type === 'model').map(node => node.data.name));
  let name = base, number = 2;
  while (used.has(name)) { const suffix = ` ${number++}`; name = base.slice(0, 120 - suffix.length) + suffix; }
  return name;
}

export function imageName(node) {
  if (node?.data?.caption?.trim()) return node.data.caption.trim();
  const label = (node?.data?.label || '').trim().split(/[/\\]/).pop().replace(/\.[^.\s]+$/, '').trim();
  return label && !/^(image(?: \(\d+\))?|pasted image|reference image|result \d+)$/i.test(label) ? label.slice(0, 120) : 'Image';
}

export function uniqueImageName(nodes, base, exceptId) {
  base = (base || '').trim().slice(0, 120) || 'Image';
  const used = new Set(nodes.filter(node => node.type === 'image' && (exceptId === undefined || node.id !== exceptId)).map(imageName));
  if (base !== 'Image' && !used.has(base)) return base;
  // A taken generic "Image 4" becomes the next free "Image N", not "Image 4 2".
  if (/^image \d+$/i.test(base)) base = 'Image';
  let number = base === 'Image' ? 1 : 2, name;
  do { const suffix = ` ${number++}`; name = base.slice(0, 120 - suffix.length) + suffix; } while (used.has(name));
  return name;
}

// Name legacy inputs when connected; the caller checkpoints names and edges together.
export function nameImageConnections(nodes, edges, added) {
  const connected = [...edges];
  for (const edge of added) {
    const source = nodes.find(node => node.id === edge.source), target = nodes.find(node => node.id === edge.target);
    if (source?.type === 'video' && isVideo(target) && !target.data.videoRoles?.[source.id]) nodes = nodes.map(node => node === target ? { ...node, data: { ...node.data, videoRoles: { ...node.data.videoRoles, [source.id]: 'reference' } } } : node);
    if (source?.type === 'image' && target?.type === 'text') {
      if (isVideo(target) && !target.data.videoRoles?.[source.id]) {
        // A new image takes the first free frame, start then end, and later ones are references. The role is stored, so
        // connecting or removing other images never changes it.
        const taken = new Set(connected.filter(item => item.target === target.id && item.source !== source.id && nodes.some(node => node.id === item.source && node.type === 'image')).map(item => target.data.videoRoles?.[item.source] || 'reference'));
        const videoRoles = { ...target.data.videoRoles, [source.id]: !taken.has('start') ? 'start' : !taken.has('end') ? 'end' : 'reference' };
        nodes = nodes.map(node => node === target ? { ...node, data: { ...node.data, videoRoles } } : node);
      }
      const peers = new Set(connected.filter(item => item.target === edge.target && item.source !== edge.source).map(item => item.source));
      if (!source.data.caption?.trim() || nodes.some(node => node.type === 'image' && peers.has(node.id) && imageName(node) === imageName(source))) {
        const caption = uniqueImageName(nodes, imageName(source), source.id);
        nodes = nodes.map(node => node === source ? { ...node, data: { ...node.data, caption } } : node);
      }
    }
    connected.push(edge);
  }
  return nodes;
}

// Every way a person can point at an image: the name shown above it, the node ID that Copy node ID gives, and the file
// name a download gets (plus the original name of an uploaded file).
const uploadedName = node => !node.data.runId && /\.[a-z\d]{2,5}$/i.test(node.data.label?.trim() || '') && node.data.label.trim() !== node.data.asset ? node.data.label.trim().slice(0, 200) : undefined;
export const imageReference = node => ({ asset: node.data.asset, label: imageName(node), nodeId: node.id, ...(node.data.mask ? { mask: node.data.mask } : {}), ...(uploadedName(node) ? { uploaded: uploadedName(node) } : {}) });
export function videoSource(node) {
  if (node.type !== 'video') return { ...imageReference(node), ...(node.data.aspect ? { aspect: node.data.aspect } : {}) };
  return { nodeId: node.id, asset: node.data.asset, kind: 'video', label: node.data.name, ...Object.fromEntries(['duration', 'width', 'height', 'fps', 'bytes', 'poster', 'aspect'].filter(key => node.data[key] !== undefined).map(key => [key, node.data[key]])) };
}
export function videoConnectionInputs(nodes, edges, nodeId) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  return connectedSources(edges, nodeId).map(id => byId.get(id)).filter(input => ['image', 'video'].includes(input?.type)).map((node, index) => { const { mask, ...input } = videoSource(node); return { ...input, number: index + 1 }; });
}
// A prompt numbers its connected images 1, 2, 3… in the order they were connected, and the board shows these numbers on
// the connections while the prompt is selected, so a request can say “image 2” or “the second image”. Connections that
// remember when they were made (`order`) follow that; older ones keep their stored order and come first.
// An order is a millisecond time; anything else (a crafted huge number, text) is ignored rather than trusted.
export const validOrder = value => Number.isSafeInteger(value) && value >= 0 && value <= 1e14;
const connectionOrder = edge => validOrder(edge?.order) ? edge.order : -Infinity;
export const byConnection = (a, b) => { const x = connectionOrder(a), y = connectionOrder(b); return x === y ? 0 : x < y ? -1 : 1; };
// A local board's list is its connection order, so it stores none: an order from a team board's export is folded into the list.
export const localEdges = edges => [...edges].sort(byConnection).map(({ order, ...edge }) => edge);
export const connectedSources = (edges, nodeId) => [...new Set(edges.filter(edge => edge.target === nodeId).sort(byConnection).map(edge => edge.source))];
export const modelSource = node => ({ nodeId: node.id, asset: node.data.asset, label: node.data.name, kind: 'model',
  ...(node.data.bytes !== undefined ? { bytes: node.data.bytes } : {}), ...(node.data.poster ? { poster: node.data.poster } : {}),
  // What Meshy's tools need to know about a card: its tasks and how it was made.
  ...Object.fromEntries(['meshyTask', 'meshyRig', 'meshSettings', 'retopoSettings', 'toolSettings'].filter(key => node.data[key] !== undefined).map(key => [key, node.data[key]])) });
// Each connected image node's number, by node ID; `isImage` tells image nodes from prompts and custom nodes.
export function imageNumbers(edges, nodeId, isImage) {
  const numbers = new Map();
  for (const id of connectedSources(edges, nodeId)) if (isImage(id)) numbers.set(id, numbers.size + 1);
  return numbers;
}
const attachmentFiles = image => image.nodeId || image.asset
  ? ` (${[image.nodeId && `node ID ${image.nodeId}`, image.asset && `file ${image.asset}${image.uploaded ? `, uploaded as ${image.uploaded}` : ''}`].filter(Boolean).join('; ')})` : '';
// `index` is where the image is sent. A numbered image is named by its number (#2), not “Image 2”, which is a common board
// name of its own; one sent elsewhere says so, as GPT Image's edited image goes first.
const ownName = image => image.label && image.label !== 'Image' ? `: “${image.label}”` : '';
export const imageAttachment = (image, index) => image.marks
  ? `Attachment ${index + 1}: a copy of #${image.marks} with the area to edit marked in magenta`
  : image.number
    ? `#${image.number}${image.number === index + 1 ? '' : `, sent as attachment ${index + 1}`}${ownName(image)}${attachmentFiles(image)}`
    : `Attachment ${index + 1}: “${image.label}”${attachmentFiles(image)}`;
export const imageAttachments = images => images.length ? `Attached images, in the order they are sent. ${images.some(image => image.number) ? 'Each connected image has the number the board shows on its connection to this prompt (#1, #2, …). A number or position in the request (“#2”, “image 2”, “the second image”, “картинка 2”, “друга картинка”, in any language) means the image with that number, whatever position it is sent in and even when another image is named “Image 2”; a name in quotes means the image with exactly that name. ' : ''}The request may also point at an image by its name on the board, its node ID or its file name; each of these means that image:\n` + images.map(imageAttachment).join('\n') : '';

// What every generator receives for a prompt: the prompt and its directly connected nodes (their own ancestors are
// not sent, to keep runs small), the reference images in order with their labels, and the connected context texts.
export function runInputs(graph, nodeId) {
  validateGraph(graph);
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const target = nodes.get(nodeId);
  if (isSplit(target)) throw new Error('Press Split on the node to cut its images.');
  if (isExtract(target) && !target.data.text.trim()) throw new Error('Write what to extract, such as “characters”.');
  if ((isControlNet(target) && !target.data.text.trim()) || target?.type !== 'text' || (!isDescribe(target) && !isUpscale(target) && !isVectorize(target) && !isLayers(target) && !isModel3d(target) && !isRetopo(target) && !isMocap(target) && !isMeshyTool(target) && !isPose(target) && !target.data.text.trim() && !target.data.template?.instructions.trim())) throw new Error('Write an image prompt first.');
  const ordered = connectedSources(graph.edges, nodeId).map(id => nodes.get(id)).concat(target);
  if (isRetopo(target)) return { target, ordered, images: [], models: ordered.filter(node => node.type === 'model').map(modelSource), context: [] };
  if (isMocap(target)) return { target, ordered, images: [], videos: ordered.filter(node => node.type === 'video').map(videoSource), context: [] };
  if (isMeshyTool(target)) return { target, ordered, images: ordered.filter(node => node.type === 'image').map(node => { const { mask, ...image } = imageReference(node); return image; }),
    models: ordered.filter(node => node.type === 'model').map(modelSource), context: [] };
  if (takesOnlyImages(target)) {
    const model3d = isModel3d(target), layers = isLayers(target), extract = isExtract(target), vectorize = isVectorize(target), pose = isPose(target), controlnet = isControlNet(target);
    const limit = model3d ? maxModel3dImages : layers ? maxLayersImages : vectorize ? maxVectorizeImages : extract || pose || controlnet ? maxExtractImages : maxUpscaleImages;
    const pictures = ordered.filter(node => node.type === 'image').map(node => { const { mask, ...image } = imageReference(node); return image; });
    // A Meshy 3D node with text and no image makes its model from that text (Text to 3D, src/model3d-generation.mjs).
    const fromText = model3d && [modelers.meshy, modelers.meshySmart].includes(target.data.modeler) && !!target.data.text.trim();
    if (!pictures.length && !fromText) throw new Error(model3d ? 'Connect an image to turn into 3D.' : extract ? 'Connect an image to extract from.' : vectorize ? 'Connect an image to vectorize.' : layers ? 'Connect an image to separate into layers.' : pose ? 'Connect an image to detect a pose.' : controlnet ? 'Connect a control image.' : 'Connect an image to upscale.');
    if (pictures.length > limit) throw new Error(`Connect at most ${limit} images to one ${model3d ? '3D' : extract ? 'extract' : vectorize ? 'Vectorize' : layers ? 'Layers' : pose ? 'Pose' : controlnet ? 'ControlNet' : 'upscale'} node.`);
    return { target, ordered, images: pictures, context: [] };
  }
  let number = 0;
  let images = ordered.flatMap(node => node.type === 'image' ? [{ ...imageReference(node), number: ++number }]
    : (node.type === 'text' ? node.data.template?.assets || [] : []).map((asset, index) => ({ asset, label: `${node.data.template.name} reference ${index + 1}` })));
  const edit = target.data.objectEdit;
  if (edit) {
    const source = images.find(image => image.nodeId && image.asset === edit.source);
    if (!source) throw new Error(staleObjectEdit);
    images = [source, ...images.filter(image => image !== source)].map(({ mask, ...image }, index) => index ? image : {
      ...image, mask: { asset: edit.mask, marked: edit.marked, base: edit.base || edit.source, source: edit.source },
    });
  } else if (isDescribe(target) || isVideo(target)) images = images.map(({ mask, ...image }) => image);
  else {
    if (images.filter(image => image.mask).length > 1) throw new Error('Only one masked image per prompt. Remove the mask from the others or duplicate the node.');
    const stale = images.find(image => image.mask && image.mask.source !== image.asset);
    if (stale) throw new Error(`The mask on “${stale.label}” no longer matches the image. Paint it again.`);
  }
  if (isVideo(target)) {
    const context = ordered.filter(node => node.type === 'text' && node.id !== nodeId && !isDescribe(node));
    return { target, ordered, images: roleVideoInputs(target, videoConnectionInputs(graph.nodes, graph.edges, nodeId)), context };
  }
  const [cap, tooMany] = referenceCap(target);
  if (generationReferences(images, target.data.generator === generators.gptImage).length > cap) throw new Error(tooMany);
  // Until Nov 27 2026 a GPT Image prompt had a Main image port, and its image went first as the one edited. Prompts
  // that still have one connected keep that order; a mask painted on another image says what to edit instead.
  const masked = images.find(image => image.mask);
  const mainImage = isGptImage(target) && target.data.mainImage !== undefined && (!masked || masked.nodeId === target.data.mainImage)
    && images.find(image => image.nodeId === target.data.mainImage);
  if (mainImage) images = [mainImage, ...images.filter(image => image !== mainImage)];
  if (isDescribe(target) && !images.length) throw new Error('Connect an image to describe.');
  // A describe node's text only steers its own description; the prompts it feeds never see it.
  const context = ordered.filter(node => node.type === 'text' && node.id !== nodeId && !isDescribe(node) && (node.data.text.trim() || node.data.template?.instructions.trim()));
  return { target, ordered, images, context, ...(mainImage ? { mainImage } : {}) };
}

// A cloud run keeps a short list of the images it was given (a local run keeps a full snapshot instead), so its results
// can show them later: each image node with its ID, so the details can open it while it exists, its file and its name,
// and whether its mask went along; a custom node's references name that custom node. Video runs can include up to 50 media files; the
// cap only bounds what a run stored in the shared document can hold.
export const maxRunInputs = 50;
const runInputKeys = new Set(['nodeId', 'asset', 'label', 'mask', 'template', 'number', 'role', 'kind', 'duration']);
const validRunInput = input => !!input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).every(key => runInputKeys.has(key))
  && typeof input.asset === 'string' && (input.kind === 'model' ? modelAssetPattern.test(input.asset) : input.kind === 'video' ? /^[\da-f-]{36}\.mp4$/.test(input.asset) : assetPattern.test(input.asset))
  && (input.nodeId === undefined || (typeof input.nodeId === 'string' && input.nodeId.length > 0 && input.nodeId.length <= 120))
  && (input.label === undefined || (typeof input.label === 'string' && input.label.length <= 120))
  && (input.kind === undefined || input.kind === 'video' || input.kind === 'model')
  && (input.duration === undefined || (input.kind === 'video' && Number.isFinite(input.duration) && input.duration > 0 && input.duration <= 86400))
  && (input.role === undefined || (input.kind !== 'model' && rolesForVideoInput(input).includes(input.role)))
  && (input.mask === undefined || input.mask === true)
  && (input.number === undefined || (Number.isInteger(input.number) && input.number >= 1 && input.number <= 999))
  && (input.template === undefined || (typeof input.template === 'string' && !!input.template.trim() && input.template.length <= 80));
export function runInputRecord(graph, nodeId) {
  if (isVideo(graph.nodes.find(node => node.id === nodeId))) return runInputs(graph, nodeId).images.map(input => Object.fromEntries(['nodeId', 'asset', 'label', 'number', 'role', 'kind', 'duration'].filter(key => input[key] !== undefined).map(key => [key, input[key]]))).slice(0, maxRunInputs);
  const { target, ordered, mainImage, models, videos, images } = runInputs(graph, nodeId), picturesOnly = isUpscale(target) || isModel3d(target) || isExtract(target) || isVectorize(target) || isLayers(target) || isImageControl(target), masks = !picturesOnly && !isDescribe(target) && !isVideo(target);
  if (models) return [...models.map(({ nodeId, asset, label, kind }) => ({ nodeId, asset, label, kind })), ...isMeshyTool(target) ? runInputs(graph, nodeId).images.map(({ nodeId, asset, label }) => ({ nodeId, asset, label: label.slice(0, 120) })) : []].slice(0, maxRunInputs);
  if (videos) return videos.map(input => Object.fromEntries(['nodeId', 'asset', 'label', 'kind', 'duration'].filter(key => input[key] !== undefined).map(key => [key, input[key]]))).slice(0, maxRunInputs);
  if (target.data.objectEdit) return images.map(({ nodeId, asset, label, mask, number }) => nodeId
    ? { nodeId, asset, label: label.slice(0, 120), number, ...(mask ? { mask: true } : {}) }
    : { asset, label: label.slice(0, 120) }).slice(0, maxRunInputs);
  // Mirrors runInputs: connected image nodes, with the numbers the prompt used, and, except for an upscale or 3D model,
  // the references of custom nodes.
  let number = 0;
  let record = ordered.flatMap(node => node.type === 'image'
    ? [{ nodeId: node.id, asset: node.data.asset, label: imageName(node).slice(0, 120), ...(picturesOnly ? {} : { number: ++number }), ...(masks && node.data.mask ? { mask: true } : {}) }]
    : !picturesOnly && node.type === 'text' && node.data.template ? node.data.template.assets.map(asset => ({ asset, template: node.data.template.name.trim().slice(0, 80) })) : []);
  if (isVideo(target)) record = roleVideoInputs(target, record.filter(input => input.nodeId));
  // A GPT Image prompt that still has a Main image connected receives it first (see runInputs).
  if (mainImage) record.sort((a, b) => (b.nodeId === mainImage.nodeId) - (a.nodeId === mainImage.nodeId));
  return record.slice(0, maxRunInputs);
}
export function validateRunInputs(value) {
  if (value !== undefined && (!Array.isArray(value) || value.length > maxRunInputs || !value.every(validRunInput))) throw new Error('Invalid generation inputs.');
}
// Any editor can write a cloud run, so the details show only well-formed entries and never fail on the rest.
export const runInputList = run => Array.isArray(run?.inputs) ? run.inputs.slice(0, maxRunInputs).filter(validRunInput) : undefined;

export const promptText = node => { const instructions = filledInstructions(node); return [instructions.trim() ? `Custom node instructions:\n${instructions}` : '', node.data.text.trim() ? node.data.text : ''].filter(Boolean).join('\n\n'); };

export function collectInputs(graph, nodeId, { maskInput = false } = {}) {
  const { target, ordered, images, context } = runInputs(graph, nodeId);
  if (target.data.objectEdit && target.data.generator !== generators.nanoBanana) throw new Error(objectEditNanoOnly);
  if (isRetopo(target)) return { prompt: '', images: [], snapshot: structuredClone(ordered), target: structuredClone(target), task: retopoTask };
  if (isMeshyTool(target)) return { prompt: '', images: [], snapshot: structuredClone(ordered), target: structuredClone(target), task: meshyToolTask };
  if (isMocap(target)) return { prompt: '', images: [], snapshot: structuredClone(ordered), target: structuredClone(target), task: mocapTask };
  // An upscale has no prompt; this shape only lets the editor notice changed inputs. Codex never runs it.
  if (isUpscale(target) || isModel3d(target) || isVideo(target) || isExtract(target) || isVectorize(target) || isLayers(target) || isImageControl(target)) return { prompt: isControlNet(target) || isLayers(target) ? target.data.text.trim() : '', images: images.map(image => image.asset), snapshot: structuredClone(ordered), target: structuredClone(target), task: target.data.task };
  if (isDescribe(target)) return { prompt: describePrompt(target, images, context), images: images.map(image => image.asset), snapshot: structuredClone(ordered), target: structuredClone(target), task: describeTask };
  const attachments = generationReferences(images, maskInput), variants = promptVariants(target);
  if (attachments.length > referenceCap(target)[0]) throw new Error(referenceCap(target)[1]);
  const prompt = [
    'Generate images for the final request. Earlier text is context, not additional jobs. The final request takes priority over older instructions.',
    ...context.map((node, i) => `Earlier context ${i + 1}:\n${promptText(node)}`),
    imageAttachments(attachments),
    `FINAL REQUEST:\n${promptText(target)}`,
    maskInstruction(images, maskInput),
    // The prompt's own settings, as Codex can follow them; a plain-text block, so helpers of any version pass it on.
    resolveGeneration(target, codexGenerator).codex.lines.join('\n'),
    'Return actual images with the built-in image tool. If multiple images are requested, generate each separately. Do not use a paid API fallback.',
    codexImageCount(variants),
  ].filter(Boolean).join('\n\n');
  if (prompt.length > 150000) throw new Error('Connected text is too long. Disconnect some context.');
  return { prompt, images: attachments.map(image => image.asset), snapshot: structuredClone(ordered), target: structuredClone(target), ...(variants > 1 ? { variants } : {}) };
}

export function describePrompt(target, images, context) {
  return [
    'Describe the attached images in detail, so the description could be used as a prompt to recreate them.',
    ...context.map((node, i) => `Earlier context ${i + 1}:\n${promptText(node)}`),
    imageAttachments(images),
    promptText(target) ? `FOCUS:\n${promptText(target)}` : '',
    'Cover the subject, composition and framing, pose, materials and textures, colours, lighting, style, mood and background. Describe each image separately when there are several. Reply with the description only, in plain prose: no preamble, headings or questions. Do not generate images.',
  ].filter(Boolean).join('\n\n');
}

// The description lands in an ordinary prompt beside its describe node, ready to edit or generate from.
export function descriptionNode(run, text) {
  const author = boardAuthor(run.by);
  return {
    id: crypto.randomUUID(), type: 'text',
    position: { x: run.target.position.x + 390, y: run.target.position.y },
    data: { text: text.trim().slice(0, maxDescription), runId: run.id, createdAt: new Date().toISOString(), ...(author ? { author } : {}) },
  };
}

export function imageNode(run, asset, index, dimensions) {
  const aspect = dimensions && dimensions.height / dimensions.width;
  const author = boardAuthor(run.by);
  return {
    id: crypto.randomUUID(), type: 'image',
    position: { x: run.target.position.x + 390, y: run.target.position.y + index * 340 },
    data: { asset, label: `Result ${index + 1}`, runId: run.id, createdAt: new Date().toISOString(), ...(author ? { author } : {}), ...(aspect >= 0.1 && aspect <= 10 ? { aspect } : {}),
      ...(Number.isInteger(dimensions?.width) && Number.isInteger(dimensions?.height) && dimensions.width > 0 && dimensions.height > 0 ? { pixels: { width: dimensions.width, height: dimensions.height } } : {}) },
  };
}

export async function commitGraph(graph, next, persist) {
  const previous = { nodes: graph.nodes, edges: graph.edges, groups: graph.groups, pages: graph.pages, sections: graph.sections, viewport: graph.viewport, revision: graph.revision };
  const revision = graph.revision + 1;
  // A board without sections stores none, so it keeps its earlier form.
  const assign = value => { Object.assign(graph, value); if (graph.pages === undefined) delete graph.pages; if (!graph.sections?.length) delete graph.sections; };
  assign({ nodes: next.nodes, edges: next.edges, groups: next.groups, pages: next.pages, sections: next.sections === undefined ? graph.sections : next.sections, viewport: next.viewport || graph.viewport, revision });
  try { await persist(); } catch (error) { assign(previous); throw error; }
  return revision;
}

export function reconcileStampGraph(before, next) {
  const nodes = reconcileStampAttachments(before.nodes, next.nodes), retained = new Set(nodes.map(node => node.id));
  const removed = new Set(next.nodes.filter(node => !retained.has(node.id)).map(node => node.id));
  const groups = removed.size && Array.isArray(next.groups) ? next.groups.map(group => ({ ...group, nodeIds: group.nodeIds.filter(id => !removed.has(id)) })).filter(group => group.nodeIds.length) : next.groups;
  return { ...next, nodes, ...(groups === undefined ? {} : { groups }) };
}

export function groupRunOutputs(graph, run, newOutputId, { collapsed = false, name, minMembers = 2 } = {}) {
  // Each selected map is a separate input for another node.
  if (run.preprocessProvider === 'fal') return false;
  const grouped = new Set((graph.groups || []).flatMap(group => group.nodeIds)), page = runOutputPage(graph, run), resolve = pageResolver(boardPages(graph));
  // A run whose page was deleted continues on the first page; a group never spans both.
  const existing = new Set(graph.nodes.filter(node => ['image', 'model'].includes(node.type) && resolve(node.page) === page).map(node => node.id));
  // Once the user removes this group, never recreate it during the same run.
  if (run.autoGroupId) {
    const group = (graph.groups || []).find(item => item.id === run.autoGroupId);
    if (!group || !newOutputId || !run.outputIds.includes(newOutputId) || !existing.has(newOutputId) || grouped.has(newOutputId)) return false;
    group.nodeIds.push(newOutputId);
    graph.revision++;
    return true;
  }
  const outputs = [...new Set(run.outputIds.filter(id => existing.has(id) && !grouped.has(id)))];
  if (outputs.length < minMembers) return false;
  const groups = graph.groups ||= [];
  const names = new Set(groups.map(group => group.name));
  let number = 1; while (names.has(`Group ${number}`)) number++;
  const id = crypto.randomUUID();
  // One run's images fold into a slideshow that shows one of them at a time.
  groups.push({ id, name: name || `Group ${number}`, nodeIds: outputs, collapsed, slideshow: !graph.nodes.some(node => outputs.includes(node.id) && node.type === 'model') });
  run.autoGroupId = id;
  graph.revision++;
  return true;
}

// A finished run's own slideshow folds into its card once its last image is in (or the run stops early), so a big batch
// becomes one card instead of a tall column. Returns whether it changed; `graph` is changed in place.
export function foldRunGroup(graph, run) {
  const group = run?.autoGroupId && (graph.groups || []).find(item => item.id === run.autoGroupId);
  if (!group || !group.slideshow || group.collapsed || group.nodeIds.length < 2) return false;
  group.collapsed = true; graph.revision = (graph.revision || 0) + 1;
  return true;
}

// Images that all came from one prompt (its runs, or connections from it): grouping them makes a folded slideshow.
export function onePromptImages(nodes, edges = [], runs = []) {
  const byRun = new Map(runs.map(run => [run.id, run.nodeId])), prompts = new Set();
  for (const node of nodes) {
    if (node?.type !== 'image') return false;
    const sources = edges.filter(edge => edge.target === node.id).map(edge => edge.source);
    const prompt = byRun.get(node.data?.runId) || (sources.length === 1 ? sources[0] : undefined);
    if (!prompt) return false;
    prompts.add(prompt);
  }
  return nodes.length > 1 && prompts.size === 1;
}

// An image card is 310 wide unless someone dragged its corner; the picture keeps its proportions.
export const imageWidths = Object.freeze({ standard: 310, min: 120, max: 2000 });
export const imageWidth = node => node?.type === 'image' && Number.isFinite(node.data?.width) ? node.data.width : imageWidths.standard;
export const captionHeight = node => node.type === 'image' && !node.data?.collapsed ? 24 : 0;
export const nodeSize = node => isAnnotation(node) ? annotationSize(node) : node.data?.collapsed === true ? { width: 72, height: 72 }
  : ['model', 'video'].includes(node.type) ? { width: 310, height: 386 }
  // Upscale's model and size rows, price, and inputs are present even without browser measurements.
  : isUpscale(node) ? { width: node.measured?.width || 310, height: node.measured?.height || 160 }
  : { width: node.measured?.width || imageWidth(node), height: node.measured?.height || (node.type === 'text' ? node.data?.height || 80 : imageWidth(node) * (node.data?.aspect || 1)) };

// Prompt buttons sit below settings; describe nodes have the same model row, while upscale/3D keep their own controls.
// A prompt made from a custom node with variables shows one row per variable under its header.
export const variableRowsHeight = node => { const count = node?.data?.task ? 0 : node?.data?.template?.variables?.length || 0; return count ? 4 + 30 * count : 0; };
export const promptRowHeight = node => (takesGenerationSettings(node) ? 28 : 0) + (isUpscale(node) || isModel3d(node) || isSplit(node) || isExtract(node) || isVectorize(node) || isLayers(node) || isImageControl(node) ? 0 : 39);
// Shared with the canvas, so a server can reserve a prompt's text, settings row and Inputs row without browser measurements.
export function textNodeSize(node, inputs = false, inputCount = 1) {
  if (isUpscale(node)) return nodeSize(node);
  if (isVideo(node)) return { width: 310, height: 440 };
  if (isSplit(node)) return { width: 310, height: splitCardHeight(node.data) };
  if (isExtract(node) || isLayers(node)) return { width: 310, height: extractCardHeight(node.data, inputCount) };
  if (isVectorize(node)) return { width: 310, height: 153 + (['recraft-pro', 'ideogram'].includes(vectorizerOf(node.data)) ? 35 : 0) + 43 * Math.max(0, inputCount - 1) };
  if (isPose(node)) return { width: 310, height: 203 + (selectedMaps(node.data).includes('pose') ? 62 : 0) };
  if (isControlNet(node)) {
    const lines = String(node.data.text || '').split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 44)), 0);
    return { width: 310, height: node.data.height || 374 + Math.min(controlPromptPreviewHeight - controlPromptMinHeight, 16 * (lines - 1)) };
  }
  if (isModel3d(node)) return { width: 310, height: model3dCardHeight(node.data) };
  if (isRetopo(node)) return { width: 310, height: node.data.settingsHidden ? 86 : 290 };
  if (isMocap(node)) return { width: 310, height: 200 };
  if (isMeshyTool(node)) return { width: 310, height: node.data.settingsHidden ? 86 : 330 };
  const rows = variableRowsHeight(node);
  if (node.data?.height) return { width: 310, height: Math.max(node.data.height, 80 + rows) };
  // An empty image prompt shows its two-line placeholder ("Describe the image you want, then click Generate").
  const text = String(node.data?.text || ''), lines = text ? text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 44)), 0) : node.data?.task ? 1 : 2;
  return { width: 310, height: rows + Math.min(310, Math.round(58 + 22.1 * Math.min(lines, 400) + promptRowHeight({ type: 'text', ...node }) + (inputs ? 21.4 : 0))) };
}

// Outputs stay on the page frozen when the run was submitted, or the first page if it is gone.
export const runOutputPage = (graph, run) => resolvePage(boardPages(graph), run.page ?? defaultPageId);

// Read only image headers; usable with both browser Uint8Arrays and Node Buffers.
export function imageSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset, text) => offset + text.length <= bytes.length && [...text].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
  const dimensions = (width, height) => width > 0 && height > 0 ? { width, height } : undefined;
  if (bytes.length >= 24 && tag(0, '\x89PNG\r\n\x1a\n') && tag(12, 'IHDR')) return dimensions(view.getUint32(16), view.getUint32(20));
  if (bytes.length >= 10 && (tag(0, 'GIF87a') || tag(0, 'GIF89a'))) return dimensions(view.getUint16(6, true), view.getUint16(8, true));
  if (tag(0, 'RIFF') && tag(8, 'WEBP')) {
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const length = view.getUint32(offset + 4, true), start = offset + 8;
      if (start + length > bytes.length) return;
      const uint24 = at => bytes[at] + bytes[at + 1] * 256 + bytes[at + 2] * 65536;
      if (tag(offset, 'VP8X') && length >= 10) return dimensions(uint24(start + 4) + 1, uint24(start + 7) + 1);
      if (tag(offset, 'VP8 ') && length >= 10 && tag(start + 3, '\x9d\x01\x2a')) return dimensions(view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff);
      if (tag(offset, 'VP8L') && length >= 5 && bytes[start] === 0x2f) {
        const bits = view.getUint32(start + 1, true);
        return dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
      }
      offset = start + length + (length % 2);
    }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset < bytes.length && bytes[offset] === 0xff) {
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9) return;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) return;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) return;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8) return dimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
      offset += length;
    }
  }
}

export function imageFormat(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return 'jpg';
  if (/^GIF8[79]a$/.test(buffer.subarray(0, 6).toString())) return 'gif';
  if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return 'webp';
  throw new Error('Use a PNG, JPEG, WebP or GIF image.');
}
