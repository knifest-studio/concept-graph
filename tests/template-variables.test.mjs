import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { collectInputs, filledInstructions, mentionedVariables, promptText, renameMentions, templateSnapshot, textNodeSize, validateGraph, validateTemplate, variableValues } from '../graph.mjs';
import { matchingTemplateId, setNodeVariable, switchNodeTemplate, templateFromNode } from '../src/node-template.mjs';
import { variableDraft, variablesFromDrafts } from '../src/template-variables.mjs';
import { readBoardTemplates, saveBoardTemplate } from '../src/board-templates.mjs';
import { applyLocalGraph, readCloudGraph } from '../src/cloud-sync.mjs';
import { checkArgs, runBoardTool, toolByName } from '../cloud/mcp-tools.mjs';

const variables = [{ name: 'style', type: 'choice', value: 'noir', options: ['noir', 'watercolour'] }, { name: 'count', type: 'number', value: 3 }, { name: 'hero name', type: 'text', value: 'Ada' }];
const template = { id: 't', name: 'Poster', instructions: 'A {{style}} poster of {{ hero name }} with {{count}} stars and {{unknown}}.', assets: [], variables };
const prompt = (data = {}) => ({ id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: '', template: templateSnapshot(template), ...data } });

test('a custom node keeps valid variables and refuses broken ones', () => {
  assert.deepEqual(validateTemplate(template).variables, variables);
  assert.equal(validateTemplate({ ...template, variables: [] }).variables, undefined);
  const broken = [
    [{ name: '', type: 'text', value: '' }], [{ name: 'a{b', type: 'text', value: '' }], [{ name: 'x', type: 'date', value: '' }],
    [{ name: 'x', type: 'number', value: '3' }], [{ name: 'x', type: 'number', value: NaN }], [{ name: 'x', type: 'text', value: 'y'.repeat(2001) }],
    [{ name: 'x', type: 'choice', value: 'c', options: ['a', 'b'] }], [{ name: 'x', type: 'choice', value: 'a', options: [] }], [{ name: 'x', type: 'choice', value: 'a', options: ['a', 'a'] }],
    [{ name: 'Style', type: 'text', value: '' }, { name: 'style', type: 'text', value: '' }], Array.from({ length: 21 }, (_, index) => ({ name: `v${index}`, type: 'text', value: '' })), 'style',
  ];
  for (const value of broken) assert.throws(() => validateTemplate({ ...template, variables: value }), /Invalid custom node template/, JSON.stringify(value).slice(0, 80));
});

test('a prompt sends its custom node instructions with its own values, defaults for the rest', () => {
  assert.equal(filledInstructions(prompt()), 'A noir poster of Ada with 3 stars and {{unknown}}.');
  const own = prompt({ text: 'At night', variables: { style: 'watercolour', count: 0.5, 'hero name': 'Mr $& $1' } });
  assert.equal(filledInstructions(own), 'A watercolour poster of Mr $& $1 with 0.5 stars and {{unknown}}.');
  assert.equal(promptText(own), 'Custom node instructions:\nA watercolour poster of Mr $& $1 with 0.5 stars and {{unknown}}.\n\nAt night');
  assert.ok(collectInputs({ nodes: [own], edges: [] }, 'p').prompt.includes('A watercolour poster of Mr $& $1 with 0.5 stars'));
  // A value that no longer fits (the list changed, a number became text) falls back to the default.
  assert.deepEqual(variableValues(prompt({ variables: { style: 'gone', count: 'many' } })).map(item => item.value), ['noir', 3, 'Ada']);
  // Without variables nothing is replaced.
  assert.equal(promptText({ data: { text: '', template: { name: 'Plain', instructions: 'Keep {{this}}', assets: [] } } }), 'Custom node instructions:\nKeep {{this}}');
  assert.deepEqual(mentionedVariables(template.instructions), ['style', 'hero name', 'count', 'unknown']);
  assert.equal(renameMentions('{{a}} and {{ a }} and {{ab}}', 'a', 'b c'), '{{b c}} and {{b c}} and {{ab}}');
});

test('the board validates stored values and a card makes room for a row per variable', () => {
  const graph = data => ({ nodes: [prompt(data)], edges: [] });
  validateGraph(graph({ variables: { style: 'watercolour', count: 2 } }));
  for (const value of [[], 'x', { 'bad{name': 'x' }, { style: true }, { style: 'x'.repeat(2001) }]) assert.throws(() => validateGraph(graph({ variables: value })), /Invalid custom node values/);
  assert.throws(() => validateGraph({ nodes: [{ id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { asset: '12345678-1234-1234-1234-123456789abc.png', variables: {} } }], edges: [] }), /Invalid custom node values/);
  const plain = textNodeSize({ type: 'text', data: { text: '' } }).height;
  assert.equal(textNodeSize(prompt()).height, plain + 4 + 30 * 3);
  assert.equal(textNodeSize(prompt({ height: 90 })).height, 80 + 94);
});

test('values survive a custom node switch only where they still fit, and the picker tells variable edits apart', () => {
  const set = setNodeVariable(setNodeVariable(prompt(), 'count', 7), 'style', 'watercolour');
  assert.deepEqual(set.data.variables, { count: 7, style: 'watercolour' });
  assert.equal(setNodeVariable(set, 'count', 3).data.variables.count, undefined, 'the default is not stored');
  assert.equal(setNodeVariable(setNodeVariable(prompt(), 'count', 7), 'count', 3).data.variables, undefined);
  assert.equal(setNodeVariable(set, 'style', 'gone'), set);
  assert.equal(setNodeVariable(set, 'missing', 'x'), set);
  const other = { ...template, variables: [{ name: 'style', type: 'choice', value: 'ink', options: ['ink', 'oil'] }, { name: 'count', type: 'number', value: 1 }] };
  assert.deepEqual(switchNodeTemplate(set, other).data.variables, { count: 7 });
  assert.equal(switchNodeTemplate(set, null).data.variables, undefined);
  assert.equal(matchingTemplateId(prompt().data.template, [template]), 't');
  assert.equal(matchingTemplateId(prompt().data.template, [other]), null);
  // Saving a prompt as a new custom node starts from the values it uses.
  assert.deepEqual(templateFromNode(set, [set], []).variables.map(item => item.value), ['watercolour', 7, 'Ada']);
});

test('the editor turns its rows into variables and names what cannot be saved', () => {
  const drafts = variables.map(variableDraft);
  assert.deepEqual(variablesFromDrafts(drafts), variables);
  assert.deepEqual(variablesFromDrafts([{ ...variableDraft(), name: ' mood ', type: 'choice', options: ' calm \n\ncalm\n tense' }]), [{ name: 'mood', type: 'choice', value: 'calm', options: ['calm', 'tense'] }]);
  const row = patch => [{ ...variableDraft(), name: 'x', ...patch }];
  assert.throws(() => variablesFromDrafts(row({ name: '' })), /Name every variable/);
  assert.throws(() => variablesFromDrafts(row({ name: 'a}b' })), /cannot be a variable name/);
  assert.throws(() => variablesFromDrafts([...row({}), ...row({ name: 'X' })]), /Two variables/);
  assert.throws(() => variablesFromDrafts(row({ type: 'number', value: 'abc' })), /needs a number/);
  assert.throws(() => variablesFromDrafts(row({ type: 'number', value: '' })), /needs a number/);
  assert.throws(() => variablesFromDrafts(row({ type: 'choice', options: ' \n' })), /at least one option/);
});

test('variables and values sync through the board document', () => {
  const doc = new Y.Doc();
  const saved = saveBoardTemplate(doc, template);
  assert.deepEqual(readBoardTemplates(doc)[0].variables, variables);
  assert.equal(saveBoardTemplate(doc, { ...template, variables: [] }, saved).variables, undefined);
  const node = prompt({ variables: { count: 9 } }), graph = { nodes: [node], edges: [], groups: [] };
  applyLocalGraph(doc, graph, { nodes: [], edges: [], groups: [] });
  const read = readCloudGraph(doc).nodes[0];
  assert.deepEqual(read.data.variables, { count: 9 });
  assert.deepEqual(read.data.template.variables, variables);
});

test('agents make custom nodes with variables and set values on prompts', () => {
  const tid = '22345678-1234-1234-1234-123456789abc', graph = { nodes: [], edges: [], groups: [], runs: [], pages: [{ id: 'page-1', name: 'Main' }] }, templates = [];
  const ctx = args => ({ graph, templates, revision: 'test', args, saveTemplate: (value, existing) => { const clean = { id: existing?.id || tid, ...validateTemplate(value) }; templates.splice(0, templates.length, clean); return clean; } });
  const create = toolByName.get('create_template'), update = toolByName.get('update_template'), add = toolByName.get('add_template_node'), edit = toolByName.get('update_node');
  const args = { boardId: '12345678-1234-1234-1234-123456789abc', name: 'Poster', instructions: template.instructions, assets: [], variables };
  checkArgs(args, create.inputSchema);
  assert.deepEqual(runBoardTool(create, ctx(args)).result.template.variables, variables);
  assert.throws(() => runBoardTool(create, ctx({ ...args, variables: [{ name: 'n', type: 'number', value: 'x' }] })), /needs a number/);
  assert.throws(() => runBoardTool(create, ctx({ ...args, variables: [{ name: 'n', type: 'choice', value: 'x', options: ['a'] }] })), /one of its options/);
  assert.throws(() => runBoardTool(create, ctx({ ...args, variables: [{ name: 'n', type: 'text', value: 'x', options: ['a'] }] })), /choice variables only/);
  assert.throws(() => runBoardTool(create, ctx({ ...args, variables: [{ name: 'a{', type: 'text', value: '' }] })), /cannot be a variable name/);
  // Changing other fields keeps the variables; an empty list removes them.
  assert.deepEqual(runBoardTool(update, ctx({ templateId: tid, name: 'Poster 2' })).result.template.variables, variables);
  const values = { boardId: args.boardId, templateId: tid, variables: { style: 'watercolour', count: 5 } };
  checkArgs(values, add.inputSchema);
  const added = runBoardTool(add, ctx(values));
  const node = added.graph.nodes[0];
  assert.deepEqual(node.data.variables, { style: 'watercolour', count: 5 });
  graph.nodes = added.graph.nodes;
  const changed = runBoardTool(edit, ctx({ nodeId: node.id, variables: { count: null, 'hero name': 'Grace' } })).graph.nodes[0];
  assert.deepEqual(changed.data.variables, { style: 'watercolour', 'hero name': 'Grace' });
  assert.match(promptText(changed), /A watercolour poster of Grace with 3 stars/);
  assert.throws(() => runBoardTool(edit, ctx({ nodeId: node.id, variables: { style: 'oil' } })), /takes one of: noir, watercolour/);
  assert.throws(() => runBoardTool(edit, ctx({ nodeId: node.id, variables: { mood: 'x' } })), /no variable “mood”. It has: style, count, hero name/);
  assert.throws(() => runBoardTool(edit, ctx({ nodeId: node.id, variables: { count: 'x' } })), /takes a number/);
  assert.equal(runBoardTool(update, ctx({ templateId: tid, variables: [] })).result.template.variables, undefined);
});
