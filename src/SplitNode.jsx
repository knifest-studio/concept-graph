import React, { useLayoutEffect, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { lodHandleProps } from './canvas.mjs';
import { maxSplitImages, splitGrid } from '../graph.mjs';
import { maxSplitSide, splitPresets, validSplit } from './storyboard-split.mjs';
import { plural, t } from './i18n.mjs';
import './split-node.css';

const noImages = [], idle = {};
const sideValue = value => { const number = Number(value); return Number.isInteger(number) ? number : NaN; };

// Rows or columns as typed: only a draft until Enter or leaving the field, so a half-typed number is never stored. A side
// that would leave a single panel goes back to the stored one.
function SideField({ label, value, other, disabled, save }) {
  const [draft, setDraft] = useState(String(value));
  useLayoutEffect(() => { setDraft(String(value)); }, [value]);
  const commit = () => { const number = sideValue(draft); if (number !== value && validSplit(...other(number))) save(number); else setDraft(String(value)); };
  return <label className="split-side"><span>{label}</span><input type="number" inputMode="numeric" min="1" max={maxSplitSide} step="1" value={draft} disabled={disabled}
    onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); }}/></label>;
}

// Even lines over a thumbnail show the chosen grid; trimming only moves the cuts onto the gutters nearby.
const GridLines = ({ rows, columns }) => <span className="split-lines" aria-hidden="true">
  {Array.from({ length: rows - 1 }, (_, index) => <i key={`r${index}`} style={{ top: `${(index + 1) * 100 / rows}%` }}/>)}
  {Array.from({ length: columns - 1 }, (_, index) => <b key={`c${index}`} style={{ left: `${(index + 1) * 100 / columns}%` }}/>)}
</span>;

// A Split grid node cuts every connected image into the same grid, with no generator and no cost. The card grows with its
// images; zoomed out it draws the same rows, inert, so its size and links stay put.
export function SplitNode({ id, data, assetUrl, Icon }) {
  const canvas = useCanvas(), detail = useDetail(id);
  const state = useCanvasValue(state => ({ images: state.splitInputs?.get(id) || noImages, split: state.splitting?.get(id) || idle, readOnly: state.readOnly }), shallowEqual);
  const { rows, columns, trim } = splitGrid(data), light = detail !== 'full', busy = state.split.count !== undefined, disabled = state.readOnly || busy || light;
  const count = state.images.length * rows * columns, tooMany = state.images.length > maxSplitImages, set = change => canvas.setSplit(id, change);
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node split-node-collapsed">
    <i {...lodHandleProps('target')}/><Icon name="split" size={26}/>{busy && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  const tip = !state.images.length ? t('Connect an image first') : tooMany ? t('Connect at most {count} images', { count: maxSplitImages }) : plural(count, 'Split into {count} image', 'Split into {count} images');
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node split-node${light ? ' lod-node' : ''}${busy ? ' working' : ''}`}>
    {light ? <i {...lodHandleProps('target')}/> : <Handle type="target" position={Position.Left} aria-label={t('Connect images to split')}/>}
    <header className="node-drag"><span className="describe-label"><Icon name="split" size={14}/>{t('Split grid')}</span>
      <div className="run-controls nodrag" inert={light || undefined}><div className="generate-slot">{busy && <span className="generation-label" role="status">{t('Splitting… {done} of {count}', { done: state.split.done, count: state.split.count })}</span>}
        <button className={`run-button nano${busy ? ' run-pending' : ''}`} type="button" data-analytics-name="Split images" aria-label={tip} data-tooltip={tip} disabled={state.readOnly || busy || !state.images.length || tooMany} onClick={event => canvas.run(id, null, event)}>
          {busy ? <i className="model-spinner" aria-hidden="true"/> : <Icon name="play" size={12}/>}<span>{state.images.length && !tooMany ? plural(count, '{count} image', '{count} images') : t('Split')}</span></button></div></div>
      <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} disabled={light} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button></header>
    <div className="split-body nodrag nopan" inert={light || undefined}>
      <div className="upscale-settings split-settings">
        <div className="upscale-options" role="radiogroup" aria-label={t('Grid')}>{splitPresets.map(([presetRows, presetColumns]) => <button type="button" role="radio" key={`${presetRows}x${presetColumns}`} disabled={disabled}
          aria-checked={rows === presetRows && columns === presetColumns} aria-label={t('Rows: {rows}, columns: {columns}', { rows: presetRows, columns: presetColumns })}
          onClick={() => set({ splitRows: presetRows, splitColumns: presetColumns })}>{presetRows} × {presetColumns}</button>)}</div>
      </div>
      <div className="split-custom-row">
        <SideField label={t('Rows')} value={rows} other={value => [value, columns]} disabled={disabled} save={value => set({ splitRows: value })}/>
        <span className="split-times" aria-hidden="true">×</span>
        <SideField label={t('Columns')} value={columns} other={value => [rows, value]} disabled={disabled} save={value => set({ splitColumns: value })}/>
        <label className="mesh-check split-trim"><input type="checkbox" checked={trim} disabled={disabled} onChange={event => set({ splitTrim: event.target.checked })}/>{t('Trim gutters and margins')}</label>
      </div>
      <section className="split-inputs" aria-label={t('Inputs')}>
        {state.images.length ? state.images.map(image => <div key={image.nodeId} className="split-input">
          <span className="split-thumb" style={{ aspectRatio: `1 / ${image.aspect || 1}` }}>{image.asset && <img src={assetUrl(image.asset)} alt="" loading="lazy" draggable="false"/>}<GridLines rows={rows} columns={columns}/></span>
          <span className="split-input-number">#{image.number}</span><span className="split-input-name">{image.label}</span>
          <button type="button" className="split-input-remove" disabled={disabled} aria-label={t('Disconnect image #{number}', { number: image.number })} data-tooltip={t('Disconnect image #{number}', { number: image.number })} onClick={() => canvas.disconnectSplit(id, image.nodeId)}><Icon name="close" size={12}/></button>
        </div>) : <p className="split-empty">{t('Connect 1–{count} images.', { count: maxSplitImages })}</p>}
      </section>
      {tooMany && <small className="split-issue" role="alert">{t('Connect at most {count} images', { count: maxSplitImages })}</small>}
      {state.split.error && <div className="node-error" role="alert">{t(state.split.error)}</div>}
    </div>
    {light ? <i {...lodHandleProps('source')}/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}
