import React, { Suspense, lazy, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { useCanvasImage } from './canvas-image-hooks.jsx';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { NodeFeedback } from './InteractionFeedback.jsx';
import { keepDialogFocus, restoreDialogFocus } from './dialog-focus.mjs';
import { Port } from './port.jsx';
import { meshStats, modelInfo, modelScene, wireframeView } from './model-info.mjs';
import { t } from './i18n.mjs';
import { glbRigged, knownRigged, motionOptions, motionView } from './model-motion.mjs';
import { loadViewer } from './model-upload.mjs';
import { ModelInspector } from './ModelInspector.jsx';
import { ViewerBoundary } from './viewer-boundary.mjs';
import './model-node.css';

// Pictures of each card's last angle in this browser, so a card zoomed out shows the side it was turned to even before
// (or without, for viewers) the board saves a new poster.
const shots = new Map();
// Tripo's quad models come as FBX, which model-viewer can't open: each browser converts one to a GLB for viewing, once per
// session (src/model-convert.mjs, three.js FBXLoader). The FBX itself stays the download, so its quads survive.
const fbxPreviews = new Map();
export const modelFormat = data => /\.fbx$/i.test(data.asset || '') ? 'fbx' : 'glb';
// A mocap result plays its FBX in a three.js view (src/MocapViewer.jsx), fetched only when a board shows one.
export const isAnimatedModel = data => data?.animated === true && modelFormat(data) === 'fbx';
// A model moves in two ways, and the card offers both in one switch (none when there is no choice, only Play/Pause for a
// file that moves). The takes inside its own file: any number, whatever made it (an uploaded FBX or GLB, a Meshy Animate
// result), read from the file once it loads. And clips kept as files of their own beside it (`data.clips`, the walking and
// running clips Meshy makes with a rig). model-viewer plays one on a loop (`autoplay`, `animation-name`,
// https://modelviewer.dev/docs/#entrydocs-animation, read 2026-12-04); React 19 sets a custom element's properties, and
// `autoplay` is a boolean one: it must get true, since '' reads as off. The choice is this viewer's own; downloads follow
// the file shown, while the card's links and Meshy tasks stay its own file's.

// A few short names fit as buttons over the model; more, or longer ones, go in a menu.
function MotionSwitch({ options, value, onChange }) {
  const stop = event => event.stopPropagation();
  if (options.length > 4 || options.reduce((total, option) => total + option.label.length, 0) > 26) return <label className="model-clips model-clips-menu nodrag nopan" onPointerDown={stop}>
    <select aria-label={t('Animation')} value={value} onChange={event => onChange(event.target.value)}>{options.map(option => <option key={option.id} value={option.id} title={option.title}>{option.label}</option>)}</select>
  </label>;
  return <div className="model-clips nodrag nopan" role="radiogroup" aria-label={t('Animation')} onPointerDown={stop}>
    {options.map(option => <button key={option.id} type="button" role="radio" aria-checked={value === option.id} title={option.title} onClick={() => onChange(option.id)}>{option.label}</button>)}
  </div>;
}
const MocapViewer = lazy(() => import('./MocapViewer.jsx'));
// disable-zoom leaves the wheel alone (https://modelviewer.dev/docs/#entrydocs-stagingandcameras-attributes-disable-zoom, read 2026-11-14). Forward past React Flow's nowheel area
// to its pane, so the same scroll/zoom gesture keeps working over a card as everywhere else on the canvas.
function useCanvasWheel(area, modal) {
  useEffect(() => {
    const element = area.current;
    if (modal || !element) return;
    const wheel = event => {
      if (event.target.closest?.('.model-info')) return;
      const pane = event.currentTarget.closest('.react-flow')?.querySelector('.react-flow__pane');
      if (!pane) return;
      event.preventDefault(); event.stopPropagation();
      pane.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: event.deltaX, deltaY: event.deltaY, deltaZ: event.deltaZ, deltaMode: event.deltaMode, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, clientX: event.clientX, clientY: event.clientY }));
    };
    element.addEventListener('wheel', wheel, { passive: false }); return () => element.removeEventListener('wheel', wheel);
  }, [modal]);
}
function previewSource(asset, assetUrl) {
  if (!/\.fbx$/i.test(asset)) return Promise.resolve(assetUrl(asset));
  let preview = fbxPreviews.get(asset);
  if (!preview) {
    preview = (async () => {
      const response = await fetch(assetUrl(asset));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const [{ convertModel }, blob] = await Promise.all([import('./model-convert.mjs'), response.blob()]);
      return URL.createObjectURL(await convertModel(new File([blob], 'model.fbx'), new Map()));
    })();
    fbxPreviews.set(asset, preview);
    preview.catch(() => fbxPreviews.delete(asset));
  }
  return preview;
}

function ModelViewer({ data, assetUrl, viewer, onReady, onError, modal = false, orbit, onView, motion, children }) {
  const [ready, setReady] = useState(false), [src, setSrc] = useState(null), area = useRef(null), viewChanged = useRef(onView), fbx = modelFormat(data) === 'fbx';
  viewChanged.current = onView;
  useEffect(() => { let live = true; loadViewer().then(() => { if (live) setReady(true); }).catch(() => { if (live) onError(t('Could not load the 3D viewer. Reload and try again.')); }); return () => { live = false; }; }, []);
  useEffect(() => {
    let live = true; setSrc(null);
    previewSource(data.asset, assetUrl).then(url => { if (live) setSrc(url); }).catch(() => { if (live) onError(t('Could not convert this FBX for viewing. Download the FBX to inspect it.')); });
    return () => { live = false; };
  }, [data.asset]);
  useEffect(() => {
    const element = viewer.current;
    if (!ready || !src || !element) return;
    const loaded = () => onReady(element), failed = () => { onReady(false); onError(fbx ? t('Could not display this 3D model. Download the FBX to inspect it.') : t('Could not display this 3D model. Download the GLB to inspect it.')); };
    element.addEventListener('load', loaded); element.addEventListener('error', failed);
    if (element.loaded) loaded();
    return () => { element.removeEventListener('load', loaded); element.removeEventListener('error', failed); onReady(false); };
  }, [ready, src]);
  // A turn ends once the camera has been still for a moment (inertia included); only people's own turns count, not the
  // camera following a teammate's saved angle.
  useEffect(() => {
    const element = viewer.current;
    if (!ready || !src || !element || modal) return;
    let timer;
    const changed = event => { if (event.detail?.source !== 'user-interaction') return; clearTimeout(timer); timer = setTimeout(() => viewChanged.current?.(element), 700); };
    element.addEventListener('camera-change', changed);
    return () => { clearTimeout(timer); element.removeEventListener('camera-change', changed); };
  }, [ready, src, modal]);
  useCanvasWheel(area, modal);
  return <div ref={area} className="model-viewer-area nodrag nowheel nopan" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    {ready && src ? <model-viewer ref={viewer} src={src} poster={data.poster ? assetUrl(data.poster) : undefined} alt={data.name} camera-controls="" disable-zoom={modal ? undefined : ''} camera-orbit={orbit || data.view?.orbit} camera-target={data.view?.target} loading="lazy" interaction-prompt="none" autoplay={!!motion || undefined} animation-name={motion?.take}/> : data.poster ? <img src={assetUrl(data.poster)} alt={data.name} loading="lazy" draggable="false"/> : <span>{t('Loading 3D viewer…')}</span>}
    {children}
  </div>;
}

// The stored file downloads as it is; the other format is made in this browser from it (src/fbx-export.mjs for FBX, the
// viewer's FBX → GLB preview for GLB), so a quad FBX from Tripo keeps its quads and any GLB can go to Unity as FBX.
function saveFile(url, name) {
  const link = document.createElement('a');
  link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
}
async function convertedModel(data, assetUrl, format) {
  if (format === 'glb') return previewSource(data.asset, assetUrl);
  const response = await fetch(assetUrl(data.asset));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const [{ glbToFbx }, bytes] = await Promise.all([import('./fbx-export.mjs'), response.arrayBuffer()]);
  return URL.createObjectURL(new Blob([await glbToFbx(bytes, { name: data.name })], { type: 'application/octet-stream' }));
}
function ModelDownload({ data, assetUrl, format, modal, Icon, setError }) {
  const [busy, setBusy] = useState(false), label = format === 'fbx' ? t('Download FBX') : t('Download GLB'), name = `${data.name}.${format}`;
  // Meshy's own FBX of a rig or clip keeps its skin and animation, which the browser's FBX export would drop.
  if (format === 'fbx' && data.fbx) return <a className="model-download" href={assetUrl(data.fbx)} download={name} title={label} aria-label={label}><Icon name="download" size={14}/>{modal ? label : 'FBX'}</a>;
  if (modelFormat(data) === format) return <a className="model-download" href={assetUrl(data.asset)} download={name} title={label} aria-label={label}><Icon name="download" size={14}/>{modal ? label : format.toUpperCase()}</a>;
  const convert = async () => {
    setBusy(true); setError('');
    try { const url = await convertedModel(data, assetUrl, format); saveFile(url, name); if (format === 'fbx') setTimeout(() => URL.revokeObjectURL(url), 60000); }
    catch (cause) { console.error('Could not convert the model:', cause); setError(format === 'fbx' ? t('Could not make an FBX from this model. Download the GLB instead.') : t('Could not make a GLB from this model. Download the FBX instead.')); }
    finally { setBusy(false); }
  };
  return <button className="model-download" type="button" title={busy ? t('Converting…') : label} aria-label={busy ? t('Converting…') : label} aria-busy={busy || undefined} disabled={busy} onClick={convert}><Icon name="download" size={14}/>{busy ? t('Converting…') : modal ? label : format.toUpperCase()}</button>;
}

// OBJ, STL, USDZ, 3MF and Blend come from Meshy's Convert through the Worker (cloud/meshy-tools.mjs), at 1 credit each.
const meshyFormats = ['obj', 'stl', 'usdz', '3mf', 'blend'];
function MeshyFormats({ convert, modal, Icon }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const choose = async format => {
    if (!format) return;
    setBusy(true); setError('');
    try { await convert(format); } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  // The label is drawn like the download links next to it; a transparent select over it keeps the system menu and keyboard.
  const label = busy ? t('Converting…') : modal ? t('Download as another format') : t('More');
  return <><span className="model-download model-convert"><span aria-hidden="true">{label}</span><Icon name="chevron" size={10}/>
    <select aria-label={t('Download as another format')} title={t('Converted by Meshy, $0.02 a file')} value="" disabled={busy} onChange={event => choose(event.target.value)}>
      <option value="">{label}</option>{meshyFormats.map(format => <option key={format} value={format}>{format === 'blend' ? 'Blend' : format.toUpperCase()}</option>)}
    </select></span>{error && <div className="node-error" role="alert">{t(error)}</div>}</>;
}

function ModelActions({ data, assetUrl, viewer, loaded, readOnly, save, open, Icon, info, infoId, toggleInfo, wireframe, toggleWireframe, canWireframe, infoButton, modal, convert, moving }) {
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const capture = async () => {
    setSaving(true); setError('');
    try { const blob = await viewer.current.toBlob({ mimeType: 'image/png' }); if (!blob) throw new Error(); await save(blob); }
    catch { setError(t('Could not save this view. Try again.')); }
    finally { setSaving(false); }
  };
  const [playing, setPlaying] = useState(true), playLabel = playing ? t('Pause') : t('Play');
  const play = () => { const element = viewer.current; if (!element) return; if (playing) element.pause?.(); else element.play?.(); setPlaying(!playing); };
  return <><div className="model-actions nodrag nopan">
    {moving && <button type="button" aria-pressed={playing} aria-label={playLabel} title={playLabel} disabled={!loaded} onClick={play}><Icon name={playing ? 'pause' : 'play'} size={14}/>{modal && playLabel}</button>}
    {['glb', 'fbx'].map(format => <ModelDownload key={format} data={data} assetUrl={assetUrl} format={format} modal={modal} Icon={Icon} setError={setError}/>)}
    {convert && <MeshyFormats convert={convert} modal={modal} Icon={Icon}/>}
    <button className="model-tools-start" type="button" aria-label={saving ? t('Saving…') : t('Save view as image')} disabled={!loaded || readOnly || saving} onClick={capture}><Icon name="image" size={14}/>{modal && (saving ? t('Saving…') : t('Save view as image'))}</button>
    <button ref={infoButton} type="button" aria-label={t('Model information')} aria-expanded={info} aria-controls={infoId} onClick={toggleInfo}><Icon name="info" size={14}/>{modal && t('Info')}</button>
    {canWireframe && <button type="button" aria-pressed={wireframe} onClick={toggleWireframe}>{t('Wireframe')}</button>}
    {open && <button type="button" aria-label={t('View fullscreen')} onClick={open}><Icon name="expand" size={14}/></button>}
  </div>{error && <div className="node-error" role="alert">{error}</div>}</>;
}

function ModelSource({ nodeId, name }) {
  // An image for generated and retopologized models, a video for a mocap take.
  const canvas = useCanvas(), exists = useCanvasValue(state => state.imageIds.has(nodeId) || !!state.videoIds?.has(nodeId));
  return exists ? <button type="button" onClick={() => canvas.focusModelSource(nodeId)}>{name}</button> : name;
}

function ModelInfo({ node, run, stats, id }) {
  return <aside id={id} className="model-info nodrag nopan nowheel" aria-label={t('Model information')} onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}>
    <dl>{modelInfo(node, run, { stats }).map(row => <div key={row.key}><dt>{row.label}</dt><dd>{row.nodeId ? <ModelSource nodeId={row.nodeId} name={row.value}/> : row.value}{row.note && <small>{row.note}</small>}</dd></div>)}</dl>
  </aside>;
}

// The mocap card: the FBX's take looping in 3D (a stick figure when it holds bones only), AIMoCap's preview MP4 behind a
// Video toggle, and the FBX and MP4 as downloads. Neither the GLB conversion nor saved views apply to an animated rig.
// Without a working 3D view (no WebGL, a lost context, an unreadable FBX) the card plays the preview instead, or shows
// its poster; a line of text appears only when neither can be shown.
function MocapContent({ node, assetUrl, open, Icon, modal = false }) {
  const data = node.data, area = useRef(null), infoButton = useRef(null), infoId = useId();
  const [playing, setPlaying] = useState(true), [video, setVideo] = useState(false), [info, setInfo] = useState(false), [rig, setRig] = useState(null);
  const [broken, setBroken] = useState(null), [previewFailed, setPreviewFailed] = useState(false);
  const run = useCanvasValue(state => state.runById.get(data.runId));
  useCanvasWheel(area, modal);
  useEffect(() => {
    if (!info || modal) return;
    const escape = event => { if (event.key === 'Escape' && !event.target.closest?.('.board-modal')) { event.stopPropagation(); setInfo(false); infoButton.current?.focus(); } };
    document.addEventListener('keydown', escape, true); return () => document.removeEventListener('keydown', escape, true);
  }, [info, modal]);
  const fallback = !!broken, canVideo = !!data.preview && !previewFailed, showVideo = canVideo && (video || fallback);
  const poster = data.poster ? <img src={assetUrl(data.poster)} alt={data.name} loading="lazy" draggable="false"/> : !fallback && <span>{t('Loading 3D viewer…')}</span>;
  const error = fallback && !canVideo ? broken === 'load' ? t('Could not display this animation. Download the FBX to inspect it.') : t('3D preview unavailable in this browser')
    : video && previewFailed ? t('Could not play the preview video. Download the MP4 to inspect it.') : '';
  const panel = info && <ModelInfo node={node} run={run} stats={rig} id={infoId}/>, label = playing ? t('Pause') : t('Play');
  return <>
    <div className={`model-content${info ? ' has-info' : ''}`}>
      <div ref={area} className="model-viewer-area mocap-area nodrag nowheel nopan" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
        {showVideo && <video className="mocap-preview" src={assetUrl(data.preview)} poster={data.poster ? assetUrl(data.poster) : undefined} autoPlay loop muted playsInline onError={() => setPreviewFailed(true)}/>}
        {/* The poster stays under the transparent view until the FBX has loaded and been framed, and stands in for it when it fails. */}
        {(!rig || fallback) && !showVideo && poster}
        {!fallback && <ViewerBoundary onFail={() => setBroken('webgl')}><Suspense fallback={null}><MocapViewer url={assetUrl(data.asset)} playing={playing} hidden={showVideo} modal={modal} onReady={setRig} onFail={setBroken}/></Suspense></ViewerBoundary>}
        {!modal && panel}
      </div>
      {modal && panel}
    </div>
    <div className="model-actions nodrag nopan">
      {!fallback && <button type="button" aria-pressed={playing} aria-label={label} title={label} disabled={showVideo || rig?.animated === false} onClick={() => setPlaying(value => !value)}><Icon name={playing ? 'pause' : 'play'} size={14}/>{modal && label}</button>}
      {!fallback && data.preview && <button type="button" aria-pressed={video} onClick={() => setVideo(value => !value)}>{t('Video')}</button>}
      <a className="model-download" href={assetUrl(data.asset)} download={`${data.name}.fbx`} title={t('Download FBX')} aria-label={t('Download FBX')}><Icon name="download" size={14}/>{modal ? t('Download FBX') : 'FBX'}</a>
      {data.preview && <a className="model-download" href={assetUrl(data.preview)} download={`${data.name}.mp4`} title={t('Download MP4')} aria-label={t('Download MP4')}><Icon name="download" size={14}/>{modal ? t('Download MP4') : 'MP4'}</a>}
      <button ref={infoButton} className="model-tools-start" type="button" aria-label={t('Model information')} aria-expanded={info} aria-controls={infoId} onClick={() => setInfo(value => !value)}><Icon name="info" size={14}/>{modal && t('Info')}</button>
      {open && <button type="button" aria-label={t('View fullscreen')} onClick={open}><Icon name="expand" size={14}/></button>}
    </div>
    {error && <div className="node-error" role="alert">{error}</div>}
  </>;
}

function ModelContent({ node, assetUrl, viewer, readOnly, save, open, Icon, modal = false, orbit, setView }) {
  if (isAnimatedModel(node.data)) return <MocapContent node={node} assetUrl={assetUrl} open={open} Icon={Icon} modal={modal}/>;
  return <StillModelContent node={node} assetUrl={assetUrl} viewer={viewer} readOnly={readOnly} save={save} open={open} Icon={Icon} modal={modal} orbit={orbit} setView={setView}/>;
}

function StillModelContent({ node, assetUrl, viewer, readOnly, save, open, Icon, modal = false, orbit, setView }) {
  const [loaded, setLoaded] = useState(false), [error, setError] = useState(''), [info, setInfo] = useState(false);
  // A file that moves starts moving; a rig starts in its pose.
  const [choice, setChoice] = useState(null), [takes, setTakes] = useState([]);
  const options = motionOptions(node.data, takes), option = options.find(item => item.id === (choice || (takes.length ? 'take:0' : 'pose'))) || options[0];
  const shown = motionView(node.data, option), moving = option.id !== 'pose', base = !option.clip;
  const motion = moving ? { take: option.take } : null, switcher = options.length > 1 ? <MotionSwitch options={options} value={option.id} onChange={setChoice}/> : null;
  const readTakes = names => { const list = [...(names || [])].map(String).slice(0, 64); setTakes(current => current.join('\n') === list.join('\n') ? current : list); };
  const [scene, setScene] = useState(null), [stats, setStats] = useState(null), [wireframe, setWireframe] = useState(false);
  const restore = useRef(null), infoButton = useRef(null), infoId = useId();
  const run = useCanvasValue(state => state.runById.get(node.data.runId)), canvas = useCanvas(), meshy = useCanvasValue(state => !!state.model3dMeshy && !!state.model3dReady);
  const convert = meshy && canvas?.convertModel && !readOnly && shown === node.data ? format => canvas.convertModel(node.id, format) : undefined;
  const reset = () => { restore.current?.(); restore.current = null; setWireframe(false); };
  const inspected = element => {
    reset(); setLoaded(!!element); setError('');
    if (element && base) readTakes(element.availableAnimations);
    const next = element ? modelScene(element) : null;
    setScene(next); setStats(next ? meshStats(next, element.getDimensions?.()) : null);
  };
  useEffect(() => () => { restore.current?.(); restore.current = null; }, []);
  // The large viewer is the three.js inspector; it needs the GLB itself (a stored FBX is converted, as for the card).
  const [inspectSrc, setInspectSrc] = useState(null);
  useEffect(() => {
    if (!modal) return;
    let live = true; setInspectSrc(null);
    previewSource(node.data.asset, assetUrl).then(url => { if (live) setInspectSrc(url); }).catch(() => { if (live) setError(t('Could not convert this FBX for viewing. Download the FBX to inspect it.')); });
    return () => { live = false; };
  }, [modal, node.data.asset]);
  // The inspector shows a still mesh, so anything that moves plays in the model viewer even full screen.
  const inspect = modal && !moving;
  const inspectedThree = api => {
    viewer.current = api; setLoaded(true); setError(''); setScene(null); readTakes(api.animations);
    setStats(meshStats({ model: api.root }, api.dimensions));
  };
  // The viewer starts afresh between still and moving (model-viewer keeps playing once it has started, so the pose needs a
  // clean load); another take of the same file starts playing even if the last one was paused.
  useEffect(() => { if (moving && loaded) viewer.current?.play?.(); }, [option.id]);
  useEffect(() => {
    if (!info || modal) return;
    const escape = event => { if (event.key === 'Escape' && !event.target.closest?.('.board-modal')) { event.stopPropagation(); setInfo(false); infoButton.current?.focus(); } };
    document.addEventListener('keydown', escape, true); return () => document.removeEventListener('keydown', escape, true);
  }, [info, modal]);
  const toggleWireframe = () => {
    if (wireframe) reset();
    else try { restore.current = wireframeView(scene, '#151821'); setWireframe(true); }
    catch { setScene(null); }
  };
  // A turned card keeps its angle: remembered here at once, then saved with a poster at that angle. A wireframe angle
  // never becomes the poster.
  const wireframeOn = useRef(false); wireframeOn.current = wireframe;
  const turned = async element => {
    const view = { orbit: element.getCameraOrbit().toString(), target: element.getCameraTarget().toString() };
    let blob = null;
    if (!wireframeOn.current) try { blob = await element.toBlob({ mimeType: 'image/webp' }); } catch {}
    if (blob) { const previous = shots.get(node.id); shots.set(node.id, URL.createObjectURL(blob)); if (previous) URL.revokeObjectURL(previous); }
    if (!readOnly) setView?.(node.id, view, blob);
  };
  const panel = info && <ModelInfo node={node} run={run} stats={stats} id={infoId}/>;
  return <>
    <div className={`model-content${info ? ' has-info' : ''}`}>
      {inspect ? <div className="model-viewer-area">{inspectSrc && <ViewerBoundary key={inspectSrc} onFail={() => setError(modelFormat(node.data) === 'fbx' ? t('Could not display this 3D model. Download the FBX to inspect it.') : t('Could not display this 3D model. Download the GLB to inspect it.'))}><ModelInspector src={inspectSrc} orbit={orbit || node.data.view?.orbit} onReady={inspectedThree} onError={setError} tools={switcher}/></ViewerBoundary>}{!inspectSrc && switcher}</div>
        : <ModelViewer key={`${shown.asset}:${moving}`} data={shown} assetUrl={assetUrl} viewer={viewer} onReady={inspected} onError={setError} modal={modal} orbit={orbit} onView={modal ? undefined : turned} motion={motion}>{switcher}{!modal && panel}</ModelViewer>}
      {modal && panel}
    </div>
    <ModelActions key={option.id} data={shown} assetUrl={assetUrl} viewer={viewer} loaded={loaded} readOnly={readOnly} save={save} open={open} Icon={Icon} info={info} infoId={infoId} toggleInfo={() => setInfo(value => !value)} wireframe={wireframe} canWireframe={!!scene} toggleWireframe={toggleWireframe} infoButton={infoButton} modal={modal} convert={convert} moving={moving}/>
    {error && <div className="node-error" role="alert">{error}</div>}
  </>;
}

// `Icon` is always passed: the cube placeholder shows while a poster loads at every zoom (an undefined Icon here blanked the
// whole page on zooming out). Only the expand button depends on full detail.
function ModelPoster({ id, data, assetUrl, canvas, Icon, expandable, onContextMenu }) {
  const image = useCanvasImage(data.poster ? assetUrl(data.poster) : '', { small: true, create: !!data.poster }), src = shots.get(id) || image.src;
  if (data.collapsed) return <article onContextMenu={onContextMenu} data-feel-node={id} className="collapsed-node collapsed-node-image-card lod-node"><Port type="target" connectable={false}/><Port type="source" label={t('Connect to a Retopology node')}/>{src ? <img src={src} alt={data.name} draggable="false"/> : <span className="model-placeholder" aria-hidden="true"><Icon name="cube" size={32}/></span>}{expandable && <button className="collapsed-node-expand nodrag" type="button" aria-label={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}</article>;
  return <article onContextMenu={onContextMenu} data-feel-node={id} className="node-card model-node lod-node"><Port type="target" connectable={false}/><Port type="source" label={t('Connect to a Retopology node')}/><header>{t('3D model')}</header><div className="model-viewer-area">{src ? <img src={src} alt="" draggable="false"/> : <span className="model-placeholder" aria-hidden="true"><Icon name="cube" size={48}/></span>}</div><div className="model-actions"/></article>;
}

// Each GLB is read for a skeleton once per tab (src/model-motion.mjs); Meshy's own rigs need no read.
// The answer is kept, so a card zoomed out and back in shows its bone at once.
const rigChecks = new Map(), rigFound = new Map();
function useRigged(data, assetUrl) {
  const known = knownRigged(data), url = !known && data.asset && modelFormat(data) === 'glb' ? assetUrl(data.asset) : '';
  const [, setChecked] = useState(0);
  useEffect(() => {
    if (!url || rigFound.has(url)) return;
    let live = true;
    if (!rigChecks.has(url)) rigChecks.set(url, glbRigged(url).catch(() => false).then(value => { rigFound.set(url, value); }));
    rigChecks.get(url).then(() => { if (live) setChecked(count => count + 1); });
    return () => { live = false; };
  }, [url]);
  return known || (!!url && rigFound.get(url) === true);
}

export function ModelNode({ id, data, assetUrl, Icon }) {
  const detail = useDetail(id), canvas = useCanvas(), viewer = useRef(null);
  const readOnly = useCanvasValue(state => state.readOnly), full = detail === 'full' && !data.collapsed;
  const rigged = useRigged(full && !isAnimatedModel(data) ? data : {}, assetUrl);
  if (!full) return <NodeContextMenu id={id} type="model" actions={canvas}><ModelPoster id={id} data={data} assetUrl={assetUrl} canvas={canvas} Icon={Icon} expandable={detail === 'full'}/></NodeContextMenu>;
  return <NodeFeedback id={id}><NodeContextMenu id={id} type="model" actions={canvas}><article className="node-card model-node">
    {/* Only a model a run made has a link coming in (canvasView lists the same handle); an uploaded one shows no input dot. */}{data.runId && <Handle type="target" position={Position.Left} isConnectable={false}/>}<Handle type="source" position={Position.Right} aria-label={t('Connect to a Retopology node')}/><header className="node-drag">{rigged ? <span className="model-rig-mark" data-tooltip={t('Rigged')} aria-label={t('Rigged')} role="img"><Icon name="bone" size={16}/></span> : <Icon name={isAnimatedModel(data) ? 'mocap' : 'cube'} size={16}/>}<span className="model-name">{data.name}</span></header>
    <ModelContent node={{ id, data }} assetUrl={assetUrl} viewer={viewer} readOnly={readOnly} save={blob => canvas.saveModelView(id, blob)} open={() => canvas.openModel(id, viewer.current?.getCameraOrbit?.().toString())} Icon={Icon} setView={canvas.turnModel}/>
  </article></NodeContextMenu></NodeFeedback>;
}

export function ModelDialog({ node, orbit, assetUrl, onClose, save, readOnly, Icon }) {
  const viewer = useRef(null), heading = useRef(null);
  useEffect(() => { const previous = document.activeElement; heading.current?.focus(); return () => restoreDialogFocus(previous); }, []);
  return createPortal(<div className="board-modal model-modal" role="dialog" aria-modal="true" aria-label={t('3D model')} onKeyDown={event => { keepDialogFocus(event); event.stopPropagation(); if (event.key === 'Escape') onClose(); }} onCopy={event => event.stopPropagation()} onPaste={event => event.stopPropagation()}>
    <div className="model-dialog"><header><h2 ref={heading} tabIndex={-1}>{node.data.name}</h2><button type="button" aria-label={t('Close')} onClick={onClose}>×</button></header>
      <ModelContent node={node} assetUrl={assetUrl} viewer={viewer} readOnly={readOnly} save={blob => save(node.id, blob)} Icon={Icon} modal orbit={orbit}/>
    </div>
  </div>, document.body);
}
