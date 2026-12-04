// MediaPipe indices in OpenPose COCO-18 order. The neck is the midpoint between shoulders.
const bodyOrder = [0, -1, 12, 14, 16, 11, 13, 15, 24, 26, 28, 23, 25, 27, 5, 2, 8, 7];
// Reduced face mesh: jaw, eyebrows, nose, eyes, outer and inner lips, pupil centres.
const faceOrder = [234, 93, 132, 58, 172, 136, 150, 176, 152, 400, 379, 365, 397, 288, 361, 323, 454,
  70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 168, 6, 197, 4, 98, 97, 2, 326, 327,
  33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380,
  61, 40, 37, 0, 267, 270, 291, 321, 314, 17, 84, 91, 78, 81, 13, 311, 308, 402, 14, 178, 468, 473];
const bodyEdges = [[1,2],[1,5],[2,3],[3,4],[5,6],[6,7],[1,8],[8,9],[9,10],[1,11],[11,12],[12,13],[1,0],[0,14],[14,16],[0,15],[15,17]];
const handEdges = [1,5,9,13,17].flatMap(start => [[0,start],[start,start+1],[start+1,start+2],[start+2,start+3]]);
export const edgesOf = kind => kind === 'body' ? bodyEdges : kind === 'hand' ? handEdges : [];
// Image consumers use data.asset, the PNG rendered alongside this document on every save.
export function skeletonInput(node, hands = true) {
  const map = node?.data?.poseMap;
  if (!map) return null;
  return { parts: hands ? map.parts : map.parts.filter(part => part.kind === 'body'), pixels: node.data.pixels };
}
const unit = value => Math.round(Math.max(0, Math.min(1, value)) * 100000) / 100000;
export const posePoint = (x, y) => [unit(x), unit(y)];
export function poseParts(kind, detections) {
  const convert = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
    && (kind !== 'body' || (p.visibility ?? 1) >= .45) ? posePoint(p.x, p.y) : null;
  return detections.map(raw => {
    const order = kind === 'body' ? bodyOrder : faceOrder;
    const points = kind === 'hand' ? raw.map(convert) : order.map(i => convert(raw[i]));
    if (kind === 'body' && points[2] && points[5]) points[1] = posePoint((points[2][0]+points[5][0])/2, (points[2][1]+points[5][1])/2);
    return { kind, points };
  }).filter(part => part.points.some(Boolean));
}

export function movedPoint(parts, partIndex, index, x, y, width, height) {
  const part = parts[partIndex], old = part.points[index], target = posePoint(x,y);
  const dx = target[0]-old[0], dy = target[1]-old[1];
  // Moving the wrist carries the fingers, and moving the head carries its facial landmarks.
  const childKind = part.kind === 'body' && ([4,7].includes(index) ? 'hand' : index === 0 && 'face');
  let child = -1, distance = Math.min(width,height)*.09;
  if (childKind) parts.forEach((candidate,i) => {
    const anchor = candidate.kind === childKind && candidate.points[childKind === 'hand' ? 0 : 30];
    if (!anchor) return;
    const d = Math.hypot((anchor[0]-old[0])*width,(anchor[1]-old[1])*height);
    if (d < distance) { child = i; distance = d; }
  });
  return parts.map((item,i) => {
    if (i === child || (i === partIndex && part.kind === 'hand' && index === 0))
      return { ...item, points:item.points.map(p => p && posePoint(p[0]+dx,p[1]+dy)) };
    if (i !== partIndex) return item;
    return { ...part, points:part.points.map((p,j) => j === index ? target : p) };
  });
}
// Keep the selected hand or face large enough to grab individual points.
export function partView(part, width, height) {
  if (!part || part.kind === 'body') return [0, 0, width, height];
  const points = part.points.filter(Boolean);
  const xs = points.map(p => p[0]*width), ys = points.map(p => p[1]*height);
  const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
  const margin = Math.max((r-l)*.32,(b-t)*.32,Math.min(width,height)*.025);
  const left = Math.max(0,l-margin), top = Math.max(0,t-margin);
  return [left,top,Math.min(width,r+margin)-left,Math.min(height,b+margin)-top];
}
