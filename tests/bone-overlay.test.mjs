import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Vector3 } from 'three';
import { boneOverlay, boneScene, octahedron } from '../src/bone-overlay.mjs';

const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message}: ${actual} ≠ ${expected}`);

test('a bone is Blender’s octahedron: widest a tenth along, as thick as its length allows', () => {
  for (const [from, to] of [[new Vector3(0, 0, 0), new Vector3(0, 2, 0)], [new Vector3(1, 1, 1), new Vector3(4, 1, 5)]]) {
    const shape = octahedron(from, to), length = from.distanceTo(to), axis = to.clone().sub(from).normalize();
    near(shape.length, length, 'length');
    assert.equal(shape.faces.length, 24); assert.equal(shape.edges.length, 24);
    for (const corner of shape.corners) {
      const along = corner.clone().sub(from).dot(axis), out = corner.clone().sub(from).addScaledVector(axis, -along).length();
      near(along, length * .1, 'square a tenth along'); near(out, length * .14, 'square width');
    }
  }
  assert.equal(octahedron(new Vector3(1, 2, 3), new Vector3(1, 2, 3)), null);
});

test('a rig draws one octahedron per joint-to-child bone, sized by its own length', () => {
  // hips → spine → head, hips → tail, under a root the inspector leaves out (mocapBones drops helper bones).
  const root = new Bone(), hips = new Bone(), spine = new Bone(), head = new Bone(), tail = new Bone();
  root.name = 'Root'; hips.name = 'Hips'; spine.name = 'Spine'; head.name = 'Head'; tail.name = 'Tail';
  root.add(hips); hips.add(spine); spine.add(head); hips.add(tail);
  hips.position.set(0, 1, 0); spine.position.set(0, .5, 0); head.position.set(0, .1, 0); tail.position.set(0, 0, -.8);
  root.updateMatrixWorld(true);
  const overlay = boneOverlay([hips, spine, head, tail]);
  assert.equal(overlay.bones, 3);
  const [body, outline, balls] = overlay.group.children;
  assert.equal(body.geometry.getAttribute('position').count, 3 * 24);
  assert.equal(outline.geometry.getAttribute('position').count, 3 * 24);
  assert.equal(balls.count, 6);
  // The short neck bone is a tenth of the spine's size, so the head stays uncluttered.
  const widths = [];
  for (let index = 0; index < 3; index++) {
    const points = []; for (let i = 0; i < 24; i++) points.push(new Vector3().fromBufferAttribute(body.geometry.getAttribute('position'), index * 24 + i));
    const xs = points.map(point => point.x); widths.push(Math.max(...xs) - Math.min(...xs));
  }
  assert.ok(widths.some(width => Math.abs(width - .14) < 1e-6) && widths.some(width => Math.abs(width - .028) < 1e-6), widths.join(', '));
  assert.equal(boneScene(overlay).children.includes(overlay.group), true);
  overlay.dispose();
});
