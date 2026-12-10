import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { shallowEqual, nodeStarting } from './canvas-store.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { PromptHeightHandle, ShowFullPrompt, hiddenBelow } from './PromptHeight.jsx';
import { VariantChoices } from './GeneratorPicker.jsx';
import { lodHandleProps } from './canvas.mjs';
import { Port } from './port.jsx';
import { useCanvasImage } from './canvas-image-hooks.jsx';
import { controlPromptMinHeight, controlPromptPreviewHeight, controlModels, controlModelOf, controlModelProblem, controlModes, controlWeight, controlInputGroups, controlnetEstimate, controlnetSize, resolveControlInput, controlSettings, extractModeOf, extractUsd, maxVectorizeImages, vectorizeOptions, vectorizerOf, vectorizers, maxControlCount, maxExtractImages, maxLayersImages, poseTask, poseDetectors, poseDetectorOf, selectedMaps, preprocessMaps, mapLabels } from '../graph.mjs';
import { formatDuration, runElapsed } from '../timing.mjs';
import { language, plural, t } from './i18n.mjs';
import { nanoEstimate, nanoLayerSize } from '../cloud/nano-banana.mjs';
import './split-node.css';

const noImages = [];
const controlCounts = Array.from({ length: maxControlCount }, (_, index) => index + 1);
const busy = run => ['running', 'queued'].includes(run?.status);
const modes = [['cutout', 'Cut-out', 'Each thing on a transparent background, by its outline'], ['box', 'Rectangle', 'The rectangle round each thing, with what is behind it']];
const controlLabels = { pose: 'Pose', depth: 'Depth', canny: 'Edges' };
const mapHints = {
  pose: ['Detect poses in photos. Reuse Pose node outputs.', 'Use each input as a pose skeleton.'],
  depth: ['Estimate depth from each input.', 'Use each input as a depth map.'],
  canny: ['Detect edges in each input.', 'Use each input as an edge map.'],
};

// What to extract, typed into the card: kept as a draft while the field has focus, so a teammate's edit cannot move the
// cursor, and saved as the person types. A new node puts the cursor here.
function WhatField({ id, text, disabled, canvas, focus, control, layers }) {
  const [draft, setDraft] = useState(text), focused = useRef(false), field = useRef(null);
  useLayoutEffect(() => { if (!focused.current) setDraft(text); }, [text]);
  useEffect(() => { if (!focus) return; field.current?.focus({ preventScroll: true }); canvas.clearFocus(); }, [focus]);
  const [more,setMore] = useState(false);
  useLayoutEffect(() => {
    if (!control) return;
    const input = field.current;
    const measure = () => {
      input.classList.toggle('nowheel', input.scrollHeight > input.clientHeight + 1);
      setMore(hiddenBelow(input));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(input);
    return () => observer.disconnect();
  }, [control, draft]);
  const props = { ref: field, className: 'extract-what', value: draft, disabled,
    onFocus: () => { focused.current = true; }, onBlur: () => { focused.current = false; },
    onChange: event => { setDraft(event.target.value); canvas.editText(id, event.target.value); },
    onKeyDown: event => { event.stopPropagation(); if (!control && event.key === 'Enter') event.currentTarget.blur(); },
  };
  if (control) return <div className={'controlnet-prompt' + (more ? ' has-more' : '')} data-text={draft}><textarea {...props} onScroll={event => setMore(hiddenBelow(event.currentTarget))} rows={1} maxLength={100000} aria-label={t('Image prompt')} placeholder={t('Image prompt')}/>
    {more && !disabled && <ShowFullPrompt editor={field} id={id} canvas={canvas}/>}</div>;
  return <input {...props} type="text" maxLength={200} aria-label={t(layers ? 'What to separate (optional)' : 'What to extract')} placeholder={t(layers ? 'What to separate (optional)' : 'What to extract, such as characters')}/>;
}

const Thumb = ({ asset, assetUrl, light, create }) => {
  const image = useCanvasImage(assetUrl(asset), { small: true, create: create || !light });
  return image.src ? <img src={image.src} alt="" referrerPolicy="no-referrer" draggable="false"/> : <span className="extract-thumb-empty"/>;
};

function StrengthSlider({ id, label, value, disabled, light, onSave }) {
  const [draft, setDraft] = useState(value);
  useLayoutEffect(() => { setDraft(value); }, [value]);
  const save = event => {
    const next = Number(event.currentTarget.value);
    if (next !== value) onSave(next);
  };
  return <div className="controlnet-strength">
    <label htmlFor={id}>{label}</label>
    {light ? <i/> : <input id={id} type="range" min={0} max={1} step="0.01" value={draft} disabled={disabled}
      onChange={event => setDraft(Number(event.target.value))} onPointerUp={save} onKeyUp={save} onBlur={save} onKeyDown={event => event.stopPropagation()}/>}
    <output htmlFor={id}>{draft.toLocaleString(language(), { minimumFractionDigits:2, maximumFractionDigits:2 })}</output>
  </div>;
}

function InputRole({ image, data, settings, disabled, onChange }) {
  const { mode, preprocessor } = resolveControlInput(settings, data.controlRoles?.[image.nodeId], image.mapKind, image.fromPose);
  const role = preprocessor ? `extract-${mode}` : mode;
  return <label className="control-map-role">{t('Role')}
    <select value={role} disabled={disabled}
      aria-label={t('Role for image #{number}', { number:image.number })} onChange={event => onChange(event.target.value)} onKeyDown={event => event.stopPropagation()}>
      <option value="reference" disabled={controlModelOf(data) !== controlModels.flux}>{t('Character reference')}</option>
      {preprocessMaps.map(kind => <option key={kind} value={kind} disabled={!controlModelOf(data).maps.includes(kind)}>{t(mapLabels[kind])}</option>)}
      {preprocessor && <option value={role} hidden>{t('{map} from photo', { map:t(mapLabels[mode]) })}</option>}
    </select>
  </label>;
}

function ControlOptions({ id, data, light, disabled, canvas, images }) {
  const { mode, map, strength, count } = controlSettings(data);
  const set = change => canvas.setImageControl(id, change);
  const mapCount = images.filter(image => data.controlRoles?.[image.nodeId] !== 'reference').length;
  const hasReference = mapCount < images.length;
  const oneOutputSet = data.controlCombine || (hasReference && mapCount <= 1);
  const setMode = change => set(data.controlMode === 'none' ? { controlMode: mode, controlMap: map, ...change } : change);
  return <div className="controlnet-settings">
    {(!images.length || images.some(image => !image.mapKind && !data.controlRoles?.[image.nodeId])) && <details className="control-defaults"><summary>{t('Default for photos')}</summary><fieldset className="controlnet-mode" disabled={disabled}>
      <legend>{t('Control mode')}</legend>
      <div className="controlnet-modes">{controlModes.map(value =>
        <label key={value} data-selected={mode === value || undefined}>
          {light ? <i className="controlnet-radio" aria-hidden="true"/> : <input type="radio" name={`control-mode-${id}`} checked={mode === value}
            onChange={() => setMode({ controlMode: value })}/>}
          {t(controlLabels[value])}
        </label>)}</div>
    </fieldset>
    <div className="controlnet-map">
      <label>{light ? <i className="split-box" data-on={map || undefined} aria-hidden="true"/> : <input type="checkbox" checked={map} disabled={disabled}
        aria-describedby={`map-hint-${id}`} onChange={event => setMode({ controlMap: event.target.checked })}/>}
        {t('Use prepared maps')}</label>
      <small id={`map-hint-${id}`}>{t(mapHints[mode][map ? 1 : 0])}</small>
    </div>
    </details>}
    {mapCount > 1 && <div className="controlnet-map"><label><input type="checkbox" checked={!!data.controlCombine} disabled={disabled}
      onChange={event => set({controlCombine:event.target.checked})}/>{t('Combine maps in one image')}</label></div>}
    {((mapCount > 0 && !data.controlCombine) || !images.length) && <StrengthSlider id={`strength-${id}`} label={t(hasReference ? 'Map strength' : 'Strength')} value={strength} disabled={disabled} light={light} onSave={controlStrength => set({controlStrength})}/>}
    <VariantChoices label={t(oneOutputSet ? 'Variants' : 'Images per input')} aria-label={t(oneOutputSet ? 'Output images' : 'Images per input')}
      counts={controlCounts} value={count} onChange={controlCount => set({ controlCount })} disabled={disabled} compact/>
  </div>;
}

// These per-image fal tasks share the card, including its lightweight rows and ports.
function ImageTaskNode({ id, data, assetUrl, Icon, task, layers = false, vectorize = false }) {
  const control = !!task;
  const title = layers ? 'Layers' : vectorize ? 'Vectorize' : control ? 'ControlNet' : 'Extract', icon = task || (layers ? 'split' : vectorize ? 'vectorize' : 'extract');
  const working = control || layers ? 'Generating' : vectorize ? 'Vectorizing' : 'Extracting';
  const targetLabel = vectorize ? 'Connect an image to vectorize.' : layers ? 'Connect an image to separate into layers.' : control ? 'Connect a control image.' : 'Connect images to extract from';
  const vectorizer = vectorize && vectorizerOf(data), vectorOptions = vectorize && vectorizeOptions(data, vectorizer);
  const canvas = useCanvas(), detail = useDetail(id), settings = control && controlSettings(data), model = control && controlModelOf(data);
  const state = useCanvasValue(state => {
    const run = state.latestRun.get(id), active = busy(run), images = state.extractInputs?.get(id) || noImages;
    let usd = images.length * (vectorize ? vectorizers[vectorizer].usd : extractUsd), outputs = images.length, problem = '', warnPose = false;
    if (layers) usd = images.reduce((total, image) => total + nanoEstimate({ promptLength: 100 + (data.text?.length || 0), references: 1, imageSize: nanoLayerSize(image.pixels), thinking: 'high', images: 6 }), 0);
    if (control) {
      const inputs = images.map(image => resolveControlInput(settings, data.controlRoles?.[image.nodeId], image.mapKind, image.fromPose));
      problem = controlModelProblem(model, data.controlCombine, inputs);
      warnPose = model === controlModels['z-image'] && !problem && inputs.some(input => input.mode === 'pose' && !input.preprocessor);
      const groups = controlInputGroups(inputs, data.controlCombine);
      outputs = groups.length * settings.count;
      usd = groups.reduce((total, group) => {
        const size = controlnetSize(images[group[0]].pixels, data.controlCombine, model);
        return total + controlnetEstimate(size, settings.count, group.map(i => inputs[i].preprocessor), model, data.controlCombine);
      }, 0);
    }
    return { images, usd, outputs, problem, warnPose, active, starting: nodeStarting(state.starting, id), runId: run?.id, status: run?.status, error: run?.error, byName: run?.by?.name,
      timer: active ? formatDuration(runElapsed(run, state.now)) : '', readOnly: state.readOnly, ready: task ? state.imageControl[task].ready : layers ? state.nanoReady : vectorize ? state.vectorizeReady : state.extractReady, note: task ? state.imageControl[task].note : layers ? state.nanoNote : vectorize ? state.vectorizeNote : state.extractNote, falReady: state.falReady, userName: state.userName,
      create: state.detail !== 'tiny' || !state.crowded, focus: state.focusId === id };
  }, shallowEqual);
  const card = useRef(null), promptRow = useRef(null);
  const [controlsHeight,setControlsHeight] = useState(null);
  useLayoutEffect(() => {
    if (!control || data.collapsed) return;
    const measure = () => setControlsHeight(card.current.offsetHeight - promptRow.current.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card.current);
    observer.observe(promptRow.current);
    return () => observer.disconnect();
  }, [control, data.collapsed]);
  const light = detail !== 'full', pending = state.active || state.starting, mode = extractModeOf({ data }), what = String(data.text || '').trim(), count = state.images.length;
  const outputs = state.outputs, disabled = state.readOnly || pending;
  if (data.collapsed) return <NodeContextMenu id={id} type="text" actions={canvas}><article className="collapsed-node lod-node split-node-collapsed">
    <i {...lodHandleProps('target')}/><Icon name={icon} size={26}/>{pending && <span className="collapsed-run-dot"/>}
    {!light && <button type="button" className="collapsed-node-expand nodrag" aria-label={t('Expand node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>}<i {...lodHandleProps('source')}/>
  </article></NodeContextMenu>;
  const limit = vectorize ? maxVectorizeImages : layers ? maxLayersImages : maxExtractImages, unset = !layers && !state.falReady, tooMany = count > limit;
  const price = vectorize ? `${vectorizer === 'baidu' ? '≤' : ''}$${state.usd.toFixed(2)}`
    : `≈$${control ? state.usd.toLocaleString('en-US', { minimumFractionDigits:2, maximumFractionDigits:4, useGrouping:false }) : state.usd.toFixed(3).replace(/0$/, '')}`;
  const missingText = !layers && !vectorize && !what;
  const setup = task || vectorize ? state.note : t('Extract isn’t set up on this site. Ask the site owner to add a fal.ai key.');
  const tip = unset ? setup : !count ? t('Connect an image first') : tooMany ? t('Connect at most {count} images', { count: limit })
    : state.problem ? t(state.problem) : missingText ? t(control ? 'Write an image prompt first.' : 'Write what to extract, such as “characters”.') : !state.ready ? state.note
      : vectorize && vectorizer === 'baidu' ? t('Vectorize · up to {price} at $0.10 per 1,000 output tokens', { price: `$${state.usd.toFixed(2)}` })
      : task || layers || vectorize ? `${t(title)} · ${plural(outputs, '{count} image', '{count} images')} · ${price}` : plural(count, 'Extract from {count} image · {price}', 'Extract from {count} images · {price}', { price });
  const blocked = unset || !count || tooMany || state.problem || missingText || !state.ready, canCancel = state.starting || state.byName === state.userName;
  const estimate = count && !tooMany && !state.problem ? `${layers ? t('{min}–{max} layers', { min: count * 3, max: count * 6 }) : plural(outputs, '{count} image', '{count} images')} · ${price}` : '';
  const runLabel = <>{pending ? <i className="model-spinner" aria-hidden="true"/> : <Icon name="play" size={12}/>}<span>{control ? t('Generate') : estimate || t(title)}</span></>;
  const vectorChips = (label, key, value, options) => <div className="upscale-settings control-model-picker"><small>{t(label)}</small>
    <div className="upscale-options" role={light ? undefined : 'radiogroup'} aria-label={t(label)}>
      {options.map(([option, name]) => light ? <span key={option} data-on={option === value || undefined}>{t(name)}</span>
        : <button key={option} type="button" role="radio" aria-checked={option === value} disabled={disabled}
          onClick={() => canvas.setVectorize(id, { [key]: option })}>{t(name)}</button>)}
    </div></div>;
  const failed = ['error', 'failed'].includes(state.status) || (state.status === 'completed' && state.error);
  return <NodeContextMenu id={id} type="text" actions={canvas}><article ref={card} className={`node-card text-node describe-node upscale-node split-node extract-node${light ? ' lod-node' : ''}${pending ? ' working' : ''}`}>
    {control && !light && !state.readOnly && <PromptHeightHandle minHeight={(controlsHeight ?? 0) + controlPromptMinHeight}/>}
    {light ? <Port type="target" label={t(targetLabel)}/> : <Handle type="target" position={Position.Left} aria-label={t(targetLabel)}/>}
    <header className="node-drag"><span className="describe-label"><Icon name={icon} size={14}/>{t(title)}</span>
      <div className="run-controls nodrag"><div className="generate-slot">{pending && <span className="generation-label" role="status">{state.starting && !state.active ? t('Starting…') : canCancel ? `${t(working)}… ${state.timer}` : `${t(working)}… (${state.byName})`}</span>}
        {light ? <span className={`run-button nano${pending ? ' run-pending' : ''}`}>{runLabel}</span>
          : <button className={`run-button nano${pending ? ' run-pending' : ''}`} type="button" data-analytics-name={title} aria-label={control ? `${t('Generate')} · ${tip}` : tip} data-tooltip={tip} disabled={disabled || blocked} onClick={event => canvas.run(id, null, event)}>{runLabel}</button>}</div>
        {!light && pending && canCancel && state.active && <button className="run-cancel" type="button" onClick={() => canvas.cancel(state.runId)}>{t('Cancel')}</button>}</div>
      {light ? <span className="text-node-collapse"/> : <button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse node')} data-tooltip={t('Collapse node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button>}</header>
    <div className="split-body nodrag nopan">
      {control && <div className="upscale-settings control-model-picker"><small>{t('Model')}</small><div className="upscale-options" role={light ? undefined : 'radiogroup'} aria-label={light ? undefined : t('ControlNet model')}>
        {Object.entries(controlModels).map(([key, spec]) => light ? <span key={key} data-on={model === spec || undefined}>{spec.name}</span>
          : <button key={key} type="button" role="radio" aria-checked={model === spec} disabled={disabled}
          onClick={() => canvas.setImageControl(id, { controlModel:key })}>{spec.name}</button>)}
      </div></div>}
      {vectorize && vectorChips('Model', 'vectorizer', vectorizer, Object.entries(vectorizers).map(([key, spec]) => [key, spec.label]))}
      {vectorOptions.vectorizeStacking && vectorChips('Shapes', 'vectorizeStacking', vectorOptions.vectorizeStacking, [['hierarchical', 'Stacked'], ['cut_out', 'Cut-out']])}
      {vectorOptions.vectorizeDetail && vectorChips('Detail', 'vectorizeDetail', vectorOptions.vectorizeDetail, [['default', 'Detailed'], ['simple', 'Simple']])}
      {state.warnPose && <small role="note">{t('Z-Image Turbo can ignore a skeleton even at full strength. For pose control, choose FLUX Union Pro 2.0.')}</small>}
      {!vectorize && <div ref={promptRow} className="extract-what-row" style={control ? (data.height && controlsHeight !== null
        ? {height:Math.max(controlPromptMinHeight, data.height - controlsHeight)} : {maxHeight:controlPromptPreviewHeight}) : undefined}>{light ? <span className={`extract-what${control ? ' controlnet-prompt-light' : ''}`}>{(control ? data.text : what) || <em>{t(control ? 'Image prompt' : layers ? 'What to separate (optional)' : 'What to extract, such as characters')}</em>}</span>
        : <WhatField id={id} text={String(data.text || '')} disabled={disabled} canvas={canvas} focus={state.focus} control={control} layers={layers}/>}</div>}
      {control ? <ControlOptions id={id} data={data} light={light} disabled={disabled} canvas={canvas} images={state.images}/>
        : !layers && !vectorize && <div className="upscale-settings split-settings"><div className="upscale-options" role="radiogroup" aria-label={t('Cut')}>{modes.map(([value, label, hint]) => light
        ? <span key={value} data-on={mode === value || undefined}>{t(label)}</span>
        : <button type="button" role="radio" key={value} aria-checked={mode === value} data-tooltip={t(hint)} disabled={disabled} data-analytics-name={`Extract cut: ${label}`} onClick={() => canvas.setExtract(id, value)}>{t(label)}</button>)}</div></div>}
      {state.problem && <small className="split-issue" role="alert">{t(state.problem)}</small>}
      {control && estimate && <div className="controlnet-estimate">{t('Total')} <strong>{estimate}</strong></div>}
      <section className="split-inputs" aria-label={t('Inputs')}>
        {count ? state.images.map(image => <div key={image.nodeId} className={control ? "control-map-row" : undefined}><div className="extract-input">
          {image.asset ? <Thumb asset={image.asset} assetUrl={assetUrl} light={light} create={state.create}/> : <span className="extract-thumb-empty"/>}
          <span className="split-input-number">#{image.number}</span><span className="split-input-name">{image.label}</span>
          {light ? <span className="split-input-remove"/> : <button type="button" className="split-input-remove" disabled={state.readOnly || pending} aria-label={t('Disconnect image #{number}', { number: image.number })} data-tooltip={t('Disconnect image #{number}', { number: image.number })} onClick={() => canvas.disconnectSplit(id, image.nodeId)}><Icon name="close" size={12}/></button>}
        </div>{control && <InputRole image={image} data={data} settings={settings} disabled={disabled} onChange={role => canvas.setControlRole(id, image.nodeId, role)}/>}
        {control && (data.controlCombine || data.controlRoles?.[image.nodeId] === 'reference') && <StrengthSlider id={`weight-${id}-${image.nodeId}`} label={t(data.controlRoles?.[image.nodeId] === 'reference' ? 'Reference strength' : 'Strength')}
          value={controlWeight(data, image.nodeId)} disabled={disabled} light={false} onSave={value => canvas.setControlWeight(id, image.nodeId, value)}/>}</div>) : <p className="split-empty">{t('Connect 1–{count} images.', { count: limit })}</p>}
      </section>
      {tooMany && <small className="split-issue" role="alert">{t('Connect at most {count} images', { count: limit })}</small>}
      {!vectorize && !light && unset && <small className="split-issue">{setup}</small>}
      {!vectorize && !light && !unset && !state.ready && state.note && <small className="split-issue">{state.note}</small>}
      {failed && <div className="node-error" role="alert">{t(state.error)}</div>}
    </div>
    {light ? <Port type="source"/> : <Handle type="source" position={Position.Right}/>}
  </article></NodeContextMenu>;
}

export const ExtractNode = props => <ImageTaskNode {...props}/>;
export const VectorizeNode = props => <ImageTaskNode {...props} vectorize/>;
export const LayersNode = props => <ImageTaskNode {...props} layers/>;
function PreprocessorNode({ id, data, assetUrl, Icon }) {
  const canvas = useCanvas(), light = useDetail(id) !== 'full';
  const state = useCanvasValue(state => ({
    images:state.extractInputs?.get(id) || noImages, pending:nodeStarting(state.starting,id),
    readOnly:state.readOnly, create:state.detail !== 'tiny' || !state.crowded,
  }),shallowEqual);
  const maps = selectedMaps(data), disabled = state.pending || state.readOnly;
  const toggle = kind => canvas.setImageControl(id,{ outputMaps:preprocessMaps.filter(k => k === kind ? !maps.includes(k) : maps.includes(k)) });
  const blocked = !maps.length || !state.images.length || state.images.length > maxExtractImages;
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={data.collapsed ? 'collapsed-node lod-node split-node-collapsed' : 'node-card text-node describe-node upscale-node split-node extract-node'}>
    <Port type="target" label={t('Connect a reference image')}/>
    {data.collapsed ? <><Icon name="pose" size={26}/><button type="button" className="collapsed-node-expand nodrag" onClick={() => canvas.toggleNodeCollapsed(id)} aria-label={t('Expand node')}><Icon name="expand" size={15}/></button></> : <>
      <header className="node-drag"><span className="describe-label"><Icon name="pose" size={14}/>{t('Preprocessor')}</span>
        <div className="run-controls nodrag"><button type="button" className="run-button nano" disabled={disabled || blocked} onClick={event => canvas.run(id,null,event)}>
          {state.pending ? <i className="model-spinner"/> : <Icon name="play" size={12}/>}
          {t(state.pending ? 'Creating maps…' : 'Create maps')}</button></div>
        <button type="button" className="text-node-collapse nodrag" aria-label={t('Collapse node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button></header>
      <div className="split-body nodrag nopan">
        <fieldset className="preprocess-options" disabled={disabled}><legend>{t('Output maps')}</legend>
        {preprocessMaps.map(kind => <label key={kind}><input type="checkbox" checked={maps.includes(kind)} onChange={() => toggle(kind)}/>{t(mapLabels[kind])}</label>)}</fieldset>
        {maps.includes('pose') && <><div className="upscale-settings control-model-picker"><small>{t('Skeleton detector')}</small>
          <div className="upscale-options" role="radiogroup" aria-label={t('Skeleton detector')}>
            {Object.entries(poseDetectors).map(([key,name]) => <button key={key} type="button" role="radio" aria-checked={poseDetectorOf(data) === key}
              data-tooltip={key === 'dwpose' ? t('First use downloads about 144 MB of model weights.') : undefined}
              disabled={disabled} onClick={() => canvas.setImageControl(id,{poseDetector:key})}>{name}</button>)}
          </div></div><label className="preprocess-details"><input type="checkbox" checked={!!data.poseHands} disabled={disabled} onChange={event => canvas.setImageControl(id,{poseHands:event.target.checked})}/>{t('Hands and face')}</label></>}
        <div className="controlnet-estimate">{t('Cost')} <strong>{t('$0 · runs in your browser')}</strong></div>
        <section className="split-inputs" aria-label={t('Inputs')}>{state.images.map(image => <div key={image.nodeId} className="extract-input">
          <Thumb asset={image.asset} assetUrl={assetUrl} light={light} create={state.create}/><span className="split-input-number">#{image.number}</span><span className="split-input-name">{image.label}</span>
          <button type="button" className="split-input-remove" disabled={disabled} aria-label={t('Disconnect image #{number}',{number:image.number})} onClick={() => canvas.disconnectSplit(id,image.nodeId)}><Icon name="close" size={12}/></button></div>)}
          {!state.images.length && <p className="split-empty">{t('Connect an image first')}</p>}</section>
        {state.images.length > maxExtractImages && <small role="alert">{t('Connect at most {count} images',{count:maxExtractImages})}</small>}
      </div></>}
    <Port type="source"/></article></NodeContextMenu>;
}

export const ImageControlNode = props => props.data.task === poseTask ? <PreprocessorNode {...props}/> : <ImageTaskNode {...props} task={props.data.task}/>;
