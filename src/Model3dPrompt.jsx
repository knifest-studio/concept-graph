import React, { useLayoutEffect, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual, nodeStarting } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { lodHandleProps } from './canvas.mjs';
import { resolveModel3d, model3dCounts, model3dVersions, meshViews, tripoVersions, modelers, rodinFaceOptions } from './model3d-generation.mjs';
import { formatDuration, runElapsed } from '../timing.mjs';
import { language, plural, t } from './i18n.mjs';
import './model3d-node.css';

const noImages = [];
const busy = run => ['running', 'queued'].includes(run?.status);
const money = value => value.toFixed(2);
export const modelerLabels = Object.freeze({ tripo: 'Tripo HD', tripoSmart: 'Smart Mesh', hunyuan: 'Hunyuan', trellis: 'TRELLIS', rodin: 'Rodin' });
const modelerOrder = [modelers.tripo, modelers.tripoSmart, modelers.hunyuan, modelers.trellis, modelers.rodin];
// Analytics keep the names the chips had before Smart Mesh, so earlier clicks still group with new ones.
export const modelerAnalytics = Object.freeze({ tripo: 'Tripo', tripoSmart: 'Tripo Smart Mesh', hunyuan: 'Hunyuan 3D', trellis: 'TRELLIS 2', rodin: 'Rodin' });
// Chip tooltips: what each generator suits. Tripo/Hunyuan/Rodin/TRELLIS notes from 2026 comparisons read 2026-11-14
// (https://www.vitalify.asia/en/blog/ai-image-to-3d-generators-comparison, https://fuser.studio/articles/best-ai-3d-model-generators);
// Smart Mesh from Tripo's model table (https://developers.tripo3d.ai/en/docs/models-and-versions, read 2026-11-27).
const modelerTips = {
  tripo: 'Tripo H3.1: high-detail models with the most faithful faces, hair and skin. Several views of one object can make one model.',
  tripoSmart: 'Tripo Smart Mesh: clean, low-poly topology ready for games. P2 makes quads; P1 is the cheaper low-poly model.',
  hunyuan: 'All-rounder for characters and objects: clean geometry and detailed textures. Faces can look a little stiff.',
  trellis: 'A quick base mesh from a concept image, to refine later. Weak on faces, hair and thin parts; may leave holes.',
  rodin: 'Hard-surface props, weapons, vehicles and stylised characters with PBR materials. Not for photoreal people.',
};
const textureLabels = { none: 'No texture', standard: 'Standard', detailed: 'HD', extreme: '8K' };
const viewLabels = { front: 'Front', left: 'Left side', back: 'Back', right: 'Right side' };
const tierLabels = { 'extreme-low': 'Lowest detail', low: 'Low detail', medium: 'Medium detail', high: 'High detail', 'extreme-high': 'Highest detail' };
const count = value => Number(value).toLocaleString(language());

function clampLines(resolved) {
  const { requested, applied, unsupported, modeler } = resolved, name = modelerLabels[modeler];
  return Object.keys(unsupported).flatMap(key => {
    if (key === 'meshFaces' && applied.meshFaces !== undefined) return [t('Polycount {requested} → {applied} for this model', { requested: count(requested.meshFaces), applied: count(applied.meshFaces) })];
    if (key === 'meshTexture' && applied.meshTexture !== undefined) return [t('Texture {requested} → {applied} for this model', { requested: t(textureLabels[requested.meshTexture]), applied: t(textureLabels[applied.meshTexture]) })];
    if (key === 'meshQuad' && requested.meshQuad) return [t('{model} makes triangles only.', { model: `${name} ${tripoVersions[applied.meshVersion]?.name || ''}`.trim() })];
    if (key === 'meshPbr' && requested.meshPbr) return [t('PBR isn’t available on this model.')];
    if (key === 'meshGeometry' && requested.meshGeometry === 'detailed') return [t('Detailed geometry is only on Tripo HD.')];
    return [];
  });
}

// One choice from a short list, as a row of buttons. A choice with a single option is a fact about the model, so it
// reads as text, not as a button that can't be pressed.
function Segments({ label, value, options, disabled, onChange, hint }) {
  if (options.length === 1) return <div className="mesh-field mesh-fixed"><span>{label}</span><strong>{options[0][1]}</strong>{hint && <small>{hint}</small>}</div>;
  return <div className="mesh-field"><span>{label}</span><div className="mesh-segments" role="radiogroup" aria-label={label}>
    {options.map(([key, text, tip]) => <button key={String(key)} type="button" role="radio" aria-checked={value === key} disabled={disabled} data-tooltip={tip} onClick={() => onChange(key)}>{text}</button>)}
  </div>{hint && <small>{hint}</small>}</div>;
}

// The slider is logarithmic (1,000 to 2,000,000 faces would leave the low end a few pixels wide) and lands on two
// significant digits. Dragging and typing only change a draft; the value is stored when the drag ends, on Enter or on
// leaving the field, so a half-typed number or every slider step isn't saved to the board.
const sliderSteps = 1000;
const roundFaces = value => { const unit = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1); return Math.round(value / unit) * unit; };
function Polycount({ resolved, disabled, set, name }) {
  const { requested, applied, spec } = resolved, [low, high] = (applied.meshQuad && spec.quadFaces) || spec.faces || [1, 1], auto = requested.meshFaces === undefined;
  const [draft, setDraft] = useState(auto ? '' : String(requested.meshFaces));
  useLayoutEffect(() => { setDraft(auto ? '' : String(requested.meshFaces)); }, [requested.meshFaces]);
  const save = value => { if (Number.isSafeInteger(value) && value >= 1 && value <= 5000000 && value !== requested.meshFaces) set({ meshFaces: value }); else setDraft(auto ? '' : String(requested.meshFaces)); };
  const shown = Math.min(high, Math.max(low, Number(draft) || low)), position = Math.round(sliderSteps * Math.log(shown / low) / Math.log(high / low));
  const fromSlider = step => Math.min(high, Math.max(low, roundFaces(low * (high / low) ** (step / sliderSteps))));
  const start = Math.min(high, Math.max(low, applied.meshQuad ? 10000 : high >= 1000000 ? 100000 : 5000)), label = spec.facesLabel === 'Vertices' ? t('Vertices') : t('Polycount');
  // Rodin takes only fixed counts, so it gets a list instead of a slider.
  if (spec.faceOptions) return <label className="mesh-field mesh-faces"><span>{label}</span><select value={applied.meshFaces === 'auto' ? 'auto' : String(applied.meshFaces)} disabled={disabled}
    onChange={event => set({ meshFaces: event.target.value === 'auto' ? undefined : Number(event.target.value) })}><option value="auto">{t('Auto')}</option>{rodinFaceOptions(applied).map(value => <option key={value} value={value}>{count(value)}</option>)}</select></label>;
  return <div className="mesh-field mesh-faces"><div className="mesh-faces-head"><span>{label}</span>
    <label className="mesh-check" data-tooltip={t('{model} picks the polycount itself', { model: name })}><input type="checkbox" checked={auto} disabled={disabled} onChange={event => set({ meshFaces: event.target.checked ? undefined : start })}/>{t('Auto')}</label></div>
    {!auto && <div className="mesh-faces-row"><div className="mesh-slider"><div className="mesh-slider-ends"><span>{count(low)}</span><span>{count(high)}</span></div>
      <input type="range" min="0" max={sliderSteps} step="1" aria-label={label} value={position} disabled={disabled}
        onChange={event => setDraft(String(fromSlider(Number(event.target.value))))} onPointerUp={() => save(Number(draft))} onKeyDown={event => event.stopPropagation()} onKeyUp={() => save(Number(draft))} onBlur={() => save(Number(draft))}/></div>
      <input type="number" inputMode="numeric" min={low} max={high} step="100" aria-label={label} value={draft} disabled={disabled} onChange={event => setDraft(event.target.value)} onBlur={() => save(Number(draft))} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); }}/>
    </div>}</div>;
}

// The card grows to fit its settings (no inner scroll). Its settings can be hidden down to the chosen model, apart from
// collapsing the whole card to a square. Zoomed out it draws the same rows, so its size and links stay put, but inert.
export function Model3dPrompt({ id, data, assetUrl, Icon }) {
  const canvas = useCanvas(), detail = useDetail(id);
  const state = useCanvasValue(state => {
    const run = state.latestRun.get(id), active = busy(run);
    return { images: state.model3dInputs?.get(id) || noImages, active, starting: nodeStarting(state.starting, id), runId: run?.id, status: run?.status, error: run?.error, byName: run?.by?.name,
      timer: active ? formatDuration(runElapsed(run, state.now)) : '', readOnly: state.readOnly, ready: state.model3dReady, note: state.model3dNote, falReady: state.falReady, tripoApi: state.model3dTripo, userName: state.userName };
  }, shallowEqual);
  const resolved = resolveModel3d({ data }, state.images, { tripoApi: state.tripoApi }), { applied, requested, spec, modeler } = resolved, pending = state.active || state.starting;
  const light = detail !== 'full', disabled = state.readOnly || pending || light, set = change => canvas.setModel3d(id, change);
  const models = resolved.calls.length, price = money(resolved.usd), version = resolved.tripo ? `${modelerLabels[modeler]} ${spec.name}` : modelerLabels[modeler];
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node model3d-prompt-collapsed">
    <i {...lodHandleProps('target')}/><Icon name="cube" size={26}/>{pending && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  const unset = !state.falReady, blocked = unset || !state.ready || resolved.blocked;
  const runTip = unset ? t('3D generation isn’t set up on this site. Ask the site owner to add a fal.ai key.') : !state.ready ? state.note : resolved.blocked ? t(resolved.issues[0].reason)
    : t('Generate {models} with {model} · about ${price}', { models: plural(models, '{count} model', '{count} models'), model: version, price });
  const canCancel = state.starting || state.byName === state.userName, views = requested.meshInputs === 'views', versions = model3dVersions(modeler);
  const viewsOk = !!spec.views && (!spec.tripoModel || state.tripoApi), roles = spec.views === 'roles', clamps = clampLines(resolved), hidden = data.settingsHidden === true, toggle = hidden ? t('Show settings') : t('Hide settings');
  const failed = ['error', 'failed'].includes(state.status) && <div className="node-error" role="alert">{t(state.error)}</div>;
  const chips = <div className="upscale-options" role="radiogroup" aria-label={t('3D generator')}>{modelerOrder.map(key => <button type="button" role="radio" key={key} data-analytics-name={`3D generator: ${modelerAnalytics[key]}`}
    aria-checked={modeler === key} data-tooltip={t(modelerTips[key])} disabled={disabled} onClick={() => canvas.setModeler(id, key)}>{modelerLabels[key]}</button>)}</div>;
  const settingsToggle = <button className="text-node-collapse mesh-settings-toggle nodrag" type="button" aria-expanded={!hidden} aria-label={toggle} data-tooltip={toggle} disabled={light || state.readOnly} onClick={() => set({ settingsHidden: hidden ? undefined : true })}><Icon name="chevron" size={15}/></button>;
  const body = hidden ? <div className="mesh-body mesh-compact nodrag nopan">
    <div className="upscale-settings mesh-models"><div className="upscale-options"><span data-on="">{version}</span></div>{settingsToggle}</div>{failed}
  </div> : <div className="mesh-body nodrag nopan" inert={light ? '' : undefined}>
    <div className="upscale-settings mesh-models">{chips}{settingsToggle}</div>
    {versions.length > 0 && <Segments label={t('Model')} value={applied.meshVersion} disabled={disabled} onChange={value => set({ meshVersion: value })} options={versions.map(key => [key, tripoVersions[key].name])}/>}
    <section className="mesh-inputs" aria-label={t('Inputs')}>
      <Segments label={t('Images')} value={views ? 'views' : 'separate'} disabled={disabled} onChange={value => set({ meshInputs: value === 'views' ? 'views' : undefined })}
        options={[['separate', t('Each image'), t('Every image becomes its own model.')], ...viewsOk || views ? [['views', t('Multiview'), viewsOk ? t('2–4 images of the same object from different sides make one model.') : t('Tripo HD, Hunyuan and Rodin can combine views.')]] : []]}/>
      {state.images.length ? state.images.map(image => {
        const input = resolved.inputs.find(item => item.nodeId === image.nodeId) || image, reasons = resolved.issues.filter(issue => issue.nodeIds.includes(image.nodeId)).map(issue => t(issue.reason));
        return <div key={image.nodeId} className={`mesh-input${views ? ' with-view' : ''}${reasons.length ? ' unsupported' : ''}`}>
          {image.asset ? <img src={assetUrl(image.asset)} alt="" loading="lazy" draggable="false"/> : <span className="mesh-input-empty"/>}<span className="mesh-input-number">#{image.number}</span>
          {views && roles ? <select aria-label={t('View of image #{number}', { number: image.number })} value={input.view} disabled={disabled} onChange={event => canvas.setMeshView(id, image.nodeId, event.target.value)}>{meshViews.map(view => <option key={view} value={view}>{t(viewLabels[view])}</option>)}</select>
            : <span className="mesh-input-name">{image.label}</span>}
          <button type="button" className="mesh-input-remove" disabled={disabled} aria-label={t('Disconnect image #{number}', { number: image.number })} data-tooltip={t('Disconnect image #{number}', { number: image.number })} onClick={() => canvas.disconnectModel3d(id, image.nodeId)}><Icon name="close" size={12}/></button>
          {reasons.length > 0 && <small>{[...new Set(reasons)].join(' ')}</small>}</div>;
      }) : <p className="mesh-empty">{t('Connect 1–4 images.')}</p>}
    </section>
    <div className="mesh-settings">
      {spec.textures && <label className="mesh-field"><span>{t('Texture')}</span><select value={applied.meshTexture} disabled={disabled} onChange={event => set({ meshTexture: event.target.value })}>{spec.textures.map(key => <option key={key} value={key}>{t(textureLabels[key])}</option>)}</select></label>}
      {spec.pbr && applied.meshTexture !== 'none' && <label className="mesh-check mesh-pbr"><input type="checkbox" checked={applied.meshPbr} disabled={disabled} onChange={event => set({ meshPbr: event.target.checked })}/>{t('PBR materials')}</label>}
      {spec.tiers && <label className="mesh-field mesh-tier"><span>{t('Quality')}</span><select value={applied.meshTier} disabled={disabled} onChange={event => set({ meshTier: event.target.value === 'high' ? undefined : event.target.value })}>{spec.tiers.map(key => <option key={key} value={key}>{t(tierLabels[key])}</option>)}</select></label>}
      {spec.resolutions && <Segments label={t('Resolution')} value={applied.meshResolution} disabled={disabled} onChange={value => set({ meshResolution: value === 1024 ? undefined : value })} options={spec.resolutions.map(value => [value, String(value)])}/>}
      {spec.geometry && <Segments label={t('Geometry')} value={applied.meshGeometry} disabled={disabled} onChange={value => set({ meshGeometry: value })} options={[['standard', t('Standard')], ['detailed', t('Detailed'), t('Finer geometry, +$0.20 a model')]]}/>}
      <Segments label={t('Topology')} value={applied.meshQuad ? 'quad' : 'triangle'} disabled={disabled} onChange={value => set({ meshQuad: value === 'quad' })}
        options={[['triangle', t('Triangles')], ...spec.quad ? [['quad', t('Quads'), modeler === modelers.tripo ? t('Quad mesh, +$0.05 a model, downloads as FBX') : modeler === modelers.rodin ? t('Quad-based mesh; the GLB stores it as triangles') : t('Quad mesh at no extra cost, downloads as FBX')]] : []]}/>
      {(spec.faces || spec.faceOptions) && <Polycount resolved={resolved} disabled={disabled} set={set} name={modelerLabels[modeler]}/>}
    </div>
    <Segments label={t('Generations')} value={applied.meshCount} disabled={disabled} onChange={value => set({ meshCount: value === 1 ? undefined : value })} options={model3dCounts.map(value => [value, String(value)])}/>
    {clamps.map(line => <small className="mesh-clamp" key={line}>{line}</small>)}
    {resolved.issues.filter(issue => !issue.nodeIds.length).map((issue, index) => <small className="mesh-issue" role="alert" key={index}>{t(issue.reason)}</small>)}
    {!unset && !state.ready && state.note && <small className="mesh-issue">{state.note}</small>}
    {unset && <small className="mesh-issue">{t('3D generation isn’t set up on this site. Ask the site owner to add a fal.ai key.')}</small>}
    {failed}
  </div>;
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node model3d-prompt${light ? ' lod-node' : ''}${pending ? ' working' : ''}`}>
    {light ? <i {...lodHandleProps('target')}/> : <Handle type="target" position={Position.Left} aria-label={t('Connect images to turn into 3D')}/>}
    <header className="node-drag"><span className="describe-label"><Icon name="cube" size={14}/>{t('3D model')}</span>
      <div className="run-controls nodrag" inert={light ? '' : undefined}><div className="generate-slot">{pending && <span className="generation-label" role="status">{t('Generating 3D')}… {state.timer}</span>}
        <button className={`run-button nano${pending ? ' run-pending' : ''}`} type="button" data-analytics-name="Generate 3D models" aria-label={runTip} data-tooltip={runTip} disabled={state.readOnly || pending || blocked} onClick={event => canvas.run(id, null, event)}>
          {pending ? <i className="model-spinner" aria-hidden="true"/> : <span aria-hidden="true">▶</span>}<span>{models ? `${plural(models, '{count} model', '{count} models')} · ≈$${price}` : t('Generate')}</span></button></div>
        {pending && canCancel && state.active && <button className="run-cancel" type="button" onClick={() => canvas.cancel(state.runId)}>{t('Cancel')}</button>}</div>
      <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} disabled={light} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button></header>
    {body}{light ? <i {...lodHandleProps('source')}/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}
