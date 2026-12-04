import { imageCanvas, canvasBlob, loadEditImage } from './image-edit-canvas.mjs';
import { renderPose } from './pose-render.mjs';
import { skeletonInput } from './pose-points.mjs';
import { depthPixels, edgePixels } from './map-pixels.mjs';
import { t } from './i18n.mjs';

export function depthWorker() {
  const worker = new Worker(new URL('./depth-worker.mjs', import.meta.url), { type:'module' });
  return { close: () => worker.terminate(), predict(photo) {
    const scale = 518/Math.max(photo.width,photo.height);
    const side = n => Math.max(14,Math.round(n*scale/14)*14);
    const input = imageCanvas(side(photo.width),side(photo.height)), ctx=input.getContext('2d');
    ctx.drawImage(photo,0,0,input.width,input.height);
    const { data:rgba } = ctx.getImageData(0,0,input.width,input.height);
    return new Promise((resolve,reject) => {
      worker.onerror = event => reject(new Error(event.message || t('Could not load the depth model.')));
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
      worker.postMessage({rgba,width:input.width,height:input.height},[rgba.buffer]);
    });
  }};
}

export function dwposeWorker() {
  const worker = new Worker(new URL('./dwpose-worker.mjs', import.meta.url), { type:'module' });
  return { close: () => worker.terminate(), async predict(photo, hands) {
    const bitmap = await createImageBitmap(photo);
    return new Promise((resolve,reject) => {
      worker.onerror = event => reject(new Error(event.message || t('Could not load DWPose-L.')));
      worker.onmessage = ({ data }) => data.error ? reject(new Error(t(data.error))) : resolve(data.parts);
      worker.postMessage({bitmap,hands},[bitmap]);
    });
  }};
}

// The detector's document only permits connections to our own origin, including model downloads.
async function detectPose(photo, signal, hands) {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = '/pose-frame.html';
  const loaded = new Promise((resolve, reject) => {
    frame.onload = resolve;
    frame.onerror = () => reject(new Error(t('Could not load the pose model.')));
  });
  document.body.append(frame);
  try {
    await loaded;
    signal.throwIfAborted();
    if (!frame.contentWindow?.detectPose) throw new Error(t('Could not load the pose model.'));
    return await frame.contentWindow.detectPose(photo, signal, hands);
  } finally { frame.remove(); }
}

async function photoCanvas(source, assetUrl) {
  const photo = await loadEditImage(assetUrl(source.data.asset));
  const scale = Math.min(1,1536/Math.max(photo.naturalWidth,photo.naturalHeight));
  const canvas = imageCanvas(Math.max(1,Math.round(photo.naturalWidth*scale)),Math.max(1,Math.round(photo.naturalHeight*scale)));
  canvas.getContext('2d').drawImage(photo,0,0,canvas.width,canvas.height);
  return canvas;
}

export async function* processImage(source, types, hands, assetUrl, depth, signal, dwpose) {
  let photo, field;
  for (const type of types) {
    signal.throwIfAborted();
    try {
      if (type === 'pose') {
        let skeleton = skeletonInput(source,hands);
        if (!skeleton?.pixels) {
          photo ??= await photoCanvas(source,assetUrl);
          if (!skeleton) {
            skeleton = { parts:dwpose ? await dwpose().predict(photo,hands) : await detectPose(photo,signal,hands) };
          }
          skeleton.pixels = {width:photo.width,height:photo.height};
        }
        if (!skeleton.parts.length) throw new Error(t('No pose landmarks found. Try a clearer photo.'));
        yield { type, ...skeleton, png:await renderPose(skeleton) };
        continue;
      }
      photo ??= await photoCanvas(source,assetUrl);
      const pixels = {width:photo.width,height:photo.height};
      let map;
      if (type==='canny') {
        map=imageCanvas(photo.width,photo.height);
        const rgba=photo.getContext('2d').getImageData(0,0,photo.width,photo.height).data;
        map.getContext('2d').putImageData(new ImageData(edgePixels(rgba,photo.width,photo.height),photo.width,photo.height),0,0);
      } else {
        field ??= depth().predict(photo);
        const {field:values,width,height}=await field;
        const small=imageCanvas(width,height);
        small.getContext('2d').putImageData(new ImageData(depthPixels(values,width,height,type==='normal'),width,height),0,0);
        map=imageCanvas(photo.width,photo.height); map.getContext('2d').drawImage(small,0,0,map.width,map.height);
      }
      yield {type,pixels,png:await canvasBlob(map)};
    } catch (error) { signal.throwIfAborted(); yield {type,error:error.message}; }
  }
}
