import { ClampToEdgeWrapping, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { gltfImageBytes, sceneToFbx } from '../src/fbx-export.mjs';
import { validateGlb } from '../src/model-assets.mjs';
import { fbxExportMaxMiB } from './assets.mjs';

const mib = 1024 * 1024;
const tooComplex = () => new Error('This GLB is too complex for the Worker to export as FBX.');
const invalidChunks = () => new Error('Invalid GLB chunks.');

function checkGeometry(json, fileSize) {
  const { accessors = [], bufferViews = [], meshes = [], nodes = [], scenes = [] } = json;
  if (json.buffers?.length > 1 || json.buffers?.some(buffer => buffer.uri !== undefined)) throw new Error('FBX export requires geometry embedded in the GLB.');
  const extensions = new Set([...(json.extensionsUsed || []), ...(json.extensionsRequired || [])]);
  if (extensions.has('KHR_draco_mesh_compression') || meshes.some(mesh => mesh.primitives.some(p => p.extensions?.KHR_draco_mesh_compression))) throw new Error('FBX export cannot decode Draco-compressed GLB geometry.');
  if (['EXT_meshopt_compression', 'KHR_meshopt_compression'].some(key => extensions.has(key) || bufferViews.some(view => view.extensions?.[key]))) throw new Error('FBX export cannot decode meshopt-compressed GLB geometry.');
  if (nodes.some(node => node.extensions?.EXT_mesh_gpu_instancing)) throw new Error('FBX export does not support GPU-instanced GLB geometry.');
  const parents = new Map();
  for (const [parent, node] of nodes.entries()) for (const child of node.children || []) {
    if (!nodes[child] || parents.has(child)) throw new Error('Invalid GLB node hierarchy.');
    parents.set(child, parent);
  }
  // Bound amplification from sparse accessors, overlapping views, strips and repeated mesh instances.
  const usedViews = new Set();
  let expandedAccessors = 0;
  for (const { bufferView, sparse, count, type } of accessors) {
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('Invalid GLB accessor count.');
    if (bufferView !== undefined) usedViews.add(bufferView);
    if (sparse) { usedViews.add(sparse.indices.bufferView); usedViews.add(sparse.values.bufferView); }
    if (sparse || bufferView === undefined) expandedAccessors += count * ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }[type] || 16) * 4;
  }
  let viewCopies = 0;
  for (const index of usedViews) {
    const length = bufferViews[index]?.byteLength;
    if (!Number.isSafeInteger(length) || length < 0) throw invalidChunks();
    viewCopies += length;
  }
  if (expandedAccessors + viewCopies > 16 * mib || nodes.length > 4096 || scenes.length > 64) throw tooComplex();
  let workBytes = 0, primitiveCount = 0;
  for (const [index, node] of nodes.entries()) {
    for (let parent = parents.get(index), depth = 0; parent !== undefined; parent = parents.get(parent)) if (++depth > 64) throw tooComplex();
    for (const { attributes, indices, mode = 4 } of meshes[node.mesh]?.primitives || []) {
      if (++primitiveCount > 4096) throw tooComplex();
      const vertices = accessors[attributes.POSITION]?.count || 0;
      if (!vertices || ![4, 5, 6].includes(mode)) continue;
      const uv = attributes.TEXCOORD_0 !== undefined, color = attributes.COLOR_0 !== undefined;
      const count = indices === undefined ? vertices : accessors[indices].count;
      const corners = mode === 4 ? count : Math.max(0, count - 2) * 3;
      workBytes += vertices * (24 + (uv ? 16 : 0) + (color ? 32 : 0)) + corners * (28 + (uv || color ? 4 : 0) + (mode === 4 ? 0 : 4));
      // The writer holds geometry arrays, compression scratch and assembled output at the same time.
      if (workBytes > 16 * mib || 2 * fileSize + viewCopies + expandedAccessors + 3 * workBytes > 64 * mib) throw tooComplex();
    }
  }
}

export async function workerGlbToFbx(buffer, name) {
  if (buffer.byteLength > fbxExportMaxMiB * mib) throw new Error(`FBX export supports GLBs up to ${fbxExportMaxMiB} MiB.`);
  validateGlb(new Uint8Array(buffer));
  const view = new DataView(buffer), jsonLength = view.getUint32(12, true), jsonEnd = 20 + jsonLength;
  if (jsonLength > mib) throw tooComplex();
  if (view.getUint32(16, true) !== 0x4e4f534a || jsonEnd > buffer.byteLength || jsonLength % 4) throw invalidChunks();
  let bin = new Uint8Array();
  if (jsonEnd < buffer.byteLength) {
    if (jsonEnd + 8 > buffer.byteLength) throw invalidChunks();
    const length = view.getUint32(jsonEnd, true);
    if (jsonEnd + 8 + length > buffer.byteLength || length % 4) throw invalidChunks();
    if (view.getUint32(jsonEnd + 4, true) === 0x004e4942) bin = new Uint8Array(buffer, jsonEnd + 8, length);
  }
  const textures = new Map(), mediaByImage = new Map(), texturesByIndex = new Map();
  const loader = new GLTFLoader().register(parser => {
    const { json } = parser;
    checkGeometry(json, buffer.byteLength);
    const dataLength = json.buffers?.[0]?.byteLength ?? 0;
    if (!Number.isSafeInteger(dataLength) || dataLength < 0 || dataLength > bin.length) throw invalidChunks();
    const bufferView = index => {
      const { buffer, byteOffset = 0, byteLength } = json.bufferViews[index];
      if (buffer !== 0 || !Number.isSafeInteger(byteOffset) || !Number.isSafeInteger(byteLength) ||
          byteOffset < 0 || byteLength < 0 || byteOffset + byteLength > dataLength) throw invalidChunks();
      return bin.subarray(byteOffset, byteOffset + byteLength);
    };
    // Pass JSON separately to avoid GLTFLoader's full BIN copy. Three sees texture metadata only.
    parser.loadBufferView = async index => bufferView(index).slice().buffer;
    const dependency = parser.getDependency.bind(parser);
    parser.getDependency = (type, index) => {
      if (type !== 'texture') return dependency(type, index);
      if (!texturesByIndex.has(index)) texturesByIndex.set(index, (async () => {
        const { source, sampler, extensions } = json.textures[index];
        if (!mediaByImage.has(source)) mediaByImage.set(source, gltfImageBytes(json.images?.[source], bufferView));
        const media = await mediaByImage.get(source);
        if (!media && extensions?.KHR_texture_basisu) throw new Error('FBX export cannot decode KTX2 textures without an embedded PNG or JPEG fallback.');
        if (!media) return null;
        const texture = new Texture();
        const { wrapS, wrapT } = json.samplers?.[sampler] || {};
        if (wrapS === 33071) texture.wrapS = ClampToEdgeWrapping;
        if (wrapT === 33071) texture.wrapT = ClampToEdgeWrapping;
        textures.set(texture.source, media);
        return texture;
      })());
      return texturesByIndex.get(index);
    };
    return { name: 'ConceptGraphWorkerTextures' };
  });
  const { scene } = await loader.parseAsync(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)), '');
  let hasMesh = false;
  scene.traverse(mesh => { if (mesh.isMesh && (mesh.geometry.index?.count ?? mesh.geometry.attributes.position?.count ?? 0) >= 3) hasMesh = true; });
  if (!hasMesh) throw new Error('The GLB has no triangle meshes to export.');
  return sceneToFbx(scene, { name, textures, byteLimit: 24 * mib });
}
