import { ClampToEdgeWrapping, Color, Matrix3, SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { zlibSync } from 'three/examples/jsm/libs/fflate.module.js';
import { dracoDecoderPath } from './model-assets.mjs';

// Record layout: https://code.blender.org/2013/08/fbx-binary-file-format-specification/
// Footer: https://projects.blender.org/blender/blender/raw/branch/main/scripts/addons_core/io_scene_fbx/encode_bin.py
// Scene layout: https://projects.blender.org/blender/blender/raw/branch/main/scripts/addons_core/io_scene_fbx/export_fbx_bin.py
const version = 7400;
const maxBytes = 200 * 1024 * 1024;
const utf8 = new TextEncoder();
const header = utf8.encode('Kaydara FBX Binary  \0\x1a\0');
const fileId = Uint8Array.of(0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1);
const footerId = Uint8Array.of(0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e);
const footerMagic = Uint8Array.of(0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b);
const nullRecord = 13;
const scalar = {
  Y: [2, 'setInt16'], C: [1, 'setUint8'], I: [4, 'setInt32'],
  F: [4, 'setFloat32'], D: [8, 'setFloat64'], L: [8, 'setBigInt64'],
};
const arrays = { b: Uint8Array, i: Int32Array, l: BigInt64Array, f: Float32Array, d: Float64Array };
const littleEndian = new Uint8Array(Uint16Array.of(1).buffer)[0] === 1;
const typed = (type, value) => ({ type, value });
const id = value => typed('L', BigInt(value));
const double = value => typed('D', value);
const raw = value => typed('R', value);

function encodeProperty(property) {
  const { type, value } = typeof property === 'object' ? property :
    typed(typeof property === 'string' ? 'S' : typeof property === 'boolean' ? 'C' : 'I', property);
  const code = type.charCodeAt(0);
  if (scalar[type]) {
    const [size, setter] = scalar[type];
    const bytes = new Uint8Array(size + 1);
    bytes[0] = code;
    new DataView(bytes.buffer)[setter](1, value, true);
    return [bytes];
  }
  if (type === 'R' || type === 'S') {
    const data = type === 'R' ? value : utf8.encode(value);
    const prefix = new Uint8Array(5);
    prefix[0] = code;
    new DataView(prefix.buffer).setUint32(1, data.byteLength, true);
    return [prefix, data];
  }

  const ArrayType = arrays[type];
  const values = value instanceof ArrayType ? value : ArrayType.from(value);
  let data = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  if (!littleEndian && values.BYTES_PER_ELEMENT > 1) {
    data = new Uint8Array(values.byteLength);
    const view = new DataView(data.buffer);
    const [size, setter] = scalar[type.toUpperCase()];
    for (let i = 0; i < values.length; i++) view[setter](i * size, values[i], true);
  }
  const encoding = data.byteLength > 128 ? 1 : 0;
  if (encoding) data = zlibSync(data, { level: 1 });
  const prefix = new Uint8Array(13);
  const view = new DataView(prefix.buffer);
  prefix[0] = code;
  view.setUint32(1, values.length, true);
  view.setUint32(5, encoding, true);
  view.setUint32(9, data.byteLength, true);
  return [prefix, data];
}

function binaryWriter(limit) {
  let size = header.length + 4;
  const checkSize = length => {
    if (length > limit) throw new Error(`The FBX would exceed ${limit / 1048576} MB.`);
  };
  function node(name, values = [], children = []) {
    const label = utf8.encode(name);
    const parts = values.flatMap(encodeProperty);
    const propertySize = parts.reduce((sum, bytes) => sum + bytes.byteLength, 0);
    size += nullRecord + label.length + propertySize;
    checkSize(size);
    return { name, label, count: values.length, propertySize, parts, children };
  }

  function finish(roots) {
    let end = size + nullRecord;
    function countSentinels(nodes) {
      nodes.forEach(({ count, children }, i) => {
        if (children.length || (!count && i < nodes.length - 1)) end += nullRecord;
        countSentinels(children);
      });
    }
    countSentinels(roots);
    const footerVersion = end + 20 + (16 - (end + 20) % 16);
    const length = footerVersion + 4 + 120 + footerMagic.length;
    checkSize(length);
    const bytes = new Uint8Array(length);
    const view = new DataView(bytes.buffer);
    bytes.set(header);
    view.setUint32(header.length, version, true);
    let offset = header.length + 4;
    function writeNodes(nodes) {
      nodes.forEach(({ label, count, propertySize, parts, children }, i) => {
        const start = offset;
        view.setUint32(start + 4, count, true);
        view.setUint32(start + 8, propertySize, true);
        bytes[start + 12] = label.length;
        bytes.set(label, start + nullRecord);
        offset += nullRecord + label.length;
        for (const part of parts) {
          bytes.set(part, offset);
          offset += part.byteLength;
        }
        writeNodes(children);
        if (children.length || (!count && i < nodes.length - 1)) offset += nullRecord;
        view.setUint32(start, offset, true);
      });
    }
    writeNodes(roots);
    bytes.set(footerId, offset + nullRecord);
    view.setUint32(footerVersion, version, true);
    bytes.set(footerMagic, length - footerMagic.length);
    return bytes;
  }
  return { node, finish };
}

const textureSlots = [
  ['map', 'DiffuseColor', 'basecolor'],
  ['normalMap', 'NormalMap', 'normal'],
  ['emissiveMap', 'EmissiveColor', 'emissive'],
];
const objectName = (name, kind) => `${name.replace(/[\0\x01]/g, '')}\0\x01${kind}`;
const uvName = 'UVChannel_1';

function geometryNodes(node, mesh, materialIndices, slotCount) {
  const { geometry, matrixWorld } = mesh;
  const { position, normal, uv, color } = geometry.attributes;
  const index = geometry.index;
  const cornerCount = Math.floor((index?.count ?? position.count) / 3) * 3;
  const vertices = new Float64Array(position.count * 3);
  const indices = new Int32Array(cornerCount);
  const normals = new Float64Array(cornerCount * 3);
  const corners = uv || color ? new Int32Array(cornerCount) : null;
  const normalMatrix = new Matrix3().getNormalMatrix(matrixWorld);
  const mirrored = matrixWorld.determinant() < 0;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i < position.count; i++) {
    a.fromBufferAttribute(position, i).applyMatrix4(matrixWorld).toArray(vertices, i * 3);
  }
  for (let i = 0; i < cornerCount; i += 3) {
    const first = index ? index.getX(i) : i;
    const second = index ? index.getX(i + (mirrored ? 2 : 1)) : i + (mirrored ? 2 : 1);
    const third = index ? index.getX(i + (mirrored ? 1 : 2)) : i + (mirrored ? 1 : 2);
    indices[i] = first;
    indices[i + 1] = second;
    indices[i + 2] = ~third;
    if (corners) {
      corners[i] = first;
      corners[i + 1] = second;
      corners[i + 2] = third;
    }
    if (normal) {
      a.fromBufferAttribute(normal, first).applyNormalMatrix(normalMatrix).toArray(normals, i * 3);
      a.fromBufferAttribute(normal, second).applyNormalMatrix(normalMatrix).toArray(normals, i * 3 + 3);
      a.fromBufferAttribute(normal, third).applyNormalMatrix(normalMatrix).toArray(normals, i * 3 + 6);
    } else {
      a.fromArray(vertices, first * 3);
      b.fromArray(vertices, second * 3).sub(a);
      c.fromArray(vertices, third * 3).sub(a);
      b.cross(c).normalize();
      for (let j = 0; j < 3; j++) b.toArray(normals, (i + j) * 3);
    }
  }
  const layerElements = [];
  const children = [node('GeometryVersion', [124]), node('Vertices', [typed('d', vertices)]),
    node('PolygonVertexIndex', [typed('i', indices)])];
  function layer(type, name, mapping, reference, data) {
    const element = `LayerElement${type}`;
    children.push(node(element, [0], [
      node('Version', [101]), node('Name', [name]),
      node('MappingInformationType', [mapping]), node('ReferenceInformationType', [reference]), ...data,
    ]));
    layerElements.push(node('LayerElement', [], [node('Type', [element]), node('TypedIndex', [0])]));
  }
  layer('Normal', '', 'ByPolygonVertex', 'Direct', [node('Normals', [typed('d', normals)])]);
  if (uv) {
    const uvs = new Float64Array(uv.count * 2);
    for (let i = 0; i < uv.count; i++) {
      uvs[i * 2] = uv.getX(i);
      // glTF puts (0,0) at the top left. Keep the original image bytes upright.
      uvs[i * 2 + 1] = 1 - uv.getY(i);
    }
    layer('UV', uvName, 'ByPolygonVertex', 'IndexToDirect', [
      node('UV', [typed('d', uvs)]), node('UVIndex', [typed('i', corners)]),
    ]);
  }
  if (color) {
    const rgba = new Float64Array(color.count * 4);
    const rgb = new Color(), srgb = new Color();
    for (let i = 0; i < color.count; i++) {
      rgb.setRGB(color.getX(i), color.getY(i), color.getZ(i)).getRGB(srgb, SRGBColorSpace);
      srgb.toArray(rgba, i * 4);
      rgba[i * 4 + 3] = color.itemSize > 3 ? color.getW(i) : 1;
    }
    layer('Color', 'Color', 'ByPolygonVertex', 'IndexToDirect', [
      node('Colors', [typed('d', rgba)]), node('ColorIndex', [typed('i', corners)]),
    ]);
  }
  const byPolygon = slotCount > 1 && geometry.groups.length > 0;
  const materials = new Int32Array(byPolygon ? cornerCount / 3 : 1);
  if (byPolygon) {
    for (const { start, count, materialIndex } of geometry.groups) {
      materials.fill(materialIndices[materialIndex] ?? 0, Math.ceil(start / 3), Math.floor((start + count) / 3));
    }
  }
  layer('Material', '', byPolygon ? 'ByPolygon' : 'AllSame', 'IndexToDirect',
    [node('Materials', [typed('i', materials)])]);
  children.push(node('Layer', [0], [node('Version', [100]), ...layerElements]));
  return children;
}

/** Serialize static meshes with glTF UVs. Pass a Map from Texture to { bytes: Uint8Array, mimeType }. */
export function sceneToFbx(scene, { name = 'Model', textures = new Map(), byteLimit = maxBytes } = {}) {
  const { node, finish } = binaryWriter(byteLimit);
  const props = (...entries) => node('Properties70', [], entries.map(entry => node('P', entry)));
  const integer = (key, value) => [key, 'int', 'Integer', '', value];
  const number = (key, value) => [key, 'double', 'Number', '', double(value)];
  const color = (key, rgb) => [key, 'Color', '', 'A', ...rgb.map(double)];
  const objects = [], connections = [];
  const materials = new Map(), videos = new Map();
  const counts = new Map([['GlobalSettings', 1]]);
  const stem = name.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'model';
  const fileNames = new Set();
  const fallbackMaterial = {};
  const creator = 'Concept Graph';
  function object(kind, label, type, children) {
    const uid = id(objects.length + 2);
    objects.push(node(kind, [uid, objectName(label, kind), type], children));
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    return uid;
  }
  function connect(source, target, property) {
    connections.push(node('C', property ? ['OP', source, target, property] : ['OO', source, target]));
  }
  function embed(texture, media, slot) {
    let video = videos.get(media.bytes);
    if (!video) {
      const ext = media.mimeType === 'image/jpeg' ? 'jpg' : 'png';
      const prefix = `${stem}_${slot}`;
      let file = `${prefix}.${ext}`;
      for (let i = 2; fileNames.has(file); i++) file = `${prefix}_${i}.${ext}`;
      fileNames.add(file);
      const uid = object('Video', file, 'Clip', [
        node('Type', ['Clip']), node('UseMipMap', [0]), node('Filename', [file]),
        node('RelativeFilename', [file]), node('Content', [raw(media.bytes)]),
      ]);
      video = { uid, file };
      videos.set(media.bytes, video);
    }
    const { file } = video;
    const uid = object('Texture', file, '', [
      node('Type', ['TextureVideoClip']), node('Version', [202]),
      node('TextureName', [objectName(file, 'Texture')]), node('Media', [objectName(file, 'Video')]),
      node('FileName', [file]), node('RelativeFilename', [file]),
      props(['UVSet', 'KString', '', '', uvName], ['UseMaterial', 'bool', '', '', 1],
        ['WrapModeU', 'enum', '', '', texture.wrapS === ClampToEdgeWrapping ? 1 : 0],
        ['WrapModeV', 'enum', '', '', texture.wrapT === ClampToEdgeWrapping ? 1 : 0]),
    ]);
    connect(video.uid, uid);
    return uid;
  }
  function materialId(material) {
    if (materials.has(material)) return materials.get(material);
    const opacity = material.opacity ?? 1;
    const uid = object('Material', material.name || 'Material', '', [
      node('Version', [102]), node('ShadingModel', ['Phong']), node('MultiLayer', [0]),
      // Blender reads the Phong material colors as linear values.
      props(color('DiffuseColor', material.color?.toArray() ?? [1, 1, 1]), number('DiffuseFactor', 1),
        color('EmissiveColor', material.emissive?.toArray() ?? [0, 0, 0]),
        number('EmissiveFactor', material.emissiveIntensity ?? 1),
        number('Opacity', opacity), number('TransparencyFactor', 1 - opacity),
        color('TransparentColor', [1 - opacity, 1 - opacity, 1 - opacity]),
        ['NormalMap', 'Vector3D', 'Vector', '', double(0), double(0), double(0)],
        number('BumpFactor', material.normalScale?.x ?? 1)),
    ]);
    materials.set(material, uid);
    for (const [key, property, slot] of textureSlots) {
      const texture = material[key];
      const media = textures.get(texture) ?? textures.get(texture?.source);
      if (media?.bytes.byteLength) connect(embed(texture, media, slot), uid, property);
    }
    return uid;
  }
  scene.updateWorldMatrix(true, true);
  let meshCount = 0;
  scene.traverse(mesh => {
    if (!mesh.isMesh || !mesh.geometry.attributes.position ||
        (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) < 3) return;
    const label = mesh.name || `${name}_${++meshCount}`;
    const source = [].concat(mesh.material).map(material => material ?? fallbackMaterial);
    const slots = source.length ? [...new Set(source)] : [fallbackMaterial];
    const model = object('Model', label, 'Mesh', [
      node('Version', [232]), node('Shading', [true]), node('Culling', ['CullingOff']),
    ]);
    const geometry = object('Geometry', label, 'Mesh',
      geometryNodes(node, mesh, source.map(material => slots.indexOf(material)), slots.length));
    connect(model, id(0));
    connect(geometry, model);
    for (const material of slots) connect(materialId(material), model);
  });

  const stamp = { Version: 1000, Year: 1970, Month: 1, Day: 1, Hour: 10, Minute: 0, Second: 0, Millisecond: 0 };
  return finish([
    node('FBXHeaderExtension', [], [
      node('FBXHeaderVersion', [1003]), node('FBXVersion', [version]), node('EncryptionType', [0]),
      node('CreationTimeStamp', [], Object.entries(stamp).map(([key, value]) => node(key, [value]))),
      node('Creator', [creator]),
      node('SceneInfo', [objectName('GlobalInfo', 'SceneInfo'), 'UserData'], [
        node('Type', ['UserData']), node('Version', [100]),
        node('MetaData', [], [node('Version', [100]), node('Title', [name])]), props(),
      ]),
    ]),
    node('FileId', [raw(fileId)]), node('CreationTime', ['1970-01-01 10:00:00:000']), node('Creator', [creator]),
    node('GlobalSettings', [], [node('Version', [1000]), props(
      integer('UpAxis', 1), integer('UpAxisSign', 1), integer('FrontAxis', 2), integer('FrontAxisSign', 1),
      integer('CoordAxis', 0), integer('CoordAxisSign', 1), integer('OriginalUpAxis', -1), integer('OriginalUpAxisSign', 1),
      number('UnitScaleFactor', 100), number('OriginalUnitScaleFactor', 100),
    )]),
    node('Documents', [], [node('Count', [1]), node('Document', [id(1), name, 'Scene'], [
      props(['SourceObject', 'object', '', ''], ['ActiveAnimStackName', 'KString', '', '', '']), node('RootNode', [id(0)]),
    ])]),
    node('References'),
    node('Definitions', [], [node('Version', [100]), node('Count', [objects.length + 1]),
      ...Array.from(counts, ([kind, count]) => node('ObjectType', [kind], [node('Count', [count])])),
    ]),
    node('Objects', [], objects),
    node('Connections', [], connections),
    node('Takes', [], [node('Current', [''])]),
  ]);
}

export async function gltfImageBytes(image, bufferView) {
  const uri = image?.uri;
  const mimeType = image?.mimeType || /^data:([^;,]+)/i.exec(uri ?? '')?.[1];
  if (mimeType !== 'image/png' && mimeType !== 'image/jpeg') return;
  if (image.bufferView !== undefined) {
    const view = await bufferView(image.bufferView);
    return { bytes: view instanceof Uint8Array ? view : new Uint8Array(view), mimeType };
  }
  const base64 = /^data:[^,]+;base64,(.*)$/is.exec(uri ?? '')?.[1];
  if (base64) return { bytes: Uint8Array.from(atob(base64), char => char.charCodeAt(0)), mimeType };
}

async function encodePng(image) {
  if (!image?.width || !image.height) return;
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(image.width, image.height) :
    document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d').drawImage(image, 0, 0);
  const mimeType = 'image/png';
  const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: mimeType }) :
    await new Promise(resolve => canvas.toBlob(resolve, mimeType));
  if (!blob) throw new Error('Could not encode an FBX texture as PNG.');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType };
}

export async function glbToFbx(glb, { name } = {}) {
  const buffer = glb instanceof Uint8Array
    ? (glb.byteOffset === 0 && glb.byteLength === glb.buffer.byteLength ? glb.buffer :
      glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))
    : glb;
  const draco = new DRACOLoader().setDecoderPath(dracoDecoderPath);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  // DOM image loading uses img-src for GLB blob URLs. KTX2 without a fallback is omitted.
  loader.register(parser => ({
    name: 'KHR_texture_basisu',
    async beforeRoot() {
      if (typeof document !== 'undefined') parser.textureLoader = new TextureLoader(parser.options.manager);
      if (parser.json.extensionsUsed?.some(ext => /^(EXT|KHR)_meshopt_compression$/.test(ext))) {
        const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
        parser.options.meshoptDecoder = MeshoptDecoder;
      }
    },
    loadTexture(index) {
      const { source, extensions } = parser.json.textures[index];
      if (source === undefined && extensions?.KHR_texture_basisu &&
          !extensions.EXT_texture_webp && !extensions.EXT_texture_avif) return Promise.resolve(null);
    },
  }));
  try {
    const { scene, parser } = await loader.parseAsync(buffer, '');
    const textures = new Map(), pending = new Map();
    const images = new Map();
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      for (const material of [].concat(mesh.material)) {
        const materialDef = parser.json.materials?.[parser.associations.get(material)?.materials];
        const materialTextures = {
          map: materialDef?.pbrMetallicRoughness?.baseColorTexture,
          normalMap: materialDef?.normalTexture,
          emissiveMap: materialDef?.emissiveTexture,
        };
        for (const [key] of textureSlots) {
          const texture = material?.[key];
          if (!texture || pending.has(texture)) continue;
          const index = parser.associations.get(texture)?.textures ?? materialTextures[key]?.index;
          const definition = parser.json.textures?.[index];
          const source = definition?.extensions?.EXT_texture_webp?.source ??
            definition?.extensions?.EXT_texture_avif?.source ?? definition?.source;
          const imageKey = source ?? texture.source;
          if (!images.has(imageKey)) {
            images.set(imageKey, gltfImageBytes(parser.json.images?.[source], index => parser.getDependency('bufferView', index)).then(media => media ?? encodePng(texture.image)));
          }
          pending.set(texture, images.get(imageKey).then(media => {
            if (media) textures.set(texture, media);
          }));
        }
      }
    });
    await Promise.all(pending.values());
    return sceneToFbx(scene, { name, textures });
  } finally {
    draco.dispose();
  }
}
