import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Scene, Texture } from 'three';
import { sceneToFbx } from '../src/fbx-export.mjs';

export const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP4z8DAAMIM////ZwAAHu8E/KPItPcAAAAASUVORK5CYII=', 'base64');

export function createFbxSample() {
  const texture = new Texture();
  const quad = new BufferGeometry();
  quad.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  quad.setAttribute('uv', new Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  quad.addGroup(0, 3, 0);
  quad.addGroup(3, 3, 1);
  quad.computeVertexNormals();
  const indexed = new Mesh(quad, [
    new MeshStandardMaterial({ name: 'Checker', map: texture }),
    new MeshStandardMaterial({ name: 'Orange', color: 0xf08020, opacity: 0.75, transparent: true }),
  ]);
  indexed.name = 'GroupedQuad';

  const triangle = new BufferGeometry();
  triangle.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
  triangle.setAttribute('color', new Float32BufferAttribute([1, 0, 0, 1, 0, 0.25, 0, 0.5, 0, 0, 1, 1], 4));
  const colored = new Mesh(triangle, new MeshStandardMaterial({ name: 'VertexColor', vertexColors: true }));
  colored.name = 'ColoredTriangle';
  colored.position.x = 2;
  colored.scale.x = -1;

  const parent = new Group();
  parent.position.set(0, 0, 1);
  parent.add(indexed, colored);
  const scene = new Scene();
  scene.add(parent);
  return { scene, textures: new Map([[texture, { bytes: png, mimeType: 'image/png' }]]) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { scene, textures } = createFbxSample();
  const path = join(tmpdir(), 'fbx-export-sample.fbx');
  await writeFile(path, sceneToFbx(scene, { name: 'Sample', textures }));
  console.log(path);
}
