import { videoStatus } from './video.mjs';
// The cloud MCP endpoint: Streamable HTTP answered with plain JSON, without sessions or event streams. OAuthProvider has
// checked the agent's token before a request gets here; ctx.props is the person who connected the agent.
import { getServerByName } from 'partyserver';
import { mcpFileAge, mcpUploadAge, sessionIdentity, signMcpFile, signMcpUpload, validateName } from './auth.mjs';
import { assetTypes, fbxExportMaxMiB, imageFormat, imageTypes, readBody } from './assets.mjs';
import { base64, nanoStatus, personalStatus } from './nano-banana.mjs';
import { model3dStatus, storeModelGlb } from './model3d.mjs';
import { meshyAnimations } from './meshy-tools.mjs';
import { guide } from './guides.mjs';
import { mocapStatus } from './mocap.mjs';
import { gptImageStatus, openaiServes } from './gpt-image.mjs';
import { canEdit } from './access.mjs';
import { checkArgs, fail, listedTools, toolByName } from './mcp-tools.mjs';
import { noteAgentUse } from './agents.mjs';

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const maxRequest = 30 * 1024 * 1024, maxUpload = 20 * 1024 * 1024, maxShown = 4.5 * 1024 * 1024;
// Calls in one request run together, so their number is bounded: hundreds at once would exhaust the Worker's memory.
export const maxBatch = 20;
export const instructions = 'Concept Graph team boards: prompts, images, 3D models and notes on a shared canvas. Start with list_boards, then get_board; look at images with get_image. '
  + 'Every change appears at once for everyone on the board, made in the name of the person who connected you, so ask before deleting boards, pages or much content. '
  + 'list_chat reads persistent board chat (50 per page); send_chat posts as this person, marked via agent, with an optional nodeId link. Viewers can use both. Chat is separate from canvas versions. '
  + 'Move files with links, not base64: upload_image, upload_model and upload_video without data give a curl upload link, and get_file_links gives download links. '
  + 'edit_object selects a region of an image at a point and starts a masked Nano Banana edit. '
  + 'start_run generates like the Generate button: Nano Banana or GPT Image on the team API keys with shared access and limits, Codex on this person\'s own computer through their open board. '
  // Only a pointer, after the general text: agents of people who never make 3D read nothing more (cloud/guides.mjs).
  + 'To lead someone from an idea to a finished 3D model, call get_guide with topic 3d.';
// The guides as MCP prompts, which a person picks themselves (Claude Code: /mcp__concept-graph__3d), so they get in no one's
// way (https://modelcontextprotocol.io/specification/2025-06-18/server/prompts, read 2026-12-04). Skills over MCP
// (io.modelcontextprotocol/skills) would suit better, but they need protocol revision 2026-07-28, which drops the
// initialize handshake for per-request metadata and server/discover; until the server speaks it, prompts carry the guide.
const prompts = { '3d': { name: '3d', title: '3D from an idea', description: 'Lead me from an idea to a finished 3D model on a Concept Graph board: concepts, 3D generation, polish, rigging and animation, printing and export, asking before each paid step.',
  arguments: [{ name: 'idea', description: 'What to make, if you already know', required: false }] } };
const directory = env => env.Directory.get(env.Directory.idFromName('boards'));
const json = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const rpc = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

function decode(data) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) fail('data must be base64.');
  const binary = atob(data), bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function boardAccess(env, user, id, needs) {
  const board = await directory(env).boardFor(id, user.email);
  if (!board) fail('Board not found. Use list_boards.');
  if (!board.role) fail('You don’t have access to this board.');
  if (needs === 'edit' && !canEdit(board.role)) fail('You can only view this board.');
  return board;
}
const brief = ({ covers, ...board }) => board;
// Files are stored by unguessable ID and the site serves them to anyone signed in, but an agent only gets files its
// person can reach: ones used on a board they can open (its nodes, posters, masks and custom-node references).
const assetIdPattern = /[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\.(?:png|jpg|gif|webp|glb|fbx|mp4|svg)/g;
const fileUrl = async (siteOrigin, asset, secret) => `${siteOrigin}/api/mcp-files/${asset}?token=${await signMcpFile(asset, secret)}`;
async function boardAssets(env, user, board) {
  const room = await getServerByName(env.BoardRoom, board.id), used = new Set();
  for (const [tool, args] of [['get_board', { boardId: board.id, runs: 0 }], ['list_templates', { boardId: board.id }]]) {
    const answer = await room.mcp({ tool, args, user });
    if (answer.error) fail(answer.error);
    for (const asset of JSON.stringify(answer.value).match(assetIdPattern) || []) used.add(asset);
  }
  return used;
}
const notOnBoard = 'Not used on this board. Pass the board that shows this file.';
// Instead of base64 in the call, the agent's own shell sends the file to a short-lived link (cloud/worker.mjs mcpUpload),
// so the bytes never pass through its context. The answer it gets back is the asset ID to use next.
const uploadMaxBytes = { image: 30 * 1024 * 1024, model: 80 * 1024 * 1024, video: 128 * 1024 * 1024 };
async function uploadLink(env, user, siteOrigin, kind, boardId, next) {
  const id = crypto.randomUUID(), token = await signMcpUpload({ kind, id, who: user.email, ...(boardId ? { boardId } : {}) }, env.SESSION_SECRET);
  const uploadUrl = `${siteOrigin}/api/mcp-uploads/${id}?token=${token}`;
  return { uploadUrl, method: 'PUT', command: `curl -sS --fail-with-body -T <file> '${uploadUrl}'`, maxBytes: uploadMaxBytes[kind], expiresAt: new Date(Date.now() + mcpUploadAge * 1000).toISOString(),
    answer: `JSON with the asset ID${kind === 'image' ? ' (its extension follows the file: png, jpg, webp or gif)' : ''}; the link stores one file`, next };
}
const boardName = value => { try { return validateName(value, 80); } catch (cause) { fail(cause.message); } };

let convertingFbx = false;
async function fbxDownload(files, asset, key, size) {
  const cached = await files.head(key);
  if (cached) return cached.size;
  if (size > fbxExportMaxMiB * 1024 * 1024) fail(`FBX export supports GLBs up to ${fbxExportMaxMiB} MiB.`);
  // The memory limit applies to the whole isolate, including concurrent MCP calls.
  if (convertingFbx) fail('An FBX conversion is already running. Try again shortly.');
  convertingFbx = true;
  try {
    const source = await files.get(`assets/${asset}`);
    if (!source) fail('Not found.');
    if (source.size > fbxExportMaxMiB * 1024 * 1024) fail(`FBX export supports GLBs up to ${fbxExportMaxMiB} MiB.`);
    const { workerGlbToFbx } = await import('./fbx-conversion.mjs');
    let fbx;
    try { fbx = await workerGlbToFbx(await source.arrayBuffer(), asset.slice(0, -4)); }
    catch (cause) { fail(cause.message); }
    const stored = await files.put(key, fbx, { onlyIf: new Headers({ 'If-None-Match': '*' }), httpMetadata: { contentType: assetTypes.fbx } });
    return stored?.size ?? (await files.head(key)).size;
  } finally { convertingFbx = false; }
}

// Account tools: what the Worker answers without opening a board.
const account = {
  get_guide: async (env, user, args) => ({ content: [{ type: 'text', text: guide(args.topic) }] }),
  whoami: async (env, user) => {
    const store = directory(env), role = await store.siteRole(user.email), own = value => personalStatus(value, role);
    return { user: { name: user.name, email: user.email }, nanoBanana: own(await nanoStatus(user, env, store)), gptImage: own(await gptImageStatus(user, env, store)), model3d: own(await model3dStatus(user, env, store)), video: own(await videoStatus(user, env, store)), mocap: own(await mocapStatus(user, env, store)) };
  },
  list_boards: async (env, user) => ({ boards: (await directory(env).boardsFor(user.email)).map(brief) }),
  list_meshy_animations: async (env, user, args) => {
    if (!env.MESHY_API_KEY) fail('Meshy tools run on Meshy’s own API, and this site has no Meshy API key yet.');
    if (!await directory(env).model3dAllowed(user.email)) fail('3D generation isn’t available for your account. Ask a site admin for access.');
    const found = await meshyAnimations(env, { search: args.search, rig: args.rig });
    return { count: found.length, animations: found.slice(0, 100) };
  },
  create_board: async (env, user, args) => {
    const store = directory(env), board = await store.createBoard(boardName(args.name), user);
    return { board: brief(await store.boardFor(board.id, user.email)) };
  },
  rename_board: async (env, user, args) => {
    const board = await boardAccess(env, user, args.boardId);
    if (board.role !== 'owner') fail('Only the board’s owner can rename it.');
    await directory(env).renameBoard(board.id, boardName(args.name));
    return { board: brief(await directory(env).boardFor(board.id, user.email)) };
  },
  delete_board: async (env, user, args) => {
    const board = await boardAccess(env, user, args.boardId);
    if (board.role !== 'owner') fail('Only the board’s owner can delete it.');
    if (args.confirmName !== board.name) fail('confirmName must be the board’s exact current name.');
    await directory(env).trashBoard(board.id, user.email);
    try { await (await getServerByName(env.BoardRoom, board.id)).trash(); }
    catch (cause) { console.error('Could not close the deleted board:', cause); }
    return { deleted: board.id, restorableUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() };
  },
  upload_image: async (env, user, args, siteOrigin) => {
    if (args.data === undefined) return uploadLink(env, user, siteOrigin, 'image', null, 'add_image_node, a custom node, or a model poster');
    const bytes = decode(args.data);
    if (bytes.length > maxUpload) fail('Images can be at most 20 MB.');
    let format;
    try { format = imageFormat(bytes); } catch (cause) { fail(cause.message); }
    const asset = `${crypto.randomUUID()}.${format}`;
    await env.FILES.put(`assets/${asset}`, bytes, { httpMetadata: { contentType: imageTypes[format] } });
    return { asset };
  },
  upload_model: async (env, user, args, siteOrigin) => {
    await boardAccess(env, user, args.boardId, 'edit');
    if (args.data === undefined) return uploadLink(env, user, siteOrigin, 'model', args.boardId, 'add_model_node');
    if (args.data.length > Math.ceil(maxUpload / 3) * 4) fail('3D models uploaded through MCP can be at most 20 MB.');
    const bytes = decode(args.data);
    if (bytes.length > maxUpload) fail('3D models uploaded through MCP can be at most 20 MB.');
    const asset = `${crypto.randomUUID()}.glb`;
    try { return { asset, bytes: await storeModelGlb(new Response(bytes), env.FILES, asset) }; }
    catch (cause) { fail(cause.message); }
  },
  upload_video: async (env, user, args, siteOrigin) => {
    await boardAccess(env, user, args.boardId, 'edit');
    return uploadLink(env, user, siteOrigin, 'video', args.boardId, 'add_video_clip');
  },
  // Download links: the agent saves files with its own shell instead of receiving their bytes.
  get_file_links: async (env, user, args, siteOrigin) => {
    const expiresAt = new Date(Date.now() + mcpFileAge * 1000).toISOString(), used = await boardAssets(env, user, await boardAccess(env, user, args.boardId, 'view'));
    const link = async asset => {
      if (!used.has(asset)) return { asset, error: notOnBoard };
      const object = await env.FILES.head(`assets/${asset}`);
      if (!object) return { asset, error: 'Not found.' };
      let file = asset, bytes = object.size;
      if (args.format === 'fbx' && asset.endsWith('.glb')) {
        file = `exports/${asset.slice(0, -4)}.fbx`;
        try { bytes = await fbxDownload(env.FILES, asset, file, bytes); }
        catch (cause) { if (cause.expected) return { asset, error: cause.message }; throw cause; }
      }
      return { asset, ...(file !== asset ? { format: 'fbx' } : {}), url: await fileUrl(siteOrigin, file, env.SESSION_SECRET), bytes };
    };
    if (!args.format) return { expiresAt, files: await Promise.all(args.assets.map(link)) };
    const files = [];
    for (const asset of args.assets) files.push(await link(asset));
    return { expiresAt, files };
  },
  // As on the board, the shared preview stands in for the original when there is one.
  get_image: async (env, user, args) => {
    const content = [];
    let assets = args.assets;
    if (args.nodeId !== undefined) {
      if (!args.boardId || assets) fail('For a node, pass boardId and nodeId without assets.');
      const board = await boardAccess(env, user, args.boardId, 'view');
      const answer = await (await getServerByName(env.BoardRoom, board.id)).mcp({ tool: 'get_board', args: { boardId: board.id, runs: 0 }, user });
      if (answer.error) fail(answer.error);
      const node = answer.value.nodes.find(item => item.id === args.nodeId);
      const asset = ['model', 'video'].includes(node?.type) ? node.data.poster : node?.type === 'image' ? node.data.asset : null;
      if (!asset) fail('This node has no image or model poster.');
      assets = [asset];
    }
    if (!assets?.length) fail('Pass assets, or boardId and nodeId.');
    const used = args.nodeId === undefined && await boardAssets(env, user, await boardAccess(env, user, args.boardId, 'view'));
    const stray = used && assets.find(asset => !used.has(asset));
    if (stray) fail(`${stray}: ${notOnBoard}`);
    for (const asset of assets) {
      const object = (!args.original && await env.FILES.get(`thumbs/${asset}`)) || await env.FILES.get(`assets/${asset}`);
      if (!object) { content.push({ type: 'text', text: `${asset}: not found.` }); continue; }
      if (object.size > maxShown) { content.push({ type: 'text', text: `${asset}: ${Math.round(object.size / 1048576)} MB is too large to show; leave out original to see its preview.` }); continue; }
      const type = object.httpMetadata?.contentType || imageTypes[asset.split('.').pop()];
      content.push({ type: 'text', text: asset }, { type: 'image', data: base64(new Uint8Array(await object.arrayBuffer())), mimeType: type });
    }
    return { content };
  },
};

async function call(env, user, name, args, siteOrigin) {
  const tool = toolByName.get(name);
  if (!tool) return null;
  checkArgs(args, tool.inputSchema);
  if (tool.account) return account[name](env, user, args, siteOrigin);
  const board = await boardAccess(env, user, args.boardId, tool.access), room = await getServerByName(env.BoardRoom, board.id);
  // Heavy work (cutting images) runs here, in the Worker's own memory; the room only places the result.
  const prepared = tool.work && await tool.work(env, args, await room.mcpNode(args.nodeId ?? args.imageId), room, user);
  const answer = await room.mcp({ tool: name, args, user, siteOrigin, ...(prepared ? { prepared } : {}) });
  if (answer.error) { if (prepared && !answer.keepAssets) await tool.discard?.(env, prepared); fail(answer.error); }
  const value = answer.value;
  const linkSvg = async svg => ({ ...svg, url: await fileUrl(siteOrigin, svg.asset, env.SESSION_SECRET) });
  if (name === 'get_node' && value?.type === 'image' && value.data.svg) return { ...value, data: { ...value.data, svg: await linkSvg(value.data.svg) } };
  if (name === 'get_run' && value?.svgFiles) return { ...value, svgFiles: await Promise.all(value.svgFiles.map(linkSvg)) };
  return name === 'get_board' ? { board: { id: board.id, name: board.name, role: board.role, access: board.access, ownerName: board.ownerName }, ...answer.value } : answer.value;
}

async function answer(message, env, user, siteOrigin) {
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    // Responses to requests this server never sends need no answer.
    return message && typeof message === 'object' && !('method' in message) && ('result' in message || 'error' in message) ? null : rpcError(message?.id ?? null, -32600, 'Invalid request.');
  }
  const { id, method, params } = message;
  if (id === undefined) return null;
  if (method === 'initialize') return rpc(id, { protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
    capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } }, serverInfo: { name: 'concept-graph-cloud', title: 'Concept Graph', version: '1.0.0' }, instructions });
  if (method === 'ping') return rpc(id, {});
  if (method === 'tools/list') return rpc(id, { tools: listedTools });
  if (method === 'prompts/list') return rpc(id, { prompts: Object.values(prompts) });
  if (method === 'prompts/get') {
    const prompt = typeof params?.name === 'string' && Object.hasOwn(prompts, params.name) && prompts[params.name], idea = params?.arguments?.idea;
    if (!prompt) return rpcError(id, -32602, `Unknown prompt: ${params?.name}`);
    if (idea !== undefined && (typeof idea !== 'string' || idea.length > 2000)) return rpcError(id, -32602, 'idea must be text up to 2,000 characters.');
    const text = `${guide(prompt.name)}\n---\nFollow this guide now. ${idea?.trim() ? `The idea: ${idea.trim()}` : 'Start by asking what I want to make.'}`;
    return rpc(id, { description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text } }] });
  }
  if (method !== 'tools/call') return rpcError(id, -32601, 'Method not found.');
  if (typeof params?.name !== 'string') return rpcError(id, -32602, 'Tool name is required.');
  try {
    const value = await call(env, user, params.name, params.arguments ?? {}, siteOrigin);
    return value === null ? rpcError(id, -32602, `Unknown tool: ${params.name}`) : rpc(id, value?.content ? value : json(value));
  } catch (cause) {
    if (!cause?.expected) console.error('MCP tool failed:', params.name, cause);
    return rpc(id, { isError: true, content: [{ type: 'text', text: cause?.expected ? cause.message : 'The tool failed. Try again.' }] });
  }
}

export const mcpApi = {
  async fetch(request, env, ctx) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    let user;
    // For an agent this is where the agent runs: all that this request shows of its person's place.
    try { user = { ...sessionIdentity(ctx.props || {}), served: openaiServes(request.cf) }; }
    catch { return Response.json({ error: 'Reconnect the agent to Concept Graph.' }, { status: 401 }); }
    let messages;
    try { messages = JSON.parse(new TextDecoder().decode(await readBody(request, maxRequest))); }
    catch (cause) { return Response.json(rpcError(null, cause.status === 413 ? -32600 : -32700, cause.status === 413 ? 'Request is too large.' : 'Invalid JSON.'), { status: cause.status === 413 ? 413 : 400 }); }
    const batch = Array.isArray(messages);
    if (batch && messages.length > maxBatch) return Response.json(rpcError(null, -32600, `Send at most ${maxBatch} calls in one request.`), { status: 400 });
    // A tool call means the person's agent is working now; the page shows it (cloud/agents.mjs).
    if ((batch ? messages : [messages]).some(message => message?.method === 'tools/call')) { const noted = noteAgentUse(env, user.email); if (noted) ctx.waitUntil?.(noted); }
    const answers = (await Promise.all((batch ? messages : [messages]).map(message => answer(message, env, user, new URL(request.url).origin)))).filter(Boolean);
    if (!answers.length) return new Response(null, { status: 202 });
    return Response.json(batch ? answers : answers[0], { headers: { 'Cache-Control': 'no-store' } });
  }
};
