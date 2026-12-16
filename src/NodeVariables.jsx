import React, { useEffect, useRef, useState } from 'react';
import { variableValues, maxVariableText } from '../graph.mjs';
import { t } from './i18n.mjs';
import './node-variables.css';

// A typed field keeps its own draft while focused: the board's copy arrives a moment later (and, on a team board, from
// other people), and following it mid-word would move the caret.
function VariableField({ variable, change, checkpoint, disabled }) {
  const number = variable.type === 'number', shown = String(variable.value);
  const [draft, setDraft] = useState(shown), focused = useRef(false), edited = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(shown); }, [shown]);
  const edit = value => {
    setDraft(value);
    if (!edited.current) { checkpoint(); edited.current = true; }
    if (!number) change(value);
    else if (value.trim() && Number.isFinite(Number(value))) change(Number(value));
  };
  return <input className="nodrag" type={number ? 'number' : 'text'} step={number ? 'any' : undefined} inputMode={number ? 'decimal' : undefined} maxLength={number ? undefined : maxVariableText} value={draft} readOnly={disabled}
    aria-label={variable.name} onFocus={() => { focused.current = true; edited.current = false; }} onBlur={() => { focused.current = false; setDraft(shown); }} onChange={event => edit(event.target.value)}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}/>;
}

// The values of a custom node's variables on a prompt made from it. `light` draws the same rows without controls, so the
// card keeps its height zoomed out.
export function NodeVariables({ id, data, change, checkpoint, disabled = false, light = false }) {
  const variables = variableValues({ data });
  if (!variables.length) return null;
  return <div className="node-variables" aria-label={light ? undefined : t('Custom node values')} aria-hidden={light || undefined}>{variables.map(variable => <label key={variable.name}>
    <span title={variable.name}>{variable.name}</span>
    {light ? <i>{String(variable.value)}</i> : variable.type === 'choice'
      ? <select className="nodrag" value={variable.value} disabled={disabled} aria-label={variable.name} onChange={event => change(id, variable.name, event.target.value)}>{variable.options.map(option => <option key={option} value={option}>{option}</option>)}</select>
      : <VariableField variable={variable} disabled={disabled} checkpoint={checkpoint} change={value => change(id, variable.name, value, true)}/>}
  </label>)}</div>;
}
