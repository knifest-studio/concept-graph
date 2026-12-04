import { Box3, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Sphere, SphereGeometry, Vector3 } from 'three';

// What a mocap card draws, kept apart from React and WebGL so Node tests can check it. AIMoCap retargets onto a
// MetaHuman-style skeleton (https://aimocap.net/docs/api-reference, read 2026-12-04), and its FBX may hold bones and no
// mesh at all: three.js FBXLoader then gives Bone objects only, which nothing would draw. Such a rig is drawn as a stick
// figure, one thin cylinder per bone and a ball per joint, moved from the bones' world positions every frame.

// Helper bones carry no body part: the ground-level root and IK targets would draw poles from the floor to the hips and feet.
export const helperBone = bone => /(^|[_:\s.|-])(root|ik)([_:\s.|-]|$)/i.test(bone?.name || '') || /^armature$/i.test(bone?.name || '');
export function mocapBones(root) {
  const bones = [];
  root.traverse(item => { if (item.isBone) bones.push(item); });
  const body = bones.filter(bone => !helperBone(bone));
  return body.length >= 2 ? body : bones;
}
// Shown meshes, skinned or not; a rig with any is drawn as it is, without the stick figure.
export function mocapMeshes(root) {
  const meshes = [];
  root.traverse(item => { if (item.isMesh && item.visible !== false) meshes.push(item); });
  return meshes;
}
// Each segment joins a drawn bone to its nearest drawn ancestor bone.
export function mocapSegments(bones) {
  const drawn = new Set(bones), segments = [];
  for (const bone of bones) {
    let parent = bone.parent;
    while (parent && !drawn.has(parent)) parent = parent.isBone ? parent.parent : null;
    if (parent) segments.push([parent, bone]);
  }
  return segments;
}

// The space the clip moves through: sampled at evenly spaced times, so a walk across the floor stays in frame. Bones
// stand in for a skinned body (with a margin for flesh around them); anything else uses its mesh bounds.
export function mocapBounds(root, { mixer, clip, bones = mocapBones(root), samples = 12 } = {}) {
  const box = new Box3(), point = new Vector3(), duration = clip?.duration > 0 ? clip.duration : 0, steps = mixer && duration ? samples : 1;
  for (let step = 0; step < steps; step++) {
    if (mixer && duration) mixer.setTime(duration * step / steps);
    root.updateMatrixWorld(true);
    if (bones.length) for (const bone of bones) box.expandByPoint(bone.getWorldPosition(point));
    else box.expandByObject(root);
  }
  if (mixer && duration) mixer.setTime(0);
  root.updateMatrixWorld(true);
  if (box.isEmpty()) box.set(new Vector3(-1, 0, -1), new Vector3(1, 2, 1));
  const size = box.getSize(new Vector3()), height = Math.max(size.x, size.y, size.z, 1e-3), floor = box.min.y - (bones.length ? height * .005 : 0);
  // Bones run inside the body, so the frame leaves room for flesh around them; the floor stays at the lowest bone (toes).
  if (bones.length) { box.expandByScalar(height * .08); box.min.y = floor; }
  return { box, height, floor, center: box.getCenter(new Vector3()), radius: box.getBoundingSphere(new Sphere()).radius || 1 };
}

// Camera distance that fits a sphere of `radius` in a vertical field of view of `fov` degrees, for a view `aspect` wide.
export function frameDistance(radius, fov = 35, aspect = 1) {
  const half = fov * Math.PI / 360, wide = Math.atan(Math.tan(half) * Math.min(1, aspect));
  return radius / Math.sin(wide) * 1.05;
}

// A stick figure over `bones`, sized to the rig's height, as one instanced cylinder and one instanced sphere mesh.
export function stickFigure(bones, height, { color = '#7c6cf0', joint = '#c9c3ff' } = {}) {
  const segments = mocapSegments(bones), group = new Group();
  const stickGeometry = new CylinderGeometry(1, 1, 1, 8, 1); stickGeometry.translate(0, .5, 0);
  const jointGeometry = new SphereGeometry(1, 12, 8);
  const stickMaterial = new MeshStandardMaterial({ color, roughness: .55, metalness: 0 }), jointMaterial = new MeshStandardMaterial({ color: joint, roughness: .5, metalness: 0 });
  const sticks = new InstancedMesh(stickGeometry, stickMaterial, Math.max(1, segments.length)), joints = new InstancedMesh(jointGeometry, jointMaterial, Math.max(1, bones.length));
  sticks.count = segments.length; joints.count = bones.length;
  for (const mesh of [sticks, joints]) { mesh.frustumCulled = false; mesh.raycast = () => {}; group.add(mesh); }
  group.name = 'Mocap skeleton';
  const thickness = height * .009, ball = height * .016, up = new Vector3(0, 1, 0);
  const a = new Vector3(), b = new Vector3(), direction = new Vector3(), turn = new Quaternion(), scale = new Vector3(), matrix = new Matrix4(), still = new Quaternion();
  const update = () => {
    segments.forEach(([parent, bone], index) => {
      parent.getWorldPosition(a); bone.getWorldPosition(b);
      const length = direction.subVectors(b, a).length();
      if (length > 1e-6) turn.setFromUnitVectors(up, direction.divideScalar(length)); else turn.identity();
      sticks.setMatrixAt(index, matrix.compose(a, turn, scale.set(thickness, length, thickness)));
    });
    bones.forEach((bone, index) => joints.setMatrixAt(index, matrix.compose(bone.getWorldPosition(a), still, scale.setScalar(ball))));
    sticks.instanceMatrix.needsUpdate = true; joints.instanceMatrix.needsUpdate = true;
  };
  const dispose = () => { stickGeometry.dispose(); jointGeometry.dispose(); stickMaterial.dispose(); jointMaterial.dispose(); sticks.dispose(); joints.dispose(); };
  update();
  return { group, sticks, joints, segments, update, dispose };
}

// The longest clip is the take; FBX files often carry a short empty stack beside it.
export const mocapClip = animations => [...(animations || [])].filter(clip => clip?.tracks?.length).sort((x, y) => y.duration - x.duration)[0] || null;

// `new WebGLRenderer` throws when WebGL is disabled, the GPU is blocklisted or the browser is out of contexts. The card
// asks for one through here and falls back to the preview video or its poster instead of throwing into React.
// One render loop per view. A step can wake the loop from inside itself: OrbitControls fires 'change' during
// controls.update(). That must not start a second loop, because each loop schedules its own next frame; while a take played
// and the camera was dragged they doubled every frame until the card stalled (Dec 4 2026). `step` returns whether
// another frame is needed.
export function frameLoop(step, { request = callback => requestAnimationFrame(callback), cancel = id => cancelAnimationFrame(id) } = {}) {
  let frame = 0, running = false;
  const run = () => {
    frame = 0; running = true;
    let again = false;
    try { again = step(); } finally { running = false; }
    if (again && !frame) frame = request(run);
  };
  return {
    // True when a frame was already coming or this call scheduled one.
    wake() { if (!frame && !running) frame = request(run); return !!frame || running; },
    stop() { if (frame) cancel(frame); frame = 0; },
    get busy() { return !!frame || running; },
  };
}

export function webglRenderer(make) {
  try { return { renderer: make() }; }
  catch (error) { return { error }; }
}
