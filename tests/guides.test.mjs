import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import { guide, guideTopics } from '../cloud/guides.mjs';
import { checkArgs, listedTools, toolByName } from '../cloud/mcp-tools.mjs';
import { meshyCreditUsd } from '../src/model3d-generation.mjs';
import { meshyOps } from '../src/meshy-tools.mjs';
import { retopoCallUsd } from '../src/retopo-generation.mjs';
import { mocapUsd } from '../src/mocap-generation.mjs';

// Only the Cloudflare base class is replaced, as in cloud-mcp.test.mjs, so the MCP endpoint itself answers.
let mcp;
if (nodeModule.registerHooks) {
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'cloudflare:workers') return nextResolve(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent('export const env = {}; export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }'), shortCircuit: true };
    },
  });
  try { mcp = await import('../cloud/mcp.mjs'); } finally { hooks.deregister(); }
}
const runtimeTest = nodeModule.registerHooks ? test : test.skip;
const env = { Directory: { idFromName: name => name, get: () => ({ agentSeen: async () => {} }) } }, ctx = { props: { name: 'Lead', email: 'lead@studio.example' }, waitUntil() {} };
const rpc = async (method, params, id = 1) => (await mcp.mcpApi.fetch(new Request('https://board.example/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) }), env, ctx)).json();
const money = value => `$${value.toFixed(2)}`;

test('the 3D guide names only real tools, settings and operations, and prices from the cards’ own tables', () => {
  assert.deepEqual(guideTopics, ['3d']); assert.equal(guide('images'), null);
  const text = guide('3d');
  assert.ok(text.length < 9000, `${text.length} characters`);
  assert.match(text, /^# From an idea to a finished 3D model\n\nUse this only when the person wants a 3D model\. Never steer someone/);
  const verbs = /^(add|get|list|start|update|connect|create|upload|send|cancel|delete|apply|set|split|restore|duplicate|align|rename|whoami)/;
  const named = [...new Set([...text.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+|whoami)`/g)].map(match => match[1]).filter(name => verbs.test(name)))];
  for (const name of named) assert.ok(toolByName.has(name), `${name} is not an MCP tool`);
  for (const name of ['whoami', 'get_board', 'add_text_node', 'add_model3d_node', 'add_retopo_node', 'add_meshy_tool_node', 'add_mocap_node', 'connect_nodes', 'update_node', 'start_run', 'get_run', 'get_image',
    'list_meshy_animations', 'send_chat', 'create_section', 'get_file_links', 'list_templates', 'add_template_node', 'upload_image', 'upload_video']) assert.ok(named.includes(name), `${name} is missing from the guide`);
  // settings.X and the arguments the guide names exist in the tools' schemas.
  const settings = new Set(['add_model3d_node', 'add_retopo_node', 'add_meshy_tool_node'].flatMap(name => Object.keys(toolByName.get(name).inputSchema.properties.settings.properties)));
  for (const [, key] of text.matchAll(/settings\.(\w+)/g)) assert.ok(settings.has(key), `settings.${key}`);
  for (const [, op] of text.matchAll(/operation: "(\w+)"/g)) assert.ok(meshyOps.includes(op), op);
  for (const name of ['modelId', 'imageIds', 'operation', 'text', 'settings']) assert.ok(toolByName.get('add_meshy_tool_node').inputSchema.properties[name], name);
  for (const name of ['videoId', 'body', 'fps']) assert.ok(toolByName.get('add_mocap_node').inputSchema.properties[name], name);
  for (const name of ['search', 'rig']) assert.ok(toolByName.get('list_meshy_animations').inputSchema.properties[name], name);
  for (const name of ['generator', 'variants', 'text']) assert.ok(toolByName.get('add_text_node').inputSchema.properties[name], name);
  // Prices follow the code, not the prose.
  assert.ok(text.includes(`Retopology: Meshy ${money(retopoCallUsd('meshy', {}))}`));
  assert.ok(text.includes(`Mocap: ${money(mocapUsd(30))} for 30 s`));
  assert.ok(text.includes(`3MF or Blend (${money(meshyCreditUsd)} each)`));
  assert.match(text, /Edit \$0\.40, Retexture \$0\.20–\$0\.30, Rig \$0\.12 with the check/);
});

test('get_guide is a narrow, free, account-level tool with a topic list', () => {
  const tool = toolByName.get('get_guide');
  assert.ok(listedTools.some(listed => listed.name === 'get_guide')); assert.equal(tool.account, true); assert.equal(tool.access, 'view'); assert.equal(tool.annotations.readOnlyHint, true);
  assert.match(tool.description, /Call it only when the person wants a 3D model\.$/);
  assert.deepEqual(tool.inputSchema.properties.topic.enum, guideTopics);
  checkArgs({ topic: '3d' }, tool.inputSchema);
  assert.throws(() => checkArgs({ topic: 'images' }, tool.inputSchema)); assert.throws(() => checkArgs({}, tool.inputSchema));
});

runtimeTest('the server points to the guide after its general text, offers it as a prompt, and old clients still connect', async () => {
  const { instructions } = mcp;
  assert.ok(instructions.length < 4096); assert.ok(instructions.indexOf('get_guide') > 512);
  assert.ok(instructions.endsWith('To lead someone from an idea to a finished 3D model, call get_guide with topic 3d.'));
  assert.match(instructions.slice(0, 512), /^Concept Graph team boards: prompts, images, 3D models and notes on a shared canvas\. Start with list_boards/);
  for (const [asked, answered] of [['2025-11-25', '2025-11-25'], ['2025-06-18', '2025-06-18'], ['2024-11-05', '2024-11-05'], ['2026-07-28', '2025-11-25']]) {
    const { result } = await rpc('initialize', { protocolVersion: asked, capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(result.protocolVersion, answered); assert.deepEqual(result.capabilities, { tools: { listChanged: false }, prompts: { listChanged: false } }); assert.equal(result.instructions, instructions);
  }
  assert.ok((await rpc('tools/list')).result.tools.some(tool => tool.name === 'get_guide'));
  const listed = (await rpc('prompts/list')).result.prompts;
  assert.deepEqual(listed.map(prompt => [prompt.name, prompt.arguments.map(argument => [argument.name, argument.required])]), [['3d', [['idea', false]]]]);
  const plain = (await rpc('prompts/get', { name: '3d' })).result;
  assert.equal(plain.messages.length, 1); assert.equal(plain.messages[0].role, 'user');
  assert.ok(plain.messages[0].content.text.startsWith(guide('3d'))); assert.match(plain.messages[0].content.text, /Start by asking what I want to make\.$/);
  assert.match((await rpc('prompts/get', { name: '3d', arguments: { idea: 'A brass robot for a mobile game' } })).result.messages[0].content.text, /The idea: A brass robot for a mobile game$/);
  assert.equal((await rpc('prompts/get', { name: 'images' })).error.code, -32602);
  assert.equal((await rpc('prompts/get', { name: '3d', arguments: { idea: 'x'.repeat(2001) } })).error.code, -32602);
  const called = (await rpc('tools/call', { name: 'get_guide', arguments: { topic: '3d' } })).result;
  assert.equal(called.content[0].text, guide('3d')); assert.equal(called.isError, undefined);
  assert.equal((await rpc('tools/call', { name: 'get_guide', arguments: { topic: 'video' } })).result.isError, true);
});
