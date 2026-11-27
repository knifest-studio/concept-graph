import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { lodHandleProps } from './canvas.mjs';
import { Port } from './port.jsx';
import { maxSplitImages, splitGrid } from '../graph.mjs';
import { maxSplitSide, splitPresets, validSplit } from './storyboard-split.mjs';
import { knownCut, previewCut } from './split-panels.mjs';
import { useCanvasImage } from './canvas-image-hooks.jsx';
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

// Each connected image as it will be cut: an outline round every panel, numbered in reading order, and what trimming drops
// shaded. The cut is worked out as the cut itself does it (src/split-panels.mjs), only at full detail; zoomed out the card
// keeps the last one. Until it is known, the outlines of the last grid stay, or even cuts show. The picture comes from the
// board's thumbnail cache, small when zoomed out, like an image card's; outlines and shading are one drawing.
const evenCut = ({ rows, columns }) => Array.from({ length: rows * columns }, (_, index) => ({ x: (index % columns) / columns, y: Math.floor(index / columns) / rows, width: 1 / columns, height: 1 / rows }));
const rectPath = rects => rects.map(rect => `M${rect.x} ${rect.y}h${rect.width}v${rect.height}h${-rect.width}Z`).join('');
function CutPreview({ asset, aspect = 1, grid, assetUrl, light, create }) {
  const [shown, setShown] = useState(() => knownCut(asset, grid) || evenCut(grid)), image = useCanvasImage(assetUrl(asset), { small: light, create });
  useEffect(() => {
    const known = knownCut(asset, grid);
    if (known) { setShown(known); return; }
    if (light) return;
    let live = true;
    previewCut(asset, assetUrl, grid).then(cut => { if (live) setShown(cut); }, () => { if (live) setShown(evenCut(grid)); });
    return () => { live = false; };
  }, [asset, grid.rows, grid.columns, grid.trim, light]);
  const outlines = rectPath(shown);
  return <span className="split-preview" style={{ aspectRatio: `1 / ${aspect}`, width: `min(100%, ${Math.round(200 / aspect)}px)` }} aria-hidden="true">
    {image.src && <img src={image.src} alt="" referrerPolicy="no-referrer" draggable="false"/>}
    <svg viewBox="0 0 1 1" preserveAspectRatio="none"><path className="split-dropped" d={`M0 0H1V1H0Z${outlines}`} fillRule="evenodd"/><path className="split-cuts" d={outlines}/></svg>
    {!light && shown.length <= 16 && shown.map((rect, index) => <b key={index} style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%` }}>{index + 1}</b>)}
  </span>;
}

// A Split grid node cuts every connected image into the same grid, with no generator and no cost. The card grows with its
// images. Zoomed out it keeps its rows, so its size and links stay put, but draws them as plain shapes: no buttons, fields,
// tooltips or panel numbers, and small pictures.
export function SplitNode({ id, data, assetUrl, Icon }) {
  const canvas = useCanvas(), detail = useDetail(id);
  const state = useCanvasValue(state => ({ images: state.splitInputs?.get(id) || noImages, split: state.splitting?.get(id) || idle, readOnly: state.readOnly, create: state.detail !== 'tiny' || !state.crowded, focus: state.focusId === id }), shallowEqual);
  // A new node has no text to type into, so the focus request just ends (else the card would stay at full detail).
  useEffect(() => { if (state.focus) canvas.clearFocus(); }, [state.focus]);
  const { rows, columns, trim } = splitGrid(data), light = detail !== 'full', busy = state.split.count !== undefined, disabled = state.readOnly || busy;
  const count = state.images.length * rows * columns, tooMany = state.images.length > maxSplitImages, set = change => canvas.setSplit(id, change);
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node split-node-collapsed">
    <i {...lodHandleProps('target')}/><Icon name="split" size={26}/>{busy && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  const tip = !state.images.length ? t('Connect an image first') : tooMany ? t('Connect at most {count} images', { count: maxSplitImages }) : plural(count, 'Split into {count} image', 'Split into {count} images');
  const runLabel = <>{busy ? <i className="model-spinner" aria-hidden="true"/> : <Icon name="play" size={12}/>}<span>{state.images.length && !tooMany ? plural(count, '{count} image', '{count} images') : t('Split')}</span></>;
  const grid = { rows, columns, trim };
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node split-node${light ? ' lod-node' : ''}${busy ? ' working' : ''}`}>
    {light ? <Port type="target" label={t('Connect images to split')}/> : <Handle type="target" position={Position.Left} aria-label={t('Connect images to split')}/>}
    <header className="node-drag"><span className="describe-label"><Icon name="split" size={14}/>{t('Split grid')}</span>
      <div className="run-controls nodrag"><div className="generate-slot">{busy && <span className="generation-label" role="status">{t('Splitting… {done} of {count}', { done: state.split.done, count: state.split.count })}</span>}
        {light ? <span className={`run-button nano${busy ? ' run-pending' : ''}`}>{runLabel}</span>
          : <button className={`run-button nano${busy ? ' run-pending' : ''}`} type="button" data-analytics-name="Split images" aria-label={tip} data-tooltip={tip} disabled={state.readOnly || busy || !state.images.length || tooMany} onClick={event => canvas.run(id, null, event)}>{runLabel}</button>}</div></div>
      {light ? <span className="text-node-collapse"/> : <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button>}</header>
    <div className="split-body nodrag nopan">
      <div className="upscale-settings split-settings">
        <div className="upscale-options" role="radiogroup" aria-label={t('Grid')}>{splitPresets.map(([presetRows, presetColumns]) => {
          const on = rows === presetRows && columns === presetColumns, label = `${presetRows} × ${presetColumns}`;
          return light ? <span key={label} data-on={on || undefined}>{label}</span> : <button type="button" role="radio" key={label} disabled={disabled} aria-checked={on}
            aria-label={t('Rows: {rows}, columns: {columns}', { rows: presetRows, columns: presetColumns })} onClick={() => set({ splitRows: presetRows, splitColumns: presetColumns })}>{label}</button>;
        })}</div>
      </div>
      <div className="split-custom-row">
        {light ? <span className="split-side"><span>{t('Rows')}</span><span className="split-value">{rows}</span></span>
          : <SideField label={t('Rows')} value={rows} other={value => [value, columns]} disabled={disabled} save={value => set({ splitRows: value })}/>}
        <span className="split-times" aria-hidden="true">×</span>
        {light ? <span className="split-side"><span>{t('Columns')}</span><span className="split-value">{columns}</span></span>
          : <SideField label={t('Columns')} value={columns} other={value => [rows, value]} disabled={disabled} save={value => set({ splitColumns: value })}/>}
        {light ? <span className="mesh-check split-trim"><span className="split-box" data-on={trim || undefined}/>{t('Trim gutters and margins')}</span>
          : <label className="mesh-check split-trim"><input type="checkbox" checked={trim} disabled={disabled} onChange={event => set({ splitTrim: event.target.checked })}/>{t('Trim gutters and margins')}</label>}
      </div>
      <section className="split-inputs" aria-label={t('Inputs')}>
        {state.images.length ? state.images.map(image => <div key={image.nodeId} className="split-input">
          <div className="split-input-head"><span className="split-input-number">#{image.number}</span><span className="split-input-name">{image.label}</span>
            {light ? <span className="split-input-remove"/> : <button type="button" className="split-input-remove" disabled={disabled} aria-label={t('Disconnect image #{number}', { number: image.number })} data-tooltip={t('Disconnect image #{number}', { number: image.number })} onClick={() => canvas.disconnectSplit(id, image.nodeId)}><Icon name="close" size={12}/></button>}</div>
          {image.asset && <CutPreview asset={image.asset} aspect={image.aspect} grid={grid} assetUrl={assetUrl} light={light} create={state.create}/>}
        </div>) : <p className="split-empty">{t('Connect 1–{count} images.', { count: maxSplitImages })}</p>}
      </section>
      {tooMany && <small className="split-issue" role="alert">{t('Connect at most {count} images', { count: maxSplitImages })}</small>}
      {state.split.error && <div className="node-error" role="alert">{t(state.split.error)}</div>}
    </div>
    {light ? <Port type="source"/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}
