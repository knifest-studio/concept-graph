import { validateTemplate, templateColor, templateSnapshot, variableValues, fitsVariable } from '../graph.mjs';

export function templateFromNode(node, nodes, edges) {
  if (node?.type !== 'text') throw new Error('Only text nodes can use a custom node.');
  const references = edges.filter(edge => edge.target === node.id).map(edge => nodes.find(item => item.id === edge.source)).filter(item => item?.type === 'image');
  // The new custom node starts from the values this prompt uses.
  const variables = variableValues(node);
  return validateTemplate({
    name: node.data.template?.name || node.data.text.trim().split('\n')[0].slice(0, 80) || 'Custom node',
    instructions: [node.data.template?.instructions, node.data.text].filter(value => value?.trim()).join('\n\n'),
    assets: [...new Set([...(node.data.template?.assets || []), ...references.map(item => item.data.asset)])],
    ...(node.data.labelOutputs === true ? { labelOutputs: true } : {}),
    ...(variables.length ? { variables } : {}),
  });
}

// Preserve the prompt and connections while changing only its reusable instructions. Values the prompt already has stay
// for the variables of the same name that they still fit.
export function switchNodeTemplate(node, template) {
  if (!node || node.type !== 'text') throw new Error('Only text nodes can use a custom node.');
  const data = { ...node.data };
  if (template) data.template = templateSnapshot(template);
  else delete data.template;
  const kept = Object.fromEntries((data.template?.variables || []).filter(variable => Object.hasOwn(node.data.variables || {}, variable.name) && fitsVariable(variable, node.data.variables[variable.name]))
    .map(variable => [variable.name, node.data.variables[variable.name]]));
  if (Object.keys(kept).length) data.variables = kept;
  else delete data.variables;
  return { ...node, data };
}

// One value of a prompt's custom node; a value equal to the default is not stored, so the prompt follows nothing stale.
export function setNodeVariable(node, name, value) {
  const variable = node?.data?.template?.variables?.find(item => item.name === name);
  if (!variable || !fitsVariable(variable, value)) return node;
  const variables = { ...node.data.variables };
  if (value === variable.value) delete variables[name];
  else variables[name] = value;
  const data = { ...node.data, variables };
  if (!Object.keys(variables).length) delete data.variables;
  return { ...node, data };
}

export function matchingTemplateId(snapshot, templates) {
  if (!snapshot) return '';
  const variables = value => JSON.stringify(value.variables || []);
  const match = templates.find(value => value.name === snapshot.name && value.instructions === snapshot.instructions
    && value.assets.length === snapshot.assets.length && value.assets.every((asset, index) => asset === snapshot.assets[index]) && templateColor(value) === templateColor(snapshot)
    && variables(value) === variables(snapshot));
  return match?.id || null;
}
