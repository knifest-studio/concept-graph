import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual, nodeStarting } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { lodHandleProps } from './canvas.mjs';
import { Port } from './port.jsx';
import { Segments } from './RetopoPrompt.jsx';
import { maxMocapSeconds, mocapFpsOptions, mocapTypes, resolveMocap } from './mocap-generation.mjs';
import { formatDuration, runElapsed } from '../timing.mjs';
import { language, t } from './i18n.mjs';
import './model3d-node.css';

const noVideos = [];
const busy = run => ['running', 'queued'].includes(run?.status);
const money = value => value.toFixed(2);
const seconds = value => Number(value).toLocaleString(language(), { maximumFractionDigits: 1 });
const bodyLabels = { full_body: 'Full body', upper_body: 'Upper body' };

// The Mocap card: the Retopology card's layout (src/RetopoPrompt.jsx), fed by one video and making one animated FBX.
export function MocapPrompt({ id, data, assetUrl, Icon }) {
  const canvas = useCanvas(), detail = useDetail(id);
  const state = useCanvasValue(state => {
    const run = state.latestRun.get(id), active = busy(run);
    return { videos: state.mocapInputs?.get(id) || noVideos, active, starting: nodeStarting(state.starting, id), runId: run?.id, status: run?.status, error: run?.error, byName: run?.by?.name,
      timer: active ? formatDuration(runElapsed(run, state.now)) : '', readOnly: state.readOnly, ready: state.mocapReady, note: state.mocapNote, userName: state.userName };
  }, shallowEqual);
  const resolved = resolveMocap({ data }, state.videos), { applied } = resolved, pending = state.active || state.starting;
  const light = detail !== 'full', disabled = state.readOnly || pending || light, set = change => canvas.setMocap(id, change);
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node model3d-prompt-collapsed">
    <i {...lodHandleProps('target')}/><Icon name="mocap" size={26}/>{pending && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  // A clip of unknown length is reserved at its 30-second price: the button says "up to".
  const price = money(resolved.usd), known = !!resolved.duration, blocked = !state.ready || resolved.blocked;
  const runTip = !state.ready ? state.note : resolved.blocked ? t(resolved.issues[0].reason)
    : known ? t('Capture motion from {seconds} s of video with AIMoCap · about ${price}', { seconds: resolved.seconds, price }) : t('Capture motion with AIMoCap · up to ${price}', { price });
  const canCancel = state.starting || state.byName === state.userName;
  const failed = ['error', 'failed'].includes(state.status) && <div className="node-error" role="alert">{t(state.error)}</div>;
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node model3d-prompt mocap-prompt${light ? ' lod-node' : ''}${pending ? ' working' : ''}`}>
    {light ? <Port type="target" label={t('Connect a video to capture its motion')}/> : <Handle type="target" position={Position.Left} aria-label={t('Connect a video to capture its motion')}/>}
    <header className="node-drag"><span className="describe-label"><Icon name="mocap" size={14}/>{t('Mocap')}</span>
      <div className="run-controls nodrag" inert={light ? '' : undefined}><div className="generate-slot">{pending && <span className="generation-label" role="status">{t('Capturing motion')}… {state.timer}</span>}
        <button className={`run-button nano${pending ? ' run-pending' : ''}`} type="button" data-analytics-name="Capture motion" aria-label={runTip} data-tooltip={runTip} disabled={state.readOnly || pending || blocked} onClick={event => canvas.run(id, null, event)}>
          {pending ? <i className="model-spinner" aria-hidden="true"/> : <span aria-hidden="true">▶</span>}<span>{known ? `≈$${price}` : `≤$${price}`}</span></button></div>
        {pending && canCancel && state.active && <button className="run-cancel" type="button" onClick={() => canvas.cancel(state.runId)}>{t('Cancel')}</button>}</div>
      <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} disabled={light} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button></header>
    <div className="mesh-body nodrag nopan" inert={light ? '' : undefined}>
      <section className="mesh-inputs" aria-label={t('Inputs')}>
        {state.videos.length ? state.videos.map(video => <div key={video.nodeId} className="mesh-input">
          {video.poster ? <img src={assetUrl(video.poster)} alt="" loading="lazy" draggable="false"/> : <span className="mesh-input-empty"/>}<span className="mesh-input-number">#{video.number}</span>
          <span className="mesh-input-name">{video.duration ? `${video.label} · ${t('{seconds} s', { seconds: seconds(video.duration) })}` : video.label}</span>
          <button type="button" className="mesh-input-remove" disabled={disabled} aria-label={t('Disconnect video #{number}', { number: video.number })} data-tooltip={t('Disconnect video #{number}', { number: video.number })} onClick={() => canvas.disconnectModel3d(id, video.nodeId)}><Icon name="close" size={12}/></button>
        </div>) : <p className="mesh-empty">{t('Connect a video.')}</p>}
      </section>
      <div className="mesh-settings">
        <Segments label={t('Body')} value={applied.mocapType} disabled={disabled} onChange={value => set({ mocapType: value })} options={mocapTypes.map(key => [key, t(bodyLabels[key])])}/>
        <Segments label={t('Frame rate')} value={applied.mocapFps} disabled={disabled} onChange={value => set({ mocapFps: value })} options={mocapFpsOptions.map(fps => [fps, t('{fps} fps', { fps })])}/>
      </div>
      {resolved.trimmed && <small className="mesh-note">{t('Uses the first {seconds} s of the clip.', { seconds: maxMocapSeconds })}</small>}
      {resolved.issues.filter(issue => state.videos.length).map((issue, index) => <small className="mesh-issue" role="alert" key={index}>{t(issue.reason)}</small>)}
      {!state.ready && state.note && <small className="mesh-issue">{state.note}</small>}
      {failed}
    </div>
    {light ? <Port type="source"/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}
