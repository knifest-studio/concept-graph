import { InferenceSession, Tensor } from './onnx-browser.mjs';
import { detectorSize, poseWidth, poseHeight, personBoxes, poseCrop, decodePose } from './dwpose-points.mjs';

// Each independently gzipped chunk fits the site's static-asset size limit.
const detectorFile = new URL('./dwpose-model/yolox-tiny-00.onnx.gz', import.meta.url).href;
const poseFiles = import.meta.glob('./dwpose-model/dwpose-l-*.onnx.gz', {eager:true,query:'?url',import:'default'});
async function load(files) {
  const chunks = [];
  for (const file of files) {
    const response = await fetch(file);
    if (!response.ok) throw new Error('Could not load DWPose-L.');
    chunks.push(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).blob());
  }
  const bytes = await new Blob(chunks).arrayBuffer();
  return InferenceSession.create(new Uint8Array(bytes), {executionProviders:['wasm']});
}

function imageTensor(bitmap, width, height, crop, detector) {
  const ctx = new OffscreenCanvas(width,height).getContext('2d');
  ctx.fillStyle = detector ? 'rgb(114,114,114)' : 'black';
  ctx.fillRect(0,0,width,height);
  const rx = width/crop.width, ry = height/crop.height;
  ctx.drawImage(bitmap,-crop.left*rx,-crop.top*ry,bitmap.width*rx,bitmap.height*ry);
  const pixels = ctx.getImageData(0,0,width,height).data, count = width*height;
  const values = new Float32Array(count*3);
  const mean = [123.675,116.28,103.53], std = [58.395,57.12,57.375];
  for (let c=0; c<3; c++) {
    for (let i=0; i<count; i++) {
      values[c*count+i] = detector ? pixels[i*4+2-c] : (pixels[i*4+c]-mean[c])/std[c];
    }
  }
  return new Tensor('float32',values,[1,3,height,width]);
}

let detectorSession, poseSession;
self.onmessage = async ({data:{bitmap,hands}}) => {
  try {
    detectorSession ??= load([detectorFile]);
    const detector = await detectorSession;
    const {width,height} = bitmap, side = Math.max(width,height);
    const input = imageTensor(bitmap,detectorSize,detectorSize,{left:0,top:0,width:side,height:side},true);
    let boxes;
    try {
      const result = await detector.run({[detector.inputNames[0]]:input});
      const output = result[detector.outputNames[0]];
      try { boxes = personBoxes(output.data,detectorSize/side); } finally { output.dispose(); }
    } finally { input.dispose(); }
    const parts = [];
    for (const box of boxes) {
      poseSession ??= load(Object.keys(poseFiles).sort().map(key => poseFiles[key]));
      const model = await poseSession, crop = poseCrop(box);
      const person = imageTensor(bitmap,poseWidth,poseHeight,crop,false);
      try {
        const {simcc_x,simcc_y} = await model.run({[model.inputNames[0]]:person});
        try { parts.push(...decodePose(simcc_x,simcc_y,crop,width,height,hands)); }
        finally { simcc_x.dispose(); simcc_y.dispose(); }
      } finally { person.dispose(); }
    }
    self.postMessage({parts});
  } catch (error) {
    self.postMessage({error:String(error.message || error)});
  } finally { bitmap.close(); }
};
