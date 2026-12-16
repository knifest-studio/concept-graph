import React from 'react';
import { mentionedVariables, renameMentions, validVariableName, maxVariables, maxVariableText } from '../graph.mjs';
import { variableDraft } from './template-variables.mjs';
import { t } from './i18n.mjs';
import './node-variables.css';

// The variables of a custom node in its editor: a row each (name, kind, starting value), chips that put {{name}} into the
// instructions, and one-click rows for names the instructions mention that are not variables yet.
export function TemplateVariables({ drafts, setDrafts, instructions, setInstructions, insert, disabled, Icon }) {
  const taken = (name, key) => drafts.some(item => item.key !== key && item.name.trim().toLowerCase() === name.toLowerCase());
  const change = (key, patch) => setDrafts(current => current.map(item => item.key === key ? { ...item, ...patch } : item));
  const rename = (draft, value) => {
    const name = value.trim();
    // The instructions follow a rename while the new name can stand for this variable alone.
    if (validVariableName(name) && !taken(name, draft.key)) {
      if (draft.linked && draft.linked !== name) setInstructions(current => renameMentions(current, draft.linked, name));
      change(draft.key, { name: value, linked: name });
    } else change(draft.key, { name: value });
  };
  const add = (name = '') => setDrafts(current => current.length >= maxVariables ? current : [...current, variableDraft({ name, type: 'text', value: '' })]);
  const loose = mentionedVariables(instructions).filter(name => validVariableName(name) && !taken(name));
  return <>
    {drafts.length > 0 && <div className="template-variables">{drafts.map(draft => <div className={`template-variable ${draft.type}`} key={draft.key}>
      <input value={draft.name} maxLength={40} placeholder={t('Name')} aria-label={t('Variable name')} disabled={disabled} onChange={event => rename(draft, event.target.value)}/>
      <select value={draft.type} aria-label={t('Variable kind')} disabled={disabled} onChange={event => change(draft.key, { type: event.target.value })}>
        <option value="text">{t('Text')}</option><option value="number">{t('Number')}</option><option value="choice">{t('List')}</option>
      </select>
      {draft.type === 'choice'
        ? <textarea className="template-variable-options" rows={Math.min(8, Math.max(2, draft.options.split('\n').length))} value={draft.options} placeholder={t('One option per line')} aria-label={t('Options of {name}', { name: draft.name })} disabled={disabled} onChange={event => change(draft.key, { options: event.target.value })}/>
        : <input type={draft.type === 'number' ? 'number' : 'text'} step="any" maxLength={draft.type === 'number' ? undefined : maxVariableText} value={draft.value} placeholder={t('Starting value')} aria-label={t('Starting value of {name}', { name: draft.name })} disabled={disabled} onChange={event => change(draft.key, { value: event.target.value })}/>}
      <button type="button" className="template-variable-mention" data-tooltip={t('Insert into the instructions')} aria-label={t('Insert {name} into the instructions', { name: draft.linked })} disabled={disabled || !draft.linked} onClick={() => insert(`{{${draft.linked}}}`)}>{'{{ }}'}</button>
      <button type="button" className="template-variable-remove" aria-label={t('Remove variable {name}', { name: draft.name })} data-tooltip={t('Remove variable')} disabled={disabled} onClick={() => setDrafts(current => current.filter(item => item.key !== draft.key))}><Icon name="close" size={13}/></button>
    </div>)}</div>}
    <div className="template-variables-actions">
      <button type="button" disabled={disabled || drafts.length >= maxVariables} onClick={() => add()}>{t('+ Add variable')}</button>
      {loose.map(name => <button type="button" key={name} disabled={disabled || drafts.length >= maxVariables} data-tooltip={t('Make this a variable')} onClick={() => add(name)}>{`+ {{${name}}}`}</button>)}
    </div>
  </>;
}
