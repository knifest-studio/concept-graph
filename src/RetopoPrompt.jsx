import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual, nodeStarting } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { lodHandleProps } from './canvas.mjs';
import { Port } from './port.jsx';
import { resolveRetopo, retopoProviders, retopoVersions, retopoResolutions, retopoPresets } from './retopo-generation.mjs';
import { formatDuration, runElapsed } from '../timing.mjs';
import { language, plural, t } from './i18n.mjs';
import { FacesField } from './FacesField.jsx';
import './model3d-node.css';

const noModels = [];
const busy = run => ['running', 'queued'].includes(run?.status);
const money = value => value.toFixed(2);
const count = value => Number(value).toLocaleString(language());
export const providerLabels = Object.freeze({ tripo: 'Tripo', rodin: 'Rodin Low Poly', meshy: 'Meshy' });
const providerTips = {
  tripo: 'Tripo Retopology on Tripo’s own API: v3.0 is the newest and can unwrap UVs; v2.0 Smart and v1.0 Basic are cheaper.',
  rodin: 'Rodin Low Poly on fal: quads, triangles or n-gons, 200–10,000 faces, textures carried over.',
  meshy: 'Meshy Remesh on Meshy’s own API: quads or triangles, 100–300,000 faces or a detail preset, textures kept.',
};
const presetLabels = { ultra: 'Ultra detail', high: 'High detail', medium: 'Medium detail', low: 'Low detail' };
const versionLabels = { 'v3.0': 'v3.0', 'v2.0': 'v2.0 Smart', 'v1.0': 'v1.0 Basic' };
const topologyLabels = { triangle: 'Triangles', quad: 'Quads', ngon: 'N-gons' };

export function Segments({ label, value, options, disabled, onChange }) {
  if (options.length === 1) return <div className="mesh-field mesh-fixed"><span>{label}</span><strong>{options[0][1]}</strong></div>;
  return <div className="mesh-field"><span>{label}</span><div className="mesh-segments" role="radiogroup" aria-label={label}>
    {options.map(([key, text, tip]) => <button key={String(key)} type="button" role="radio" aria-checked={value === key} disabled={disabled} data-tooltip={tip} onClick={() => onChange(key)}>{text}</button>)}
  </div></div>;
}

// The Retopology card: the same layout and rules as the 3D card (src/Model3dPrompt.jsx), fed by model nodes.
export function RetopoPrompt({ id, data, assetUrl, Icon }) {
  const canvas = useCanvas(), detail = useDetail(id);
  const state = useCanvasValue(state => {
    const run = state.latestRun.get(id), active = busy(run);
    return { models: state.retopoInputs?.get(id) || noModels, active, starting: nodeStarting(state.starting, id), runId: run?.id, status: run?.status, error: run?.error, byName: run?.by?.name,
      timer: active ? formatDuration(runElapsed(run, state.now)) : '', readOnly: state.readOnly, ready: state.model3dReady, note: state.model3dNote, falReady: state.falReady, tripoApi: state.model3dTripo, meshyApi: state.model3dMeshy, userName: state.userName };
  }, shallowEqual);
  const resolved = resolveRetopo({ data }, state.models, { tripoApi: state.tripoApi, meshyApi: state.meshyApi }), { applied, requested, spec, provider } = resolved, pending = state.active || state.starting;
  const light = detail !== 'full', disabled = state.readOnly || pending || light, set = change => canvas.setRetopo(id, change);
  const models = resolved.calls.length, price = money(resolved.usd), name = providerLabels[provider];
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node model3d-prompt-collapsed">
    <i {...lodHandleProps('target')}/><Icon name="cube" size={26}/>{pending && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  const unset = provider === retopoProviders.rodin && !state.falReady, blocked = unset || !state.ready || resolved.blocked;
  const runTip = unset ? t('3D generation isn’t set up on this site. Ask the site owner to add a fal.ai key.') : !state.ready ? state.note : resolved.blocked ? t(resolved.issues[0].reason)
    : t('Retopologize {models} with {model} · about ${price}', { models: plural(models, '{count} model', '{count} models'), model: name, price });
  const canCancel = state.starting || state.byName === state.userName, hidden = data.settingsHidden === true, toggle = hidden ? t('Show settings') : t('Hide settings');
  const failed = ['error', 'failed'].includes(state.status) && <div className="node-error" role="alert">{t(state.error)}</div>;
  const quad = applied.retopoTopology === 'quad', [low, high] = quad && spec.quadFaces ? spec.quadFaces : spec.faces;
  const settingsToggle = <button className="text-node-collapse mesh-settings-toggle nodrag" type="button" aria-expanded={!hidden} aria-label={toggle} data-tooltip={toggle} disabled={light || state.readOnly} onClick={() => set({ settingsHidden: hidden ? undefined : true })}><Icon name="chevron" size={15}/></button>;
  const chips = <div className="upscale-options" role="radiogroup" aria-label={t('Retopology service')}>{Object.values(retopoProviders).map(key => <button type="button" role="radio" key={key} data-analytics-name={`Retopology: ${providerLabels[key]}`}
    aria-checked={provider === key} data-tooltip={t(providerTips[key])} disabled={disabled} onClick={() => set({ retopoProvider: key === retopoProviders.tripo ? undefined : key })}>{providerLabels[key]}</button>)}</div>;
  const body = hidden ? <div className="mesh-body mesh-compact nodrag nopan">
    <div className="upscale-settings mesh-models"><div className="upscale-options"><span data-on="">{applied.retopoVersion ? `${name} ${applied.retopoVersion}` : name}</span></div>{settingsToggle}</div>{failed}
  </div> : <div className="mesh-body nodrag nopan" inert={light ? '' : undefined}>
    <div className="upscale-settings mesh-models">{chips}{settingsToggle}</div>
    {spec.versions && <Segments label={t('Model')} value={applied.retopoVersion} disabled={disabled} onChange={value => set({ retopoVersion: value === 'v3.0' ? undefined : value })} options={retopoVersions.map(key => [key, versionLabels[key]])}/>}
    <section className="mesh-inputs" aria-label={t('Inputs')}>
      {state.models.length ? state.models.map(model => <div key={model.nodeId} className="mesh-input">
        {model.poster ? <img src={assetUrl(model.poster)} alt="" loading="lazy" draggable="false"/> : <span className="mesh-input-empty"/>}<span className="mesh-input-number">#{model.number}</span>
        <span className="mesh-input-name">{model.label}</span>
        <button type="button" className="mesh-input-remove" disabled={disabled} aria-label={t('Disconnect model #{number}', { number: model.number })} data-tooltip={t('Disconnect model #{number}', { number: model.number })} onClick={() => canvas.disconnectModel3d(id, model.nodeId)}><Icon name="close" size={12}/></button>
      </div>) : <p className="mesh-empty">{t('Connect 1–4 3D models.')}</p>}
    </section>
    <div className="mesh-settings">
      <Segments label={t('Topology')} value={applied.retopoTopology} disabled={disabled} onChange={value => set({ retopoTopology: value === 'quad' ? undefined : value })} options={spec.topologies.map(key => [key, t(topologyLabels[key])])}/>
      {/* Meshy's presets set the count from the model's surface (decimation_mode). */}
      {spec.presets && <label className="mesh-field"><span>{t('Detail')}</span><select value={applied.retopoPreset || 'faces'} disabled={disabled} onChange={event => set({ retopoPreset: event.target.value === 'faces' ? undefined : event.target.value })}>
        <option value="faces">{t('Face count')}</option>{Object.keys(retopoPresets).map(key => <option key={key} value={key}>{t(presetLabels[key])}</option>)}</select></label>}
      {!applied.retopoPreset && <FacesField value={requested.retopoFaces === undefined ? undefined : applied.retopoFaces} range={[low, high]} start={spec.defaultFaces || (provider === retopoProviders.rodin ? 4000 : 5000)} fallback={spec.defaultFaces || (provider === retopoProviders.rodin ? 4000 : undefined)} label={t('Polycount')}
        autoTip={provider === retopoProviders.tripo ? t('{model} picks the polycount itself', { model: 'Tripo' }) : undefined} disabled={disabled} onChange={value => set({ retopoFaces: value })}/>}
      {spec.resolutions && <Segments label={t('Resolution')} value={applied.retopoResolution} disabled={disabled} onChange={value => set({ retopoResolution: value === 'Basic' ? undefined : value })} options={retopoResolutions.map(key => [key, key === 'High' ? t('High detail') : t('Basic detail')])}/>}
      {applied.retopoUv !== undefined && spec.uv?.includes(applied.retopoVersion) && <label className="mesh-check mesh-pbr"><input type="checkbox" checked={applied.retopoUv} disabled={disabled} onChange={event => set({ retopoUv: event.target.checked ? undefined : false })}/>{t('Unwrap UVs')}</label>}
      {applied.retopoBake !== undefined && (spec.bake === true || spec.bake.includes(applied.retopoVersion)) && <label className="mesh-check mesh-pbr"><input type="checkbox" checked={applied.retopoBake} disabled={disabled} onChange={event => set({ retopoBake: event.target.checked ? undefined : false })}/>{t('Keep textures')}</label>}
    </div>
    {resolved.issues.filter(issue => !issue.nodeIds.length && state.models.length).map((issue, index) => <small className="mesh-issue" role="alert" key={index}>{t(issue.reason)}</small>)}
    {!unset && !state.ready && state.note && <small className="mesh-issue">{state.note}</small>}
    {failed}
  </div>;
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node model3d-prompt${light ? ' lod-node' : ''}${pending ? ' working' : ''}`}>
    {light ? <Port type="target" label={t('Connect 3D models to retopologize')}/> : <Handle type="target" position={Position.Left} aria-label={t('Connect 3D models to retopologize')}/>}
    <header className="node-drag"><span className="describe-label"><Icon name="cube" size={14}/>{t('Retopology')}</span>
      <div className="run-controls nodrag" inert={light ? '' : undefined}><div className="generate-slot">{pending && <span className="generation-label" role="status">{t('Retopologizing')}… {state.timer}</span>}
        <button className={`run-button nano${pending ? ' run-pending' : ''}`} type="button" data-analytics-name="Retopologize" aria-label={runTip} data-tooltip={runTip} disabled={state.readOnly || pending || blocked} onClick={event => canvas.run(id, null, event)}>
          {pending ? <i className="model-spinner" aria-hidden="true"/> : <span aria-hidden="true">▶</span>}<span>{models ? `${plural(models, '{count} model', '{count} models')} · ≈$${price}` : `≈$${money(resolved.callUsd)} ${t('a model')}`}</span></button></div>
        {pending && canCancel && state.active && <button className="run-cancel" type="button" onClick={() => canvas.cancel(state.runId)}>{t('Cancel')}</button>}</div>
      <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} disabled={light} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button></header>
    {body}{light ? <Port type="source"/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}
