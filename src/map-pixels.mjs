// Grey is inverse relative depth. Camera-space normals use +X right, +Y up, +Z toward the viewer.
export function depthPixels(field, width, height, normal) {
  let min = Infinity, max = -Infinity;
  for (const z of field) { min = Math.min(min,z); max = Math.max(max,z); }
  const span = max - min || 1, rgba = new Uint8ClampedArray(width * height * 4);
  const slope = .18 * Math.min(width,height) / span;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, k = i*4;
    if (normal) {
      const dx = (field[i - Number(x>0)] - field[i + Number(x<width-1)]) * slope;
      const dy = (field[i + (y<height-1 ? width : 0)] - field[i - (y>0 ? width : 0)]) * slope;
      const length = Math.hypot(dx,dy,1);
      rgba[k] = (1+dx/length)*127.5; rgba[k+1] = (1+dy/length)*127.5; rgba[k+2] = (1+1/length)*127.5;
    } else { rgba[k] = rgba[k+1] = rgba[k+2] = 255*(field[i]-min)/span; }
    rgba[k+3] = 255;
  }
  return rgba;
}

// Canny: Gaussian smoothing, Sobel gradients, non-maximum suppression and hysteresis.
export function edgePixels(rgba, width, height) {
  const n = width*height, gray = new Float32Array(n), blur = new Float32Array(n);
  for (let i=0;i<n;i++) gray[i] = rgba[i*4]*.299 + rgba[i*4+1]*.587 + rgba[i*4+2]*.114;
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const i=y*width+x;
    blur[i]=(gray[i-Number(x>0)] + 2*gray[i] + gray[i+Number(x<width-1)])/4;
  }
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const i=y*width+x;
    gray[i]=(blur[i-(y>0?width:0)] + 2*blur[i] + blur[i+(y<height-1?width:0)])/4;
  }
  const magnitude = new Float32Array(n), direction = new Int32Array(n);
  for (let y=1;y<height-1;y++) for (let x=1;x<width-1;x++) {
    const i=y*width+x, a=i-width,b=i+width;
    const gx=gray[a+1]-gray[a-1]+2*(gray[i+1]-gray[i-1])+gray[b+1]-gray[b-1];
    const gy=gray[b-1]-gray[a-1]+2*(gray[b]-gray[a])+gray[b+1]-gray[a+1];
    magnitude[i]=Math.hypot(gx,gy);
    const slope=Math.abs(gy)/(Math.abs(gx)||.00001);
    direction[i]=slope < .4142 ? 1 : slope > 2.4142 ? width : gx*gy>=0 ? width+1 : width-1;
  }
  const mask=new Uint8Array(n), stack=new Int32Array(n); let top=0;
  for (let i=0;i<n;i++) {
    const m=magnitude[i],d=direction[i];
    if (m<40 || m<magnitude[i-d] || m<=magnitude[i+d]) continue;
    if (m>=100) { mask[i]=255; stack[top++]=i; } else mask[i]=1;
  }
  const offsets=[-width-1,-width,-width+1,-1,1,width-1,width,width+1];
  while(top) { const i=stack[--top]; for(const d of offsets) if(mask[i+d]===1){ mask[i+d]=255; stack[top++]=i+d; } }
  const pixels=new Uint8ClampedArray(n*4);
  for(let i=0;i<n;i++){ pixels[i*4]=pixels[i*4+1]=pixels[i*4+2]=mask[i]===255?255:0; pixels[i*4+3]=255; }
  return pixels;
}
