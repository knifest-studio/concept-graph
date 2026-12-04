import React, { useEffect, useRef } from 'react';
import { AnimationMixer, Clock, DirectionalLight, GridHelper, HemisphereLight, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { frameDistance, frameLoop, mocapBones, mocapBounds, mocapClip, mocapMeshes, stickFigure, webglRenderer } from './mocap-scene.mjs';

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

export default function MocapViewer({ url, playing, hidden, modal = false, onReady, onFail }) {
  const mount = useRef(null), state = useRef({ playing, hidden });
  state.current.playing = playing; state.current.hidden = hidden;
  useEffect(() => {
    const element = mount.current;
    if (!element) return;
    // WebGL can be off, blocklisted or out of contexts: the card then falls back to the preview video or its poster,
    // and nothing here may throw into React, which would unmount the whole board.
    const made = webglRenderer(() => {
      const renderer = new WebGLRenderer({ antialias: true, alpha: true });
      renderer.setClearColor(0x000000, 0); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.outputColorSpace = SRGBColorSpace;
      return renderer;
    });
    if (!made.renderer) { console.warn('The mocap 3D view is unavailable:', made.error); onFail?.('webgl'); return; }
    const renderer = made.renderer;
    let live = true, failed = false, mixer, rig, controls;
    const fail = (reason, cause) => {
      if (failed || !live) return;
      failed = true; loop.stop();
      if (cause) console.warn('The mocap 3D view stopped:', cause);
      onFail?.(reason);
    };
    // A browser with too many contexts drops the oldest; this card then shows its fallback instead of a dead canvas.
    const lost = () => fail('webgl');
    renderer.domElement.addEventListener('webglcontextlost', lost);
    element.appendChild(renderer.domElement);
    const scene = new Scene(), camera = new PerspectiveCamera(fov, 1, .01, 1000), clock = new Clock();
    scene.add(new HemisphereLight(0xffffff, 0x6b6f80, 2.2));
    const sun = new DirectionalLight(0xffffff, 1.6); sun.position.set(1, 2, 1.5); scene.add(sun);
    const render = () => { if (!failed) renderer.render(scene, camera); };
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height || failed) return;
      try { renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); render(); }
      catch (cause) { fail('webgl', cause); }
    };
    const observer = new ResizeObserver(resize); observer.observe(element);
    // Frames run while the take plays or the camera eases; a paused, still card draws only when it changes.
    const loop = frameLoop(() => {
      const { playing, hidden } = state.current, delta = clock.getDelta();
      if (hidden || failed) return false;
      try {
        if (playing && mixer) { mixer.update(delta); rig?.update(); }
        const moving = controls?.update();
        render();
        return (playing && mixer) || moving;
      } catch (cause) { fail('webgl', cause); return false; }
    });
    // Waking from rest skips the time the card stood still, so the take continues instead of jumping ahead.
    const wake = () => { if (!loop.busy && live && !failed) { clock.getDelta(); loop.wake(); } };
    state.current.wake = wake;
    fbxBytes(url).then(bytes => {
      if (!live || failed) return;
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
      resize();
      if (failed) return;
      wake();
      onReady?.({ bones: bones.length, meshes: meshes.length, duration: clip?.duration || 0, animated: !!clip });
    }).catch(cause => fail('load', cause));
    return () => {
      live = false; loop.stop(); observer.disconnect(); state.current.wake = null;
      renderer.domElement.removeEventListener('webglcontextlost', lost);
      // Releasing a lost context can throw in some browsers; a card going away must not take the board with it.
      try {
        controls?.dispose(); mixer?.stopAllAction(); rig?.dispose();
        scene.traverse(item => { item.geometry?.dispose?.(); for (const material of [item.material].flat()) material?.dispose?.(); });
        renderer.dispose();
      } catch (cause) { console.warn('Could not release the mocap 3D view:', cause); }
      renderer.domElement.remove();
    };
  }, [url, modal]);
  // Play, pause and coming back from the preview video start the loop again.
  useEffect(() => { if (!hidden) state.current.wake?.(); }, [playing, hidden]);
  return <div ref={mount} className="mocap-viewer" hidden={hidden || undefined}/>;
}
