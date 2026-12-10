export const maxModelBytes = 80 * 1024 * 1024;
// Where three's loaders and the model viewer find their Draco and KTX2 decoders: files the build copies from the three
// package (vite.config.js), instead of the CDNs they use by default.
export const dracoDecoderPath = '/static/draco/', ktx2TranscoderPath = '/static/basis/';
export const modelAssetPattern = /^[\da-f-]{36}\.(glb|fbx)$/;
// Clips kept as files of their own beside a model (Meshy's walking and running clips of a rig), each under a short name
// the card's switch shows after the model's own takes (src/ModelNode.jsx).
export const maxModelClips = 8, maxClipName = 40;
const knownClips = { walking: 'Walk', running: 'Run' };
// Meshy names a clip by its URL's key (`walking_glb_url`): the known ones get the card's words, others a readable name.
export const meshyClipName = key => knownClips[key] || (key.replace(/_+/g, ' ').trim().replace(/^./, letter => letter.toUpperCase()) || 'Clip').slice(0, maxClipName);
const binaryFbx = 'Kaydara FBX Binary  \0';
export const modelHeaderBytes = binaryFbx.length;
const startsWith = (bytes, prefix) => prefix.split('').every((char, index) => bytes[index] === char.charCodeAt(0));
export const isFbx = bytes => bytes.byteLength >= 20 && (startsWith(bytes, binaryFbx) || startsWith(bytes, '; FBX'));
export function validateFbx(bytes) {
  if (bytes.byteLength > maxModelBytes) throw new Error('3D models can be at most 80 MB.');
  if (!isFbx(bytes)) throw new Error('Invalid FBX magic.');
  return bytes;
}
// GLB 2 header (https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#binary-gltf-layout, read 2026-11-14); the declared length includes the header and all chunks.
export function glbLength(bytes) {
  if (bytes.byteLength < 12 || bytes[0] !== 103 || bytes[1] !== 108 || bytes[2] !== 84 || bytes[3] !== 70) throw new Error('Invalid GLB magic.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== 2) throw new Error('Only GLB version 2 is supported.');
  const length = view.getUint32(8, true);
  if (length < 20) throw new Error('Invalid GLB length.');
  if (length > maxModelBytes) throw new Error('3D models can be at most 80 MB.');
  return length;
}
export function validateGlb(bytes) {
  if (bytes.byteLength > maxModelBytes) throw new Error('3D models can be at most 80 MB.');
  if (glbLength(bytes) !== bytes.byteLength) throw new Error('GLB length does not match the file.');
  return bytes;
}
