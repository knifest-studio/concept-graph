import { objectActions, objectEditNanoOnly, staleObjectEdit } from '../src/object-edits.mjs';
import { discardObjectEdit, prepareObjectEdit } from './segment.mjs';
import { isVideo, videoTask, videoModels, videoRoles, clipRoles, videoAspects, videoResolutions, videoSpeeds, rolesForVideoInput, roleVideoInputs, resolveVideo } from '../src/video-generation.mjs';
import { maxMeshyPrompt, meshInputModes, meshPoses, meshResolutions, meshTextures, meshViews, meshyDetails, meshyTextureResolutions, model3dCounts, model3dDefaults, model3dReasons, model3dVersions, modelerOf, modelSpecs, newModeler, resolveModel3d, rodinTiers, model3dVersionSpecs } from '../src/model3d-generation.mjs';
import { isRetopo, retopoTask, retopoDefaults, retopoPresets, retopoProviders, retopoVersions, retopoTopologies, retopoResolutions, maxRetopoModels, resolveRetopo } from '../src/retopo-generation.mjs';
import { guideTopics } from './guides.mjs';
import { isMeshyTool, maxMeshyActions, maxMeshyEditImages, meshyBends, meshyBodies, meshyCarvings, meshyLayouts, meshyPrinters, meshyReliefs, meshySplitModes, meshyFpsOptions, meshyMotionModes, meshyMotionSources, meshyOpOf, meshyOps, meshySkeletons, meshyTextureModels, meshyToolDefaults, meshyToolTask, meshyUvModes, resolveMeshyTool } from '../src/meshy-tools.mjs';
import { isMocap, mocapDefaults, mocapFpsOptions, mocapTask, mocapTypes, resolveMocap } from '../src/mocap-generation.mjs';
import { connectionProblem, connectedSources, imageWidths, modelSource, nameImageConnections, videoConnectionInputs, videoSource, isSplit, maxSplitImages, splitGrid, splitTask, extractModes, extractTask, extractUsd, isExtract, isLayers, layersTask, maxLayersImages, maxExtractImages, extractModeOf, defaultVectorizer, isVectorize, maxVectorizeImages, setVectorizeOptions, vectorizeOptions, vectorizeTask, vectorizerOf, vectorizers } from '../graph.mjs';
import { controlModels, controlModes, controlRoles, controlSettings, controlnetTask, controlnetUsdPerMegapixel, isControlNet, isImageControl, isPose, maxControlCount, poseTask, poseUsd, poseDetectors, poseDetectorOf, preprocessMaps } from '../graph.mjs';
// What an agent connected over MCP may do. It acts as the person who connected it, with that person's role on each
// board. Board tools run inside the board's room (BoardRoom.mcp), so every edit reaches the people on the board at once.
import { alignNodes, captureSections, detachArrows, estimatedSize, moveCaptured, moveGroup, pruneGroups, sectionContents, wrapBounds } from '../src/canvas.mjs';
import { arrowPalette, boardAuthor, canAttachArrow, canAttachStamp, drawingFromStroke, penPalette, penWidths, reconcileArrows, shapeDefault, shapeKinds, shapePalette, shiftArrow, stamps, stickyPalette, textboxPalette, textboxSize, textboxSizes, textboxWidths, arrowPosition } from '../src/annotations.mjs';
import { withModelGeneration, withSharedGeneration, aspectRatios, byConnection, captionHeight, describeTask, duplicateNodes, generationCapabilities, generationFields, generationFor, generationReasons, nano8kReason, generators, isModel3d, imageSize, imageSizes, maxUpscaleImages, maxModel3dImages, model3dTask, modelers, maxVariants, nanoOnlyRatios, reconcileStampGraph, variableTypes, validVariableName, fitsVariable, maxVariables, maxVariableText, maxVariableOptions, templatePalette, templateSnapshot, upscalers, upscalerOf, isUpscale, upscaleTask, validateGraph, imageName, uniqueImageName, uniqueModelName } from '../graph.mjs';
import { boardPages, defaultPages, maxPages, nextPageName, nodePage, pageContent, pageField, pageName, targetPage } from '../src/pages.mjs';
import { maxSections, nextSectionName, sectionDefault, sectionMinimum, sectionPalette } from '../src/sections.mjs';
import { maxLayer, nextLayer } from '../src/layers.mjs';
import { switchNodeTemplate, setNodeVariable } from '../src/node-template.mjs';
import { upscaleSettings } from './upscale.mjs';
import { mp4Info } from '../src/video-assets.mjs';
import { maxSplitSide, panelLayout, validSplit } from '../src/storyboard-split.mjs';
import { splitPlacement, splitSources } from '../src/split-node.mjs';
import { imageAspect } from '../src/image-edits.mjs';
import { freeSpot as openSpot } from '../src/node-placement.mjs';
import { discardPanels, splitStoredImage } from './split-image.mjs';
import { fbxExportMaxMiB } from './assets.mjs';
import { maxClipName, maxModelClips } from '../src/model-assets.mjs';

// Expected failures carry `expected`: the agent sees the message, and nothing is logged as a fault.
export const fail = message => { throw Object.assign(new Error(message), { expected: true }); };
const text = (description, extra = {}) => ({ type: 'string', description, ...extra });
const number = (description, extra = {}) => ({ type: 'number', description, ...extra });
const integer = (description, extra = {}) => ({ type: 'integer', description, ...extra });
const boolean = description => ({ type: 'boolean', description });
const array = (description, items, extra = {}) => ({ type: 'array', description, items, ...extra });
const object = (properties, required = [], extra = {}) => ({ type: 'object', properties, required, additionalProperties: false, ...extra });
const choice = (description, values) => text(description, { enum: values });
const nullable = schema => ({ ...schema, type: [schema.type, 'null'], ...(schema.enum ? { enum: [...schema.enum, null] } : {}) });
const uuid = '^[\\da-f]{8}-[\\da-f]{4}-[\\da-f]{4}-[\\da-f]{4}-[\\da-f]{12}$';

const boardId = text('Board ID from list_boards', { pattern: uuid });
const itemId = text('Node, connection, group or section ID from get_board', { minLength: 1, maxLength: 120 });
const assetId = text('Image asset ID, as in image nodes or from upload_image', { pattern: '^[\\da-f-]{36}\\.(png|jpg|webp|gif)$' });
const modelAssetId = text('GLB asset ID from upload_model', { pattern: '^[\\da-f-]{36}\\.glb$' });
const videoAssetId = text('MP4 asset ID from upload_video', { pattern: '^[\\da-f-]{36}\\.mp4$' });
const fileAssetId = text('Asset ID of an image, GLB or FBX model, MP4 video or SVG, as in get_board', { pattern: '^[\\da-f-]{36}\\.(png|jpg|webp|gif|glb|fbx|mp4|svg)$' });
const runId = text('Run ID from list_runs', { pattern: uuid });
const templateId = text('Custom node ID from list_templates', { pattern: uuid });
const position = object({ x: number('Canvas x'), y: number('Canvas y') }, ['x', 'y']);
const at = object({ x: number('Canvas x'), y: number('Canvas y') }, ['x', 'y'], { description: 'Top-left corner on the canvas. Omitted, it goes to the right of what the page holds' });
const pageId = text('Page ID from get_board. Needed for new items on boards with several pages; otherwise checked against the nodes', { minLength: 1, maxLength: 120 });
const ids = (description, minItems = 1) => array(description, itemId, { minItems, maxItems: 2000, uniqueItems: true });
const hex = (description, palette) => text(`${description} as #rrggbb${palette ? `; the board's own: ${palette.join(', ')}` : ''}`, { pattern: '^#[0-9a-fA-F]{6}$' });
const layer = number('Layer order on its page; higher draws in front', { minimum: -maxLayer, maximum: maxLayer });
const generator = choice('Who makes the images: codex (the person\'s own Codex), nano-banana (the team\'s Gemini key), or gpt-image (the team\'s OpenAI key). Describe nodes use codex, nano-banana (Gemini), or gpt-image (GPT).', ['codex', generators.nanoBanana, generators.gptImage]);
const variants = integer(`How many images one nano-banana or gpt-image run makes, 1–${maxVariants}; each uses one of the person's daily images, and a run that does not fit starts nothing`, { minimum: 1, maximum: maxVariants });
const generationArgs = {
  settingsFor: choice('Apply these generation settings only to this image model. Omit to set shared values for all models', Object.keys(generationCapabilities)),
  aspectRatio: choice(`Image shape, width:height. nano-banana draws all of them; gpt-image and codex not ${nanoOnlyRatios.join(', ')}; codex takes it as a request in the prompt. default lets the generator choose (the edited image's shape, else square)`, ['default', ...aspectRatios]),
  imageSize: choice('Output size for nano-banana and gpt-image (codex picks its own, about 1.5 MP). nano-banana costs about $0.03 at 1K, $0.05 at 2K, $0.11 at 4K and $0.34 at 8K per image (8K is Nano Banana opaque image output only); gpt-image costs grow with size and quality, and its 4K is experimental. A 4K image still counts as one daily image. default is about 1K', ['default', ...imageSizes]),
  nanoThinking: choice('How long nano-banana thinks before drawing: minimal is fastest, high is most careful (a little more thinking cost); medium is the default', ['minimal', 'medium', 'high']),
  gptQuality: choice('gpt-image render quality: low is cheapest, high costs about four times medium; medium is the default', ['low', 'medium', 'high']),
  nanoOutput: choice('Nano Banana output: image (default) or SVG with editable layers and text', ['image', 'svg']),
  output: choice('Alias for nanoOutput', ['image', 'svg']),
  background: choice('transparent requests an alpha background on nano-banana, gpt-image or codex. It is unavailable with SVG output; normal is the default', ['normal', 'transparent']),
};
function setGeneration(data, args) {
  if (args.output !== undefined) {
    if (args.nanoOutput !== undefined && args.nanoOutput !== args.output) fail('output and nanoOutput must match.');
    args = { ...args, nanoOutput: args.output };
  }
  const given = Object.keys(generationFields).filter(key => args[key] !== undefined);
  const model = args.settingsFor, capabilities = generationCapabilities[model];
  if ((model || given.length) && data.task !== undefined) fail(`${model ? 'settingsFor' : given[0]} applies to image prompts only.`);
  if (!given.length) return;
  if (model) for (const key of given) {
    const values = capabilities[key];
    if (!values.length || (generationFields[key].includes(args[key]) && !values.includes(args[key]))) fail(`${key}: ${args[key]} is not supported by ${model}.`);
  }
  const change = Object.fromEntries(given.map(key => [key, args[key]]));
  const next = model ? withModelGeneration(data, model, change) : withSharedGeneration(data, change);
  if ((!model || model === generators.nanoBanana) && (args.imageSize !== undefined || args.background !== undefined || args.nanoOutput !== undefined)) {
    const nano = generationFor(next, generators.nanoBanana), reason = nano.imageSize === '8K' && nano8kReason(nano);
    if (reason) fail(reason);
  }
  for (const key of Object.keys(data)) if (!Object.hasOwn(next, key)) delete data[key];
  Object.assign(data, next);
}
const modelerArg = choice('3D generator', Object.values(modelers));
const model3dSettings = {
  delight: boolean('Remove baked lighting from the reference when texturing with Tripo'),
  version: choice('Model version: h3.1 for Tripo HD, p2 or p1 for Tripo Smart Mesh, v7.1 (or v6, v6-lite on Meshy’s own API) for Meshy High Detail, t2.5 or t2 for Meshy Smart Topology', Object.keys(model3dVersionSpecs)), texture: choice('Texture quality', meshTextures), pbr: boolean('Generate PBR materials'),
  geometry: choice('Tripo H3.1 geometry quality', ['standard', 'detailed']), quad: boolean('Request quad topology'), faces: integer('Target faces, clamped by model and topology; null means automatic', { minimum: 1, maximum: 5000000 }),
  count: integer('Models per image or combined set', { enum: model3dCounts }), inputs: choice('Separate models or combined views (Tripo H3.1, Smart Mesh, Meshy 7.1, Hunyuan, Rodin; Meshy 7.1 needs only which image is front)', meshInputModes),
  resolution: integer('TRELLIS 2 resolution', { enum: meshResolutions }), tier: choice('Rodin quality tier', Object.keys(rodinTiers)), pose: choice('Meshy pose: as-is keeps the drawn pose, a-pose or t-pose for rigging', meshPoses),
  detail: choice('Meshy 7.1 geometry on Meshy’s own API: standard, 2k (Ultra) or 4k (Ultra, one image only); Ultra adds $0.10', meshyDetails),
  optimize: boolean('Meshy on its own API: remesh to quad/triangle and faces (default true); false keeps the full generated high-poly mesh'),
  textureResolution: choice('Meshy texture size on its own API: 2k (default), 4k or 8k', meshyTextureResolutions),
  views: object({}, [], { description: 'Set views by connected image ID. Null resets a view or the whole map. Unassigned views follow front, left, back, right in connection order.', maxProperties: maxModel3dImages, propertyNames: itemId, additionalProperties: nullable(choice('View of this image', meshViews)) }),
};
const model3dArgs = { modeler: modelerArg, settings: object(Object.fromEntries(Object.entries(model3dSettings).map(([key, schema]) => [key, nullable(schema)])), [], { description: '3D settings to change. A default value or null resets that setting.' }),
  settingsHidden: boolean('Hide the 3D settings on the card') };
const model3dSetup = async (args, env) => ({ fal: upscaleSettings(env).fal, tripo: !!env.TRIPO_API_KEY, meshy: !!env.MESHY_API_KEY });
const model3dApis = prepared => ({ tripoApi: !!prepared?.tripo, meshyApi: !!prepared?.meshy });
function setModel3d(data, args, imageIds) {
  if (args.modeler !== undefined) data.modeler = args.modeler;
  if (args.settingsHidden === true) data.settingsHidden = true;
  if (args.settingsHidden === false) delete data.settingsHidden;
  const modeler = modelerOf({ data });
  for (const [key, value] of Object.entries(args.settings || {})) {
    if (key === 'views') {
      const changes = Object.entries(value || {});
      if (changes.some(([id]) => !imageIds.includes(id))) fail('3D view IDs must be connected image nodes.');
      const views = value === null ? {} : Object.fromEntries(Object.entries({ ...data.meshViews, ...value }).filter(([, view]) => view !== null));
      if (Object.keys(views).length) data.meshViews = views; else delete data.meshViews;
      continue;
    }
    const property = `mesh${key[0].toUpperCase()}${key.slice(1)}`;
    const defaultValue = key === 'version' ? model3dVersions(modeler)[0] : key === 'pbr' ? !modelSpecs[modeler]?.pbrOff : model3dDefaults[property];
    if (value === null || value === defaultValue) delete data[property]; else data[property] = value;
  }
  return data;
}
const retopoProvider = choice('Retopology provider (default Tripo; meshy is Meshy Remesh on the site’s Meshy key)', Object.values(retopoProviders));
const retopoSettings = object({
  version: nullable(choice('Tripo algorithm version', retopoVersions)),
  topology: nullable(choice('Polygon type', retopoTopologies)),
  faces: nullable(integer('Target faces, clamped by provider and topology', { minimum: 1, maximum: 1000000 })),
  uv: nullable(boolean('Unwrap UVs with Tripo v3.0')),
  bake: nullable(boolean('Bake source textures onto the simplified mesh')),
  resolution: nullable(choice('Rodin texture resolution', retopoResolutions)),
  preset: nullable(choice('Meshy adaptive detail instead of faces: ultra, high, medium or low', Object.keys(retopoPresets))),
}, [], { description: 'Retopology settings to change. A default value or null resets that setting.' });
function setRetopo(data, { provider, settings, settingsHidden }) {
  if (provider === retopoProviders.tripo) delete data.retopoProvider;
  else if (provider !== undefined) data.retopoProvider = provider;
  if (settingsHidden === true) data.settingsHidden = true;
  if (settingsHidden === false) delete data.settingsHidden;
  for (const [key, value] of Object.entries(settings || {})) {
    const property = `retopo${key[0].toUpperCase()}${key.slice(1)}`;
    if (value === null || value === retopoDefaults[property]) delete data[property]; else data[property] = value;
  }
  return data;
}
// A Mocap node stores only what differs from Full body at 30 fps.
// Meshy tools (src/meshy-tools.mjs): one operation on one connected model card, on the site's Meshy key.
const meshyOperation = choice('Meshy operation: edit (reshape from text, untextured model), retexture, rig, animate (a card Meshy rigged), uv (unwrap), split (a card per part), repair (for printing), analyze (printability, free), or relief (one image, no model)', meshyOps);
const meshyToolSettings = object({
  textureModel: nullable(choice('Retexture: meshy-7 (default), meshy-6-lite (2K) or meshy-n1 (images only, 2K, no PBR)', meshyTextureModels)),
  textureResolution: nullable(choice('Retexture: 2k (default), 4k or 8k (meshy-7 only)', ['2k', '4k', '8k'])), pbr: nullable(boolean('Retexture: PBR maps (default true)')),
  uv: nullable(choice('Retexture: auto (default), preserve or regenerate the UVs', meshyUvModes)),
  body: nullable(choice('Rig: biped (default) or quadruped', meshyBodies)), skeleton: nullable(choice('Rig: biped skeleton template (default mixamo)', meshySkeletons)),
  height: nullable(number('Rig: height in meters; null keeps the model’s size', { minimum: .01, maximum: 1000 })), fingers: nullable(boolean('Rig: finger bones (biped, triangle mesh)')),
  motion: nullable(choice('Animate: library moves (default) or text (Text to Motion, biped)', meshyMotionSources)),
  actions: nullable(array(`Animate: 1–${maxMeshyActions} library action IDs from list_meshy_animations, joined in order`, integer('Action ID', { minimum: 0 }), { minItems: 1, maxItems: maxMeshyActions, uniqueItems: true })),
  duration: nullable(number('Animate from text: seconds, 2–10 in 0.5 steps (default 4)', { minimum: 2, maximum: 10 })), motionMode: nullable(choice('Animate from text: prime (default, 10 credits) or swift (3)', meshyMotionModes)),
  fps: nullable(integer('Animate from the library: frame rate of the FBX (24, 25, 30 or 60; null keeps Meshy’s)', { enum: [...meshyFpsOptions] })),
  splitMode: nullable(choice('Split: auto (default) or by_parts (text names 1–10 parts)', meshySplitModes)), keepTexture: nullable(boolean('Split: keep the texture on the parts (default true)')),
  layout: nullable(choice('Split: assembled (default) or on_plate', meshyLayouts)), connectors: nullable(boolean('Split: mortise-and-tenon connectors at the cuts')),
  printer: nullable(choice('Repair or check for printing: fdm (default), sla or full_color', meshyPrinters)), printHeight: nullable(number('Repair or check: print height in mm, 1–1000', { minimum: 1, maximum: 1000 })),
  relief: nullable(choice('Relief: low (default, shallow) or high (deep)', meshyReliefs)), reliefSize: nullable(number('Relief: longer side in mm, 20–250 (default 60)', { minimum: 20, maximum: 250 })),
  carving: nullable(choice('Relief: emboss (default) or engrave', meshyCarvings)), bend: nullable(choice('Relief: off (default), convex or concave', meshyBends)), color: nullable(boolean('Relief: color it from the image')),
}, [], { description: 'Meshy tool settings to change. A default value or null resets that setting.' });
function setMeshyTool(data, { operation, toolSettings, settingsHidden }) {
  if (operation !== undefined) { if (operation === meshyOpOf({ data: {} })) delete data.meshyOp; else data.meshyOp = operation; }
  if (settingsHidden === true) data.settingsHidden = true;
  if (settingsHidden === false) delete data.settingsHidden;
  for (const [key, value] of Object.entries(toolSettings || {})) {
    const property = `tool${key[0].toUpperCase()}${key.slice(1)}`;
    if (value === null || JSON.stringify(value) === JSON.stringify(meshyToolDefaults[property])) delete data[property]; else data[property] = value;
  }
  return data;
}
const meshyToolSources = (graph, item) => {
  const byId = new Map(graph.nodes.map(node => [node.id, node])), sources = connectedSources(graph.edges, item.id).map(id => byId.get(id));
  return [sources.filter(node => node?.type === 'model').map(modelSource), sources.filter(node => node?.type === 'image').map(node => ({ nodeId: node.id, asset: node.data.asset, label: node.data.caption || 'Image' }))];
};
const mocapBody = choice('Body to track: full_body (default) or upper_body', mocapTypes);
const mocapFps = integer('Frame rate of the FBX animation (default 30)', { enum: [...mocapFpsOptions] });
function setMocap(data, { body, fps }) {
  for (const [value, key] of [[body, 'mocapType'], [fps, 'mocapFps']]) if (value !== undefined) { if (value === mocapDefaults[key]) delete data[key]; else data[key] = value; }
  return data;
}
const mocapSources = (graph, item) => {
  const videos = new Map(graph.nodes.filter(node => node.type === 'video').map(node => [node.id, node]));
  return connectedSources(graph.edges, item.id).filter(source => videos.has(source)).map(source => videoSource(videos.get(source)));
};
const videoModel = choice('Video model', Object.keys(videoModels));
const videoSettings = object({ duration: integer('Requested seconds (kept when clamped)', { minimum: 1, maximum: 120 }), resolution: choice('Requested resolution', videoResolutions),
  aspectRatio: choice('Requested shape; auto (default) follows the inputs', ['auto', ...videoAspects]), audio: boolean('Generate audio where supported; otherwise the soundtrack is unchanged') });
function setVideoSettings(data, settings = {}) {
  for (const [from, to] of [['duration', 'duration'], ['resolution', 'videoResolution'], ['aspectRatio', 'videoAspectRatio'], ['audio', 'videoAudio']]) if (settings[from] !== undefined) data[to] = settings[from];
}
const end = object({ x: number('Canvas x of a free end'), y: number('Canvas y of a free end'), nodeId: text('Node this end holds on to: a prompt, image, sticky, shape or text box', { minLength: 1, maxLength: 120 }) }, [], { description: 'An arrow end: a node to hold on to, or a point' });
const templateFields = { name: text('Custom node name', { minLength: 1, maxLength: 80 }), instructions: text('Instructions added to every prompt made from it', { maxLength: 100000 }),
  assets: array('Reference image asset IDs, in order', assetId, { maxItems: 10 }), color: hex('Tag colour', templatePalette),
  variables: array('Variables: values each prompt made from it sets for itself, filled in wherever the instructions say {{name}}. Pass the whole list; an empty list removes them', object({
    name: text('Name the instructions mention as {{name}}: letters, digits, spaces, - and _', { minLength: 1, maxLength: 40 }), type: choice('text, number, or choice (one of options)', variableTypes),
    value: { type: ['string', 'number'], description: 'Value new prompts start with: a string for text, a number for number, one of options for choice', maxLength: maxVariableText },
    options: array('What a choice offers', text('Option', { minLength: 1, maxLength: 200 }), { minItems: 1, maxItems: maxVariableOptions, uniqueItems: true }) }, ['name', 'type', 'value']), { maxItems: maxVariables }) };
const variableValues = object({}, [], { description: 'Values for the variables of the prompt’s custom node, by name, e.g. {"style": "noir", "count": 3}; null puts one back to its starting value. See the node’s data.template.variables',
  maxProperties: maxVariables, additionalProperties: { type: ['string', 'number', 'null'], maxLength: maxVariableText } });
const graphNode = { ...object({ id: itemId, type: text('text (a prompt), image, model, video, drawing, sticky, stamp, shape, arrow or textbox (plain text)'), position, page: pageId, z: layer, data: { type: 'object', properties: {}, additionalProperties: true } }, ['id', 'type', 'position', 'data']), additionalProperties: true };
const graphEdge = { ...object({ id: itemId, source: itemId, target: itemId }, ['id', 'source', 'target']), additionalProperties: true };
const graphGroup = { ...object({ id: itemId, name: text('Group name', { minLength: 1, maxLength: 80 }), nodeIds: ids('Member node IDs'), collapsed: boolean('Folded'), slideshow: boolean('Folded, shows one image at a time'), slide: text('Image the folded slideshow shows', { minLength: 1, maxLength: 120 }) }, ['id', 'name', 'nodeIds', 'collapsed']), additionalProperties: true };
const graphSection = object({ id: itemId, name: text('Section name', { minLength: 1, maxLength: 80 }), x: number('Left edge'), y: number('Top edge'), width: number('Width', { minimum: sectionMinimum.width }), height: number('Height', { minimum: sectionMinimum.height }), color: hex('Background', sectionPalette), page: pageId }, ['id', 'name', 'x', 'y', 'width', 'height']);
const graphPage = object({ id: text('Page ID', { minLength: 1, maxLength: 120 }), name: text('Page name', { minLength: 1, maxLength: 80 }) }, ['id', 'name']);

export const tools = [];
// `access` is the role a board tool needs: view or edit; account tools are answered by the Worker (cloud/mcp.mjs).
// `work` runs in the Worker before the room, for heavy work the room's memory should not hold, and hands its result to
// `run` as ctx.prepared; `discard` undoes it when the room refuses.
function define(name, description, properties, required, { access = 'edit', account = false, run, prepare, work, discard, destructive = false, writes = access !== 'view' } = {}) {
  const board = !account;
  tools.push({ name, description, inputSchema: object(board ? { boardId, ...properties } : properties, board ? ['boardId', ...required] : required),
    annotations: { readOnlyHint: !writes, destructiveHint: destructive, idempotentHint: !writes, openWorldHint: false }, access, account, run, prepare, work, discard });
}
export const toolByName = new Map();

export function checkArgs(value, schema, label = 'arguments') {
  if (Array.isArray(schema.type)) {
    if (value === null) return;
    // A value that may be text or a number is checked as the one it is.
    schema = { ...schema, type: schema.type.find(type => type === typeof value) || schema.type[0] };
  }
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object.`);
    for (const key of schema.required || []) if (!(key in value)) fail(`${label}.${key} is required.`);
    if (schema.maxProperties !== undefined && Object.keys(value).length > schema.maxProperties) fail(`${label} has too many properties.`);
    for (const [key, item] of Object.entries(value)) {
      if (schema.propertyNames) checkArgs(key, schema.propertyNames, `${label} property name`);
      const field = Object.hasOwn(schema.properties, key) ? schema.properties[key] : schema.additionalProperties;
      if (!field) fail(`${label}.${key} is not supported.`);
      if (field !== true) checkArgs(item, field, `${label}.${key}`);
    }
  } else if (schema.type === 'string') {
    if (typeof value !== 'string' || (schema.minLength !== undefined && value.length < schema.minLength) || (schema.maxLength !== undefined && value.length > schema.maxLength)
      || (schema.pattern && !new RegExp(schema.pattern).test(value)) || (schema.enum && !schema.enum.includes(value))) fail(`${label} is invalid.`);
  } else if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isSafeInteger(value)) || (schema.minimum !== undefined && value < schema.minimum) || (schema.maximum !== undefined && value > schema.maximum) || (schema.enum && !schema.enum.includes(value))) fail(`${label} must be a valid number.`);
  } else if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') fail(`${label} must be true or false.`);
  } else if (schema.type === 'array') {
    if (!Array.isArray(value) || (schema.minItems !== undefined && value.length < schema.minItems) || (schema.maxItems !== undefined && value.length > schema.maxItems) || (schema.uniqueItems && new Set(value.map(item => JSON.stringify(item))).size !== value.length)) fail(`${label} is invalid.`);
    value.forEach((item, index) => checkArgs(item, schema.items, `${label}[${index}]`));
  }
}

const ensure = (items, wanted, label) => {
  const map = new Map(items.map(item => [item.id, item]));
  for (const id of wanted) if (!map.has(id)) fail(`${label} not found: ${id}`);
  return map;
};
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const sizeOf = node => estimatedSize(node);

// New things go to the right of what the page already holds, unless the agent says where.
function freeSpot(graph, page) {
  const nodes = pageContent(graph, page).nodes;
  if (!nodes.length) return { x: 0, y: 0 };
  let right = -Infinity, top = Infinity;
  for (const node of nodes) { right = Math.max(right, node.position.x + sizeOf(node).width); top = Math.min(top, node.position.y); }
  return { x: Math.round(right + 80), y: Math.round(top) };
}
function addNode(ctx, type, data, page, where, { author = true } = {}) {
  const nodeId = id(), by = author && boardAuthor(ctx.user);
  ctx.graph.nodes.push({ id: nodeId, type, position: where || freeSpot(ctx.graph, page), z: nextLayer(ctx.graph.nodes), data: { ...data, createdAt: now(), ...(by ? { author: by } : {}) }, ...pageField(page) });
  return { nodeId, pageId: page };
}
const node = (ctx, nodeId) => ensure(ctx.graph.nodes, [nodeId], 'Node').get(nodeId);
const centre = item => { const { width, height } = sizeOf(item); return { x: item.position.x + width / 2, y: item.position.y + height / 2 }; };
function setGenerator(data, value) { if (data.objectEdit && value !== generators.nanoBanana) fail(objectEditNanoOnly); if (Object.values(generators).includes(value)) data.generator = value; else delete data.generator; }
function setVariants(data, value) { if (value > 1) data.variants = value; else delete data.variants; }
// What the agent reads: every item with its page, and nodes with the size the canvas gives them before measuring.
const shownNode = (item, pages) => ({ ...item, page: nodePage(item, pages), size: sizeOf(item) });
const runBrief = ({ snapshot, prompt, images, inputs, target, diagnostics, ...run }) => run;
const onPage = ({ page, ...item }) => ({ ...item, ...(page === undefined ? {} : pageField(page)) });

// Deleted nodes take their attached stamps along; arrows that held on to them keep that end where it was.
function removeNodes(graph, doomed) {
  for (const item of graph.nodes) if (item.type === 'stamp' && doomed.has(item.data.attachedTo)) doomed.add(item.id);
  const before = graph.nodes;
  graph.nodes = detachArrows(before, before.filter(item => !doomed.has(item.id)));
  graph.edges = graph.edges.filter(edge => !doomed.has(edge.source) && !doomed.has(edge.target));
  graph.groups = pruneGroups(graph.groups || [], graph.nodes);
}

// The image's shape and pixel size, read from the start of its file.
async function imageShape(env, asset) {
  const object = await env.FILES.get(`assets/${asset}`, { range: { offset: 0, length: 256 * 1024 } });
  if (!object) fail(`Image not found: ${asset}. Upload it with upload_image first.`);
  const size = imageSize(new Uint8Array(await object.arrayBuffer()));
  return size?.width && size?.height ? { aspect: Math.min(10, Math.max(0.1, size.height / size.width)), pixels: { width: size.width, height: size.height } } : {};
}
async function assetsExist(env, assets = []) {
  for (const asset of assets) if (!await env.FILES.head(`assets/${asset}`)) fail(`Image not found: ${asset}. Upload it with upload_image first.`);
}
// The reasons a list of variables cannot be saved, in words an agent can act on.
function checkedVariables(list) {
  const names = new Set();
  for (const variable of list) {
    const { name, type, value, options } = variable;
    if (!validVariableName(name)) fail(`“${name}” cannot be a variable name: use letters, digits, spaces, - and _, starting and ending with a letter, digit or _.`);
    if (names.has(name.toLowerCase())) fail(`Two variables are named “${name}”.`);
    names.add(name.toLowerCase());
    if (type !== 'choice' && options !== undefined) fail(`options apply to choice variables only (“${name}” is ${type}).`);
    if (type === 'choice' && (!options?.length || options.some(option => !option.trim()))) fail(`Choice variable “${name}” needs options, none of them blank.`);
    if (!fitsVariable(variable, value)) fail(type === 'number' ? `“${name}” needs a number as its value.` : type === 'choice' ? `The value of “${name}” must be one of its options.` : `“${name}” needs a text value.`);
  }
  return list;
}
// Sets values on a prompt made from a custom node; `item.data` is changed in place.
function setVariables(item, values) {
  const variables = item.type === 'text' && item.data.template?.variables || [];
  if (!variables.length) fail('variables apply to prompts made from a custom node that has variables.');
  let next = item;
  for (const [name, given] of Object.entries(values)) {
    const variable = variables.find(value => value.name === name) || fail(`This prompt’s custom node has no variable “${name}”. It has: ${variables.map(value => value.name).join(', ')}.`);
    const value = given === null ? variable.value : given;
    if (!fitsVariable(variable, value)) fail(variable.type === 'number' ? `“${name}” takes a number.` : variable.type === 'choice' ? `“${name}” takes one of: ${variable.options.join(', ')}.` : `“${name}” takes text.`);
    next = setNodeVariable(next, name, value);
  }
  if (next.data.variables) item.data.variables = next.data.variables;
  else delete item.data.variables;
}
const templateOf = (ctx, value) => ctx.templates.find(item => item.id === value) || fail('Custom node not found. Use list_templates.');

define('whoami', 'Show who this agent is signed in as, generator setup and access, and the shared allowance left today. model3d.tripo says whether Tripo Retopology and Smart Mesh multiview are configured; model3d.meshy whether Meshy runs on Meshy’s own API (Ultra detail, Optimize, texture sizes, Meshy 6, Meshy Remesh); mocap says whether Mocap (AIMoCap) is, and follows the 3D access.', {}, [], { access: 'view', account: true });
define('get_guide', 'Step-by-step playbook for leading someone from an idea to a finished 3D model (concepts, 3D generation, optimize, texture, rig, animate, print, export), with the tools to call and current prices. Call it only when the person wants a 3D model.',
  { topic: choice('Guide to read', guideTopics) }, ['topic'], { access: 'view', account: true });
define('list_boards', 'List the cloud boards this person can open, newest first, with their role on each (owner, edit or view).', {}, [], { access: 'view', account: true });
define('create_board', 'Create an empty private board owned by this person.', { name: text('Board name', { minLength: 1, maxLength: 80 }) }, ['name'], { account: true });
define('rename_board', 'Rename a board. Only its owner can.', { boardId, name: text('New board name', { minLength: 1, maxLength: 80 }) }, ['boardId', 'name'], { account: true });
define('delete_board', 'Delete a board for everyone. It stays in its owner’s Recently deleted for 30 days, where they can restore it, and is then erased. Only its owner can, and only by repeating its exact current name. Ask the user first.', { boardId, confirmName: text('The board’s exact current name', { minLength: 1, maxLength: 80 }) }, ['boardId', 'confirmName'], { account: true, destructive: true });
const linkAdvice = 'Leave out data to get a one-time upload link instead: send the file from your shell with the curl command it gives (the link lasts 15 minutes and stores one file) and read the asset ID from its answer. Prefer the link whenever you can run commands, because base64 data passes the whole file through your context.';
define('upload_image', `Upload a PNG, JPEG, WebP or GIF and get its asset ID for add_image_node, a custom node or a model poster. ${linkAdvice} Through the link an image can be 30 MB, as base64 20 MB.`, { data: text('The image file, base64-encoded. Leave out to get an upload link', { minLength: 8, maxLength: 28 * 1024 * 1024 }) }, [], { account: true });
define('upload_model', `Upload a GLB for a cloud board you can edit and get its asset ID for add_model_node. No generator access or cost. ${linkAdvice} Through the link a model can be 80 MB, as base64 20 MB.`, { boardId, data: text('GLB file, base64-encoded. Leave out to get an upload link', { minLength: 8, maxLength: 28 * 1024 * 1024 }) }, ['boardId'], { account: true });
define('upload_video', 'Get a one-time link to upload an MP4 (at most 128 MB) for a cloud board you can edit: send the file from your shell with the curl command it gives (the link lasts 15 minutes), then place the asset ID from its answer with add_video_clip. No generator access or cost.', { boardId }, ['boardId'], { account: true });
define('get_file_links', `Get hour-long download links for files used on a board you can open: images, layered SVGs, GLB or FBX models, and MP4 videos by asset ID. Your shell can save the files without passing bytes through your context. format: fbx exports GLBs up to ${fbxExportMaxMiB} MiB, subject to a geometry limit, and caches the result. Draco, meshopt and KTX2 without an embedded PNG/JPEG fallback are unsupported. Stored FBX, images and videos download as usual. To look at an image, use get_image.`,
  { boardId, assets: array('Asset IDs used on that board (from get_board, get_run or list_templates)', fileAssetId, { minItems: 1, maxItems: 20, uniqueItems: true }), format: choice('Convert stored GLB models to FBX', ['fbx']) }, ['boardId', 'assets'], { access: 'view', account: true, writes: false });
define('get_image', 'Look at images on a board you can open: returns each as image content. Pass boardId with nodeId, or with asset IDs used on that board (image nodes, model or video posters, custom-node references). Uses the board preview (at most 1024 px) when one exists; pass original for full size.', { boardId, nodeId: itemId, assets: array('Image asset IDs from image nodes or poster IDs from model nodes', assetId, { minItems: 1, maxItems: 6, uniqueItems: true }), original: boolean('Return the original files instead of previews') }, ['boardId'], { access: 'view', account: true });

define('get_board', 'Read a board as it is now: pages, nodes (each with its page and estimated size on the canvas), connections, groups, sections, custom nodes and recent generations, plus the revision apply_graph needs. Prompts are text nodes; their generation settings may be per generator (nanoImageSize, gptAspectRatio and the like) over the shared aspectRatio, imageSize and background. Images are image nodes whose asset get_image shows. Vectorize nodes have task vectorize and optional vectorizer (recraft-pro by default), vectorizeStacking and vectorizeDetail. Vectorized and layered image outputs have a PNG in data.asset and an SVG in data.svg.asset, which get_file_links downloads. An editable skeleton stores its normalized body/hand/face coordinates in data.poseMap.parts and its PNG in data.asset. Preprocessed image cards can have data.mapKind depth, canny or normal. Video nodes have an MP4 asset, optional poster, duration and optional width/height/fps. Uploaded videos have uploaded:true and fileName; generated videos have videoModel, videoResolution, endpoint and approximate usd. Connect either to a Video prompt; #n numbers images and videos together. A 3D prompt has a modeler (hunyuan/trellis/rodin/tripo/tripoSmart/meshy/meshySmart) and any requested mesh settings and views; a Meshy one’s text is its Text to 3D prompt when no image is connected, else its texture prompt. A Retopology node has task retopo and its requested retopo settings. A Meshy tools node has task meshyTool, meshyOp (edit, retexture, rig, animate; retexture when absent), its text and tool* settings, one connected model card and optional image cards; its model cards keep meshyTask (and meshyRig on clips), toolSettings, animated:true on clips that play, and fbx for Meshy’s own FBX. A Mocap node has task mocap, one connected video and optional mocapType (upper_body) and mocapFps (24/60/120). Models have a GLB or FBX asset, name, optional poster, applied meshSettings or retopoSettings, uploaded (boolean), fileName (original upload name), source {nodeId, name}, bytes (file size), usd (per-model charge), createdAt and author. A Mocap result is an FBX with animated:true, mocapSettings {mocapType, fps, durationSec}, preview (AIMoCap’s MP4, previewBytes) and source naming its video; get_file_links downloads both. Older models may lack these facts; recent runs can supply generator and timing. get_image with boardId and nodeId shows their poster. A section holds whatever lies inside it and stores no member list.',
  { pageId: text('Only this page', { minLength: 1, maxLength: 120 }), runs: integer('How many recent generations to include (default 20)', { minimum: 0, maximum: 500 }) }, [], { access: 'view', run: ctx => {
    const { graph, args } = ctx, pages = boardPages(graph);
    if (args.pageId !== undefined && !pages.some(page => page.id === args.pageId)) fail(`Page not found: ${args.pageId}.`);
    const nodes = graph.nodes.map(item => shownNode(item, pages)).filter(item => args.pageId === undefined || item.page === args.pageId), kept = new Set(nodes.map(item => item.id));
    return { revision: ctx.revision, pages, nodes, edges: graph.edges.filter(edge => kept.has(edge.source)).sort(byConnection), groups: (graph.groups || []).filter(group => group.nodeIds.some(item => kept.has(item))),
      sections: (graph.sections || []).map(section => ({ ...section, page: nodePage(section, pages) })).filter(section => args.pageId === undefined || section.page === args.pageId),
      templates: ctx.templates.map(({ id: templateId, name, color }) => ({ id: templateId, name, color })), runCount: graph.runs.length + (ctx.archived || 0), runs: graph.runs.slice(-(args.runs ?? 20)).map(runBrief) };
  } });
define('list_runs', 'List recent generations with their status, newest last.', { limit: integer('How many (1–200, default 50)', { minimum: 1, maximum: 200 }) }, [], { access: 'view', run: ({ graph, args, archived = 0 }) => ({ total: graph.runs.length + archived, runs: graph.runs.slice(-(args.limit || 50)).map(runBrief) }) });
define('get_node', 'Read a node on the board, including Vectorize settings and the SVG file reference when the node has an SVG.', { nodeId: itemId }, ['nodeId'], { access: 'view', run: ctx => shownNode(node(ctx, ctx.args.nodeId), boardPages(ctx.graph)) });
define('get_run', 'Get one generation in full, including downloadable SVGs on its outputs.', { runId }, ['runId'], { access: 'view', run: ({ graph, args, prepared }) => {
  // The room looks up one that is no longer on the board (run-archive.mjs).
  const run = graph.runs.find(run => run.id === args.runId) || (prepared?.id === args.runId ? prepared : fail('Generation not found.'));
  const ids = new Set(run.outputIds || []), svgFiles = graph.nodes.filter(node => ids.has(node.id) && node.type === 'image' && node.data.svg).map(node => ({ nodeId: node.id, ...node.data.svg }));
  return svgFiles.length ? { ...run, svgFiles } : run;
} });
define('list_templates', 'List the board’s custom nodes: reusable prompts with instructions and reference images.', {}, [], { access: 'view', run: ctx => ({ templates: ctx.templates }) });

define('add_text_node', 'Add a prompt. Connect images or other prompts into it with connect_nodes, then generate with start_run. With describe, it writes a description of the images connected to it instead.',
  { text: text('Prompt text; for a describe node, an optional focus', { maxLength: 100000 }), position: at, pageId, generator, variants, ...generationArgs, describe: boolean('Make a describe (image-to-text) node') }, ['text'], { run: ctx => {
    const { args } = ctx, data = { text: args.text, ...(args.describe ? { task: describeTask } : {}) };
    setGenerator(data, args.generator); setVariants(data, args.variants); setGeneration(data, args);
    return addNode(ctx, 'text', data, targetPage(ctx.graph, args.pageId), args.position, { author: false });
  } });
const upscaleSize = integer('2 or 4, or 8 with Nano Banana', { enum: [2, 4, 8] });
const upscaleProvider = choice('Who upscales', Object.values(upscalers));
define('add_upscale_node', 'Add an upscale node fed by images on the board, then run it with start_run: each image comes back larger, beside the node, labelled with its new size. nano-banana directly upsamples to 2K, 4K or 8K (about $0.05, $0.11 or $0.34, plus a 2K pass for smaller 8K inputs); when the site has them on, topaz keeps the image as it is (about $0.08 an image, as in Krea) and seedvr restores detail (about $0.02). scale is 2 or 4, or 8 with nano-banana and opaque sources. It runs on the team’s keys within the person’s daily images.',
  { imageIds: array('Images to upscale, on one page', itemId, { minItems: 1, maxItems: maxUpscaleImages, uniqueItems: true }), upscaler: upscaleProvider, scale: upscaleSize, position: at }, ['imageIds'], { prepare: async (args, env) => ({ fal: upscaleSettings(env).fal }), run: ctx => {
    const { args, graph } = ctx, found = ensure(graph.nodes, args.imageIds, 'Node'), upscaler = args.upscaler || (ctx.prepared.fal && args.scale !== 8 ? upscalers.topaz : upscalers.nanoBanana);
    if (args.scale === 8 && upscaler !== upscalers.nanoBanana) fail('Only Nano Banana supports 8K upscaling.');
    if (upscaler !== upscalers.nanoBanana && !ctx.prepared.fal) fail('Topaz and SeedVR2 are off on this site for now. Use nano-banana.');
    if (args.imageIds.some(nodeId => found.get(nodeId).type !== 'image')) fail('Upscale images only.');
    if (args.scale === 8 && args.imageIds.some(id => /\.gif$/i.test(found.get(id).data.asset))) fail(generationReasons.opaque8k);
    const page = targetPage(graph, undefined, args.imageIds), source = found.get(args.imageIds[0]);
    const where = args.position || { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) };
    const added = addNode(ctx, 'text', { text: '', task: upscaleTask, upscaler, scale: args.scale || 2 }, page, where, { author: false });
    for (const nodeId of args.imageIds) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
    return added;
  } });
define('add_video_node', 'Add one Video generator with a model picker (minimax, omni, kling, seedance). Costs are approximate per second; use start_run to spend the team fal key. Each run counts as one daily image and toward the shared budget. Input roles are stored by source node ID; videos default to Reference, with Seedance-only Edit/Extend. Images: the first defaults to Start, the second to End, later inputs to Reference. Incompatible roles block Run; settings are kept and visibly clamped. Alt-drag duplicates for model comparison.',
  { prompt: text('Video prompt; use #1, #2 for connected input numbers', { minLength: 1, maxLength: 100000 }), model: videoModel, settings: videoSettings,
    imageInputs: array('Image nodes with persistent roles, in connection order', object({ nodeId: itemId, role: choice('Image role', videoRoles) }, ['nodeId']), { maxItems: 30 }), videoInputs: array('Video nodes (uploaded or generated), connected after the images', object({ nodeId: itemId, role: choice('Video role; Edit/Extend are Seedance only', clipRoles) }, ['nodeId']), { maxItems: 10 }), position: at, pageId }, ['prompt'], { prepare: async (args, env) => ({ fal: upscaleSettings(env).fal }), run: ctx => {
      const { args, graph } = ctx, inputs = [...(args.imageInputs || []), ...(args.videoInputs || [])], ids = inputs.map(input => input.nodeId), found = ensure(graph.nodes, ids, 'Node');
      if (!ctx.prepared.fal) fail('Video generation isn’t set up on this site. Ask the site owner to add a fal.ai key.');
      if (new Set(ids).size !== ids.length || (args.imageInputs || []).some(input => found.get(input.nodeId).type !== 'image') || (args.videoInputs || []).some(input => found.get(input.nodeId).type !== 'video')) fail('Video inputs must be distinct nodes of the declared kind.');
      const data = { text: args.prompt, task: videoTask, videoModel: args.model || 'minimax', videoRoles: Object.fromEntries(inputs.map((input, index) => [input.nodeId, input.role || (found.get(input.nodeId).type === 'video' ? 'reference' : index === 0 ? 'start' : index === 1 ? 'end' : 'reference')])) };
      setVideoSettings(data, args.settings);
      const added = addNode(ctx, 'text', data, targetPage(graph, args.pageId, ids), args.position, { author: false });
      for (const source of ids) graph.edges.push({ id: id(), source, target: added.nodeId });
      return { ...added, generation: resolveVideo({ data }, roleVideoInputs({ data }, inputs.map((input, index) => ({ ...videoSource(found.get(input.nodeId)), number: index + 1 })))) };
    } });
define('add_model3d_node', 'Add a 3D generator with up to 4 image nodes on one page. Leave out imageIds to connect images later. Generate separately per image or combine 2–4 views with Tripo H3.1, Smart Mesh P2/P1, Hunyuan or Rodin. count repeats each call 1, 2 or 4 times. Run with start_run on shared daily and monthly limits. Smart Mesh multiview and lighting removal on H3.1 or P1 use the site’s Tripo API key. P2 with separate images supports lighting removal on fal. Its prices are estimates until actual credits are reported. A quad model can download as FBX. Per model, Tripo H3.1 (default) costs $0.20 without texture, $0.30 standard, $0.40 HD, plus $0.20 detailed geometry and $0.05 quads. Tripo Smart Mesh P2 costs $1.00/$1.10/$1.20/$1.30 for none/standard/HD/8K, with quads included. P1 costs $0.40 without texture or $0.50 with. Meshy 7.1 costs $0.80 untextured or $1.20 textured (quads or triangles up to 300,000 faces, A/T pose, 1–4 images with the front first); Meshy T2.5 costs $0.20 or $0.60 (low-poly triangles up to 30,000, parts split, one image). With the site’s Meshy key (whoami model3d.meshy) Meshy runs on Meshy’s own API in credits at $0.02: 7.1 and 6 cost $0.40 a mesh, 6 Lite, T2.5 and T2 $0.10, plus $0.20 for a 2K/4K texture or $0.30 for 8K and $0.10 for Ultra detail; settings detail, optimize (false keeps the high-poly mesh) and textureResolution apply there, and prices settle at reported credits. There, text without imageIds makes the model from text (Meshy Text to 3D, same prices and settings, Smart Topology included); with images, text is a texture prompt for a textured model. Hunyuan costs $0.375, plus $0.15 each for PBR, extra views and a custom face count (40,000–1,500,000); no texture is allowed. TRELLIS costs $0.25/$0.30/$0.35 at resolution 512/1024/1536, and faces there means vertices (5,000–2,000,000). Rodin costs $0.40 with tier, PBR or shaded or no texture, and fixed quad or triangle counts.',
  { imageIds: array('Connected image nodes in order', itemId, { maxItems: maxModel3dImages, uniqueItems: true }), ...model3dArgs,
    text: text('Meshy only: with no image, what to make (Text to 3D); with images, a texture prompt. At most 800 characters', { maxLength: maxMeshyPrompt }),
    position: at, pageId }, [], { prepare: model3dSetup, run: ctx => {
    const { args, graph } = ctx, imageIds = args.imageIds || [], found = ensure(graph.nodes, imageIds, 'Node');
    if (imageIds.some(nodeId => found.get(nodeId).type !== 'image')) fail('Connect image nodes to turn into 3D.');
    const page = targetPage(graph, args.pageId, imageIds), source = found.get(imageIds[0]);
    const data = setModel3d({ text: args.text || '', task: model3dTask, modeler: newModeler }, args, imageIds);
    const resolved = resolveModel3d({ data }, imageIds.map(nodeId => ({ nodeId })), model3dApis(ctx.prepared));
    if (resolved.text && !ctx.prepared.meshy) fail(model3dReasons.meshyText);
    if (resolved.provider === 'tripo' && !ctx.prepared.tripo) fail(resolved.issues[0].reason);
    if (resolved.spec.meshyOnly && !ctx.prepared.meshy) fail(model3dReasons.meshyKey);
    if (resolved.provider === 'fal' && !ctx.prepared.fal) fail('3D generation isn’t set up on this site. Ask the site owner to add a fal.ai key.');
    const added = addNode(ctx, 'text', data, page, args.position || (source && { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) }), { author: false });
    for (const nodeId of imageIds) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
    return { ...added, generation: resolved };
  } });
define('add_retopo_node', 'Add a Retopology node fed by up to four GLB or FBX model nodes on one page. Use start_run to make one low-poly model per input on the shared 3D allowance. Tripo costs $0.10–$0.40 per model and uses the site Tripo key. Rodin Low Poly costs $0.20 per model and uses fal.ai. Meshy Remesh (provider meshy) costs $0.10 per model on the site Meshy key: quads or triangles at 100–300,000 faces (default 30,000) or a preset, textures kept; a model Meshy made in the last 3 days goes by its Meshy task, others by link. This is how a high-poly Meshy model gets optimized.',
  { modelIds: array('Connected model nodes in order', itemId, { maxItems: maxRetopoModels, uniqueItems: true }), provider: retopoProvider, settings: retopoSettings,
    settingsHidden: model3dArgs.settingsHidden, position: at, pageId }, [], { prepare: model3dSetup, run: ctx => {
    const { args, graph } = ctx, modelIds = args.modelIds || [], found = ensure(graph.nodes, modelIds, 'Node');
    if (modelIds.some(nodeId => found.get(nodeId).type !== 'model')) fail('Retopology inputs must be 3D models.');
    const page = targetPage(graph, args.pageId, modelIds), source = found.get(modelIds[0]);
    const data = setRetopo({ text: '', task: retopoTask }, args);
    const added = addNode(ctx, 'text', data, page, args.position || (source && { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) }), { author: false });
    for (const nodeId of modelIds) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
    return { ...added, generation: resolveRetopo({ data }, modelIds.map(nodeId => modelSource(found.get(nodeId))), model3dApis(ctx.prepared)) };
  } });
define('add_mocap_node', 'Add a Mocap node fed by one video node (an uploaded clip or a Video node’s result) on one page. Leave out videoId to connect a video later. start_run turns the clip into one animated 3D model card: an FBX of AIMoCap’s default MetaHuman-style skeleton (it may hold bones only, no mesh), plus AIMoCap’s preview MP4. It runs on the site’s AIMoCap key under the shared per-person 3D access; each run uses one daily image and counts toward the team budget. It costs $1 per 60 seconds of clip, rounded up to whole seconds ($0.50 for 30 seconds). Clips can be up to 50 MB; a clip longer than 30 seconds is cut to its first 30.',
  { videoId: itemId, body: mocapBody, fps: mocapFps, position: at, pageId }, [], { prepare: async (args, env) => ({ mocap: !!env.AIMOCAP_API_KEY?.trim?.() }), run: ctx => {
    const { args, graph } = ctx, videoIds = args.videoId ? [args.videoId] : [], found = ensure(graph.nodes, videoIds, 'Node');
    if (!ctx.prepared.mocap) fail('Mocap isn’t set up on this site. Ask the site owner to add an AIMoCap key.');
    if (videoIds.some(nodeId => found.get(nodeId).type !== 'video')) fail('Mocap inputs must be videos.');
    const page = targetPage(graph, args.pageId, videoIds), source = found.get(videoIds[0]), data = setMocap({ text: '', task: mocapTask }, args);
    const added = addNode(ctx, 'text', data, page, args.position || (source && { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) }), { author: false });
    for (const nodeId of videoIds) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
    return { ...added, generation: resolveMocap({ data }, videoIds.map(nodeId => videoSource(found.get(nodeId)))) };
  } });
define('add_meshy_tool_node', 'Add a Meshy tools node fed by one model card (and image cards where an operation takes them), on the site’s Meshy key with the shared 3D access; run it with start_run. Operations and prices: edit ($0.40: text says the change of shape, ≤600 characters, up to 5 reference images; the model must be untextured and watertight, and the result is untextured); retexture ($0.20, $0.30 at 8K: text ≤800 or 1 image or 2–4 views of one object); rig ($0.10, +$0.02 for Meshy’s rigging check when the card has a Meshy task: places one card: the rigged model, holding Meshy’s walking and running clips in data.clips, which its Pose / Walk / Run switch plays); animate ($0.06 a library move, up to 10 joined, or $0.26 prime / $0.12 swift from text ≤400 characters; needs a card Meshy rigged in the last 3 days); uv ($0.10: unwrapped untextured GLB); split ($0.20: a Meshy 6/7 model made in the last 3 days, auto or by parts named in text, one card per part); repair ($0.20: watertight, printable, untextured model for an fdm, sla or full_color printer, optional height in mm); analyze (free: the run’s report says if it is ready to print); relief ($0.40: one connected image and no model, low or high carving, size in mm). Outputs keep their Meshy task, so they chain: Edit → Retexture → Rig → Animate, and Remesh by task.',
  { modelId: itemId, imageIds: array('Connected image cards in order', itemId, { maxItems: maxMeshyEditImages, uniqueItems: true }), operation: meshyOperation,
    text: text('Edit: the change; Retexture: the texture; Animate from text: the motion', { maxLength: 800 }), settings: meshyToolSettings, settingsHidden: model3dArgs.settingsHidden, position: at, pageId }, [], { prepare: model3dSetup, run: ctx => {
    const { args, graph } = ctx, ids = [args.modelId, ...args.imageIds || []].filter(Boolean), found = ensure(graph.nodes, ids, 'Node');
    if (args.modelId && found.get(args.modelId).type !== 'model') fail('modelId must be a 3D model card.');
    if ((args.imageIds || []).some(nodeId => found.get(nodeId).type !== 'image')) fail('imageIds must be image cards.');
    const page = targetPage(graph, args.pageId, ids), source = args.modelId && found.get(args.modelId);
    const data = setMeshyTool({ text: args.text || '', task: meshyToolTask }, { operation: args.operation, toolSettings: args.settings, settingsHidden: args.settingsHidden });
    const added = addNode(ctx, 'text', data, page, args.position || (source && { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) }), { author: false });
    for (const nodeId of ids) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
    const [models, images] = meshyToolSources(graph, { id: added.nodeId });
    return { ...added, generation: resolveMeshyTool({ data }, models, images, { meshyApi: !!ctx.prepared.meshy }) };
  } });
define('list_meshy_animations', 'Search Meshy’s animation library (free) for the action IDs a Meshy tools node animates with. search matches names and categories; rig is biped or quadruped (a rig takes only its own kind). Each result has id, name, category, subCategory, rig and a preview GIF URL.',
  { search: text('Words to find, such as walk, wave or dance', { maxLength: 100 }), rig: choice('Rig type', meshyBodies) }, [], { access: 'view', account: true });
define('add_model_node', 'Place an uploaded GLB on a cloud board. No generator access or cost. Optional poster must be an image asset from upload_image.',
  { asset: modelAssetId, poster: assetId, name: text('Visible model name; made unique', { minLength: 1, maxLength: 120 }), fileName: text('Original GLB file name', { minLength: 1, maxLength: 1000 }), position: at, pageId }, ['asset'], {
    prepare: async (args, env) => {
      const file = await env.FILES.head(`assets/${args.asset}`);
      if (!file) fail('Model not found. Upload it with upload_model first.');
      await assetsExist(env, args.poster ? [args.poster] : []);
      return { bytes: file.size };
    }, run: ctx => {
      const { args } = ctx;
      return addNode(ctx, 'model', { asset: args.asset, ...(args.poster ? { poster: args.poster } : {}), name: uniqueModelName(ctx.graph.nodes, args.name?.trim() || args.fileName?.replace(/\.glb$/i, '') || '3D model'), ...(args.fileName ? { fileName: args.fileName } : {}), bytes: ctx.prepared.bytes, uploaded: true }, targetPage(ctx.graph, args.pageId), args.position);
    }
  });
define('add_video_clip', 'Place an uploaded MP4 on a cloud board as a video, e.g. to connect into a Video prompt as a motion or style reference. Its duration and size are read from the file. No generator access or cost. Without a poster, the board makes one from the first frame when someone opens it.',
  { asset: videoAssetId, poster: assetId, name: text('Visible video name', { minLength: 1, maxLength: 120 }), fileName: text('Original MP4 file name', { minLength: 1, maxLength: 1000 }), position: at, pageId }, ['asset'], {
    prepare: async (args, env) => {
      const file = await env.FILES.head(`assets/${args.asset}`);
      if (!file) fail('Video not found. Upload it with upload_video first.');
      await assetsExist(env, args.poster ? [args.poster] : []);
      const read = async (offset, length) => { const part = await env.FILES.get(`assets/${args.asset}`, { range: { offset, length: Math.max(1, Math.min(length, file.size - offset)) } }); return part ? new Uint8Array(await part.arrayBuffer()) : new Uint8Array(); };
      return { bytes: file.size, ...await mp4Info(read, file.size) };
    }, run: ctx => {
      const { args } = ctx, { bytes, duration, width, height, aspect } = ctx.prepared;
      const name = (args.name?.trim() || args.fileName?.replace(/\.mp4$/i, '').trim() || 'Video').slice(0, 120);
      return addNode(ctx, 'video', { asset: args.asset, name, ...(args.fileName ? { fileName: args.fileName } : {}), uploaded: true, bytes, ...(duration ? { duration } : {}), ...(width ? { width, height, aspect } : {}), ...(args.poster ? { poster: args.poster } : {}) }, targetPage(ctx.graph, args.pageId), args.position);
    }
  });
define('add_image_node', 'Put an uploaded image on the board, e.g. as a reference to connect into a prompt.', { asset: assetId, caption: text('Visible image name used to refer to it in prompts', { maxLength: 120 }), label: text('Original file name. Used to derive a name when caption is omitted', { maxLength: 100000 }), position: at, pageId }, ['asset'],
  { prepare: (args, env) => imageShape(env, args.asset), run: ctx => {
    const { args } = ctx, { aspect, pixels } = ctx.prepared;
    return addNode(ctx, 'image', { asset: args.asset, label: args.label || 'Reference image', caption: uniqueImageName(ctx.graph.nodes, args.caption?.trim() || imageName({ data: { label: args.label } })), ...(aspect ? { aspect } : {}), ...(pixels ? { pixels } : {}) }, targetPage(ctx.graph, args.pageId), args.position);
  } });
define('edit_object', 'Select an object by a point in the original image, then start a masked Nano Banana edit. Use get_image to locate the object and use coordinates in the original file. Selection costs $0.005 on the team fal.ai key with no daily image used; the Nano Banana run uses its normal quota. Returns promptId, runId and a normalized selection box. Poll get_run. To move an object, write a normal prompt.',
  { imageId: itemId, x: integer('Original image x in pixels from the left', { minimum: 0 }), y: integer('Original image y in pixels from the top', { minimum: 0 }),
    action: choice('What to change', objectActions.filter(action => action !== 'move')), value: text('Font, hex colour, material or custom instruction; omit for remove', { minLength: 1, maxLength: 300 }) }, ['imageId', 'x', 'y', 'action'], {
    work: (env, args, source, room, user) => prepareObjectEdit(env, args, source, user),
    discard: discardObjectEdit,
    run: ctx => {
      const { args, graph, prepared } = ctx, source = node(ctx, args.imageId);
      if (source.type !== 'image' || source.data.asset !== prepared.data.objectEdit.source) fail(staleObjectEdit);
      const page = targetPage(graph, undefined, [source.id]);
      const where = openSpot(pageContent(graph, page), { x: source.position.x + sizeOf(source).width + 90, y: source.position.y });
      const { nodeId: promptId } = addNode(ctx, 'text', prepared.data, page, where, { author: false });
      const edge = { id: id(), source: source.id, target: promptId };
      graph.nodes = nameImageConnections(graph.nodes, graph.edges, [edge]); graph.edges.push(edge);
      return { promptId, box: prepared.box };
    },
  });
define('split_image', 'Cut an image node, such as a storyboard, into a rows × columns grid of separate images, as Split into panels does on the board. With trim (the default) the plain gutters, outer margin and caption lines between panels are dropped. Each panel becomes an image node named after the image (e.g. "Storyboard 1"), placed beside it in the sheet\'s layout and grouped into a folded slideshow in reading order; the image itself stays. Look at it with get_image first to count the rows and columns. No generator access or cost. A Split grid node (add_split_node) keeps a grid on the board for several images and runs again with start_run.',
  { nodeId: itemId, rows: integer(`Rows of panels, 1–${maxSplitSide}`, { minimum: 1, maximum: maxSplitSide }), columns: integer(`Columns of panels, 1–${maxSplitSide}`, { minimum: 1, maximum: maxSplitSide }),
    trim: boolean('Drop plain gutters, the outer margin and caption lines between panels (default true)'), position: object({ x: number('Canvas x'), y: number('Canvas y') }, ['x', 'y'], { description: 'Top-left corner of the panels. Omitted, they go to the nearest free space right of the image' }) }, ['nodeId', 'rows', 'columns'], {
    work: (env, args, source) => source?.type === 'image' ? splitStoredImage(env, source.data.asset, args) : fail(source ? 'Split image nodes only.' : `Node not found: ${args.nodeId}`),
    discard: (env, prepared) => discardPanels(env, prepared?.panels),
    run: ctx => {
      const { args, graph, prepared } = ctx, source = node(ctx, args.nodeId);
      if (source.type !== 'image' || source.data.asset !== prepared.source) fail('The image changed while it was being split. Read the board and try again.');
      const page = targetPage(graph, undefined, [source.id]), base = imageName(source), { positions, size } = panelLayout(prepared.panels.map(panel => panel.pixels), args.columns);
      const corner = args.position || openSpot(pageContent(graph, page), { x: source.position.x + sizeOf(source).width + 90, y: source.position.y - captionHeight(source) }, undefined, size);
      const nodeIds = prepared.panels.map((panel, index) => addNode(ctx, 'image', { asset: panel.asset, caption: uniqueImageName(graph.nodes, `${base} ${index + 1}`), pixels: panel.pixels, aspect: imageAspect(panel.pixels) },
        page, { x: Math.round(corner.x + positions[index].x), y: Math.round(corner.y + positions[index].y) }).nodeId);
      const groupId = id();
      (graph.groups ||= []).push({ id: groupId, name: `${base} panels`.slice(0, 80).trim() || 'Panels', nodeIds, collapsed: true, slideshow: true });
      return { groupId, pageId: page, panels: prepared.panels.map((panel, index) => ({ nodeId: nodeIds[index], asset: panel.asset, ...panel.pixels })) };
    } });
// A Split grid node keeps its grid on the board; start_run cuts every connected image with it, here in the Worker as the
// node's button does in the browser, and both place the panels through splitPlacement (src/split-node.mjs).
const splitArgs = { rows: integer(`Rows of panels, 1–${maxSplitSide}`, { minimum: 1, maximum: maxSplitSide }), columns: integer(`Columns of panels, 1–${maxSplitSide}`, { minimum: 1, maximum: maxSplitSide }),
  trim: boolean('Drop plain gutters, the outer margin and caption lines between panels (default true)') };
function setSplit(data, args) {
  const grid = splitGrid(data), rows = args.rows ?? grid.rows, columns = args.columns ?? grid.columns;
  if (!validSplit(rows, columns)) fail('Choose 1 to 8 rows and columns, at least two panels.');
  data.splitRows = rows; data.splitColumns = columns;
  if (args.trim === false) data.splitTrim = false; else if (args.trim === true) delete data.splitTrim;
}
const splitSummary = (graph, item) => { const { rows, columns, trim } = splitGrid(item.data), images = splitSources(graph, item.id).map(source => source.id); return { rows, columns, trim, imageIds: images, panels: images.length * rows * columns }; };
define('add_split_node', `Add a Split grid node: it cuts each connected image, such as a storyboard, into a rows × columns grid of separate images, like its button on the board. Connect up to ${maxSplitImages} images now with imageIds or later with connect_nodes; change the grid with update_node (rows, columns, trim); run it with start_run, which cuts at once, with no generator access or cost, and returns the panels. Each image's panels land beside the node in the sheet's layout, connected from it and folded into a slideshow in reading order; the images themselves stay. Without a grid it uses 3 × 3 with trimming. Use split_image for a one-off cut without a node.`,
  { imageIds: array('Images to split, on one page, in order', itemId, { maxItems: maxSplitImages, uniqueItems: true }), ...splitArgs, position: at, pageId }, [], { run: ctx => {
    const { args, graph } = ctx, imageIds = args.imageIds || [], found = ensure(graph.nodes, imageIds, 'Node');
    if (imageIds.some(nodeId => found.get(nodeId).type !== 'image')) fail('Split images only.');
    const data = { text: '', task: splitTask };
    setSplit(data, args);
    const page = targetPage(graph, args.pageId, imageIds), source = found.get(imageIds[0]);
    const where = args.position || (source && { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) });
    const added = addNode(ctx, 'text', data, page, where, { author: false });
    for (const nodeId of imageIds) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
    return { ...added, split: splitSummary(graph, node(ctx, added.nodeId)) };
  } });
const extractMode = choice('cutout (default): each thing on a transparent background by its outline; box: the rectangle round it', extractModes);
define('add_extract_node', `Add an Extract node: SAM 3 on fal.ai finds every instance of what you name (text, e.g. "characters" or "swords") in each connected image and cuts each one out of the original pixels into its own image node, nothing redrawn. Connect up to ${maxExtractImages} images now with imageIds or later with connect_nodes; change text or mode with update_node. Run it with start_run and poll get_run: the cut-outs appear beside the node, connected from it, folded into a slideshow in reading order. Each image is one request (USD ${extractUsd}) on the team's fal.ai key with shared access, and counts as one daily image when something is found in it.`,
  { text: text('What to find and cut out', { minLength: 1, maxLength: 200 }), imageIds: array('Images to extract from, on one page, in order', itemId, { maxItems: maxExtractImages, uniqueItems: true }), mode: extractMode, position: at, pageId }, ['text'], { run: ctx => {
    const { args, graph } = ctx, imageIds = args.imageIds || [], found = ensure(graph.nodes, imageIds, 'Node');
    if (imageIds.some(nodeId => found.get(nodeId).type !== 'image')) fail('Extract from images only.');
    const page = targetPage(graph, args.pageId, imageIds), source = found.get(imageIds[0]);
    const where = args.position || (source && { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) });
    const added = addNode(ctx, 'text', { text: args.text.trim(), task: extractTask, ...(args.mode === 'box' ? { extractMode: 'box' } : {}) }, page, where, { author: false });
    for (const nodeId of imageIds) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
    return { ...added, mode: args.mode || 'cutout', imageIds };
  } });
const vectorizeArgs = {
  vectorizer: choice(`Model for image to SVG (default ${defaultVectorizer})`, Object.keys(vectorizers)),
  vectorizeStacking: choice('Recraft Pro shapes: hierarchical (default) or cut_out', ['hierarchical', 'cut_out']),
  vectorizeDetail: choice('Ideogram detail: default or simple', ['default', 'simple']),
};
const vectorizeSummary = (graph, item) => {
  const vectorizer = vectorizerOf(item.data), images = new Set(graph.nodes.filter(node => node.type === 'image').map(node => node.id));
  return { vectorizer, ...vectorizeOptions(item.data, vectorizer), imageIds: connectedSources(graph.edges, item.id).filter(id => images.has(id)) };
};
define('add_vectorize_node', `Add a Vectorize node. Connect up to ${maxVectorizeImages} images on one page. Run with start_run and poll get_run. Each input produces a PNG preview and a downloadable SVG through get_file_links. Uses the team’s fal.ai key, one daily image per result and the team budget. Recraft costs $0.01 per image, Recraft Pro $0.04, Ideogram $0.10, and Baidu $0.10 per 1,000 output tokens with $3.072 reserved per image. update_node changes the model and its options.`,
  { imageIds: array('Images to vectorize, on one page, in order', itemId, { maxItems: maxVectorizeImages, uniqueItems: true }), ...vectorizeArgs, position: at, pageId }, [], { run: ctx => {
    const { args, graph } = ctx, imageIds = args.imageIds || [], found = ensure(graph.nodes, imageIds, 'Node');
    if (imageIds.some(nodeId => found.get(nodeId).type !== 'image')) fail('Vectorize takes images only.');
    const page = targetPage(graph, args.pageId, imageIds), source = found.get(imageIds[0]);
    const where = args.position || (source && { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) });
    const data = { task: vectorizeTask, text: '' };
    setVectorizeOptions(data, args);
    const added = addNode(ctx, 'text', data, page, where, { author: false });
    for (const nodeId of imageIds) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
    return { ...added, ...vectorizeSummary(graph, node(ctx, added.nodeId)) };
  } });
define('add_layers_node', 'Add a Layers node on Nano Banana 3. Connect up to four images and optionally name what to separate. Run with start_run. Each source produces its own slideshow of 3–6 PNGs in z-order, with an inpainted background first. Each placed layer uses one daily image.', {
  text: text('What to separate', { maxLength: 200 }), imageIds: array('Images to separate, on one page, in order', itemId, { maxItems: maxLayersImages, uniqueItems: true }), position: at, pageId,
}, [], { run: ctx => {
  const { args, graph } = ctx, imageIds = args.imageIds || [], found = ensure(graph.nodes, imageIds, 'Node');
  if (imageIds.some(nodeId => found.get(nodeId).type !== 'image')) fail('Layers takes images only.');
  const page = targetPage(graph, args.pageId, imageIds), source = found.get(imageIds[0]);
  const where = args.position || (source && { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) });
  const added = addNode(ctx, 'text', { task: layersTask, text: args.text?.trim() || '' }, page, where, { author: false });
  for (const nodeId of imageIds) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
  return { ...added, imageIds };
} });
const preprocessArgs = {
  poseDetector: choice('Local skeleton detector. DWPose-L (default) or MediaPipe Lite.', Object.keys(poseDetectors)),
  poseHands: boolean('Include hands and face in the skeleton (default false)'),
  outputMaps: array('Maps to create per input when the user runs the Preprocessor in their browser.', choice('Map type', preprocessMaps), {maxItems:preprocessMaps.length, uniqueItems:true}),
};
const controlArgs = {
  controlSeed: integer('Optional fixed generation seed. Omit for random.', { minimum:0, maximum:2147483647 }),
  controlModel: choice('Generator: FLUX Union Pro 2.0 (default) or Z-Image Turbo. Z-Image Turbo can ignore a prepared skeleton even at full strength.', Object.keys(controlModels)),
  controlCombine: boolean('Use every connected input to guide the same output. Default for new board UI nodes; existing nodes and MCP default to separate outputs.'),
  controlRoles: object({}, [], {description:'How each input image is used, by node ID. Choose pose, depth, canny or normal to pass the original pixels as a ready map. On FLUX, set one photo to reference to guide appearance in every output. The extract- options preprocess a photo. Omit an input to use its automatic role.', propertyNames:itemId, maxProperties:maxExtractImages, additionalProperties:choice('Input role',controlRoles)}),
  controlWeights: object({}, [], {description:'Strength 0–1 by input node ID for combined maps and the character reference (default 0.65 for the reference)', propertyNames:itemId, maxProperties:maxExtractImages, additionalProperties:number('Map strength', {minimum:0,maximum:1})}),
  controlMode: choice('Guide untyped images with pose (default), depth or canny edges. Prepared map cards automatically select their own pose, depth, canny or normal model.', controlModes),
  controlMap: boolean('Use the connected images as ready maps and skip preprocessing (default false)'),
  controlStrength: number('Control strength from 0 to 1 (default 0.75)', { minimum: 0, maximum: 1 }),
  controlCount: integer('Outputs per generation (default 1), shared across inputs in combined mode', { minimum: 1, maximum: maxControlCount }),
};
const controlImageArgs = { imageIds: array('Connected images on one page, in order', itemId, { maxItems: maxExtractImages, uniqueItems: true }), position: at, pageId };
function imageControlSummary(graph, node) {
  const imageIds = connectedSources(graph.edges, node.id).filter(source => graph.nodes.some(image => image.id === source && image.type === 'image'));
  if (isPose(node)) return { nodeId: node.id, poseHands: !!node.data.poseHands, poseDetector:poseDetectorOf(node.data), ...(node.data.outputMaps ? {outputMaps:node.data.outputMaps} : {}), imageIds };
  const { mode, map, strength, count } = controlSettings(node.data);
  return { nodeId: node.id, text: node.data.text, controlMode: mode, controlMap: map, controlStrength: strength, controlCount: count, ...(node.data.controlSeed !== undefined ? {controlSeed:node.data.controlSeed} : {}), ...(node.data.controlModel ? {controlModel:node.data.controlModel} : {}), ...(node.data.controlCombine !== undefined ? {controlCombine:node.data.controlCombine} : {}), ...(node.data.controlWeights ? {controlWeights:node.data.controlWeights} : {}), ...(node.data.controlRoles ? {controlRoles:node.data.controlRoles} : {}), imageIds };
}
function addImageControl(ctx, task) {
  const { args, graph } = ctx, imageIds = args.imageIds || [], found = ensure(graph.nodes, imageIds, 'Node');
  if (imageIds.some(nodeId => found.get(nodeId).type !== 'image')) fail('Connect images only.');
  const page = targetPage(graph, args.pageId, imageIds), source = found.get(imageIds[0]);
  const where = args.position || (source && { x: Math.round(source.position.x + sizeOf(source).width + 90), y: Math.round(source.position.y) });
  const fields = task === poseTask ? Object.keys(preprocessArgs) : Object.keys(controlArgs);
  const data = { task, text: task === poseTask ? '' : args.text.trim() };
  if (task === controlnetTask && !data.text) fail('Write an image prompt first.');
  for (const key of fields) if (args[key] !== undefined) data[key] = args[key];
  const added = addNode(ctx, 'text', data, page, where, { author: false });
  for (const nodeId of imageIds) graph.edges.push({ id: id(), source: nodeId, target: added.nodeId });
  return { ...added, ...imageControlSummary(graph, node(ctx, added.nodeId)) };
}
define('add_pose_node', `Add a Preprocessor for up to ${maxExtractImages} connected images. Choose outputMaps, poseDetector and poseHands, then use Create maps on the board. The browser creates editable skeletons, depth, edges and normals locally for free.`,
  { ...controlImageArgs, ...preprocessArgs }, [], { run: ctx => addImageControl(ctx, poseTask) });
define('add_controlnet_node', `Add a ControlNet node that generates images from a prompt and each of up to ${maxExtractImages} connected images using fal.ai. Choose controlModel flux (Union Pro 2.0) or z-image (Z-Image Turbo, one skeleton, depth or edge map per output). Use controlCombine and controlWeights to guide each output with multiple maps. Set controlMode, controlMap, controlStrength and controlCount here or with update_node. For FLUX, set one photo’s controlRoles entry to reference for character appearance and set its strength in controlWeights. Connect maps or photos with imageIds or connect_nodes. Use start_run and poll get_run. FLUX costs USD ${controlnetUsdPerMegapixel} per megapixel plus an estimated USD ${poseUsd} for each photo needing DWPose. Z-Image Turbo costs USD ${controlModels['z-image'].rate} per megapixel. Each placed image counts as one daily image.`,
  { ...controlImageArgs, text: text('Image prompt', { minLength: 1, maxLength: 100000 }), ...controlArgs }, ['text'], { run: ctx => addImageControl(ctx, controlnetTask) });
define('add_template_node', 'Add a prompt made from one of the board’s custom nodes, optionally with extra text and values for its variables.', { templateId, text: text('Extra prompt text', { maxLength: 100000 }), variables: variableValues, position: at, pageId, generator, ...generationArgs }, ['templateId'], { run: ctx => {
  const { args } = ctx, data = { text: args.text || '', template: templateSnapshot(templateOf(ctx, args.templateId)) };
  if (args.variables !== undefined) setVariables({ type: 'text', data }, args.variables);
  setGenerator(data, args.generator); setGeneration(data, args);
  return addNode(ctx, 'text', data, targetPage(ctx.graph, args.pageId), args.position, { author: false });
} });
define('add_sticky', 'Add a sticky note.', { text: text('Note text', { maxLength: 10000 }), color: hex('Colour', stickyPalette), position: at, pageId }, ['text'],
  { run: ctx => addNode(ctx, 'sticky', { text: ctx.args.text, color: ctx.args.color || stickyPalette[0] }, targetPage(ctx.graph, ctx.args.pageId), ctx.args.position) });
define('add_textbox', 'Add plain text on the board, with no card behind it, as the Text tool does. Without width it grows with its text; with width it wraps. Without color it takes the theme\'s text colour.',
  { text: text('The text', { minLength: 1, maxLength: 10000 }), size: number(`Font size; the board's: ${textboxSizes.join(', ')} (default ${textboxSize})`, { enum: [...textboxSizes] }), color: hex('Colour', textboxPalette), width: number(`Width, ${textboxWidths.min}–${textboxWidths.max}; the text wraps`, { minimum: textboxWidths.min, maximum: textboxWidths.max }), position: at, pageId }, ['text'],
  { run: ctx => { const { args } = ctx; return addNode(ctx, 'textbox', { text: args.text, size: args.size ?? textboxSize, ...(args.color ? { color: args.color } : {}), ...(args.width !== undefined ? { width: args.width } : {}) }, targetPage(ctx.graph, args.pageId), args.position); } });
define('add_shape', 'Add a shape, optionally with text inside.', { shape: choice('Shape', shapeKinds), text: text('Text inside', { maxLength: 10000 }), width: number('Width, 20–4000', { minimum: 20, maximum: 4000 }), height: number('Height, 20–4000', { minimum: 20, maximum: 4000 }), color: hex('Fill', shapePalette), position: at, pageId }, ['shape'],
  { run: ctx => { const { args } = ctx; return addNode(ctx, 'shape', { shape: args.shape, width: args.width ?? shapeDefault.width, height: args.height ?? shapeDefault.height, color: args.color || shapePalette[0], ...(args.text ? { text: args.text } : {}) }, targetPage(ctx.graph, args.pageId), args.position); } });
define('add_arrow', 'Draw an arrow between two nodes or points. An end that holds on to a node follows it when it moves.', { from: end, to: end, color: hex('Colour', arrowPalette), dashed: boolean('Dashed line'), startArrow: boolean('Arrowhead at the start'), endArrow: boolean('Arrowhead at the end (default true)'), pageId }, ['from', 'to'], { run: ctx => {
  const { args, graph } = ctx, held = [args.from.nodeId, args.to.nodeId].filter(Boolean), page = targetPage(graph, args.pageId, held), byId = ensure(graph.nodes, held, 'Node');
  const point = value => {
    if (value.nodeId !== undefined) { const target = byId.get(value.nodeId); if (!canAttachArrow(target)) fail('Arrows can hold on to prompts, images, stickies, shapes and text boxes.'); return { node: target.id, ...centre(target) }; }
    if (value.x === undefined || value.y === undefined) fail('Give each arrow end a nodeId or both x and y.');
    return { x: value.x, y: value.y };
  };
  const from = point(args.from), to = point(args.to);
  return addNode(ctx, 'arrow', { from, to, color: args.color || arrowPalette[0], ...(args.dashed ? { dashed: true } : {}), ...(args.startArrow ? { startArrow: true } : {}), ...(args.endArrow === false ? { endArrow: false } : {}) }, page, arrowPosition(from, to));
} });
define('add_stamp', `Put a reaction stamp on a node (it follows the node) or at a point. Kinds: ${Object.entries(stamps).map(([kind, emoji]) => `${kind} ${emoji}`).join(', ')}.`, { kind: choice('Stamp', Object.keys(stamps)), nodeId: text('Node to stamp: a prompt, image, sticky, shape or text box', { minLength: 1, maxLength: 120 }), position: at, pageId }, ['kind'], { run: ctx => {
  const { args, graph } = ctx;
  if (args.nodeId === undefined) return addNode(ctx, 'stamp', { kind: args.kind }, targetPage(graph, args.pageId), args.position);
  const target = node(ctx, args.nodeId);
  if (!canAttachStamp(target)) fail('Stamps can go on prompts, images, stickies, shapes and text boxes.');
  const { width } = sizeOf(target);
  return addNode(ctx, 'stamp', { kind: args.kind, attachedTo: target.id }, targetPage(graph, args.pageId, [target.id]), args.position || { x: target.position.x + width - 30, y: target.position.y - 18 });
} });
define('add_drawing', 'Draw a freehand line through points on the canvas.', { points: array('Points in canvas coordinates, in drawing order', array('[x, y]', number('Coordinate'), { minItems: 2, maxItems: 2 }), { minItems: 1, maxItems: 5000 }), color: hex('Pen colour', penPalette), width: number(`Line width, 1–24; the board's own: ${penWidths.join(', ')}`, { minimum: 1, maximum: 24 }), pageId }, ['points'], { run: ctx => {
  const { args } = ctx;
  let drawing;
  try { drawing = drawingFromStroke(args.points, args.color || penPalette[0], args.width || penWidths[1]); }
  catch { fail('That drawing is too large or has invalid points.'); }
  return addNode(ctx, 'drawing', drawing.data, targetPage(ctx.graph, args.pageId), drawing.position, { author: false });
} });

define('update_node', 'Edit, move, restack or fold a node. Set variables on a prompt made from a custom node. Set vectorizer, vectorizeStacking and vectorizeDetail on Vectorize nodes, controlMode and controlMap on ControlNet nodes, mocapBody and mocapFps on Mocap nodes. For 3D, Retopology, Mocap and Video nodes, generation shows the resolved run, including prices and issues.',
  { nodeId: itemId, pageId, position, z: layer, collapsed: boolean('Folded'), text: text('Prompt, sticky, shape or text box text; on a Meshy 3D node, its Text to 3D or texture prompt (at most 800 characters)', { maxLength: 100000 }), variables: variableValues, generator, variants, ...generationArgs, describe: boolean('Prompt describes its images instead of making new ones'),
    ...model3dArgs, ...splitArgs, extractMode, ...vectorizeArgs, upscaler: upscaleProvider, scale: upscaleSize, ...preprocessArgs, ...controlArgs, provider: retopoProvider, retopoSettings, operation: meshyOperation, toolSettings: meshyToolSettings, mocapBody, mocapFps, videoModel, videoSettings, videoRoles: object({}, [], { description: 'Set video input roles by connected node ID', maxProperties: 50, propertyNames: itemId, additionalProperties: choice('Input role', [...new Set([...videoRoles, ...clipRoles])]) }),
    playbackRate: number('On-board video speed; 1 clears the override', { enum: videoSpeeds }),
    caption: text('Image caption; empty clears it', { maxLength: 120 }), label: text('Image label', { maxLength: 100000 }), color: hex('Sticky, shape, arrow, drawing or text box colour'), size: number(`Text box font size: ${textboxSizes.join(', ')}`, { enum: [...textboxSizes] }), shape: choice('Shape', shapeKinds),
    width: number(`Shape width; text box width (${textboxWidths.min}–${textboxWidths.max}, then it wraps); image card width (${imageWidths.min}–${imageWidths.max}, default ${imageWidths.standard}, height follows)`, { minimum: 20, maximum: 4000 }), fitWidth: boolean('Text box grows with its text again; image card back to its default width'), height: number('Shape height', { minimum: 20, maximum: 4000 }), dashed: boolean('Dashed arrow'), startArrow: boolean('Arrowhead at the start'), endArrow: boolean('Arrowhead at the end'), kind: choice('Stamp', Object.keys(stamps)) }, ['nodeId'], { prepare: model3dSetup, run: ctx => {
    const { args, graph } = ctx, item = node(ctx, args.nodeId), data = item.data, type = item.type;
    targetPage(graph, args.pageId, [item.id]);
    const only = (key, types) => { if (args[key] !== undefined && !types.includes(type)) fail(`${key} does not apply to a ${type} node.`); return args[key] !== undefined; };
    const mesh = isModel3d(item), retopo = isRetopo(item), video = isVideo(item), split = isSplit(item);
    if (args.variables !== undefined) setVariables(item, args.variables);
    if (!mesh && (args.modeler !== undefined || args.settings !== undefined)) fail('modeler and settings apply to 3D generator nodes only.');
    const tool = isMeshyTool(item);
    if (!mesh && !retopo && !tool && args.settingsHidden !== undefined) fail('settingsHidden applies to 3D generator, Retopology and Meshy tools nodes only.');
    if (!tool && (args.operation !== undefined || args.toolSettings !== undefined)) fail('operation and toolSettings apply to Meshy tools nodes only.');
    if (!retopo && (args.provider !== undefined || args.retopoSettings !== undefined)) fail('provider and retopoSettings apply to Retopology nodes only.');
    if (!isMocap(item) && (args.mocapBody !== undefined || args.mocapFps !== undefined)) fail('mocapBody and mocapFps apply to Mocap nodes only.');
    if (!split && Object.keys(splitArgs).some(key => args[key] !== undefined)) fail('rows, columns and trim apply to Split grid nodes only.');
    if (args.upscaler !== undefined || args.scale !== undefined) {
      if (!isUpscale(item)) fail('upscaler and scale apply to Upscale nodes only.');
      if (args.upscaler !== undefined) data.upscaler = args.upscaler;
      if (args.scale !== undefined) data.scale = args.scale;
      if (data.scale === 8 && upscalerOf(item) !== upscalers.nanoBanana) {
        if (args.scale === 8) fail('Only Nano Banana supports 8K upscaling.');
        data.scale = 4;
      }
    }
    if (args.extractMode !== undefined) {
      if (!isExtract(item)) fail('extractMode applies to Extract nodes only.');
      if (args.extractMode === 'box') data.extractMode = 'box'; else delete data.extractMode;
    }
    if (Object.keys(vectorizeArgs).some(key => args[key] !== undefined)) {
      if (!isVectorize(item)) fail('Vectorizer settings apply to Vectorize nodes only.');
      setVectorizeOptions(data, args);
    }
    for (const key of Object.keys(preprocessArgs)) if (args[key] !== undefined) {
      if (!isPose(item)) fail(`${key} applies to Pose nodes only.`);
      data[key] = args[key];
    }
    if (data.controlMode === 'none' && (args.controlMode !== undefined || args.controlMap !== undefined)) {
      data.controlMode = 'pose';
      data.controlMap = true;
    }
    for (const key of Object.keys(controlArgs)) if (args[key] !== undefined) {
      if (!isControlNet(item)) fail(`${key} applies to ControlNet nodes only.`);
      data[key] = args[key];
    }
    if (!video && ['videoModel', 'videoSettings', 'videoRoles'].some(key => args[key] !== undefined)) fail('videoModel, videoSettings and videoRoles apply to video generator nodes only.');
    if (args.position) {
      if (type === 'arrow') item.data = shiftArrow(data, args.position.x - item.position.x, args.position.y - item.position.y);
      item.position = args.position;
    }
    if (args.z !== undefined) item.z = args.z;
    if (args.collapsed !== undefined) item.data.collapsed = args.collapsed;
    if (only('text', ['text', 'sticky', 'shape', 'textbox'])) { if (type === 'textbox' && !args.text.trim()) fail('A text box needs text; delete it instead.'); if (type === 'shape' && !args.text) delete item.data.text; else item.data.text = args.text; }
    if (only('generator', ['text'])) setGenerator(item.data, args.generator);
    if (only('variants', ['text'])) setVariants(item.data, args.variants);
    if (only('describe', ['text'])) {
      if (data.task !== undefined && data.task !== describeTask) fail('describe applies to image and describe prompts only.');
      if (args.describe) item.data.task = describeTask; else delete item.data.task;
    }
    for (const key of Object.keys(generationArgs)) only(key, ['text']);
    setGeneration(item.data, args);
    if (only('caption', ['image'])) { if (args.caption) item.data.caption = args.caption; else delete item.data.caption; }
    if (only('label', ['image'])) item.data.label = args.label;
    if (only('color', ['sticky', 'shape', 'arrow', 'drawing', 'textbox'])) item.data.color = args.color;
    if (only('size', ['textbox'])) item.data.size = args.size;
    if (only('shape', ['shape'])) item.data.shape = args.shape;
    if (args.width !== undefined && args.fitWidth) fail('Give width or fitWidth, not both.');
    if (only('width', ['shape', 'textbox', 'image'])) {
      const range = type === 'textbox' ? textboxWidths : type === 'image' ? imageWidths : { min: 20, max: 4000 };
      if (args.width < range.min || args.width > range.max) fail(`A ${type} node's width is ${range.min}–${range.max}.`);
      item.data.width = args.width;
    }
    if (only('fitWidth', ['textbox', 'image']) && args.fitWidth) delete item.data.width;
    if (only('height', ['shape'])) item.data.height = args.height;
    for (const key of ['dashed', 'startArrow']) if (only(key, ['arrow'])) { if (args[key]) item.data[key] = true; else delete item.data[key]; }
    if (only('endArrow', ['arrow'])) { if (args.endArrow) delete item.data.endArrow; else item.data.endArrow = false; }
    if (only('kind', ['stamp'])) item.data.kind = args.kind;
    if (only('playbackRate', ['video'])) { if (args.playbackRate === 1) delete data.playbackRate; else data.playbackRate = args.playbackRate; }
    if (split) { setSplit(data, args); return { nodeId: item.id, split: splitSummary(graph, item) }; }
    if (mesh) {
      const images = new Set(graph.nodes.filter(node => node.type === 'image').map(node => node.id));
      const sources = connectedSources(graph.edges, item.id).filter(id => images.has(id));
      setModel3d(data, args, sources);
      return { nodeId: item.id, generation: resolveModel3d(item, sources.map(nodeId => ({ nodeId })), model3dApis(ctx.prepared)) };
    }
    if (isMocap(item)) { setMocap(data, { body: args.mocapBody, fps: args.mocapFps }); return { nodeId: item.id, generation: resolveMocap(item, mocapSources(graph, item)) }; }
    if (tool) {
      setMeshyTool(data, args);
      const [models, images] = meshyToolSources(graph, item);
      return { nodeId: item.id, generation: resolveMeshyTool(item, models, images, { meshyApi: !!ctx.prepared?.meshy }) };
    }
    if (retopo) {
      setRetopo(data, { ...args, settings: args.retopoSettings });
      const models = new Map(graph.nodes.filter(node => node.type === 'model').map(node => [node.id, node]));
      const sources = connectedSources(graph.edges, item.id).filter(id => models.has(id)).map(id => modelSource(models.get(id)));
      return { nodeId: item.id, generation: resolveRetopo(item, sources, model3dApis(ctx.prepared)) };
    }
    if (video) {
      const inputs = videoConnectionInputs(graph.nodes, graph.edges, item.id);
      if (args.videoModel !== undefined) data.videoModel = args.videoModel;
      setVideoSettings(data, args.videoSettings);
      if (args.videoRoles) {
        for (const [id, role] of Object.entries(args.videoRoles)) {
          const input = inputs.find(input => input.nodeId === id);
          if (!input || !rolesForVideoInput(input).includes(role)) fail('Video roles must match the kind of each connected input.');
        }
        data.videoRoles = { ...data.videoRoles, ...args.videoRoles };
      }
      return { nodeId: item.id, generation: resolveVideo(item, roleVideoInputs(item, inputs)) };
    }
    if (isVectorize(item)) return { nodeId: item.id, ...vectorizeSummary(graph, item) };
    if (isExtract(item) || isLayers(item)) return { nodeId: item.id, text: item.data.text, ...(isExtract(item) ? { mode: extractModeOf(item) } : {}), imageIds: connectedSources(graph.edges, item.id).filter(source => graph.nodes.some(node => node.id === source && node.type === 'image')) };
    if (isImageControl(item)) return imageControlSummary(graph, item);
    return { nodeId: item.id };
  } });
define('delete_nodes', 'Delete nodes with their connections and attached stamps. Images stay in storage and generation history.', { nodeIds: ids('Node IDs'), pageId }, ['nodeIds'], { destructive: true, run: ctx => {
  const { args, graph } = ctx;
  ensure(graph.nodes, args.nodeIds, 'Node');
  if (args.pageId !== undefined) targetPage(graph, args.pageId, args.nodeIds);
  removeNodes(graph, new Set(args.nodeIds));
  return { deleted: args.nodeIds.length };
} });
// Rigs from before Rig placed one card left three: the rigged model, and its walking and running clips as cards of their
// own. This folds such clip cards into the rigged card's switch (src/model-motion.mjs) and deletes them; whatever came out of
// a clip card now comes out of the rigged card, and cards that named one as their source name the rigged card.
define('merge_model_clips', 'Fold the separate clip cards an older Meshy Rig placed (Walk and Run beside the Rigged card) into the rigged card’s Pose / Walk / Run switch, then delete them. Their files stay; connections out of a clip card move to the rigged card.', { nodeId: itemId, clipIds: ids('Clip cards from the same rig'), pageId }, ['nodeId', 'clipIds'], { destructive: true, run: ctx => {
  const { args, graph } = ctx, all = [args.nodeId, ...args.clipIds];
  if (args.clipIds.includes(args.nodeId)) fail('The rigged card can’t be one of its own clips.');
  ensure(graph.nodes, all, 'Node'); targetPage(graph, args.pageId, all);
  const byId = new Map(graph.nodes.map(item => [item.id, item])), rig = byId.get(args.nodeId), task = rig.data.meshyTask;
  if (rig.type !== 'model' || task?.kind !== 'rig' || rig.data.animated || !/\.glb$/.test(rig.data.asset)) fail('Pick the card Meshy rigged (its name ends in Rigged), not a clip.');
  const base = rig.data.name.replace(/ Rigged$/, ''), clips = [...(rig.data.clips || [])];
  for (const clipId of args.clipIds) {
    const card = byId.get(clipId), data = card.data;
    if (card.type !== 'model' || data.animated !== true || !/\.glb$/.test(data.asset) || data.meshyTask?.id !== task.id) fail(`${clipId} is not a clip from this rig.`);
    const name = (data.name.startsWith(`${base} `) ? data.name.slice(base.length + 1) : data.name.split(' ').at(-1)).trim().slice(0, maxClipName) || 'Clip';
    if (clips.some(clip => clip.name === name)) fail(`The rigged card already has a clip named ${name}.`);
    clips.push({ name, asset: data.asset, ...(data.fbx ? { fbx: data.fbx } : {}) });
  }
  if (clips.length > maxModelClips) fail(`A card holds at most ${maxModelClips} clips.`);
  const doomed = new Set(args.clipIds), linked = new Set(graph.edges.filter(edge => edge.source === rig.id).map(edge => edge.target));
  graph.edges = graph.edges.flatMap(edge => {
    if (!doomed.has(edge.source) || doomed.has(edge.target)) return [edge];
    if (linked.has(edge.target)) return [];
    linked.add(edge.target); return [{ ...edge, source: rig.id }];
  });
  for (const item of graph.nodes) if (doomed.has(item.data?.source?.nodeId)) item.data = { ...item.data, source: { ...item.data.source, nodeId: rig.id, name: rig.data.name } };
  rig.data = { ...rig.data, clips };
  removeNodes(graph, doomed);
  return { nodeId: rig.id, clips: clips.map(clip => clip.name), deleted: args.clipIds.length };
} });
define('duplicate_nodes', 'Copy nodes from one page with their connections between them and from their inputs; the copies get new IDs and stay on that page.', { nodeIds: ids('Node IDs'), offset: position, pageId }, ['nodeIds'], { run: ctx => {
  const { args, graph } = ctx;
  ensure(graph.nodes, args.nodeIds, 'Node'); targetPage(graph, args.pageId, args.nodeIds);
  const newIds = new Map(args.nodeIds.map(item => [item, id()])), copies = duplicateNodes(graph, args.nodeIds, { offset: args.offset, ids: newIds, createdAt: now() });
  let z = nextLayer(graph.nodes);
  graph.nodes.push(...copies.nodes.map(copy => ({ ...copy, z: z++ }))); graph.edges.push(...copies.edges);
  return { nodeIds: Object.fromEntries(newIds), edgeIds: copies.edges.map(edge => edge.id) };
} });
define('connect_nodes', 'Connect a prompt or image into a prompt, a video into a Video prompt or a Mocap node, or a model into a Retopology node, on the same page, so the target uses it when it generates. A prompt numbers its images 1, 2, 3… in the order they were connected, so its text can say “image 2”. Loops are refused.', { source: itemId, target: itemId, main: boolean('Ignored. Prompts no longer have a Main image port: GPT Image edits the masked image, or the one its text names first') }, ['source', 'target'], { run: ctx => {
  const { args, graph } = ctx, found = ensure(graph.nodes, [args.source, args.target], 'Node');
  targetPage(graph, undefined, [args.source, args.target]);
  const existing = graph.edges.find(edge => edge.source === args.source && edge.target === args.target);
  // Agents connected before Nov 27 2026 may still send `main` to pick a Main image; it changes nothing now.
  if (existing && args.main === undefined) fail('That connection already exists.');
  if (existing) return { edgeId: existing.id };
  const inputs = graph.edges.filter(edge => edge.target === args.target).map(edge => graph.nodes.find(node => node.id === edge.source));
  const problem = connectionProblem(found.get(args.source), found.get(args.target), inputs);
  if (problem) fail(problem);
  const edgeId = id();
  graph.edges.push({ id: edgeId, source: args.source, target: args.target });
  return { edgeId };
} });
define('delete_edges', 'Delete connections.', { edgeIds: ids('Connection IDs') }, ['edgeIds'], { destructive: true, run: ({ args, graph }) => {
  ensure(graph.edges, args.edgeIds, 'Connection');
  const doomed = new Set(args.edgeIds);
  graph.edges = graph.edges.filter(edge => !doomed.has(edge.id));
  return { deleted: args.edgeIds.length };
} });
define('create_group', 'Group two or more nodes on one page. A node belongs to one group at most.', { name: text('Group name', { minLength: 1, maxLength: 80 }), nodeIds: ids('Node IDs', 2), collapsed: boolean('Fold it'), slideshow: boolean('Folded, show one image at a time') }, ['name', 'nodeIds'], { run: ({ args, graph }) => {
  ensure(graph.nodes, args.nodeIds, 'Node'); targetPage(graph, undefined, args.nodeIds);
  const groupId = id();
  (graph.groups ||= []).push({ id: groupId, name: args.name.trim(), nodeIds: args.nodeIds, collapsed: !!args.collapsed, ...(args.slideshow ? { slideshow: true } : {}) });
  return { groupId };
} });
define('update_group', 'Rename, fold, unfold or move a group, make it a slideshow or not, or pick the image its folded slideshow shows.', { groupId: itemId, name: text('Group name', { minLength: 1, maxLength: 80 }), collapsed: boolean('Folded'), slideshow: boolean('Folded, show one image at a time'), slide: text('Image in this group for the folded slideshow', { minLength: 1, maxLength: 120 }), position: object({ x: number('Canvas x'), y: number('Canvas y') }, ['x', 'y'], { description: 'New top-left corner of the group' }) }, ['groupId'], { run: ({ args, graph }) => {
  const group = ensure(graph.groups || [], [args.groupId], 'Group').get(args.groupId);
  if (args.slide !== undefined && (!group.nodeIds.includes(args.slide) || graph.nodes.find(item => item.id === args.slide)?.type !== 'image')) fail('Pick an image from this group.');
  if (args.position) graph.nodes = reconcileArrows(graph.nodes, moveGroup(graph.nodes, group, args.position));
  if (args.name !== undefined) group.name = args.name.trim();
  if (args.collapsed !== undefined) group.collapsed = args.collapsed;
  if (args.slideshow !== undefined) { if (args.slideshow) group.slideshow = true; else { delete group.slideshow; delete group.slide; } }
  if (args.slide !== undefined) group.slide = args.slide;
  return { groupId: group.id };
} });
define('ungroup', 'Remove a group, keeping its nodes.', { groupId: itemId }, ['groupId'], { run: ({ args, graph }) => {
  ensure(graph.groups || [], [args.groupId], 'Group');
  graph.groups = graph.groups.filter(group => group.id !== args.groupId);
  return { groupId: args.groupId };
} });
define('align_board', 'Arrange one page left to right by its connections. Sizes are estimated, so check the result with get_board.', { pageId }, [], { run: ({ args, graph }) => {
  const page = targetPage(graph, args.pageId), scoped = pageContent(graph, page), aligned = new Map(alignNodes(scoped.nodes, scoped.edges, scoped.groups).map(item => [item.id, item]));
  graph.nodes = graph.nodes.map(item => aligned.get(item.id) || item);
  return { nodes: scoped.nodes.length, pageId: page };
} });

define('add_page', 'Add a page to the board. Pages are separate canvases on one board.', { name: text('Page name', { minLength: 1, maxLength: 80 }) }, [], { run: ({ args, graph }) => {
  const pages = boardPages(graph);
  if (pages.length >= maxPages) fail(`A board can have at most ${maxPages} pages.`);
  const page = { id: id(), name: args.name === undefined ? nextPageName(pages) : pageName(args.name) };
  graph.pages = [...(graph.pages || defaultPages()), page];
  return { pageId: page.id, name: page.name };
} });
define('rename_page', 'Rename a page.', { pageId: text('Page ID', { minLength: 1, maxLength: 120 }), name: text('Page name', { minLength: 1, maxLength: 80 }) }, ['pageId', 'name'], { run: ({ args, graph }) => {
  const pages = boardPages(graph);
  if (!pages.some(page => page.id === args.pageId)) fail(`Page not found: ${args.pageId}.`);
  graph.pages = pages.map(page => page.id === args.pageId ? { ...page, name: pageName(args.name) } : page);
  return { pageId: args.pageId };
} });
define('delete_page', 'Delete a page with everything on it. A board keeps at least one page. Ask the user first.', { pageId: text('Page ID', { minLength: 1, maxLength: 120 }) }, ['pageId'], { destructive: true, run: ({ args, graph }) => {
  const pages = boardPages(graph);
  if (!pages.some(page => page.id === args.pageId)) fail(`Page not found: ${args.pageId}.`);
  if (pages.length === 1) fail('A board needs at least one page.');
  const content = pageContent(graph, args.pageId, pages), doomed = new Set(content.nodes.map(item => item.id));
  removeNodes(graph, doomed);
  if (graph.sections) graph.sections = graph.sections.filter(section => nodePage(section, pages) !== args.pageId);
  graph.pages = pages.filter(page => page.id !== args.pageId);
  return { pageId: args.pageId, deletedNodes: doomed.size };
} });

define('create_section', 'Add a section: a named background frame. Give its rectangle, or nodes, groups and sections to put inside it. Whatever lies inside a section moves with it.',
  { name: text('Section name', { minLength: 1, maxLength: 80 }), around: ids('Node, group or section IDs to wrap'), x: number('Left edge'), y: number('Top edge'), width: number('Width', { minimum: sectionMinimum.width }), height: number('Height', { minimum: sectionMinimum.height }), color: hex('Background', sectionPalette), pageId }, [], { run: ({ args, graph }) => {
    const sections = graph.sections || [];
    if (sections.length >= maxSections) fail(`A board can have at most ${maxSections} sections.`);
    let page, rect;
    if (args.around) {
      const known = new Set([...graph.nodes, ...(graph.groups || []), ...sections].map(item => item.id)), missing = args.around.find(item => !known.has(item));
      if (missing) fail(`Not found: ${missing}`);
      const members = graph.nodes.filter(item => args.around.includes(item.id) || (graph.groups || []).some(group => args.around.includes(group.id) && group.nodeIds.includes(item.id)));
      page = targetPage(graph, args.pageId, members.map(item => item.id));
      rect = wrapBounds(pageContent(graph, page), new Set(args.around));
    } else {
      page = targetPage(graph, args.pageId);
      const spot = args.x === undefined || args.y === undefined ? freeSpot(graph, page) : { x: args.x, y: args.y };
      rect = { x: spot.x, y: spot.y, width: args.width ?? sectionDefault.width, height: args.height ?? sectionDefault.height };
    }
    if (!rect) fail('Nothing to wrap.');
    const section = { id: id(), name: args.name?.trim() || nextSectionName(sections), ...rect, ...(args.color ? { color: args.color } : {}), ...pageField(page) };
    graph.sections = [...sections, section];
    return { sectionId: section.id, pageId: page, x: section.x, y: section.y, width: section.width, height: section.height };
  } });
define('update_section', 'Rename, recolour, resize or move a section. Moving it moves what lies inside it.', { sectionId: itemId, name: text('Section name', { minLength: 1, maxLength: 80 }), color: text('Background as #rrggbb; empty for the neutral default', { pattern: '^(#[0-9a-fA-F]{6})?$' }), position: object({ x: number('Left edge'), y: number('Top edge') }, ['x', 'y'], { description: 'New top-left corner' }), width: number('Width', { minimum: sectionMinimum.width }), height: number('Height', { minimum: sectionMinimum.height }) }, ['sectionId'], { run: ({ args, graph }) => {
  const section = ensure(graph.sections || [], [args.sectionId], 'Section').get(args.sectionId), pages = boardPages(graph);
  if (args.position) {
    const capture = captureSections(pageContent(graph, nodePage(section, pages), pages), new Set([section.id]));
    const moved = moveCaptured({ nodes: graph.nodes, sections: graph.sections }, capture, { x: args.position.x - section.x, y: args.position.y - section.y });
    graph.nodes = reconcileArrows(graph.nodes, moved.nodes); graph.sections = moved.sections;
  }
  const current = graph.sections.find(item => item.id === section.id);
  if (args.name !== undefined) current.name = args.name.trim();
  if (args.color !== undefined) { if (args.color) current.color = args.color; else delete current.color; }
  if (args.width !== undefined) current.width = args.width;
  if (args.height !== undefined) current.height = args.height;
  return { sectionId: section.id };
} });
define('delete_section', 'Delete a section. What lies inside it stays, unless withContents is true.', { sectionId: itemId, withContents: boolean('Also delete the nodes and sections inside it') }, ['sectionId'], { destructive: true, run: ({ args, graph }) => {
  const section = ensure(graph.sections || [], [args.sectionId], 'Section').get(args.sectionId), pages = boardPages(graph);
  let doomed = new Set([section.id]), nodes = 0;
  if (args.withContents) {
    const contents = sectionContents(pageContent(graph, nodePage(section, pages), pages), new Set([section.id]));
    doomed = contents.sectionIds; nodes = contents.nodeIds.size;
    removeNodes(graph, new Set(contents.nodeIds));
  }
  graph.sections = graph.sections.filter(item => !doomed.has(item.id));
  return { deletedSections: doomed.size, deletedNodes: nodes };
} });

define('apply_graph', 'Replace the board’s nodes, connections and groups in one step, for large rearrangements. First call get_board and pass its revision; if anyone changed the board since, nothing is applied. Everything left out is deleted. Keep each connection’s id and order: they number a prompt’s images, and a recreated connection counts as connected last. Pass pages or sections to replace those lists too; leave them out to keep them. Generation history stays.',
  { revision: text('Revision from a fresh get_board', { minLength: 1, maxLength: 64 }), nodes: array('Every node', graphNode, { maxItems: 20000 }), edges: array('Every connection', graphEdge, { maxItems: 50000 }), groups: array('Every group', graphGroup, { maxItems: 20000 }),
    pages: array('Every page, in order', graphPage, { minItems: 1, maxItems: maxPages }), sections: array('Every section', graphSection, { maxItems: maxSections }) }, ['revision', 'nodes', 'edges', 'groups'], { destructive: true, run: ctx => {
    const { args, graph } = ctx;
    if (args.revision !== ctx.revision) fail('The board changed since that get_board. Read it again before replacing it.');
    graph.nodes = args.nodes.map(({ size, ...item }) => onPage(item));
    graph.edges = args.edges; graph.groups = args.groups;
    if (args.pages) graph.pages = args.pages.map(page => ({ id: page.id, name: pageName(page.name) }));
    if (args.sections) graph.sections = args.sections.map(onPage);
    return { applied: true };
  } });

define('create_template', 'Save a custom node on this board: instructions and reference images that every prompt made from it carries. Give it variables for the parts each prompt should set itself (a style, a count, one of a list) and mention them in the instructions as {{name}}.', templateFields, ['name', 'instructions', 'assets'],
  { prepare: (args, env) => assetsExist(env, args.assets), run: ctx => ({ template: ctx.saveTemplate({ name: ctx.args.name, instructions: ctx.args.instructions, assets: ctx.args.assets, ...(ctx.args.color ? { color: ctx.args.color } : {}), ...(ctx.args.variables ? { variables: checkedVariables(ctx.args.variables) } : {}) }) }) });
define('update_template', 'Change a custom node. Prompts already made from it keep their own copy.', { templateId, ...templateFields }, ['templateId'], { prepare: (args, env) => assetsExist(env, args.assets), run: ctx => {
  const existing = templateOf(ctx, ctx.args.templateId), { templateId: _, ...changes } = ctx.args;
  if (changes.variables) checkedVariables(changes.variables);
  return { template: ctx.saveTemplate({ name: existing.name, instructions: existing.instructions, assets: existing.assets, color: existing.color, ...(existing.variables ? { variables: existing.variables } : {}), ...changes }, existing) };
} });
define('delete_template', 'Delete a custom node. Prompts already made from it keep their own copy.', { templateId }, ['templateId'], { destructive: true, run: ctx => { templateOf(ctx, ctx.args.templateId); ctx.deleteTemplate(ctx.args.templateId); return { deleted: ctx.args.templateId }; } });
define('set_node_template', 'Turn a prompt into one made from a custom node, keeping its text, place and connections. Set its variables with update_node.', { nodeId: itemId, templateId }, ['nodeId', 'templateId'], { run: ctx => {
  const item = node(ctx, ctx.args.nodeId), template = templateOf(ctx, ctx.args.templateId);
  if (item.type !== 'text') fail('Only prompts can use a custom node.');
  ctx.graph.nodes = ctx.graph.nodes.map(value => value.id === item.id ? switchNodeTemplate(value, template) : value);
  return { nodeId: item.id };
} });
define('clear_node_template', 'Turn a prompt made from a custom node back into a plain prompt, keeping its text, place and connections.', { nodeId: itemId }, ['nodeId'], { run: ctx => {
  const item = node(ctx, ctx.args.nodeId);
  if (item.type !== 'text') fail('Only prompts can use a custom node.');
  ctx.graph.nodes = ctx.graph.nodes.map(value => value.id === item.id ? switchNodeTemplate(value, null) : value);
  return { nodeId: item.id };
} });
define('start_run', 'Generate as the person’s Generate button would. Video nodes use fal.ai with separate Video access. 3D, Retopology and Meshy tools nodes use fal.ai, the Tripo API or the Meshy API with shared per-person 3D access; Mocap nodes use the site’s AIMoCap key with that same 3D access and make one animated FBX model. Each video or model uses one daily image and counts toward the team budget. Nano Banana and GPT Image use the team’s API keys and the same daily and monthly limits. Codex runs through the person’s open board with their helper and Codex, or a teammate’s Codex they can use. Results appear beside the node. Poll get_run for status. To run a Preprocessor, choose Create maps on the board. Extract, Vectorize and ControlNet use the team’s fal.ai key. Vectorize creates a PNG and an SVG per input. ControlNet can preprocess each input before generating up to four outputs from it. A Split grid node instead cuts its connected images at once, free, and returns the panels it placed (per image: its slideshow group and each panel’s node, file and size) with no runId.', { nodeId: itemId }, ['nodeId'], {
  // Only a split node has work here: its images are cut in the Worker before the room places them. Other nodes start a run.
  work: async (env, args, target, room) => {
    if (!isSplit(target)) return undefined;
    const sources = await room.mcpSplitSources(args.nodeId), grid = splitGrid(target.data), cut = [];
    if (!sources.length) fail('Connect an image to this Split grid node first.');
    if (sources.length > maxSplitImages) fail(`Connect at most ${maxSplitImages} images to one Split grid node.`);
    try { for (const source of sources) cut.push({ nodeId: source.id, asset: source.data.asset, panels: (await splitStoredImage(env, source.data.asset, grid)).panels }); }
    catch (cause) { await Promise.all(cut.map(item => discardPanels(env, item.panels))); throw cause; }
    return { split: true, grid, sources: cut };
  },
  discard: (env, prepared) => prepared?.split ? Promise.all(prepared.sources.map(item => discardPanels(env, item.panels))) : null,
  run: ctx => {
    const { args, graph, prepared } = ctx, item = node(ctx, args.nodeId), sources = splitSources(graph, item.id);
    if (!isSplit(item)) fail('This node is no longer a Split grid node. Read the board and try again.');
    if (sources.length !== prepared.sources.length || sources.some((source, index) => source.id !== prepared.sources[index].nodeId || source.data.asset !== prepared.sources[index].asset)) fail('The images changed while they were being split. Read the board and try again.');
    const page = targetPage(graph, undefined, [item.id]), size = sizeOf(item), by = boardAuthor(ctx.user);
    const placed = splitPlacement({ nodeId: item.id, box: { x: item.position.x, y: item.position.y, ...size }, cuts: sources.map((source, index) => ({ source, panels: prepared.sources[index].panels })), columns: prepared.grid.columns,
      area: pageContent(graph, page), names: graph.nodes, makeId: id, data: { createdAt: now(), ...(by ? { author: by } : {}) } });
    for (const added of placed.nodes) graph.nodes.push({ ...added, z: nextLayer(graph.nodes), ...pageField(page) });
    graph.edges.push(...placed.edges); (graph.groups ||= []).push(...placed.groups);
    const assets = new Map(placed.nodes.map(added => [added.id, added.data]));
    return { nodeId: item.id, pageId: page, ...prepared.grid, images: placed.groups.map((group, index) => ({ imageId: sources[index].id, groupId: group.id,
      panels: group.nodeIds.map(nodeId => ({ nodeId, asset: assets.get(nodeId).asset, ...assets.get(nodeId).pixels })) })) };
  } });
define('list_versions', 'List the board’s saved versions, newest first: a copy every ten minutes while it changes, one kept just before any large deletion or restore, and a daily backup. Each says when, why, how many nodes and images it held, and who edited.', { limit: integer('How many (1–500, default 50)', { minimum: 1, maximum: 500 }) }, [], { access: 'view' });
define('restore_version', 'Put the whole board back as it was in a saved version, for everyone. The board as it is now is saved first, so this can be undone by restoring that copy. Generation history is kept. Ask the user first.', { versionId: text('Version ID from list_versions', { minLength: 1, maxLength: 64 }) }, ['versionId'], { destructive: true });
define('cancel_run', 'Stop a generation this person started. A Codex run is stopped through their open board. Images that already arrived stay.', { runId }, ['runId'], { destructive: true });
define('list_chat', 'Read board chat, newest first, 50 messages per page. Pass the oldest message ID as before for earlier messages. Viewers may also read and post chat.', { before: integer('Oldest message ID from the previous page', { minimum: 1 }) }, [], { access: 'view' });
define('send_chat', 'Post to board chat in this person’s name, marked via agent, visible live to everyone with access. Optional nodeId links to a canvas node. Viewers may post too.', { text: text('Message text (1–2000 characters)', { minLength: 1, maxLength: 2000 }), nodeId: itemId }, ['text'], { access: 'view', writes: true });
for (const tool of tools) toolByName.set(tool.name, tool);

export const listedTools = tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations }));

// A board changes on every edit anywhere; apply_graph compares this to refuse a replacement built from an older read.
export function revisionOf(stateVector) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of stateVector) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(16).padStart(16, '0');
}

// One tool on one board, all at once: the graph is read, changed and checked in the same turn, so nobody's edit lands
// in between. `ctx` comes from the room: graph, templates, revision and the template writers.
export function runBoardTool(tool, ctx) {
  if (tool.access === 'view') return { result: tool.run(ctx) };
  const { runs, ...before } = ctx.graph;
  // A tool changes its own copy of the board. No tool changes a run, and a busy board has thousands, so those are shared.
  ctx.graph = { ...structuredClone(before), runs };
  const result = tool.run(ctx);
  const graph = reconcileStampGraph(before, ctx.graph);
  const old = new Set(before.edges.map(edge => edge.id)), added = graph.edges.filter(edge => !old.has(edge.id));
  if (added.length) {
    const videos = new Set(graph.nodes.filter(isVideo).map(node => node.id));
    graph.nodes = nameImageConnections(graph.nodes, before.edges, added.filter(edge => videos.has(edge.target)));
  }
  try { validateGraph(graph); }
  catch (cause) { fail(`That would leave the board invalid: ${cause.message}`); }
  return { result, graph };
}
