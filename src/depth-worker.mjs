import { InferenceSession, Tensor } from './onnx-browser.mjs';
const modelUrl = new URL('./depth-model/depth-anything-v2-small-int8.onnx.gz', import.meta.url);
let session;
async function loadModel() {
  const response = await fetch(modelUrl);
  if (!response.ok) throw new Error('Could not load the depth model.');
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return InferenceSession.create(new Uint8Array(bytes), { executionProviders:['wasm'] });
}
self.onmessage = async ({ data: { rgba, width, height } }) => {
  try {
    session ??= loadModel();
    const model = await session, count = width * height, values = new Float32Array(count * 3);
    const mean = [.485,.456,.406], std = [.229,.224,.225];
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < count; i++) values[c*count+i] = (rgba[i*4+c]/255 - mean[c]) / std[c];
    }
    const input = new Tensor('float32', values, [1,3,height,width]);
    const outputs = await model.run({ [model.inputNames[0]]: input });
    const depth = outputs[model.outputNames[0]];
    const [h,w] = depth.dims.slice(-2), field = Float32Array.from(depth.data);
    input.dispose(); depth.dispose();
    self.postMessage({ field, width:w, height:h }, [field.buffer]);
  } catch (error) { self.postMessage({ error: String(error.message || error) }); }
};
