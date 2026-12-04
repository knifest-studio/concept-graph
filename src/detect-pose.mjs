import { PoseLandmarker, HandLandmarker, FaceLandmarker } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { poseParts } from './pose-points.mjs';

const bodyModel = new URL('./pose-models/pose_landmarker_lite.task', import.meta.url).href;
const handModel = new URL('./pose-models/hand_landmarker.task', import.meta.url).href;
const faceModel = new URL('./pose-models/face_landmarker.task', import.meta.url).href;

// Each task owns a WASM heap. Release it before opening the next one.
window.detectPose = async function (photo, signal, hands) {
  const image = document.createElement('canvas');
  image.width = photo.width;
  image.height = photo.height;
  image.getContext('2d').drawImage(photo, 0, 0);

  const parts = [];
  const tasks = [
    ['body', PoseLandmarker, bodyModel, { numPoses: 6 }, 'landmarks'],
    ['hand', HandLandmarker, handModel, { numHands: 12 }, 'landmarks'],
    ['face', FaceLandmarker, faceModel, { numFaces: 6 }, 'faceLandmarks'],
  ];
  for (const [kind, Task, modelAssetPath, options, field] of tasks) {
    if (!hands && kind !== 'body') continue;
    signal.throwIfAborted();
    const model = await Task.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, { baseOptions: { modelAssetPath }, runningMode: 'IMAGE', ...options });
    try {
      signal.throwIfAborted();
      parts.push(...poseParts(kind, model.detect(image)[field]));
    } finally { model.close(); }
  }
  return parts;
};
