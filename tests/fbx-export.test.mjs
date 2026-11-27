import assert from 'node:assert/strict';
import test from 'node:test';
import { Line, LoadingManager, Points, Texture } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { createFbxSample, png } from '../scripts/fbx-sample.mjs';
import { glbToFbx, sceneToFbx } from '../src/fbx-export.mjs';
import { cubeGlb } from './fixtures/cube-glb.mjs';

const decoder = new TextDecoder();
const binary = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const exportSample = () => {
  const { scene, textures } = createFbxSample();
  return sceneToFbx(scene, { name: 'Sample', textures });
};

function childNodes(bytes, start) {
  const view = binary(bytes);
  const nodes = new Map();
  for (let offset = start; view.getUint32(offset, true);) {
    const end = view.getUint32(offset, true);
    const propertyStart = offset + 13 + bytes[offset + 12];
    const name = decoder.decode(bytes.subarray(offset + 13, propertyStart));
    const childrenStart = propertyStart + view.getUint32(offset + 8, true);
    if (!nodes.has(name)) nodes.set(name, { propertyStart, childrenStart, end });
    offset = end;
  }
  return nodes;
}

function readFbx(bytes) {
  const media = [];
  const manager = new LoadingManager();
  manager.addHandler(/\.png$/, {
    setPath() { return this; },
    load(url) {
      assert.match(url, /^blob:/);
      return new Texture();
    },
  });
  const oldWindow = globalThis.window;
  globalThis.window = { URL: { createObjectURL(blob) { media.push(blob); return 'blob:test'; } } };
  try {
    return { scene: new FBXLoader(manager).parse(bytes.buffer, ''), media };
  } finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
}

test('writes FBX 7.4 records, metre/axis settings and Blender footer', () => {
  const bytes = exportSample(), view = binary(bytes);
  assert.equal(decoder.decode(bytes.subarray(0, 23)), 'Kaydara FBX Binary  \0\x1a\0');
  assert.equal(view.getUint32(23, true), 7400);
  const roots = childNodes(bytes, 27);
  const { propertyStart: fileId } = roots.get('FileId');
  assert.equal(Buffer.from(bytes.subarray(fileId, fileId + 21)).toString('hex'), '521000000028b32aebb624ccc2bfc8b02aa92bfcf1');
  const { propertyStart: time, end: timeEnd } = roots.get('CreationTime');
  assert.equal(decoder.decode(bytes.subarray(time + 5, timeEnd)), '1970-01-01 10:00:00:000');
  const geometry = childNodes(bytes, childNodes(bytes, roots.get('Objects').childrenStart).get('Geometry').childrenStart);
  const normals = childNodes(bytes, geometry.get('LayerElementNormal').childrenStart).get('Normals').propertyStart;
  assert.equal(bytes[normals], 'd'.charCodeAt(0));
  assert.equal(view.getUint32(normals + 1, true), 18);
  assert.equal(view.getUint32(normals + 5, true), 1);
  const count = childNodes(bytes, roots.get('Definitions').childrenStart).get('Count');
  assert.equal(view.getInt32(count.propertyStart + 1, true), 10);
  const settings = childNodes(bytes, roots.get('GlobalSettings').childrenStart).get('Properties70');
  const expected = { UpAxis: 1, FrontAxis: 2, CoordAxis: 0, UnitScaleFactor: 100 };
  for (let offset = settings.childrenStart; view.getUint32(offset, true); offset = view.getUint32(offset, true)) {
    const start = offset + 14;
    const name = decoder.decode(bytes.subarray(start + 5, start + 5 + view.getUint32(start + 1, true)));
    if (!(name in expected)) continue;
    const end = view.getUint32(offset, true);
    assert.equal(name === 'UnitScaleFactor' ? view.getFloat64(end - 8, true) : view.getInt32(end - 4, true), expected[name]);
    delete expected[name];
  }
  assert.deepEqual(expected, {});
  const footer = roots.get('Takes').end + 13;
  assert.ok(bytes.subarray(footer - 13, footer).every(value => value === 0));
  assert.equal(Buffer.from(bytes.subarray(footer, footer + 16)).toString('hex'), 'fabcab09d0c8d466b176fb831cf7267e');
  const footerVersion = bytes.length - 140;
  assert.equal(footerVersion, footer + 20 + (16 - (footer + 20) % 16));
  assert.ok(bytes.subarray(footer + 16, footerVersion).every(value => value === 0));
  assert.equal(view.getUint32(footerVersion, true), 7400);
  assert.ok(bytes.subarray(footerVersion + 4, -16).every(value => value === 0));
  assert.equal(Buffer.from(bytes.subarray(-16)).toString('hex'), 'f85a8c6adef5d97eece90ce3758f290b');
});

test('round trips positions, winding, normals, UVs, colors, groups and embedded PNG through FBXLoader', async () => {
  const input = createFbxSample();
  input.scene.add(new Line(), new Points());
  const { scene, media } = readFbx(sceneToFbx(input.scene, { textures: input.textures }));
  const meshes = scene.children.filter(object => object.isMesh);
  assert.equal(meshes.length, 2);
  const [quad, triangle] = meshes;
  assert.equal(quad.name, 'GroupedQuad');
  assert.equal(triangle.name, 'ColoredTriangle');
  assert.deepEqual([...quad.geometry.attributes.position.array], [0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 1]);
  assert.deepEqual([...quad.geometry.attributes.normal.array], Array.from({ length: 18 }, (_, i) => i % 3 === 2 ? 1 : 0));
  assert.deepEqual([...quad.geometry.attributes.uv.array], [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  assert.deepEqual(quad.geometry.groups, [{ start: 0, count: 3, materialIndex: 0 }, { start: 3, count: 3, materialIndex: 1 }]);
  assert.ok(quad.material[0].map?.isTexture);
  assert.equal(quad.material[1].name, 'Orange');
  assert.equal(quad.material[1].opacity, 0.75);
  // FBXLoader interprets diffuse RGB as sRGB. Blender uses the stored linear RGB directly.
  assert.deepEqual(quad.material[1].color.toArray(), input.scene.children[0].children[0].material[1].color.clone().convertSRGBToLinear().toArray());
  assert.deepEqual([...triangle.geometry.attributes.position.array], [2, 0, 1, 2, 0, 2, 1, 0, 1]);
  assert.deepEqual([...triangle.geometry.attributes.normal.array], [0, -1, 0, 0, -1, 0, 0, -1, 0]);
  const vertexColors = triangle.geometry.attributes.color.array;
  [1, 0, 0, 0, 0, 1, 0, 0.25, 0].forEach((value, index) => assert.ok(Math.abs(vertexColors[index] - value) < 1e-5));
  assert.equal(media.length, 1);
  assert.equal(media[0].type, 'image/png');
  assert.deepEqual(Buffer.from(await media[0].arrayBuffer()), png);
});

function makeGlb(edit) {
  const cube = cubeGlb(), view = binary(cube);
  const jsonSize = view.getUint32(12, true);
  const document = JSON.parse(decoder.decode(cube.subarray(20, 20 + jsonSize)));
  const geometry = cube.subarray(28 + jsonSize);
  const extra = edit(document, geometry);
  const body = Buffer.concat([geometry, extra, Buffer.alloc((4 - extra.length % 4) % 4)]);
  document.buffers[0].byteLength = body.length;
  const json = JSON.stringify(document);
  const jsonBuffer = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const output = Buffer.alloc(28 + jsonBuffer.length + body.length);
  output.set(cube.subarray(0, 12));
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(jsonBuffer.length, 12);
  output.write('JSON', 16);
  output.set(jsonBuffer, 20);
  output.writeUInt32LE(body.length, 20 + jsonBuffer.length);
  output.write('BIN\0', 24 + jsonBuffer.length);
  output.set(body, 28 + jsonBuffer.length);
  return output;
}

function texturedGlb(bytes = png, mimeType = 'image/png', extension) {
  return makeGlb((document, geometry) => {
    document.bufferViews.push({ buffer: 0, byteOffset: geometry.length, byteLength: bytes.length });
    document.images = [{ bufferView: 2, mimeType }];
    document.textures = [{ source: 0 }];
    Object.assign(document.materials[0], { normalTexture: { index: 0 }, emissiveTexture: { index: 0 } });
    document.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
    if (extension) {
      document.extensionsUsed = document.extensionsRequired = [extension];
      document.textures[0] = { extensions: { [extension]: { source: 0 } } };
    }
    return bytes;
  });
}

async function withImageLoader(t, callback) {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Expected embedded images to load without fetch'); });
  const img = new EventTarget();
  img.width = img.height = 2;
  Object.defineProperty(img, 'src', { set() { queueMicrotask(() => img.dispatchEvent(new Event('load'))); } });
  globalThis.document = { createElementNS: () => img };
  globalThis.self = globalThis;
  try {
    await callback(img);
  } finally {
    delete globalThis.document;
    delete globalThis.self;
  }
}

test('GLTFLoader converts a sliced GLB, preserves bufferView PNG and connects all three map types', async t => {
  await withImageLoader(t, async () => {
    const payload = texturedGlb();
    const padded = Buffer.concat([Buffer.from([9, 8]), payload, Buffer.from([7])]);
    const bytes = await glbToFbx(padded.subarray(2, -1), { name: 'GLB' });
    const { scene, media } = readFbx(bytes);
    const mesh = scene.children.find(object => object.isMesh);
    assert.equal(mesh.geometry.attributes.position.count, 36);
    for (const key of ['map', 'normalMap', 'emissiveMap']) assert.ok(mesh.material[key]?.isTexture);
    assert.equal(media.length, 1);
    assert.deepEqual(Buffer.from(await media[0].arrayBuffer()), png);
  });
});

test('routes a WebP image through the browser PNG encoder once even when maps share it', async t => {
  const webp = Buffer.from('UklGRiwAAABXRUJQVlA4TB8AAAAvAUAAAB8gEEjaH3qN+RcQFPk/2vwHXyTgBwgR/Q8BAA==', 'base64');
  await withImageLoader(t, async img => {
    const drawImage = t.mock.fn();
    globalThis.OffscreenCanvas = class {
      getContext() { return { drawImage }; }
      async convertToBlob({ type }) { return new Blob([png], { type }); }
    };
    try {
      const { media } = readFbx(await glbToFbx(texturedGlb(webp, 'image/webp', 'EXT_texture_webp')));
      assert.equal(drawImage.mock.callCount(), 1);
      assert.deepEqual(drawImage.mock.calls[0].arguments, [img, 0, 0]);
      assert.equal(media.length, 1);
      assert.equal(media[0].type, 'image/png');
      assert.deepEqual(Buffer.from(await media[0].arrayBuffer()), png);
    } finally {
      delete globalThis.OffscreenCanvas;
    }
  });
});

test('GLTFLoader preserves geometry when required KTX2 textures have no fallback', async () => {
  const glb = texturedGlb(new Uint8Array(), 'image/ktx2', 'KHR_texture_basisu');
  const { scene, media } = readFbx(await glbToFbx(Uint8Array.from(glb).buffer));
  assert.equal(scene.children.find(object => object.isMesh).geometry.attributes.position.count, 36);
  assert.deepEqual(media, []);
});

test('decodes a meshopt-compressed position attribute', async () => {
  // MeshoptEncoder.encodeGltfBuffer on cubeGlb's eight VEC3 positions, stride 12.
  const compressed = Buffer.from('oAAAAAEzMwAA/////wAAAAEMzAAA////AAAAAQDAAAD/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAIC/AACAvwAAgL8=', 'base64');
  const glb = makeGlb((document, geometry) => {
    const extension = 'EXT_meshopt_compression';
    document.extensionsUsed = document.extensionsRequired = [extension];
    document.bufferViews[0].extensions = { [extension]: { buffer: 0, byteOffset: geometry.length,
      byteLength: compressed.length, byteStride: 12, count: 8, mode: 'ATTRIBUTES' } };
    geometry.fill(0, 0, 96);
    return compressed;
  });
  const { scene } = readFbx(await glbToFbx(glb));
  const mesh = scene.children.find(object => object.isMesh);
  assert.equal(mesh.geometry.attributes.position.count, 36);
  assert.deepEqual([...mesh.geometry.attributes.position.array.subarray(0, 9)], [-1, -1, -1, 1, 1, -1, 1, -1, -1]);
});

test('rejects FBX exceeding the size cap before allocating the output', () => {
  const { scene, textures } = createFbxSample();
  for (const media of textures.values()) media.bytes = new Uint8Array(200 * 1024 * 1024);
  assert.throws(() => sceneToFbx(scene, { textures }), { message: 'The FBX would exceed 200 MB.' });
});
