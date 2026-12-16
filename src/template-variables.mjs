import { validVariableName, maxVariables, maxVariableOptions, maxVariableText } from '../graph.mjs';
import { t } from './i18n.mjs';

// The custom node editor keeps each variable as typed text (a number being typed, options one per line) and turns the
// rows into variables only on Save. `linked` is the name the instructions currently mention it by.
let next = 0;
export const variableDraft = (variable = { name: '', type: 'text', value: '' }) => ({ key: `v${++next}`, name: variable.name, linked: variable.name, type: variable.type,
  value: variable.type === 'choice' ? '' : String(variable.value), options: variable.type === 'choice' ? [variable.value, ...variable.options.filter(option => option !== variable.value)].join('\n') : '' });

export const draftOptions = draft => [...new Set(draft.options.split('\n').map(option => option.trim()).filter(Boolean))];

// Throws a message for the first row that cannot be saved.
export function variablesFromDrafts(drafts) {
  if (drafts.length > maxVariables) throw new Error(t('A custom node can have at most {count} variables.', { count: maxVariables }));
  const names = new Set();
  return drafts.map(draft => {
    const name = draft.name.trim();
    if (!validVariableName(name)) throw new Error(name ? t('“{name}” cannot be a variable name: use letters, digits, spaces, - and _ (up to 40).', { name }) : t('Name every variable.'));
    if (names.has(name.toLowerCase())) throw new Error(t('Two variables are named “{name}”.', { name }));
    names.add(name.toLowerCase());
    if (draft.type === 'number') {
      const value = Number(draft.value);
      if (!draft.value.trim() || !Number.isFinite(value)) throw new Error(t('“{name}” needs a number.', { name }));
      return { name, type: 'number', value };
    }
    if (draft.type === 'choice') {
      const options = draftOptions(draft);
      if (!options.length) throw new Error(t('“{name}” needs at least one option.', { name }));
      if (options.length > maxVariableOptions || options.some(option => option.length > 200)) throw new Error(t('“{name}” has too many or too long options.', { name }));
      return { name, type: 'choice', value: options[0], options };
    }
    return { name, type: 'text', value: draft.value.slice(0, maxVariableText) };
  });
}
