import { BufferGeometry, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh,
  MeshLambertMaterial, Quaternion, Scene, SphereGeometry, Vector3 } from 'three';
import { mocapSegments } from './mocap-scene.mjs';

// How the full-screen inspector draws a rig's bones: Blender's default octahedral display (read 2026-12-10,
// https://docs.blender.org/manual/en/latest/animation/armatures/properties/display.html), a square-section double pyramid
// from the bone's root to its tip, widest a tenth of the way along, its thickness proportional to its length, with a
// "big" joint at the root and a "small" one at the tip. glTF stores joints rather than Blender's head-to-tail bones, so
// each bone here runs from a joint to its child joint (src/mocap-scene.mjs `mocapSegments`).

// The octahedron of one bone, `from` → `to`: the root, the 4 corners of the square and the tip; 8 faces, 12 edges.
export function octahedron(from, to) {
  const axis = new Vector3().subVectors(to, from), length = axis.length();
  if (length < 1e-9) return null;
  axis.divideScalar(length);
  const side = Math.abs(axis.y) < .99 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const u = new Vector3().crossVectors(axis, side).normalize(), v = new Vector3().crossVectors(axis, u).normalize();
  const middle = from.clone().addScaledVector(axis, length * .1), width = length * .14;
  const corners = [u, v, u.clone().negate(), v.clone().negate()].map(direction => middle.clone().addScaledVector(direction, width));
  const faces = [], edges = [];
  corners.forEach((corner, index) => {
    const next = corners[(index + 1) % 4];
    faces.push(from, next, corner, to, corner, next);
    edges.push(from, corner, corner, to, corner, next);
  });
  return { faces, edges, corners, length };
}

const flat = points => new Float32BufferAttribute(points.flatMap(point => [point.x, point.y, point.z]), 3);

// The bones of a still pose as one group, their world positions read once: light grey faces, dark edges and joint balls,
// each bone sized by its own length, so short face bones stay small.
export function boneOverlay(bones, { fill = '#dfe2ea', line = '#20232f' } = {}) {
  const segments = mocapSegments(bones), group = new Group(), owned = [];
  for (const bone of bones) bone.updateWorldMatrix(true, false);
  const at = bone => bone.getWorldPosition(new Vector3());
  const add = (object, ...parts) => { object.raycast = () => {}; object.frustumCulled = false; group.add(object); owned.push(...parts); };
  const faces = [], edges = [], joints = [];
  for (const [parent, bone] of segments) {
    const shape = octahedron(at(parent), at(bone));
    if (!shape) continue;
    faces.push(...shape.faces); edges.push(...shape.edges);
    joints.push([at(parent), shape.length * .07], [at(bone), shape.length * .045]);
  }
  const body = new BufferGeometry(); body.setAttribute('position', flat(faces)); body.computeVertexNormals();
  const material = new MeshLambertMaterial({ color: fill, flatShading: true });
  add(new Mesh(body, material), body, material);
  const outline = new BufferGeometry(); outline.setAttribute('position', flat(edges));
  const lines = new LineBasicMaterial({ color: line });
  add(new LineSegments(outline, lines), outline, lines);
  const ball = new SphereGeometry(1, 16, 12), ballMaterial = new MeshLambertMaterial({ color: fill }), balls = new InstancedMesh(ball, ballMaterial, Math.max(1, joints.length));
  balls.count = joints.length;
  joints.forEach(([point, radius], index) => balls.setMatrixAt(index, new Matrix4().compose(point, new Quaternion(), new Vector3(radius, radius, radius))));
  add(balls, ball, ballMaterial, balls);
  return { group, segments, bones: segments.length, dispose: () => { for (const item of owned) item.dispose(); } };
}

// A scene of its own, drawn after the model with the depth cleared: the bones keep their own depth order and always sit in
// front of the body (Blender's In Front), lit the same whatever the model's environment.
export function boneScene(overlay) {
  const scene = new Scene();
  scene.add(new HemisphereLight('#ffffff', '#8a8fa8', 2.2));
  const sun = new DirectionalLight('#ffffff', 1.2); sun.position.set(1, 2, 1.5); scene.add(sun);
  scene.add(overlay.group);
  return scene;
}
