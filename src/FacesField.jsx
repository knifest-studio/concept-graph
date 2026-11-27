import React, { useLayoutEffect, useState } from 'react';
import { language, t } from './i18n.mjs';

const count = value => Number(value).toLocaleString(language());
// The slider is logarithmic (1,000 to 2,000,000 faces would leave the low end a few pixels wide) and lands on two
// significant digits. Dragging and typing only change a draft; the value is stored when the drag ends, on Enter or on
// leaving the field, so a half-typed number or every slider step isn't saved to the board.
const sliderSteps = 1000;
const roundFaces = value => { const unit = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1); return Math.round(value / unit) * unit; };

// A face (or vertex) count: Auto leaves it to the model when `autoTip` is given; otherwise a value always shows.
// `value` is what the node stores (undefined = not chosen), `fallback` what applies when nothing is stored.
export function FacesField({ value, range: [low, high], start, fallback, label, autoTip, disabled, onChange }) {
  const auto = autoTip !== undefined && value === undefined, shownValue = value ?? fallback;
  const [draft, setDraft] = useState(auto || shownValue === undefined ? '' : String(shownValue));
  useLayoutEffect(() => { setDraft(auto || shownValue === undefined ? '' : String(shownValue)); }, [value, fallback]);
  const save = next => { if (Number.isSafeInteger(next) && next >= 1 && next <= 5000000 && next !== value) onChange(next); else setDraft(auto || shownValue === undefined ? '' : String(shownValue)); };
  const shown = Math.min(high, Math.max(low, Number(draft) || low)), position = Math.round(sliderSteps * Math.log(shown / low) / Math.log(high / low));
  const fromSlider = step => Math.min(high, Math.max(low, roundFaces(low * (high / low) ** (step / sliderSteps))));
  return <div className="mesh-field mesh-faces"><div className="mesh-faces-head"><span>{label}</span>
    {autoTip !== undefined && <label className="mesh-check" data-tooltip={autoTip}><input type="checkbox" checked={auto} disabled={disabled} onChange={event => onChange(event.target.checked ? undefined : Math.min(high, Math.max(low, start)))}/>{t('Auto')}</label>}</div>
    {!auto && <div className="mesh-faces-row"><div className="mesh-slider"><div className="mesh-slider-ends"><span>{count(low)}</span><span>{count(high)}</span></div>
      <input type="range" min="0" max={sliderSteps} step="1" aria-label={label} value={position} disabled={disabled}
        onChange={event => setDraft(String(fromSlider(Number(event.target.value))))} onPointerUp={() => save(Number(draft))} onKeyDown={event => event.stopPropagation()} onKeyUp={() => save(Number(draft))} onBlur={() => save(Number(draft))}/></div>
      <input type="number" inputMode="numeric" min={low} max={high} step="100" aria-label={label} value={draft} disabled={disabled} onChange={event => setDraft(event.target.value)} onBlur={() => save(Number(draft))} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); }}/>
    </div>}</div>;
}
