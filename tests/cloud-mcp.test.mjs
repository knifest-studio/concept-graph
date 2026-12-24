import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { pngPixels } from '../cloud/png-frame.mjs';
import { generationFor, imageSize, promptText } from '../graph.mjs';
import { signSession } from '../cloud/auth.mjs';
import { signInReturn } from '../src/cloud-boards.mjs';
import { applyLocalGraph, readCloudGraph } from '../src/cloud-sync.mjs';
import { checkArgs, listedTools, revisionOf, runBoardTool, toolByName } from '../cloud/mcp-tools.mjs';
import { unavailable } from '../cloud/nano-banana.mjs';
import { editCubeGlb } from './fixtures/cube-glb.mjs';
import { png as embeddedPng } from '../scripts/fbx-sample.mjs';
import { freezeLentRuns } from './lent-runs.mjs';
import { sentJson } from './sent-body.mjs';

test('connect_nodes refuses prompt inputs ignored by ControlNet', () => {
  const node = (id, data) => ({ id, type: 'text', position: { x: 0, y: 0 }, data });
  const graph = { nodes: [node('p', { text: 'A knight' }), node('c', { task: 'controlnet', text: '' })], edges: [], groups: [], runs: [] };
  assert.throws(() => runBoardTool(toolByName.get('connect_nodes'), { graph, args: { source: 'p', target: 'c' } }), /ControlNet takes images only/);
  assert.deepEqual(graph.edges, []);
});

test('connect_nodes accepts and ignores main from agents connected before the Main image port was removed', () => {
  const image = id => ({ id, type: 'image', position: { x: 0, y: 0 }, data: { asset: '12345678-1234-1234-1234-123456789abc.png' } });
  const prompt = { id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: 'Edit', generator: 'gpt-image' } };
  const graph = { nodes: [prompt, image('i'), image('other')], edges: [{ id: 'ip', source: 'i', target: 'p' }], groups: [], runs: [] }, ctx = { graph, templates: [], revision: 'test' };
  const connect = (graph, source, main) => runBoardTool(toolByName.get('connect_nodes'), { ...ctx, graph, args: { source, target: 'p', ...(main === undefined ? {} : { main }) } });
  const first = connect(graph, 'i', true);
  assert.deepEqual(first.graph.edges, graph.edges); assert.equal(first.result.edgeId, 'ip'); assert.equal(first.graph.nodes[0].data.mainImage, undefined);
  const second = connect(first.graph, 'other', true);
  assert.equal(second.graph.edges.length, 2); assert.equal(second.graph.nodes[0].data.mainImage, undefined);
  assert.ok(second.graph.edges.every(edge => Object.keys(edge).sort().join() === 'id,source,target'));
  assert.throws(() => connect(graph, 'i'), /already exists/);
  // A choice made through the old port stays on the prompt; get_board still shows it.
  const old = structuredClone(graph); old.nodes[0].data.mainImage = 'i';
  const kept = connect(old, 'other', false).graph;
  assert.equal(kept.nodes[0].data.mainImage, 'i'); assert.equal(runBoardTool(toolByName.get('get_board'), { ...ctx, graph: kept, args: {} }).result.nodes[0].data.mainImage, 'i');
  const cycle = structuredClone(graph); cycle.edges = [{ id: 'pi', source: 'p', target: 'i' }];
  assert.throws(() => connect(cycle, 'i', true), /loop/);
});

test('only connections a tool adds name their images and take a frame of the video', () => {
  const image = id => ({ id, type: 'image', position: { x: 0, y: 0 }, data: { asset: '12345678-1234-1234-1234-123456789abc.png', caption: 'Robot' } });
  const text = (id, data) => ({ id, type: 'text', position: { x: 0, y: 0 }, data: { text: 'Motion', ...data } });
  const graph = { nodes: [text('video', { task: 'video', videoModel: 'kling' }), text('p', { generator: 'nano-banana' }), ...['a', 'b', 'c'].map(image)],
    edges: [{ id: 'a-video', source: 'a', target: 'video' }, { id: 'a-p', source: 'a', target: 'p' }, { id: 'b-p', source: 'b', target: 'p' }], groups: [], runs: [] };
  const run = (name, args) => runBoardTool(toolByName.get(name), { graph, templates: [], revision: 'test', args }).graph.nodes;
  const names = nodes => nodes.filter(node => node.type === 'image').map(node => node.data.caption), roles = nodes => nodes.find(node => node.id === 'video').data.videoRoles;
  // Images connected before are left as they were, by an edit that connects nothing as well.
  const moved = run('update_node', { nodeId: 'video', position: { x: 40, y: 0 } });
  assert.deepEqual([names(moved), roles(moved)], [['Robot', 'Robot', 'Robot'], undefined]);
  const connected = run('connect_nodes', { source: 'b', target: 'video' });
  assert.deepEqual(Object.keys(roles(connected)), ['b']); assert.equal(names(connected)[0], 'Robot'); assert.notEqual(names(connected)[1], 'Robot');
});

test('update_node switching a prompt to GPT Image leaves its connections as they are', () => {
  const image = id => ({ id, type: 'image', position: { x: 0, y: 0 }, data: { asset: '12345678-1234-1234-1234-123456789abc.png' } });
  const graph = { nodes: [{ id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: 'Edit', generator: 'nano-banana' } }, image('a'), image('b')], edges: [{ id: 'bp', source: 'b', target: 'p' }, { id: 'ap', source: 'a', target: 'p' }], groups: [], runs: [] };
  const switched = runBoardTool(toolByName.get('update_node'), { graph, templates: [], revision: 'test', args: { nodeId: 'p', generator: 'gpt-image' } }).graph.nodes[0];
  assert.equal(switched.data.generator, 'gpt-image'); assert.equal(switched.data.mainImage, undefined);
});

test('get_board and update_node preserve image edits and validate malformed masks through the shared graph validator', () => {
  const asset = '12345678-1234-1234-1234-123456789abc.png', mask = { asset, marked: asset, base: asset, source: asset };
  const uncropped = { asset, pixels: { width: 10, height: 10 }, rect: { x: 1, y: 1, width: 8, height: 8 } };
  const graph = { nodes: [{ id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { asset, mask, uncropped } }], edges: [], groups: [], runs: [] };
  const ctx = { graph, templates: [], revision: 'test', args: {} };
  const shown = runBoardTool(toolByName.get('get_board'), ctx).result.nodes[0];
  assert.deepEqual(shown.data.mask, mask); assert.deepEqual(shown.data.uncropped, uncropped);
  const updated = runBoardTool(toolByName.get('update_node'), { ...ctx, args: { nodeId: 'i', caption: 'New name', position: { x: 30, y: 20 } } }).graph.nodes[0];
  assert.deepEqual(updated.data.mask, mask); assert.deepEqual(updated.data.uncropped, uncropped); assert.equal(updated.data.caption, 'New name');
  const invalid = structuredClone(graph); invalid.nodes[0].data.mask.asset = 'bad.png';
  assert.throws(() => runBoardTool(toolByName.get('update_node'), { ...ctx, graph: invalid, args: { nodeId: 'i', caption: 'Name' } }), /Invalid image mask/);
});

test('add_image_node stores a unique prompt name from caption, filename or the Image fallback', () => {
  const graph = { nodes: [], edges: [], groups: [], runs: [] }, tool = toolByName.get('add_image_node');
  const add = args => {
    const { nodeId } = tool.run({ graph, args: { asset: '12345678-1234-1234-1234-123456789abc.png', ...args }, prepared: {} });
    return graph.nodes.find(node => node.id === nodeId).data;
  };
  assert.equal(add({}).caption, 'Image 1');
  assert.equal(add({ label: 'image.png', caption: '  ' }).caption, 'Image 2');
  const file = add({ label: 'Canyon.jpg' });
  assert.deepEqual([file.caption, file.label], ['Canyon', 'Canyon.jpg']);
  assert.equal(add({ label: 'Canyon.jpg', caption: 'Storm 3' }).caption, 'Storm 3');
  graph.pages = [{ id: 'page-1', name: 'Page 1' }, { id: 'other', name: 'Other' }];
  assert.equal(add({ label: 'Canyon.jpg', pageId: 'other' }).caption, 'Canyon 2');
  assert.equal(add({ caption: 'Storm 3', pageId: 'other' }).caption, 'Storm 3 2');
});

// Only the Cloudflare base classes and KV are replaced; OAuth, routing, Yjs, SQL and the rooms run for real.
let DatabaseSync, worker, BoardRoom, Directory;
if (nodeModule.registerHooks) {
  ({ DatabaseSync } = await import('node:sqlite'));
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'cloudflare:workers') return nextResolve(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent('export const env = {}; export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }'), shortCircuit: true };
    }
  });
  try { ({ default: worker, BoardRoom, Directory } = await import('../cloud/worker.mjs')); }
  finally { hooks.deregister(); }
}
const runtimeTest = nodeModule.registerHooks ? test : test.skip;

test('chat MCP schemas distinguish viewer-access writes from read-only tools', () => {
  assert.equal(toolByName.get('list_chat').annotations.readOnlyHint, true);
  assert.equal(toolByName.get('send_chat').access, 'view');
  assert.equal(toolByName.get('send_chat').annotations.readOnlyHint, false);
  assert.equal(toolByName.get('send_chat').annotations.idempotentHint, false);
  const boardId = '12345678-1234-1234-1234-123456789abc';
  checkArgs({ boardId, text: 'hi', nodeId: 'node' }, toolByName.get('send_chat').inputSchema);
  for (const args of [{ boardId, text: '' }, { boardId, text: 'x'.repeat(2001) }, { boardId, text: 'hi', agent: true }]) assert.throws(() => checkArgs(args, toolByName.get('send_chat').inputSchema));
  assert.throws(() => checkArgs({ boardId, before: '1' }, toolByName.get('list_chat').inputSchema));
});
const site = 'http://localhost:8787', redirect = 'http://localhost:9999/callback';

function png(width = 1, height = 1) {
  const bytes = new Uint8Array(33), view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]); view.setUint32(16, width); view.setUint32(20, height); bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

// Workers KV as the OAuth library uses it: values with optional metadata, prefix listing, expiry ignored.
function kv() {
  const values = new Map();
  return {
    async get(key, options) { const item = values.get(key); if (!item) return null; const type = typeof options === 'string' ? options : options?.type; return type === 'json' ? JSON.parse(item.value) : item.value; },
    async getWithMetadata(key, options) { const item = values.get(key); return { value: item ? await this.get(key, options) : null, metadata: item?.metadata ?? null }; },
    async put(key, value, options = {}) { values.set(key, { value: typeof value === 'string' ? value : JSON.stringify(value), metadata: options.metadata }); },
    async delete(key) { values.delete(key); },
    async list({ prefix = '', limit = 1000, cursor } = {}) {
      const keys = [...values.keys()].filter(key => key.startsWith(prefix)).sort(), start = cursor ? Number(cursor) : 0, page = keys.slice(start, start + limit);
      return { keys: page.map(name => ({ name, metadata: values.get(name).metadata })), list_complete: start + limit >= keys.length, ...(start + limit < keys.length ? { cursor: String(start + limit) } : {}) };
    },
  };
}

function setup(t, settings = {}) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  const directory = new Directory({ storage: { sql } }, settings), files = new Map(), rooms = new Map(), waits = [];
  const env = {
    SESSION_SECRET: 'session-test', OAUTH_KV: kv(), ...settings,
    Directory: { idFromName: name => name, get: () => directory },
    BoardRoom: { idFromName: name => name, get: name => rooms.get(name) || room(name) },
    FILES: {
      async put(key, bytes, metadata) {
        if (metadata?.onlyIf?.get('If-None-Match') === '*' && files.has(key)) return null;
        const file = { bytes: new Uint8Array(bytes), size: bytes.byteLength, ...metadata };
        files.set(key, file); return file;
      },
      // A range given as { offset, length } reads only those bytes, as R2 does.
      async get(key, options) {
        const file = files.get(key), range = Number.isFinite(options?.range?.offset) ? options.range : null;
        const bytes = file && range ? file.bytes.slice(range.offset, range.offset + (range.length ?? file.size)) : file?.bytes.slice();
        return file ? { size: file.size, httpMetadata: file.httpMetadata, arrayBuffer: async () => bytes.buffer, get body() { return new Blob([bytes]).stream(); } } : null;
      },
      async head(key) { return files.get(key) || null; },
      async delete(keys) { for (const key of [keys].flat()) files.delete(key); },
    },
    ASSETS: { fetch: async () => new Response('static') },
  };
  const room = name => {
    const roomDatabase = new DatabaseSync(':memory:'); t.after(() => roomDatabase.close());
    const roomSql = { exec(query, ...bindings) { const rows = roomDatabase.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
    const values = new Map(), storage = { sql: roomSql, kv: { get: key => values.get(key), put: (key, value) => values.set(key, value), delete: key => values.delete(key) }, transactionSync: callback => callback(),
      get: async key => values.get(key), put: async (key, value) => { values.set(key, value); }, deleteAll: async () => values.clear(), getAlarm: async () => null, setAlarm: async () => {} };
    const created = new BoardRoom({ storage, id: { name }, waitUntil: promise => waits.push(promise), blockConcurrencyWhile: callback => callback(), getWebSockets: () => [] }, env);
    created.onSave = async () => {}; freezeLentRuns(created);
    rooms.set(name, created); t.after(() => created.document.destroy());
    return created;
  };
  const ctx = { waitUntil: promise => waits.push(promise), passThroughOnException() {}, props: {} };
  // `from.cf` is where Cloudflare says requests come from.
  const from = {}, request = (path, init = {}) => worker.fetch(Object.defineProperty(new Request(`${site}${path}`, { redirect: 'manual', ...init }), 'cf', { value: from.cf }), env, ctx);
  return { env, directory, files, rooms, room, request, from, settle: () => Promise.all(waits) };
}

const cookies = response => response.headers.getSetCookie().map(cookie => cookie.split(';')[0]);

// The flow an MCP client runs: register, send the person to consent, swap the code for a token.
async function connect(request, email, name = 'Lead') {
  const session = `cg_session=${await signSession({ name, email }, 'session-test')}`;
  const registered = await (await request('/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Test Agent', redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) })).json();
  const verifier = randomBytes(32).toString('base64url'), challenge = createHash('sha256').update(verifier).digest('base64url');
  const query = new URLSearchParams({ response_type: 'code', client_id: registered.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', scope: 'boards', resource: `${site}/mcp` });
  const signIn = await request(`/oauth/authorize?${query}`);
  const consent = await request(`/oauth/authorize?${query}`, { headers: { Cookie: session } });
  const html = await consent.text(), handle = html.match(/name="handle" value="([^"]+)"/)?.[1];
  const approved = await request(`/oauth/authorize?${query}`, { method: 'POST', headers: { Cookie: [session, ...cookies(consent)].join('; '), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ handle, decision: 'approve' }) });
  const back = new URL(approved.headers.get('Location'));
  const token = await (await request('/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code'), redirect_uri: redirect, client_id: registered.client_id, code_verifier: verifier, resource: `${site}/mcp` }) })).json();
  let id = 0;
  const rpc = async (method, params) => (await request('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, ...(params ? { params } : {}) }) })).json();
  const tool = async (name, args = {}) => {
    const { result } = await rpc('tools/call', { name, arguments: args });
    return result.isError ? { error: result.content[0].text } : result.content.length === 1 && result.content[0].type === 'text' ? JSON.parse(result.content[0].text) : result.content;
  };
  return { signIn, consent, html, approved, back, token, rpc, tool, session };
}

runtimeTest('one request carries at most 20 calls, so a batch cannot exhaust the Worker', async t => {
  const { request } = setup(t), lead = await connect(request, 'lead@studio.example');
  const send = count => request('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${lead.token.access_token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify(Array.from({ length: count }, (_, id) => ({ jsonrpc: '2.0', id, method: 'tools/list' }))) });
  const allowed = await send(20);
  assert.equal(allowed.status, 200); assert.equal((await allowed.json()).length, 20);
  const refused = await send(21);
  assert.equal(refused.status, 400); assert.deepEqual((await refused.json()).error, { code: -32600, message: 'Send at most 20 calls in one request.' });
});

test('every tool schema is an object schema the checker accepts, and sign-in may return to a pending agent connection', () => {
  assert.ok(listedTools.length >= 40);
  for (const tool of listedTools) { assert.equal(tool.inputSchema.type, 'object', tool.name); assert.equal(typeof tool.description, 'string'); }
  assert.throws(() => checkArgs({ boardId: 'x' }, listedTools.find(tool => tool.name === 'get_board').inputSchema), /boardId is invalid/);
  assert.equal(signInReturn('/oauth/authorize?client_id=a&state=b'), '/oauth/authorize?client_id=a&state=b');
  for (const value of ['//evil.example/oauth/authorize?x', '/oauth/authorize', '/oauth/authorizex?y', `/oauth/authorize?${'a'.repeat(2100)}`, '/oauth/authorize?a#b']) assert.equal(signInReturn(value), '/', value);
  assert.equal(revisionOf(new Uint8Array([1, 2, 3])), revisionOf(new Uint8Array([1, 2, 3])));
  assert.notEqual(revisionOf(new Uint8Array([1, 2, 3])), revisionOf(new Uint8Array([1, 2, 4])));
});

runtimeTest('cloud config lets the Worker answer agent discovery, OAuth and MCP routes', async () => {
  const config = JSON.parse((await readFile(new URL('../cloud/wrangler.jsonc', import.meta.url), 'utf8')));
  for (const route of ['/mcp', '/oauth/*', '/.well-known/*']) assert.ok(config.assets.run_worker_first.includes(route), route);
  assert.equal(config.kv_namespaces.find(item => item.binding === 'OAUTH_KV')?.binding, 'OAUTH_KV');
  assert.ok(config.compatibility_flags.includes('global_fetch_strictly_public'));
});

runtimeTest('an agent finds the sign-in, connects with the person’s consent and gets a token only for this site', async t => {
  const { request } = setup(t);
  const challenge = await request('/mcp', { method: 'POST', body: '{}' });
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get('WWW-Authenticate'), /resource_metadata="http:\/\/localhost:8787\/\.well-known\/oauth-protected-resource\/mcp"/);
  const resource = await (await request('/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(resource.resource, `${site}/mcp`); assert.deepEqual(resource.authorization_servers, [site]);
  const metadata = await (await request('/.well-known/oauth-authorization-server')).json();
  assert.equal(metadata.authorization_endpoint, `${site}/oauth/authorize`); assert.equal(metadata.registration_endpoint, `${site}/oauth/register`);

  const { signIn, html, back, token } = await connect(request, 'lead@studio.example');
  // Signed out, the page offers Google sign-in that comes back to this same request.
  const signInHtml = await signIn.text();
  assert.match(signInHtml, /Sign in to connect your agent/);
  assert.match(decodeURIComponent(signInHtml.match(/href="\/api\/auth\/google\?next=([^"]+)"/)[1]), /^\/oauth\/authorize\?response_type=code&/);
  assert.match(html, /Allow Test Agent to use your boards\?/); assert.match(html, /lead@studio\.example/); assert.match(html, /an app on your computer/);
  assert.equal(back.origin + back.pathname, redirect); assert.equal(back.searchParams.get('state'), 'xyz');
  assert.equal(token.token_type.toLowerCase(), 'bearer'); assert.ok(token.access_token && token.refresh_token);

  // Deny goes back to the agent with access_denied; a forged form without the consent cookie is refused.
  const session = `cg_session=${await signSession({ name: 'Lead', email: 'lead@studio.example' }, 'session-test')}`;
  const registered = await (await request('/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Other', redirect_uris: [redirect], token_endpoint_auth_method: 'none' }) })).json();
  const query = new URLSearchParams({ response_type: 'code', client_id: registered.client_id, redirect_uri: redirect, code_challenge: 'x'.repeat(43), code_challenge_method: 'S256', state: 's', scope: 'boards', resource: `${site}/mcp` });
  const page = await request(`/oauth/authorize?${query}`, { headers: { Cookie: session } }), handle = (await page.text()).match(/name="handle" value="([^"]+)"/)[1];
  const forged = await request(`/oauth/authorize?${query}`, { method: 'POST', headers: { Cookie: session, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ handle, decision: 'approve' }) });
  assert.equal(forged.status, 400);
  const denied = await request(`/oauth/authorize?${query}`, { method: 'POST', headers: { Cookie: [session, ...cookies(page)].join('; '), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ handle, decision: 'deny' }) });
  assert.equal(new URL(denied.headers.get('Location')).searchParams.get('error'), 'access_denied');
});

runtimeTest('an agent sees and edits a board live, within the person’s role', async t => {
  const { request, directory, rooms, files, env } = setup(t);
  const lead = await connect(request, 'lead@studio.example');
  const init = await lead.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.protocolVersion, '2025-06-18'); assert.equal(init.result.serverInfo.name, 'concept-graph-cloud');
  assert.equal((await request('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${lead.token.access_token}` }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).status, 202);
  assert.ok((await lead.rpc('tools/list')).result.tools.some(tool => tool.name === 'add_sticky'));
  assert.equal((await lead.tool('whoami')).user.email, 'lead@studio.example');

  const { board } = await lead.tool('create_board', { name: 'Robots' });
  assert.equal(board.role, 'owner');
  assert.deepEqual((await lead.tool('list_boards')).boards.map(item => item.name), ['Robots']);
  const boardId = board.id;
  const { asset } = await lead.tool('upload_image', { data: Buffer.from(png(400, 200)).toString('base64') });
  assert.match(asset, /^[\da-f-]{36}\.png$/);
  assert.match((await lead.tool('upload_image', { data: Buffer.from('not an image').toString('base64') })).error, /PNG, JPEG/);

  const prompt = await lead.tool('add_text_node', { boardId, text: 'A courier robot', generator: 'nano-banana', variants: 2 });
  // The schema allows the same counts as the board: any whole number up to 32.
  const many = await lead.tool('add_text_node', { boardId, text: 'Many robots', generator: 'nano-banana', variants: 16 });
  assert.match((await lead.tool('add_text_node', { boardId, text: 'Too many', generator: 'nano-banana', variants: 33 })).error, /variants/);
  assert.equal((await lead.tool('update_node', { boardId, nodeId: many.nodeId, variants: 32 })).error, undefined);
  assert.match((await lead.tool('update_node', { boardId, nodeId: many.nodeId, variants: 33 })).error, /variants/);
  assert.equal(readCloudGraph(rooms.get(boardId).document).nodes.find(node => node.id === many.nodeId).data.variants, 32);
  await lead.tool('delete_nodes', { boardId, nodeIds: [many.nodeId] });
  const image = await lead.tool('add_image_node', { boardId, asset, caption: 'Front' });
  assert.deepEqual(await lead.tool('connect_nodes', { boardId, source: image.nodeId, target: prompt.nodeId }).then(value => typeof value.edgeId), 'string');
  const sticky = await lead.tool('add_sticky', { boardId, text: 'Make it friendlier', position: { x: 0, y: 600 } });
  const shape = await lead.tool('add_shape', { boardId, shape: 'ellipse', text: 'Idea', position: { x: 400, y: 600 } });
  const arrow = await lead.tool('add_arrow', { boardId, from: { nodeId: sticky.nodeId }, to: { nodeId: shape.nodeId } });
  const stamp = await lead.tool('add_stamp', { boardId, kind: 'heart', nodeId: image.nodeId });
  assert.match((await lead.tool('add_stamp', { boardId, kind: 'heart', nodeId: arrow.nodeId })).error, /Stamps can go on/);
  assert.match((await lead.tool('connect_nodes', { boardId, source: sticky.nodeId, target: prompt.nodeId })).error, /prompt or image into a prompt/);
  await lead.tool('add_drawing', { boardId, points: [[0, 900], [50, 950], [100, 900]], color: '#e63946' });
  const section = await lead.tool('create_section', { boardId, name: 'Notes', around: [sticky.nodeId, shape.nodeId] });
  assert.ok(section.width >= 400);

  // The room's document holds it all, so everyone on the board sees it at once.
  const live = readCloudGraph(rooms.get(boardId).document);
  assert.deepEqual(live.nodes.map(node => node.type).sort(), ['arrow', 'drawing', 'image', 'shape', 'stamp', 'sticky', 'text']);
  const placed = live.nodes.find(node => node.id === image.nodeId);
  assert.equal(placed.data.aspect, 0.5); assert.equal(placed.data.author.name, 'Lead');
  assert.deepEqual(live.nodes.find(node => node.id === prompt.nodeId).data, { ...live.nodes.find(node => node.id === prompt.nodeId).data, text: 'A courier robot', generator: 'nano-banana', variants: 2 });
  assert.equal(live.nodes.find(node => node.id === arrow.nodeId).data.from.node, sticky.nodeId);
  assert.equal(live.sections[0].name, 'Notes');

  const view = await lead.tool('get_board', { boardId });
  assert.equal(view.board.name, 'Robots'); assert.equal(view.nodes.length, 7); assert.ok(view.nodes.every(node => node.page === 'page-1' && node.size.width > 0));
  assert.equal(view.sections.length, 1); assert.match(view.revision, /^[\da-f]{16}$/);

  // Moving a section carries what lies inside it; moving a node carries its stamp.
  await lead.tool('update_section', { boardId, sectionId: section.sectionId, position: { x: section.x + 100, y: section.y } });
  await lead.tool('update_node', { boardId, nodeId: image.nodeId, position: { x: placed.position.x, y: placed.position.y + 50 } });
  const moved = readCloudGraph(rooms.get(boardId).document), find = id => moved.nodes.find(node => node.id === id);
  assert.equal(find(sticky.nodeId).position.x, 100); assert.equal(find(shape.nodeId).position.x, 500);
  assert.equal(find(stamp.nodeId).position.y, live.nodes.find(node => node.id === stamp.nodeId).position.y + 50);
  assert.match((await lead.tool('update_node', { boardId, nodeId: sticky.nodeId, caption: 'x' })).error, /caption does not apply to a sticky/);

  // Plain text, as the Text tool makes it: it grows with its text until given a width; image cards take a width too.
  const words = await lead.tool('add_textbox', { boardId, text: 'Look here', size: 40, position: { x: 0, y: 1200 } });
  const textbox = () => readCloudGraph(rooms.get(boardId).document).nodes.find(node => node.id === words.nodeId);
  assert.deepEqual({ type: textbox().type, text: textbox().data.text, size: textbox().data.size, color: textbox().data.color, width: textbox().data.width }, { type: 'textbox', text: 'Look here', size: 40, color: undefined, width: undefined });
  assert.match((await lead.tool('add_textbox', { boardId, text: 'x', size: 30 })).error, /size/);
  await lead.tool('update_node', { boardId, nodeId: words.nodeId, text: 'Look over here', width: 120, size: 16, color: '#e63946' });
  assert.deepEqual([textbox().data.text, textbox().data.width, textbox().data.size, textbox().data.color], ['Look over here', 120, 16, '#e63946']);
  assert.match((await lead.tool('update_node', { boardId, nodeId: words.nodeId, text: '  ' })).error, /needs text/);
  await lead.tool('update_node', { boardId, nodeId: words.nodeId, fitWidth: true });
  assert.equal(textbox().data.width, undefined);
  assert.ok((await lead.tool('add_arrow', { boardId, from: { nodeId: words.nodeId }, to: { nodeId: sticky.nodeId } })).nodeId);
  await lead.tool('update_node', { boardId, nodeId: image.nodeId, width: 620 });
  assert.equal(find(image.nodeId).data.width, undefined); assert.equal(readCloudGraph(rooms.get(boardId).document).nodes.find(node => node.id === image.nodeId).data.width, 620);
  assert.match((await lead.tool('update_node', { boardId, nodeId: image.nodeId, width: 60 })).error, /120–2000/);
  assert.match((await lead.tool('update_node', { boardId, nodeId: image.nodeId, width: 400, fitWidth: true })).error, /not both/);
  assert.match((await lead.tool('update_node', { boardId, nodeId: sticky.nodeId, size: 16 })).error, /size does not apply to a sticky/);
  await lead.tool('update_node', { boardId, nodeId: image.nodeId, fitWidth: true });
  assert.equal(readCloudGraph(rooms.get(boardId).document).nodes.find(node => node.id === image.nodeId).data.width, undefined);
  await lead.tool('delete_nodes', { boardId, nodeIds: [words.nodeId] });

  const page = await lead.tool('add_page', { boardId, name: 'Ideas' });
  assert.match((await lead.tool('add_sticky', { boardId, text: 'Where?' })).error, /2 pages; pass pageId/);
  await lead.tool('add_sticky', { boardId, text: 'Elsewhere', pageId: page.pageId });
  assert.equal((await lead.tool('get_board', { boardId, pageId: page.pageId })).nodes.length, 1);

  // Deleting the image takes its stamp and connection; the arrow's ends stay where they were drawn.
  await lead.tool('delete_nodes', { boardId, nodeIds: [image.nodeId, sticky.nodeId] });
  const after = readCloudGraph(rooms.get(boardId).document);
  assert.ok(!after.nodes.some(node => [image.nodeId, stamp.nodeId, sticky.nodeId].includes(node.id)));
  assert.equal(after.edges.length, 0); assert.equal(after.nodes.find(node => node.id === arrow.nodeId).data.from.node, undefined);

  // apply_graph refuses a replacement built from an older read.
  const stale = view.revision, fresh = await lead.tool('get_board', { boardId });
  assert.match((await lead.tool('apply_graph', { boardId, revision: stale, nodes: [], edges: [], groups: [] })).error, /changed since/);
  const kept = fresh.nodes.filter(node => node.page === 'page-1');
  assert.equal((await lead.tool('apply_graph', { boardId, revision: fresh.revision, nodes: kept, edges: [], groups: [], pages: [{ id: 'page-1', name: 'Main' }] })).applied, true);
  assert.deepEqual(readCloudGraph(rooms.get(boardId).document).pages.map(item => item.name), ['Main']);

  // Custom nodes live in the board.
  const { template } = await lead.tool('create_template', { boardId, name: 'Style', instructions: 'Warm light', assets: [asset] });
  const custom = await lead.tool('add_template_node', { boardId, templateId: template.id, text: 'Robot', pageId: 'page-1' });
  assert.equal(readCloudGraph(rooms.get(boardId).document).nodes.find(node => node.id === custom.nodeId).data.template.instructions, 'Warm light');
  assert.equal((await lead.tool('list_templates', { boardId })).templates.length, 1);
  // Variables: the custom node names them, each prompt sets its own values, and the instructions go out filled in.
  const { template: poster } = await lead.tool('create_template', { boardId, name: 'Poster', instructions: 'A {{style}} poster with {{count}} stars', assets: [],
    variables: [{ name: 'style', type: 'choice', value: 'noir', options: ['noir', 'retro'] }, { name: 'count', type: 'number', value: 3 }] });
  assert.equal((await lead.tool('list_templates', { boardId })).templates.find(item => item.id === poster.id).variables.length, 2);
  const filled = await lead.tool('add_template_node', { boardId, templateId: poster.id, variables: { style: 'retro' }, pageId: 'page-1' });
  assert.equal((await lead.tool('update_node', { boardId, nodeId: filled.nodeId, variables: { count: 7 } })).error, undefined);
  const stored = readCloudGraph(rooms.get(boardId).document).nodes.find(node => node.id === filled.nodeId);
  assert.deepEqual(stored.data.variables, { style: 'retro', count: 7 });
  assert.deepEqual((await lead.tool('get_node', { boardId, nodeId: filled.nodeId })).data.variables, { style: 'retro', count: 7 });
  assert.equal(promptText(stored), 'Custom node instructions:\nA retro poster with 7 stars');
  assert.match((await lead.tool('update_node', { boardId, nodeId: filled.nodeId, variables: { style: 'oil' } })).error, /takes one of: noir, retro/);
  assert.match((await lead.tool('update_node', { boardId, nodeId: custom.nodeId, variables: { style: 'retro' } })).error, /custom node that has variables/);

  // Codex prompts run only in a browser; Nano Banana needs the site's key.
  await lead.tool('update_node', { boardId, nodeId: prompt.nodeId, generator: 'codex' });
  // Codex runs on the person's own computer: without their board open there is nothing to start it.
  assert.match((await lead.tool('start_run', { boardId, nodeId: prompt.nodeId })).error, /open the board in Concept Graph with the helper connected/i);
  // With it open, only that person's editing tabs are asked, one at a time, and the first that starts the run answers.
  const boardRoom = rooms.get(boardId), asked = [], codexRun = '11111111-2222-4333-8444-555555555555', theirRun = '66666666-7777-4888-9999-000000000000';
  const tab = (id, email, role, answer) => ({ id, state: { email, role }, answer });
  const tabs = [tab('viewer-tab', 'viewer@studio.example', 'edit', { runId: 'wrong' }), tab('lead-view', 'lead@studio.example', 'view', { runId: 'wrong' }),
    tab('lead-unpaired', 'lead@studio.example', 'owner', { error: 'Connect the Concept Graph helper on the open board first.' }), tab('lead-ready', 'lead@studio.example', 'owner', { runId: codexRun })];
  boardRoom.getConnections = () => tabs;
  boardRoom.sendCustomMessage = (connection, message) => {
    const value = JSON.parse(message); asked.push([connection.id, value.type, value.nodeId ?? value.runId]);
    // A forged answer from a tab that was not asked is ignored.
    boardRoom.onCustomMessage({ id: 'lead-ready' === connection.id ? 'viewer-tab' : 'nobody' }, JSON.stringify({ type: 'agent-answer', requestId: value.requestId, runId: 'forged' }));
    queueMicrotask(() => boardRoom.onCustomMessage(connection, JSON.stringify({ type: 'agent-answer', requestId: value.requestId, ...connection.answer })));
  };
  assert.deepEqual(await lead.tool('start_run', { boardId, nodeId: prompt.nodeId }), { runId: codexRun, generator: 'codex', status: 'started' });
  assert.deepEqual(asked, [['lead-unpaired', 'agent-generate', prompt.nodeId], ['lead-ready', 'agent-generate', prompt.nodeId]]);
  tabs.splice(3, 1);
  assert.match((await lead.tool('start_run', { boardId, nodeId: prompt.nodeId })).error, /Connect the Concept Graph helper/);
  // Cancelling a Codex run this person started goes through their tab too.
  boardRoom.document.getMap('runs').set(codexRun, { id: codexRun, nodeId: prompt.nodeId, status: 'running', by: { name: 'Lead' } });
  tabs[2].answer = { ok: true }; asked.length = 0;
  assert.deepEqual(await lead.tool('cancel_run', { boardId, runId: codexRun }), { cancelled: codexRun });
  assert.deepEqual(asked, [['lead-unpaired', 'agent-cancel', codexRun]]);
  boardRoom.document.getMap('runs').set(theirRun, { id: theirRun, nodeId: prompt.nodeId, status: 'running', by: { name: 'Someone else' } });
  assert.match((await lead.tool('cancel_run', { boardId, runId: theirRun })).error, /Only the person who started/);
  boardRoom.getConnections = () => [];
  // Nano Banana prompts need the site's key and a place on the allowed list.
  await lead.tool('update_node', { boardId, nodeId: prompt.nodeId, generator: 'nano-banana' });
  assert.match((await lead.tool('start_run', { boardId, nodeId: prompt.nodeId })).error, /isn’t set up/);
  Object.assign(env, { GEMINI_API_KEY: 'test-key', NANO_BANANA_ALLOWED: '@elsewhere.example' });
  assert.match((await lead.tool('start_run', { boardId, nodeId: prompt.nodeId })).error, /not available for your account/);

  const images = await lead.tool('get_image', { boardId, assets: [asset] });
  // A file the person's boards don't use is refused, even with its ID.
  const elsewhere = (await lead.tool('upload_image', { data: Buffer.from(png(10, 10)).toString('base64') })).asset;
  assert.match((await lead.tool('get_image', { boardId, assets: [elsewhere] })).error, /Not used on this board/);
  assert.match((await lead.tool('get_image', { assets: [asset] })).error, /boardId/);
  assert.equal(images[1].type, 'image'); assert.equal(images[1].mimeType, 'image/png');

  // A viewer reads but cannot change; someone without access sees nothing.
  directory.changeSharing(boardId, 'lead@studio.example', { member: { email: 'viewer@studio.example', role: 'view' } });
  const viewer = await connect(request, 'viewer@studio.example', 'Viewer');
  assert.equal((await viewer.tool('get_board', { boardId })).board.role, 'view');
  assert.match((await viewer.tool('add_sticky', { boardId, text: 'Hi', pageId: 'page-1' })).error, /only view/);
  assert.match((await viewer.tool('rename_board', { boardId, name: 'Mine' })).error, /owner/);
  const stranger = await connect(request, 'stranger@mail.example', 'Stranger');
  assert.match((await stranger.tool('get_board', { boardId })).error, /access/);

  // Chat is a viewer-access write without changing the canvas revision or saving a board version.
  const beforeChat = (await lead.tool('get_board', { boardId })).revision, liveChat = [];
  boardRoom.broadcastCustomMessage = message => liveChat.push(JSON.parse(message));
  const posted = await viewer.tool('send_chat', { boardId, text: '  Review this  ', nodeId: prompt.nodeId });
  assert.equal(posted.message.author.email, undefined); assert.equal(typeof posted.message.author.id, 'number'); assert.equal(posted.message.author.name, 'Viewer'); assert.equal(posted.message.agent, true);
  assert.equal(posted.message.text, 'Review this'); assert.equal(liveChat.at(-1).type, 'chat-message');
  assert.equal((await lead.tool('get_board', { boardId })).revision, beforeChat);
  assert.equal((await lead.tool('list_chat', { boardId })).messages[0].id, posted.message.id);
  for (let index = 0; index < 7; index++) assert.ok((await viewer.tool('send_chat', { boardId, text: `Again ${index}` })).message);
  assert.match((await viewer.tool('send_chat', { boardId, text: 'Ninth' })).error, /Wait/);
  assert.match((await stranger.tool('list_chat', { boardId })).error, /access/);
  assert.match((await stranger.tool('send_chat', { boardId, text: 'No' })).error, /access/);
  assert.match((await lead.tool('send_chat', { boardId, text: '   ' })).error, /1–2000/);
  for (let index = 1; index <= 55; index++) boardRoom.chat().send({ text: `Page ${index}` }, { name: 'Lead', email: 'lead@studio.example' }, { now: index * 2000 });
  const recentChat = await viewer.tool('list_chat', { boardId }); assert.equal(recentChat.messages.length, 50); assert.equal(recentChat.more, true);
  const earlierChat = await viewer.tool('list_chat', { boardId, before: recentChat.messages.at(-1).id }); assert.equal(earlierChat.messages.length, 13); assert.equal(earlierChat.more, false);

  assert.match((await lead.tool('delete_board', { boardId, confirmName: 'robots' })).error, /exact current name/);
  const deleted = await lead.tool('delete_board', { boardId, confirmName: 'Robots' });
  assert.equal(deleted.deleted, boardId); assert.ok(Date.parse(deleted.restorableUntil) > Date.now() + 29 * 24 * 60 * 60 * 1000);
  assert.deepEqual(directory.trashFor('lead@studio.example').map(board => board.id), [boardId]);
  assert.deepEqual((await lead.tool('list_boards')).boards, []);
  assert.ok(files.size >= 1);
});

runtimeTest('an agent’s edit is saved before it hears of it, unless somebody who may edit has the board open', async t => {
  const { request, rooms } = setup(t), lead = await connect(request, 'lead@studio.example');
  const { board: { id: boardId } } = await lead.tool('create_board', { name: 'Robots' });
  await lead.tool('get_board', { boardId });
  const room = rooms.get(boardId); let open = [], saves = 0;
  room.getConnections = () => open.map(role => ({ id: role, state: { role }, send() {} }));
  room.onSave = async () => { await new Promise(resolve => setImmediate(resolve)); saves++; };
  const savesAfterEdit = async (...roles) => {
    open = roles; saves = 0;
    const { nodeId, error } = await lead.tool('add_text_node', { boardId, text: 'A courier robot' });
    assert.equal(error, undefined); assert.ok(room.document.getMap('nodes').has(nodeId));
    return saves;
  };
  assert.deepEqual([await savesAfterEdit(), await savesAfterEdit('view'), await savesAfterEdit('view', 'edit'), await savesAfterEdit('owner')], [1, 1, 0, 0]);
});

runtimeTest('room chat authenticates viewers, owns deletion, persists across hibernation and stamps live echoes', async t => {
  const { room } = setup(t), board = room(crypto.randomUUID()), sent = [], broadcasts = [];
  board.sendCustomMessage = (connection, value) => sent.push({ connection, ...JSON.parse(value) });
  board.broadcastCustomMessage = value => broadcasts.push(JSON.parse(value));
  const connection = { id: 'viewer', state: { name: 'Viewer', color: '#aabbcc', email: 'viewer@example.com', role: 'view' }, setState(update) { this.state = update(this.state); } };
  board.onCustomMessage(connection, JSON.stringify({ type: 'chat-send', key: 'one', text: 'hello', author: { name: 'Fake' }, agent: true }));
  assert.equal(sent.at(-1).message.author.name, 'Viewer'); assert.equal(sent.at(-1).message.agent, undefined); assert.equal(sent.at(-1).key, 'one');
  const id = sent.at(-1).message.id;
  board.boardChat = null;
  board.onCustomMessage(connection, JSON.stringify({ type: 'chat-send', key: 'one', text: 'hello' }));
  assert.equal(broadcasts.length, 1); assert.equal(sent.at(-1).message.id, id);
  const other = { ...connection, id: 'other', state: { name: 'Other', email: 'other@example.com', role: 'view' } };
  board.onCustomMessage(other, JSON.stringify({ type: 'chat-delete', id })); assert.equal(sent.at(-1).type, 'chat-failed');
  board.onCustomMessage(connection, JSON.stringify({ type: 'chat-delete', id })); assert.equal(broadcasts.at(-1).type, 'chat-deleted');
  assert.equal(board.chat().history().messages[0].text, '');
});

runtimeTest('room arbitrates eight voice slots and relays bounded signals from their real presence only', async t => {
  const { room } = setup(t), board = room(crypto.randomUUID()), sent = [];
  const connections = Array.from({ length: 9 }, (_, index) => ({ id: `socket-${index}`, state: { role: 'view', email: `${index}@example.com`, __ypsAwarenessIds: [index + 1] }, setState(update) { this.state = update(this.state); } }));
  board.getConnections = () => connections;
  board.sendCustomMessage = (connection, message) => sent.push({ connection: connection.id, ...JSON.parse(message) });
  connections.forEach((connection, index) => board.voiceMessage(connection, { type: 'voice-join', clientId: index + 1, key: `key-${index}` }));
  assert.equal(sent.filter(item => item.type === 'voice-joined').length, 8); assert.match(sent.at(-1).reason, /full/);
  // Clearing all transient room fields changes neither socket admission nor ownership.
  board.voiceMessage(connections[0], { type: 'voice-signal', to: 2, from: 999, data: { candidate: 'ice' } });
  assert.equal(sent.at(-1).connection, 'socket-1'); assert.equal(sent.at(-1).from, 1);
  const count = sent.length;
  board.voiceMessage(connections[8], { type: 'voice-signal', to: 2, data: { candidate: 'no slot' } });
  board.voiceMessage(connections[0], { type: 'voice-signal', to: 9, data: { candidate: 'not admitted' } });
  board.voiceMessage(connections[0], { type: 'voice-signal', to: 2, data: { sdp: 'x'.repeat(25000) } });
  assert.equal(sent.length, count);
  board.voiceMessage(connections[8], { type: 'voice-join', clientId: 2 }); assert.match(sent.at(-1).reason, /connecting/);
  board.voiceMessage(connections[0], { type: 'voice-leave' });
  board.voiceMessage(connections[8], { type: 'voice-join', clientId: 9 }); assert.equal(sent.at(-1).type, 'voice-joined');
  let gone;
  board.broadcastCustomMessage = value => { gone = JSON.parse(value); };
  // Awareness is empty just as after hibernation; socket ownership still permits prompt peer cleanup.
  await board.onClose(connections[8], 1000, 'closed', true); assert.deepEqual(gone, { type: 'voice-left', from: 9 });
});

runtimeTest('ICE endpoint requires authentication and board access, including viewers', async t => {
  const { request, directory } = setup(t);
  const owner = { name: 'Lead', email: 'lead@studio.example' }, board = await directory.createBoard('Voice', owner), path = `/api/boards/${board.id}/voice/ice`;
  assert.equal((await request(path, { method: 'POST' })).status, 401);
  const cookie = async email => `cg_session=${await signSession({ name: 'Person', email }, 'session-test')}`;
  assert.equal((await request(path, { method: 'POST', headers: { Cookie: await cookie('other@studio.example') } })).status, 403);
  directory.changeSharing(board.id, owner.email, { member: { email: 'viewer@studio.example', role: 'view' } });
  const headers = { Cookie: await cookie('viewer@studio.example') };
  assert.deepEqual(await (await request(path, { method: 'POST', headers })).json(), { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] });
  assert.equal((await request(path, { method: 'POST', headers: { ...headers, Origin: 'https://elsewhere.example' } })).status, 403);
  assert.equal((await request(path, { headers })).status, 405);
});

runtimeTest('cloud MCP creates configured 3D generators and returns a poster and download link for an FBX model', async t => {
  const { env, request, rooms } = setup(t), lead = await connect(request, 'lead@studio.example'), created = await lead.tool('create_board', { name: '3D models' }), boardId = created.board.id;
  env.TRIPO_API_KEY = 'fake-tripo-key';
  const uploaded = await lead.tool('upload_image', { data: Buffer.from(png(400, 200)).toString('base64') });
  const image = await lead.tool('add_image_node', { boardId, asset: uploaded.asset, caption: 'Cube' });
  const back = await lead.tool('add_image_node', { boardId, asset: uploaded.asset, caption: 'Back' });
  const args = { boardId, imageIds: [image.nodeId, back.nodeId], modeler: 'tripoSmart', settings: { inputs: 'views', views: { [image.nodeId]: 'front', [back.nodeId]: 'back' }, quad: true, texture: 'none' } };
  assert.equal((await lead.tool('whoami')).model3d.tripo, true);
  const added = await lead.tool('add_model3d_node', args); assert.ok(added.nodeId);
  assert.equal(added.generation.endpoint, 'tripo/P2-20260801/multiview-to-model');
  assert.equal(added.generation.usd, added.generation.callUsd);
  assert.equal(added.generation.calls.length, 1);
  delete env.TRIPO_API_KEY;
  assert.equal((await lead.tool('whoami')).model3d.tripo, false);
  assert.match((await lead.tool('add_model3d_node', args)).error, /no Tripo API key/);
  const room = rooms.get(boardId), before = readCloudGraph(room.document), modelId = 'test-model', asset = '11111111-1111-1111-1111-111111111111.fbx';
  const body = await readFile(new URL('./fixtures/quad-cube.fbx', import.meta.url)), meshSettings = { version: 'p2', quad: true, texture: 'none' };
  await env.FILES.put('assets/' + asset, body);
  applyLocalGraph(room.document, { ...before, nodes: [...before.nodes, { id: modelId, type: 'model', position: { x: 800, y: 0 }, data: { asset, poster: uploaded.asset, name: 'Cube 3D', meshSettings } }] }, before, 'test');
  const view = await lead.tool('get_board', { boardId }), model = view.nodes.find(n => n.id === modelId).data;
  assert.equal(model.poster, uploaded.asset); assert.equal(model.asset, asset); assert.deepEqual(model.meshSettings, meshSettings);
  const prompt = view.nodes.find(n => n.id === added.nodeId).data;
  assert.equal(prompt.modeler, 'tripoSmart'); assert.equal(prompt.meshQuad, true); assert.equal(prompt.meshTexture, 'none');
  assert.equal(prompt.meshInputs, 'views'); assert.deepEqual(prompt.meshViews, args.settings.views);
  const links = await lead.tool('get_file_links', { boardId, assets: [asset] });
  assert.equal(links.files[0].bytes, body.length);
  const url = new URL(links.files[0].url), download = await request(url.pathname + url.search);
  assert.equal(download.status, 200); assert.deepEqual(Buffer.from(await download.arrayBuffer()), body);
  const imageContent = await lead.tool('get_image', { boardId, nodeId: modelId }); assert.equal(imageContent[1].type, 'image'); assert.equal(imageContent[1].mimeType, 'image/png'); assert.equal(imageContent[1].data, Buffer.from(png(400, 200)).toString('base64'));
  const outsider = await connect(request, 'outsider@example.com', 'Outsider'); assert.match((await outsider.tool('get_image', { boardId, nodeId: modelId })).error, /access/);
  assert.match((await lead.tool('get_image', { boardId, nodeId: added.nodeId })).error, /no image or model poster/);
});

runtimeTest('update_node edits a 3D generator and previews clamps and blocked runs', async t => {
  const { request } = setup(t, { FAL_KEY: 'test-fal' }), lead = await connect(request, 'lead@studio.example');
  const { board: { id: boardId } } = await lead.tool('create_board', { name: '3D edits' });
  const { asset } = await lead.tool('upload_image', { data: Buffer.from(png()).toString('base64') });
  const { nodeId: first } = await lead.tool('add_image_node', { boardId, asset });
  const { nodeId: second } = await lead.tool('add_image_node', { boardId, asset });
  const empty = await lead.tool('add_model3d_node', { boardId });
  assert.equal(empty.generation.blocked, true); assert.match(empty.generation.issues[0].reason, /Connect an image/);
  const { nodeId } = await lead.tool('add_model3d_node', { boardId, imageIds: [first, second] });
  const update = args => lead.tool('update_node', { boardId, nodeId, ...args });
  const read = async () => (await lead.tool('get_board', { boardId })).nodes.find(node => node.id === nodeId).data;
  const smart = await update({ modeler: 'tripoSmart', settingsHidden: true, settings: { version: 'p1', texture: 'extreme', faces: 1, count: 2, inputs: 'views', views: { [first]: 'back', [second]: 'back' } } });
  const preview = smart.generation;
  assert.equal(preview.endpoint, 'tripo/P1-20260311/multiview-to-model');
  assert.equal(preview.callUsd, .50); assert.equal(preview.usd, 1); assert.equal(preview.calls.length, 2);
  assert.equal(preview.applied.meshFaces, 50);
  assert.equal(preview.unsupported.meshTexture, 'clamped');
  for (const reason of [/no Tripo API key/, /Front view/, /only once/]) assert.ok(preview.issues.some(issue => reason.test(issue.reason)));
  assert.equal(preview.blocked, true); assert.equal((await read()).settingsHidden, true);
  const patch = await update({ settings: { views: { [first]: 'front' } } });
  assert.deepEqual(patch.generation.applied.meshViews, { [first]: 'front', [second]: 'back' });
  assert.match((await update({ settings: { views: { disconnected: 'left' } } })).error, /connected image/);
  const separate = await update({ settingsHidden: false, settings: { version: 'p2', texture: 'standard', count: 1, inputs: 'separate', faces: null, views: { [first]: null } } });
  assert.equal(separate.generation.endpoint, 'tripo3d/p2/image-to-3d');
  assert.equal(separate.generation.blocked, false); assert.equal(separate.generation.calls.length, 2);
  for (const key of ['meshVersion', 'meshTexture', 'meshFaces', 'meshCount', 'meshInputs', 'settingsHidden']) assert.equal((await read())[key], undefined, key);
  assert.deepEqual((await read()).meshViews, { [second]: 'back' });
  assert.equal((await update({ modeler: 'hunyuan', settings: { pbr: true, views: null } })).generation.applied.meshPbr, true);
  assert.equal((await update({ settings: { pbr: false } })).generation.applied.meshPbr, false);
  assert.equal((await read()).meshPbr, undefined); assert.equal((await read()).meshViews, undefined);
});

runtimeTest('settingsFor edits one image model while preserving other models and legacy shared edits', async t => {
  const { request } = setup(t), lead = await connect(request, 'lead@studio.example');
  const { board: { id: boardId } } = await lead.tool('create_board', { name: 'Image settings' });
  const add = args => lead.tool('add_text_node', { boardId, text: 'A test prompt', ...args });
  const { nodeId } = await add({ generator: 'nano-banana', aspectRatio: '3:4', imageSize: '2K', background: 'transparent' });
  const update = args => lead.tool('update_node', { boardId, nodeId, ...args });
  const data = async id => (await lead.tool('get_board', { boardId })).nodes.find(node => node.id === id).data;
  await update({ settingsFor: 'gpt-image', aspectRatio: '16:9', imageSize: '1K', gptQuality: 'high', background: 'normal' });
  assert.deepEqual(generationFor(await data(nodeId), 'gpt-image'), { aspectRatio: '16:9', imageSize: '1K', gptQuality: 'high' });
  assert.deepEqual(generationFor(await data(nodeId), 'nano-banana'), { aspectRatio: '3:4', imageSize: '2K', background: 'transparent' });
  assert.deepEqual(generationFor(await data(nodeId), 'codex'), { aspectRatio: '3:4', background: 'transparent' });
  assert.equal((await data(nodeId)).generator, 'nano-banana');
  assert.match((await update({ settingsFor: 'gpt-image', aspectRatio: '8:1' })).error, /not supported/);
  assert.match((await update({ settingsFor: 'codex', imageSize: '2K' })).error, /not supported/);
  assert.match((await add({ describe: true, settingsFor: 'codex' })).error, /image prompts only/);
  await update({ settingsFor: 'gpt-image', gptQuality: 'medium' });
  assert.equal((await data(nodeId)).gptQuality, undefined);
  await update({ aspectRatio: '1:1' });
  for (const model of ['nano-banana', 'gpt-image', 'codex']) assert.equal(generationFor(await data(nodeId), model).aspectRatio, '1:1');
  const own = await add({ settingsFor: 'nano-banana', aspectRatio: '8:1', nanoThinking: 'high' });
  assert.deepEqual(generationFor(await data(own.nodeId), 'nano-banana'), { aspectRatio: '8:1', nanoThinking: 'high' });
  assert.deepEqual(generationFor(await data(own.nodeId), 'gpt-image'), {});
});

runtimeTest('get_file_links exports a textured FBX, caches it in R2 and signs the derived path', async t => {
  const { env, files, request } = setup(t), lead = await connect(request, 'lead@studio.example');
  const { board: { id: boardId } } = await lead.tool('create_board', { name: 'FBX exports' });
  const glb = editCubeGlb((document, geometry) => {
    document.bufferViews.push({ buffer: 0, byteOffset: geometry.length, byteLength: embeddedPng.length });
    document.images = [{ bufferView: 2, mimeType: 'image/png' }];
    document.textures = [{ source: 0 }];
    document.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
    return embeddedPng;
  });
  const { asset } = await lead.tool('upload_model', { boardId, data: glb.toString('base64') });
  assert.equal((await lead.tool('get_file_links', { boardId, assets: [asset] })).files[0].error, 'Not used on this board. Pass the board that shows this file.', 'an upload not yet placed is not the board’s');
  await lead.tool('add_model_node', { boardId, asset, name: 'Textured cube' });
  const original = (await lead.tool('get_file_links', { boardId, assets: [asset] })).files[0];
  const key = `exports/${asset.slice(0, -4)}.fbx`;
  const reads = t.mock.method(env.FILES, 'get'), writes = t.mock.method(env.FILES, 'put');
  const link = async () => (await lead.tool('get_file_links', { boardId, assets: [asset], format: 'fbx' })).files[0];
  const converted = await link(), url = new URL(converted.url);
  assert.equal(converted.asset, asset); assert.equal(converted.format, 'fbx');
  assert.equal(reads.mock.calls.filter(call => call.arguments[0] === `assets/${asset}`).length, 1);
  assert.equal(writes.mock.calls.filter(call => call.arguments[0] === key).length, 1);
  assert.equal(url.pathname, `/api/mcp-files/${key}`);
  assert.equal((await request(url.pathname)).status, 403);
  assert.equal((await request(url.pathname + new URL(original.url).search)).status, 403);
  assert.equal((await request(new URL(original.url).pathname + url.search)).status, 403);
  const download = await request(url.pathname + url.search);
  assert.equal(download.status, 200); assert.match(download.headers.get('Content-Disposition'), /\.fbx/);
  const body = Buffer.from(await download.arrayBuffer());
  assert.equal(body.length, converted.bytes);
  assert.equal(body.subarray(0, 23).toString('binary'), 'Kaydara FBX Binary  \0\x1a\0');
  for (const content of ['PolygonVertexIndex', 'DiffuseColor', 'Content', embeddedPng]) assert.ok(body.includes(content));
  assert.equal((await request(url.pathname + url.search, { method: 'HEAD' })).headers.get('Content-Length'), String(body.length));
  assert.equal(new URL((await link()).url).pathname, url.pathname);
  assert.equal(reads.mock.calls.filter(call => call.arguments[0] === `assets/${asset}`).length, 1);
  assert.equal(writes.mock.calls.filter(call => call.arguments[0] === key).length, 1);
  files.get(`assets/${asset}`).size = 21 * 1024 * 1024;
  files.delete(key);
  assert.match((await link()).error, /up to 20 MiB/);
  assert.equal(reads.mock.calls.filter(call => call.arguments[0] === `assets/${asset}`).length, 1);
});

test('Worker FBX export rejects unsupported compression and geometry amplification', async () => {
  const { workerGlbToFbx } = await import('../cloud/fbx-conversion.mjs');
  const convert = edit => workerGlbToFbx(Uint8Array.from(editCubeGlb(edit)).buffer, 'Fixture');
  for (const [extension, error] of [['KHR_draco_mesh_compression', /Draco/], ['EXT_meshopt_compression', /meshopt/]]) {
    await assert.rejects(convert(doc => { doc.extensionsUsed = [extension]; }), error);
  }
  await assert.rejects(convert(doc => {
    doc.images = [{ uri: 'image.ktx2' }];
    doc.textures = [{ extensions: { KHR_texture_basisu: { source: 0 } } }];
    doc.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
  }), /KTX2/);
  await assert.rejects(convert(doc => { doc.accessors[0] = { count: 10_000_000, componentType: 5126, type: 'VEC3' }; }), /too complex/);
});

test('update_node edits video model, settings, input roles and playback speed', () => {
  const nodes = [
    { id: 'input', type: 'video', position: { x: 0, y: 0 }, data: { name: 'Clip', asset: '11111111-1111-1111-1111-111111111111.mp4', duration: 4 } },
    { id: 'prompt', type: 'text', position: { x: 300, y: 0 }, data: { text: 'Motion', task: 'video', videoModel: 'kling' } },
  ];
  const tool = toolByName.get('update_node');
  const update = (graph, args) => {
    const input = { boardId: '11111111-1111-1111-1111-111111111111', ...args };
    checkArgs(input, tool.inputSchema);
    return runBoardTool(tool, { graph, args: input });
  };
  const before = { nodes, edges: [{ id: 'edge', source: 'input', target: 'prompt' }] };
  const { result, graph } = update(before, { nodeId: 'prompt', videoModel: 'seedance', videoSettings: { duration: 6, resolution: '720p' }, videoRoles: { input: 'extend' } });
  assert.equal(result.generation.model, 'seedance'); assert.equal(result.generation.inputs[0].role, 'extend'); assert.equal(result.generation.requested.duration, 6);
  assert.throws(() => update(graph, { nodeId: 'prompt', videoRoles: { input: 'start' } }), /match the kind/);
  const sped = update(graph, { nodeId: 'input', playbackRate: 2 }).graph;
  assert.equal(sped.nodes[0].data.playbackRate, 2);
  assert.equal(update(sped, { nodeId: 'input', playbackRate: 1 }).graph.nodes[0].data.playbackRate, undefined);
});

runtimeTest('UI and MCP enforce separate 3D access and whoami reports it independently of Nano Banana', async t => {
  const { directory, rooms, request, settle } = setup(t, { SITE_OWNER_EMAIL: 'owner@studio.example', FAL_KEY: 'test-fal', GEMINI_API_KEY: 'test-gemini', NANO_BANANA_ALLOWED: '@studio.example' });
  const lead = await connect(request, 'lead@studio.example'), { board } = await lead.tool('create_board', { name: '3D access' }), boardId = board.id;
  const uploaded = await lead.tool('upload_image', { data: Buffer.from(png(400, 200)).toString('base64') });
  const image = await lead.tool('add_image_node', { boardId, asset: uploaded.asset, caption: 'Cube' });
  const { nodeId } = await lead.tool('add_model3d_node', { boardId, imageIds: [image.nodeId] });
  const identity = await lead.tool('whoami'); assert.equal(identity.nanoBanana.allowed, true); assert.equal(identity.model3d.allowed, false);
  const start = () => request(`/api/boards/${boardId}/nano`, { method: 'POST', headers: { Cookie: lead.session }, body: JSON.stringify({ nodeId }) });
  const denied = await start(); assert.equal(denied.status, 403);
  const message = '3D generation isn’t available for your account. Ask a site admin for access.';
  assert.equal((await denied.json()).error, message); assert.equal((await lead.tool('start_run', { boardId, nodeId })).error, message);
  assert.equal(rooms.get(boardId).document.getMap('runs').size, 0); assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 0);
  directory.changeTeamAccess('owner@studio.example', { model3d: { email: 'lead@studio.example', allowed: true }, nano: { entry: '@studio.example', allowed: false } });
  const allowed = await lead.tool('whoami'); assert.equal(allowed.nanoBanana.allowed, false); assert.equal(allowed.model3d.allowed, true); assert.equal(allowed.model3d.dailyUsd, 30);
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs'); let submissions = 0;
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') { assert.equal(url, 'https://queue.fal.run/tripo3d/h3.1/image-to-3d'); submissions++; return Response.json({ status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result' }); }
    if (url.endsWith('/status')) return Response.json({ status: 'COMPLETED' });
    if (url.endsWith('/result')) return Response.json({ model_urls: { glb: { url: 'https://media.example/cube.glb' } } });
    return new Response(cubeGlb());
  });
  const started = await lead.tool('start_run', { boardId, nodeId }); assert.ok(started.runId); await settle();
  assert.equal(rooms.get(boardId).document.getMap('runs').get(started.runId).status, 'completed');
  assert.equal((await start()).status, 202); await settle(); assert.equal(submissions, 2);
  const usage = (await lead.tool('whoami')).model3d; assert.equal(usage.spentTodayUsd, .60); assert.equal(usage.teamSpentUsd, undefined); assert.equal(usage.monthlyUsd, undefined);
  assert.equal(directory.nanoUsage('lead@studio.example').teamSpentUsd, .60);
  directory.changeTeamAccess('owner@studio.example', { model3d: { email: 'lead@studio.example', allowed: false } });
  assert.equal((await lead.tool('whoami')).model3d.allowed, false); assert.equal((await start()).status, 403);
});

runtimeTest('a generation an agent starts says whether OpenAI serves the place it was asked from, and never names the place', async t => {
  const { request, rooms, from } = setup(t), lead = await connect(request, 'lead@studio.example'), asked = [];
  const { board } = await lead.tool('create_board', { name: 'Places' }), { nodeId } = await lead.tool('add_text_node', { boardId: board.id, text: 'A courier robot', generator: 'gpt-image' });
  t.mock.method(rooms.get(board.id), 'startNano', async ({ requester }) => { asked.push(requester); return { error: 'Not today.', status: 503 }; });
  for (const cf of [{ country: 'UA', regionCode: '46' }, { country: 'UA', regionCode: '14' }, { country: 'UA', regionCode: '43' }, { country: 'RU' }, undefined]) { from.cf = cf; assert.equal((await lead.tool('start_run', { boardId: board.id, nodeId })).error, 'Not today.'); }
  assert.deepEqual(asked.map(({ served }) => served), [true, undefined, false, false, undefined]);
  for (const requester of asked) assert.deepEqual(Object.keys(requester).sort(), ['color', 'email', 'name', 'served']);
  // Nothing of it stays on the board.
  assert.doesNotMatch(JSON.stringify(readCloudGraph(rooms.get(board.id).document)), /served|regionCode/);
});

runtimeTest('MCP adds, updates and runs Retopology with both providers on the shared 3D allowance', async t => {
  const owner = 'owner@studio.example', email = 'lead@studio.example';
  const { directory, env, rooms, request, settle } = setup(t, { SITE_OWNER_EMAIL: owner, TRIPO_API_KEY: 'test-tripo', FAL_KEY: 'test-fal', NANO_BANANA_MONTHLY_USD: '1.20' });
  const lead = await connect(request, email), { board } = await lead.tool('create_board', { name: 'Dense meshes' }), boardId = board.id;
  const call = (tool, args = {}) => lead.tool(tool, { boardId, ...args });
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs');
  const glb = cubeGlb(), fbx = await readFile(new URL('./fixtures/quad-cube.fbx', import.meta.url)), originalPoster = png(321, 123), renderedPoster = png(200, 200);
  const { asset: poster } = await lead.tool('upload_image', { data: Buffer.from(originalPoster).toString('base64') });
  const { asset: glbAsset } = await call('upload_model', { data: Buffer.from(glb).toString('base64') });
  const first = await call('add_model_node', { asset: glbAsset, name: 'Dense GLB', poster });
  const room = rooms.get(boardId), before = readCloudGraph(room.document);
  const fbxAsset = '22222222-2222-2222-2222-222222222222.fbx', second = 'source-fbx';
  await env.FILES.put('assets/' + fbxAsset, fbx);
  applyLocalGraph(room.document, { ...before, nodes: [...before.nodes, { id: second, type: 'model', position: { x: 0, y: 300 }, data: { asset: fbxAsset, name: 'Dense FBX', poster } }] }, before, 'test');
  const { nodeId, generation } = await call('add_retopo_node', { modelIds: [first.nodeId], provider: 'rodin', settings: { faces: 18000, resolution: 'High' } });
  assert.ok(nodeId);
  assert.equal(generation.applied.retopoFaces, 10000);
  assert.equal(generation.callUsd, .20);
  assert.ok((await call('connect_nodes', { source: second, target: nodeId })).edgeId);
  const image = await call('add_image_node', { asset: poster });
  assert.match((await call('add_retopo_node', { modelIds: [image.nodeId] })).error, /must be 3D models/);
  assert.match((await call('connect_nodes', { source: image.nodeId, target: nodeId })).error, /must be 3D models/);
  assert.match((await call('start_run', { nodeId })).error, /3D generation isn’t available/);
  directory.changeTeamAccess(owner, { model3d: { email, allowed: true } });
  assert.equal((await lead.tool('whoami')).model3d.tripo, true);
  const update = await call('update_node', { nodeId, provider: 'tripo', settingsHidden: true, retopoSettings: { topology: 'triangle', version: 'v3.0', faces: null } });
  assert.equal(update.generation.usd, .70);
  assert.deepEqual(update.generation.calls.map(([model]) => model.nodeId), [first.nodeId, second]);
  const shown = (await call('get_board')).nodes.find(node => node.id === nodeId);
  assert.equal(shown.data.task, 'retopo');
  assert.equal(shown.data.retopoTopology, 'triangle');
  assert.equal(shown.data.retopoVersion, undefined);
  assert.equal(shown.data.retopoFaces, undefined);
  assert.equal(shown.data.settingsHidden, true);
  const requests = [], inputAssets = [];
  let tripoOutOfCredits = false;
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') {
      const tripo = url === 'https://openapi.tripo3d.ai/v3/mesh/decimate';
      if (!tripo) assert.equal(url, 'https://queue.fal.run/hyper3d/lowpoly/mesh-to-3d');
      assert.equal(init.headers.Authorization, tripo ? 'Bearer test-tripo' : 'Key test-fal');
      const input = JSON.parse(init.body), { input: tripoUrl, model_url: falUrl, ...body } = input;
      const link = new URL(tripoUrl || falUrl), asset = link.pathname.split('/').at(-1);
      assert.equal(link.origin, site);
      assert.equal(link.pathname, '/api/model-inputs/' + asset);
      const served = await request(link.pathname + link.search);
      assert.equal(served.status, 200);
      assert.deepEqual(Buffer.from(await served.arrayBuffer()), Buffer.from(asset === glbAsset ? glb : fbx));
      inputAssets.push(asset);
      const number = requests.push(tripo ? 'tripo' : 'fal');
      if (tripo) {
        assert.deepEqual(body, { model: 'v3.0', quad: false, smart_uv: true, bake: true });
        if (tripoOutOfCredits) return Response.json({ code: 2010, message: 'Out of credits.' }, { status: 402 });
        return Response.json({ code: 0, data: { task_id: 'task-' + number } });
      }
      assert.deepEqual(body, { face_count: 4000, mesh_mode: 'Quad', resolution: 'High', transfer_texture: true, geometry_file_format: 'fbx' });
      const job = `https://queue.fal.run/requests/${number}`;
      return Response.json({ status_url: job + '/status', response_url: job });
    }
    if (url.startsWith('https://openapi.tripo3d.ai/v3/tasks/')) return Response.json({ code: 0, data: { status: 'success', credits_consumed: 37, output: { model_url: 'https://cdn.tripo3d.ai/cube.glb', rendered_image_url: 'https://cdn.tripo3d.ai/render.png' } } });
    if (url.endsWith('/status/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url.startsWith('https://queue.fal.run/requests/')) return Response.json({ model_mesh: { url: 'https://media.example/quad.fbx' }, textures: [{ url: 'https://media.example/sidecar.png' }], model_meshes: [{ url: 'https://media.example/other.glb' }] });
    assert.ok(['https://cdn.tripo3d.ai/cube.glb', 'https://cdn.tripo3d.ai/render.png', 'https://media.example/quad.fbx'].includes(url), url);
    return new Response(url.endsWith('fbx') ? fbx : url.endsWith('.png') ? renderedPoster : glb);
  });
  const started = await call('start_run', { nodeId });
  assert.ok(started.runId, started.error);
  assert.equal(started.generator, 'tripo');
  await settle();
  const switchResult = await call('update_node', { nodeId, provider: 'rodin', settingsHidden: false, retopoSettings: { topology: 'quad' } });
  assert.equal(switchResult.generation.usd, .40);
  const browserStart = await request(`/api/boards/${boardId}/nano`, { method: 'POST', headers: { Cookie: lead.session }, body: JSON.stringify({ nodeId }) });
  assert.equal(browserStart.status, 202, await browserStart.clone().text());
  const { run: { id: rodinId } } = await browserStart.json();
  await settle();
  const current = readCloudGraph(room.document);
  for (const [id, provider, extension, usd] of [[started.runId, 'tripo', 'glb', .37], [rodinId, 'rodin', 'fbx', .20]]) {
    const run = current.runs.find(run => run.id === id);
    assert.equal(run.status, 'completed', run.error);
    assert.equal(run.retopoProvider, provider);
    assert.equal(run.task, 'retopo');
    assert.deepEqual(run.inputs.map(input => input.kind), ['model', 'model']);
    assert.deepEqual(run.inputs.map(input => input.asset), [glbAsset, fbxAsset]);
    const outputs = run.outputIds.map(id => current.nodes.find(node => node.id === id));
    assert.equal(outputs.length, 2);
    assert.deepEqual(new Set(outputs.map(node => node.data.source.nodeId)), new Set([first.nodeId, second]));
    for (const output of outputs) {
      assert.equal(output.type, 'model');
      assert.ok(output.data.asset.endsWith('.' + extension));
      assert.equal(output.data.retopoSettings.retopo, provider);
      assert.equal(output.data.usd, usd);
      assert.ok(output.position.x > shown.position.x);
      assert.ok(current.edges.some(edge => edge.source === nodeId && edge.target === output.id));
      const image = await call('get_image', { nodeId: output.id });
      assert.equal(image[1].data, Buffer.from(provider === 'tripo' ? renderedPoster : originalPoster).toString('base64'));
      const link = new URL((await call('get_file_links', { assets: [output.data.asset] })).files[0].url);
      assert.deepEqual(Buffer.from(await (await request(link.pathname + link.search)).arrayBuffer()), Buffer.from(provider === 'tripo' ? glb : fbx));
    }
  }
  assert.deepEqual(requests, ['tripo', 'tripo', 'fal', 'fal']);
  assert.equal(inputAssets.filter(asset => asset === glbAsset).length, 2);
  assert.equal(inputAssets.filter(asset => asset === fbxAsset).length, 2);
  assert.deepEqual(directory.spending(owner).daily.map(({ provider, outputs, usd, kind }) => ({ provider, outputs, usd, kind })),
    [{ provider: 'fal', outputs: 2, usd: .40, kind: 'model3d' }, { provider: 'tripo', outputs: 2, usd: .74, kind: 'model3d' }]);
  assert.match((await call('start_run', { nodeId })).error, /budget/);
  assert.equal(requests.length, 4);
  env.NANO_BANANA_MONTHLY_USD = '10';
  tripoOutOfCredits = true;
  await call('update_node', { nodeId, provider: 'tripo', retopoSettings: { topology: 'triangle' } });
  assert.ok((await call('start_run', { nodeId })).runId);
  await settle();
  const status = await lead.tool('whoami');
  assert.equal(status.model3d.tripoPaused.reason, unavailable);
  assert.equal(status.model3d.falPaused, undefined);
  const browserStatus = await (await request('/api/nano', { headers: { Cookie: lead.session } })).json();
  assert.equal(browserStatus.model3d.tripo, true);
  assert.deepEqual(browserStatus.model3d.tripoPaused, status.model3d.tripoPaused);
  assert.equal((await call('start_run', { nodeId })).error, unavailable);
  assert.equal(requests.length, 6);
  const outsider = await connect(request, 'outsider@example.com');
  const output = current.nodes.find(node => node.data.runId === rodinId);
  assert.match((await outsider.tool('get_file_links', { boardId, assets: [output.data.asset] })).error, /access/);
  assert.match((await outsider.tool('get_image', { boardId, nodeId: output.id })).error, /access/);
});

// A minimal MP4: ftyp, mdat and a moov with one video track, the moov first or last as encoders write it.
function mp4({ width = 320, height = 180, seconds = 2.5, moovFirst = false, turned = false } = {}) {
  const box = (type, ...parts) => { const body = Buffer.concat(parts), head = Buffer.alloc(8); head.writeUInt32BE(8 + body.length); head.write(type, 4, 'latin1'); return Buffer.concat([head, body]); };
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(seconds * 1000, 16);
  const tkhd = Buffer.alloc(84); tkhd.writeUInt32BE(width * 65536, 76); tkhd.writeUInt32BE(height * 65536, 80);
  if (turned) { tkhd.writeInt32BE(0x10000, 44); tkhd.writeInt32BE(-0x10000, 52); } else { tkhd.writeInt32BE(0x10000, 40); tkhd.writeInt32BE(0x10000, 56); }
  const hdlr = Buffer.alloc(24); hdlr.write('vide', 8, 'latin1');
  const sound = box('trak', box('tkhd', Buffer.alloc(84)), box('mdia', box('hdlr', Buffer.from('\0\0\0\0\0\0\0\0soun\0\0\0\0\0\0\0\0\0\0\0\0', 'latin1'))));
  const moov = box('moov', box('mvhd', mvhd), sound, box('trak', box('tkhd', tkhd), box('mdia', box('hdlr', hdlr))));
  const ftyp = box('ftyp', Buffer.from('isom\0\0\0\0isom', 'latin1')), mdat = box('mdat', Buffer.alloc(64, 7));
  return new Uint8Array(moovFirst ? Buffer.concat([ftyp, moov, mdat]) : Buffer.concat([ftyp, mdat, moov]));
}

test('mp4Info reads duration and shown size wherever the moov sits, and turned phone clips stand upright', async () => {
  const { mp4Info } = await import('../src/video-assets.mjs');
  const info = bytes => mp4Info(async (offset, length) => bytes.slice(offset, offset + length), bytes.length);
  assert.deepEqual(await info(mp4()), { duration: 2.5, width: 320, height: 180, aspect: 180 / 320 });
  assert.deepEqual(await info(mp4({ moovFirst: true, seconds: 4 })), { duration: 4, width: 320, height: 180, aspect: 180 / 320 });
  assert.deepEqual(await info(mp4({ turned: true })), { duration: 2.5, width: 180, height: 320, aspect: 320 / 180 });
  assert.deepEqual(await info(mp4().slice(0, 40)), {});
  assert.deepEqual(await info(new TextEncoder().encode('not a video at all')), {});
});

test('MCP upload and download links expire, fit only their own file and are never sessions', async () => {
  const { signMcpUpload, verifyMcpUpload, signMcpFile, verifyMcpFile, mcpUploadAge, mcpFileAge } = await import('../cloud/auth.mjs');
  const id = '12345678-1234-1234-1234-123456789abc', start = Date.now() - 1000;
  const token = await signMcpUpload({ kind: 'image', id, who: 'lead@studio.example' }, 'session-test', start);
  assert.equal((await verifyMcpUpload(token, id, 'session-test')).who, 'lead@studio.example');
  assert.equal(await verifyMcpUpload(token, '12345678-1234-1234-1234-123456789abd', 'session-test'), null);
  assert.equal(await verifyMcpUpload(token, id, 'other-secret'), null);
  assert.equal(await verifyMcpUpload(token, id, 'session-test', start + mcpUploadAge * 1000 + 1000), null);
  const file = await signMcpFile(`${id}.png`, 'session-test', start);
  assert.equal(await verifyMcpFile(file, `${id}.png`, 'session-test'), true);
  assert.equal(await verifyMcpFile(file, `${id}.jpg`, 'session-test'), false);
  assert.equal(await verifyMcpFile(file, `${id}.png`, 'session-test', start + mcpFileAge * 1000 + 1000), false);
  assert.equal(await verifyMcpUpload(file, id, 'session-test'), null);
});

runtimeTest('MCP upload links take images, GLBs and MP4s from a shell, once each, and download links return the files', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs');
  const { request, directory, files } = setup(t), lead = await connect(request, 'lead@studio.example'), helper = await connect(request, 'helper@studio.example', 'Helper');
  const { board } = await lead.tool('create_board', { name: 'Links' }), boardId = board.id;
  const send = (link, body, method = 'PUT') => { const url = new URL(link.uploadUrl); return request(url.pathname + url.search, { method, body }); };
  const image = await lead.tool('upload_image');
  assert.match(image.uploadUrl, /^http:\/\/localhost:8787\/api\/mcp-uploads\/[\da-f-]{36}\?token=/);
  assert.equal(image.command, `curl -sS --fail-with-body -T <file> '${image.uploadUrl}'`); assert.equal(image.maxBytes, 30 * 1024 * 1024);
  const stored = await (await send(image, png(400, 200))).json();
  assert.equal(stored.asset, `${new URL(image.uploadUrl).pathname.split('/').pop()}.png`); assert.ok(files.has(`assets/${stored.asset}`));
  assert.equal((await send(image, png(10, 10))).status, 409);
  assert.equal((await request(new URL(image.uploadUrl).pathname + new URL(image.uploadUrl).search, { method: 'DELETE' })).status, 405);
  const forged = new URL(image.uploadUrl); forged.pathname = '/api/mcp-uploads/12345678-1234-1234-1234-123456789abc';
  assert.equal((await request(forged.pathname + forged.search, { method: 'PUT', body: png() })).status, 403);
  assert.equal((await request('/api/mcp-uploads/12345678-1234-1234-1234-123456789abc?token=x', { method: 'PUT', body: png() })).status, 403);
  assert.match((await (await send(await lead.tool('upload_image'), new TextEncoder().encode('not an image'))).json()).error, /PNG, JPEG/);
  const placed = await lead.tool('add_image_node', { boardId, asset: stored.asset });
  assert.ok(placed.nodeId);

  const model = await (await send(await lead.tool('upload_model', { boardId }), cubeGlb(), 'POST')).json();
  assert.match(model.asset, /^[\da-f-]{36}\.glb$/); assert.equal(model.bytes, cubeGlb().length);
  directory.changeSharing(boardId, 'lead@studio.example', { member: { email: 'helper@studio.example', role: 'view' } });
  assert.match((await helper.tool('upload_model', { boardId })).error, /only view/);
  assert.match((await helper.tool('upload_video', { boardId })).error, /only view/);
  // The role is checked again when the file arrives.
  directory.changeSharing(boardId, 'lead@studio.example', { member: { email: 'helper@studio.example', role: 'edit' } });
  const late = await helper.tool('upload_video', { boardId });
  directory.changeSharing(boardId, 'lead@studio.example', { member: { email: 'helper@studio.example', role: 'view' } });
  assert.equal((await send(late, mp4())).status, 403);

  const clip = await (await send(await lead.tool('upload_video', { boardId }), mp4())).json();
  assert.match(clip.asset, /^[\da-f-]{36}\.mp4$/); assert.equal(clip.bytes, mp4().length);
  assert.match((await (await send(await lead.tool('upload_video', { boardId }), png())).json()).error, /MP4/);
  const { nodeId } = await lead.tool('add_video_clip', { boardId, asset: clip.asset, fileName: 'Walk cycle.mp4', position: { x: 10, y: 20 } });
  const node = (await lead.tool('get_board', { boardId })).nodes.find(item => item.id === nodeId);
  assert.equal(node.type, 'video'); assert.deepEqual(node.position, { x: 10, y: 20 });
  assert.deepEqual(Object.fromEntries(['name', 'fileName', 'uploaded', 'bytes', 'duration', 'width', 'height'].map(key => [key, node.data[key]])), { name: 'Walk cycle', fileName: 'Walk cycle.mp4', uploaded: true, bytes: mp4().length, duration: 2.5, width: 320, height: 180 });
  assert.match((await lead.tool('add_video_clip', { boardId, asset: '12345678-1234-1234-1234-123456789abc.mp4' })).error, /upload_video/);
  assert.match((await helper.tool('add_video_clip', { boardId, asset: clip.asset })).error, /only view/);

  const { files: links } = await helper.tool('get_file_links', { boardId, assets: [stored.asset, clip.asset, '12345678-1234-1234-1234-123456789abc.png'] });
  const stranger = await connect(request, 'stranger@example.com', 'Stranger');
  assert.match((await stranger.tool('get_file_links', { boardId, assets: [stored.asset] })).error, /access/, 'someone without the board gets no links');
  const fetched = new URL(links[0].url), response = await request(fetched.pathname + fetched.search);
  assert.equal(response.status, 200); assert.equal(response.headers.get('Content-Type'), 'image/png');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), png(400, 200));
  const video = new URL(links[1].url);
  assert.deepEqual(new Uint8Array(await (await request(video.pathname + video.search)).arrayBuffer()), mp4());
  assert.equal(links[2].error, 'Not used on this board. Pass the board that shows this file.');
  assert.equal((await request(fetched.pathname + video.search)).status, 403);
  assert.equal((await request(`${fetched.pathname}?token=nope`)).status, 403);
});

runtimeTest('MCP GLB upload and placement work without generator access, reject invalid models and refuse viewers', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs');
  const { request, directory, files } = setup(t), lead = await connect(request, 'lead@studio.example'), viewer = await connect(request, 'viewer@studio.example', 'Viewer');
  const { board } = await lead.tool('create_board', { name: 'Own models' }), boardId = board.id;
  directory.changeSharing(boardId, 'lead@studio.example', { member: { email: 'viewer@studio.example', role: 'view' } });
  const data = Buffer.from(cubeGlb()).toString('base64'), uploaded = await lead.tool('upload_model', { boardId, data });
  assert.match(uploaded.asset, /\.glb$/); assert.equal(uploaded.bytes, cubeGlb().length); assert.ok(files.has('assets/' + uploaded.asset));
  const poster = (await lead.tool('upload_image', { data: Buffer.from(png(100, 100)).toString('base64') })).asset;
  const { nodeId } = await lead.tool('add_model_node', { boardId, asset: uploaded.asset, poster, fileName: 'Own cube.glb', position: { x: 30, y: 50 } });
  const node = (await lead.tool('get_board', { boardId })).nodes.find(node => node.id === nodeId);
  assert.equal(node.data.uploaded, true); assert.equal(node.data.name, 'Own cube'); assert.equal(node.data.bytes, cubeGlb().length); assert.equal(node.data.poster, poster);
  assert.match((await lead.tool('upload_model', { boardId, data: Buffer.from('not a GLB').toString('base64') })).error, /GLB/);
  const oversized = new Uint8Array(12); oversized.set(cubeGlb().subarray(0, 12)); new DataView(oversized.buffer).setUint32(8, 80 * 1024 * 1024 + 1, true);
  assert.match((await lead.tool('upload_model', { boardId, data: Buffer.from(oversized).toString('base64') })).error, /80 MB/);
  assert.match((await lead.tool('upload_model', { boardId, data: 'A'.repeat(Math.ceil(20 * 1024 * 1024 / 3) * 4 + 4) })).error, /20 MB/);
  assert.match((await viewer.tool('upload_model', { boardId, data })).error, /only view/);
  assert.match((await viewer.tool('add_model_node', { boardId, asset: uploaded.asset })).error, /only view/);
});


runtimeTest('Video UI and MCP enforce separate access, reserve the clamped price, stream MP4 and preserve run metadata', async t => {
  const { directory, rooms, files, request, settle } = setup(t, { SITE_OWNER_EMAIL: 'owner@studio.example', FAL_KEY: 'test-fal', NANO_BANANA_ALLOWED: '@studio.example' });
  const lead = await connect(request, 'lead@studio.example'), { board } = await lead.tool('create_board', { name: 'Video board' }), boardId = board.id;
  const asset = (await lead.tool('upload_image', { data: Buffer.from(png(400, 400)).toString('base64') })).asset;
  const image = await lead.tool('add_image_node', { boardId, asset });
  const { nodeId } = await lead.tool('add_video_node', { boardId, prompt: 'Animate #1', model: 'omni', settings: { duration: 20 }, imageInputs: [{ nodeId: image.nodeId, role: 'start' }] });
  assert.ok(nodeId); assert.equal((await lead.tool('whoami')).video.allowed, false);
  const start = () => request(`/api/boards/${boardId}/nano`, { method: 'POST', headers: { Cookie: lead.session }, body: JSON.stringify({ nodeId }) });
  assert.equal((await start()).status, 403); assert.match((await lead.tool('start_run', { boardId, nodeId })).error, /Video generation isn’t available/);
  directory.changeTeamAccess('owner@studio.example', { video: { email: 'lead@studio.example', allowed: true }, nano: { entry: '@studio.example', allowed: false } });
  assert.equal((await lead.tool('whoami')).nanoBanana.allowed, false);
  const bytes = new Uint8Array([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,105,115,111,109]), calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    calls.push({ url, init });
    if (init.method === 'POST') {
      const input = JSON.parse(init.body); assert.equal(input.duration, 15); assert.equal(input.resolution, '720p'); assert.match(input.image_url, /video-inputs.*token=/); assert.equal(input.prompt, 'Animate the start frame');
      return Response.json({ status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result' });
    }
    if (url.endsWith('/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url.endsWith('/result')) return Response.json({ video: { url: 'https://media.example/out.mp4' } });
    assert.equal(init.headers, undefined); const response = new Response(bytes); response.arrayBuffer = () => { throw Error('buffered'); }; return response;
  });
  const run = await lead.tool('start_run', { boardId, nodeId }); assert.ok(run.runId); await settle();
  const room = rooms.get(boardId), record = room.document.getMap('runs').get(run.runId); assert.equal(record.status, 'completed'); assert.equal(record.task, 'video'); assert.equal(record.settings.requested.duration, 20); assert.equal(record.settings.applied.duration, 15); assert.equal(record.usd, 1.2285);
  const shown = await lead.tool('get_board', { boardId }), output = shown.nodes.find(n => n.type === 'video'); assert.ok(output); assert.equal(output.data.endpoint, 'google/gemini-omni-flash/v1.2/image-to-video'); assert.equal(output.data.poster, asset); assert.equal(files.get('assets/' + output.data.asset).size, bytes.length);
  const full = await lead.tool('get_run', { boardId, runId: run.runId }); assert.equal(full.inputs[0].role, 'start'); assert.equal(full.outputIds[0], output.id);
  assert.equal(directory.nanoUsage('lead@studio.example').usedToday, 1); assert.equal(directory.nanoUsage('lead@studio.example').teamSpentUsd, 1.2285); assert.equal(calls.filter(c => c.init.method === 'POST').length, 1);
  directory.changeTeamAccess('owner@studio.example', { video: { email: 'lead@studio.example', allowed: false } }); assert.equal((await start()).status, 403);
});

runtimeTest('Video blocks incompatible inputs and over-budget requests before queuing a paid call', async t => {
  const { directory, rooms, request } = setup(t, { SITE_OWNER_EMAIL: 'owner@studio.example', FAL_KEY: 'test-fal', NANO_BANANA_MONTHLY_USD: '.2' });
  const lead = await connect(request, 'lead@studio.example'), { board } = await lead.tool('create_board', { name: 'Video limits' }), boardId = board.id;
  directory.changeTeamAccess('owner@studio.example', { video: { email: 'lead@studio.example', allowed: true } });
  const asset = (await lead.tool('upload_image', { data: Buffer.from(png(400,400)).toString('base64') })).asset;
  const first = await lead.tool('add_image_node', { boardId, asset }), second = await lead.tool('add_image_node', { boardId, asset });
  const mixed = await lead.tool('add_video_node', { boardId, prompt: 'Go', model: 'omni', imageInputs: [{nodeId:first.nodeId,role:'start'},{nodeId:second.nodeId,role:'reference'}] });
  assert.match((await lead.tool('start_run', { boardId, nodeId: mixed.nodeId })).error, /cannot combine frames/);
  const costly = await lead.tool('add_video_node', { boardId, prompt: 'Go', model: 'seedance', settings: { duration: 30 } });
  assert.match((await lead.tool('start_run', { boardId, nodeId: costly.nodeId })).error, /budget/i);
  assert.equal(rooms.get(boardId).document.getMap('runs').size,0); assert.equal(directory.nanoUsage('lead@studio.example').usedToday,0);
});

runtimeTest('video references reach fal without image decoding, charge input seconds and retain edit history', async t => {
  const { directory, rooms, files, request, settle } = setup(t, { SITE_OWNER_EMAIL: 'owner@studio.example', FAL_KEY: 'test-fal' });
  const lead = await connect(request, 'lead@studio.example'), { board } = await lead.tool('create_board', { name: 'Video references' }), boardId = board.id;
  directory.changeTeamAccess('owner@studio.example', { video: { email: 'lead@studio.example', allowed: true } });
  const bytes = new Uint8Array([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,105,115,111,109]), asset = '44444444-4444-4444-4444-444444444444.mp4';
  files.set('assets/' + asset, { body: bytes, size: bytes.length, arrayBuffer: () => { throw Error('reference MP4 must never be decoded as an image'); } });
  const shown = await lead.tool('get_board', { boardId });
  const clip = { id: 'clip', type: 'video', position: { x: 0, y: 0 }, data: { asset, name: 'Uploaded', duration: 8.125, width: 1280, height: 720, uploaded: true } };
  assert.equal((await lead.tool('apply_graph', { boardId, revision: shown.revision, nodes: [clip], edges: [], groups: [] })).applied, true);
  const added = await lead.tool('add_video_node', { boardId, prompt: 'Edit #1', model: 'seedance', settings: { duration: 20, aspectRatio: '1:1' }, videoInputs: [{ nodeId: 'clip', role: 'edit' }] });
  assert.equal(added.generation.applied.duration, 'auto'); assert.equal(added.generation.inputSeconds, 8.125);
  let submits = 0;
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (init.method === 'POST') {
      submits++; assert.match(url, /seedance-2.5\/reference-to-video/);
      const payload = JSON.parse(init.body); assert.equal(payload.task, 'editing'); assert.equal(payload.duration, 'auto'); assert.equal(payload.aspect_ratio, 'auto'); assert.equal(payload.prompt, 'Edit @Video1'); assert.equal(payload.image_urls, undefined); assert.match(payload.video_urls[0], /video-inputs.*\.mp4\?token=/);
      return Response.json({ status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result' });
    }
    if (url.endsWith('/stream')) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (url.endsWith('/result')) return Response.json({ video: { url: 'https://media.example/out.mp4' } });
    const response = new Response(bytes); response.arrayBuffer = () => { throw Error('must stream output'); }; return response;
  });
  const run = await lead.tool('start_run', { boardId, nodeId: added.nodeId }); assert.ok(run.runId); await settle();
  const record = await lead.tool('get_run', { boardId, runId: run.runId }); assert.equal(record.status, 'completed'); assert.equal(submits, 1); assert.equal(record.inputs[0].kind, 'video'); assert.equal(record.inputs[0].duration, 8.125); assert.equal(record.inputs[0].role, 'edit');
  assert.equal(record.usd, added.generation.usd); assert.equal(directory.nanoUsage('lead@studio.example').teamSpentUsd, record.usd);
  const output = (await lead.tool('get_board', { boardId })).nodes.find(n => n.type === 'video' && n.id !== 'clip'); assert.equal(output.data.duration, 8.125); assert.equal(output.data.videoAspectRatio, 'auto');
  const bad = await lead.tool('add_video_node', { boardId, prompt: 'Edit #1', model: 'kling', videoInputs: [{ nodeId: 'clip', role: 'edit' }] });
  assert.match((await lead.tool('start_run', { boardId, nodeId: bad.nodeId })).error, /Only Seedance/); assert.equal(submits, 1);
});

// A storyboard PNG: a white sheet with a margin and gutters round rows × columns of busy panels.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = bytes => { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const pngChunk = (type, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data]))); return Buffer.concat([head, data, tail]); };
function storyboard(rows, columns, { panel = [120, 80], margin = 20, gutter = 10 } = {}) {
  const width = 2 * margin + columns * panel[0] + (columns - 1) * gutter, height = 2 * margin + rows * panel[1] + (rows - 1) * gutter, lines = [];
  const colour = (x, y) => {
    const column = Math.floor((x - margin) / (panel[0] + gutter)), row = Math.floor((y - margin) / (panel[1] + gutter));
    const inside = x >= margin && y >= margin && column < columns && row < rows && x - margin - column * (panel[0] + gutter) < panel[0] && y - margin - row * (panel[1] + gutter) < panel[1];
    return inside ? [(x * 7 + row * 50) % 200, (y * 11 + column * 60) % 200, (x + y) % 200] : [255, 255, 255];
  };
  for (let y = 0; y < height; y++) { const line = Buffer.alloc(1 + width * 3); for (let x = 0; x < width; x++) line.set(colour(x, y), 1 + x * 3); lines.push(line); }
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header.set([8, 2, 0, 0, 0], 8);
  return { width, height, colour, bytes: new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(Buffer.concat(lines))), pngChunk('IEND', Buffer.alloc(0))])) };
}
// The IMAGES binding, standing in for JPEG: a fake "JPEG" is a PNG behind the JPEG signature.
const fakeImages = calls => ({ input: stream => ({ output: async ({ format }) => {
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer()); calls.push(format);
  return { response: () => new Response(format === 'image/png' ? bytes.subarray(3) : new Uint8Array([255, 216, 255, ...bytes])) };
} }) });

runtimeTest('cloud MCP splits a storyboard into a folded slideshow of exact panels beside it', async t => {
  const calls = [], { env, request, files, rooms, directory } = setup(t, { IMAGES: fakeImages(calls) });
  const lead = await connect(request, 'lead@studio.example'), boardId = (await lead.tool('create_board', { name: 'Shots' })).board.id;
  const sheet = storyboard(2, 3), uploaded = await lead.tool('upload_image', { data: Buffer.from(sheet.bytes).toString('base64') });
  const image = await lead.tool('add_image_node', { boardId, asset: uploaded.asset, caption: 'Storyboard' });
  const split = await lead.tool('split_image', { boardId, nodeId: image.nodeId, rows: 2, columns: 3 });
  assert.deepEqual(split.panels.map(panel => [panel.width, panel.height]), Array(6).fill([120, 80]));
  for (const [index, panel] of split.panels.entries()) {
    const stored = files.get(`assets/${panel.asset}`), seen = await pngPixels(stored.bytes);
    assert.match(panel.asset, /\.png$/); assert.equal(stored.httpMetadata.contentType, 'image/png'); assert.deepEqual(imageSize(stored.bytes), { width: 120, height: 80 });
    // Each panel starts exactly at its panel's corner on the sheet: no margin or gutter kept.
    assert.deepEqual([...seen.data.subarray(0, 3)], sheet.colour(20 + (index % 3) * 130, 20 + Math.floor(index / 3) * 90), String(index));
  }
  assert.deepEqual(calls, []);
  const board = await lead.tool('get_board', { boardId }), group = board.groups.find(item => item.id === split.groupId), source = board.nodes.find(item => item.id === image.nodeId);
  assert.deepEqual([group.name, group.nodeIds, group.collapsed, group.slideshow], ['Storyboard panels', split.panels.map(panel => panel.nodeId), true, true]);
  const nodes = split.panels.map(panel => board.nodes.find(item => item.id === panel.nodeId));
  assert.deepEqual(nodes.map(item => item.data.caption), [1, 2, 3, 4, 5, 6].map(number => `Storyboard ${number}`));
  assert.ok(nodes.every(item => item.type === 'image' && item.data.author && item.data.pixels.width === 120 && item.data.aspect === 80 / 120 && item.position.x >= source.position.x + source.size.width));
  // Laid out as the sheet: three to a row, the second row below the first.
  assert.ok(nodes[0].position.y === nodes[2].position.y && nodes[0].position.x < nodes[1].position.x && nodes[1].position.x < nodes[2].position.x && nodes[3].position.y > nodes[0].position.y && nodes[3].position.x === nodes[0].position.x);
  // Without trimming the sheet is cut evenly; names stay unique and the second set lands clear of the first.
  const even = await lead.tool('split_image', { boardId, nodeId: image.nodeId, rows: 2, columns: 3, trim: false });
  assert.deepEqual(even.panels.map(panel => [panel.width, panel.height]), Array(6).fill([140, 105]));
  const names = (await lead.tool('get_board', { boardId })).nodes.map(item => item.data.caption);
  assert.equal(new Set(names).size, names.length);
  assert.notDeepEqual((await lead.tool('get_board', { boardId })).nodes.find(item => item.id === even.panels[0].nodeId).position, nodes[0].position);

  // A JPEG goes through the IMAGES binding once as a PNG; its panels come back as JPEGs.
  const shots = storyboard(2, 2), jpeg = await lead.tool('upload_image', { data: Buffer.from([255, 216, 255, ...shots.bytes]).toString('base64') });
  const photo = await lead.tool('add_image_node', { boardId, asset: jpeg.asset, caption: 'Photo board' });
  const fromJpeg = await lead.tool('split_image', { boardId, nodeId: photo.nodeId, rows: 2, columns: 2, position: { x: 0, y: 2000 } });
  assert.deepEqual(calls, ['image/png', 'image/jpeg', 'image/jpeg', 'image/jpeg', 'image/jpeg']);
  for (const panel of fromJpeg.panels) { const stored = files.get(`assets/${panel.asset}`); assert.match(panel.asset, /\.jpg$/); assert.equal(stored.httpMetadata.contentType, 'image/jpeg'); assert.deepEqual(imageSize(stored.bytes.subarray(3)), { width: 120, height: 80 }); }
  assert.deepEqual((await lead.tool('get_board', { boardId })).nodes.find(item => item.id === fromJpeg.panels[0].nodeId).position, { x: 0, y: 2024 });

  const prompt = await lead.tool('add_text_node', { boardId, text: 'A shot' });
  assert.match((await lead.tool('split_image', { boardId, nodeId: prompt.nodeId, rows: 2, columns: 2 })).error, /image nodes only/);
  assert.match((await lead.tool('split_image', { boardId, nodeId: 'missing', rows: 2, columns: 2 })).error, /Node not found/);
  assert.match((await lead.tool('split_image', { boardId, nodeId: image.nodeId, rows: 1, columns: 1 })).error, /at least two panels/);
  assert.match((await lead.tool('split_image', { boardId, nodeId: image.nodeId, rows: 9, columns: 2 })).error, /rows/);
  delete env.IMAGES;
  assert.match((await lead.tool('split_image', { boardId, nodeId: photo.nodeId, rows: 2, columns: 2 })).error, /Only PNG images/);
  // Panels stored for a split the room then refuses are removed again.
  const stored = files.size, room = rooms.get(boardId), place = room.mcp.bind(room);
  room.mcp = async call => call.tool === 'split_image' ? { error: 'The image changed while it was being split. Read the board and try again.' } : place(call);
  assert.match((await lead.tool('split_image', { boardId, nodeId: image.nodeId, rows: 2, columns: 2 })).error, /changed while/);
  assert.equal(files.size, stored);
  room.mcp = place;
  const viewer = await connect(request, 'viewer@studio.example', 'Viewer');
  directory.changeSharing(boardId, 'lead@studio.example', { member: { email: 'viewer@studio.example', role: 'view' } });
  assert.match((await viewer.tool('split_image', { boardId, nodeId: image.nodeId, rows: 2, columns: 2 })).error, /only view/);
});

runtimeTest('cloud MCP adds a Split grid node, sets its grid and runs it to place connected panels for every image', async t => {
  const { request, files } = setup(t, { IMAGES: fakeImages([]) });
  const lead = await connect(request, 'lead@studio.example'), boardId = (await lead.tool('create_board', { name: 'Shots' })).board.id;
  const sheets = [storyboard(2, 3), storyboard(2, 3, { panel: [100, 60] })], images = [];
  for (const [index, sheet] of sheets.entries()) {
    const uploaded = await lead.tool('upload_image', { data: Buffer.from(sheet.bytes).toString('base64') });
    images.push(await lead.tool('add_image_node', { boardId, asset: uploaded.asset, caption: ['Act one', 'Act two'][index], position: { x: 0, y: index * 600 } }));
  }
  const empty = await lead.tool('add_split_node', { boardId });
  assert.deepEqual(empty.split, { rows: 3, columns: 3, trim: true, imageIds: [], panels: 0 });
  assert.match((await lead.tool('start_run', { boardId, nodeId: empty.nodeId })).error, /Connect an image/);
  const added = await lead.tool('add_split_node', { boardId, imageIds: images.map(image => image.nodeId), rows: 3, columns: 3 });
  assert.deepEqual(added.split, { rows: 3, columns: 3, trim: true, imageIds: images.map(image => image.nodeId), panels: 18 });
  const set = await lead.tool('update_node', { boardId, nodeId: added.nodeId, rows: 2, columns: 3 });
  assert.deepEqual(set.split, { rows: 2, columns: 3, trim: true, imageIds: images.map(image => image.nodeId), panels: 12 });
  assert.match((await lead.tool('update_node', { boardId, nodeId: added.nodeId, rows: 1, columns: 1 })).error, /at least two panels/);
  assert.match((await lead.tool('update_node', { boardId, nodeId: images[0].nodeId, rows: 2 })).error, /Split grid nodes only/);
  let board = await lead.tool('get_board', { boardId });
  assert.deepEqual(['task', 'splitRows', 'splitColumns', 'splitTrim'].map(key => board.nodes.find(item => item.id === added.nodeId).data[key]), ['split', 2, 3, undefined]);

  const run = await lead.tool('start_run', { boardId, nodeId: added.nodeId });
  assert.equal(run.runId, undefined);
  assert.deepEqual([run.rows, run.columns, run.trim, run.images.map(image => image.imageId)], [2, 3, true, images.map(image => image.nodeId)]);
  assert.deepEqual(run.images.map(image => image.panels.map(panel => [panel.width, panel.height])), [Array(6).fill([120, 80]), Array(6).fill([100, 60])]);
  board = await lead.tool('get_board', { boardId });
  const node = board.nodes.find(item => item.id === added.nodeId);
  for (const [index, image] of run.images.entries()) {
    const group = board.groups.find(item => item.id === image.groupId), panels = image.panels.map(panel => board.nodes.find(item => item.id === panel.nodeId));
    assert.deepEqual([group.name, group.nodeIds, group.collapsed, group.slideshow], [`${['Act one', 'Act two'][index]} panels`, image.panels.map(panel => panel.nodeId), true, true]);
    assert.ok(panels.every(item => item.type === 'image' && item.data.author && files.has(`assets/${item.data.asset}`) && item.position.x >= node.position.x + node.size.width));
    // Each panel is connected from the node, as a run's results are.
    assert.ok(image.panels.every(panel => board.edges.some(edge => edge.source === added.nodeId && edge.target === panel.nodeId)));
    assert.deepEqual(panels.map(item => item.data.caption), [1, 2, 3, 4, 5, 6].map(number => `${['Act one', 'Act two'][index]} ${number}`));
  }
  // The second image's panels sit below the first's.
  const top = id => board.nodes.find(item => item.id === id).position.y;
  assert.ok(top(run.images[1].panels[0].nodeId) > top(run.images[0].panels[5].nodeId));
  // Running again adds another set clear of the first.
  const again = await lead.tool('start_run', { boardId, nodeId: added.nodeId });
  assert.notDeepEqual((await lead.tool('get_board', { boardId })).nodes.find(item => item.id === again.images[0].panels[0].nodeId).position, board.nodes.find(item => item.id === run.images[0].panels[0].nodeId).position);
  const prompt = await lead.tool('add_text_node', { boardId, text: 'A shot' });
  assert.match((await lead.tool('add_split_node', { boardId, imageIds: [prompt.nodeId] })).error, /Split images only/);
});

runtimeTest('agents can select Nano Banana SVG and 8K, create Layers and download SVG results', async t => {
  const { request, settle } = setup(t, { GEMINI_API_KEY: 'test-key', NANO_BANANA_ALLOWED: '@studio.example' });
  const lead = await connect(request, 'lead@studio.example'), { board: { id: boardId } } = await lead.tool('create_board', { name: 'Nano Banana 3' });
  const call = (name, args) => lead.tool(name, { boardId, ...args });
  const bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>Title</text></svg>');
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    steps: [{ type: 'model_output', content: [
      { type: 'image', mime_type: 'image/svg+xml', data: bytes.toString('base64') },
      { type: 'image', mime_type: 'image/png', data: Buffer.from(png(512, 512)).toString('base64') },
    ] }],
  }));
  const added = await call('add_text_node', { text: 'Editable title', generator: 'nano-banana', settingsFor: 'nano-banana', output: 'svg', imageSize: '2K' });
  assert.ok(added.nodeId, added.error);
  const prompt = await call('get_node', { nodeId: added.nodeId });
  assert.deepEqual(generationFor(prompt.data, 'nano-banana'), { imageSize: '2K', nanoOutput: 'svg' });
  assert.match((await call('update_node', { nodeId: added.nodeId, settingsFor: 'gpt-image', imageSize: '8K' })).error, /not supported/);
  assert.match((await call('update_node', { nodeId: added.nodeId, settingsFor: 'nano-banana', imageSize: '8K' })).error, /smaller size for SVG/);
  assert.match((await call('add_text_node', { text: 'A cutout', generator: 'nano-banana', imageSize: '8K', background: 'transparent' })).error, /8K requires an opaque image/);
  const { runId } = await call('start_run', { nodeId: added.nodeId });
  assert.ok(runId);
  await settle();
  const run = await call('get_run', { runId });
  assert.equal(run.status, 'completed', run.error);
  const nodeId = run.outputIds[0], attachment = run.svgFiles[0], node = await call('get_node', { nodeId });
  assert.equal(attachment.asset, node.data.svg.asset);
  assert.match(attachment.url, /\/api\/mcp-files\/.+\.svg\?token=/);
  const links = await call('get_file_links', { assets: [attachment.asset] });
  assert.equal(links.files[0].bytes, bytes.length);
  const layers = await call('add_layers_node', { imageIds: [nodeId] });
  assert.ok(layers.nodeId, layers.error);
  const edited = await call('update_node', { nodeId: layers.nodeId, text: 'Typography' });
  assert.deepEqual([edited.text, edited.imageIds], ['Typography', [nodeId]]);
  const upscale = await call('add_upscale_node', { imageIds: [nodeId], scale: 8 });
  assert.ok(upscale.nodeId, upscale.error);
  assert.equal((await call('get_node', { nodeId: upscale.nodeId })).data.scale, 8);
  assert.match((await call('start_run', { nodeId: upscale.nodeId })).error, /8K requires an opaque image/);
  assert.match((await call('add_upscale_node', { imageIds: [nodeId], upscaler: 'topaz', scale: 8 })).error, /Only Nano Banana/);
});

runtimeTest('edit_object selects through fal, stores a dilated mask and marked copy, then starts Nano', async t => {
  const { greyPng } = await import('../scripts/fake-sam3.mjs');
  const { picture } = await import('../scripts/fake-image.mjs');
  const { request, settle, files, directory } = setup(t, { FAL_KEY: 'fal-key', GEMINI_API_KEY: 'gemini-key', NANO_BANANA_ALLOWED: '@studio.example' });
  const lead = await connect(request, 'lead@studio.example'), { board: { id: boardId } } = await lead.tool('create_board', { name: 'Object edits' });
  const call = (name, args) => lead.tool(name, { boardId, ...args });
  const bytes = picture('source', 512, 512);
  const { asset } = await lead.tool('upload_image', { data: Buffer.from(bytes).toString('base64') });
  const { nodeId: imageId } = await call('add_image_node', { asset });
  const point = { imageId, x: 40, y: 35, action: 'colour', value: '#B8800C' }, mask = greyPng(512, 512, (x, y) => x === 40 && y === 35 ? 255 : 0);
  const queue = 'https://queue.fal.run/fal-ai/sam-3/requests/mcp-point', url = 'https://v3.fal.media/files/mcp-point.png';
  let requestBody, submits = 0;
  t.mock.method(globalThis, 'fetch', async (address, init) => {
    if (address === 'https://queue.fal.run/fal-ai/sam-3/image') {
      submits++;
      assert.deepEqual(JSON.parse(init.body).point_prompts, [{ x: 40, y: 35, label: 1, object_id: 1 }]);
      return Response.json({ status_url: `${queue}/status`, response_url: queue });
    }
    if (address === `${queue}/status/stream`) return new Response('data: {"status":"COMPLETED"}\n\n');
    if (address === queue) return Response.json({ masks: [{ url }] });
    if (address === url) return new Response(mask);
    requestBody = await sentJson(init);
    return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/png', data: Buffer.from(png()).toString('base64') }] }] });
  });
  assert.match((await call('edit_object', { ...point, action: 'move' })).error, /action/);
  assert.match((await call('edit_object', { ...point, value: 'blue' })).error, /valid value/);
  const result = await call('edit_object', point);
  assert.ok(result.promptId && result.runId, result.error);
  assert.deepEqual(result.box, { x: 40 / 512, y: 35 / 512, width: 1 / 512, height: 1 / 512 });
  await settle();
  const prompt = await call('get_node', { nodeId: result.promptId }), edit = prompt.data.objectEdit, board = await call('get_board', {});
  assert.equal(prompt.data.generator, 'nano-banana'); assert.equal(prompt.data.nanoImageSize, '1K');
  assert.match(prompt.data.text, /to #B8800C/);
  assert.deepEqual([edit.action, edit.source, edit.value], ['colour', asset, '#B8800C']);
  assert.ok(board.edges.some(edge => edge.source === imageId && edge.target === prompt.id));
  const binary = await pngPixels(files.get(`assets/${edit.mask}`).bytes);
  const pixel = (frame, x, y) => [...frame.data.slice((y * 512 + x) * 4, (y * 512 + x) * 4 + 4)];
  assert.deepEqual(pixel(binary, 48, 43), [255, 255, 255, 255]); assert.deepEqual(pixel(binary, 49, 43), [0, 0, 0, 255]);
  const source = await pngPixels(bytes), marked = await pngPixels(files.get(`assets/${edit.marked}`).bytes);
  assert.notDeepEqual(pixel(marked, 40, 35), pixel(source, 40, 35)); assert.deepEqual(pixel(marked, 0, 0), pixel(source, 0, 0));
  assert.match((await call('update_node', { nodeId: prompt.id, generator: 'gpt-image' })).error, /Object edits run on Nano Banana/);
  assert.equal((await call('get_run', { runId: result.runId })).status, 'completed');
  assert.equal(submits, 1); assert.equal(requestBody.input[1].annotations[0].reference_type, 'mask');
  assert.deepEqual(directory.ctx.storage.sql.exec('SELECT kind, images, via FROM nano_usage ORDER BY rowid').toArray(),
    [{ kind: 'select', images: 0, via: 'agent' }, { kind: 'nano', images: 1, via: 'agent' }]);
  const links = await call('get_file_links', { assets: [edit.mask, edit.marked] });
  assert.ok(links.files.every(file => file.url));
});
