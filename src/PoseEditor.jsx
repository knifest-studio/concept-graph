import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from './i18n.mjs';
import { keepDialogFocus, restoreDialogFocus } from './dialog-focus.mjs';
import { drawSkeleton, renderPose } from './pose-render.mjs';
import { movedPoint, partView } from './pose-points.mjs';
import './pose-editor.css';

const titles = { body: 'Body', hand: 'Hand', face: 'Face' };
export default function PoseEditor({ node, photo, assetUrl, onApply, onClose, returnFocus }) {
  const { width, height } = node.data.pixels;
  const modal = useRef(null), stage = useRef(null), drawing = useRef(null), drag = useRef(null), saving = useRef(false);
  const [parts,setParts] = useState(node.data.poseMap.parts), [part,setPart] = useState(-1);
  const [view,setView] = useState([0,0,width,height]), [overlay,setOverlay] = useState(!!photo), [undo,setUndo] = useState([]);
  const [error,setError] = useState(''), [busy,setBusy] = useState(false), [selected,setSelected] = useState(null);
  useLayoutEffect(() => { modal.current.focus(); return () => restoreDialogFocus(returnFocus); }, []);
  useLayoutEffect(() => { drawSkeleton(drawing.current, parts); }, [parts]);
  function choose(i) {
    setPart(i); setSelected(null); setView(partView(parts[i],width,height));
  }
  function pointer(event) {
    const p = new DOMPoint(event.clientX,event.clientY).matrixTransform(stage.current.getScreenCTM().inverse());
    return [p.x/width,p.y/height];
  }
  function begin(event,i,j) {
    if (busy || drag.current || event.button !== 0) return;
    event.preventDefault(); const [x,y] = pointer(event);
    setSelected([i,j]); stage.current.focus();
    drag.current = { i,j,x,y,before:parts, pointer:event.pointerId };
    stage.current.setPointerCapture(event.pointerId);
  }
  const record = before => setUndo(history => [...history.slice(-39),before]);
  function move(event) {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    const [x,y] = pointer(event), p = d.before[d.i].points[d.j];
    setParts(movedPoint(d.before,d.i,d.j,p[0]+x-d.x,p[1]+y-d.y,width,height)); d.moved = true;
  }
  function end(event,cancel = false) {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    drag.current = null;
    if (cancel) setParts(d.before); else if (d.moved) record(d.before);
    if (stage.current.hasPointerCapture(event.pointerId)) stage.current.releasePointerCapture(event.pointerId);
  }
  function undoMove() {
    if (!undo.length || busy || drag.current) return;
    setParts(undo.at(-1)); setUndo(undo.slice(0,-1));
  }
  function keys(event) {
    event.stopPropagation(); keepDialogFocus(event);
    if (busy) return;
    if (event.key === 'Escape') { event.preventDefault(); if (!drag.current) onClose(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undoMove(); }
    const step = { ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1] }[event.key];
    if (step && selected && event.target === stage.current && !drag.current) {
      event.preventDefault(); const [i,j] = selected, p = parts[i].points[j], delta = event.shiftKey ? 10 : 1;
      record(parts); setParts(movedPoint(parts,i,j,p[0]+step[0]*delta/width,p[1]+step[1]*delta/height,width,height));
    }
  }
  async function save(connect) {
    if (saving.current || !parts.length || drag.current) return;
    saving.current = true; setBusy(true); setError('');
    try {
      const png = await renderPose({ parts, pixels:{width,height} });
      await onApply({ parts,png,pixels:{width,height},connect }); onClose();
    } catch (e) { setError(e.message); }
    finally { saving.current = false; setBusy(false); }
  }
  const names = {}, options = parts.map(({kind}) => `${t(titles[kind])} ${names[kind]=(names[kind]||0)+1}`);
  const visible = part < 0 ? parts.map((p,i) => p.kind === 'body' ? i : -1).filter(i => i >= 0) : [part];
  const hit = view ? Math.max(view[2],view[3])/115 : 5;
  return createPortal(<div className="board-modal pose-editor-modal" ref={modal} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="pose-editor-title" onKeyDown={keys}>
    <section className="pose-editor"><header><div><h2 id="pose-editor-title">{t('Edit pose')}</h2><p>{node.data.caption || node.data.label || t('Skeleton')}</p></div>
      <button type="button" onClick={onClose} disabled={busy} aria-label={t('Close')}>×</button></header>
      <div className="pose-editor-tools"><label>{t('Edit points')} <select value={part} disabled={!parts.length || busy} onChange={e => choose(Number(e.target.value))}>
        <option value={-1}>{t('Full view')}</option>{options.map((name,i) => <option key={i} value={i}>{name}</option>)}</select></label>
        {photo && <label><input type="checkbox" checked={overlay} onChange={e => setOverlay(e.target.checked)}/>{t('Show photo')}</label>}
        <button type="button" disabled={!undo.length || busy} onClick={undoMove}>{t('Undo move')}</button>
      </div>
      <div className="pose-editor-stage">
        {view && <svg ref={stage} role="group" aria-label={t('Pose landmarks')} tabIndex={0} viewBox={view.join(' ')}
          onPointerMove={move} onPointerUp={e => end(e)} onPointerCancel={e => end(e,true)}>
          <rect width={width} height={height} fill="#000"/>
          {photo && overlay && <image href={assetUrl(photo)} width={width} height={height} opacity=".42" pointerEvents="none"/>}
          <foreignObject width={width} height={height} pointerEvents="none"><canvas ref={drawing} width={width} height={height}/></foreignObject>
          {visible.map(i => parts[i].points.map((p,j) => p && <g key={i+':'+j} className="pose-joint" data-kind={parts[i].kind} data-point={j}
            onPointerDown={e => begin(e,i,j)}><circle cx={p[0]*width} cy={p[1]*height} r={hit*.45} fill={selected?.[0]===i && selected?.[1]===j ? '#fbb152' : '#20212a'} stroke="#fff" vectorEffect="non-scaling-stroke" strokeWidth="1.25"/>
            <circle cx={p[0]*width} cy={p[1]*height} r={hit} fill="transparent"><title>{options[i]} · {j+1}</title></circle></g>))}
        </svg>}
      </div>
      {error && <div className="pose-editor-error" role="alert">{t(error)}</div>}
      <p className="pose-editor-hint">{t('Drag a point. Choose a hand or face for a close-up.')}</p>
      <footer><button type="button" disabled={!parts.length || busy} onClick={() => save(false)}>{t('Save changes')}</button>
        <button type="button" className="primary-button" disabled={!parts.length || busy} onClick={() => save(true)}>{busy ? t('Saving…') : t('Use in ControlNet')}</button></footer>
    </section></div>, document.body);
}
