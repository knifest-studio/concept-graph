// A self-contained plain cube, glTF 2.0 JSON + binary chunks, generated without packages or downloaded assets.
export function cubeGlb() {
  const positions = new Float32Array([-1,-1,-1, 1,-1,-1, 1,1,-1, -1,1,-1, -1,-1,1, 1,-1,1, 1,1,1, -1,1,1]);
  const indices = new Uint16Array([0,2,1,0,3,2, 4,5,6,4,6,7, 0,1,5,0,5,4, 3,7,6,3,6,2, 0,4,7,0,7,3, 1,2,6,1,6,5]);
  const binary = new Uint8Array(positions.byteLength + indices.byteLength);
  binary.set(new Uint8Array(positions.buffer)); binary.set(new Uint8Array(indices.buffer), positions.byteLength);
  const document = { asset: { version: '2.0', generator: 'Concept Graph test fixture' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [{ pbrMetallicRoughness: { baseColorFactor: [.25,.6,.85,1], metallicFactor: 0, roughnessFactor: .6 } }],
    buffers: [{ byteLength: binary.byteLength }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength, target: 34962 }, { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-1,-1,-1], max: [1,1,1] }, { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' }] };
  const json = new TextEncoder().encode(JSON.stringify(document)), jsonLength = Math.ceil(json.byteLength / 4) * 4;
  const bytes = new Uint8Array(12 + 8 + jsonLength + 8 + binary.byteLength), view = new DataView(bytes.buffer);
  bytes.set([103,108,84,70]); view.setUint32(4, 2, true); view.setUint32(8, bytes.byteLength, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true); bytes.fill(32, 20, 20 + jsonLength); bytes.set(json, 20);
  view.setUint32(20 + jsonLength, binary.byteLength, true); view.setUint32(24 + jsonLength, 0x004e4942, true); bytes.set(binary, 28 + jsonLength);
  return bytes;
}

export function editCubeGlb(edit) {
  const cube = Buffer.from(cubeGlb()), jsonSize = cube.readUInt32LE(12);
  const document = JSON.parse(cube.toString('utf8', 20, 20 + jsonSize));
  const geometry = cube.subarray(28 + jsonSize), extra = edit(document, geometry) || new Uint8Array();
  const body = Buffer.concat([geometry, extra, Buffer.alloc((4 - extra.length % 4) % 4)]);
  document.buffers[0].byteLength = body.length;
  const json = Buffer.from(JSON.stringify(document));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const output = Buffer.alloc(28 + jsonLength + body.length, 32);
  output.set(cube.subarray(0, 12)); output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(jsonLength, 12); output.write('JSON', 16); output.set(json, 20);
  output.writeUInt32LE(body.length, 20 + jsonLength); output.write('BIN\0', 24 + jsonLength); output.set(body, 28 + jsonLength);
  return output;
}
