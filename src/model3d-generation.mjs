// What a 3D generator node runs: model, version, per-model settings, inputs and price, shared by the card, the board
// room and MCP so all three agree. Schemas and prices read 2026-11-27:
// https://fal.ai/models/tripo3d/h3.1/image-to-3d/llms.txt ($0.20 no texture, $0.30 standard, $0.40 HD; +$0.20 detailed
//   geometry, +$0.05 quad; face_limit 1000–2,000,000; quad output may come back as FBX)
// https://fal.ai/models/tripo3d/h3.1/multiview-to-3d/llms.txt (2–4 image_urls in the order [front, left, back, right])
// https://fal.ai/models/tripo3d/p2/image-to-3d/llms.txt ($1.00 / $1.10 / $1.20 / $1.30 for none / standard / detailed /
//   extreme; quad free; face_limit 48–50,000, quads at most 25,000)
// https://fal.ai/models/tripo3d/p1/image-to-3d/llms.txt ($0.40 without texture, $0.50 with; face_limit 48–20,000)
// Tripo's own API caps H-series quads at 150,000 faces: https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard
// Smart Mesh multiview and H3.1/P1 delight use Tripo's API. Reserve the estimate and settle at reported credits:
// https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/p, https://developers.tripo3d.ai/en/pricing
// H3.5 exists only on Tripo's own API, and only on its China-mainland platform
// (https://developers.tripo3d.com/en/docs/models-and-versions vs https://developers.tripo3d.ai/en/docs/models-and-versions).
// Meshy on fal, read 2026-11-27:
// https://fal.ai/models/meshy/v7.1/image-to-3d/llms.txt and /meshy/v7.1/multi-image-to-3d ($0.80 untextured, $1.20 textured;
//   topology quad/triangle remesh, target_polycount 100–300,000 (default 30,000), enable_pbr, pose_mode a-pose/t-pose, 1–4 images)
// https://fal.ai/models/meshy/t2.5/image-to-3d/llms.txt (Smart Topology: triangles only, parts split, target_polycount 100–30,000
//   (default 15,000); $0.20 untextured, $0.60 textured, PBR included)
// https://fal.ai/models/meshy/t2/image-to-3d/llms.txt (Smart Topology, faster than T2.5: target_polycount 100–15,000 (default
//   4,000), same inputs and prices). Meshy's own site offers the two as Smart Topology models
//   (https://docs.meshy.ai/en/webapp/image-to-3d), so the card offers them as versions of one Meshy Smart choice.
// Meshy's own API with MESHY_API_KEY (read 2026-12-04): https://docs.meshy.ai/en/api/v2/image-to-3d and /multi-image-to-3d.
//   ai_model meshy-7.1 / meshy-6 / meshy-6-lite / meshy-t2.5 / meshy-t2; geometry_resolution standard / 2k / 4k (Ultra, 7.1
//   only; Multi-Image standard / 2k); should_remesh with topology and target_polycount 100–300,000; texture_model meshy-7
//   with texture_resolution 2k / 4k / 8k. Credits (https://docs.meshy.ai/en/api/pricing): mesh 20 (7.1, 6) or 5 (6 Lite,
//   T2.5, T2); +10 for 2K/4K textures, +15 for 8K; +5 for Ultra geometry. With the key, Meshy runs there; without it, on fal.
// Text to 3D (https://docs.meshy.ai/en/api/v2/text-to-3d, read 2026-12-04) takes the same models, Smart Topology included,
//   and the same settings and credits, from a `prompt` of at most 800 characters instead of images. With images, the
//   same text goes as `texture_prompt` (at most 800, never with texture_image_url, which the board does not send).
// The other fal models, read 2026-11-27:
// https://fal.ai/models/fal-ai/hunyuan-3d/v3.1/pro/image-to-3d/llms.txt ($0.375; +$0.15 each for PBR, extra views and a custom
//   face count; generate_type Geometry = no texture; face_count 40,000–1,500,000; front plus back/left/right views)
// https://fal.ai/models/fal-ai/trellis-2/llms.txt ($0.25 / $0.30 / $0.35 at 512 / 1024 / 1536; decimation_target is a vertex
//   count, 5,000–2,000,000)
// https://fal.ai/models/fal-ai/hyper3d/rodin/v2.5/llms.txt ($0.40; tier, material PBR / Shaded / None, quality_mesh_option
//   from fixed quad and triangle counts, up to 1M triangles on Extreme-Low–Medium and 20K–2M on High–Extreme-High; up to 5
//   images of one object)

export const modelers = Object.freeze({ hunyuan: 'hunyuan', trellis: 'trellis', rodin: 'rodin', tripo: 'tripo', tripoSmart: 'tripoSmart', meshy: 'meshy', meshySmart: 'meshySmart' });
// Nodes saved before a model was stored meant Hunyuan; new nodes store their choice.
export const modelerOf = node => Object.values(modelers).includes(node?.data?.modeler) ? node.data.modeler : modelers.hunyuan;
export const newModeler = modelers.tripo;
export const maxModel3dImages = 4;
export const model3dCounts = Object.freeze([1, 2, 4]);
export const meshViews = Object.freeze(['front', 'left', 'back', 'right']);
export const meshTextures = Object.freeze(['none', 'standard', 'detailed', 'extreme']);
export const meshInputModes = Object.freeze(['separate', 'views']);
export const tripoVersions = Object.freeze({
  'h3.1': { name: 'H3.1', path: 'tripo3d/h3.1', textures: ['none', 'standard', 'detailed'], pbr: true, geometry: true, quad: true, faces: [1000, 2000000], quadFaces: [1000, 150000], views: 'roles', tripoModel: 'v3.1-20260211' },
  p2: { name: 'P2', tip: 'P2: quads or triangles up to 50,000 faces, textures up to 8K.', path: 'tripo3d/p2', textures: ['none', 'standard', 'detailed', 'extreme'], pbr: true, quad: true, faces: [48, 50000], quadFaces: [48, 25000], views: 'roles', tripoModel: 'P2-20260801' },
  p1: { name: 'P1', tip: 'P1: cheaper, triangles up to 20,000, standard texture.', path: 'tripo3d/p1', textures: ['none', 'standard'], faces: [48, 20000], views: 'roles', tripoModel: 'P1-20260311' },
});
// Meshy's direct-API settings: `meshyModel` is its ai_model, `credits` the untextured mesh, `details` the geometry
// resolutions, `optimize` whether the mesh can be remeshed (Smart Topology makes its own), `meshyOnly` that fal lacks it.
export const meshyDetails = Object.freeze(['standard', '2k', '4k']);
export const meshyTextureResolutions = Object.freeze(['2k', '4k', '8k']);
// Meshy Pro is $20 a month for 1,000 credits (https://www.meshy.ai/pricing, read 2026-12-04).
export const meshyCreditUsd = .02;
const meshyBase = { textures: ['none', 'standard'], pbr: true, quad: true, faces: [100, 300000], quadFaces: [100, 300000], views: 'front', poses: true, optimize: true };
export const meshyVersions = Object.freeze({
  // Meshy 7.1 reads the first image as the front and the rest in any order (https://docs.meshy.ai/en/api/multi-image-to-3d, read 2026-11-27).
  'v7.1': { ...meshyBase, name: '7.1', endpoint: 'meshy/v7.1/image-to-3d', viewsEndpoint: 'meshy/v7.1/multi-image-to-3d', meshyModel: 'meshy-7.1', credits: 20, details: meshyDetails },
  v6: { ...meshyBase, name: '6', tip: 'Meshy 6: the previous detailed model, same price as 7.1.', meshyModel: 'meshy-6', credits: 20, meshyOnly: true },
  'v6-lite': { ...meshyBase, name: '6 Lite', tip: 'Meshy 6 Lite: quicker and a quarter of the mesh price, with less detail.', meshyModel: 'meshy-6-lite', credits: 5, meshyOnly: true },
  't2.5': { name: 'T2.5', tip: 'T2.5: newer, sharper detail, up to 30,000 triangles. Same price as T2.', endpoint: 'meshy/t2.5/image-to-3d', textures: ['none', 'standard'], pbr: true, faces: [100, 30000], poses: true, meshyModel: 'meshy-t2.5', credits: 5 },
  t2: { name: 'T2', tip: 'T2: much faster, up to 15,000 triangles, for quick tries and light assets. Same price as T2.5.', endpoint: 'meshy/t2/image-to-3d', textures: ['none', 'standard'], pbr: true, faces: [100, 15000], poses: true, meshyModel: 'meshy-t2', credits: 5 },
});
// A Meshy run on Meshy's own API, named by its ai_model, as the run and the output's Info panel show it.
export const meshyApiEndpoint = (version, views = false, text = false) => `meshy-api/${meshyVersions[version].meshyModel}/${text ? 'text' : views ? 'multi-image' : 'image'}-to-3d`;
const meshyApiNames = Object.fromEntries(Object.entries(meshyVersions).flatMap(([version, spec]) => [[meshyApiEndpoint(version), `Meshy ${spec.name}`],
  [meshyApiEndpoint(version, false, true), `Meshy ${spec.name} text to 3D`], ...spec.views ? [[meshyApiEndpoint(version, true), `Meshy ${spec.name} multi-image`]] : []]));
// Meshy's prompt and texture prompt limit.
export const maxMeshyPrompt = 800;
// Every model that comes in versions, by version key (keys are unique across models). `tip` is the Model button's tooltip,
// from Tripo's model table (https://developers.tripo3d.ai/en/docs/models-and-versions) and Meshy's Smart Topology notes
// (https://docs.meshy.ai/en/webapp/image-to-3d), read 2026-11-27.
export const model3dVersionSpecs = Object.freeze({ ...tripoVersions, ...meshyVersions });
const versionsOf = { tripo: ['h3.1'], tripoSmart: ['p2', 'p1'], meshy: ['v7.1', 'v6', 'v6-lite'], meshySmart: ['t2.5', 't2'] };
export const model3dVersions = modeler => versionsOf[modeler] || [];
// The run's endpoint for the plain one-image call; a resolved node names its real endpoint.
export const model3dModels = Object.freeze({ hunyuan: 'fal-ai/hunyuan-3d/v3.1/pro/image-to-3d', trellis: 'fal-ai/trellis-2', rodin: 'fal-ai/hyper3d/rodin/v2.5', tripo: 'tripo3d/h3.1/image-to-3d', tripoSmart: 'tripo3d/p2/image-to-3d', meshy: 'meshy/v7.1/image-to-3d', meshySmart: 'meshy/t2.5/image-to-3d' });
export const model3dNames = Object.freeze({
  'meshy/v7.1/image-to-3d': 'Meshy 7.1', 'meshy/v7.1/multi-image-to-3d': 'Meshy 7.1 multi-image', 'meshy/t2.5/image-to-3d': 'Meshy T2.5', 'meshy/t2/image-to-3d': 'Meshy T2',
  [model3dModels.hunyuan]: 'Hunyuan 3D 3.1 Pro', [model3dModels.trellis]: 'TRELLIS 2', [model3dModels.rodin]: 'Rodin Gen-2.5',
  'tripo3d/h3.1/image-to-3d': 'Tripo H3.1', 'tripo3d/h3.1/multiview-to-3d': 'Tripo H3.1 multiview',
  'tripo3d/p2/image-to-3d': 'Tripo Smart Mesh P2', 'tripo3d/p1/image-to-3d': 'Tripo Smart Mesh P1',
  'tripo/P2-20260801/multiview-to-model': 'Tripo Smart Mesh P2 multiview', 'tripo/P1-20260311/multiview-to-model': 'Tripo Smart Mesh P1 multiview',
  'tripo/v3.1-20260211/image-to-model': 'Tripo H3.1', 'tripo/v3.1-20260211/multiview-to-model': 'Tripo H3.1 multiview', 'tripo/P1-20260311/image-to-model': 'Tripo Smart Mesh P1',
  ...meshyApiNames,
});
// What each non-Tripo model offers. `views` 'roles' means each image is a named side; 'images' means several pictures of one
// object in any order. `facesLabel` names what the polycount counts; `faceOptions` are the only counts a model takes.
export const meshResolutions = Object.freeze([512, 1024, 1536]);
export const rodinTiers = Object.freeze({ 'extreme-low': 'Gen-2.5-Extreme-Low', low: 'Gen-2.5-Low', medium: 'Gen-2.5-Medium', high: 'Gen-2.5-High', 'extreme-high': 'Gen-2.5-Extreme-High' });
export const modelSpecs = Object.freeze({
  hunyuan: { textures: ['none', 'standard'], pbr: true, pbrOff: true, faces: [40000, 1500000], views: 'roles' },
  meshy: meshyVersions['v7.1'],
  meshySmart: meshyVersions['t2.5'],
  trellis: { resolutions: meshResolutions, faces: [5000, 2000000], facesLabel: 'Vertices' },
  rodin: { textures: ['none', 'standard'], pbr: true, quad: true, tiers: Object.keys(rodinTiers), faceOptions: { quad: [4000, 8000, 18000, 50000, 100000, 200000], triangle: [2000, 20000, 50000, 150000, 500000, 1000000, 2000000] }, views: 'images' },
});
// Rodin's lower tiers stop at 1M triangles; its two highest start at 20K.
const rodinFaces = (tier, quad) => modelSpecs.rodin.faceOptions[quad ? 'quad' : 'triangle'].filter(count => quad || (['high', 'extreme-high'].includes(tier) ? count >= 20000 : count <= 1000000));
export const model3dDefaults = Object.freeze({ meshTexture: 'standard', meshPbr: true, meshGeometry: 'standard', meshQuad: false, meshCount: 1, meshInputs: 'separate', meshResolution: 1024, meshTier: 'high',
  meshDetail: 'standard', meshOptimize: true, meshTextureResolution: '2k' });
export const model3dSettingsKeys = Object.freeze(['meshVersion', 'meshTexture', 'meshPbr', 'meshDelight', 'meshGeometry', 'meshQuad', 'meshFaces', 'meshCount', 'meshInputs', 'meshResolution', 'meshTier', 'meshPose',
  'meshDetail', 'meshOptimize', 'meshTextureResolution']);
export const meshPoses = Object.freeze(['as-is', 'a-pose', 't-pose']);
const maxFaces = 5000000;
const geometryQualities = ['standard', 'detailed'];
const isVersion = value => typeof value === 'string' && Object.hasOwn(model3dVersionSpecs, value);
const integerIn = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

// The card grows with its rows (measured on the board, Nov 27 2026: hidden settings 86 px, Tripo with one image ≈530 px,
// each further image row ≈43 px). A server without the browser's measurement reserves this much for a new card.
export function model3dCardHeight(data = {}, images = 1) {
  if (data.settingsHidden === true) return 86;
  return 500 + 43 * Math.max(0, images - 1);
}

// Per browser, like the last image generator (src/generator.mjs): the model and settings this person last chose, so a
// new 3D node starts the way they left the previous one. Views and the hidden-settings view belong to one node only.
export const lastModel3dKey = 'concept-graph-last-model3d';
export function rememberModel3d(data, storage = globalThis.localStorage) {
  const value = Object.fromEntries(['modeler', ...model3dSettingsKeys].filter(key => data?.[key] !== undefined).map(key => [key, data[key]]));
  try { storage.setItem(lastModel3dKey, JSON.stringify(value)); } catch {}
}
export function rememberedModel3d(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage.getItem(lastModel3dKey)), settings = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { modeler: newModeler };
    for (const key of model3dSettingsKeys) if (value[key] !== undefined) try { validateModel3d({ [key]: value[key] }); settings[key] = value[key]; } catch {}
    return { modeler: Object.values(modelers).includes(value.modeler) ? value.modeler : newModeler, ...settings };
  } catch { return { modeler: newModeler }; }
}

export function validateModel3d(data) {
  if (data.meshVersion !== undefined && !isVersion(data.meshVersion)) throw new Error('Invalid 3D model version.');
  if (data.meshTexture !== undefined && !meshTextures.includes(data.meshTexture)) throw new Error('Invalid 3D texture setting.');
  for (const key of ['meshPbr', 'meshDelight', 'meshQuad', 'meshOptimize', 'settingsHidden']) if (data[key] !== undefined && typeof data[key] !== 'boolean') throw new Error('Invalid 3D setting.');
  if (data.meshDetail !== undefined && !meshyDetails.includes(data.meshDetail)) throw new Error('Invalid 3D detail setting.');
  if (data.meshTextureResolution !== undefined && !meshyTextureResolutions.includes(data.meshTextureResolution)) throw new Error('Invalid 3D texture resolution.');
  if (data.meshGeometry !== undefined && !geometryQualities.includes(data.meshGeometry)) throw new Error('Invalid 3D geometry setting.');
  if (data.meshFaces !== undefined && !integerIn(data.meshFaces, 1, maxFaces)) throw new Error('Invalid 3D polycount.');
  if (data.meshCount !== undefined && !model3dCounts.includes(data.meshCount)) throw new Error('Invalid number of 3D models.');
  if (data.meshInputs !== undefined && !meshInputModes.includes(data.meshInputs)) throw new Error('Invalid 3D input mode.');
  if (data.meshResolution !== undefined && !meshResolutions.includes(data.meshResolution)) throw new Error('Invalid 3D resolution.');
  if (data.meshPose !== undefined && !meshPoses.includes(data.meshPose)) throw new Error('Invalid 3D pose.');
  if (data.meshTier !== undefined && !Object.hasOwn(rodinTiers, data.meshTier)) throw new Error('Invalid 3D quality tier.');
  if (data.meshViews !== undefined && (!data.meshViews || typeof data.meshViews !== 'object' || Array.isArray(data.meshViews) || Object.keys(data.meshViews).length > 1000
    || Object.entries(data.meshViews).some(([id, view]) => !id || id.length > 120 || !meshViews.includes(view)))) throw new Error('Invalid 3D views.');
}

const meshSettingChecks = {
  version: isVersion, texture: value => meshTextures.includes(value), pbr: value => typeof value === 'boolean', delight: value => typeof value === 'boolean',
  geometry: value => geometryQualities.includes(value), quad: value => typeof value === 'boolean',
  faces: value => integerIn(value, 1, maxFaces), views: value => integerIn(value, 2, 4), seed: value => integerIn(value, 0, 65535),
  resolution: value => meshResolutions.includes(value), tier: value => typeof value === 'string' && Object.hasOwn(rodinTiers, value), pose: value => ['a-pose', 't-pose'].includes(value),
  detail: value => meshyDetails.includes(value), optimize: value => typeof value === 'boolean', textureResolution: value => meshyTextureResolutions.includes(value),
  prompt: value => typeof value === 'string' && !!value.trim() && value.length <= maxMeshyPrompt, texturePrompt: value => typeof value === 'string' && !!value.trim() && value.length <= maxMeshyPrompt,
};
export function validateMeshSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)
    || Object.entries(settings).some(([key, value]) => !Object.hasOwn(meshSettingChecks, key) || !meshSettingChecks[key](value))) throw new Error('Invalid 3D mesh settings.');
}

export const model3dReasons = Object.freeze({
  viewsCount: 'Views need 2–4 images of the same object.',
  viewsFront: 'Choose which image is the Front view.',
  viewsTripoKey: 'Smart Mesh views run on Tripo’s own API, and this site has no Tripo API key yet.',
  delightTripoKey: 'This model needs a Tripo API key to remove lighting. With fal, choose Smart Mesh P2 and Each image.',
  meshyKey: 'This Meshy model runs on Meshy’s own API, and this site has no Meshy API key yet.',
  meshyText: 'Meshy Text to 3D runs on Meshy’s own API, and this site has no Meshy API key yet. Connect an image to use Meshy.',
  meshyNone: 'Connect an image, or write what to make.',
  meshyLong: 'Keep the Meshy prompt to 800 characters.',
  viewsDuplicate: 'Each view can be used only once.',
  none: 'Connect an image to turn into 3D.',
  many: 'Connect at most 4 images to one 3D node.',
});

// Meshy credits for one model on its own API (https://docs.meshy.ai/en/api/pricing, read 2026-12-04).
export function meshyCredits(applied) {
  const textured = applied.meshTexture !== undefined && applied.meshTexture !== 'none';
  return meshyVersions[applied.meshVersion].credits + (textured ? applied.meshTextureResolution === '8k' ? 15 : 10 : 0) + (['2k', '4k'].includes(applied.meshDetail) ? 5 : 0);
}

// Price of one model with these applied settings; `provider` 'meshy' prices Meshy's own API in credits.
export function model3dCallUsd(modeler, applied, provider) {
  if (provider === 'meshy') return Math.round(meshyCredits(applied) * meshyCreditUsd * 10000) / 10000;
  const texture = applied.meshTexture;
  if (modeler === modelers.tripo) return ((texture === 'none' ? 20 : texture === 'detailed' ? 40 : 30) + (applied.meshGeometry === 'detailed' ? 20 : 0) + (applied.meshQuad ? 5 : 0)) / 100;
  if (modeler === modelers.tripoSmart && applied.meshVersion === 'p1') return texture === 'none' ? .40 : .50;
  if (modeler === modelers.tripoSmart) return { none: 1, standard: 1.1, detailed: 1.2, extreme: 1.3 }[texture];
  if (modeler === modelers.hunyuan) return (375 + (applied.meshPbr ? 150 : 0) + (applied.meshViews ? 150 : 0) + (applied.meshFaces !== 'auto' ? 150 : 0)) / 1000;
  if (modeler === modelers.trellis) return { 512: .25, 1024: .30, 1536: .35 }[applied.meshResolution];
  if (modeler === modelers.meshy) return texture === 'none' ? .80 : 1.20;
  if (modeler === modelers.meshySmart) return texture === 'none' ? .20 : .60;
  return .40;
}

// Images in connection order. Unset views follow Tripo's order (front, left, back, right) by position.
export function viewInputs(node, images) {
  const assigned = node.data.meshViews || {};
  return images.map((image, index) => ({ ...image, view: Object.hasOwn(assigned, image.nodeId) ? assigned[image.nodeId] : meshViews[index] || 'right' }));
}

// `tripoApi`: whether the site has a key for direct Tripo generation. `meshyApi`: whether the site has a Meshy API key;
// Meshy then runs on Meshy's own API with its Detail, Optimize and texture resolution settings, otherwise on fal.
export function resolveModel3d(node, images = [], { tripoApi = true, meshyApi = false } = {}) {
  const modeler = modelerOf(node), tripo = modeler === modelers.tripo || modeler === modelers.tripoSmart, data = node.data;
  const requested = { ...model3dDefaults, ...Object.fromEntries(model3dSettingsKeys.filter(key => data[key] !== undefined).map(key => [key, data[key]])) };
  if (data.meshViews !== undefined) requested.meshViews = data.meshViews;
  const versions = model3dVersions(modeler), version = versions.includes(requested.meshVersion) ? requested.meshVersion : versions[0];
  // Views someone chose on another model stay stored for when they switch back; a model without views uses Each image.
  // Meshy with no image connected makes the model from the node's own text (Text to 3D); with images that text is its texture prompt.
  const meshy = modeler === modelers.meshy || modeler === modelers.meshySmart, prompt = meshy && typeof data.text === 'string' ? data.text.trim() : '', text = meshy && !images.length && !!prompt;
  const spec = versions.length ? model3dVersionSpecs[version] : modelSpecs[modeler], views = !text && requested.meshInputs === 'views' && !!spec.views;
  const smartViews = views && modeler === modelers.tripoSmart;
  const directDelight = tripo && version !== 'p2' && requested.meshTexture !== 'none' && requested.meshDelight === true;
  const direct = meshyApi && !!spec.meshyModel, provider = direct ? 'meshy' : smartViews || directDelight ? 'tripo' : 'fal';
  const applied = { meshCount: model3dCounts.includes(requested.meshCount) ? requested.meshCount : 1, meshInputs: views ? 'views' : 'separate' };
  if (versions.length) applied.meshVersion = version;
  if (spec.textures) applied.meshTexture = spec.textures.includes(requested.meshTexture) ? requested.meshTexture
    : requested.meshTexture === 'none' ? 'none' : spec.textures.includes('detailed') ? 'detailed' : 'standard';
  // Hunyuan's PBR is a paid add-on that fal leaves off, so it starts off there; elsewhere PBR comes with the texture.
  if (spec.pbr) applied.meshPbr = applied.meshTexture !== 'none' && (data.meshPbr !== undefined ? data.meshPbr : !spec.pbrOff);
  if (tripo && applied.meshTexture !== 'none') applied.meshDelight = data.meshDelight ?? (version === 'p2' && !views);
  if (spec.geometry) applied.meshGeometry = requested.meshGeometry === 'detailed' ? 'detailed' : 'standard';
  if (spec.resolutions) applied.meshResolution = spec.resolutions.includes(requested.meshResolution) ? requested.meshResolution : 1024;
  if (spec.tiers) applied.meshTier = spec.tiers.includes(requested.meshTier) ? requested.meshTier : 'high';
  if (spec.poses) applied.meshPose = meshPoses.includes(requested.meshPose) ? requested.meshPose : 'as-is';
  // Ultra geometry is 7.1 only, and Multi-Image stops at 2K. Optimize off keeps the generated mesh, so no topology or polycount.
  if (direct && spec.details) { const details = views ? spec.details.slice(0, 2) : spec.details; applied.meshDetail = details.includes(requested.meshDetail) ? requested.meshDetail : details.at(-1); }
  if (direct && spec.optimize) applied.meshOptimize = requested.meshOptimize !== false;
  if (direct && applied.meshTexture !== 'none') applied.meshTextureResolution = meshyTextureResolutions.includes(requested.meshTextureResolution) ? requested.meshTextureResolution : '2k';
  const remesh = applied.meshOptimize !== false;
  applied.meshQuad = !!spec.quad && remesh && requested.meshQuad === true;
  let faceRange = !remesh ? undefined : applied.meshQuad ? spec.quadFaces : spec.faces;
  if (provider === 'tripo' && version === 'p1') faceRange = [50, 20000];
  if (provider === 'tripo' && version === 'h3.1' && !applied.meshQuad && applied.meshGeometry === 'standard') faceRange = [1000, 1500000];
  if (spec.faceOptions) {
    // The nearest count the tier and topology allow, measured on a log scale (12,000 lands on 8K or 18K, not 50K).
    const options = rodinFaces(applied.meshTier, applied.meshQuad);
    applied.meshFaces = requested.meshFaces === undefined ? 'auto' : options.reduce((best, count) => Math.abs(Math.log(count / requested.meshFaces)) < Math.abs(Math.log(best / requested.meshFaces)) ? count : best);
  } else if (faceRange) {
    const [low, high] = faceRange;
    applied.meshFaces = requested.meshFaces === undefined ? 'auto' : Math.min(high, Math.max(low, requested.meshFaces));
  }
  // A setting someone chose that this model changes or ignores; defaults never show.
  const unsupported = {};
  for (const key of model3dSettingsKeys) {
    if (data[key] === undefined || key === 'meshInputs') continue;
    if ((key === 'meshPbr' || key === 'meshDelight' || key === 'meshTextureResolution') && applied.meshTexture === 'none') continue;
    if ((key === 'meshQuad' || key === 'meshFaces') && !remesh) continue;
    if (applied[key] === undefined) unsupported[key] = 'unsupported';
    else if (applied[key] !== requested[key]) unsupported[key] = 'clamped';
  }
  const issues = [], issue = (reason, list = []) => issues.push({ reason, nodeIds: list.map(image => image.nodeId) });
  const roles = spec.views === 'roles', frontOnly = spec.views === 'front';
  // A front-only model takes the image someone marked Front (else the first) as the front, then the rest as they come.
  const frontId = frontOnly && (images.find(image => node.data.meshViews?.[image.nodeId] === 'front') || images[0])?.nodeId;
  const inputs = views && roles ? viewInputs(node, images) : views && frontOnly ? images.map(image => ({ ...image, view: image.nodeId === frontId ? 'front' : 'other' })) : images;
  if (provider === 'tripo' && !tripoApi) issue(smartViews ? model3dReasons.viewsTripoKey : model3dReasons.delightTripoKey);
  if (text && !meshyApi) issue(model3dReasons.meshyText);
  if ((text || direct) && prompt.length > maxMeshyPrompt) issue(model3dReasons.meshyLong);
  if (!inputs.length && !text) issue(meshy && meshyApi ? model3dReasons.meshyNone : model3dReasons.none);
  if (inputs.length > maxModel3dImages) issue(model3dReasons.many, inputs);
  if (spec.meshyOnly && !meshyApi) issue(model3dReasons.meshyKey);
  if (views) {
    if (inputs.length && (inputs.length < 2 || inputs.length > maxModel3dImages)) issue(model3dReasons.viewsCount, inputs);
    if (roles) {
      if (inputs.length >= 2 && !inputs.some(input => input.view === 'front')) issue(model3dReasons.viewsFront, inputs);
      const taken = new Map();
      for (const input of inputs) taken.set(input.view, [...taken.get(input.view) || [], input]);
      const repeated = [...taken.values()].filter(list => list.length > 1).flat();
      if (repeated.length) issue(model3dReasons.viewsDuplicate, repeated);
      applied.meshViews = Object.fromEntries(inputs.map(input => [input.nodeId, input.view]));
    } else if (frontOnly) applied.meshViews = frontId ? { [frontId]: 'front' } : {};
    else if (spec.views) applied.meshViews = Object.fromEntries(inputs.map((input, index) => [input.nodeId, meshViews[index] || 'right']));
  }
  // One call per image (or one for all views, or one from text), repeated for the number of models.
  const groups = text ? [[]] : views ? (inputs.length ? [roles ? [...inputs].sort((a, b) => meshViews.indexOf(a.view) - meshViews.indexOf(b.view)) : frontOnly ? [...inputs].sort((a, b) => Number(b.view === 'front') - Number(a.view === 'front')) : inputs] : []) : inputs.map(input => [input]);
  const calls = Array.from({ length: applied.meshCount }, () => groups).flat();
  const endpoint = direct ? meshyApiEndpoint(version, views, text) : provider === 'tripo' ? `tripo/${spec.tripoModel}/${views ? 'multiview' : 'image'}-to-model` : tripo ? `${spec.path}/${views && spec.views ? 'multiview' : 'image'}-to-3d`
    : views && spec.viewsEndpoint ? spec.viewsEndpoint : spec.endpoint || model3dModels[modeler];
  const callUsd = model3dCallUsd(modeler, applied, provider), usd = Math.round(calls.length * callUsd * 10000) / 10000;
  // The text Meshy gets: the model's description in Text to 3D, else a texture prompt for a textured model on its API.
  const meshyPrompt = text ? prompt : direct && prompt && applied.meshTexture !== 'none' ? prompt : undefined;
  return { modeler, tripo, provider, version: applied.meshVersion, spec, faceRange, endpoint, requested, applied, unsupported, inputs, views, text, prompt: meshyPrompt, calls, issues, blocked: !!issues.length, callUsd, usd };
}

// The counts Rodin offers for the node's tier and topology, for its polycount list.
export const rodinFaceOptions = applied => rodinFaces(applied.meshTier, applied.meshQuad);
const countLabel = count => count >= 1000000 ? `${count / 1000000}M` : `${count / 1000}K`;

// Provider input for one call, with image URLs for fal or file tokens for Tripo.
export function model3dInput(resolved, urls, seed) {
  const { modeler, applied: a, spec } = resolved, views = resolved.views && spec.views;
  if (resolved.blocked) throw new Error(resolved.issues[0].reason);
  const byView = view => urls[resolved.calls[0].findIndex(input => input.view === view)];
  // Only fal P2 and direct Tripo expose delight. Pin the texture model that implements it.
  const lighting = a.meshDelight !== undefined && (resolved.provider === 'tripo' || a.meshVersion === 'p2')
    ? { texture_version: 'v3.5-20260815', delight: a.meshDelight } : {};
  if (resolved.provider === 'tripo') {
    const source = views ? { inputs: resolved.calls[0].map((image, index) => ({ [image.view]: urls[index] })) } : { input: urls[0] };
    const input = { model: spec.tripoModel, ...source, texture: a.meshTexture !== 'none', ...lighting };
    // Tripo forces texture back on when PBR is true, including the API's default for P1.
    if (!input.texture || spec.pbr) input.pbr = input.texture && a.meshPbr;
    if (a.meshTexture !== 'none' && a.meshVersion !== 'p1') input.texture_quality = a.meshTexture;
    if (spec.geometry) input.geometry_quality = a.meshGeometry;
    if (spec.quad) input.quad = a.meshQuad;
    if (a.meshFaces !== 'auto') input.face_limit = a.meshFaces;
    if (seed !== undefined) { input.model_seed = seed; if (a.meshTexture !== 'none') input.texture_seed = seed; }
    return input;
  }
  if (resolved.provider === 'meshy') {
    // Meshy's own API: image data URIs, front first. Its quads survive only in FBX (a GLB stores triangles).
    const textured = a.meshTexture !== 'none', input = { ...(resolved.text ? { prompt: resolved.prompt } : views ? { image_urls: urls } : { image_url: urls[0] }), ai_model: spec.meshyModel, should_texture: textured };
    if (!resolved.text && resolved.prompt) input.texture_prompt = resolved.prompt;
    if (textured) Object.assign(input, { texture_model: 'meshy-7', enable_pbr: !!a.meshPbr, texture_resolution: a.meshTextureResolution });
    if (a.meshDetail) input.geometry_resolution = a.meshDetail;
    if (spec.optimize) input.should_remesh = a.meshOptimize;
    if (spec.quad && a.meshOptimize) input.topology = a.meshQuad ? 'quad' : 'triangle';
    if (a.meshFaces !== undefined && a.meshFaces !== 'auto') input.target_polycount = a.meshFaces;
    if (a.meshPose !== 'as-is') input.pose_mode = a.meshPose;
    input.target_formats = a.meshQuad ? ['glb', 'fbx'] : ['glb'];
    return input;
  }
  if (resolved.tripo) {
    const input = { texture: a.meshTexture !== 'none', ...lighting };
    if (spec.pbr) input.pbr = a.meshPbr;
    if (a.meshTexture !== 'none' && a.meshVersion !== 'p1') input.texture_quality = a.meshTexture;
    if (spec.geometry) input.geometry_quality = a.meshGeometry;
    if (spec.quad) input.quad = a.meshQuad;
    if (a.meshFaces !== 'auto') input.face_limit = a.meshFaces;
    if (seed !== undefined) { input.model_seed = seed; if (a.meshTexture !== 'none' && a.meshVersion !== 'p1') input.texture_seed = seed; }
    if (views) {
      // Positional [front, left, back, right]; a skipped view is an empty slot, trailing ones are left out.
      const slots = meshViews.map(view => byView(view) || '');
      while (slots.length && !slots.at(-1)) slots.pop();
      input.image_urls = slots;
    } else input.image_url = urls[0];
    return input;
  }
  if (modeler === modelers.meshy || modeler === modelers.meshySmart) {
    const input = { ...(views ? { image_urls: urls } : { image_url: urls[0] }), should_texture: a.meshTexture !== 'none', enable_pbr: !!a.meshPbr };
    if (a.meshPose !== 'as-is') input.pose_mode = a.meshPose;
    if (a.meshFaces !== 'auto') input.target_polycount = a.meshFaces;
    if (modeler === modelers.meshy) Object.assign(input, { topology: a.meshQuad ? 'quad' : 'triangle', should_remesh: true });
    return input;
  }
  if (modeler === modelers.trellis) return { image_url: urls[0], resolution: a.meshResolution, ...(a.meshFaces !== 'auto' ? { decimation_target: a.meshFaces } : {}), ...(seed !== undefined ? { seed } : {}) };
  if (modeler === modelers.rodin) return { image_urls: views ? urls : [urls[0]], geometry_file_format: 'glb', material: a.meshTexture === 'none' ? 'None' : a.meshPbr ? 'PBR' : 'Shaded', tier: rodinTiers[a.meshTier],
    ...(a.meshFaces !== 'auto' ? { quality_mesh_option: `${countLabel(a.meshFaces)} ${a.meshQuad ? 'Quad' : 'Triangle'}` } : {}), ...(seed !== undefined ? { seed } : {}) };
  const input = { input_image_url: views ? byView('front') : urls[0], generate_type: a.meshTexture === 'none' ? 'Geometry' : 'Normal', enable_pbr: !!a.meshPbr };
  if (views) for (const view of ['left', 'back', 'right']) if (byView(view)) input[`${view}_image_url`] = byView(view);
  if (a.meshFaces !== 'auto') input.face_count = a.meshFaces;
  return input;
}

// The applied settings an output model keeps, for its Info panel.
export function model3dOutputSettings(resolved, seed) {
  const { applied } = resolved;
  return Object.fromEntries(Object.entries({ version: applied.meshVersion, texture: applied.meshTexture, pbr: applied.meshPbr, delight: applied.meshDelight, geometry: applied.meshGeometry, quad: resolved.spec.quad || resolved.tripo ? applied.meshQuad : undefined,
    faces: applied.meshFaces === 'auto' ? undefined : applied.meshFaces, views: resolved.views && resolved.spec.views ? resolved.inputs.length : undefined,
    resolution: applied.meshResolution, tier: applied.meshTier, pose: applied.meshPose === 'as-is' ? undefined : applied.meshPose, seed,
    detail: applied.meshDetail, optimize: applied.meshOptimize, textureResolution: applied.meshTextureResolution,
    ...(resolved.text ? { prompt: resolved.prompt } : { texturePrompt: resolved.prompt }) }).filter(([, value]) => value !== undefined));
}
