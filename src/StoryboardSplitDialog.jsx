import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { canvasBlob, imageCanvas } from './image-edit-canvas.mjs';
import { loadResizeImage } from './image-resize.mjs';
import { maxSplitSide, scaleRects, splitPresets, splitRects, validSplit } from './storyboard-split.mjs';
import { keepDialogFocus, restoreDialogFocus } from './dialog-focus.mjs';
import { plural, t } from './i18n.mjs';
import './storyboard-split.css';

// Gutters are found on a copy at most this long, fast enough to follow every change of the grid.
const analysisSide = 1600, remembered = 'concept-graph-split-panels';
const recall = () => {
  try { const saved = JSON.parse(localStorage.getItem(remembered)); if (validSplit(saved?.rows, saved?.columns)) return { rows: saved.rows, columns: saved.columns, trim: saved.trim !== false }; } catch {}
  return { rows: 3, columns: 3, trim: true };
};
const remember = choice => { try { localStorage.setItem(remembered, JSON.stringify(choice)); } catch {} };
const sideValue = value => { const number = Number(value); return Number.isInteger(number) ? number : NaN; };

function analysedPixels(image) {
  const scale = Math.min(1, analysisSide / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale)), height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = imageCanvas(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width, height);
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

// Panels are drawn and uploaded a few at a time; nothing changes on the board until every one is stored.
async function savePanels(image, rects, asset, upload, progress) {
  const type = asset.endsWith('.jpg') ? 'image/jpeg' : asset.endsWith('.webp') ? 'image/webp' : 'image/png', saved = Array(rects.length);
  let next = 0, done = 0;
  const work = async () => {
    while (next < rects.length) {
      const index = next++, rect = rects[index], canvas = imageCanvas(rect.width, rect.height);
      canvas.getContext('2d').drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
      saved[index] = { asset: await upload(await canvasBlob(canvas, type)), pixels: { width: rect.width, height: rect.height } };
      progress(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, rects.length) }, work));
  return saved;
}

export function StoryboardSplitDialog({ node, assetUrl, upload, onApply, onClose, returnFocus }) {
  const dialog = useRef(null), busyRef = useRef(false), [initial] = useState(recall);
  const [image, setImage] = useState(null), [pixels, setPixels] = useState(null), [error, setError] = useState('');
  const [rows, setRows] = useState(String(initial.rows)), [columns, setColumns] = useState(String(initial.columns)), [trim, setTrim] = useState(initial.trim);
  const [busy, setBusy] = useState(false), [saved, setSaved] = useState(0);
  useLayoutEffect(() => () => restoreDialogFocus(returnFocus), []);
  useEffect(() => {
    let active = true;
    loadResizeImage(node.data.asset, assetUrl).then(({ image }) => { if (active) { setImage(image); setPixels(analysedPixels(image)); } })
      .catch(cause => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, []);
  useLayoutEffect(() => { if (image) dialog.current?.querySelector('[aria-pressed="true"], .split-presets button')?.focus(); }, [image]);
  const grid = { rows: sideValue(rows), columns: sideValue(columns) }, valid = validSplit(grid.rows, grid.columns);
  const rects = useMemo(() => valid && pixels && image ? scaleRects(splitRects(pixels, grid.rows, grid.columns, trim), pixels, { width: image.naturalWidth, height: image.naturalHeight }) : null, [valid, pixels, image, grid.rows, grid.columns, trim]);
  const apply = async () => {
    if (busyRef.current || !rects) return;
    busyRef.current = true; setBusy(true); setError(''); setSaved(0);
    try {
      const panels = await savePanels(image, rects, node.data.asset, upload, setSaved);
      remember({ rows: grid.rows, columns: grid.columns, trim });
      await onApply(panels, { rows: grid.rows, columns: grid.columns, trim }); onClose();
    } catch (cause) { setError(cause.message); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const keyDown = event => {
    keepDialogFocus(event); event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); if (!busyRef.current) onClose(); }
  };
  const size = rects && [...new Set(rects.map(rect => `${rect.width} × ${rect.height}`))];
  const natural = image && { width: image.naturalWidth, height: image.naturalHeight };
  return createPortal(<div className="board-modal" data-analytics-area="dialog:Split into panels" role="dialog" aria-modal="true" aria-labelledby="split-panels-title" ref={dialog} onKeyDown={keyDown}>
    <form className="split-dialog" onSubmit={event => { event.preventDefault(); apply(); }}>
      <h2 id="split-panels-title">{t('Split into panels')}</h2>
      <p className="split-intro">{t('Each panel becomes its own image, grouped into a slideshow in reading order. The storyboard stays as it is.')}</p>
      <div className="split-preview" style={natural ? { aspectRatio: `${natural.width} / ${natural.height}`, width: `min(100%, calc(42dvh * ${natural.width / natural.height}))` } : undefined}>
        {image ? <><img src={assetUrl(node.data.asset)} alt={node.data.caption || node.data.label || t('Image')} draggable="false"/>
          {rects?.map((rect, index) => <span key={index} className="split-cell" aria-hidden="true" style={{ left: `${rect.x / natural.width * 100}%`, top: `${rect.y / natural.height * 100}%`, width: `${rect.width / natural.width * 100}%`, height: `${rect.height / natural.height * 100}%` }}><b>{index + 1}</b></span>)}</>
          : <p role="status">{error ? '' : t('Loading…')}</p>}
      </div>
      <div className="split-grid">
        <div className="split-presets" role="group" aria-label={t('Grid')}>
          {splitPresets.map(([presetRows, presetColumns]) => <button type="button" key={`${presetRows}x${presetColumns}`} disabled={busy} aria-pressed={grid.rows === presetRows && grid.columns === presetColumns}
            aria-label={t('Rows: {rows}, columns: {columns}', { rows: presetRows, columns: presetColumns })} data-tooltip={t('Rows: {rows}, columns: {columns}', { rows: presetRows, columns: presetColumns })}
            onClick={() => { setRows(String(presetRows)); setColumns(String(presetColumns)); }}>{presetRows} × {presetColumns}</button>)}
        </div>
        <div className="split-custom">
          <label>{t('Rows')}<input type="number" inputMode="numeric" min="1" max={maxSplitSide} step="1" value={rows} disabled={busy} onChange={event => setRows(event.target.value)}/></label>
          <span aria-hidden="true">×</span>
          <label>{t('Columns')}<input type="number" inputMode="numeric" min="1" max={maxSplitSide} step="1" value={columns} disabled={busy} onChange={event => setColumns(event.target.value)}/></label>
        </div>
      </div>
      <label className="split-trim"><input type="checkbox" checked={trim} disabled={busy} onChange={event => setTrim(event.target.checked)}/>{t('Trim gutters and margins')}</label>
      <p className="split-summary" aria-live="polite">{valid ? rects ? <>{plural(rects.length, '{count} image', '{count} images')}{size.length === 1 ? ` · ${size[0]} px` : ''}</> : '' : t('Choose 1 to 8 rows and columns, at least two panels.')}</p>
      {error && <p className="split-error" role="alert">{t(error)}</p>}
      <div className="split-actions">
        <button type="button" disabled={busy} aria-label={t('Cancel')} onClick={onClose}>{t('Cancel')}</button>
        <button type="submit" aria-label={t('Split')} className="primary-button" disabled={busy || !rects}>{busy ? t('Saving {done} of {count}…', { done: saved, count: rects.length }) : t('Split')}</button>
      </div>
    </form>
  </div>, document.body);
}
