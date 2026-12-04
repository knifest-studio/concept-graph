import { canvasBlob, imageCanvas } from './image-edit-canvas.mjs';
import { edgesOf } from './pose-points.mjs';

const color = (index, count, lightness = 50) => `hsl(${index * 360 / count},100%,${lightness}%)`;

// The board thumbnail, editor and generator reference all use this drawing of the stored points.
export function drawSkeleton(canvas, parts, background = false) {
  const { width, height } = canvas, ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  if (background) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height); }
  const scale = Math.min(width, height) / 512;
  for (const { kind, points } of parts) {
    const coords = points.map(p => p && [p[0] * width, p[1] * height]);
    edgesOf(kind).forEach(([a, b], i) => {
      if (!coords[a] || !coords[b]) return;
      const [x, y] = coords[a], [u, v] = coords[b];
      ctx.beginPath();
      if (kind === 'body') {
        ctx.ellipse((x + u) / 2, (y + v) / 2, Math.hypot(u-x, v-y) / 2, 3.5 * scale, Math.atan2(v-y, u-x), 0, 2 * Math.PI);
        ctx.fillStyle = color(i, 18, 30); ctx.fill();
      } else {
        ctx.moveTo(x, y); ctx.lineTo(u, v); ctx.strokeStyle = color(i, 20); ctx.lineWidth = 2 * scale; ctx.stroke();
      }
    });
    coords.forEach((point, i) => {
      if (!point) return;
      ctx.beginPath(); ctx.arc(...point, (kind === 'body' ? 4 : kind === 'face' ? 2 : 2.5) * scale, 0, 2 * Math.PI);
      ctx.fillStyle = kind === 'body' ? color(i, 18) : kind === 'hand' ? '#0000ff' : '#fff'; ctx.fill();
    });
  }
}

export async function renderPose({ parts, pixels }) {
  const canvas = imageCanvas(pixels.width, pixels.height);
  drawSkeleton(canvas, parts, true);
  return canvasBlob(canvas);
}
