import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual, nodeStarting } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { lodHandleProps } from './canvas.mjs';
import { Port } from './port.jsx';
import { Segments } from './RetopoPrompt.jsx';
import { maxMeshyActions, meshyBends, meshyBodies, meshyCarvings, meshyFpsOptions, meshyLayouts, meshyMotionModes, meshyOps, meshyPrinters, meshyReliefs, meshySkeletons, meshySplitModes, meshyTextureModels,
  meshyToolPromptLimit, meshyToolReasons, meshyToolTakesText, meshyUvModes, resolveMeshyTool } from './meshy-tools.mjs';
import { formatDuration, runElapsed } from '../timing.mjs';
import { plural, t } from './i18n.mjs';
import './model3d-node.css';

const noInputs = Object.freeze({ models: [], images: [] });
const busy = run => ['running', 'queued'].includes(run?.status);
const money = value => value.toFixed(2);
const opLabels = { edit: 'Edit', retexture: 'Retexture', rig: 'Rig', animate: 'Animate', uv: 'UV Unwrap', split: 'Auto Split', repair: 'Repair for printing', analyze: 'Check printability', relief: 'Relief' };
const placeholders = { edit: 'Change to make', retexture: 'Texture prompt', animate: 'Motion prompt', split: 'Parts to split into' };
const printerLabels = { fdm: 'FDM', sla: 'SLA', full_color: 'Full color' };
const statusLabels = { healthy: 'Ready to print', warning: 'Printable with warnings', error: 'Not ready to print', unknown: 'Could not check' };
// Analyze Printability's verdict from the node's last run (cloud/meshy-tools.mjs printabilityReport), as one line.
function reportLine(report) {
  if (!report || typeof report !== 'object') return '';
  return [t(statusLabels[report.status] || statusLabels.unknown),
    Number.isFinite(report.errors) && plural(report.errors, '{count} error', '{count} errors'), Number.isFinite(report.warnings) && plural(report.warnings, '{count} warning', '{count} warnings'),
    typeof report.watertight === 'boolean' && (report.watertight ? t('watertight') : t('has holes')), Number.isFinite(report.thin) && t('{percent}% thin walls', { percent: Math.round(report.thin * 100) }),
    Array.isArray(report.size) && `${report.size.join(' × ')} mm`].filter(Boolean).join(' · ');
}
const textureModelLabels = { 'meshy-7': 'Meshy 7', 'meshy-6-lite': 'Meshy 6 Lite', 'meshy-n1': 'Meshy N1' };
const uvLabels = { auto: 'Auto', preserve: 'Keep', regenerate: 'New' };
const bodyLabels = { biped: 'Biped', quadruped: 'Quadruped' };
const skeletonLabels = { mixamo: 'Mixamo', meshyrig: 'Meshy', ue5_mannequin: 'UE5 Mannequin', unity_humanoid: 'Unity Humanoid', max_biped: '3ds Max Biped', maya_human_ik: 'Maya HumanIK',
  blender_rigify_basic_human: 'Blender Rigify', cc5_hd_neutral_base: 'Character Creator 5', daz_genesis9: 'DAZ Genesis 9' };

// The operation's text, typed into the card like Meshy's prompt on the 3D card: a draft while the field has focus.
function ToolText({ id, text, label, limit, disabled, canvas }) {
  const [draft, setDraft] = useState(text), focused = useRef(false);
  useLayoutEffect(() => { if (!focused.current) setDraft(text); }, [text]);
  return <div className="controlnet-prompt mesh-prompt" data-text={draft}><textarea className="extract-what nowheel" rows={1} maxLength={limit} value={draft} disabled={disabled} aria-label={label} placeholder={label}
    onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; }} onKeyDown={event => event.stopPropagation()}
    onChange={event => { setDraft(event.target.value); canvas.editText(id, event.target.value); }}/></div>;
}

// Moves from Meshy's free animation library (GET /api/meshy/animations): a search field, the matches by name, and the
// chosen moves in the order they play. A move's GIF preview shows while it is pointed at.
function MovePicker({ chosen, rig, disabled, onChange }) {
  const [search, setSearch] = useState(''), [found, setFound] = useState(null), [error, setError] = useState(''), [preview, setPreview] = useState(null), [names, setNames] = useState(new Map());
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/meshy/animations?rig=${rig}${search.trim() ? `&search=${encodeURIComponent(search.trim())}` : ''}`, { credentials: 'same-origin' });
        const body = await response.json().catch(() => ({}));
        if (!live) return;
        if (!response.ok) { setError(body.error || t('Could not load Meshy’s animation library. Try again.')); return; }
        setError(''); setFound(body.animations); setNames(current => new Map([...current, ...body.animations.map(move => [move.id, move])]));
      } catch { if (live) setError(t('Could not load Meshy’s animation library. Try again.')); }
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [search, rig]);
  const toggle = move => onChange(chosen.includes(move.id) ? chosen.filter(item => item !== move.id) : chosen.length < maxMeshyActions ? [...chosen, move.id] : chosen);
  // Chosen moves play in this order, so each chip shows its place; the library is a short scrolling list of names.
  return <div className="meshy-moves">
    {chosen.length > 0 && <ol className="meshy-chosen" aria-label={t('Chosen moves')}>{chosen.map((id, index) => <li key={id} title={names.get(id)?.name}><span className="meshy-chosen-number">{index + 1}</span>
      <span className="meshy-chosen-name">{names.get(id)?.name || `#${id}`}</span>
      <button type="button" disabled={disabled} aria-label={t('Remove move')} onClick={() => onChange(chosen.filter(item => item !== id))}>×</button></li>)}</ol>}
    <input className="meshy-search" type="search" value={search} disabled={disabled} placeholder={t('Search moves')} aria-label={t('Search moves')} onChange={event => setSearch(event.target.value)} onKeyDown={event => event.stopPropagation()}/>
    {error ? <small className="mesh-issue">{error}</small> : <div className="meshy-library">
      <ul className="meshy-found nowheel" aria-label={t('Moves')} onPointerLeave={() => setPreview(null)} onWheel={event => event.stopPropagation()}>{(found || []).slice(0, 80).map(move =>
        <li key={move.id}><button type="button" aria-pressed={chosen.includes(move.id)} title={move.name} disabled={disabled || (!chosen.includes(move.id) && chosen.length >= maxMeshyActions)}
          onPointerEnter={() => setPreview(move)} onFocus={() => setPreview(move)} onClick={() => toggle(move)}>{move.name}</button></li>)}</ul>
      {preview?.preview && <img className="meshy-move-preview" src={preview.preview} alt="" referrerPolicy="no-referrer"/>}
    </div>}
  </div>;
}

// The Meshy tools card: the Retopology card's layout (src/RetopoPrompt.jsx), with an Operation picker and only the
// chosen operation's settings.
export function MeshyToolPrompt({ id, data, assetUrl, Icon }) {
  const canvas = useCanvas(), detail = useDetail(id);
  const state = useCanvasValue(state => {
    const run = state.latestRun.get(id), active = busy(run);
    return { inputs: state.meshyToolInputs?.get(id) || noInputs, active, starting: nodeStarting(state.starting, id), runId: run?.id, status: run?.status, error: run?.error, byName: run?.by?.name,
      timer: active ? formatDuration(runElapsed(run, state.now)) : '', report: run?.report, readOnly: state.readOnly, ready: state.model3dReady, note: state.model3dNote, meshyApi: state.model3dMeshy, userName: state.userName };
  }, shallowEqual);
  const resolved = resolveMeshyTool({ data }, state.inputs.models, state.inputs.images, { meshyApi: state.meshyApi }), { op, applied } = resolved, pending = state.active || state.starting;
  const light = detail !== 'full', disabled = state.readOnly || pending || light, set = change => canvas.setMeshyTool(id, change);
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node model3d-prompt-collapsed">
    <i {...lodHandleProps('target')}/><Icon name="cube" size={26}/>{pending && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  const price = money(resolved.usd || resolved.callUsd), blocked = !state.ready || resolved.blocked;
  const runTip = !state.ready ? state.note : resolved.blocked ? t(resolved.issues[0].reason) : t('{operation} with Meshy · about ${price}', { operation: t(opLabels[op]), price });
  const canCancel = state.starting || state.byName === state.userName, hidden = data.settingsHidden === true, toggle = hidden ? t('Show settings') : t('Hide settings');
  const failed = ['error', 'failed'].includes(state.status) && <div className="node-error" role="alert">{t(state.error)}</div>;
  const settingsToggle = <button className="text-node-collapse mesh-settings-toggle nodrag" type="button" aria-expanded={!hidden} aria-label={toggle} data-tooltip={toggle} disabled={light || state.readOnly} onClick={() => set({ settingsHidden: hidden ? undefined : true })}><Icon name="chevron" size={15}/></button>;
  const chips = <label className="mesh-field meshy-operation"><span>{t('Operation')}</span><select value={op} disabled={disabled} data-analytics-name="Meshy tools operation" onChange={event => set({ meshyOp: event.target.value })}>
    {meshyOps.map(key => <option key={key} value={key}>{t(opLabels[key])}</option>)}</select></label>;
  const takesText = meshyToolTakesText(op, applied);
  const number = (key, min, max, step, placeholder) => <input type="number" min={min} max={max} step={step} value={applied[key] ?? ''} placeholder={placeholder} disabled={disabled} onKeyDown={event => event.stopPropagation()}
    onChange={event => { const value = Number(event.target.value); set({ [key]: event.target.value === '' || !(value >= min && value <= max) ? undefined : value }); }}/>;
  const { models, images } = state.inputs;
  const body = hidden ? <div className="mesh-body mesh-compact nodrag nopan">
    <div className="upscale-settings mesh-models"><div className="upscale-options"><span data-on="">{t(opLabels[op])}</span></div>{settingsToggle}</div>{failed}
  </div> : <div className="mesh-body nodrag nopan" inert={light ? '' : undefined}>
    <div className="upscale-settings mesh-models">{chips}{settingsToggle}</div>
    <section className="mesh-inputs" aria-label={t('Inputs')}>
      {[...models, ...images].length ? [...models, ...images].map(item => <div key={item.nodeId} className="mesh-input">
        {(item.model ? item.poster : item.asset) ? <img src={assetUrl(item.model ? item.poster : item.asset)} alt="" loading="lazy" draggable="false"/> : <span className="mesh-input-empty"/>}
        <span className="mesh-input-name">{item.label}</span>
        <button type="button" className="mesh-input-remove" disabled={disabled} aria-label={t('Disconnect {name}', { name: item.label })} data-tooltip={t('Disconnect {name}', { name: item.label })} onClick={() => canvas.disconnectModel3d(id, item.nodeId)}><Icon name="close" size={12}/></button>
      </div>) : <p className="mesh-empty">{op === 'relief' ? t('Connect an image.') : t('Connect a 3D model.')}</p>}
      {takesText && <ToolText id={id} text={data.text || ''} label={t(placeholders[op])} limit={meshyToolPromptLimit(op)} disabled={disabled} canvas={canvas}/>}
    </section>
    <div className="mesh-settings">
      {op === 'retexture' && <>
        <label className="mesh-field"><span>{t('Texture model')}</span><select value={applied.toolTextureModel} disabled={disabled} onChange={event => set({ toolTextureModel: event.target.value })}>{meshyTextureModels.map(key => <option key={key} value={key}>{textureModelLabels[key]}</option>)}</select></label>
        <Segments label={t('Resolution')} value={applied.toolTextureResolution} disabled={disabled} onChange={value => set({ toolTextureResolution: value })}
          options={(applied.toolTextureModel === 'meshy-7' ? ['2k', '4k', '8k'] : ['2k']).map(key => [key, key.toUpperCase()])}/>
        {applied.toolPbr !== undefined && <label className="mesh-check mesh-pbr"><input type="checkbox" checked={applied.toolPbr} disabled={disabled} onChange={event => set({ toolPbr: event.target.checked })}/>{t('PBR materials')}</label>}
        <Segments label={t('UVs')} value={applied.toolUv} disabled={disabled} onChange={value => set({ toolUv: value })} options={meshyUvModes.map(key => [key, t(uvLabels[key])])}/>
      </>}
      {op === 'rig' && <>
        <Segments label={t('Body')} value={applied.toolBody} disabled={disabled} onChange={value => set({ toolBody: value })} options={meshyBodies.map(key => [key, t(bodyLabels[key])])}/>
        {applied.toolSkeleton && <label className="mesh-field"><span>{t('Skeleton')}</span><select value={applied.toolSkeleton} disabled={disabled} onChange={event => set({ toolSkeleton: event.target.value })}>{meshySkeletons.map(key => <option key={key} value={key}>{skeletonLabels[key]}</option>)}</select></label>}
        <label className="mesh-field"><span>{t('Height, m')}</span><input type="number" min=".01" max="1000" step=".01" value={applied.toolHeight ?? ''} placeholder={t('As is')} disabled={disabled} onKeyDown={event => event.stopPropagation()}
          onChange={event => { const value = Number(event.target.value); set({ toolHeight: event.target.value === '' || !(value >= .01 && value <= 1000) ? undefined : value }); }}/></label>
        {applied.toolFingers !== undefined && <label className="mesh-check mesh-pbr"><input type="checkbox" checked={applied.toolFingers} disabled={disabled} onChange={event => set({ toolFingers: event.target.checked })}/>{t('Fingers')}</label>}
      </>}
      {op === 'animate' && <>
        <Segments label={t('Motion')} value={applied.toolMotion} disabled={disabled} onChange={value => set({ toolMotion: value })} options={[['library', t('Library')], ['text', t('From text')]]}/>
        {applied.toolMotion === 'text' ? <>
          <label className="mesh-field"><span>{t('Seconds')}</span><input type="number" min="2" max="10" step=".5" value={applied.toolDuration} disabled={disabled} onKeyDown={event => event.stopPropagation()}
            onChange={event => { const value = Number(event.target.value); if (value >= 2 && value <= 10 && Number.isInteger(value * 2)) set({ toolDuration: value }); }}/></label>
          <Segments label={t('Quality')} value={applied.toolMotionMode} disabled={disabled} onChange={value => set({ toolMotionMode: value })} options={meshyMotionModes.map(key => [key, key === 'prime' ? 'Prime' : 'Swift'])}/>
        </> : <>
          <MovePicker chosen={applied.toolActions} rig={models[0]?.toolSettings?.body === 'quadruped' ? 'quadruped' : 'biped'} disabled={disabled} onChange={value => set({ toolActions: value.length ? value : undefined })}/>
          <Segments label={t('Frame rate')} value={applied.toolFps ?? 'meshy'} disabled={disabled} onChange={value => set({ toolFps: value === 'meshy' ? undefined : value })}
            options={[['meshy', t('Auto')], ...meshyFpsOptions.map(fps => [fps, String(fps)])]}/>
        </>}
      </>}
      {op === 'split' && <>
        <Segments label={t('Split')} value={applied.toolSplitMode} disabled={disabled} onChange={value => set({ toolSplitMode: value })} options={meshySplitModes.map(key => [key, key === 'auto' ? t('Auto') : t('By parts')])}/>
        <Segments label={t('Layout')} value={applied.toolLayout} disabled={disabled} onChange={value => set({ toolLayout: value })} options={meshyLayouts.map(key => [key, key === 'assembled' ? t('Assembled') : t('On a plate')])}/>
        <label className="mesh-check mesh-pbr"><input type="checkbox" checked={applied.toolKeepTexture} disabled={disabled} onChange={event => set({ toolKeepTexture: event.target.checked })}/>{t('Keep texture')}</label>
        <label className="mesh-check mesh-pbr"><input type="checkbox" checked={applied.toolConnectors} disabled={disabled} onChange={event => set({ toolConnectors: event.target.checked })}/>{t('Connectors')}</label>
      </>}
      {(op === 'repair' || op === 'analyze') && <>
        <Segments label={t('Printer')} value={applied.toolPrinter} disabled={disabled} onChange={value => set({ toolPrinter: value })} options={meshyPrinters.map(key => [key, t(printerLabels[key])])}/>
        <label className="mesh-field"><span>{t('Print height, mm')}</span>{number('toolPrintHeight', 1, 1000, 1, t('As is'))}</label>
      </>}
      {op === 'relief' && <>
        <Segments label={t('Carving')} value={applied.toolRelief} disabled={disabled} onChange={value => set({ toolRelief: value })} options={meshyReliefs.map(key => [key, key === 'high' ? t('Deep') : t('Shallow')])}/>
        <Segments label={t('Style')} value={applied.toolCarving} disabled={disabled} onChange={value => set({ toolCarving: value })} options={meshyCarvings.map(key => [key, key === 'emboss' ? t('Raised') : t('Engraved')])}/>
        <Segments label={t('Bend')} value={applied.toolBend} disabled={disabled} onChange={value => set({ toolBend: value })} options={meshyBends.map(key => [key, key === 'off' ? t('Flat') : key === 'convex' ? t('Convex') : t('Concave')])}/>
        <label className="mesh-field"><span>{t('Size, mm')}</span>{number('toolReliefSize', 20, 250, 1)}</label>
        <label className="mesh-check mesh-pbr"><input type="checkbox" checked={applied.toolColor} disabled={disabled} onChange={event => set({ toolColor: event.target.checked })}/>{t('Color from the image')}</label>
      </>}
    </div>
    {op === 'analyze' && state.report && <small className="mesh-note" role="status">{reportLine(state.report)}</small>}
    {resolved.issues.filter(issue => issue.reason !== meshyToolReasons.none).slice(0, 2).map((issue, index) => <small className="mesh-issue" role="alert" key={index}>{t(issue.reason)}</small>)}
    {!state.ready && state.note && <small className="mesh-issue">{state.note}</small>}
    {failed}
  </div>;
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node model3d-prompt meshy-tool-prompt${light ? ' lod-node' : ''}${pending ? ' working' : ''}`}>
    {light ? <Port type="target" label={t('Connect a 3D model and images')}/> : <Handle type="target" position={Position.Left} aria-label={t('Connect a 3D model and images')}/>}
    <header className="node-drag"><span className="describe-label"><Icon name="cube" size={14}/>{t('Meshy tools')}</span>
      <div className="run-controls nodrag" inert={light ? '' : undefined}><div className="generate-slot">{pending && <span className="generation-label" role="status">{t('Generating 3D')}… {state.timer}</span>}
        <button className={`run-button nano${pending ? ' run-pending' : ''}`} type="button" data-analytics-name="Run Meshy tool" aria-label={runTip} data-tooltip={runTip} disabled={state.readOnly || pending || blocked} onClick={event => canvas.run(id, null, event)}>
          {pending ? <i className="model-spinner" aria-hidden="true"/> : <span aria-hidden="true">▶</span>}<span>≈${price}</span></button></div>
        {pending && canCancel && state.active && <button className="run-cancel" type="button" onClick={() => canvas.cancel(state.runId)}>{t('Cancel')}</button>}</div>
      <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} disabled={light} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button></header>
    {body}{light ? <Port type="source"/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}
