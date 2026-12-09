import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { objectCutout, paintObjectSelection, saveObjectEdit, selectionFromSegment } from './object-edit-canvas.mjs';
import { objectActions, objectPromptData, validObjectValue } from './object-edits.mjs';
import { language, t } from './i18n.mjs';
import { closeSegmenter, openSegmenter, segmentLocally } from './object-segment.mjs';

const names = { font: 'Font', colour: 'Colour', material: 'Material', move: 'Move', remove: 'Remove', custom: 'Custom' };
const label = key => t(language() === 'uk' && key === 'remove' ? 'Remove object' : language() === 'uk' && key === 'custom' ? 'Custom instruction' : names[key]);
const fonts = ['Inter', 'Roboto', 'Playfair Display', 'Bebas Neue', 'Montserrat', 'Phudu Black', 'Instrument Serif', 'Space Grotesk', 'Lobster', 'Oswald', 'Merriweather', 'Pacifico'];
const materials = ['gold', 'chrome', 'glass', 'marble', 'polished wood', 'pink plush', 'glossy ceramic', 'red patent leather', 'iridescent holographic', 'matte concrete'];
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const origin = [0, 0];

export function ObjectSelection({ image, node, scale, request, upload, onApply, onClose, saving, setSaving, setError }) {
  const stage = useRef(null), tint = useRef(null), ghost = useRef(null), bar = useRef(null), drag = useRef(null), pending = useRef(null), submitting = useRef(false);
  const [selection, setSelection] = useState(null), [click, setClick] = useState(null);
  const [action, setAction] = useState(null), [value, setValue] = useState(''), [colour, setColour] = useState('#B8800C'), [offset, setOffset] = useState(origin);
  const [cursor, setCursor] = useState(null);
  const width = image.naturalWidth, height = image.naturalHeight, moving = action === 'move';
  const editValue = !moving && action !== 'remove' ? value.trim() : undefined;
  const ready = selection && action && validObjectValue(action, editValue) && (!moving || offset.some(Boolean));
  useEffect(() => () => pending.current?.abort(), []);
  // Warm the in-browser segmenter while the person looks for the object; release its memory with the editor.
  useEffect(() => { openSegmenter().catch(() => {}); return closeSegmenter; }, []);
  useLayoutEffect(() => {
    if (!selection || !tint.current) return;
    paintObjectSelection(tint.current, selection, moving);
    if (moving) {
      const cutout = objectCutout(image, selection), canvas = ghost.current;
      canvas.width = cutout.width; canvas.height = cutout.height;
      canvas.getContext('2d').drawImage(cutout, 0, 0);
    }
  }, [selection, moving, image]);
  useLayoutEffect(() => {
    const element = bar.current;
    if (!element || !selection) return;
    const place = () => {
      const box = selection.box, room = stage.current.parentElement.getBoundingClientRect(), shown = stage.current.getBoundingClientRect();
      const w = element.offsetWidth, h = element.offsetHeight;
      const left = w <= shown.width ? 0 : room.left - shown.left, right = w <= shown.width ? shown.width : room.right - shown.left;
      const top = h <= shown.height ? 0 : room.top - shown.top, bottom = h <= shown.height ? shown.height : room.bottom - shown.top;
      const below = (box.y + box.height) * shown.height + 8, above = box.y * shown.height - h - 8;
      element.style.left = `${clamp(box.x * shown.width, left, right - w)}px`;
      element.style.top = `${clamp(below + h <= bottom ? below : above, top, bottom - h)}px`;
    };
    place();
    const observer = new ResizeObserver(place); observer.observe(element);
    return () => observer.disconnect();
  }, [selection, scale, action]);
  const choose = next => {
    setAction(next); setValue(next === 'colour' ? colour : ''); setOffset(origin); setError('');
  };
  // `add` is false (a new selection), 'add' (Shift: union) or 'subtract' (Alt: take the clicked part away).
  const select = async (x, y, add) => {
    if (pending.current || submitting.current) return;
    const controller = new AbortController(); pending.current = controller;
    setClick([x, y]); setError(''); setCursor(null);
    if (!add) { setSelection(null); choose(null); }
    try {
      // The click is answered in the browser; the site's SAM 3 is the fallback when the local model cannot run.
      let result;
      try { result = await segmentLocally(image, x, y); }
      catch (local) {
        if (/Nothing found/.test(local?.message)) throw local;
        console.warn('In-browser object selection failed, asking the server:', local);
        result = await request({ asset: node.data.asset, x, y }, controller.signal);
      }
      const next = await selectionFromSegment(result, add ? selection : null, add === 'subtract');
      if (!controller.signal.aborted) { setSelection(next); setOffset(origin); if (!next) choose(null); }
    } catch (error) { if (!controller.signal.aborted) setError(t(error.message)); }
    finally { if (!controller.signal.aborted) { pending.current = null; setClick(null); } }
  };
  const apply = async () => {
    if (!ready || pending.current || submitting.current || drag.current) return;
    submitting.current = true; setSaving(true); setError('');
    try {
      const edit = await saveObjectEdit(image, selection, { source: node.data.asset, action, value: editValue, offset }, upload);
      onApply(objectPromptData(edit, { width, height }));
      onClose();
    } catch (error) { setError(t(error.message)); }
    finally { submitting.current = false; setSaving(false); }
  };
  const point = event => {
    const rect = stage.current.getBoundingClientRect();
    return [clamp(Math.floor((event.clientX - rect.left) * width / rect.width), 0, width - 1), clamp(Math.floor((event.clientY - rect.top) * height / rect.height), 0, height - 1)];
  };
  const moveTo = (x, y) => {
    const box = selection.box;
    setOffset([clamp(x, -Math.floor(box.x * width), width - Math.ceil((box.x + box.width) * width)), clamp(y, -Math.floor(box.y * height), height - Math.ceil((box.y + box.height) * height))]);
  };
  const down = event => {
    if (event.button !== 0 || saving || pending.current || event.target.closest('.object-actions')) return;
    const [x, y] = point(event); stage.current.focus();
    if (moving && !event.shiftKey) {
      const ox = x - offset[0], oy = y - offset[1], { pixels, width: w, height: h } = selection;
      if (ox < 0 || ox >= width || oy < 0 || oy >= height || !pixels[Math.floor(oy * h / height) * w + Math.floor(ox * w / width)]) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, x: x - offset[0], y: y - offset[1] };
    } else select(x, y, event.altKey && selection ? 'subtract' : event.shiftKey ? 'add' : false);
  };
  const move = event => {
    if (drag.current?.id !== event.pointerId) return;
    const [x, y] = point(event); moveTo(x - drag.current.x, y - drag.current.y);
  };
  const up = event => { if (drag.current?.id === event.pointerId) drag.current = null; };
  const keyDown = event => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && !event.target.closest('button,input')) {
      event.preventDefault();
      if (ready && !event.shiftKey) apply();
      else if (!moving) select(...(cursor || [Math.floor(width / 2), Math.floor(height / 2)]), event.shiftKey);
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step || event.target !== stage.current || saving || click) return;
    event.preventDefault();
    const by = Math.max(1, Math.round((event.shiftKey ? 20 : 5) / scale));
    if (moving) moveTo(offset[0] + step[0] * by, offset[1] + step[1] * by);
    else {
      const [x, y] = cursor || [Math.floor(width / 2), Math.floor(height / 2)];
      setCursor([clamp(x + step[0] * by, 0, width - 1), clamp(y + step[1] * by, 0, height - 1)]);
    }
  };
  const spot = ([x, y]) => ({ left: x * scale, top: y * scale });
  const changeColour = next => { setValue(next); if (/^#[0-9a-f]{6}$/i.test(next)) setColour(next); };
  return <div ref={stage} className={`image-editor-stage object-stage${moving ? ' object-moving' : ''}`} tabIndex={0} aria-label={t('Select object')}
    style={{ width: width * scale, height: height * scale }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onKeyDown={keyDown}>
    <img src={image.src} alt={node.data.caption || node.data.label || t('Image')} draggable="false"/>
    {selection && <canvas ref={tint} className="object-tint" aria-hidden="true"/>}
    {moving && <canvas ref={ghost} className="object-ghost" style={{ transform: `translate(${offset[0] * scale}px,${offset[1] * scale}px)` }} aria-hidden="true"/>}
    {click ? <span className="object-spinner" style={spot(click)} role="status" aria-label={t('Selecting…')}/> : cursor && <span className="object-cursor" style={spot(cursor)} aria-hidden="true"/>}
    {selection && <form ref={bar} className="object-actions" aria-label={t('Object edit')} onSubmit={event => { event.preventDefault(); apply(); }}>
      <div className="object-chips">{objectActions.map(key => <button key={key} type="button" aria-pressed={key === action} disabled={saving || !!click} onClick={() => choose(key)}>{label(key)}</button>)}</div>
      {action && <div className="object-fields">
        {action === 'colour' && <input type="color" aria-label={t('Colour')} value={colour} disabled={saving || !!click} onChange={event => changeColour(event.target.value.toUpperCase())}/>}
        {editValue !== undefined && <input key={action} aria-label={action === 'colour' ? t('Hex colour') : label(action)} value={value} maxLength={action === 'colour' ? 7 : 300}
          list={action === 'font' || action === 'material' ? `object-${action}` : undefined} disabled={saving || !!click}
          onChange={event => action === 'colour' ? changeColour(event.target.value.toUpperCase()) : setValue(event.target.value)}/>}
        {(action === 'font' || action === 'material') && <datalist id={`object-${action}`}>{(action === 'font' ? fonts : materials).map(item => <option key={item} value={item} label={action === 'material' ? t(item) : undefined}/>)}</datalist>}
        <button className="primary-button" type="submit" disabled={!ready || saving || !!click}>{saving ? t('Saving…') : t('Apply')}</button>
      </div>}
    </form>}
  </div>;
}
