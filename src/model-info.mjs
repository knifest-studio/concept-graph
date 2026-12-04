import { LineBasicMaterial, LineSegments, WireframeGeometry } from 'three';
import { imageName, modelNames } from '../graph.mjs';
import { meshyApiEndpoint, model3dModels, model3dVersionSpecs } from './model3d-generation.mjs';
import { retopoEndpoints } from './retopo-generation.mjs';
import { meshyToolEndpoints } from './meshy-tools.mjs';
import { mocapModel } from './mocap-generation.mjs';
import { boardAuthor } from './annotations.mjs';
import { formatDuration } from './image-info.mjs';
import { language, plural, t } from './i18n.mjs';

export const formatCount = count => Number.isSafeInteger(count) && count >= 0 ? count.toLocaleString(language()) : '—';
export function formatBytes(bytes) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) return '—';
  const unit = bytes >= 1e6 ? 'MB' : bytes >= 1e3 ? 'KB' : 'B', scale = unit === 'MB' ? 1e6 : unit === 'KB' ? 1e3 : 1;
  const size = (bytes / scale).toLocaleString(language(), { maximumFractionDigits: 1 });
  return unit === 'MB' ? t('{size} MB', { size }) : unit === 'KB' ? t('{size} KB', { size }) : t('{size} B', { size });
}

const textureNames = { none: 'No texture', standard: 'Standard', detailed: 'HD', extreme: '8K' };
const tierNames = { 'extreme-low': 'Lowest detail', low: 'Low detail', medium: 'Medium detail', high: 'High detail', 'extreme-high': 'Highest detail' };
const meshRows = mesh => [
  mesh.version && { key: 'version', label: t('Model'), value: model3dVersionSpecs[mesh.version]?.name || mesh.version },
  mesh.texture && { key: 'texture', label: t('Texture'), value: t(textureNames[mesh.texture]) },
  typeof mesh.pbr === 'boolean' && { key: 'pbr', label: t('PBR materials'), value: mesh.pbr ? t('On') : t('Off') },
  typeof mesh.delight === 'boolean' && { key: 'delight', label: t('Remove baked lighting'), value: mesh.delight ? t('On') : t('Off') },
  mesh.geometry && { key: 'geometry', label: t('Geometry'), value: mesh.geometry === 'detailed' ? t('Detailed') : t('Standard') },
  typeof mesh.quad === 'boolean' && { key: 'topology', label: t('Topology'), value: mesh.quad ? t('Quad') : t('Triangle') },
  mesh.faces !== undefined && { key: 'faces', label: t('Target faces'), value: formatCount(mesh.faces) },
  mesh.views !== undefined && { key: 'views', label: t('Views'), value: formatCount(mesh.views) },
  mesh.resolution !== undefined && { key: 'resolution', label: t('Resolution'), value: String(mesh.resolution) },
  mesh.tier && { key: 'tier', label: t('Quality'), value: t(tierNames[mesh.tier] || mesh.tier) },
  mesh.pose && { key: 'pose', label: t('Pose'), value: mesh.pose === 't-pose' ? t('T-pose') : t('A-pose') },
  mesh.detail && { key: 'detail', label: t('Detail'), value: mesh.detail === 'standard' ? t('Standard') : `Ultra ${mesh.detail.toUpperCase()}` },
  typeof mesh.optimize === 'boolean' && { key: 'optimize', label: t('Optimize'), value: mesh.optimize ? t('On') : t('Off') },
  mesh.textureResolution && { key: 'textureResolution', label: t('Texture resolution'), value: mesh.textureResolution.toUpperCase() },
  mesh.prompt && { key: 'prompt', label: t('Prompt'), value: mesh.prompt },
  mesh.texturePrompt && { key: 'texturePrompt', label: t('Texture prompt'), value: mesh.texturePrompt },
  mesh.seed !== undefined && { key: 'seed', label: t('Seed'), value: String(mesh.seed) },
].filter(Boolean);

const topologyNames = { triangle: 'Triangle', quad: 'Quad', ngon: 'N-gons' };
const presetNames = { ultra: 'Ultra detail', high: 'High detail', medium: 'Medium detail', low: 'Low detail' };
const retopoRows = settings => [
  settings.version && { key: 'version', label: t('Tripo version'), value: settings.version },
  settings.topology && { key: 'topology', label: t('Topology'), value: t(topologyNames[settings.topology]) },
  settings.faces !== undefined && { key: 'faces', label: t('Target faces'), value: formatCount(settings.faces) },
  typeof settings.uv === 'boolean' && { key: 'uv', label: t('Unwrap UVs'), value: settings.uv ? t('On') : t('Off') },
  typeof settings.bake === 'boolean' && { key: 'bake', label: t('Keep textures'), value: settings.bake ? t('On') : t('Off') },
  settings.resolution && { key: 'resolution', label: t('Resolution'), value: settings.resolution === 'High' ? t('High detail') : t('Basic detail') },
  settings.preset && { key: 'preset', label: t('Detail'), value: t(presetNames[settings.preset] || settings.preset) },
].filter(Boolean);

const toolNames = { edit: 'Edit', retexture: 'Retexture', rig: 'Rig', animate: 'Animate', uv: 'UV Unwrap', split: 'Auto Split', repair: 'Repair for printing', analyze: 'Check printability', relief: 'Relief' };
const printerNames = { fdm: 'FDM', sla: 'SLA', full_color: 'Full color' };
const textureModels = { 'meshy-7': 'Meshy 7', 'meshy-6-lite': 'Meshy 6 Lite', 'meshy-n1': 'Meshy N1' };
const uvNames = { auto: 'Auto', preserve: 'Keep', regenerate: 'New' };
const toolRows = tool => [
  { key: 'operation', label: t('Operation'), value: t(toolNames[tool.op] || tool.op) },
  tool.prompt && { key: 'prompt', label: t('Prompt'), value: tool.prompt },
  tool.textureModel && { key: 'textureModel', label: t('Texture model'), value: textureModels[tool.textureModel] || tool.textureModel },
  tool.textureResolution && { key: 'textureResolution', label: t('Texture resolution'), value: tool.textureResolution.toUpperCase() },
  typeof tool.pbr === 'boolean' && { key: 'pbr', label: t('PBR materials'), value: tool.pbr ? t('On') : t('Off') },
  tool.uv && { key: 'uv', label: t('UVs'), value: t(uvNames[tool.uv]) },
  tool.body && { key: 'body', label: t('Body'), value: tool.body === 'quadruped' ? t('Quadruped') : t('Biped') },
  tool.skeleton && { key: 'skeleton', label: t('Skeleton'), value: tool.skeleton },
  tool.height !== undefined && { key: 'height', label: t('Height, m'), value: String(tool.height) },
  typeof tool.fingers === 'boolean' && { key: 'fingers', label: t('Fingers'), value: tool.fingers ? t('On') : t('Off') },
  tool.actions && { key: 'actions', label: t('Moves'), value: formatCount(tool.actions.length) },
  tool.duration !== undefined && { key: 'duration', label: t('Seconds'), value: String(tool.duration) },
  tool.fps !== undefined && { key: 'fps', label: t('Frame rate'), value: String(tool.fps) },
  tool.part !== undefined && { key: 'part', label: t('Part'), value: String(tool.part) },
  tool.printer && { key: 'printer', label: t('Printer'), value: t(printerNames[tool.printer]) },
  tool.printHeight !== undefined && { key: 'printHeight', label: t('Print height, mm'), value: String(tool.printHeight) },
  tool.report && { key: 'report', label: t('Thin walls'), value: tool.report },
  tool.relief && { key: 'relief', label: t('Carving'), value: tool.relief === 'high' ? t('Deep') : t('Shallow') },
  tool.reliefSize !== undefined && { key: 'reliefSize', label: t('Size, mm'), value: String(tool.reliefSize) },
].filter(Boolean);

export function modelInfo(node, run, { stats, formatDate = value => new Date(value).toLocaleString(language()) } = {}) {
  const data = node.data, mesh = data.meshSettings || {}, retopo = data.retopoSettings, modelId = value => Object.hasOwn(model3dModels, value) ? model3dModels[value] : undefined;
  const version = Object.hasOwn(model3dVersionSpecs, mesh.version) ? model3dVersionSpecs[mesh.version] : undefined;
  // A model from Meshy's own API keeps its task (cloud/meshy.mjs); the same Meshy model on fal has none.
  const model = data.meshyTask && version?.meshyModel ? meshyApiEndpoint(mesh.version, !!mesh.views, !!mesh.prompt) : version?.endpoint ? (mesh.views && version.viewsEndpoint) || version.endpoint : version ? mesh.views && version.tripoModel ? `tripo/${version.tripoModel}/multiview-to-model` : `${version.path}/${mesh.views ? 'multiview' : 'image'}-to-3d`
    : (retopo && retopoEndpoints[retopo.retopo]) || (data.toolSettings && meshyToolEndpoints[data.toolSettings.op]) || modelId(data.modeler) || run?.model || modelId(run?.modeler);
  const created = data.createdAt || run?.finishedAt || run?.startedAt, author = boardAuthor(data.author) || boardAuthor(run?.by);
  const duration = run?.startedAt && run?.finishedAt ? formatDuration(Date.parse(run.finishedAt) - Date.parse(run.startedAt)) : undefined;
  const oldSource = run?.snapshot?.filter(item => item.type === 'image')[run?.outputIds?.indexOf(node.id)];
  const source = data.source || (oldSource ? { nodeId: oldSource.id, name: imageName(oldSource) } : undefined);
  const usd = data.usd ?? (run?.outputIds?.length === 1 ? run?.usd : undefined);
  const textures = stats ? plural(stats.textures, '{count} texture', '{count} textures') + (stats.textureSize ? t(', up to {size} px', { size: formatCount(stats.textureSize) }) : '') : '—';
  const extension = /\.([^.]+)$/.exec(data.fileName || '')?.[1].toUpperCase();
  const common = [{ key: 'created', label: t('Created'), value: created && Number.isFinite(Date.parse(created)) ? formatDate(created) : '—' }, { key: 'author', label: t('By'), value: author?.name || '—' },
    { key: 'duration', label: t('Generation time'), value: duration || '—' }, { key: 'cost', label: t('Cost'), value: Number.isFinite(usd) && usd >= 0 ? `$${usd.toFixed(3).replace(/(\.\d\d)0$/, '$1')}` : '—' }];
  // A mocap result is an animation, not a mesh to measure: what made it, from which clip, and the take it holds.
  const mocap = data.mocapSettings;
  if (mocap) return [
    { key: 'model', label: t('Generator'), value: modelNames[mocapModel] }, ...common,
    { key: 'source', label: t('Source video'), value: source?.name || '—', nodeId: source?.nodeId },
    { key: 'body', label: t('Body'), value: mocap.mocapType === 'upper_body' ? t('Upper body') : t('Full body') },
    { key: 'fps', label: t('Frame rate'), value: t('{fps} fps', { fps: mocap.fps }) },
    { key: 'length', label: t('Clip length'), value: mocap.durationSec ? t('{seconds} s', { seconds: mocap.durationSec.toLocaleString(language(), { maximumFractionDigits: 1 }) }) : '—' },
    { key: 'file', label: t('File'), value: `FBX · ${formatBytes(data.bytes)}` },
    ...(data.preview ? [{ key: 'preview', label: t('Preview video'), value: `MP4 · ${formatBytes(data.previewBytes)}` }] : []),
    ...(Number.isSafeInteger(stats?.bones) ? [{ key: 'bones', label: t('Bones'), value: formatCount(stats.bones) }] : []),
  ];
  return [
    ...(data.uploaded ? [{ key: 'model', label: t('Source'), value: extension && extension !== 'GLB' ? t('Uploaded · converted from {format}', { format: extension }) : t('Uploaded') }, { key: 'fileName', label: t('Original file name'), value: data.fileName || `${data.name}.glb` }]
      : [{ key: 'model', label: t('Generator'), value: Object.hasOwn(modelNames, model) ? modelNames[model] : model || '—' }]),
    { key: 'created', label: t('Created'), value: created && Number.isFinite(Date.parse(created)) ? formatDate(created) : '—' },
    { key: 'author', label: t('By'), value: author?.name || '—' },
    ...(!data.uploaded ? [{ key: 'duration', label: t('Generation time'), value: duration || '—', note: duration && run?.outputIds?.length > 1 ? t('Whole run') : undefined },
    { key: 'cost', label: t('Cost'), value: Number.isFinite(usd) && usd >= 0 ? `$${usd.toFixed(3).replace(/(\.\d\d)0$/, '$1')}` : '—' },
    { key: 'source', label: retopo || data.toolSettings ? t('Source') : t('Source image'), value: source?.name || '—', nodeId: source?.nodeId }, ...(retopo ? retopoRows(retopo) : data.toolSettings ? toolRows(data.toolSettings) : meshRows(mesh))] : []),
    { key: 'file', label: t('File'), value: `${data.asset?.endsWith('.fbx') ? 'FBX' : 'GLB'} · ${formatBytes(data.bytes)}${data.fbx ? ` + FBX` : ''}${data.animated ? ` · ${t('Animated')}` : ''}` },
    { key: 'triangles', label: t('Triangles'), value: formatCount(stats?.triangles) },
    { key: 'vertices', label: t('Vertices'), value: formatCount(stats?.vertices) },
    { key: 'meshes', label: t('Meshes'), value: formatCount(stats?.meshes) },
    { key: 'materials', label: t('Materials'), value: formatCount(stats?.materials) },
    { key: 'textures', label: t('Textures'), value: textures },
    { key: 'bounds', label: t('Size (model units)'), value: stats?.dimensions?.map(side => side.toLocaleString(language(), { maximumFractionDigits: 3 })).join(' × ') || '—' },
  ];
}

// Private API pinned to @google/model-viewer 4.4.0; hide mesh controls if a future viewer changes it.
// https://github.com/google/model-viewer/blob/v4.4.0/packages/model-viewer/src/model-viewer-base.ts (read 2026-11-14).
export function modelScene(element) {
  const symbol = element && Object.getOwnPropertySymbols(element).find(key => key.description === 'scene'), scene = symbol && element[symbol];
  return typeof scene?.model?.traverse === 'function' && typeof scene.queueRender === 'function' ? scene : null;
}

export function meshStats(scene, dimensions) {
  let meshes = 0, triangles = 0, vertices = 0, textureSize = 0;
  const materials = new Set(), textures = new Set();
  scene.model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const copies = mesh.isInstancedMesh ? mesh.count : 1, geometry = mesh.geometry;
    meshes++; vertices += (geometry?.attributes?.position?.count || 0) * copies;
    triangles += Math.floor((geometry?.index?.count ?? geometry?.attributes?.position?.count ?? 0) / 3) * copies;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!material || materials.has(material)) continue;
      materials.add(material);
      for (const texture of Object.values(material)) if (texture?.isTexture && !textures.has(texture)) {
        textures.add(texture);
        const image = texture.source?.data || texture.image;
        for (const part of Array.isArray(image) ? image : [image]) textureSize = Math.max(textureSize, part?.width || 0, part?.height || 0);
      }
    }
  });
  return { meshes, triangles, vertices, materials: materials.size, textures: textures.size, textureSize,
    ...(dimensions && ['x', 'y', 'z'].every(key => Number.isFinite(dimensions[key])) ? { dimensions: [dimensions.x, dimensions.y, dimensions.z] } : {}) };
}

// Wireframe over the solid model, as Tripo and Meshy show it: each mesh gets its edges as a line child, and its material is
// pushed back a little (polygon offset) so the lines sit on the faces instead of flickering into them. Only polygon offset
// is changed on the model's own materials, and it is put back; lines and their material are ours and disposed.
// https://threejs.org/docs/#api/en/geometries/WireframeGeometry, https://threejs.org/docs/#api/en/materials/Material.polygonOffset
export function wireframeView(scene, color = '#151821') {
  const lines = [], offsets = new Map(), material = new LineBasicMaterial({ color, transparent: true, opacity: .7 });
  let done = false;
  const restore = () => {
    if (!done) {
      done = true;
      for (const line of lines) { line.removeFromParent(); line.geometry.dispose(); }
      for (const [fill, value] of offsets) Object.assign(fill, value);
      material.dispose();
    }
    scene.queueRender();
  };
  try {
    // Collected first, so the walk never visits the lines it adds.
    const meshes = [];
    scene.model.traverse(mesh => { if (mesh.isMesh && !mesh.isInstancedMesh && mesh.geometry?.attributes?.position) meshes.push(mesh); });
    for (const mesh of meshes) {
      for (const fill of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if (fill && !offsets.has(fill)) {
        offsets.set(fill, { polygonOffset: fill.polygonOffset, polygonOffsetFactor: fill.polygonOffsetFactor, polygonOffsetUnits: fill.polygonOffsetUnits });
        Object.assign(fill, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      }
      const line = new LineSegments(new WireframeGeometry(mesh.geometry), material);
      line.raycast = () => {}; mesh.add(line); lines.push(line);
    }
    scene.queueRender();
  } catch (cause) { restore(); throw cause; }
  return restore;
}
