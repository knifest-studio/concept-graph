import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual, nodeStarting } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { lodHandleProps } from './canvas.mjs';
import { Port } from './port.jsx';
import { useCanvasImage } from './canvas-image-hooks.jsx';
import { controlModes, controlnetEstimate, controlnetSize, controlPreprocessor, controlSettings, extractModeOf, extractUsd, maxControlCount, maxExtractImages, poseTask, poseUsd } from '../graph.mjs';
import { formatDuration, runElapsed } from '../timing.mjs';
import { language, plural, t } from './i18n.mjs';
import './split-node.css';

const noImages = [];
const busy = run => ['running', 'queued'].includes(run?.status);
const modes = [['cutout', 'Cut-out', 'Each thing on a transparent background, by its outline'], ['box', 'Rectangle', 'The rectangle round each thing, with what is behind it']];
const controlLabels = { pose: 'Pose', depth: 'Depth', canny: 'Edges' };
const mapTip = 'The connected images already contain a skeleton, depth map or edges. Skip preprocessing.';

// What to extract, typed into the card: kept as a draft while the field has focus, so a teammate's edit cannot move the
// cursor, and saved as the person types. A new node puts the cursor here.
function WhatField({ id, text, disabled, canvas, focus, control }) {
  const [draft, setDraft] = useState(text), focused = useRef(false), field = useRef(null);
  useLayoutEffect(() => { if (!focused.current) setDraft(text); }, [text]);
  useEffect(() => { if (!focus) return; field.current?.focus({ preventScroll: true }); canvas.clearFocus(); }, [focus]);
  const props = { ref: field, className: 'extract-what', value: draft, disabled,
    onFocus: () => { focused.current = true; }, onBlur: () => { focused.current = false; },
    onChange: event => { setDraft(event.target.value); canvas.editText(id, event.target.value); },
    onKeyDown: event => { event.stopPropagation(); if (!control && event.key === 'Enter') event.currentTarget.blur(); },
  };
  if (control) return <div className="controlnet-prompt" data-text={draft}><textarea {...props} rows={1} maxLength={100000} aria-label={t('Image prompt')} placeholder={t('Image prompt')}/></div>;
  return <input {...props} type="text" maxLength={200} aria-label={t('What to extract')} placeholder={t('What to extract, such as characters')}/>;
}

const Thumb = ({ asset, assetUrl, light, create }) => {
  const image = useCanvasImage(assetUrl(asset), { small: true, create: create || !light });
  return image.src ? <img src={image.src} alt="" referrerPolicy="no-referrer" draggable="false"/> : <span className="extract-thumb-empty"/>;
};

function ControlOptions({ id, data, light, disabled, canvas }) {
  const { mode, map, strength, count } = controlSettings(data), [draft, setDraft] = useState(strength);
  useLayoutEffect(() => { setDraft(strength); }, [strength]);
  const set = change => canvas.setImageControl(id, change);
  const setMode = change => set(data.controlMode === 'none' ? { controlMode: mode, controlMap: map, ...change } : change);
  const save = event => set({ controlStrength: Number(event.currentTarget.value) });
  return <div className="upscale-settings split-settings">
    <div className="upscale-options">
      <div className="upscale-options" role="radiogroup" aria-label={t('Control mode')}>{controlModes.map(value => light
        ? <span key={value} data-on={mode === value || undefined}>{t(controlLabels[value])}</span>
        : <button key={value} type="button" role="radio" aria-checked={mode === value} disabled={disabled}
          onClick={() => setMode({ controlMode: value })}>{t(controlLabels[value])}</button>)}</div>
      {light ? <span data-on={map || undefined}>{t('Ready map')}</span> : <button type="button" role="switch" aria-checked={map}
        data-tooltip={t(mapTip)} disabled={disabled} onClick={() => setMode({ controlMap: !map })}>{t('Ready map')}</button>}
    </div>
    <div className="controlnet-strength">
      <label>{t('Strength')} <output>{draft.toLocaleString(language(), { minimumFractionDigits: 2 })}</output></label>
      {light ? <i/> : <input type="range" min={0} max={1} step="any" value={draft} aria-label={t('Strength')} disabled={disabled}
        onChange={event => setDraft(Number(event.target.value))} onPointerUp={save} onKeyUp={save} onBlur={save} onKeyDown={event => event.stopPropagation()}/>}
    </div>
    <div className="controlnet-count"><label>{t('Images per input')}</label>
      <div className="upscale-options" role="radiogroup" aria-label={t('Images per input')}>{Array.from({ length: maxControlCount }, (_, index) => index + 1).map(value => light
        ? <span key={value} data-on={count === value || undefined}>{value}</span>
        : <button key={value} type="button" role="radio" aria-checked={count === value} disabled={disabled} onClick={() => set({ controlCount: value })}>{value}</button>)}</div>
    </div>
  </div>;
}

// These per-image fal tasks share the card, including its lightweight rows and ports.
function ImageTaskNode({ id, data, assetUrl, Icon, task }) {
  const pose = task === poseTask, control = !!task && !pose;
  const title = pose ? 'Pose' : control ? 'ControlNet' : 'Extract', icon = task || 'extract';
  const working = pose ? 'Detecting pose' : control ? 'Generating' : 'Extracting';
  const targetLabel = pose ? 'Connect an image to detect a pose.' : control ? 'Connect a control image.' : 'Connect images to extract from';
  const canvas = useCanvas(), detail = useDetail(id), settings = control && controlSettings(data);
  const state = useCanvasValue(state => {
    const run = state.latestRun.get(id), active = busy(run), images = state.extractInputs?.get(id) || noImages;
    const usd = control ? images.reduce((sum, image) => sum + controlnetEstimate(controlnetSize(image.pixels), settings.count,
      controlPreprocessor(settings, state.runById.get(image.runId)?.task === poseTask)), 0) : images.length * (pose ? poseUsd : extractUsd);
    return { images, usd, active, starting: nodeStarting(state.starting, id), runId: run?.id, status: run?.status, error: run?.error, byName: run?.by?.name,
      timer: active ? formatDuration(runElapsed(run, state.now)) : '', readOnly: state.readOnly, ready: task ? state.imageControl[task].ready : state.extractReady, note: task ? state.imageControl[task].note : state.extractNote, falReady: state.falReady, userName: state.userName,
      create: state.detail !== 'tiny' || !state.crowded, focus: state.focusId === id };
  }, shallowEqual);
  const light = detail !== 'full', pending = state.active || state.starting, mode = extractModeOf({ data }), what = String(data.text || '').trim(), count = state.images.length;
  const outputs = count * (control ? settings.count : 1), disabled = state.readOnly || pending;
  useEffect(() => { if (pose && state.focus) canvas.clearFocus(); }, [pose, state.focus, canvas]);
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node split-node-collapsed">
    <i {...lodHandleProps('target')}/><Icon name={icon} size={26}/>{pending && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  const unset = !state.falReady, tooMany = count > maxExtractImages;
  const price = `≈$${state.usd.toFixed(3).replace(/0$/, '')}`;
  const missingText = !pose && !what;
  const setup = task ? state.note : t('Extract isn’t set up on this site. Ask the site owner to add a fal.ai key.');
  const tip = unset ? setup : !count ? t('Connect an image first') : tooMany ? t('Connect at most {count} images', { count: maxExtractImages })
    : missingText ? t(control ? 'Write an image prompt first.' : 'Write what to extract, such as “characters”.') : !state.ready ? state.note
      : task ? `${t(title)} · ${plural(outputs, '{count} image', '{count} images')} · ${price}` : plural(count, 'Extract from {count} image · {price}', 'Extract from {count} images · {price}', { price });
  const blocked = unset || !count || tooMany || missingText || !state.ready, canCancel = state.starting || state.byName === state.userName;
  const runLabel = <>{pending ? <i className="model-spinner" aria-hidden="true"/> : <Icon name="play" size={12}/>}<span>{count && !tooMany ? `${plural(outputs, '{count} image', '{count} images')} · ${price}` : t(title)}</span></>;
  const failed = ['error', 'failed'].includes(state.status) || (state.status === 'completed' && state.error);
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node split-node extract-node${light ? ' lod-node' : ''}${pending ? ' working' : ''}`}>
    {light ? <Port type="target" label={t(targetLabel)}/> : <Handle type="target" position={Position.Left} aria-label={t(targetLabel)}/>}
    <header className="node-drag"><span className="describe-label"><Icon name={icon} size={14}/>{t(title)}</span>
      <div className="run-controls nodrag"><div className="generate-slot">{pending && <span className="generation-label" role="status">{state.starting && !state.active ? t('Starting…') : canCancel ? `${t(working)}… ${state.timer}` : `${t(working)}… (${state.byName})`}</span>}
        {light ? <span className={`run-button nano${pending ? ' run-pending' : ''}`}>{runLabel}</span>
          : <button className={`run-button nano${pending ? ' run-pending' : ''}`} type="button" data-analytics-name={title} aria-label={tip} data-tooltip={tip} disabled={disabled || blocked} onClick={event => canvas.run(id, null, event)}>{runLabel}</button>}</div>
        {!light && pending && canCancel && state.active && <button className="run-cancel" type="button" onClick={() => canvas.cancel(state.runId)}>{t('Cancel')}</button>}</div>
      {light ? <span className="text-node-collapse"/> : <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button>}</header>
    <div className="split-body nodrag nopan">
      {!pose && <div className="extract-what-row">{light ? <span className={`extract-what${control ? ' controlnet-prompt-light' : ''}`}>{(control ? data.text : what) || <em>{t(control ? 'Image prompt' : 'What to extract, such as characters')}</em>}</span>
        : <WhatField id={id} text={String(data.text || '')} disabled={disabled} canvas={canvas} focus={state.focus} control={control}/>}</div>}
      {pose ? <div className="upscale-settings split-settings"><div className="upscale-options">
        {light ? <span data-on={data.poseHands || undefined}>{t('Hands and face')}</span> : <button type="button" role="switch" aria-checked={!!data.poseHands}
          disabled={disabled} onClick={() => canvas.setImageControl(id, { poseHands: !data.poseHands })}>{t('Hands and face')}</button>}
      </div></div> : control ? <ControlOptions id={id} data={data} light={light} disabled={disabled} canvas={canvas}/>
        : <div className="upscale-settings split-settings"><div className="upscale-options" role="radiogroup" aria-label={t('Cut')}>{modes.map(([value, label, hint]) => light
        ? <span key={value} data-on={mode === value || undefined}>{t(label)}</span>
        : <button type="button" role="radio" key={value} aria-checked={mode === value} data-tooltip={t(hint)} disabled={disabled} data-analytics-name={`Extract cut: ${label}`} onClick={() => canvas.setExtract(id, value)}>{t(label)}</button>)}</div></div>}
      <section className="split-inputs" aria-label={t('Inputs')}>
        {count ? state.images.map(image => <div key={image.nodeId} className="extract-input">
          {image.asset ? <Thumb asset={image.asset} assetUrl={assetUrl} light={light} create={state.create}/> : <span className="extract-thumb-empty"/>}
          <span className="split-input-number">#{image.number}</span><span className="split-input-name">{image.label}</span>
          {light ? <span className="split-input-remove"/> : <button type="button" className="split-input-remove" disabled={state.readOnly || pending} aria-label={t('Disconnect image #{number}', { number: image.number })} data-tooltip={t('Disconnect image #{number}', { number: image.number })} onClick={() => canvas.disconnectSplit(id, image.nodeId)}><Icon name="close" size={12}/></button>}
        </div>) : <p className="split-empty">{t('Connect 1–{count} images.', { count: maxExtractImages })}</p>}
      </section>
      {tooMany && <small className="split-issue" role="alert">{t('Connect at most {count} images', { count: maxExtractImages })}</small>}
      {!light && unset && <small className="split-issue">{setup}</small>}
      {!light && !unset && !state.ready && state.note && <small className="split-issue">{state.note}</small>}
      {failed && <div className="node-error" role="alert">{t(state.error)}</div>}
    </div>
    {light ? <Port type="source"/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}

export const ExtractNode = props => <ImageTaskNode {...props}/>;
export const ImageControlNode = props => <ImageTaskNode {...props} task={props.data.task}/>;
