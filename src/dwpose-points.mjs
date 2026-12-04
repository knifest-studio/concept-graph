import { posePoint } from './pose-points.mjs';

export const detectorSize = 416, poseWidth = 288, poseHeight = 384;

// YOLOX-Tiny exports raw, stride-relative boxes and 80 COCO class scores. Class 0 is person.
export function personBoxes(output, ratio) {
  const boxes = [];
  let row = 0;
  for (const stride of [8,16,32]) {
    const grid = detectorSize / stride;
    for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++, row += 85) {
      const score = output[row+4] * output[row+5];
      if (score <= .3) continue;
      const cx = (x + output[row]) * stride / ratio, cy = (y + output[row+1]) * stride / ratio;
      const w = Math.exp(output[row+2]) * stride / ratio, h = Math.exp(output[row+3]) * stride / ratio;
      boxes.push({left:cx-w/2, top:cy-h/2, right:cx+w/2, bottom:cy+h/2, area:w*h, score});
    }
  }
  const people = [];
  for (const box of boxes.sort((a,b) => b.score-a.score)) {
    const duplicate = people.some(other => {
      const width = Math.max(0, Math.min(box.right,other.right) - Math.max(box.left,other.left));
      const height = Math.max(0, Math.min(box.bottom,other.bottom) - Math.max(box.top,other.top));
      const intersection = width*height;
      return intersection > .45*(box.area + other.area - intersection);
    });
    if (!duplicate) people.push(box);
    if (people.length === 6) break;
  }
  return people;
}

// Same centred crop, 1.25 padding and fixed aspect ratio as DWPose's top-down affine transform.
export function poseCrop(box) {
  const width = 1.25 * Math.max(box.right-box.left, (box.bottom-box.top)*poseWidth/poseHeight);
  const height = width*poseHeight/poseWidth;
  return {left:(box.left+box.right-width)/2, top:(box.top+box.bottom-height)/2, width, height};
}

function peak(tensor, joint) {
  const bins = tensor.dims[2], offset = joint*bins;
  let index = 0;
  for (let i=1; i<bins; i++) if (tensor.data[offset+i] > tensor.data[offset+index]) index=i;
  return [index, tensor.data[offset+index]];
}

// WholeBody has 17 body, 6 foot, 68 face and 42 hand points. The editor uses COCO-18 body order.
export function decodePose(xAxis, yAxis, crop, width, height, hands) {
  function landmark(joint) {
    const [ix,sx] = peak(xAxis,joint), [iy,sy] = peak(yAxis,joint);
    const x = (crop.left + ix/2*crop.width/poseWidth)/width;
    const y = (crop.top + iy/2*crop.height/poseHeight)/height;
    if (Math.min(sx,sy) < .3 || x<0 || y<0 || x>1 || y>1) return null;
    return posePoint(x,y);
  }
  const body = [0,-1,6,8,10,5,7,9,12,14,16,11,13,15,2,1,4,3].map(i => i<0 ? null : landmark(i));
  if (body[2] && body[5]) body[1]=posePoint((body[2][0]+body[5][0])/2,(body[2][1]+body[5][1])/2);
  const parts = [{kind:'body',points:body}];
  if (hands) {
    const range = (start,length) => Array.from({length},(_,i) => landmark(start+i));
    for (const start of [91,112]) parts.push({kind:'hand',points:range(start,21)});
    // The editor reserves the final two face slots for pupils. WholeBody does not predict those.
    parts.push({kind:'face',points:[...range(23,68),null,null]});
  }
  return parts.filter(part => part.points.some(Boolean));
}
