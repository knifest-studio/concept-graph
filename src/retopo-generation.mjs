// A Retopology node turns dense 3D models into clean low-poly ones: each connected model node (GLB or FBX on the board)
// becomes one new model beside it. Shared by the card, the board room and MCP, like src/model3d-generation.mjs.
// Providers and prices read 2026-11-27:
// Tripo's own API, POST /v3/mesh/decimate (site TRIPO_API_KEY): https://developers.tripo3d.ai/en/docs/mesh-decimate.md
//   v3.0 newest (35 credits triangles, 40 quads, optional smart_uv at no extra cost), v2.0 Smart (30), v1.0 Basic (10);
//   face_limit 500–20,000 triangles or 500–10,000 quads; bake textures except on v1.0; model input ≤150 MB, URL or file token.
//   Pricing: https://developers.tripo3d.ai/en/pricing (1 credit = $0.01).
// Rodin Low Poly on fal, hyper3d/lowpoly/mesh-to-3d ($0.20): https://fal.ai/models/hyper3d/lowpoly/mesh-to-3d/llms.txt
//   face_count 200–10,000 (default 4,000), mesh_mode Quad / Raw (triangles) / NGon, resolution Basic / High, transfer_texture.

export const retopoTask = 'retopo';
export const isRetopo = node => node?.type === 'text' && node.data?.task === retopoTask;
export const retopoProviders = Object.freeze({ tripo: 'tripo', rodin: 'rodin' });
export const retopoProviderOf = node => Object.values(retopoProviders).includes(node?.data?.retopoProvider) ? node.data.retopoProvider : retopoProviders.tripo;
export const maxRetopoModels = 4;
export const retopoVersions = Object.freeze(['v3.0', 'v2.0', 'v1.0']);
export const retopoTopologies = Object.freeze(['triangle', 'quad', 'ngon']);
export const retopoResolutions = Object.freeze(['Basic', 'High']);
export const retopoEndpoints = Object.freeze({ tripo: 'tripo/mesh/decimate', rodin: 'hyper3d/lowpoly/mesh-to-3d' });
export const retopoNames = Object.freeze({ [retopoEndpoints.tripo]: 'Tripo Retopology', [retopoEndpoints.rodin]: 'Rodin Low Poly' });
export const retopoSpecs = Object.freeze({
  tripo: { versions: retopoVersions, topologies: ['triangle', 'quad'], faces: [500, 20000], quadFaces: [500, 10000], uv: ['v3.0'], bake: ['v3.0', 'v2.0'] },
  rodin: { topologies: ['quad', 'triangle', 'ngon'], faces: [200, 10000], resolutions: retopoResolutions, bake: true },
});
// Defaults are never stored on a node, so only someone's own choice shows as a clamp.
export const retopoDefaults = Object.freeze({ retopoVersion: 'v3.0', retopoTopology: 'quad', retopoFaces: undefined, retopoUv: true, retopoBake: true, retopoResolution: 'Basic' });
export const retopoSettingsKeys = Object.freeze(['retopoVersion', 'retopoTopology', 'retopoFaces', 'retopoUv', 'retopoBake', 'retopoResolution']);

export function validateRetopo(data) {
  if (data.retopoProvider !== undefined && !Object.values(retopoProviders).includes(data.retopoProvider)) throw new Error('Invalid retopology provider.');
  if (data.retopoVersion !== undefined && !retopoVersions.includes(data.retopoVersion)) throw new Error('Invalid retopology version.');
  if (data.retopoTopology !== undefined && !retopoTopologies.includes(data.retopoTopology)) throw new Error('Invalid retopology topology.');
  if (data.retopoFaces !== undefined && (!Number.isSafeInteger(data.retopoFaces) || data.retopoFaces < 1 || data.retopoFaces > 1000000)) throw new Error('Invalid retopology polycount.');
  for (const key of ['retopoUv', 'retopoBake', 'settingsHidden']) if (data[key] !== undefined && typeof data[key] !== 'boolean') throw new Error('Invalid retopology setting.');
  if (data.retopoResolution !== undefined && !retopoResolutions.includes(data.retopoResolution)) throw new Error('Invalid retopology resolution.');
}

export const retopoReasons = Object.freeze({
  none: 'Connect a 3D model to retopologize.',
  many: 'Connect at most 4 models to one Retopology node.',
  tripoKey: 'Tripo Retopology runs on Tripo’s own API, and this site has no Tripo API key yet.',
});

export function retopoCallUsd(provider, applied) {
  if (provider === retopoProviders.rodin) return .20;
  return applied.retopoVersion === 'v1.0' ? .10 : applied.retopoVersion === 'v2.0' ? .30 : applied.retopoTopology === 'quad' ? .40 : .35;
}

// `models` are the connected model nodes' { nodeId, asset, label, bytes? } in connection order.
export function resolveRetopo(node, models = [], { tripoApi = true } = {}) {
  const provider = retopoProviderOf(node), spec = retopoSpecs[provider], data = node.data;
  const requested = { ...retopoDefaults, ...Object.fromEntries(retopoSettingsKeys.filter(key => data[key] !== undefined).map(key => [key, data[key]])) };
  const applied = {};
  if (spec.versions) applied.retopoVersion = spec.versions.includes(requested.retopoVersion) ? requested.retopoVersion : spec.versions[0];
  applied.retopoTopology = spec.topologies.includes(requested.retopoTopology) ? requested.retopoTopology : spec.topologies[0];
  const [low, high] = applied.retopoTopology === 'quad' && spec.quadFaces ? spec.quadFaces : spec.faces;
  applied.retopoFaces = requested.retopoFaces === undefined ? 'auto' : Math.min(high, Math.max(low, requested.retopoFaces));
  if (spec.uv) applied.retopoUv = spec.uv.includes(applied.retopoVersion) && requested.retopoUv !== false;
  if (spec.bake) applied.retopoBake = (spec.bake === true || spec.bake.includes(applied.retopoVersion)) && requested.retopoBake !== false;
  if (spec.resolutions) applied.retopoResolution = spec.resolutions.includes(requested.retopoResolution) ? requested.retopoResolution : 'Basic';
  // Rodin has no "let the model decide": its own default is 4,000 faces.
  if (provider === retopoProviders.rodin && applied.retopoFaces === 'auto') applied.retopoFaces = 4000;
  const unsupported = {};
  for (const key of retopoSettingsKeys) if (data[key] !== undefined) {
    if (applied[key] === undefined || (typeof applied[key] === 'boolean' && applied[key] !== requested[key])) unsupported[key] = 'unsupported';
    else if (applied[key] !== requested[key]) unsupported[key] = 'clamped';
  }
  const issues = [], issue = (reason, list = []) => issues.push({ reason, nodeIds: list.map(model => model.nodeId) });
  if (!models.length) issue(retopoReasons.none);
  if (models.length > maxRetopoModels) issue(retopoReasons.many, models);
  if (provider === retopoProviders.tripo && !tripoApi) issue(retopoReasons.tripoKey);
  const calls = models.map(model => [model]), callUsd = retopoCallUsd(provider, applied);
  return { provider, spec, endpoint: retopoEndpoints[provider], requested, applied, unsupported, inputs: models, calls, issues, blocked: !!issues.length, callUsd, usd: Math.round(calls.length * callUsd * 10000) / 10000 };
}

// The provider's request body for one model; `url` is a short-lived link (or Tripo file token) to the source model file.
export function retopoInput(resolved, url) {
  const { provider, applied: a } = resolved;
  if (resolved.blocked) throw new Error(resolved.issues[0].reason);
  if (provider === retopoProviders.rodin) return { model_url: url, face_count: a.retopoFaces, mesh_mode: { quad: 'Quad', triangle: 'Raw', ngon: 'NGon' }[a.retopoTopology], resolution: a.retopoResolution, transfer_texture: a.retopoBake, geometry_file_format: a.retopoTopology === 'triangle' ? 'glb' : 'fbx' };
  const input = { input: url, model: a.retopoVersion, quad: a.retopoTopology === 'quad' };
  if (a.retopoFaces !== 'auto') input.face_limit = a.retopoFaces;
  if (a.retopoVersion === 'v3.0') input.smart_uv = a.retopoUv;
  if (a.retopoBake !== undefined && a.retopoVersion !== 'v1.0') input.bake = a.retopoBake;
  return input;
}

// What an output model keeps for its Info panel.
export function retopoOutputSettings(resolved) {
  const { provider, applied: a } = resolved;
  return Object.fromEntries(Object.entries({ retopo: provider, version: a.retopoVersion, topology: a.retopoTopology, faces: a.retopoFaces === 'auto' ? undefined : a.retopoFaces, uv: a.retopoUv, bake: a.retopoBake, resolution: a.retopoResolution }).filter(([, value]) => value !== undefined));
}

const outputFields = { retopo: 'retopoProvider', version: 'retopoVersion', topology: 'retopoTopology', faces: 'retopoFaces', uv: 'retopoUv', bake: 'retopoBake', resolution: 'retopoResolution' };
export function validateRetopoSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings) || !Object.hasOwn(settings, 'retopo') || !Object.values(retopoProviders).includes(settings.retopo)
    || Object.keys(settings).some(key => !Object.hasOwn(outputFields, key))) throw new Error('Invalid retopology output settings.');
  validateRetopo(Object.fromEntries(Object.entries(settings).map(([key, value]) => [outputFields[key], value])));
}
