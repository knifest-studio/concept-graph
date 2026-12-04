import React, { useLayoutEffect, useRef, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual, nodeStarting } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { lodHandleProps } from './canvas.mjs';
import { Port } from './port.jsx';
import { resolveModel3d, maxMeshyPrompt, model3dCounts, model3dVersions, meshViews, meshPoses, meshyDetails, meshyTextureResolutions, model3dVersionSpecs, modelers, rodinFaceOptions } from './model3d-generation.mjs';
import { formatDuration, runElapsed } from '../timing.mjs';
import { language, plural, t } from './i18n.mjs';
import { FacesField } from './FacesField.jsx';
import './model3d-node.css';

const noImages = [];
const busy = run => ['running', 'queued'].includes(run?.status);
const money = value => value.toFixed(2);
export const modelerLabels = Object.freeze({ tripo: 'Tripo HD', tripoSmart: 'Tripo Smart Mesh', meshy: 'Meshy', meshySmart: 'Meshy Smart', hunyuan: 'Hunyuan', trellis: 'TRELLIS', rodin: 'Rodin' });
// Chips name the service, as people know it from Tripo's and Meshy's own sites; a service with two kinds of model (detailed
// or game-ready low-poly) then shows them under Type, with the names those sites use.
const providerOf = { tripo: 'Tripo', tripoSmart: 'Tripo', meshy: 'Meshy', meshySmart: 'Meshy', hunyuan: 'Hunyuan', trellis: 'TRELLIS', rodin: 'Rodin' };
const typeLabels = { tripo: 'HD Model', tripoSmart: 'Smart Mesh', meshy: 'High Detail', meshySmart: 'Smart Topology' };
// Cheapest first, priced at each model's default settings; on a tie the one that can cost less (no texture) goes first.
const priceAt = (modeler, data) => resolveModel3d({ data: { modeler, ...data } }).callUsd;
const modelerOrder = Object.values(modelers).sort((a, b) => priceAt(a) - priceAt(b) || priceAt(a, { meshTexture: 'none' }) - priceAt(b, { meshTexture: 'none' }));
// Every service lists its types the same way: the detailed model first, then the game-ready low-poly one.
const typeOrder = [modelers.tripo, modelers.tripoSmart, modelers.meshy, modelers.meshySmart];
const typesOf = modeler => typeOrder.includes(modeler) ? typeOrder.filter(key => providerOf[key] === providerOf[modeler]) : [modeler];
// Services in order of the least one of their models can cost (no texture), then of their default price; each chip picks
// that service's first type.
const providerPrice = (modeler, data) => Math.min(...typesOf(modeler).map(key => priceAt(key, data)));
const providerFirst = modelerOrder.filter((key, index) => modelerOrder.findIndex(other => providerOf[other] === providerOf[key]) === index)
  .map(key => typesOf(key)[0]).sort((a, b) => providerPrice(a, { meshTexture: 'none' }) - providerPrice(b, { meshTexture: 'none' }) || providerPrice(a) - providerPrice(b));
// Analytics keep the names the chips had before Smart Mesh, so earlier clicks still group with new ones.
export const modelerAnalytics = Object.freeze({ tripo: 'Tripo', tripoSmart: 'Tripo Smart Mesh', meshy: 'Meshy 7.1', meshySmart: 'Meshy Smart', hunyuan: 'Hunyuan 3D', trellis: 'TRELLIS 2', rodin: 'Rodin' });
// Chip tooltips: what each generator suits. Tripo/Hunyuan/Rodin/TRELLIS notes from 2026 comparisons read 2026-11-14
// (https://www.vitalify.asia/en/blog/ai-image-to-3d-generators-comparison, https://fuser.studio/articles/best-ai-3d-model-generators);
// Smart Mesh from Tripo's model table (https://developers.tripo3d.ai/en/docs/models-and-versions, read 2026-11-27).
const modelerTips = {
  tripo: 'Tripo H3.1: high-detail models with the most faithful faces, hair and skin. Several views of one object can make one model.',
  tripoSmart: 'Tripo Smart Mesh: clean, low-poly topology ready for games. P2 makes quads; P1 is the cheaper low-poly model.',
  meshy: 'Meshy 7.1: detailed models, quads or triangles up to 300,000 faces, A- or T-pose, several views.',
  meshySmart: 'Meshy Smart Topology: cheap low-poly split into parts, triangles only. T2.5 up to 30,000 faces; T2 faster, up to 15,000.',
  hunyuan: 'All-rounder for characters and objects: clean geometry and detailed textures. Faces can look a little stiff.',
  trellis: 'A quick base mesh from a concept image, to refine later. Weak on faces, hair and thin parts; may leave holes.',
  rodin: 'Hard-surface props, weapons, vehicles and stylised characters with PBR materials. Not for photoreal people.',
};
const textureLabels = { none: 'No texture', standard: 'Standard', detailed: 'HD', extreme: '8K' };
const viewLabels = { front: 'Front', left: 'Left side', back: 'Back', right: 'Right side' };
const poseLabels = { 'as-is': 'As drawn', 'a-pose': 'A-pose', 't-pose': 'T-pose' };
const tierLabels = { 'extreme-low': 'Lowest detail', low: 'Low detail', medium: 'Medium detail', high: 'High detail', 'extreme-high': 'Highest detail' };
// Meshy's own API (src/model3d-generation.mjs meshyVersions): Ultra geometry and texture sizes.
const detailLabels = { standard: ['Standard'], '2k': ['Ultra 2K', 'Finer geometry, +$0.10 a model'], '4k': ['Ultra 4K', 'The finest geometry, +$0.10 a model. Without Optimize it can pass the board’s 80 MB limit.'] };
const meshyTextureLabels = { none: 'No texture', '2k': '2K', '4k': '4K', '8k': '8K' };
const count = value => Number(value).toLocaleString(language());

// One choice from a short list, as a row of buttons. A choice with a single option is a fact about the model, so it
// reads as text, not as a button that can't be pressed.
function Segments({ label, value, options, disabled, onChange, hint }) {
  if (options.length === 1) return <div className="mesh-field mesh-fixed"><span>{label}</span><strong>{options[0][1]}</strong>{hint && <small>{hint}</small>}</div>;
  return <div className="mesh-field"><span>{label}</span><div className="mesh-segments" role="radiogroup" aria-label={label}>
    {options.map(([key, text, tip, analytics]) => <button key={String(key)} type="button" role="radio" aria-checked={value === key} disabled={disabled} data-tooltip={tip} data-analytics-name={analytics} onClick={() => onChange(key)}>{text}</button>)}
  </div>{hint && <small>{hint}</small>}</div>;
}

// Meshy's text, typed into the card like ControlNet's prompt (src/ExtractNode.jsx): kept as a draft while the field has
// focus, so a teammate's edit cannot move the cursor, and saved as the person types. Without images it describes the
// model (Text to 3D); with images, its texture.
function MeshyPrompt({ id, text, images, disabled, canvas }) {
  const [draft, setDraft] = useState(text), focused = useRef(false);
  useLayoutEffect(() => { if (!focused.current) setDraft(text); }, [text]);
  const label = images ? t('Texture prompt') : t('Model prompt');
  return <div className="controlnet-prompt mesh-prompt" data-text={draft}><textarea className="extract-what nowheel" rows={1} maxLength={maxMeshyPrompt} value={draft} disabled={disabled} aria-label={label} placeholder={label}
    onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; }} onKeyDown={event => event.stopPropagation()}
    onChange={event => { setDraft(event.target.value); canvas.editText(id, event.target.value); }}/></div>;
}

// Rodin takes only fixed counts, so it gets a list; the others a slider (src/FacesField.jsx).
function Polycount({ resolved, disabled, set, name }) {
  const { requested, applied, spec } = resolved, [low, high] = resolved.faceRange || [1, 1];
  const label = spec.facesLabel === 'Vertices' ? t('Vertices') : t('Polycount');
  if (spec.faceOptions) return <label className="mesh-field mesh-faces"><span>{label}</span><select value={applied.meshFaces === 'auto' ? 'auto' : String(applied.meshFaces)} disabled={disabled}
    onChange={event => set({ meshFaces: event.target.value === 'auto' ? undefined : Number(event.target.value) })}><option value="auto">{t('Auto')}</option>{rodinFaceOptions(applied).map(value => <option key={value} value={value}>{count(value)}</option>)}</select></label>;
  return <FacesField value={requested.meshFaces === undefined ? undefined : applied.meshFaces} range={[low, high]} start={applied.meshQuad ? 10000 : high >= 1000000 ? 100000 : 5000} label={label} autoTip={t('{model} picks the polycount itself', { model: name })}
    disabled={disabled} onChange={value => set({ meshFaces: value })}/>;
}

// The card grows to fit its settings (no inner scroll). Its settings can be hidden down to the chosen model, apart from
// collapsing the whole card to a square. Zoomed out it draws the same rows, so its size and links stay put, but inert.
export function Model3dPrompt({ id, data, assetUrl, Icon }) {
  const canvas = useCanvas(), detail = useDetail(id);
  const state = useCanvasValue(state => {
    const run = state.latestRun.get(id), active = busy(run);
    return { images: state.model3dInputs?.get(id) || noImages, active, starting: nodeStarting(state.starting, id), runId: run?.id, status: run?.status, error: run?.error, byName: run?.by?.name,
      timer: active ? formatDuration(runElapsed(run, state.now)) : '', readOnly: state.readOnly, ready: state.model3dReady, note: state.model3dNote, falReady: state.falReady, tripoApi: state.model3dTripo, meshyApi: state.model3dMeshy, userName: state.userName };
  }, shallowEqual);
  const resolved = resolveModel3d({ data }, state.images, { tripoApi: state.tripoApi, meshyApi: state.meshyApi }), { applied, requested, spec, modeler } = resolved, pending = state.active || state.starting;
  const light = detail !== 'full', disabled = state.readOnly || pending || light, set = change => canvas.setModel3d(id, change);
  const models = resolved.calls.length, price = money(resolved.usd), version = resolved.version ? `${modelerLabels[modeler]} ${spec.name}` : modelerLabels[modeler];
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node model3d-prompt-collapsed">
    <i {...lodHandleProps('target')}/><Icon name="cube" size={26}/>{pending && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  const meshyText = (modeler === modelers.meshy || modeler === modelers.meshySmart) && (resolved.provider === 'meshy' || !state.images.length);
  const unset = resolved.provider === 'fal' && !state.falReady && !resolved.text, blocked = unset || !state.ready || resolved.blocked, remesh = applied.meshOptimize !== false;
  const runTip = unset ? t('3D generation isn’t set up on this site. Ask the site owner to add a fal.ai key.') : !state.ready ? state.note : resolved.blocked ? t(resolved.issues[0].reason)
    : t('Generate {models} with {model} · about ${price}', { models: plural(models, '{count} model', '{count} models'), model: version, price });
  const canCancel = state.starting || state.byName === state.userName, views = resolved.views, versions = model3dVersions(modeler);
  const roles = spec.views === 'roles', hidden = data.settingsHidden === true, toggle = hidden ? t('Show settings') : t('Hide settings');
  // Meshy 7.1 only asks which image is the front. The new front swaps sides with the old one, so the sides set for Tripo HD
  // or Hunyuan are still there after switching back.
  const sideOf = image => data.meshViews?.[image.nodeId] ?? meshViews[state.images.indexOf(image)] ?? 'right';
  const pickFront = image => { const before = state.images.find(other => resolved.inputs.find(input => input.nodeId === other.nodeId)?.view === 'front');
    if (image && before && image !== before) set({ meshViews: { ...data.meshViews, [image.nodeId]: 'front', [before.nodeId]: sideOf(image) } }); };
  const failed = ['error', 'failed'].includes(state.status) && <div className="node-error" role="alert">{t(state.error)}</div>;
  const chips = <div className="upscale-options" role="radiogroup" aria-label={t('3D generator')}>{providerFirst.map(key => <button type="button" role="radio" key={key} data-analytics-name={`3D generator: ${modelerAnalytics[key]}`}
    aria-checked={providerOf[modeler] === providerOf[key]} data-tooltip={typesOf(key).length > 1 ? undefined : t(modelerTips[key])} disabled={disabled} onClick={() => { if (providerOf[modeler] !== providerOf[key]) canvas.setModeler(id, key); }}>{providerOf[key]}</button>)}</div>;
  const types = typesOf(modeler);
  const settingsToggle = <button className="text-node-collapse mesh-settings-toggle nodrag" type="button" aria-expanded={!hidden} aria-label={toggle} data-tooltip={toggle} disabled={light || state.readOnly} onClick={() => set({ settingsHidden: hidden ? undefined : true })}><Icon name="chevron" size={15}/></button>;
  const body = hidden ? <div className="mesh-body mesh-compact nodrag nopan">
    <div className="upscale-settings mesh-models"><div className="upscale-options"><span data-on="">{version}</span></div>{settingsToggle}</div>{failed}
  </div> : <div className="mesh-body nodrag nopan" inert={light ? '' : undefined}>
    <div className="upscale-settings mesh-models">{chips}{settingsToggle}</div>
    {types.length > 1 && <Segments label={t('Type')} value={modeler} disabled={disabled} onChange={key => canvas.setModeler(id, key)}
      options={types.map(key => [key, typeLabels[key], t(modelerTips[key]), `3D generator: ${modelerAnalytics[key]}`])}/>}
    {versions.length > 0 && <Segments label={t('Model')} value={applied.meshVersion} disabled={disabled} onChange={value => set({ meshVersion: value })} options={versions.map(key => [key, model3dVersionSpecs[key].name, model3dVersionSpecs[key].tip && t(model3dVersionSpecs[key].tip)])}/>}
    <section className="mesh-inputs" aria-label={t('Inputs')}>
      {!resolved.text && <Segments label={t('Images')} value={views ? 'views' : 'separate'} disabled={disabled} onChange={value => set({ meshInputs: value === 'views' ? 'views' : undefined })}
        options={[['separate', t('Each image'), t('Every image becomes its own model.')], ...spec.views ? [['views', t('Multiview'), t('2–4 images of the same object from different sides make one model.')]] : []]}/>}
      {state.images.length ? state.images.map(image => {
        const input = resolved.inputs.find(item => item.nodeId === image.nodeId) || image, reasons = resolved.issues.filter(issue => issue.nodeIds.includes(image.nodeId)).map(issue => t(issue.reason));
        return <div key={image.nodeId} className={`mesh-input${views ? ' with-view' : ''}${reasons.length ? ' unsupported' : ''}`}>
          {image.asset ? <img src={assetUrl(image.asset)} alt="" loading="lazy" draggable="false"/> : <span className="mesh-input-empty"/>}<span className="mesh-input-number">#{image.number}</span>
          {views && roles ? <select aria-label={t('View of image #{number}', { number: image.number })} value={input.view} disabled={disabled} onChange={event => canvas.setMeshView(id, image.nodeId, event.target.value)}>{meshViews.map(view => <option key={view} value={view}>{t(viewLabels[view])}</option>)}</select>
            : views && spec.views === 'front' ? <select aria-label={t('View of image #{number}', { number: image.number })} value={input.view} disabled={disabled}
              onChange={event => pickFront(event.target.value === 'front' ? image : state.images.find(other => other.nodeId !== image.nodeId))}>
              <option value="front">{t('Front')}</option><option value="other">{t('Another side')}</option></select>
            : <span className="mesh-input-name">{image.label}</span>}
          <button type="button" className="mesh-input-remove" disabled={disabled} aria-label={t('Disconnect image #{number}', { number: image.number })} data-tooltip={t('Disconnect image #{number}', { number: image.number })} onClick={() => canvas.disconnectModel3d(id, image.nodeId)}><Icon name="close" size={12}/></button>
          {reasons.length > 0 && <small>{[...new Set(reasons)].join(' ')}</small>}</div>;
      }) : <p className="mesh-empty">{t('Connect 1–4 images.')}</p>}
      {/* Meshy and Rodin take several pictures of one object without saying which side each is. */}
      {views && spec.views === 'images' && state.images.length > 1 && <small className="mesh-note">{t('{model} works out which side each image shows.', { model: modelerLabels[modeler] })}</small>}
      {/* Meshy's own API takes a texture prompt with images; without images Meshy can make the model from text. */}
      {meshyText && <MeshyPrompt id={id} text={data.text || ''} images={state.images.length > 0} disabled={disabled} canvas={canvas}/>}
    </section>
    <div className="mesh-settings">
      {applied.meshDetail && <Segments label={t('Detail')} value={applied.meshDetail} disabled={disabled} onChange={value => set({ meshDetail: value === 'standard' ? undefined : value })}
        options={(views ? meshyDetails.slice(0, 2) : meshyDetails).map(key => [key, t(detailLabels[key][0]), detailLabels[key][1] && t(detailLabels[key][1])])}/>}
      {spec.textures && (resolved.provider === 'meshy' ? <label className="mesh-field"><span>{t('Texture')}</span><select value={applied.meshTexture === 'none' ? 'none' : applied.meshTextureResolution} disabled={disabled}
        onChange={event => set(event.target.value === 'none' ? { meshTexture: 'none' } : { meshTexture: undefined, meshTextureResolution: event.target.value === '2k' ? undefined : event.target.value })}>{['none', ...meshyTextureResolutions].map(key => <option key={key} value={key}>{t(meshyTextureLabels[key])}</option>)}</select></label>
        : <label className="mesh-field"><span>{t('Texture')}</span><select value={applied.meshTexture} disabled={disabled} onChange={event => set({ meshTexture: event.target.value })}>{spec.textures.map(key => <option key={key} value={key}>{t(textureLabels[key])}</option>)}</select></label>)}
      {spec.pbr && applied.meshTexture !== 'none' && <label className="mesh-check mesh-pbr"><input type="checkbox" checked={applied.meshPbr} disabled={disabled} onChange={event => set({ meshPbr: event.target.checked })}/>{t('PBR materials')}</label>}
      {applied.meshDelight !== undefined && <label className="mesh-check mesh-delight" title={resolved.version !== 'p2' ? t('Uses the site’s Tripo API key when enabled.') : undefined}><input type="checkbox"
        checked={applied.meshDelight} disabled={disabled}
        onChange={event => set({ meshDelight: event.target.checked })}/>{t('Remove baked lighting')}</label>}
      {spec.tiers && <label className="mesh-field mesh-tier"><span>{t('Quality')}</span><select value={applied.meshTier} disabled={disabled} onChange={event => set({ meshTier: event.target.value === 'high' ? undefined : event.target.value })}>{spec.tiers.map(key => <option key={key} value={key}>{t(tierLabels[key])}</option>)}</select></label>}
      {spec.poses && <Segments label={t('Pose')} value={applied.meshPose} disabled={disabled} onChange={value => set({ meshPose: value === 'as-is' ? undefined : value })} options={meshPoses.map(key => [key, t(poseLabels[key])])}/>}
      {spec.resolutions && <Segments label={t('Resolution')} value={applied.meshResolution} disabled={disabled} onChange={value => set({ meshResolution: value === 1024 ? undefined : value })} options={spec.resolutions.map(value => [value, String(value)])}/>}
      {spec.geometry && <Segments label={t('Geometry')} value={applied.meshGeometry} disabled={disabled} onChange={value => set({ meshGeometry: value })} options={[['standard', t('Standard')], ['detailed', t('Detailed'), t('Finer geometry, +$0.20 a model')]]}/>}
      {applied.meshOptimize !== undefined && <label className="mesh-check mesh-pbr" data-tooltip={t('Remesh to the topology and polycount below. Off keeps the full generated mesh.')}><input type="checkbox" checked={applied.meshOptimize} disabled={disabled} onChange={event => set({ meshOptimize: event.target.checked ? undefined : false })}/>{t('Optimize')}</label>}
      {remesh && <Segments label={t('Topology')} value={applied.meshQuad ? 'quad' : 'triangle'} disabled={disabled} onChange={value => set({ meshQuad: value === 'quad' })}
        options={[['triangle', t('Triangles')], ...spec.quad ? [['quad', t('Quads'), modeler === modelers.tripo ? t('Quad mesh, +$0.05 a model, downloads as FBX') : modeler === modelers.rodin ? t('Quad-based mesh; the GLB stores it as triangles') : t('Quad mesh at no extra cost, downloads as FBX')]] : []]}/>}
      {(spec.faces || spec.faceOptions) && remesh && <Polycount resolved={resolved} disabled={disabled} set={set} name={modelerLabels[modeler]}/>}
    </div>
    <Segments label={t('Generations')} value={applied.meshCount} disabled={disabled} onChange={value => set({ meshCount: value === 1 ? undefined : value })} options={model3dCounts.map(value => [value, String(value)])}/>
    {resolved.issues.filter(issue => !issue.nodeIds.length).map((issue, index) => <small className="mesh-issue" role="alert" key={index}>{t(issue.reason)}</small>)}
    {!unset && !state.ready && state.note && <small className="mesh-issue">{state.note}</small>}
    {unset && <small className="mesh-issue">{t('3D generation isn’t set up on this site. Ask the site owner to add a fal.ai key.')}</small>}
    {failed}
  </div>;
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node model3d-prompt${light ? ' lod-node' : ''}${pending ? ' working' : ''}`}>
    {light ? <Port type="target" label={t('Connect images to turn into 3D')}/> : <Handle type="target" position={Position.Left} aria-label={t('Connect images to turn into 3D')}/>}
    <header className="node-drag"><span className="describe-label"><Icon name="cube" size={14}/>{t('3D model')}</span>
      <div className="run-controls nodrag" inert={light ? '' : undefined}><div className="generate-slot">{pending && <span className="generation-label" role="status">{t('Generating 3D')}… {state.timer}</span>}
        <button className={`run-button nano${pending ? ' run-pending' : ''}`} type="button" data-analytics-name="Generate 3D models" aria-label={runTip} data-tooltip={runTip} disabled={state.readOnly || pending || blocked} onClick={event => canvas.run(id, null, event)}>
          {pending ? <i className="model-spinner" aria-hidden="true"/> : <span aria-hidden="true">▶</span>}<span>{models ? `${plural(models, '{count} model', '{count} models')} · ≈$${price}` : `≈$${money(resolved.callUsd)} ${t('a model')}`}</span></button></div>
        {pending && canCancel && state.active && <button className="run-cancel" type="button" onClick={() => canvas.cancel(state.runId)}>{t('Cancel')}</button>}</div>
      <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} disabled={light} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button></header>
    {body}{light ? <Port type="source"/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}
