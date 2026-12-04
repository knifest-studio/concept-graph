import React, { useEffect, useRef } from 'react';
import { AnimationMixer, Clock, DirectionalLight, GridHelper, HemisphereLight, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { frameDistance, mocapBones, mocapBounds, mocapClip, mocapMeshes, stickFigure } from './mocap-scene.mjs';
import { t } from './i18n.mjs';

// A mocap card's player, loaded only when a board shows an animated FBX (ModelNode.jsx). model-viewer plays glTF only, so
// this is a small three.js view: FBXLoader, an AnimationMixer looping the take, a floor grid, and orbit by drag.
// https://threejs.org/docs/#examples/en/loaders/FBXLoader, https://threejs.org/docs/#api/en/animation/AnimationMixer (read 2026-12-04).
const fov = 35, files = new Map(), keptFiles = 4;
// One download per file and session: cards that scroll back into view, the Video toggle and Open parse it again.
function fbxBytes(url) {
  if (!files.has(url)) {
    const bytes = fetch(url).then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.arrayBuffer(); });
    files.set(url, bytes); bytes.catch(() => files.delete(url));
    while (files.size > keptFiles) files.delete(files.keys().next().value);
  }
  return files.get(url);
}

export default function MocapViewer({ url, playing, hidden, modal = false, onReady, onError }) {
  const mount = useRef(null), state = useRef({ playing, hidden });
  state.current.playing = playing; state.current.hidden = hidden;
  useEffect(() => {
    const element = mount.current;
    if (!element) return;
    let live = true, frame = 0, mixer, rig, controls;
    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.outputColorSpace = SRGBColorSpace;
    element.appendChild(renderer.domElement);
    const scene = new Scene(), camera = new PerspectiveCamera(fov, 1, .01, 1000), clock = new Clock();
    scene.add(new HemisphereLight(0xffffff, 0x6b6f80, 2.2));
    const sun = new DirectionalLight(0xffffff, 1.6); sun.position.set(1, 2, 1.5); scene.add(sun);
    const render = () => renderer.render(scene, camera);
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) return;
      renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); render();
    };
    const observer = new ResizeObserver(resize); observer.observe(element);
    // Frames run while the take plays or the camera eases; a paused, still card draws only when it changes.
    const tick = () => {
      frame = 0;
      const { playing, hidden } = state.current, delta = clock.getDelta();
      if (hidden) return;
      if (playing && mixer) { mixer.update(delta); rig?.update(); }
      const moving = controls?.update();
      render();
      if ((playing && mixer) || moving) frame = requestAnimationFrame(tick);
    };
    const wake = () => { if (!frame && live) { clock.getDelta(); frame = requestAnimationFrame(tick); } };
    state.current.wake = wake;
    fbxBytes(url).then(bytes => {
      if (!live) return;
      const root = new FBXLoader().parse(bytes, '');
      // A skinned body's bounds are its bind pose; a take that walks away from it would otherwise be culled mid-stride.
      root.traverse(item => { if (item.isSkinnedMesh) item.frustumCulled = false; });
      scene.add(root);
      const clip = mocapClip(root.animations);
      if (clip) { mixer = new AnimationMixer(root); mixer.clipAction(clip).play(); }
      const meshes = mocapMeshes(root), bones = mocapBones(root), bounds = mocapBounds(root, { mixer, clip, bones });
      // A skeleton-only FBX would draw nothing; its bones become a stick figure. A rig with a body draws the body.
      if (!meshes.length && bones.length) { rig = stickFigure(bones, bounds.height); scene.add(rig.group); }
      const grid = new GridHelper(Math.max(bounds.height * 3, bounds.radius * 3), 12, 0x8a8fa8, 0x8a8fa8);
      grid.material.transparent = true; grid.material.opacity = .35; grid.position.set(bounds.center.x, bounds.floor, bounds.center.z); scene.add(grid);
      camera.near = bounds.radius / 100; camera.far = bounds.radius * 100;
      const direction = new Vector3(.55, .3, 1).normalize();
      camera.position.copy(bounds.center).addScaledVector(direction, frameDistance(bounds.radius, fov, camera.aspect || 1));
      camera.lookAt(bounds.center); camera.updateProjectionMatrix();
      controls = new OrbitControls(camera, renderer.domElement);
      Object.assign(controls, { enableDamping: true, enableZoom: modal, enablePan: modal });
      controls.target.copy(bounds.center); controls.update();
      controls.addEventListener('change', wake); controls.addEventListener('start', wake);
      resize(); wake();
      onReady?.({ bones: bones.length, meshes: meshes.length, duration: clip?.duration || 0, animated: !!clip });
    }).catch(cause => { if (live) { console.error('Could not show the mocap FBX:', cause); onError?.(t('Could not display this animation. Download the FBX to inspect it.')); } });
    return () => {
      live = false; cancelAnimationFrame(frame); observer.disconnect(); controls?.dispose(); mixer?.stopAllAction(); rig?.dispose();
      scene.traverse(item => { item.geometry?.dispose?.(); for (const material of [item.material].flat()) material?.dispose?.(); });
      renderer.dispose(); renderer.domElement.remove(); state.current.wake = null;
    };
  }, [url, modal]);
  // Play, pause and coming back from the preview video start the loop again.
  useEffect(() => { if (!hidden) state.current.wake?.(); }, [playing, hidden]);
  return <div ref={mount} className="mocap-viewer" hidden={hidden || undefined}/>;
}
