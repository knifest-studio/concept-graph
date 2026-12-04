// Cuts one GLB into one GLB per part, so Meshy's Auto Split (one file holding every part as its own object,
// https://docs.meshy.ai/api/v2/auto-split) lands on the board as a card per part. A part is a root node of the scene (or a
// child of a lone, meshless root, which keeps the root's transform). Each part keeps only the meshes, accessors,
// materials, textures and images it uses, with their bytes copied into a new binary chunk. A file this can't take
// apart safely (skins, sparse accessors, other buffers, fewer than two or more than `max` parts) returns null, and the
// caller keeps it whole. GLB layout: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#binary-gltf-layout.

const textureKeys = /Texture$/;
function parseGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) return null;
  let offset = 12, json, bin;
  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, true), type = view.getUint32(offset + 4, true), chunk = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
    else if (type === 0x004e4942) bin = chunk;
    offset += 8 + length;
  }
  return json ? { json, bin: bin || new Uint8Array() } : null;
}
function writeGlb(json, bin) {
  const encoded = new TextEncoder().encode(JSON.stringify(json)), jsonLength = Math.ceil(encoded.byteLength / 4) * 4, binLength = Math.ceil(bin.byteLength / 4) * 4;
  const bytes = new Uint8Array(12 + 8 + jsonLength + (binLength ? 8 + binLength : 0)), view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, bytes.byteLength, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true); bytes.fill(32, 20, 20 + jsonLength); bytes.set(encoded, 20);
  if (binLength) { view.setUint32(20 + jsonLength, binLength, true); view.setUint32(24 + jsonLength, 0x004e4942, true); bytes.set(bin, 28 + jsonLength); }
  return bytes;
}
// Every `{ index }` a material refers to through a *Texture field, extensions included.
function materialTextures(value, found = new Set()) {
  if (!value || typeof value !== 'object') return found;
  for (const [key, item] of Object.entries(value)) {
    if (textureKeys.test(key) && Number.isInteger(item?.index)) found.add(item.index);
    else if (item && typeof item === 'object') materialTextures(item, found);
  }
  return found;
}
function remapTextures(value, map) {
  if (Array.isArray(value)) return value.map(item => remapTextures(item, map));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, textureKeys.test(key) && Number.isInteger(item?.index) ? { ...item, index: map.get(item.index) } : remapTextures(item, map)]));
}

export function splitGlbParts(bytes, { max = 20 } = {}) {
  const parsed = parseGlb(bytes);
  if (!parsed) return null;
  const { json, bin } = parsed, nodes = json.nodes || [], scene = json.scenes?.[json.scene ?? 0];
  if (!scene?.nodes?.length || (json.buffers || []).length > 1 || nodes.some(node => node.skin !== undefined) || (json.accessors || []).some(accessor => accessor.sparse)) return null;
  let parts = scene.nodes.map(index => ({ index, wrap: null }));
  if (parts.length === 1 && nodes[parts[0].index]?.mesh === undefined && nodes[parts[0].index]?.children?.length >= 2) {
    const root = nodes[parts[0].index];
    parts = root.children.map(index => ({ index, wrap: Object.fromEntries(['matrix', 'translation', 'rotation', 'scale'].filter(key => root[key] !== undefined).map(key => [key, root[key]])) }));
  }
  if (parts.length < 2 || parts.length > max) return null;
  return parts.map(({ index, wrap }, number) => {
    const nodeMap = new Map(), order = [], visit = at => { if (nodeMap.has(at)) return; nodeMap.set(at, order.length); order.push(at); for (const child of nodes[at].children || []) visit(child); };
    visit(index);
    const meshMap = new Map(), accessorMap = new Map(), materialMap = new Map(), textureMap = new Map(), imageMap = new Map(), samplerMap = new Map(), viewMap = new Map();
    const take = (map, at) => { if (!map.has(at)) map.set(at, map.size); return map.get(at); };
    for (const at of order) if (nodes[at].mesh !== undefined) take(meshMap, nodes[at].mesh);
    const meshes = [...meshMap.keys()].map(at => {
      const mesh = json.meshes[at];
      return { ...mesh, primitives: mesh.primitives.map(primitive => ({ ...primitive,
        attributes: Object.fromEntries(Object.entries(primitive.attributes).map(([key, value]) => [key, take(accessorMap, value)])),
        ...(primitive.indices !== undefined ? { indices: take(accessorMap, primitive.indices) } : {}),
        ...(primitive.targets ? { targets: primitive.targets.map(target => Object.fromEntries(Object.entries(target).map(([key, value]) => [key, take(accessorMap, value)]))) } : {}),
        ...(primitive.material !== undefined ? { material: take(materialMap, primitive.material) } : {}) })) };
    });
    for (const at of materialMap.keys()) for (const texture of materialTextures(json.materials[at])) take(textureMap, texture);
    const textures = [...textureMap.keys()].map(at => {
      const texture = { ...json.textures[at] };
      if (texture.source !== undefined) texture.source = take(imageMap, texture.source);
      if (texture.sampler !== undefined) texture.sampler = take(samplerMap, texture.sampler);
      for (const extension of Object.values(texture.extensions || {})) if (Number.isInteger(extension?.source)) extension.source = take(imageMap, extension.source);
      return texture;
    });
    const accessors = [...accessorMap.keys()].map(at => { const accessor = { ...json.accessors[at] }; if (accessor.bufferView !== undefined) accessor.bufferView = take(viewMap, accessor.bufferView); return accessor; });
    const images = [...imageMap.keys()].map(at => { const image = { ...json.images[at] }; if (image.bufferView !== undefined) image.bufferView = take(viewMap, image.bufferView); return image; });
    // The used views' bytes, each on a 4-byte boundary as accessors need.
    let length = 0;
    const placed = [...viewMap.keys()].map(at => { const view = json.bufferViews[at], start = length; length = Math.ceil((start + view.byteLength) / 4) * 4; return { view, start }; });
    const out = new Uint8Array(length);
    const bufferViews = placed.map(({ view, start }) => {
      out.set(bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength), start);
      return { ...view, buffer: 0, byteOffset: start };
    });
    const partNodes = order.map(at => {
      const node = { ...nodes[at] };
      if (node.mesh !== undefined) node.mesh = meshMap.get(node.mesh);
      if (node.children) node.children = node.children.map(child => nodeMap.get(child));
      delete node.camera;
      return node;
    });
    let roots = [0];
    if (wrap && Object.keys(wrap).length) { partNodes.push({ name: partNodes[0].name, ...wrap, children: [0] }); roots = [partNodes.length - 1]; }
    const part = { asset: json.asset || { version: '2.0' }, scene: 0, scenes: [{ nodes: roots }], nodes: partNodes, meshes, accessors, bufferViews,
      ...(length ? { buffers: [{ byteLength: length }] } : {}),
      ...(materialMap.size ? { materials: [...materialMap.keys()].map(at => remapTextures(json.materials[at], textureMap)) } : {}),
      ...(textures.length ? { textures } : {}), ...(images.length ? { images } : {}), ...(samplerMap.size ? { samplers: [...samplerMap.keys()].map(at => json.samplers[at]) } : {}),
      ...(json.extensionsUsed ? { extensionsUsed: json.extensionsUsed } : {}), ...(json.extensionsRequired ? { extensionsRequired: json.extensionsRequired } : {}) };
    return { name: typeof nodes[index].name === 'string' && nodes[index].name.trim() ? nodes[index].name.trim().slice(0, 60) : `Part ${number + 1}`, bytes: writeGlb(part, out) };
  });
}
