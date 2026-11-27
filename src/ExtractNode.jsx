import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual, nodeStarting } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { lodHandleProps } from './canvas.mjs';
import { Port } from './port.jsx';
import { useCanvasImage } from './canvas-image-hooks.jsx';
import { extractModeOf, extractUsd, maxExtractImages } from '../graph.mjs';
import { formatDuration, runElapsed } from '../timing.mjs';
import { plural, t } from './i18n.mjs';
import './split-node.css';

const noImages = [];
const busy = run => ['running', 'queued'].includes(run?.status);
const modes = [['cutout', 'Cut-out', 'Each thing on a transparent background, by its outline'], ['box', 'Rectangle', 'The rectangle round each thing, with what is behind it']];

// What to extract, typed into the card: kept as a draft while the field has focus, so a teammate's edit cannot move the
// cursor, and saved as the person types. A new node puts the cursor here.
function WhatField({ id, text, disabled, canvas, focus }) {
  const [draft, setDraft] = useState(text), focused = useRef(false), field = useRef(null);
  useLayoutEffect(() => { if (!focused.current) setDraft(text); }, [text]);
  useEffect(() => { if (!focus) return; field.current?.focus({ preventScroll: true }); canvas.clearFocus(); }, [focus]);
  return <input ref={field} className="extract-what" type="text" maxLength={200} value={draft} disabled={disabled} aria-label={t('What to extract')} placeholder={t('What to extract, such as characters')}
    onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; }} onChange={event => { setDraft(event.target.value); canvas.editText(id, event.target.value); }}
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); }}/>;
}

const Thumb = ({ asset, assetUrl, light, create }) => {
  const image = useCanvasImage(assetUrl(asset), { small: true, create: create || !light });
  return image.src ? <img src={image.src} alt="" referrerPolicy="no-referrer" draggable="false"/> : <span className="extract-thumb-empty"/>;
};

// An Extract node finds what its text names in each connected image with SAM 3 on fal.ai and cuts every one out of the
// original pixels into its own image node. Its run and price follow Upscale's; zoomed out it draws the same rows as plain
// shapes, so its size and links stay put.
export function ExtractNode({ id, data, assetUrl, Icon }) {
  const canvas = useCanvas(), detail = useDetail(id);
  const state = useCanvasValue(state => {
    const run = state.latestRun.get(id), active = busy(run);
    return { images: state.extractInputs?.get(id) || noImages, active, starting: nodeStarting(state.starting, id), runId: run?.id, status: run?.status, error: run?.error, byName: run?.by?.name,
      timer: active ? formatDuration(runElapsed(run, state.now)) : '', readOnly: state.readOnly, ready: state.extractReady, note: state.extractNote, falReady: state.falReady, userName: state.userName,
      create: state.detail !== 'tiny' || !state.crowded, focus: state.focusId === id };
  }, shallowEqual);
  const light = detail !== 'full', pending = state.active || state.starting, mode = extractModeOf({ data }), what = String(data.text || '').trim(), count = state.images.length;
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node split-node-collapsed">
    <i {...lodHandleProps('target')}/><Icon name="extract" size={26}/>{pending && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  const unset = !state.falReady, tooMany = count > maxExtractImages, price = `≈$${(count * extractUsd).toFixed(3).replace(/0$/, '')}`;
  const tip = unset ? t('Extract isn’t set up on this site. Ask the site owner to add a fal.ai key.') : !count ? t('Connect an image first') : tooMany ? t('Connect at most {count} images', { count: maxExtractImages })
    : !what ? t('Write what to extract, such as “characters”.') : !state.ready ? state.note : plural(count, 'Extract from {count} image · {price}', 'Extract from {count} images · {price}', { price });
  const blocked = unset || !count || tooMany || !what || !state.ready, canCancel = state.starting || state.byName === state.userName;
  const runLabel = <>{pending ? <i className="model-spinner" aria-hidden="true"/> : <Icon name="play" size={12}/>}<span>{count && !tooMany ? `${plural(count, '{count} image', '{count} images')} · ${price}` : t('Extract')}</span></>;
  const failed = ['error', 'failed'].includes(state.status) || (state.status === 'completed' && state.error);
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node split-node extract-node${light ? ' lod-node' : ''}${pending ? ' working' : ''}`}>
    {light ? <Port type="target" label={t('Connect images to extract from')}/> : <Handle type="target" position={Position.Left} aria-label={t('Connect images to extract from')}/>}
    <header className="node-drag"><span className="describe-label"><Icon name="extract" size={14}/>{t('Extract')}</span>
      <div className="run-controls nodrag"><div className="generate-slot">{pending && <span className="generation-label" role="status">{state.starting && !state.active ? t('Starting…') : canCancel ? `${t('Extracting')}… ${state.timer}` : `${t('Extracting')}… (${state.byName})`}</span>}
        {light ? <span className={`run-button nano${pending ? ' run-pending' : ''}`}>{runLabel}</span>
          : <button className={`run-button nano${pending ? ' run-pending' : ''}`} type="button" data-analytics-name="Extract" aria-label={tip} data-tooltip={tip} disabled={state.readOnly || pending || blocked} onClick={event => canvas.run(id, null, event)}>{runLabel}</button>}</div>
        {!light && pending && canCancel && state.active && <button className="run-cancel" type="button" onClick={() => canvas.cancel(state.runId)}>{t('Cancel')}</button>}</div>
      {light ? <span className="text-node-collapse"/> : <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button>}</header>
    <div className="split-body nodrag nopan">
      <div className="extract-what-row">{light ? <span className="extract-what">{what || <em>{t('What to extract, such as characters')}</em>}</span>
        : <WhatField id={id} text={String(data.text || '')} disabled={state.readOnly || pending} canvas={canvas} focus={state.focus}/>}</div>
      <div className="upscale-settings split-settings"><div className="upscale-options" role="radiogroup" aria-label={t('Cut')}>{modes.map(([value, label, hint]) => light
        ? <span key={value} data-on={mode === value || undefined}>{t(label)}</span>
        : <button type="button" role="radio" key={value} aria-checked={mode === value} data-tooltip={t(hint)} disabled={state.readOnly || pending} data-analytics-name={`Extract cut: ${label}`} onClick={() => canvas.setExtract(id, value)}>{t(label)}</button>)}</div></div>
      <section className="split-inputs" aria-label={t('Inputs')}>
        {count ? state.images.map(image => <div key={image.nodeId} className="extract-input">
          {image.asset ? <Thumb asset={image.asset} assetUrl={assetUrl} light={light} create={state.create}/> : <span className="extract-thumb-empty"/>}
          <span className="split-input-number">#{image.number}</span><span className="split-input-name">{image.label}</span>
          {light ? <span className="split-input-remove"/> : <button type="button" className="split-input-remove" disabled={state.readOnly || pending} aria-label={t('Disconnect image #{number}', { number: image.number })} data-tooltip={t('Disconnect image #{number}', { number: image.number })} onClick={() => canvas.disconnectSplit(id, image.nodeId)}><Icon name="close" size={12}/></button>}
        </div>) : <p className="split-empty">{t('Connect 1–{count} images.', { count: maxExtractImages })}</p>}
      </section>
      {tooMany && <small className="split-issue" role="alert">{t('Connect at most {count} images', { count: maxExtractImages })}</small>}
      {!light && unset && <small className="split-issue">{t('Extract isn’t set up on this site. Ask the site owner to add a fal.ai key.')}</small>}
      {!light && !unset && !state.ready && state.note && <small className="split-issue">{state.note}</small>}
      {failed && <div className="node-error" role="alert">{t(state.error)}</div>}
    </div>
    {light ? <Port type="source"/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}
