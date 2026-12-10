import React, { useEffect, useRef, useState } from 'react';
import { ACESFilmicToneMapping, Box3, CanvasTexture, Color, GridHelper, LineBasicMaterial, LineSegments, MeshBasicMaterial, MeshNormalMaterial, MeshStandardMaterial,
  OrthographicCamera, PMREMGenerator, PerspectiveCamera, RepeatWrapping, Scene, Sphere, SRGBColorSpace, Spherical, Vector3, WebGLRenderer, WireframeGeometry } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { t } from './i18n.mjs';
import { dracoDecoderPath } from './model-assets.mjs';
import { mocapBones, mocapBounds, stickFigure } from './mocap-scene.mjs';

// The large 3D viewer: a three.js inspector with the tools 3D generators' own viewers have (Tripo: textured, clay, normals,
// wireframe overlay; Meshy: textured, clay, wireframe, grid, auto-rotate; Sketchfab: matcap, normals, UV checker), plus an
// orthographic camera and side views as in Blender (numpad 1/3/7, 5 switches projection). Read 2026-11-27:
// https://www.tripo3d.ai/3d-tools/3d-viewer, https://docs.meshy.ai/en/webapp/plugins/chatgpt/introduction,
// https://sketchfab.com/blogs/community/5-feature-easter-eggs-on-sketchfab/, https://threejs.org/docs/#api/en/cameras/OrthographicCamera
// The cards on the board keep @google/model-viewer, which is lighter and has no orthographic camera.
const shadings = ['textured', 'clay', 'normals', 'unlit', 'uv'];
const shadingLabels = { textured: 'Textured', clay: 'Clay', normals: 'Normals', unlit: 'Unlit', uv: 'UV checker' };
const views = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0.0001], three: [1, .6, 1.2] };
const viewLabels = { front: 'Front', back: 'Back', left: 'Left side', right: 'Right side', top: 'Top view', three: '3/4' };
const fov = 35;

function checkerTexture() {
  const canvas = document.createElement('canvas'), size = 512, cells = 8, step = size / cells, context = canvas.getContext('2d');
  canvas.width = canvas.height = size;
  for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
    context.fillStyle = (x + y) % 2 ? '#e8e8ef' : `hsl(${(x * cells + y) * 360 / (cells * cells)} 60% 55%)`;
    context.fillRect(x * step, y * step, step, step);
  }
  context.fillStyle = '#111'; context.font = `bold ${step / 3}px sans-serif`; context.textAlign = 'center'; context.textBaseline = 'middle';
  for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) context.fillText(`${String.fromCharCode(65 + x)}${cells - y}`, x * step + step / 2, y * step + step / 2);
  const texture = new CanvasTexture(canvas);
  // glTF UVs start at the image's top-left, so the canvas isn't flipped (labels would read mirrored).
  texture.colorSpace = SRGBColorSpace; texture.wrapS = texture.wrapT = RepeatWrapping; texture.flipY = false;
  return texture;
}

// model-viewer writes camera-orbit as "θrad φrad rm"; the large viewer opens at the same angle as the card.
function orbitDirection(orbit) {
  const match = /^(-?[\d.e+-]+)rad (-?[\d.e+-]+)rad/.exec(orbit || '');
  if (!match) return new Vector3(...views.three).normalize();
  return new Vector3().setFromSpherical(new Spherical(1, Number(match[2]), Number(match[1])));
}

// `tools` (the animation switch) leads the toolbar row, so it never sits on top of the camera buttons.
export function ModelInspector({ src, orbit, onReady, onError, tools }) {
  const mount = useRef(null), state = useRef(null);
  const [shading, setShading] = useState('textured'), [ortho, setOrtho] = useState(false), [wireframe, setWireframe] = useState(false);
  const [grid, setGrid] = useState(false), [spin, setSpin] = useState(false), [ready, setReady] = useState(false);
  const [skeleton, setSkeleton] = useState(false), [hasBones, setHasBones] = useState(false);

  useEffect(() => {
    const element = mount.current;
    if (!element || !src) return;
    let live = true, frame = 0;
    const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = SRGBColorSpace; renderer.toneMapping = ACESFilmicToneMapping;
    element.appendChild(renderer.domElement);
    const scene = new Scene(), pmrem = new PMREMGenerator(renderer), environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
    scene.environment = environment;
    const perspective = new PerspectiveCamera(fov, 1, .01, 1000), orthographic = new OrthographicCamera(-1, 1, 1, -1, -1000, 1000);
    const controls = new OrbitControls(perspective, renderer.domElement);
    controls.enableDamping = true;
    const current = { controls, camera: perspective, radius: 1, center: new Vector3(), root: null, lines: [], originals: new Map(), checker: null, materials: {}, grid: null };
    state.current = current;
    const render = () => { renderer.render(scene, current.camera); };
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      perspective.aspect = width / height; perspective.updateProjectionMatrix();
      const half = current.orthoHalf || current.radius;
      orthographic.left = -half * width / height; orthographic.right = half * width / height; orthographic.top = half; orthographic.bottom = -half; orthographic.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize); observer.observe(element);
    const loop = () => { frame = requestAnimationFrame(loop); controls.update(); render(); };
    // Point both cameras the same way at the same framing, so switching projection keeps the view.
    current.look = (direction, keepDistance = false) => {
      const distance = keepDistance ? current.camera.position.distanceTo(controls.target) : current.radius / Math.sin(perspective.fov * Math.PI / 360) * 1.1;
      controls.target.copy(current.center);
      for (const camera of [perspective, orthographic]) { camera.position.copy(current.center).addScaledVector(direction.clone().normalize(), distance); camera.lookAt(current.center); }
      current.orthoHalf = current.radius * 1.1; orthographic.zoom = 1; resize();
    };
    current.project = useOrtho => {
      const from = current.camera, to = useOrtho ? orthographic : perspective;
      if (from === to) return;
      to.position.copy(from.position); to.quaternion.copy(from.quaternion);
      // The orthographic frame shows what the perspective camera saw at the target's distance, and back again.
      const distance = from.position.distanceTo(controls.target), tan = Math.tan(perspective.fov * Math.PI / 360);
      if (useOrtho) { current.orthoHalf = distance * tan; orthographic.zoom = 1; }
      else { const half = current.orthoHalf / orthographic.zoom, direction = from.position.clone().sub(controls.target).normalize(); to.position.copy(controls.target).addScaledVector(direction, half / tan); }
      current.camera = to; controls.object = to; resize(); controls.update();
    };
    const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(dracoDecoderPath)).setMeshoptDecoder(MeshoptDecoder);
    loader.load(src, gltf => {
      if (!live) return;
      const root = gltf.scene; scene.add(root); current.root = root;
      const box = new Box3().setFromObject(root), sphere = box.getBoundingSphere(new Sphere());
      current.center.copy(sphere.center); current.radius = sphere.radius || 1; current.box = box;
      perspective.near = current.radius / 100; perspective.far = current.radius * 100; perspective.updateProjectionMatrix();
      orthographic.near = -current.radius * 100; orthographic.far = current.radius * 100;
      root.traverse(mesh => { if (mesh.isMesh) current.originals.set(mesh, mesh.material); });
      current.bones = mocapBones(root); setHasBones(current.bones.length >= 2);
      current.look(orbitDirection(orbit));
      loop(); setReady(true);
      onReady?.({ root, animations: gltf.animations.map(clip => clip.name), dimensions: box.getSize(new Vector3()), toBlob: ({ mimeType = 'image/png' } = {}) => new Promise(resolve => { render(); renderer.domElement.toBlob(resolve, mimeType); }) });
    }, undefined, () => { if (live) onError?.(t('Could not display this 3D model. Download the GLB to inspect it.')); });
    return () => {
      live = false; cancelAnimationFrame(frame); observer.disconnect(); controls.dispose();
      for (const line of current.lines) line.geometry.dispose();
      for (const material of Object.values(current.materials)) material.dispose();
      current.checker?.dispose(); current.skeleton?.dispose(); environment.dispose(); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove(); state.current = null;
    };
  }, [src]);

  // Shading swaps each mesh's material for a shared inspection one; textured puts the model's own back. The unlit view keeps
  // each original colour and map without light; the others ignore textures on purpose.
  useEffect(() => {
    const current = state.current;
    if (!ready || !current) return;
    const shared = key => current.materials[key] ||= key === 'clay' ? new MeshStandardMaterial({ color: 0xb9bcc6, roughness: .85, metalness: 0 })
      : key === 'normals' ? new MeshNormalMaterial() : new MeshBasicMaterial({ map: current.checker ||= checkerTexture() });
    const unlit = new Map(), unlitOf = material => {
      if (!unlit.has(material)) unlit.set(material, new MeshBasicMaterial({ map: material.map || null, color: material.color?.clone?.() || new Color(0xffffff), transparent: material.transparent, opacity: material.opacity ?? 1, side: material.side, vertexColors: material.vertexColors }));
      return unlit.get(material);
    };
    for (const [mesh, original] of current.originals) mesh.material = shading === 'textured' ? original
      : shading === 'unlit' ? Array.isArray(original) ? original.map(unlitOf) : unlitOf(original) : shared(shading);
    // Lines sit on the faces: the fill is pushed back a little instead of drawing see-through edges.
    for (const mesh of current.originals.keys()) for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) Object.assign(material, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    return () => { for (const material of unlit.values()) material.dispose(); };
  }, [shading, ready]);

  useEffect(() => {
    const current = state.current;
    if (!ready || !current) return;
    if (wireframe && !current.lines.length) {
      // Dark edges, as Tripo and Meshy draw them: they read on clay, normals and most textures in both themes.
      const color = '#151821';
      for (const mesh of current.originals.keys()) {
        const line = new LineSegments(new WireframeGeometry(mesh.geometry), current.materials.line ||= new LineBasicMaterial({ color, transparent: true, opacity: .7 }));
        line.raycast = () => {}; mesh.add(line); current.lines.push(line);
      }
    }
    for (const line of current.lines) line.visible = wireframe;
  }, [wireframe, ready]);

  useEffect(() => {
    const current = state.current;
    if (!ready || !current) return;
    if (grid && !current.grid) {
      const size = Math.max(current.radius * 4, 1), helper = new GridHelper(size, 20, 0x8a8fa8, 0x8a8fa8);
      helper.material.transparent = true; helper.material.opacity = .35; helper.position.set(current.center.x, current.box.min.y, current.center.z);
      current.root.parent.add(helper); current.grid = helper;
    }
    if (current.grid) current.grid.visible = grid;
  }, [grid, ready]);

  // The rig's bones as the mocap card draws them (src/mocap-scene.mjs), always in front of the body, as Blender's bone
  // overlay with In Front on: a skeleton inside the mesh would otherwise be hidden. The pose is still, so it is placed once.
  useEffect(() => {
    const current = state.current;
    if (!ready || !current || !hasBones) return;
    if (skeleton && !current.skeleton) {
      const figure = stickFigure(current.bones, mocapBounds(current.root, { bones: current.bones }).height);
      figure.sticks.renderOrder = 998; figure.joints.renderOrder = 999;
      for (const mesh of [figure.sticks, figure.joints]) Object.assign(mesh.material, { depthTest: false, depthWrite: false, transparent: true, opacity: .95 });
      current.root.parent.add(figure.group); current.skeleton = figure;
    }
    if (current.skeleton) current.skeleton.group.visible = skeleton;
  }, [skeleton, ready, hasBones]);

  useEffect(() => { const current = state.current; if (ready && current) current.project(ortho); }, [ortho, ready]);
  useEffect(() => { const current = state.current; if (ready && current) Object.assign(current.controls, { autoRotate: spin, autoRotateSpeed: 2 }); }, [spin, ready]);

  const look = key => state.current?.look(new Vector3(...views[key]), true);
  // Blender's numpad keys: 1 front, 3 right, 7 top (Ctrl for the opposite side), 5 perspective/orthographic.
  const keys = event => {
    const key = event.code.replace(/^Numpad/, '').replace(/^Digit/, ''), back = event.ctrlKey || event.metaKey;
    if (key === '1') look(back ? 'back' : 'front'); else if (key === '3') look(back ? 'left' : 'right'); else if (key === '7') look('top');
    else if (key === '5') setOrtho(value => !value); else return;
    event.preventDefault();
  };
  return <div className="model-inspector" tabIndex={-1} onKeyDown={keys}>
    <div ref={mount} className="model-inspector-view"/>
    {(ready || tools) && <div className="model-inspector-tools" role="toolbar" aria-label={t('Viewer tools')}>
      {tools}{ready && <>
      <div className="model-inspector-group" role="radiogroup" aria-label={t('Camera')}>
        {[[false, t('Perspective')], [true, t('Orthographic')]].map(([value, label]) => <button key={String(value)} type="button" role="radio" aria-checked={ortho === value} onClick={() => setOrtho(value)}>{label}</button>)}
      </div>
      <div className="model-inspector-group" aria-label={t('Views')}>
        {Object.keys(views).map(key => <button key={key} type="button" onClick={() => look(key)}>{t(viewLabels[key])}</button>)}
      </div>
      <div className="model-inspector-group" role="radiogroup" aria-label={t('Shading')}>
        {shadings.map(key => <button key={key} type="button" role="radio" aria-checked={shading === key} onClick={() => setShading(key)}>{t(shadingLabels[key])}</button>)}
      </div>
      <div className="model-inspector-group">
        <button type="button" aria-pressed={wireframe} onClick={() => setWireframe(value => !value)}>{t('Wireframe')}</button>
        <button type="button" aria-pressed={grid} onClick={() => setGrid(value => !value)}>{t('Grid')}</button>
        <button type="button" aria-pressed={spin} onClick={() => setSpin(value => !value)}>{t('Turntable')}</button>
        {hasBones && <button type="button" aria-pressed={skeleton} onClick={() => setSkeleton(value => !value)}>{t('Skeleton')}</button>}
      </div></>}
    </div>}
  </div>;
}
